"""Gera páginas full-shell por ferramenta (`_site/<slug>/index.html`), OG cards e sitemap."""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from mei_br import __version__  # noqa: E402
from scripts.web_graphics import (  # noqa: E402
    HOME_OG_SPEC,
    GroupKind,
    OgCardSpec,
    generate_favicon_ico,
    generate_og_images,
)

WEB_DIR = ROOT_DIR / "web"
SITE_BASE_URL = "https://vstiago.github.io/mei-br"
SITEMAP_LASTMOD = "2026-12-15"


@dataclass(frozen=True)
class ToolPageSpec:
    """Metadados, rota estática e cartão social para cada ferramenta do hub `mei-br`."""

    slug: str
    tool_id: str
    num: str
    group: GroupKind
    badge: str
    short_name: str
    title: str
    description: str
    og_highlights: tuple[str, str, str]
    og_stat_eyebrow: str
    og_stat_value: str
    og_stat_caption: str
    og_stat_subnote: str


TOOL_SPECS: tuple[ToolPageSpec, ...] = (
    ToolPageSpec(
        slug="cnae-mei",
        tool_id="cnae",
        num="01",
        group="dia_a_dia",
        badge="01 · DIA A DIA MEI",
        short_name="CNAE & Ocupações Permitidas no MEI (Anexo XI)",
        title="CNAE & Ocupações MEI (Anexo XI Completo) — mei-br",
        description=(
            "Pesquise nas 471 ocupações do Anexo XI e vedadas, veja o valor exato do DAS, "
            "teto Caminhoneiro e alerta do art. 18-B (20% INSS)."
        ),
        og_highlights=("471 Ocupações Anexo XI", "Valor Exato do DAS", "Trava Art. 18-B (20%)"),
        og_stat_eyebrow="ANEXO XI",
        og_stat_value="471",
        og_stat_caption="Ocupações Permitidas",
        og_stat_subnote="DAS + Trava Art. 18-B (20%)",
    ),
    ToolPageSpec(
        slug="desenquadramento",
        tool_id="desenquadramento",
        num="02",
        group="transicao",
        badge="02 · TRANSIÇÃO & LIMITES",
        short_name="Estouro de Teto MEI, Trava 80% & Transição ME",
        title="Estouro Teto MEI, Regra 80% & MEI → ME — mei-br",
        description=(
            "Simule teto proporcional 2026-2028 (LC 238), DAS do excesso, trava de 80% de "
            "compras, art. 144-G (CGSN 198) e líquido MEI vs. ME."
        ),
        og_highlights=("Teto LC 238 (2026-2028)", "DAS do Excesso <= 20%", "Trava 80% Compras"),
        og_stat_eyebrow="TETO LC 238",
        og_stat_value="R$ 140k",
        og_stat_caption="Escada 2026-2028",
        og_stat_subnote="Excesso 20% + Compras 80%",
    ),
    ToolPageSpec(
        slug="perdao-dividas",
        tool_id="perdao",
        num="03",
        group="transicao",
        badge="03 · REMISSÃO LC 238",
        short_name="Perdão de Dívidas MEI (LC 238) & Anti-Golpe",
        title="Perdão de Dívidas MEI (LC 238) & Anti-Golpe — mei-br",
        description=(
            "Verifique a remissão federal até 13/10/2026 (Portaria RFB/PGFN 740), pendências "
            "Apurado=Não no PGMEI, 6 DAS de 2027 (.ics) e golpes."
        ),
        og_highlights=("Portaria RFB/PGFN 740", "6 DAS 2027 em .ics", "Detector Anti-Golpe"),
        og_stat_eyebrow="REMISSÃO FEDERAL",
        og_stat_value="LC 238",
        og_stat_caption="Dívidas até 13/10/26",
        og_stat_subnote="6 DAS 2027 (.ics) + Anti-Golpe",
    ),
    ToolPageSpec(
        slug="funcionario-mei",
        tool_id="funcionario",
        num="04",
        group="dia_a_dia",
        badge="04 · EQUIPE MEI",
        short_name="Custo Real de 1 ou 2 Funcionários no MEI",
        title="Custo Real de 1 ou 2 Funcionários no MEI — mei-br",
        description=(
            "Calcule 3% INSS patronal, 8% FGTS, provisões mensais de 13º, férias e multa 40%, "
            "além da regra de até 2 empregados em 2027 (LC 238)."
        ),
        og_highlights=("1 ou 2 Empregados 2027", "3% INSS + 8% FGTS", "Provisão 13º & Férias"),
        og_stat_eyebrow="ART. 18-C",
        og_stat_value="1 -> 2",
        og_stat_caption="Empregados em 2027",
        og_stat_subnote="3% INSS + 8% FGTS + Provisões",
    ),
    ToolPageSpec(
        slug="preco-nota-fiscal",
        tool_id="preco-nfse",
        num="05",
        group="dia_a_dia",
        badge="05 · PREÇO & NFS-E",
        short_name="Formação de Preço, NFS-e 2027 & Multa MAED",
        title="Preço Sugerido, NFS-e (CGSN 195) & Multa MAED — mei-br",
        description=(
            "Defina preço mínimo sem perder para taxas, ponto de equilíbrio, regras de "
            "NFS-e/NF-e para PF em 2026-2027 e multa MAED da DASN-SIMEI."
        ),
        og_highlights=("Roteador CGSN 195/196", "Ponto de Equilíbrio", "Multa MAED DASN"),
        og_stat_eyebrow="CGSN 195/196",
        og_stat_value="NFS-e",
        og_stat_caption="Preço & Margem Real",
        og_stat_subnote="Regras PF 2027 + Multa MAED",
    ),
    ToolPageSpec(
        slug="vender-governo",
        tool_id="compras-publicas",
        num="06",
        group="dia_a_dia",
        badge="06 · COMPRAS PÚBLICAS",
        short_name="Vender para o Governo: Contrata+Brasil & PNCP",
        title="Vender p/ Governo MEI/ME (Contrata+Brasil & PNCP) — mei-br",
        description=(
            "Analise editais abertos do Radar PNCP por UF e CNAE, cota exclusiva MEI 2027, "
            "impacto no teto anual, art. 18-B (+20%) e checklist SICAF."
        ),
        og_highlights=("Radar PNCP por UF", "Match CNAE Anexo XI", "Art. 18-B (+20%)"),
        og_stat_eyebrow="RADAR 6H",
        og_stat_value="PNCP",
        og_stat_caption="Editais por UF & CNAE",
        og_stat_subnote="Contrata+Brasil + Art. 18-B",
    ),
    ToolPageSpec(
        slug="mei-irpf",
        tool_id="irpf-mei",
        num="07",
        group="transicao",
        badge="07 · CPF & IRPF",
        short_name="MEI no IRPF: Lucro Isento vs. Lei 15.270",
        title="MEI no IRPF: Lucro Isento vs. Tributável & 5k — mei-br",
        description=(
            "Apure lucro isento (8%/16%/32%) e tributável no CPF, obrigatoriedade da DIRPF, "
            "isenção até R$ 5 mil/mês (Lei 15.270) e contabilidade."
        ),
        og_highlights=("Presunção 8%/16%/32%", "Isenção R$ 5 mil/mês", "Breakeven Contador"),
        og_stat_eyebrow="LEI 15.270",
        og_stat_value="R$ 5 mil",
        og_stat_caption="Faixa Isenta / Mês",
        og_stat_subnote="Lucro Presumido 8% / 16% / 32%",
    ),
    ToolPageSpec(
        slug="fator-r",
        tool_id="fator-r",
        num="08",
        group="estrategia_me",
        badge="08 · ESTRATÉGIA ME",
        short_name="Otimizador Fator R (28%) & Pró-Labore ME",
        title="Otimizador Fator R (28%) & Pró-Labore ME — mei-br",
        description=(
            "Calcule o pró-labore mínimo para travar Fator R >= 28% (Anexo V para Anexo III), "
            "com 11% de INSS e isenção de IRRF da Lei 15.270/2025."
        ),
        og_highlights=("Trava Fator R >= 28%", "Anexo V -> Anexo III", "INSS 11% + IRRF 0"),
        og_stat_eyebrow="ANEXO V -> III",
        og_stat_value=">= 28%",
        og_stat_caption="Trava do Fator R",
        og_stat_subnote="Pró-Labore Mínimo + INSS 11%",
    ),
    ToolPageSpec(
        slug="previdencia-mei",
        tool_id="previdencia-mei",
        num="09",
        group="dia_a_dia",
        badge="09 · INSS & GPS 1910",
        short_name="Previdência MEI: Benefícios INSS & GPS 1910",
        title="Previdência MEI: Carência, Maternidade & GPS 1910 — mei-br",
        description=(
            "Confira qualidade de segurado, carência do salário-maternidade (1 contribuição), "
            "aposentadoria EC 103 e custo real da GPS 1910 (15%)."
        ),
        og_highlights=(
            "Maternidade 1 Contrib.",
            "GPS 1910 (15%/8%)",
            "Qualidade Segurado",
        ),
        og_stat_eyebrow="INSS / EC 103",
        og_stat_value="1 mês",
        og_stat_caption="Salário-Maternidade",
        og_stat_subnote="Carências + GPS 1910 (15%/8%)",
    ),
    ToolPageSpec(
        slug="reforma-tributaria-me",
        tool_id="reforma-tributaria",
        num="10",
        group="estrategia_me",
        badge="10 · REFORMA 2027+",
        short_name="Reforma Tributária ME: DAS vs. Híbrido IBS/CBS",
        title="Reforma Tributária ME: DAS vs. Regime Híbrido — mei-br",
        description=(
            "Compare Simples Unificado (dentro do DAS) e Regime Híbrido (por fora) na LC "
            "214/2025 com crédito ao cliente B2B e janelas CGSN 190/2026."
        ),
        og_highlights=("LC 214/2025 IBS/CBS", "DAS vs. Híbrido", "Crédito B2B"),
        og_stat_eyebrow="LC 214/2025",
        og_stat_value="IBS/CBS",
        og_stat_caption="DAS vs. Híbrido",
        og_stat_subnote="Crédito B2B + CGSN 190/2026",
    ),
    ToolPageSpec(
        slug="exportacao-servicos",
        tool_id="exportacao-servicos",
        num="11",
        group="estrategia_me",
        badge="11 · EXTERIOR USD/EUR",
        short_name="Exportação de Serviços MEI & ME (IOF 0%)",
        title="Exportação Serviços MEI/ME (USD/EUR & IOF 0%) — mei-br",
        description=(
            "Simule isenção de ISS, PIS, COFINS e IBS/CBS na exportação de serviços, câmbio "
            "com IOF 0% (Decreto 6.306), Anexo III 3,05% e vedações."
        ),
        og_highlights=("ISS/PIS/COFINS 0%", "IOF 0% Dec. 6.306", "DAS 3,05% Anexo III"),
        og_stat_eyebrow="EXTERIOR",
        og_stat_value="IOF 0%",
        og_stat_caption="USD, EUR & GBP",
        og_stat_subnote="ISS/PIS/COFINS 0% + Anexo III",
    ),
    ToolPageSpec(
        slug="conflitos-mei",
        tool_id="conflitos-mei",
        num="12",
        group="transicao",
        badge="12 · CONFLITOS LEGAIS",
        short_name="Conflitos MEI: CLT, INSS, Seguro & Bolsa Família",
        title="Conflitos MEI: CLT, Seguro-Desemprego & Bolsa — mei-br",
        description=(
            "Diagnostique soma CLT + MEI no teto INSS, recurso do Seguro-Desemprego, Regra "
            "de Proteção do Bolsa Família, BPC e vínculo de sócio."
        ),
        og_highlights=("CLT + MEI Teto INSS", "Recurso Seguro-Des.", "Bolsa Família"),
        og_stat_eyebrow="COMPATIBILIDADE",
        og_stat_value="CLT+MEI",
        og_stat_caption="Teto INSS & Benefícios",
        og_stat_subnote="Seguro-Desemprego + Bolsa",
    ),
    ToolPageSpec(
        slug="credito-mei",
        tool_id="credito-mei",
        num="13",
        group="estrategia_me",
        badge="13 · CRÉDITO ACREDITA",
        short_name="Crédito Oficial: ProCred 360 vs. Pronampe",
        title="Crédito Oficial: ProCred 360 vs. Pronampe — mei-br",
        description=(
            "Compare ProCred 360 (Lei 14.995/2024), Pronampe e capital de giro comum com "
            "parcelas Price/SAC, carência, IOF, CET e guia seguro e-CAC."
        ),
        og_highlights=("ProCred Teto 30%/50%", "Pronampe vs. Mercado", "Price & SAC"),
        og_stat_eyebrow="ACREDITA",
        og_stat_value="ProCred",
        og_stat_caption="Teto 30% ou 50%",
        og_stat_subnote="Pronampe vs. Mercado (Price/SAC)",
    ),
    ToolPageSpec(
        slug="livro-caixa",
        tool_id="livro-caixa",
        num="14",
        group="dia_a_dia",
        badge="14 · ANEXO X & EXTRATOS",
        short_name="Livro-Caixa MEI (Anexo X), Extratos & Excel",
        title="Livro-Caixa MEI (Anexo X), .ofx/.csv & .xlsx — mei-br",
        description=(
            "Organize os 12 meses no padrão Anexo X (CGSN 140), importe extratos .ofx/.csv "
            "sem PII em memória, exporte .xlsx e gere espelho DASN-SIMEI."
        ),
        og_highlights=("Extratos .ofx/.csv", "Exportação .xlsx", "Espelho DASN"),
        og_stat_eyebrow="ANEXO X",
        og_stat_value=".ofx/.xlsx",
        og_stat_caption="12 Meses + Extratos",
        og_stat_subnote="Expurgo PII Local + DASN-SIMEI",
    ),
    ToolPageSpec(
        slug="guia-mei",
        tool_id="guia-mei",
        num="15",
        group="dia_a_dia",
        badge="15 · GUIA .GOV.BR",
        short_name="Guia .gov.br: Abrir, Alterar, Migrar ou Baixar",
        title="Guia .gov.br Anti-Golpe: Abrir, Alterar & Baixar — mei-br",
        description=(
            "Passo a passo 100% gratuito no .gov.br para abrir, alterar CNAE, migrar MEI para "
            "ME ou dar baixa sem cair em boletos falsos, com prazos."
        ),
        og_highlights=("Custo R$ 0 no .gov.br", "Detector Taxa Falsa", "Guarda 5 Anos"),
        og_stat_eyebrow="100% .GOV.BR",
        og_stat_value="R$ 0,00",
        og_stat_caption="Sem Taxas de Terceiros",
        og_stat_subnote="Abrir, Alterar, Migrar e Baixar",
    ),
    ToolPageSpec(
        slug="segregacao-pgdas",
        tool_id="segregacao-pgdas",
        num="16",
        group="estrategia_me",
        badge="16 · PGDAS-D & RECUPERAÇÃO",
        short_name="Segregação PGDAS-D: Monofásicos, ST & ISS Retido",
        title="Segregação PGDAS-D (Monofásico, ST & ISS Retido) — mei-br",
        description=(
            "Apure a economia mensal no DAS ao segregar itens monofásicos PIS/COFINS, ICMS-ST "
            "e ISS retido no PGDAS-D e estime recuperação em 5 anos."
        ),
        og_highlights=("Monofásicos PIS/COFINS", "ICMS-ST & ISS Retido", "Recuperação 5 Anos"),
        og_stat_eyebrow="CTN ART. 168",
        og_stat_value="60 meses",
        og_stat_caption="Recuperação PGDAS-D",
        og_stat_subnote="Monofásicos + ICMS-ST + ISS",
    ),
    ToolPageSpec(
        slug="simples-vs-presumido",
        tool_id="simples-vs-presumido",
        num="17",
        group="estrategia_me",
        badge="17 · COMPARADOR ME",
        short_name="Simples Nacional (Anexo IV) vs. Lucro Presumido",
        title="Simples Nacional (Anexo IV) vs. Lucro Presumido — mei-br",
        description=(
            "Compare Simples Nacional (Anexos I-V e Anexo IV com CPP 20% + RAT fora do DAS) "
            "contra Lucro Presumido e ponto de equilíbrio da folha."
        ),
        og_highlights=("Anexo IV CPP + RAT", "Presumido IRPJ/CSLL", "Equilíbrio Folha"),
        og_stat_eyebrow="COMPARADOR ME",
        og_stat_value="Anexo IV",
        og_stat_caption="Simples vs. Presumido",
        og_stat_subnote="CPP 20% + RAT + Breakeven Folha",
    ),
    ToolPageSpec(
        slug="nanoempreendedor-mei-me",
        tool_id="nanoempreendedor",
        num="18",
        group="transicao",
        badge="18 · VIRADA 2027",
        short_name="Nanoempreendedor (LC 214) vs. MEI vs. ME",
        title="Nanoempreendedor (LC 214) vs. MEI vs. ME 2027 — mei-br",
        description=(
            "Compare Nanoempreendedor no CPF (isento IBS/CBS, regra 25% apps), MEI e ME "
            "(Simples) considerando INSS, IRPF Lei 15.270 e exigência B2B."
        ),
        og_highlights=("Isenção IBS/CBS", "Regra 25% Apps", "Comparativo Líquido"),
        og_stat_eyebrow="VIRADA 2027",
        og_stat_value="LC 214",
        og_stat_caption="Nano vs. MEI vs. ME",
        og_stat_subnote="Isento IBS/CBS + Regra 25% Apps",
    ),
    ToolPageSpec(
        slug="retirada-socios-me",
        tool_id="retirada-socios-me",
        num="19",
        group="estrategia_me",
        badge="19 · SÓCIOS ME",
        short_name="Retirada de Sócios ME: Pró-Labore & Trava 50k",
        title="Retirada Sócios ME: Pró-Labore, Lucros & Trava 50k — mei-br",
        description=(
            "Otimize pró-labore e lucro isento (com ou sem DRE), evite a retenção de 10% "
            "acima de R$ 50 mil/mês (Lei 15.270) e compare EI, SLU e LTDA."
        ),
        og_highlights=("Trava 10% R$ 50k", "Lucro Isento c/ DRE", "EI vs. SLU vs. LTDA"),
        og_stat_eyebrow="LEI 15.270",
        og_stat_value="R$ 50k",
        og_stat_caption="Trava IRRF 10% / Mês",
        og_stat_subnote="Pró-Labore + EI / SLU / LTDA",
    ),
    ToolPageSpec(
        slug="parcelamento-dividas",
        tool_id="parcelamento-dividas",
        num="20",
        group="transicao",
        badge="20 · DÍVIDAS PGFN",
        short_name="Parcelamento PGFN vs. 60x & Exclusão Simples",
        title="Parcelamento Dívidas MEI/ME (PGFN vs. 60x) — mei-br",
        description=(
            "Simule DAS atrasado (multa + Selic), compare Ordinário 60x vs. Transação PGFN "
            "(Pequeno Valor e CAPAG) e estime o salto de carga na exclusão."
        ),
        og_highlights=("PGFN 60 SM (-50%)", "CAPAG vs. 60x", "Risco Exclusão"),
        og_stat_eyebrow="DÍVIDA ATIVA",
        og_stat_value="60x / PGFN",
        og_stat_caption="Ordinário vs. Transação",
        og_stat_subnote="Pequeno Valor 60 SM + CAPAG",
    ),
    ToolPageSpec(
        slug="unit-economics-difal",
        tool_id="unit-economics-difal",
        num="21",
        group="dia_a_dia",
        badge="21 · CANAIS & DIFAL",
        short_name="Margem por Canal (Apps/Marketplaces) + DIFAL",
        title="Margem por Canal (iFood/ML/Shopee) + DIFAL ICMS — mei-br",
        description=(
            "Apure margem líquida real entre Pix, Maquininha, iFood, Shopee, Mercado Livre e "
            "Amazon com DIFAL interestadual (EC 87/2015) e trava 80% MEI."
        ),
        og_highlights=("Pix, iFood & ML", "DIFAL EC 87/2015", "Trava 80% do MEI"),
        og_stat_eyebrow="EC 87/2015",
        og_stat_value="DIFAL",
        og_stat_caption="6 Canais + FECP",
        og_stat_subnote="Pix, iFood, Shopee, ML & Amazon",
    ),
    ToolPageSpec(
        slug="rescisao-equipe-mei-me",
        tool_id="rescisao-equipe",
        num="22",
        group="dia_a_dia",
        badge="22 · EQUIPE & TRCT",
        short_name="Rescisão (TRCT), Férias, 13º & Equipe MEI/ME",
        title="Rescisão TRCT, Férias, 13º & Equipe MEI/ME — mei-br",
        description=(
            "Calcule TRCT completo (sem justa causa, pedido, acordo art. 484-A), picos de "
            "caixa de férias/13º e impacto em Fator R ou CPP Anexo IV."
        ),
        og_highlights=("TRCT Art. 484-A", "Picos Nov/Dez", "Anexo IV vs. Fator R"),
        og_stat_eyebrow="CLT / EQUIPE",
        og_stat_value="TRCT",
        og_stat_caption="Rescisão, Férias & 13º",
        og_stat_subnote="Acordo 484-A + Picos Nov/Dez",
    ),
    ToolPageSpec(
        slug="calendario-obrigacoes",
        tool_id="calendario-obrigacoes",
        num="23",
        group="dia_a_dia",
        badge="23 · CALENDÁRIO .ICS",
        short_name="Calendário Fiscal & Trabalhista MEI/ME (.ics)",
        title="Calendário Fiscal MEI/ME (.ics): DAS, DET & NFS-e — mei-br",
        description=(
            "Gere sua agenda anual zero-PII (.ics RFC 5545) com DAS, DASN-SIMEI, DEFIS, DET, "
            "NFS-e Padrão Nacional 2027, FGTS Digital e perdão LC 238."
        ),
        og_highlights=("RFC 5545 .ics", "DAS, DEFIS & DET", "Janelas 2027"),
        og_stat_eyebrow="RFC 5545",
        og_stat_value=".ics",
        og_stat_caption="Agenda Fiscal 2027",
        og_stat_subnote="DAS, DEFIS, DET, NFS-e e FGTS",
    ),
    ToolPageSpec(
        slug="capital-de-giro-split",
        tool_id="capital-de-giro-split",
        num="24",
        group="estrategia_me",
        badge="24 · NCG & SPLIT PAYMENT",
        short_name="Capital de Giro (NCG) & Split Payment LC 214",
        title="Capital de Giro (NCG) & Split Payment (LC 214) — mei-br",
        description=(
            "Calcule PME/PMR/PMP, NCG clássica vs. retenção automática de IBS/CBS em "
            "Pix/cartões, projeção de 3 meses e alerta ProCred 360/Pronampe."
        ),
        og_highlights=("NCG vs. Split Payment", "Retenção IBS/CBS", "Projeção 3 Meses"),
        og_stat_eyebrow="LIQUIDEZ",
        og_stat_value="NCG",
        og_stat_caption="Split Payment LC 214",
        og_stat_subnote="PME / PMR / PMP + Projeção 3m",
    ),
    ToolPageSpec(
        slug="validador-xml",
        tool_id="validador-xml",
        num="25",
        group="dia_a_dia",
        badge="25 · AUDITORIA XML 2027",
        short_name="Validador Offline XML (NFS-e & NF-e 2027)",
        title="Validador Offline XML (NFS-e & NF-e 2027) Zero-PII — mei-br",
        description=(
            "Sanitize XML localmente sem enviar bytes (zero-PII) e audite CRT=4, CSOSN x CFOP, "
            "cTribNac/NBS, monofásicos/ST e tags IBS/CBS 2027."
        ),
        og_highlights=("Sanitização em RAM", "CRT=4 & CSOSN x CFOP", "Bloco IBS/CBS"),
        og_stat_eyebrow="NF-E & NFS-E",
        og_stat_value="CRT = 4",
        og_stat_caption="Auditoria XML 2027",
        og_stat_subnote="CSOSN x CFOP + Bloco IBS/CBS",
    ),
    ToolPageSpec(
        slug="raio-x",
        tool_id="raio-x",
        num="26",
        group="transicao",
        badge="26 · RAIO-X 60S",
        short_name="Raio-X Completo MEI/ME em 1 Tela (Zero-PII)",
        title="Raio-X Completo MEI/ME: Top 3 Riscos & Economias — mei-br",
        description=(
            "Diagnóstico unificado zero-PII em 60s: executa até 14 motores (Teto, IRPF, "
            "Fator R, PGDAS-D, Reforma 2027, INSS, Conflitos) com links #s=."
        ),
        og_highlights=("Até 14 Motores", "Top 3 Riscos & Economias", "Dossiê A4 + Score"),
        og_stat_eyebrow="DIAGNÓSTICO 60S",
        og_stat_value="0..100",
        og_stat_caption="Score + 14 Motores",
        og_stat_subnote="Top 3 Riscos & Top 3 Economias",
    ),
)


