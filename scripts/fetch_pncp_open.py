"""Extrai snapshot enxuto por UF de editais abertos no PNCP para MEI/ME (6h, Zero-PII)."""

from __future__ import annotations

import argparse
import concurrent.futures
import email.utils
import json
import math
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from mei_br.params import load_params

PNCP_PROPOSTA_URL = "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta"
SITE_BASE_URL = "https://vstiago.github.io/mei-br"
BRT_TZ = ZoneInfo("America/Sao_Paulo")
DEFAULT_MAX_VALUE_BRL = 110_000.0
MODALITIES: tuple[int, ...] = (8, 6)  # 8 = Dispensa, 6 = Pregão Eletrônico
VALID_UFS: tuple[str, ...] = (
    "AC",
    "AL",
    "AM",
    "AP",
    "BA",
    "CE",
    "DF",
    "ES",
    "GO",
    "MA",
    "MG",
    "MS",
    "MT",
    "PA",
    "PB",
    "PE",
    "PI",
    "PR",
    "RJ",
    "RN",
    "RO",
    "RR",
    "RS",
    "SC",
    "SE",
    "SP",
    "TO",
)
_VALID_UF_SET = frozenset(VALID_UFS)

_OBRAS_RE = re.compile(
    r"\b(obra|obras|pavimentacao|drenagem|engenharia|construcao civil|edificacao)\b"
)
_ART18B_RE = re.compile(
    r"\b(hidraulic\w*|eletric\w*|pintura|pintor\w*|alvenaria|pedreiro\w*|"
    r"carpintaria|carpinteiro\w*|encanador\w*|reparo\w*\s+(?:de\s+)?veic\w*|"
    r"manutencao\s+(?:de\s+|preventiva\s+de\s+)?veic\w*|mecanica\s+(?:de\s+)?veic\w*|"
    r"funilaria|borracharia)\b"
)
_BENS_RE = re.compile(
    r"\b(aquisicao|fornecimento|compra de|materiai?s|equipamento\w*|"
    r"generos alimenticios|mobiliario\w*|insumo\w*|medicamento\w*|uniforme\w*|papelaria)\b"
)
_CONTROLE_PNCP_RE = re.compile(r"^(\d{14})-1-(\d+)/(\d{4})$")
_USER_AGENT = "mei-br-pncp-radar/0.5 (+https://github.com/vstiago/mei-br)"

CNAE_DIVISION_TO_GROUP: dict[str, str] = {
    "01": "alimentos_eventos",
    "03": "alimentos_eventos",
    "08": "alimentos_eventos",
    "10": "alimentos_eventos",
    "11": "alimentos_eventos",
    "12": "alimentos_eventos",
    "13": "vestuario_textil_moveis",
    "14": "vestuario_textil_moveis",
    "15": "vestuario_textil_moveis",
    "16": "vestuario_textil_moveis",
    "17": "vestuario_textil_moveis",
    "18": "ti_telecom_grafica",
    "22": "vestuario_textil_moveis",
    "23": "vestuario_textil_moveis",
    "25": "obras_manutencao",
    "27": "vestuario_textil_moveis",
    "29": "manutencao_veiculos",
    "31": "vestuario_textil_moveis",
    "32": "vestuario_textil_moveis",
    "33": "maquinas_reparos",
    "36": "transporte_logistica",
    "37": "limpeza_jardinagem_apoio",
    "38": "limpeza_jardinagem_apoio",
    "43": "obras_manutencao",
    "45": "manutencao_veiculos",
    "47": "comercio_suprimentos",
    "49": "transporte_logistica",
    "50": "transporte_logistica",
    "52": "transporte_logistica",
    "53": "transporte_logistica",
    "55": "alimentos_eventos",
    "56": "alimentos_eventos",
    "58": "ti_telecom_grafica",
    "59": "ti_telecom_grafica",
    "61": "ti_telecom_grafica",
    "63": "ti_telecom_grafica",
    "73": "ti_telecom_grafica",
    "74": "ti_telecom_grafica",
    "77": "limpeza_jardinagem_apoio",
    "79": "educacao_servicos_pessoais",
    "80": "limpeza_jardinagem_apoio",
    "81": "limpeza_jardinagem_apoio",
    "82": "limpeza_jardinagem_apoio",
    "85": "educacao_servicos_pessoais",
    "87": "educacao_servicos_pessoais",
    "90": "alimentos_eventos",
    "93": "alimentos_eventos",
    "95": "maquinas_reparos",
    "96": "educacao_servicos_pessoais",
    "97": "limpeza_jardinagem_apoio",
}

