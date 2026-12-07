"""Importador oficial do Anexo XI da Resolução CGSN nº 140/2018 (Receita Federal).

Extrai geometricamente por coordenadas PDF as 471 ocupações permitidas ao MEI
(467 na Tabela A e 4 na Tabela B — MEI Caminhoneiro) a partir do PDF oficial da RFB,
aplica enriquecimentos legais determinísticos (art. 18-B da LC nº 123/2006, anexo de
referência no Simples Nacional e alerta sanitário/bombeiros) e grava
`src/mei_br/data/anexo_xi.json`.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import ssl
import urllib.request
from pathlib import Path
from typing import Any, Literal

from pypdf import PdfReader

OFFICIAL_ANEXO_XI_URL = (
    "https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/anexo_xi.pdf"
)
ROOT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT_DIR / "src" / "mei_br" / "data" / "anexo_xi.json"

_CNAE_RE = re.compile(r"^\d{4}-\d/\d{2}$")

# Ocupações comuns vedadas ao MEI (para resposta educativa com alternativa no Simples Nacional)
CURATED_VEDADAS: list[dict[str, Any]] = [
    {
        "termo": "Programador / Desenvolvedor de Software / TI",
        "aliases": [
            "programador",
            "desenvolvedor",
            "software",
            "engenharia de software",
            "analista de sistemas",
            "ciencia de dados",
            "cientista de dados",
            "dev",
            "ti",
            "saas",
            "web developer",
        ],
        "motivo_vedacao": (
            "Desenvolvimento e programação de sistemas (CNAEs 6201-5, 6202-3, 6203-1, 6204-0, "
            "6209-1) caracterizam atividade intelectual/técnica regulamentada fora do Anexo XI "
            "da Resolução CGSN nº 140/2018 (o MEI só admite reparação/manutenção de hardware e "
            "digitação/edição básica)."
        ),
        "alternativa_legal": (
            "Abrir Microempresa (SLU/LTDA) no Simples Nacional: Anexo V (15,5% inicial) ou "
            "Anexo III (6,0% inicial) utilizando o Fator R >= 28% com pró-labore."
        ),
    },
    {
        "termo": "Contador / Técnico em Contabilidade",
        "aliases": ["contador", "contabilidade", "contabil", "escritorio contabil"],
        "motivo_vedacao": (
            "Atividade intelectual regulamentada pelo CFC (CNAE 6920-6/01), vedada ao SIMEI "
            "conforme LC nº 123/2006, art. 18-A e Anexo XI da Res. CGSN nº 140/2018."
        ),
        "alternativa_legal": "Microempresa (ME) no Simples Nacional — Anexo III (6,0% inicial).",
    },
    {
        "termo": "Advogado / Escritório de Advocacia",
        "aliases": ["advogado", "advocacia", "juridico", "oab"],
        "motivo_vedacao": (
            "Profissão intelectual regulamentada pelo Estatuto da OAB (CNAE 6911-7/01), "
            "vedada ao MEI."
        ),
        "alternativa_legal": (
            "Sociedade Individual de Advocacia no Simples Nacional — Anexo IV (4,5% inicial + CPP "
            "patronal de 20% fora do DAS)."
        ),
    },
    {
        "termo": "Médico / Clínica Médica",
        "aliases": ["medico", "medica", "clinica medica", "medicina", "pediatra", "psiquiatra"],
        "motivo_vedacao": (
            "Profissão intelectual da área da saúde regulamentada pelo CRM, fora do Anexo XI."
        ),
        "alternativa_legal": (
            "Microempresa no Simples Nacional (Anexo III com Fator R >= 28%, ou Anexo V) ou "
            "Equiparação Hospitalar no Lucro Presumido conforme caso."
        ),
    },
    {
        "termo": "Dentista / Odontologia",
        "aliases": ["dentista", "odontologia", "ortodontista", "consultorio odontologico"],
        "motivo_vedacao": (
            "Atividade intelectual regulamentada pelo CFO (CNAE 8630-5/04), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo III (Fator R >= 28%) ou Anexo V.",
    },
    {
        "termo": "Engenheiro / Engenharia",
        "aliases": [
            "engenheiro",
            "engenharia",
            "engenheiro civil",
            "engenheiro eletricista",
            "engenheiro mecanico",
        ],
        "motivo_vedacao": (
            "Profissão técnica/intelectual regulamentada pelo CREA (CNAE 7112-0/00), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Arquiteto / Urbanista",
        "aliases": ["arquiteto", "arquitetura", "urbanismo"],
        "motivo_vedacao": (
            "Atividade intelectual regulamentada pelo CAU (CNAE 7111-1/00), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Psicólogo / Psicanalista / Terapeuta",
        "aliases": ["psicologo", "psicologia", "psicanalista", "terapia", "psicoterapeuta"],
        "motivo_vedacao": (
            "Atividade intelectual regulamentada pelo CRP (CNAE 8650-0/03), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo III (com Fator R >= 28%) ou Anexo V.",
    },
    {
        "termo": "Fisioterapeuta / Terapeuta Ocupacional",
        "aliases": ["fisioterapeuta", "fisioterapia", "pilates"],
        "motivo_vedacao": ("Profissão regulamentada pelo CREFITO (CNAE 8650-0/04), vedada ao MEI."),
        "alternativa_legal": (
            "ME no Simples Nacional — Anexo III direto (art. 18 § 5º-B, XVII, LC 123)."
        ),
    },
    {
        "termo": "Nutricionista",
        "aliases": ["nutricionista", "nutricao"],
        "motivo_vedacao": "Atividade regulamentada pelo CRN (CNAE 8650-0/02), vedada ao MEI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Médico Veterinário",
        "aliases": ["veterinario", "veterinaria", "clinica veterinaria"],
        "motivo_vedacao": (
            "Profissão regulamentada pelo CRMV (CNAE 7500-1/00), vedada ao MEI (banho e tosa "
            "e alojamento de animais domésticos são permitidos sem serviços veterinários)."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Corretor de Imóveis",
        "aliases": ["corretor de imoveis", "imobiliaria", "corretor imobiliario", "creci"],
        "motivo_vedacao": (
            "Intermediação imobiliária regulamentada pelo CRECI (CNAE 6821-8/01), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo III (administração) ou Anexo V.",
    },
    {
        "termo": "Representante Comercial / Intermediação de Negócios",
        "aliases": [
            "representante comercial",
            "representacao comercial",
            "intermediacao",
            "corretor",
        ],
        "motivo_vedacao": (
            "Representação comercial regulamentada pelo CORE (CNAE 4619-2/00), vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Corretor de Seguros / Planos",
        "aliases": ["corretor de seguros", "seguros", "corretora de seguros"],
        "motivo_vedacao": "Corretagem de seguros (CNAE 6622-3/00) não consta do Anexo XI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo III (art. 18 § 5º-B, XVIII, LC 123).",
    },
    {
        "termo": "Consultor Empresarial / Gestão / Financeiro",
        "aliases": [
            "consultor",
            "consultoria",
            "consultoria empresarial",
            "consultor financeiro",
            "bpo",
        ],
        "motivo_vedacao": (
            "Consultoria em gestão empresarial (CNAE 7020-4/00) é atividade intelectual "
            "vedada ao MEI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Personal Trainer / Profissional de Educação Física",
        "aliases": ["personal trainer", "educacao fisica", "academia", "cref"],
        "motivo_vedacao": (
            "Atividade regulamentada pelo CREF (CNAE 9313-1/00 / 8591-1/00). Obs.: instrutores "
            "independentes de artes, música, idiomas e esportes diversos sem conselho têm "
            "códigos próprios, mas educação física regulamentada é vedada."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Publicidade / Agência de Marketing Estratégico",
        "aliases": [
            "agencia de publicidade",
            "marketing digital",
            "gestor de trafego",
            "publicitario",
        ],
        "motivo_vedacao": (
            "Agências de publicidade e consultoria em marketing (CNAEs 7311-4/00 e 7319-0/03) não "
            "constam no Anexo XI (o MEI admite apenas promoção de vendas 7319-0/02 e design "
            "7410-2/99)."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Jornalista",
        "aliases": ["jornalista", "jornalismo", "assessoria de imprensa"],
        "motivo_vedacao": (
            "Atividade jornalística (CNAE 6399-2 / agências de notícias) não está no Anexo XI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Economista / Estatístico / Atuário",
        "aliases": ["economista", "economia", "estatistico", "atuario"],
        "motivo_vedacao": "Profissão intelectual regulamentada, vedada ao MEI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Administrador de Empresas",
        "aliases": ["administrador", "administracao", "cra"],
        "motivo_vedacao": "Atividade regulamentada pelo CRA, fora do Anexo XI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Enfermeiro / Técnico de Enfermagem",
        "aliases": ["enfermeiro", "enfermagem", "tecnico de enfermagem"],
        "motivo_vedacao": "Profissão da saúde regulamentada pelo COREN, vedada ao MEI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo III com Fator R >= 28% ou Anexo V.",
    },
    {
        "termo": "Farmacêutico / Farmácia / Drogaria",
        "aliases": ["farmaceutico", "farmacia", "drogaria", "manipulacao"],
        "motivo_vedacao": "Comércio farmacêutico e farmácia exigem CRF e não constam no Anexo XI.",
        "alternativa_legal": "ME no Simples Nacional — Anexo I (comércio, observando monofásicos).",
    },
    {
        "termo": "Despachante Aduaneiro",
        "aliases": ["despachante aduaneiro", "comercio exterior aduaneiro"],
        "motivo_vedacao": (
            "Atividade aduaneira regulamentada (CNAE 5250-8/02) não consta do Anexo XI."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo III ou V conforme enquadramento.",
    },
    {
        "termo": "Leiloeiro",
        "aliases": ["leiloeiro", "leilao"],
        "motivo_vedacao": (
            "Leiloeiro público/independente não consta do Anexo XI da Res. CGSN 140/2018."
        ),
        "alternativa_legal": "ME no Simples Nacional — Anexo V ou Anexo III via Fator R >= 28%.",
    },
    {
        "termo": "Produtor Rural PJ (Agropecuária Extensiva)",
        "aliases": ["produtor rural", "fazenda", "gado", "soja", "agricultura extensiva"],
        "motivo_vedacao": (
            "Produção agropecuária em geral não integra o SIMEI (exceto casos específicos do "
            "Anexo XI como apicultor, horticultor/viveirista, avicultor/suinocultor ou "
            "agroindústria artesanal rural)."
        ),
        "alternativa_legal": "Produtor Rural Pessoa Física (CAEPF/FUNRURAL + PRONAF) ou ME rural.",
    },
]

# CNAEs explicitamente abrangidos pelo art. 18-B da LC nº 123/2006
# (hidráulica, eletricidade, pintura, alvenaria, carpintaria e manutenção/reparo de veículos)
_ART_18B_CNAES: frozenset[str] = frozenset(
    {
        "4321-5/00",  # eletricidade (regra conservadora no mesmo CNAE)
        "4322-3/01",  # hidráulica
        "4330-4/02",  # carpintaria (instalação portas/janelas/armários)
        "4330-4/04",  # pintura de edifícios
        "4399-1/03",  # alvenaria
        "4520-0/01",
        "4520-0/02",
        "4520-0/03",
        "4520-0/04",
        "4520-0/05",
        "4520-0/06",
        "4520-0/07",
        "4520-0/08",
        "4543-9/00",  # manutenção de motocicletas e motonetas
    }
)


def _is_art_18b(ocupacao: str, cnae: str, iss: bool) -> bool:
    if not iss:
        return False
    if cnae in _ART_18B_CNAES:
        return True
    upper = ocupacao.upper()
    return "CARPINTEIR" in upper and iss


def _classify_simples_anexo(
    cnae: str,
    iss: bool,
    icms: bool,
) -> Literal["anexo_1", "anexo_2", "anexo_3", "anexo_4", "misto"]:
    if iss and icms:
        return "misto"
    if iss:
        if cnae.startswith("43"):
            return "anexo_4"
        return "anexo_3"
    if icms:
        prefix = int(cnae[:2])
        if 10 <= prefix <= 33:
            return "anexo_2"
        return "anexo_1"
    return "anexo_1"


def _classify_alvara(
    ocupacao: str, cnae: str
) -> Literal["baixo_risco_provavel", "verificar_vigilancia_bombeiros"]:
    high_attention_prefixes = (
        "01",
        "10",
        "11",
        "45",
        "472",
        "55",
        "56",
        "86",
        "9602",
        "9603",
        "9609",
    )
    if cnae.startswith(high_attention_prefixes):
        return "verificar_vigilancia_bombeiros"
    upper = ocupacao.upper()
    keywords = (
        "ALIMENT",
        "AÇOUGUE",
        "PASTELEIR",
        "PIZZAIOLO",
        "CONFEITEIR",
        "SORVET",
        "DOUCEIR",
        "CHURRASQUEIR",
        "COZINHEIR",
        "MARMIT",
        "BEBIDA",
        "CABELEIREIR",
        "MANICURE",
        "PEDICURE",
        "ESTETIC",
        "TATUADOR",
        "PODÓLOG",
        "DEPILADOR",
        "QUÍMIC",
        "INFLAM",
        "PERIGOS",
        "GÁS",
        "ANIMAL",
        "ADESTRADOR",
        "BANHO",
        "MECÂNICO",
        "FUNILEIRO",
    )
    if any(kw in upper for kw in keywords):
        return "verificar_vigilancia_bombeiros"
    return "baixo_risco_provavel"


def fetch_official_pdf_bytes(url: str = OFFICIAL_ANEXO_XI_URL) -> bytes:
    """Baixa o PDF oficial da Receita Federal."""
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    req = urllib.request.Request(url, headers={"User-Agent": "mei-br/0.1.0"})
    with urllib.request.urlopen(req, timeout=30, context=ctx) as resp:
        data: bytes = resp.read()
    if not data.startswith(b"%PDF"):
        raise RuntimeError(f"Arquivo obtido de {url} não é um PDF válido.")
    return data


def parse_anexo_xi_pdf(pdf_bytes: bytes) -> dict[str, Any]:
    """Extrai geometricamente todas as linhas do Anexo XI a partir das coordenadas do PDF."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    lines: list[tuple[int, float, list[tuple[float, str]]]] = []

    for pno, page in enumerate(reader.pages):
        frags: list[tuple[float, float, str]] = []

        def visitor(
            text: str,
            _cm: Any,
            tm: list[float],
            _font_dict: Any,
            _font_size: Any,
            bucket: list[tuple[float, float, str]] = frags,
        ) -> None:
            stripped = text.strip()
            if stripped:
                bucket.append((round(float(tm[5]), 1), round(float(tm[4]), 1), stripped))

        page.extract_text(visitor_text=visitor)

        # Agrupar por linha visual (y dentro de 2.0 pt) de cima para baixo (-y)
        frags.sort(key=lambda item: (-item[0], item[1]))
        current_y: float | None = None
        current_items: list[tuple[float, str]] = []
        for y, x, txt in frags:
            if current_y is None or abs(y - current_y) > 2.2:
                if current_items:
                    lines.append((pno, current_y or 0.0, sorted(current_items, key=lambda t: t[0])))
                current_y = y
                current_items = [(x, txt)]
            else:
                current_items.append((x, txt))
        if current_items and current_y is not None:
            lines.append((pno, current_y, sorted(current_items, key=lambda t: t[0])))

    current_tabela: Literal["tabela_a", "tabela_b"] = "tabela_a"
    raw_rows: list[dict[str, Any]] = []
    active_row: dict[str, Any] | None = None

    for _pno, _y, items in lines:
        full_line = " ".join(txt for _, txt in items).strip()

        if full_line == "TABELA A":
            current_tabela = "tabela_a"
            continue
        if full_line == "TABELA B":
            current_tabela = "tabela_b"
            continue
        if (
            full_line == "ANEXO XI"
            or full_line.startswith("(Anexo XI")
            or full_line.startswith("(arts. 100")
            or "Permitidas ao MEI" in full_line
            or ("OCUPAÇÃO" in full_line and "CNAE" in full_line and "ISS" in full_line)
        ):
            continue

        occ_parts: list[str] = []
        cnae_parts: list[str] = []
        desc_parts: list[str] = []
        iss_parts: list[str] = []
        icms_parts: list[str] = []

        for x, txt in items:
            if x < 365.0:
                occ_parts.append(txt)
            elif x < 425.0:
                cnae_parts.append(txt)
            elif x < 704.0:
                desc_parts.append(txt)
            elif x < 740.0 and txt in {"S", "N"}:
                iss_parts.append(txt)
            elif x >= 740.0 and txt in {"S", "N"}:
                icms_parts.append(txt)
            else:
                desc_parts.append(txt)

        occ_str = re.sub(r"\s+", " ", " ".join(occ_parts)).strip()
        cnae_str = re.sub(r"\s+", "", "".join(cnae_parts)).strip()
        desc_str = re.sub(r"\s+", " ", " ".join(desc_parts)).strip()
        iss_str = "".join(iss_parts).strip()
        icms_str = "".join(icms_parts).strip()

        if cnae_str:
            if not _CNAE_RE.fullmatch(cnae_str):
                raise RuntimeError(f"CNAE inesperado no PDF: {cnae_str!r} em linha {full_line!r}")
            if iss_str not in {"S", "N"} or icms_str not in {"S", "N"}:
                raise RuntimeError(
                    f"Flags ISS/ICMS inválidas ({iss_str!r}, {icms_str!r}) para {cnae_str}"
                )
            active_row = {
                "ocupacao": occ_str,
                "cnae": cnae_str,
                "descricao_cnae": desc_str,
                "tabela": current_tabela,
                "iss": iss_str == "S",
                "icms": icms_str == "S",
            }
            raw_rows.append(active_row)
        else:
            if active_row is None:
                raise RuntimeError(f"Linha de continuação sem linha-mãe: {full_line!r}")
            if occ_str:
                active_row["ocupacao"] = f"{active_row['ocupacao']} {occ_str}".strip()
            if desc_str:
                active_row["descricao_cnae"] = f"{active_row['descricao_cnae']} {desc_str}".strip()

    enriched: list[dict[str, Any]] = []
    for row in raw_rows:
        occ = re.sub(r"/\s+", "/", re.sub(r"\s+", " ", str(row["ocupacao"]))).strip()
        desc = re.sub(r"/\s+", "/", re.sub(r"\s+", " ", str(row["descricao_cnae"]))).strip()
        if not occ or not desc:
            raise RuntimeError(f"Linha incompleta após parse: {row!r}")
        cnae = row["cnae"]
        iss = bool(row["iss"])
        icms = bool(row["icms"])
        enriched.append(
            {
                "ocupacao": occ,
                "cnae": cnae,
                "descricao_cnae": desc,
                "tabela": row["tabela"],
                "iss": iss,
                "icms": icms,
                "art_18b_inss_20": _is_art_18b(occ, cnae, iss),
                "simples_anexo_referencia": _classify_simples_anexo(cnae, iss, icms),
                "alvara_atencao": _classify_alvara(occ, cnae),
            }
        )

    total_a = sum(1 for item in enriched if item["tabela"] == "tabela_a")
    total_b = sum(1 for item in enriched if item["tabela"] == "tabela_b")
    if len(enriched) != 471 or total_a != 467 or total_b != 4:
        raise RuntimeError(
            f"Contagem divergente do Anexo XI oficial: total={len(enriched)}, "
            f"A={total_a}, B={total_b} (esperado 471 = 467 + 4)."
        )

    return {
        "fonte": OFFICIAL_ANEXO_XI_URL,
        "versao_normativa": "Resolução CGSN nº 140/2018 (redação até Res. CGSN nº 182/2025)",
        "total_ocupacoes": len(enriched),
        "total_tabela_a": total_a,
        "total_tabela_b": total_b,
        "ocupacoes": enriched,
        "ocupacoes_vedadas": CURATED_VEDADAS,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Importa o Anexo XI oficial da RFB para JSON.")
    parser.add_argument(
        "--pdf-path", type=Path, default=None, help="Caminho local opcional do PDF."
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Destino do JSON.")
    args = parser.parse_args()

    pdf_bytes = args.pdf_path.read_bytes() if args.pdf_path else fetch_official_pdf_bytes()
    payload = parse_anexo_xi_pdf(pdf_bytes)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        f"OK: {payload['total_ocupacoes']} ocupações importadas "
        f"({payload['total_tabela_a']} Tabela A + {payload['total_tabela_b']} Tabela B) "
        f"-> {args.output}"
    )


if __name__ == "__main__":
    main()