def render_sitemap_xml() -> str:
    """Renderiza `web/sitemap.xml` para a home e as rotas estáticas do hub."""
    urls = [
        f"  <url>\n    <loc>{SITE_BASE_URL}/</loc>\n"
        f"    <lastmod>{SITEMAP_LASTMOD}</lastmod>\n"
        "    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>"
    ]
    for spec in TOOL_SPECS:
        urls.append(
            f"  <url>\n    <loc>{SITE_BASE_URL}/{spec.slug}/</loc>\n"
            f"    <lastmod>{SITEMAP_LASTMOD}</lastmod>\n"
            "    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>"
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )


def build_subroute_json_ld(spec: ToolPageSpec) -> str:
    """Constrói o JSON-LD (`SoftwareApplication` + `BreadcrumbList`) da subrota."""
    canonical_url = f"{SITE_BASE_URL}/{spec.slug}/"
    og_image_url = f"{SITE_BASE_URL}/og/{spec.slug}.png"
    payload = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "SoftwareApplication",
                "@id": f"{canonical_url}#app",
                "name": spec.short_name,
                "alternateName": f"mei-br — {spec.short_name}",
                "description": spec.description,
                "url": canonical_url,
                "image": og_image_url,
                "inLanguage": "pt-BR",
                "applicationCategory": "FinanceApplication",
                "applicationSubCategory": "TaxCalculator",
                "operatingSystem": "Any",
                "browserRequirements": "Requires JavaScript",
                "softwareVersion": __version__,
                "isAccessibleForFree": True,
                "license": "https://opensource.org/licenses/MIT",
                "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "BRL",
                },
                "isPartOf": {
                    "@type": "WebSite",
                    "@id": f"{SITE_BASE_URL}/#website",
                    "name": "mei-br",
                    "url": f"{SITE_BASE_URL}/",
                },
            },
            {
                "@type": "BreadcrumbList",
                "@id": f"{canonical_url}#breadcrumb",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": 1,
                        "name": "mei-br (Hub Zero-PII)",
                        "item": f"{SITE_BASE_URL}/",
                    },
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": spec.short_name,
                        "item": canonical_url,
                    },
                ],
            },
        ],
    }
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def _replace_meta_tag(html_text: str, attr: str, key: str, value: str) -> str:
    safe_val = html.escape(value, quote=True)
    pattern = rf'<meta\s+{re.escape(attr)}="{re.escape(key)}"\s+content="[^"]*"\s*/>'
    replacement = f'<meta {attr}="{key}" content="{safe_val}" />'
    return re.sub(pattern, replacement, html_text, count=1)