CNAE_SECTOR_KEYWORDS: dict[str, tuple[str, ...]] = {
    "obras_manutencao": (
        "eletric",
        "hidraulic",
        "encanador",
        "pintura",
        "pintor",
        "alvenaria",
        "pedreiro",
        "carpint",
        "serralher",
        "gesso",
        "azulej",
        "impermeabiliz",
        "reforma",
        "manutencao predial",
        "instalacao",
        "obra",
        "construcao",
        "telhado",
        "esquadria",
        "ar condicionado",
        "refrigeracao",
    ),
    "manutencao_veiculos": (
        "veicul",
        "automotiv",
        "mecanica",
        "funilaria",
        "borracharia",
        "pneu",
        "troca de oleo",
        "lavagem de veicul",
        "frota",
        "auto eletric",
        "pecas automotiv",
        "manutencao de veicul",
    ),
    "ti_telecom_grafica": (
        "informatica",
        "computador",
        "rede de dados",
        "rede logica",
        "telecom",
        "cftv",
        "camera",
        "impres",
        "grafic",
        "banner",
        "faixa",
        "sinalizacao",
        "fotograf",
        "filmagem",
        "audiovisual",
        "sonorizacao",
        "publicidade",
        "comunicacao visual",
        "suporte",
        "toner",
        "cartucho",
    ),
    "alimentos_eventos": (
        "aliment",
        "refeic",
        "marmit",
        "coffee break",
        "lanche",
        "buffet",
        "hortifruti",
        "carne",
        "panific",
        "salgado",
        "bebida",
        "agua mineral",
        "evento",
        "palco",
        "hospedagem",
        "cultural",
        "musica",
    ),
    "comercio_suprimentos": (
        "aquisicao",
        "fornecimento",
        "papelaria",
        "expediente",
        "material de limpeza",
        "higiene",
        "ferramenta",
        "material eletrico",
        "material hidraulico",
        "mobiliario",
        "uniforme",
        "epi",
        "equipamento",
        "insumo",
        "medicamento",
        "pecas",
    ),
    "vestuario_textil_moveis": (
        "uniforme",
        "confecc",
        "costura",
        "fardamento",
        "calcado",
        "bota",
        "textil",
        "cortina",
        "estofado",
        "colchao",
        "movel",
        "moveis",
        "marcenaria",
        "madeira",
        "embalagem",
        "artesanal",
        "ceramica",
        "luminaria",
    ),
    "maquinas_reparos": (
        "manutencao de equip",
        "manutencao de maq",
        "reparo",
        "conserto",
        "calibracao",
        "ar condicionado",
        "refrigeracao",
        "eletrodomest",
        "eletronic",
        "impressora",
        "bomba",
        "gerador",
        "instalacao industrial",
    ),
    "transporte_logistica": (
        "transporte",
        "frete",
        "mudanca",
        "carga",
        "entrega",
        "motoboy",
        "caminhao",
        "pipa",
        "agua potavel",
        "logistica",
        "passageiro",
        "escolar",
        "locacao de veiculo",
        "embarcacao",
    ),
    "limpeza_jardinagem_apoio": (
        "limpeza",
        "conservacao",
        "jardinagem",
        "poda",
        "rocagem",
        "paisagismo",
        "capina",
        "coleta",
        "residuo",
        "entulho",
        "fossa",
        "dedetizacao",
        "locacao",
        "andaime",
        "tenda",
        "cadeira",
        "apoio administrativo",
        "digitacao",
        "recepcao",
        "portaria",
    ),
    "educacao_servicos_pessoais": (
        "curso",
        "oficina",
        "capacitacao",
        "treinamento",
        "instrutor",
        "palestra",
        "viagem",
        "passagem",
        "cuidador",
        "lavanderia",
        "estetica",
        "barbearia",
        "adestramento",
        "veterinar",
    ),
}

