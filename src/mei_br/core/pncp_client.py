"""Cliente somente-leitura e zero-PII para os shards estaticos do Radar PNCP (GitHub Pages)."""

from __future__ import annotations

import json
import os
import re
import time
import urllib.parse
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, cast

from mei_br import __version__
from mei_br.core.citations import AVISO_LEGAL_MEI
from mei_br.core.money import ZERO, quantize_brl
from mei_br.core.zero_pii import detect_pii_in_string
from mei_br.models import PncpBuscaInput, PncpBuscaResult, PncpEditalResumo, UfBrasil
from mei_br.params import AnexoXICatalog, load_anexo_xi_catalog
from mei_br.rules.cnae_anexo_xi import normalize_search_text

DEFAULT_PNCP_BASE_URL = "https://vstiago.github.io/mei-br/data/pncp"
MAX_PNCP_RESPONSE_BYTES = 2 * 1024 * 1024
_CACHE_TTL_SECONDS = 300.0
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})

VALID_PNCP_UFS: tuple[str, ...] = (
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
_VALID_UF_SET = frozenset(VALID_PNCP_UFS)

PncpFetcher = Callable[[str, float], Any]

CNAE_SECTOR_GROUPS: tuple[dict[str, Any], ...] = (
    {
        "id": "obras_manutencao",
        "label": "Obras, Eletrica, Hidraulica & Pintura (Art. 18-B)",
        "divisions": ("25", "43"),
        "keywords": (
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
    },
    {
        "id": "manutencao_veiculos",
        "label": "Oficina, Auto Eletrica, Funilaria & Borracharia",
        "divisions": ("29", "45"),
        "keywords": (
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
    },
    {
        "id": "ti_telecom_grafica",
        "label": "TI, Telecom, Grafica, Foto & Publicidade",
        "divisions": ("18", "58", "59", "61", "63", "73", "74"),
        "keywords": (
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
    },
    {
        "id": "alimentos_eventos",
        "label": "Alimentacao, Marmitas, Buffet & Eventos",
        "divisions": ("01", "03", "08", "10", "11", "12", "55", "56", "90", "93"),
        "keywords": (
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
    },
    {
        "id": "comercio_suprimentos",
        "label": "Comercio, Papelaria, Suprimentos & Materiais",
        "divisions": ("47",),
        "keywords": (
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
    },
    {
        "id": "vestuario_textil_moveis",
        "label": "Confeccao, Costura, Moveis & Marcenaria",
        "divisions": ("13", "14", "15", "16", "17", "22", "23", "27", "31", "32"),
        "keywords": (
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
    },
    {
        "id": "maquinas_reparos",
        "label": "Manutencao de Maquinas, Clima & Eletronicos",
        "divisions": ("33", "95"),
        "keywords": (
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
    },
    {
        "id": "transporte_logistica",
        "label": "Transporte, Fretes, Entregas & Logistica",
        "divisions": ("36", "49", "50", "52", "53"),
        "keywords": (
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
    },
    {
        "id": "limpeza_jardinagem_apoio",
        "label": "Limpeza, Jardinagem, Residuos & Apoio Adm.",
        "divisions": ("37", "38", "77", "80", "81", "82", "97"),
        "keywords": (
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
    },
    {
        "id": "educacao_servicos_pessoais",
        "label": "Cursos, Oficinas, Viagens & Servicos Pessoais",
        "divisions": ("79", "85", "87", "96"),
        "keywords": (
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
    },
)

EXACT_SHORT_SECTOR_KWS: frozenset[str] = frozenset(
    {"epi", "obra", "poda", "pneu", "carne", "cftv", "frota"}
)

CNAE_STOPWORDS: frozenset[str] = frozenset(
    {
        "independente",
        "servicos",
        "servico",
        "comercio",
        "varejista",
        "atacadista",
        "fabricacao",
        "outras",
        "outros",
        "outra",
        "outro",
        "artigos",
        "produtos",
        "materiais",
        "especificados",
        "especificadas",
        "para",
        "sobre",
        "pecas",
        "geral",
        "comercializacao",
        "atividades",
    }
)

_CNAE_GROUP_MAP: dict[str, dict[str, Any]] = {str(g["id"]): g for g in CNAE_SECTOR_GROUPS}
_CNAE_DIVISION_TO_GROUP: dict[str, str] = {}
_CNAE_GROUP_REGEX: dict[str, re.Pattern[str]] = {}

for _grp in CNAE_SECTOR_GROUPS:
    _gid = str(_grp["id"])
    for _div in _grp["divisions"]:
        _CNAE_DIVISION_TO_GROUP[str(_div)] = _gid
    _alts: list[str] = []
    for _kw in _grp["keywords"]:
        _esc = re.escape(str(_kw))
        if _kw in EXACT_SHORT_SECTOR_KWS:
            _alts.append(rf"\b{_esc}\b")
        elif " " in _kw:
            _alts.append(rf"\b{_esc}")
        else:
            _alts.append(rf"\b{_esc}\w*")
    _CNAE_GROUP_REGEX[_gid] = re.compile("|".join(_alts))

_PNCP_CACHE: dict[str, tuple[float, Any]] = {}


def clear_pncp_cache() -> None:
    """Limpa o cache em memoria das respostas PNCP (util em testes)."""
    _PNCP_CACHE.clear()


def _validate_pncp_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url.strip())
    scheme = parsed.scheme.lower()
    if parsed.username or parsed.password:
        raise ValueError("URL PNCP com credenciais embutidas rejeitada por seguranca.")
    hostname = (parsed.hostname or "").lower()
    if scheme == "https":
        if not hostname:
            raise ValueError("URL PNCP HTTPS invalida: host ausente.")
        return url.strip()
    if scheme == "http" and hostname in _LOOPBACK_HOSTS:
        return url.strip()
    raise ValueError(
        f"Esquema/host PNCP nao permitido: '{url}'. Use apenas HTTPS (ou HTTP loopback local)."
    )


def _resolve_base_url(base_url: str | None = None) -> str:
    raw = base_url or os.environ.get("MEI_BR_PNCP_BASE_URL") or DEFAULT_PNCP_BASE_URL
    return _validate_pncp_url(raw).rstrip("/")


def validate_uf(uf: str) -> str:
    """Valida que a sigla UF e uma das 27 unidades federativas e nao contem PII."""
    raw = str(uf or "").strip()
    pii_reason = detect_pii_in_string(raw)
    if pii_reason:
        raise ValueError(f"Parametro UF rejeitado pela politica zero-PII: {pii_reason}")
    upper = raw.upper()
    if upper not in _VALID_UF_SET:
        raise ValueError(
            f"UF invalida para o Radar PNCP: '{uf}'. "
            "Informe uma sigla brasileira (ex.: SP, MG, BA)."
        )
    return upper


def _default_fetcher(url: str, timeout: float) -> Any:
    safe_url = _validate_pncp_url(url)
    req = urllib.request.Request(
        safe_url,
        headers={
            "Accept": "application/json",
            "User-Agent": f"mei-br/{__version__}",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw_bytes = resp.read(MAX_PNCP_RESPONSE_BYTES + 1)
    if len(raw_bytes) > MAX_PNCP_RESPONSE_BYTES:
        raise ValueError(f"Resposta PNCP excede o limite de {MAX_PNCP_RESPONSE_BYTES} bytes.")
    return json.loads(raw_bytes.decode("utf-8"))


def _fetch_json_cached(
    url: str,
    *,
    timeout: float = 8.0,
    fetcher: PncpFetcher | None = None,
) -> Any:
    if fetcher is not None:
        res = fetcher(url, timeout)
        if isinstance(res, (bytes, bytearray)):
            return json.loads(res.decode("utf-8"))
        if isinstance(res, str):
            return json.loads(res)
        return res

    now = time.monotonic()
    cached = _PNCP_CACHE.get(url)
    if cached is not None and (now - cached[0]) < _CACHE_TTL_SECONDS:
        return cached[1]

    data = _default_fetcher(url, timeout)
    _PNCP_CACHE[url] = (now, data)
    return data


def _tokenize_keywords(text: str) -> list[str]:
    cleaned = re.sub(r"[^a-z0-9]+", " ", normalize_search_text(text))
    return [tok for tok in cleaned.split() if len(tok) >= 4 and tok not in CNAE_STOPWORDS]


def classify_notice_cnae_groups(notice: dict[str, Any]) -> list[str]:
    """Classifica o objeto de um edital nos grupos setoriais do Radar PNCP."""
    existing = notice.get("cnae_grupos")
    if isinstance(existing, list) and existing:
        valid = [str(g) for g in existing if str(g) in _CNAE_GROUP_MAP]
        if valid:
            return valid
    norm_obj = normalize_search_text(str(notice.get("obj") or ""))
    if not norm_obj:
        return []
    out: list[str] = []
    for gid in sorted(_CNAE_GROUP_REGEX):
        if _CNAE_GROUP_REGEX[gid].search(norm_obj):
            out.append(gid)
    return out[:4]


def resolve_cnae_profile(
    cnae_query: str = "",
    catalog: AnexoXICatalog | None = None,
    cnae_group: str = "all",
) -> dict[str, Any] | None:
    """Resolve o perfil setorial e palavras-chave a partir de CNAE, ocupacao ou grupo."""
    q_norm = normalize_search_text(cnae_query)
    q_digits = re.sub(r"\D", "", str(cnae_query or ""))
    has_group = bool(cnae_group and cnae_group != "all" and cnae_group in _CNAE_GROUP_MAP)
    if not q_norm and not q_digits and not has_group:
        return None

    target_groups: list[str] = []
    occ_tokens: list[str] = []
    raw_tokens = list(dict.fromkeys(_tokenize_keywords(q_norm)))
    query_all_tokens = [
        tok
        for tok in re.sub(r"[^a-z0-9]+", " ", q_norm).split()
        if len(tok) >= 3 and tok != "independente"
    ]

    has_art_18b = False
    has_icms = False
    has_iss = False
    matched_catalog_count = 0

    if has_group and cnae_group not in target_groups:
        target_groups.append(cnae_group)
    if len(q_digits) >= 2 and q_digits[:2] in _CNAE_DIVISION_TO_GROUP:
        div_grp = _CNAE_DIVISION_TO_GROUP[q_digits[:2]]
        if div_grp not in target_groups:
            target_groups.append(div_grp)

    ocupacoes = catalog.ocupacoes if catalog is not None else ()
    if ocupacoes and (len(q_digits) >= 4 or query_all_tokens):
        hits: list[tuple[int, Any, str]] = []
        for item in ocupacoes:
            cnae_digits = re.sub(r"\D", "", item.cnae)
            occ_norm = normalize_search_text(f"{item.ocupacao} {item.descricao_cnae}")
            rank = 0
            if len(q_digits) >= 4 and cnae_digits == q_digits:
                rank = 100
            elif len(q_digits) >= 4 and cnae_digits.startswith(q_digits):
                rank = 80
            elif query_all_tokens:
                count = sum(1 for tok in query_all_tokens if tok in occ_norm)
                if count == len(query_all_tokens):
                    rank = 60 + min(20, count * 5)
                elif count > 0 and len(query_all_tokens) > 1:
                    rank = 20 * count
            if rank > 0:
                hits.append((rank, item, cnae_digits))
        hits.sort(key=lambda h: -h[0])
        for _, hit_item, hit_digits in hits[:12]:
            matched_catalog_count += 1
            div = hit_digits[:2]
            if div in _CNAE_DIVISION_TO_GROUP:
                grp_id = _CNAE_DIVISION_TO_GROUP[div]
                if grp_id not in target_groups:
                    target_groups.append(grp_id)
            if hit_item.art_18b_inss_20:
                has_art_18b = True
            if hit_item.icms:
                has_icms = True
            if hit_item.iss:
                has_iss = True
            for tok in _tokenize_keywords(f"{hit_item.ocupacao} {hit_item.descricao_cnae}"):
                if tok not in occ_tokens:
                    occ_tokens.append(tok)

    sector_keywords: list[str] = []
    for gid in target_groups:
        grp = _CNAE_GROUP_MAP.get(gid)
        if grp is not None:
            for kw in grp["keywords"]:
                if kw not in sector_keywords:
                    sector_keywords.append(str(kw))

    return {
        "active": True,
        "query": str(cnae_query or "").strip(),
        "group": cnae_group if has_group else "all",
        "target_groups": target_groups,
        "occ_tokens": occ_tokens[:18],
        "raw_tokens": raw_tokens,
        "sector_keywords": sector_keywords,
        "matched_catalog_count": matched_catalog_count,
        "has_art_18b": has_art_18b,
        "has_icms": has_icms,
        "has_iss": has_iss,
    }


def score_notice_for_cnae(
    notice: dict[str, Any],
    profile: dict[str, Any] | None,
) -> dict[str, Any] | None:
    """Pontua aderencia (0..100) entre um edital e o perfil CNAE/setorial informado."""
    if not profile or not profile.get("active"):
        return None
    hay = normalize_search_text(f"{notice.get('obj') or ''} {notice.get('org') or ''}")
    notice_groups = classify_notice_cnae_groups(notice)
    matched_groups = [g for g in profile["target_groups"] if g in notice_groups]

    score = 0
    matched_terms: list[str] = []
    if matched_groups:
        score += 35

    unique_tokens = list(dict.fromkeys([*profile["occ_tokens"], *profile["raw_tokens"]]))
    token_pts = 0
    for tok in unique_tokens:
        stem = tok[:6] if len(tok) >= 6 else tok
        if re.search(rf"\b{re.escape(stem)}", hay):
            matched_terms.append(tok)
            if token_pts < 45:
                token_pts += 30
    score += min(45, token_pts)

    kw_pts = 0
    for kw in profile["sector_keywords"]:
        esc_kw = re.escape(kw)
        pat = rf"\b{esc_kw}\b" if kw in EXACT_SHORT_SECTOR_KWS else rf"\b{esc_kw}"
        if re.search(pat, hay):
            if kw not in matched_terms:
                matched_terms.append(kw)
            if kw_pts < 30:
                kw_pts += 15
    score += min(30, kw_pts)

    if not matched_groups and not matched_terms:
        return None

    tags = notice.get("tags") or []
    is_art_18b = notice.get("obj_tipo") == "servicos_art_18b" or (
        isinstance(tags, list) and "art_18b" in tags
    )
    if profile["has_art_18b"] and is_art_18b:
        score += 15

    obj_tipo = notice.get("obj_tipo")
    is_goods = obj_tipo == "bens_comuns"
    is_service = obj_tipo in ("servicos_comuns", "servicos_art_18b")
    if (profile["has_icms"] and is_goods) or (profile["has_iss"] and is_service):
        score += 10

    capped = min(100, score)
    if capped <= 0:
        return None
    label = "Alta aderencia" if capped >= 60 else ("Boa aderencia" if capped >= 30 else "Parcial")
    return {
        "score": capped,
        "matched_terms": matched_terms[:5],
        "matched_groups": matched_groups,
        "label": label,
    }


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def _parse_valor_decimal(raw: Any) -> Decimal:
    try:
        val = Decimal(str(raw if raw is not None else "0"))
    except (InvalidOperation, ValueError):
        return ZERO
    if val < ZERO:
        return ZERO
    return quantize_brl(val)


def fetch_pncp_index(
    *,
    base_url: str | None = None,
    timeout: float = 8.0,
    fetcher: PncpFetcher | None = None,
) -> dict[str, Any]:
    """Busca o indice agregado (`meta.json`) dos shards PNCP com fallback gracioso offline."""
    meta_url = f"{_resolve_base_url(base_url)}/meta.json"
    try:
        payload = _fetch_json_cached(meta_url, timeout=timeout, fetcher=fetcher)
    except Exception as exc:
        return {
            "status": "offline_fallback",
            "schema": "mei-br-pncp-v1",
            "fonte_url": meta_url,
            "atualizado_em": None,
            "total": 0,
            "counts": {},
            "aviso": f"Indice PNCP temporariamente indisponivel ({exc}).",
        }

    if not isinstance(payload, dict) or not isinstance(payload.get("counts"), dict):
        return {
            "status": "offline_fallback",
            "schema": "mei-br-pncp-v1",
            "fonte_url": meta_url,
            "atualizado_em": None,
            "total": 0,
            "counts": {},
            "aviso": "Formato inesperado no indice PNCP.",
        }

    return {
        "status": "ok",
        "schema": str(payload.get("schema") or "mei-br-pncp-v1"),
        "fonte_url": meta_url,
        "atualizado_em": payload.get("updated_at"),
        "source": payload.get("source"),
        "max_value_brl": payload.get("max_value_brl"),
        "total": int(payload.get("total") or 0),
        "counts": dict(payload["counts"]),
    }


def fetch_pncp_uf(
    uf: str,
    *,
    base_url: str | None = None,
    timeout: float = 8.0,
    fetcher: PncpFetcher | None = None,
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    """Busca editais abertos por UF (`{UF}.json`), filtrando encerrados e fallbacks offline."""
    uf_clean = validate_uf(uf)
    uf_url = f"{_resolve_base_url(base_url)}/{uf_clean}.json"
    ref_now = (now_utc or datetime.now(UTC)).astimezone(UTC)

    try:
        rows = _fetch_json_cached(uf_url, timeout=timeout, fetcher=fetcher)
    except Exception as exc:
        return {
            "status": "offline_fallback",
            "uf": uf_clean,
            "fonte_url": uf_url,
            "total": 0,
            "editais": [],
            "aviso": f"Feed PNCP de {uf_clean} temporariamente indisponivel ({exc}).",
        }

    if not isinstance(rows, list):
        return {
            "status": "offline_fallback",
            "uf": uf_clean,
            "fonte_url": uf_url,
            "total": 0,
            "editais": [],
            "aviso": f"Formato inesperado no shard PNCP de {uf_clean}.",
        }

    open_rows: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        fim_dt = _parse_iso_dt(row.get("fim"))
        if fim_dt is not None and fim_dt.astimezone(UTC) > ref_now:
            open_rows.append(row)

    open_rows.sort(key=lambda r: str(r.get("fim") or ""))
    return {
        "status": "ok",
        "uf": uf_clean,
        "fonte_url": uf_url,
        "total": len(open_rows),
        "editais": open_rows,
    }


def search_pncp_notices(
    entrada: PncpBuscaInput,
    *,
    base_url: str | None = None,
    timeout: float = 8.0,
    fetcher: PncpFetcher | None = None,
    now_utc: datetime | None = None,
) -> PncpBuscaResult:
    """Filtra e ranqueia editais abertos do PNCP para uma UF com aderencia CNAE/Anexo XI."""
    uf_clean = validate_uf(entrada.uf)
    meta = fetch_pncp_index(base_url=base_url, timeout=timeout, fetcher=fetcher)
    uf_data = fetch_pncp_uf(
        uf_clean,
        base_url=base_url,
        timeout=timeout,
        fetcher=fetcher,
        now_utc=now_utc,
    )
    fonte_url = str(uf_data["fonte_url"])
    atualizado_em = str(meta["atualizado_em"]) if meta.get("atualizado_em") else None
    alertas: list[str] = []

    if uf_data["status"] != "ok":
        alertas.append(
            str(
                uf_data.get("aviso")
                or f"Feed PNCP offline para {uf_clean}; tente novamente mais tarde."
            )
        )
        return PncpBuscaResult(
            status="offline_fallback",
            uf=cast(UfBrasil, uf_clean),
            atualizado_em=atualizado_em,
            fonte_url=fonte_url,
            total_disponivel_uf=0,
            total_filtrado=0,
            editais=[],
            alertas=alertas,
            aviso_legal=AVISO_LEGAL_MEI,
        )

    raw_rows: list[dict[str, Any]] = uf_data["editais"]
    catalog = load_anexo_xi_catalog()
    profile = resolve_cnae_profile(
        entrada.cnae_ou_ocupacao,
        catalog=catalog,
        cnae_group=entrada.grupo_setorial,
    )
    query_tokens = [tok for tok in normalize_search_text(entrada.consulta).split() if tok]

    matched: list[tuple[int, str, PncpEditalResumo]] = []
    for row in raw_rows:
        if entrada.modalidade != "todas" and str(row.get("mod") or "") != entrada.modalidade:
            continue
        tags_raw = row.get("tags")
        tags = [str(t) for t in tags_raw] if isinstance(tags_raw, list) else []
        if entrada.tag != "todas" and entrada.tag not in tags:
            continue
        val_dec = _parse_valor_decimal(row.get("val"))
        if entrada.valor_maximo is not None and val_dec > entrada.valor_maximo:
            continue
        if query_tokens:
            hay = normalize_search_text(
                f"{row.get('mun') or ''} {row.get('org') or ''} "
                f"{row.get('obj') or ''} {row.get('mod_label') or ''}"
            )
            if not all(tok in hay for tok in query_tokens):
                continue

        cnae_grupos = classify_notice_cnae_groups(row)
        cnae_match = score_notice_for_cnae(row, profile)
        if profile is not None and profile["active"] and cnae_match is None:
            continue

        score_val = int(cnae_match["score"]) if cnae_match is not None else 0
        edital = PncpEditalResumo(
            id=str(row.get("id") or ""),
            uf=str(row.get("uf") or uf_clean),
            municipio=str(row.get("mun") or ""),
            orgao=str(row.get("org") or ""),
            objeto=str(row.get("obj") or ""),
            modalidade=str(row.get("mod") or ""),
            modalidade_label=str(row.get("mod_label") or ""),
            valor_estimado=val_dec,
            encerramento_iso=str(row.get("fim") or ""),
            objeto_tipo=str(row.get("obj_tipo") or "servicos_comuns"),
            tags=tags,
            cnae_grupos=cnae_grupos,
            url_pncp=str(row.get("url") or row.get("url_pncp") or ""),
            aderencia_cnae_score=score_val if cnae_match is not None else None,
            aderencia_cnae_label=str(cnae_match["label"]) if cnae_match is not None else None,
            termos_cnae_encontrados=(
                list(cnae_match["matched_terms"]) if cnae_match is not None else []
            ),
        )
        matched.append((score_val, edital.encerramento_iso, edital))

    if profile is not None and profile["active"]:
        matched.sort(key=lambda item: (-item[0], item[1]))
    else:
        matched.sort(key=lambda item: item[1])

    selected = [item[2] for item in matched[: entrada.limite]]
    if any("art_18b" in e.tags or e.objeto_tipo == "servicos_art_18b" for e in selected):
        alertas.append(
            "Ha editais com flag Art. 18-B: como MEI de construcao/eletrica/limpeza/"
            "vigilancia, o orgao contratante recolhe 20% INSS patronal; valide o preco em "
            "`simular_preco_e_nf_mei` e `avaliar_venda_governo_mei`."
        )
    if not selected:
        alertas.append(f"Nenhum edital aberto encontrado em {uf_clean} para os filtros informados.")

    return PncpBuscaResult(
        status="ok",
        uf=cast(UfBrasil, uf_clean),
        atualizado_em=atualizado_em,
        fonte_url=fonte_url,
        total_disponivel_uf=len(raw_rows),
        total_filtrado=len(matched),
        editais=selected,
        alertas=alertas,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = [
    "CNAE_SECTOR_GROUPS",
    "CNAE_STOPWORDS",
    "DEFAULT_PNCP_BASE_URL",
    "EXACT_SHORT_SECTOR_KWS",
    "MAX_PNCP_RESPONSE_BYTES",
    "VALID_PNCP_UFS",
    "PncpFetcher",
    "classify_notice_cnae_groups",
    "clear_pncp_cache",
    "fetch_pncp_index",
    "fetch_pncp_uf",
    "resolve_cnae_profile",
    "score_notice_for_cnae",
    "search_pncp_notices",
    "validate_uf",
]