def _rewrite_for_subroute(index_html: str, spec: ToolPageSpec) -> str:
    canonical_url = f"{SITE_BASE_URL}/{spec.slug}/"
    og_image_url = f"{SITE_BASE_URL}/og/{spec.slug}.png"
    og_alt = f"{spec.short_name} — {spec.description}"
    safe_title = html.escape(spec.title)
    safe_desc = html.escape(spec.description, quote=True)
    safe_short = html.escape(spec.short_name)

    out = re.sub(
        r"<title>.*?</title>",
        f"<title>{safe_title}</title>",
        index_html,
        count=1,
        flags=re.DOTALL,
    )
    out = _replace_meta_tag(out, "name", "description", spec.description)
    out = re.sub(
        r'<link\s+rel="canonical"\s+href="[^"]*"\s*/>',
        f'<link rel="canonical" href="{canonical_url}" />',
        out,
        count=1,
    )

    for prop, val in (
        ("og:title", spec.title),
        ("og:description", spec.description),
        ("og:url", canonical_url),
        ("og:image", og_image_url),
        ("og:image:alt", og_alt),
    ):
        out = _replace_meta_tag(out, "property", prop, val)

    for name_key, val in (
        ("twitter:title", spec.title),
        ("twitter:description", spec.description),
        ("twitter:image", og_image_url),
        ("twitter:image:alt", og_alt),
    ):
        out = _replace_meta_tag(out, "name", name_key, val)

    json_ld = build_subroute_json_ld(spec)
    out = re.sub(
        r'<script id="structured-data" type="application/ld\+json">.*?</script>',
        f'<script id="structured-data" type="application/ld+json">{json_ld}</script>',
        out,
        count=1,
        flags=re.DOTALL,
    )

    # Give each landing page a distinct H1, breadcrumb back-link, and intro description
    out = re.sub(
        r'<h1 class="brand-title">mei-br</h1>\s*<p class="brand-sub">.*?</p>',
        (
            '<a class="brand-back-link" href="../">'
            "← mei-br · Hub MEI &amp; ME (26 ferramentas)</a>\n"
            f'            <h1 class="brand-title brand-title-subroute">{safe_short}</h1>\n'
            f'            <p class="brand-sub">{safe_desc}</p>'
        ),
        out,
        count=1,
        flags=re.DOTALL,
    )

    # Zero-CLS static tab & panel pre-activation for this route
    if spec.tool_id != "cnae":
        out = re.sub(
            r'(<button\b[^>]*\bid="tab-cnae"[^>]*\baria-selected=")true("[^>]*\btabindex=")0(")',
            r"\g<1>false\g<2>-1\g<3>",
            out,
            count=1,
        )
        out = re.sub(
            rf'(<button\b[^>]*\bid="tab-{re.escape(spec.tool_id)}"[^>]*\baria-selected=")false("[^>]*\btabindex=")-1(")',
            r"\g<1>true\g<2>0\g<3>",
            out,
            count=1,
        )
        out = out.replace(
            '<div id="form-panel-cnae" class="tool-form" role="tabpanel"',
            '<div id="form-panel-cnae" class="tool-form" hidden role="tabpanel"',
            1,
        )
        out = out.replace(
            f'<div id="form-panel-{spec.tool_id}" class="tool-form" hidden role="tabpanel"',
            f'<div id="form-panel-{spec.tool_id}" class="tool-form" role="tabpanel"',
            1,
        )

    if spec.tool_id == "raio-x":
        out = out.replace(
            '<section id="home-raiox-hero" class="raiox-hero-cta no-print"',
            '<section id="home-raiox-hero" class="raiox-hero-cta no-print" hidden',
            1,
        )

    # Rewrite relative "./..." asset paths & directory links to "../"
    out = out.replace('href="./"', 'href="../"')
    out = out.replace('src="./', 'src="../')
    out = out.replace('href="./', 'href="../')
    out = out.replace('href="llms.txt"', 'href="../llms.txt"')
    out = out.replace("<body>", f'<body data-initial-tool="{spec.tool_id}">', 1)
    return out