_CNAE_EXACT_SHORT_KWS = frozenset({"epi", "obra", "poda", "pneu", "carne", "cftv", "frota"})
_CNAE_SECTOR_REGEX: dict[str, re.Pattern[str]] = {
    grp: re.compile(
        "|".join(
            rf"\b{re.escape(kw)}\b"
            if kw in _CNAE_EXACT_SHORT_KWS
            else (rf"\b{re.escape(kw)}\w*" if " " not in kw else rf"\b{re.escape(kw)}")
            for kw in kws
        )
    )
    for grp, kws in CNAE_SECTOR_KEYWORDS.items()
}


class NonRetryablePncpError(RuntimeError):
    """Erro HTTP 400/422 de validação de parâmetro (não deve repetir requisição)."""


def _normalize_text(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    ascii_only = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", ascii_only).strip().lower()


def classify_cnae_groups(norm_obj: str) -> list[str]:
    """Classifica objeto normalizado do PNCP em até 4 grupos setoriais compatíveis ao Anexo XI."""
    if not norm_obj:
        return []
    matched = [grp for grp, pat in sorted(_CNAE_SECTOR_REGEX.items()) if pat.search(norm_obj)]
    return matched[:4]


def match_notices_by_cnae(
    notices: list[dict[str, Any]],
    cnae_query: str,
    catalog_items: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Filtra e ordena editais compatíveis com um código CNAE ou ocupação do Anexo XI."""
    q_norm = _normalize_text(cnae_query)
    q_digits = re.sub(r"\D", "", str(cnae_query or ""))
    if not q_norm and not q_digits:
        return list(notices)

    target_groups: set[str] = set()
    query_tokens = [tok for tok in re.split(r"\W+", q_norm) if len(tok) >= 4]

    if catalog_items:
        for item in catalog_items:
            cnae_str = str(item.get("cnae") or "")
            cnae_digits = re.sub(r"\D", "", cnae_str)
            occ_norm = _normalize_text(
                f"{item.get('ocupacao', '')} {item.get('descricao_cnae', '')}"
            )
            matched = (len(q_digits) >= 4 and cnae_digits.startswith(q_digits)) or (
                bool(query_tokens) and all(tok in occ_norm for tok in query_tokens)
            )
            if matched and len(cnae_digits) >= 2:
                grp = CNAE_DIVISION_TO_GROUP.get(cnae_digits[:2])
                if grp:
                    target_groups.add(grp)
                for tok in re.split(r"\W+", occ_norm):
                    if len(tok) >= 4 and tok not in {"independente", "comercio", "servicos"}:
                        query_tokens.append(tok)

    if len(q_digits) >= 2 and q_digits[:2] in CNAE_DIVISION_TO_GROUP:
        target_groups.add(CNAE_DIVISION_TO_GROUP[q_digits[:2]])

    tok_set = set(query_tokens)
    scored: list[tuple[int, str, dict[str, Any]]] = []
    for notice in notices:
        obj_norm = _normalize_text(str(notice.get("obj") or ""))
        grupos = list(notice.get("cnae_grupos") or classify_cnae_groups(obj_norm))
        score = 0
        if target_groups and any(g in target_groups for g in grupos):
            score += 40
        hits = sum(1 for tok in tok_set if tok in obj_norm)
        score += min(45, hits * 15)
        if score > 0:
            scored.append((score, str(notice.get("fim") or ""), notice))

    scored.sort(key=lambda pair: (-pair[0], pair[1]))
    return [pair[2] for pair in scored]


def _truncate(text: str, limit: int) -> str:
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= limit:
        return clean
    return f"{clean[: limit - 1].rstrip()}…"


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    s = raw.strip()
    if s.endswith("Z"):
        s = f"{s[:-1]}+00:00"
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=BRT_TZ)
    return dt


def _classify_objeto(norm_obj: str) -> str:
    if _OBRAS_RE.search(norm_obj):
        return "obras_engenharia"
    if _ART18B_RE.search(norm_obj):
        return "servicos_art_18b"
    if _BENS_RE.search(norm_obj):
        return "bens_comuns"
    return "servicos_comuns"


def _sanitize_source_url(raw_url: Any) -> str:
    if not isinstance(raw_url, str):
        return ""
    s = raw_url.strip()
    if not s.startswith("https://") or len(s) > 300 or re.search(r"\s", s):
        return ""
    return s


def classify_notice(
    raw: dict[str, Any],
    now_utc: datetime,
    *,
    max_value_brl: float = DEFAULT_MAX_VALUE_BRL,
    contratamais_cap: float = 13_098.41,
    excl_mei_cap: float = 30_000.0,
    excl_me_cap: float = 80_000.0,
    fallback_mod_code: int = 8,
) -> dict[str, Any] | None:
    """Valida, filtra, anonimiza metadados excessivos e classifica um edital PNCP para MEI/ME."""
    sit = raw.get("situacaoCompraId")
    if sit is not None:
        try:
            if int(str(sit)) != 1:
                return None
        except ValueError:
            return None

    val_raw = raw.get("valorTotalEstimado")
    if val_raw is None:
        return None
    try:
        val = float(val_raw)
    except (TypeError, ValueError):
        return None
    if math.isnan(val) or math.isinf(val) or val <= 0.0 or val > max_value_brl:
        return None

    fim_dt = _parse_iso_dt(raw.get("dataEncerramentoProposta"))
    if fim_dt is None or fim_dt.astimezone(UTC) <= now_utc.astimezone(UTC):
        return None

    unidade = raw.get("unidadeOrgao")
    orgao_ent = raw.get("orgaoEntidade")
    if not isinstance(unidade, dict) or not isinstance(orgao_ent, dict):
        return None

    uf = str(unidade.get("ufSigla") or "").strip().upper()
    if uf not in _VALID_UF_SET:
        return None

    mun = _truncate(str(unidade.get("municipioNome") or ""), 60)
    org = _truncate(
        str(orgao_ent.get("razaoSocial") or unidade.get("nomeUnidade") or ""),
        120,
    )

    controle = str(raw.get("numeroControlePNCP") or "").strip()
    cnpj = re.sub(r"\D", "", str(orgao_ent.get("cnpj") or ""))
    ano_raw = raw.get("anoCompra")
    seq_raw = raw.get("sequencialCompra")

    m_ctrl = _CONTROLE_PNCP_RE.match(controle)
    if (len(cnpj) != 14 or ano_raw is None or seq_raw is None) and m_ctrl:
        if len(cnpj) != 14:
            cnpj = m_ctrl.group(1)
        if seq_raw is None:
            seq_raw = m_ctrl.group(2)
        if ano_raw is None:
            ano_raw = m_ctrl.group(3)

    try:
        ano_int = int(str(ano_raw))
        seq_int = int(str(seq_raw))
    except (TypeError, ValueError):
        return None

    if len(cnpj) != 14 or seq_int <= 0 or ano_int < 2000:
        return None

    notice_id = controle or f"{cnpj}-1-{seq_int:06d}/{ano_int}"
    official_url = f"https://pncp.gov.br/app/editais/{cnpj}/{ano_int}/{seq_int}"

    mod_raw = raw.get("modalidadeId", fallback_mod_code)
    try:
        mod_code = int(str(mod_raw))
    except ValueError:
        mod_code = fallback_mod_code
    mod_slug = "dispensa" if mod_code == 8 else "pregao"
    mod_label = "Dispensa Eletrônica" if mod_slug == "dispensa" else "Pregão Eletrônico"

    objeto_raw = str(raw.get("objetoCompra") or "").strip()
    obj_clean = _truncate(objeto_raw, 240)
    norm_obj = _normalize_text(objeto_raw)
    obj_tipo = _classify_objeto(norm_obj)
    cnae_grupos = classify_cnae_groups(norm_obj)

    tags: list[str] = []
    if val <= contratamais_cap and obj_tipo != "obras_engenharia":
        tags.append("contratamais")
    if excl_mei_cap > 0.0 and val <= excl_mei_cap:
        tags.append("excl_mei_2027")
    if excl_me_cap > 0.0 and val <= excl_me_cap:
        tags.append("excl_me_epp")
    if obj_tipo == "servicos_art_18b":
        tags.append("art_18b")
    if bool(raw.get("srp")):
        tags.append("srp")

    pub_raw = str(raw.get("dataPublicacaoPncp") or "")[:10]
    pub = pub_raw if re.match(r"^\d{4}-\d{2}-\d{2}$", pub_raw) else ""

    return {
        "id": notice_id,
        "uf": uf,
        "mun": mun,
        "org": org,
        "mod": mod_slug,
        "mod_label": mod_label,
        "obj": obj_clean,
        "obj_tipo": obj_tipo,
        "cnae_grupos": cnae_grupos,
        "val": f"{val:.2f}",
        "fim": fim_dt.astimezone(BRT_TZ).isoformat(timespec="seconds"),
        "pub": pub,
        "url": official_url,
        "src": _sanitize_source_url(raw.get("linkSistemaOrigem")),
        "tags": tags,
    }


def fetch_pncp_page(
    *,
    data_final_yyyymmdd: str,
    modality_code: int,
    page: int,
    page_size: int = 50,
    timeout: float = 40.0,
    max_attempts: int = 2,
) -> dict[str, Any]:
    """Busca uma página de contratações com propostas abertas na API REST pública do PNCP."""
    params = urllib.parse.urlencode(
        {
            "dataFinal": data_final_yyyymmdd,
            "codigoModalidadeContratacao": str(modality_code),
            "pagina": str(page),
            "tamanhoPagina": str(page_size),
        }
    )
    url = f"{PNCP_PROPOSTA_URL}?{params}"
    req = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": _USER_AGENT},
        method="GET",
    )

    attempts = max(1, max_attempts)
    last_exc: Exception | None = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                if status == 204:
                    return {"data": [], "paginasRestantes": 0}
                body = resp.read().decode("utf-8")
                if not body.strip():
                    return {"data": [], "paginasRestantes": 0}
                parsed = json.loads(body)
                return parsed if isinstance(parsed, dict) else {"data": [], "paginasRestantes": 0}
        except urllib.error.HTTPError as exc:
            if exc.code in (400, 422):
                raise NonRetryablePncpError(f"PNCP HTTP {exc.code} em {url}") from exc
            last_exc = exc
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            last_exc = exc
        if attempt + 1 < attempts:
            time.sleep(1.5)

    raise RuntimeError(f"Falha ao consultar PNCP após {attempts} tentativas: {last_exc}")


def fetch_open_notices(
    *,
    now_utc: datetime | None = None,
    days_ahead: int = 15,
    max_pages_per_modality: int = 35,
    budget_seconds: float = 150.0,
    max_value_brl: float = DEFAULT_MAX_VALUE_BRL,
    max_per_uf: int = 250,
    max_total: int = 3500,
    max_workers: int = 3,
    request_timeout: float = 40.0,
    inter_page_sleep: float = 0.25,
    page_fetcher: Any = None,
) -> tuple[dict[str, list[dict[str, Any]]], bool]:
    """Coleta e classifica editais abertos de Dispensa e Pregão no PNCP dentro do orçamento."""
    now_ref = now_utc or datetime.now(UTC)
    now_brt = now_ref.astimezone(BRT_TZ)
    data_final_str = (now_brt + timedelta(days=days_ahead)).strftime("%Y%m%d")

    params_obj = load_params(now_brt.date())
    cp = params_obj.compras_publicas
    contratamais_cap = float(cp.limite_contratamais_brasil)
    excl_mei_cap = float(cp.limite_exclusivo_mei_art48_iv)
    excl_me_cap = float(cp.limite_exclusivo_me_epp_art48_i)

    fetcher = page_fetcher or fetch_pncp_page
    start = time.monotonic()
    seen_ids: set[str] = set()
    by_uf: dict[str, list[dict[str, Any]]] = {}
    any_page_ok = False
    total_kept = 0

    wave_cap = max(1, max_workers)
    next_page: dict[int, int] = {m: 1 for m in MODALITIES}
    max_page: dict[int, int] = {m: max_pages_per_modality for m in MODALITIES}
    done: dict[int, bool] = {m: False for m in MODALITIES}
    consec_err: dict[int, int] = {m: 0 for m in MODALITIES}

    with concurrent.futures.ThreadPoolExecutor(max_workers=wave_cap) as executor:
        while (
            total_kept < max_total
            and (time.monotonic() - start) < budget_seconds
            and not all(done.values())
        ):
            wave: list[tuple[int, int]] = []
            for mod_code, quota in ((8, 2), (6, 1)):
                taken = 0
                while (
                    len(wave) < wave_cap
                    and taken < quota
                    and not done[mod_code]
                    and next_page[mod_code] <= max_page[mod_code]
                ):
                    wave.append((mod_code, next_page[mod_code]))
                    next_page[mod_code] += 1
                    taken += 1

            while len(wave) < wave_cap:
                added_any = False
                for mod_code in MODALITIES:
                    if (
                        len(wave) < wave_cap
                        and not done[mod_code]
                        and next_page[mod_code] <= max_page[mod_code]
                    ):
                        wave.append((mod_code, next_page[mod_code]))
                        next_page[mod_code] += 1
                        added_any = True
                if not added_any:
                    break

            if not wave:
                break

            futures: list[tuple[int, int, concurrent.futures.Future[dict[str, Any]]]] = [
                (
                    mod_code,
                    page,
                    executor.submit(
                        fetcher,
                        data_final_yyyymmdd=data_final_str,
                        modality_code=mod_code,
                        page=page,
                        timeout=request_timeout,
                    ),
                )
                for mod_code, page in wave
            ]

            for mod_code, page, fut in futures:
                try:
                    payload = fut.result()
                except NonRetryablePncpError as exc:
                    print(
                        f"[pncp] Erro de parâmetro na modalidade {mod_code}: {exc}",
                        file=sys.stderr,
                    )
                    done[mod_code] = True
                    continue
                except Exception as exc:
                    consec_err[mod_code] += 1
                    print(
                        f"[pncp] Erro transitório mod={mod_code} p={page}: {exc}",
                        file=sys.stderr,
                    )
                    if consec_err[mod_code] >= 4:
                        done[mod_code] = True
                    continue

                consec_err[mod_code] = 0
                any_page_ok = True
                items = payload.get("data")
                if not isinstance(items, list) or not items:
                    done[mod_code] = True
                    continue

                for raw_item in items:
                    if not isinstance(raw_item, dict):
                        continue
                    normalized = classify_notice(
                        raw_item,
                        now_ref,
                        max_value_brl=max_value_brl,
                        contratamais_cap=contratamais_cap,
                        excl_mei_cap=excl_mei_cap,
                        excl_me_cap=excl_me_cap,
                        fallback_mod_code=mod_code,
                    )
                    if normalized is None:
                        continue
                    nid = str(normalized["id"])
                    if nid in seen_ids:
                        continue
                    seen_ids.add(nid)
                    uf_bucket = by_uf.setdefault(str(normalized["uf"]), [])
                    uf_bucket.append(normalized)
                    total_kept += 1

                remaining_raw = payload.get("paginasRestantes")
                try:
                    remaining = int(str(remaining_raw)) if remaining_raw is not None else 0
                except ValueError:
                    remaining = 0
                if remaining_raw is not None:
                    max_page[mod_code] = min(max_page[mod_code], page + max(0, remaining))
                if remaining <= 0 or bool(payload.get("empty")):
                    done[mod_code] = True

            if (
                inter_page_sleep > 0
                and not all(done.values())
                and total_kept < max_total
                and (time.monotonic() - start) < budget_seconds
            ):
                time.sleep(inter_page_sleep)

    for uf, rows in list(by_uf.items()):
        rows.sort(key=lambda r: str(r.get("fim") or ""))
        if len(rows) > max_per_uf:
            by_uf[uf] = rows[:max_per_uf]

    return by_uf, any_page_ok


def load_fallback_snapshot(
    fallback_base_url: str,
    now_utc: datetime,
    *,
    timeout: float = 12.0,
) -> tuple[dict[str, list[dict[str, Any]]], str] | None:
    """Baixa o snapshot anterior publicado no GitHub Pages e descarta prazos já encerrados."""
    base = fallback_base_url.rstrip("/")
    req_meta = urllib.request.Request(
        f"{base}/meta.json",
        headers={"Accept": "application/json", "User-Agent": _USER_AGENT},
    )
    try:
        with urllib.request.urlopen(req_meta, timeout=timeout) as resp:
            meta = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print(f"[pncp] Fallback meta indisponível ({base}): {exc}", file=sys.stderr)
        return None

    if not isinstance(meta, dict) or not isinstance(meta.get("counts"), dict):
        return None

    updated_at = str(meta.get("updated_at") or now_utc.astimezone(BRT_TZ).isoformat())
    counts: dict[str, Any] = meta["counts"]
    by_uf: dict[str, list[dict[str, Any]]] = {}

    for uf, cnt_raw in counts.items():
        if uf not in _VALID_UF_SET:
            continue
        try:
            if int(cnt_raw) <= 0:
                continue
        except (TypeError, ValueError):
            continue
        req_uf = urllib.request.Request(
            f"{base}/{uf}.json",
            headers={"Accept": "application/json", "User-Agent": _USER_AGENT},
        )
        try:
            with urllib.request.urlopen(req_uf, timeout=timeout) as resp:
                rows = json.loads(resp.read().decode("utf-8"))
        except Exception:
            continue
        if not isinstance(rows, list):
            continue
        still_open: list[dict[str, Any]] = []
        for item in rows:
            if not isinstance(item, dict):
                continue
            fim_dt = _parse_iso_dt(item.get("fim"))
            if fim_dt is not None and fim_dt.astimezone(UTC) > now_utc.astimezone(UTC):
                still_open.append(item)
        if still_open:
            still_open.sort(key=lambda r: str(r.get("fim") or ""))
            by_uf[uf] = still_open

    if not by_uf:
        return None
    return by_uf, updated_at


def _build_rss_xml(by_uf: dict[str, list[dict[str, Any]]], updated_at: str) -> str:
    all_items: list[dict[str, Any]] = []
    for rows in by_uf.values():
        all_items.extend(rows)
    all_items.sort(key=lambda r: str(r.get("fim") or ""))
    top_items = all_items[:50]

    rss = ET.Element("rss", version="2.0")
    channel = ET.SubElement(rss, "channel")
    ET.SubElement(channel, "title").text = "mei-br — Radar PNCP para MEI e ME (Até R$ 110 mil)"
    ET.SubElement(channel, "link").text = f"{SITE_BASE_URL}/vender-governo/"
    ET.SubElement(channel, "description").text = (
        "Dispensas Eletrônicas e Pregões abertos no PNCP com valor até R$ 110 mil "
        "classificados para MEI/ME (Contrata+Brasil, art. 48 I/IV e art. 18-B)."
    )
    ET.SubElement(channel, "language").text = "pt-BR"

    parsed_upd = _parse_iso_dt(updated_at) or datetime.now(BRT_TZ)
    ET.SubElement(channel, "lastBuildDate").text = email.utils.format_datetime(parsed_upd)

    for row in top_items:
        item_el = ET.SubElement(channel, "item")
        val_fmt = f"R$ {str(row.get('val') or '0.00').replace('.', ',')}"
        mun = str(row.get("mun") or "").strip()
        loc = f"{row['uf']}/{mun}" if mun else str(row["uf"])
        ET.SubElement(item_el, "title").text = f"[{loc}] {val_fmt} — {row['mod_label']}"
        ET.SubElement(item_el, "link").text = str(row["url"])
        guid_el = ET.SubElement(item_el, "guid", isPermaLink="false")
        guid_el.text = str(row["id"])
        fim_dt = _parse_iso_dt(row.get("fim"))
        if fim_dt is not None:
            ET.SubElement(item_el, "pubDate").text = email.utils.format_datetime(fim_dt)
        tags_txt = ", ".join(str(t) for t in row.get("tags", []))
        ET.SubElement(item_el, "description").text = (
            f"Órgão: {row['org']} | Objeto: {row['obj']} | "
            f"Encerra em: {row['fim']} | Tags: {tags_txt or 'geral'}"
        )

    ET.indent(rss, space="  ")
    xml_body = ET.tostring(rss, encoding="unicode")
    return f'<?xml version="1.0" encoding="UTF-8"?>\n{xml_body}\n'


def write_snapshot(
    output_dir: Path,
    by_uf: dict[str, list[dict[str, Any]]],
    *,
    updated_at: str,
    status: str,
    max_value_brl: float = DEFAULT_MAX_VALUE_BRL,
    rss_path: Path | None = None,
) -> dict[str, Any]:
    """Grava meta.json, arquivos JSON por UF (removendo obsoletos) e feed RSS opcional."""
    output_dir.mkdir(parents=True, exist_ok=True)
    for stale in output_dir.glob("*.json"):
        if stale.stem in _VALID_UF_SET and stale.stem not in by_uf:
            stale.unlink()

    counts: dict[str, int] = {}
    total = 0
    for uf in sorted(by_uf):
        rows = by_uf[uf]
        if not rows:
            continue
        counts[uf] = len(rows)
        total += len(rows)
        (output_dir / f"{uf}.json").write_text(
            json.dumps(rows, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    meta: dict[str, Any] = {
        "schema": "mei-br-pncp-v1",
        "updated_at": updated_at,
        "source": "PNCP /api/consulta/v1/contratacoes/proposta",
        "status": status,
        "max_value_brl": int(max_value_brl),
        "total": total,
        "counts": counts,
    }
    (output_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    if rss_path is not None:
        rss_path.parent.mkdir(parents=True, exist_ok=True)
        rss_path.write_text(_build_rss_xml(by_uf, updated_at), encoding="utf-8")

    return meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Gera snapshot enxuto por UF de editais abertos no PNCP para MEI/ME."
    )
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--rss-path", type=Path, default=None)
    parser.add_argument("--fallback-base-url", type=str, default=None)
    parser.add_argument("--days-ahead", type=int, default=15)
    parser.add_argument("--max-pages", type=int, default=35)
    parser.add_argument("--budget-seconds", type=float, default=150.0)
    parser.add_argument("--max-workers", type=int, default=3)
    parser.add_argument("--timeout", type=float, default=40.0)
    parser.add_argument("--max-value-brl", type=float, default=DEFAULT_MAX_VALUE_BRL)
    args = parser.parse_args(argv)

    now_utc = datetime.now(UTC)
    now_brt_iso = now_utc.astimezone(BRT_TZ).isoformat(timespec="seconds")

    by_uf, any_page_ok = fetch_open_notices(
        now_utc=now_utc,
        days_ahead=args.days_ahead,
        max_pages_per_modality=args.max_pages,
        budget_seconds=args.budget_seconds,
        max_value_brl=args.max_value_brl,
        max_workers=args.max_workers,
        request_timeout=args.timeout,
    )

    total_live = sum(len(v) for v in by_uf.values())
    status = "ok"
    updated_at = now_brt_iso

    if (not any_page_ok or total_live == 0) and args.fallback_base_url:
        fallback = load_fallback_snapshot(args.fallback_base_url, now_utc)
        if fallback is not None:
            by_uf, updated_at = fallback
            status = "fallback_cache"
            print(
                f"[pncp] Usando fallback em cache ({sum(len(v) for v in by_uf.values())} editais).",
                file=sys.stderr,
            )
        elif not any_page_ok:
            status = "unavailable"
    elif not any_page_ok:
        status = "unavailable"

    meta = write_snapshot(
        args.output_dir,
        by_uf,
        updated_at=updated_at,
        status=status,
        max_value_brl=args.max_value_brl,
        rss_path=args.rss_path,
    )
    print(
        f"OK [pncp]: status={meta['status']} total={meta['total']} ufs={len(meta['counts'])} "
        f"updated_at={meta['updated_at']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
