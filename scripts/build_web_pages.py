"""Gera páginas full-shell por ferramenta (`_site/<slug>/index.html`) e sincroniza `web/sitemap.xml`."""  # noqa: E501

from __future__ import annotations

import argparse
import html
import re
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT_DIR / "web"
SITE_BASE_URL = "https://vstiago.github.io/mei-br"
SITEMAP_LASTMOD = "2026-12-08"


@dataclass(frozen=True)
class ToolPageSpec:
    """Metadados e rota estática para cada ferramenta do hub `mei-br`."""

    slug: str
    tool_id: str
    title: str
    description: str


TOOL_SPECS: tuple[ToolPageSpec, ...] = (
    ToolPageSpec(
        slug="cnae-mei",
        tool_id="cnae",
        title="CNAE & Ocupações Permitidas MEI (Anexo XI Completo) — mei-br",
        description=(
            "Pesquise nas 471 ocupações oficiais do Anexo XI + vedadas, veja valor exato do DAS, "
            "teto Caminhoneiro e alerta do art. 18-B (20% INSS)."
        ),
    ),
    ToolPageSpec(
        slug="desenquadramento",
        tool_id="desenquadramento",
        title="Termômetro de Faturamento, 80% de Compras & MEI -> ME — mei-br",
        description=(
            "Simule teto proporcional 2026-2028 (LC 238/2026), DAS do excesso, trava de 80% de "
            "compras, regra art. 144-G (CGSN 198) e lucro líquido MEI vs ME."
        ),
    ),
    ToolPageSpec(
        slug="perdao-dividas",
        tool_id="perdao",
        title="Perdão de Dívidas MEI (LC 238/2026) & Detector Anti-Golpe — mei-br",
        description=(
            "Verifique remissão federal até 13/10/2026 (Portaria RFB/PGFN 740), pendências "
            "PGMEI Apurado=Não, 6 DAS de 2027 (.ics) e boletos falsos."
        ),
    ),
    ToolPageSpec(
        slug="funcionario-mei",
        tool_id="funcionario",
        title="Custo Real de 1 ou 2 Funcionários no MEI (LC 238 art. 18-C) — mei-br",
        description=(
            "Calcule 3% INSS patronal, 8% FGTS, provisões mensais de 13º/férias/40% e regras "
            "de até 2 empregados no MEI a partir de 2027."
        ),
    ),
    ToolPageSpec(
        slug="preco-nota-fiscal",
        tool_id="preco-nfse",
        title="Formação de Preço, Nota Fiscal (CGSN 195/196) & MAED — mei-br",
        description=(
            "Defina preço sugerido sem perder para taxas, ponto de equilíbrio, regras de "
            "NFS-e/NF-e PF 2026-2027 e multa MAED da DASN-SIMEI."
        ),
    ),
    ToolPageSpec(
        slug="vender-governo",
        tool_id="compras-publicas",
        title="Vender para o Governo como MEI/ME (Contrata+Brasil & PNCP) — mei-br",
        description=(
            "Enquadramento no Contrata+Brasil, teto exclusivo MEI 2027 (LC 238 art. 8º), "
            "impacto no teto anual, art. 18-B (+20%) e checklist SICAF."
        ),
    ),
    ToolPageSpec(
        slug="mei-irpf",
        tool_id="irpf-mei",
        title="MEI no IRPF: Lucro Isento (8%/16%/32%) vs. Tributável & Lei 15.270 — mei-br",
        description=(
            "Calcule parcela isenta e tributável do lucro do MEI no CPF, obrigatoriedade da DIRPF, "
            "isenção de R$ 5 mil/mês (Lei 15.270/2025) e economia com escrituração contábil."
        ),
    ),
    ToolPageSpec(
        slug="fator-r",
        tool_id="fator-r",
        title="Otimizador Fator R (>= 28%) & Pró-Labore para ME (Anexo V -> III) — mei-br",
        description=(
            "Calcule o pró-labore mínimo para atingir Fator R de 28%, compare carga total "
            "Anexo V vs. Anexo III com 11% INSS e isenção de IRRF da Lei 15.270/2025."
        ),
    ),
    ToolPageSpec(
        slug="previdencia-mei",
        tool_id="previdencia-mei",
        title="Previdência do MEI: Carências INSS, Maternidade & GPS 1910 — mei-br",
        description=(
            "Verifique qualidade de segurado, carência do salário-maternidade (1 contribuição), "
            "aposentadoria por idade (EC 103), custo da GPS 1910 (15%/8%) e impacto da LC 238."
        ),
    ),
    ToolPageSpec(
        slug="reforma-tributaria-me",
        tool_id="reforma-tributaria",
        title="Reforma Tributária ME: IBS/CBS Dentro do DAS vs. Híbrido — mei-br",
        description=(
            "Compare Simples Unificado (Dentro do DAS) vs. Regime Híbrido (por fora) com "
            "crédito B2B ao cliente PJ, aproveitamento de insumos e janelas CGSN 190/2026."
        ),
    ),
    ToolPageSpec(
        slug="exportacao-servicos",
        tool_id="exportacao-servicos",
        title="Exportação de Serviços MEI & ME (USD/EUR, PGDAS-D & IOF 0%) — mei-br",
        description=(
            "Simule isenção de ISS, PIS, COFINS e IBS/CBS na exportação de serviços, câmbio "
            "com IOF zero (Decreto 6.306), DAS de 3,05% no Anexo III e alerta de vedação MEI."
        ),
    ),
    ToolPageSpec(
        slug="conflitos-mei",
        tool_id="conflitos-mei",
        title="Conflitos do MEI: CLT, Seguro-Desemprego, Bolsa Família & INSS — mei-br",
        description=(
            "Diagnostique compatibilidade CLT + MEI e teto INSS, recurso do Seguro-Desemprego "
            "com DASN-SIMEI zerada, Regra de Proteção do Bolsa Família e impedimentos legais."
        ),
    ),
    ToolPageSpec(
        slug="credito-mei",
        tool_id="credito-mei",
        title="Crédito Oficial MEI/ME: ProCred 360 vs. Pronampe vs. Capital de Giro — mei-br",
        description=(
            "Compare ProCred 360 (Lei 14.995/2024), Pronampe (Lei 13.999/2020) e mercado com "
            "parcelas Price/SAC, carência, IOF, CET e checklist seguro no Portal e-CAC."
        ),
    ),
    ToolPageSpec(
        slug="livro-caixa",
        tool_id="livro-caixa",
        title="Livro-Caixa Zero-PII & Relatório Mensal MEI (Anexo X + DASN-SIMEI) — mei-br",
        description=(
            "Preencha os 12 meses de receitas (Sem NF e Com NF), compras e despesas no formato "
            "Anexo X Res. CGSN 140/2018, exporte JSON/CSV e gere o espelho DASN-SIMEI offline."
        ),
    ),
    ToolPageSpec(
        slug="guia-mei",
        tool_id="guia-mei",
        title="Guia Oficial .gov.br Anti-Golpe: Abrir, Alterar, Migrar ou Baixar MEI — mei-br",
        description=(
            "Fluxo gratuito 100% .gov.br para abrir, alterar CNAE/endereço, migrar MEI para ME "
            "ou baixar MEI sem cair em cobranças falsas, com prazos de guarda documental."
        ),
    ),
    ToolPageSpec(
        slug="segregacao-pgdas",
        tool_id="segregacao-pgdas",
        title="Segregação PGDAS-D (Monofásicos, ICMS-ST & ISS Retido) + 5 Anos — mei-br",
        description=(
            "Calcule a economia mensal no DAS ao segregar produtos monofásicos PIS/COFINS, "
            "ICMS-ST e ISS retido no PGDAS-D e estime a recuperação retroativa de 60 meses."
        ),
    ),
    ToolPageSpec(
        slug="simples-vs-presumido",
        tool_id="simples-vs-presumido",
        title="Simples Nacional (Anexo IV) vs. Lucro Presumido — Comparador ME — mei-br",
        description=(
            "Compare Simples Nacional (Anexos I-V e Anexo IV com CPP 20% + RAT fora do DAS) "
            "contra Lucro Presumido com ponto de equilíbrio da folha e janela de janeiro."
        ),
    ),
    ToolPageSpec(
        slug="nanoempreendedor-mei-me",
        tool_id="nanoempreendedor",
        title="Nanoempreendedor (LC 214/2025) vs. MEI vs. ME (Virada 2027) — mei-br",
        description=(
            "Compare Nanoempreendedor no CPF (isento IBS/CBS, regra 25% apps), MEI e ME (Simples) "
            "com INSS, IRPF Lei 15.270/2025 e exigência B2B de CNPJ."
        ),
    ),
    ToolPageSpec(
        slug="retirada-socios-me",
        tool_id="retirada-socios-me",
        title="Retirada de Sócios ME: Pró-Labore vs. Lucros, Trava R$ 50k & EI/SLU/LTDA — mei-br",
        description=(
            "Planeje pró-labore mínimo, lucro isento com ou sem DRE/Balanço, evite a trava de "
            "10% de IRRF acima de R$ 50 mil/mês (Lei 15.270) e decida entre EI, SLU ou LTDA."
        ),
    ),
    ToolPageSpec(
        slug="parcelamento-dividas",
        tool_id="parcelamento-dividas",
        title="Parcelamento Dívidas MEI e ME (PGFN vs. Ordinário 60x) & Exclusão Simples - mei-br",
        description=(
            "Simule DAS atrasado (multa 0,33%/dia + Selic), compare Ordinário 60x vs. Transação "
            "PGFN (Pequeno Valor 60 SM e CAPAG) e estime o salto tributário se excluído do Simples."
        ),
    ),
    ToolPageSpec(
        slug="unit-economics-difal",
        tool_id="unit-economics-difal",
        title="Unit Economics por Canal (iFood, ML, Shopee, Maquininha) + DIFAL ICMS - mei-br",
        description=(
            "Compare margem líquida real e preço mínimo entre Pix, Maquininha, iFood, Shopee, "
            "Mercado Livre e Amazon com cálculo de DIFAL interestadual e trava 80% do MEI."
        ),
    ),
    ToolPageSpec(
        slug="rescisao-equipe-mei-me",
        tool_id="rescisao-equipe",
        title="Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME - mei-br",
        description=(
            "Simule TRCT completo (sem justa causa, pedido, acordo art. 484-A e experiência), "
            "picos de Férias/13º e comparativo MEI vs. ME (Anexos I/II/III/V vs. Anexo IV)."
        ),
    ),
    ToolPageSpec(
        slug="calendario-obrigacoes",
        tool_id="calendario-obrigacoes",
        title=(
            "Calendário Fiscal & Trabalhista MEI/ME (.ics) — DAS, DEFIS, DET & NFS-e 2027 - mei-br"
        ),
        description=(
            "Gere seu calendário anual zero-PII (.ics) com DAS, DASN-SIMEI, DEFIS, DET, "
            "NFS-e Padrão Nacional, janelas IBS/CBS e FGTS Digital."
        ),
    ),
    ToolPageSpec(
        slug="capital-de-giro-split",
        tool_id="capital-de-giro-split",
        title=(
            "Simulador de Capital de Giro, Ciclo Financeiro & Split Payment (LC 214/2025) - mei-br"
        ),
        description=(
            "Calcule PME/PMR/PMP, NCG antes e depois do Split Payment (IBS/CBS), "
            "projeção de 3 meses na virada, reserva mínima e necessidade de ProCred 360/Pronampe."
        ),
    ),
    ToolPageSpec(
        slug="validador-xml",
        tool_id="validador-xml",
        title=(
            "Validador Offline XML (NFS-e Padrão Nacional & NF-e 2027) — "
            "CSOSN, CFOP, NBS & IBS/CBS - mei-br"
        ),
        description=(
            "Inspecione localmente XMLs de NF-e, NFC-e e NFS-e Padrão Nacional em modo zero-PII: "
            "audita CRT=4 MEI, CSOSN x CFOP, cTribNac/NBS, monofásicos/ST e bloco IBS/CBS 2027."
        ),
    ),
    ToolPageSpec(
        slug="raio-x",
        tool_id="raio-x",
        title=(
            "Raio-X Completo MEI/ME em 1 Tela — Top 3 Riscos, Top 3 Economias & Dossiê A4 - mei-br"
        ),
        description=(
            "Diagnóstico unificado zero-PII em 60 segundos: executa até 14 motores MEI/ME "
            "(Teto, IRPF, Fator R, PGDAS-D, Presumido, Reforma 2027, INSS, Conflitos) "
            "com score 0-100 e links diretos."
        ),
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


def _rewrite_for_subroute(index_html: str, spec: ToolPageSpec) -> str:
    canonical_url = f"{SITE_BASE_URL}/{spec.slug}/"
    safe_title = html.escape(spec.title)
    safe_desc = html.escape(spec.description)

    out = re.sub(
        r"<title>.*?</title>",
        f"<title>{safe_title}</title>",
        index_html,
        count=1,
        flags=re.DOTALL,
    )
    out = re.sub(
        r'<meta\s+name="description"\s+content="[^"]*"\s*/>',
        f'<meta name="description" content="{safe_desc}" />',
        out,
        count=1,
    )
    out = re.sub(
        r'<link\s+rel="canonical"\s+href="[^"]*"\s*/>',
        f'<link rel="canonical" href="{canonical_url}" />',
        out,
        count=1,
    )
    # Rewrite relative "./..." asset paths (excluding "./") and plain local hrefs like "llms.txt"
    out = out.replace('href="./"', 'href="../"')
    out = out.replace('src="./', 'src="../')
    out = out.replace('href="./', 'href="../')
    out = out.replace('href="llms.txt"', 'href="../llms.txt"')
    boot_script = f'<script>window.__MEI_BR_INITIAL_TOOL__ = "{spec.tool_id}";</script>\n  </head>'
    out = out.replace("</head>", boot_script, 1)
    return out


def build_site(output_dir: Path) -> None:
    """Copia `web/` para `output_dir` e gera `_site/<slug>/index.html` para cada ferramenta."""
    if output_dir.exists():
        shutil.rmtree(output_dir)
    shutil.copytree(WEB_DIR, output_dir)
    base_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for spec in TOOL_SPECS:
        subdir = output_dir / spec.slug
        subdir.mkdir(parents=True, exist_ok=True)
        (subdir / "index.html").write_text(_rewrite_for_subroute(base_html, spec), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Gera páginas estáticas por ferramenta e verifica sitemap."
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
        print(f"OK: bundle estático gerado em {args.output_dir} com {len(TOOL_SPECS)} subrotas.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