def build_og_specs() -> tuple[OgCardSpec, ...]:
    """Monta a lista completa de cartões Open Graph (Home + 26 ferramentas)."""
    cards: list[OgCardSpec] = [HOME_OG_SPEC]
    for spec in TOOL_SPECS:
        cards.append(
            OgCardSpec(
                slug=spec.slug,
                headline=spec.short_name,
                description=spec.description,
                badge=spec.badge,
                group=spec.group,
                path_label=f"vstiago.github.io/mei-br/{spec.slug}/",
                highlights=spec.og_highlights,
                stat_eyebrow=spec.og_stat_eyebrow,
                stat_value=spec.og_stat_value,
                stat_caption=spec.og_stat_caption,
                stat_subnote=spec.og_stat_subnote,
            )
        )
    return tuple(cards)


def build_site(output_dir: Path) -> None:
    """Copia `web/` para `output_dir`, gera `<slug>/index.html` e cartões `og/*.png`."""
    if output_dir.exists():
        shutil.rmtree(output_dir)
    shutil.copytree(WEB_DIR, output_dir)
    base_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for spec in TOOL_SPECS:
        subdir = output_dir / spec.slug
        subdir.mkdir(parents=True, exist_ok=True)
        (subdir / "index.html").write_text(_rewrite_for_subroute(base_html, spec), encoding="utf-8")
    if not (output_dir / "favicon.ico").is_file():
        generate_favicon_ico(output_dir / "favicon.ico")
    generate_og_images(output_dir / "og", build_og_specs())


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Gera páginas estáticas por ferramenta, OG cards e verifica sitemap."
    )
    parser.add_argument("--update-sitemap", action="store_true", help="Grava web/sitemap.xml.")
    parser.add_argument("--check-sitemap", action="store_true", help="Verifica web/sitemap.xml.")
    parser.add_argument(
        "--output-dir", type=Path, default=None, help="Diretório de saída estática."
    )
    args = parser.parse_args()

    expected_sitemap = render_sitemap_xml()
    sitemap_path = WEB_DIR / "sitemap.xml"

    if args.update_sitemap:
        sitemap_path.write_text(expected_sitemap, encoding="utf-8")
        print(f"OK: atualizado {sitemap_path} ({len(TOOL_SPECS)} rotas).")

    if args.check_sitemap:
        if (
            not sitemap_path.is_file()
            or sitemap_path.read_text(encoding="utf-8") != expected_sitemap
        ):
            print(
                "ERRO: web/sitemap.xml desatualizado. "
                "Execute: uv run python scripts/build_web_pages.py --update-sitemap",
                file=sys.stderr,
            )
            return 1
        print(f"OK: web/sitemap.xml válido ({len(TOOL_SPECS)} rotas).")

    if args.output_dir is not None:
        build_site(args.output_dir)
        print(
            f"OK: bundle estático gerado em {args.output_dir} com {len(TOOL_SPECS)} subrotas "
            f"e {len(TOOL_SPECS) + 1} OG cards."
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
