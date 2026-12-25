"""Gerador OpenAPI 3.1 e renderizador `/docs` para a API REST zero-PII `mei-br`."""

from __future__ import annotations

import html
from typing import Any

from mei_br.models import (
    CalendarioFeriasDecimoTerceiro,
    CalendarioObrigacoesInput,
    CalendarioObrigacoesResult,
    CanalVendaInput,
    CanalVendaResultado,
    CapitalGiroSplitInput,
    CapitalGiroSplitResult,
    ChecklistObrigacaoItem,
    CnaeLookupInput,
    CnaeLookupResult,
    ComparativoRegimeEquipe,
    ComparativoRegimeExportacao,
    ComparativoRegimeImportacao,
    ComprasPublicasInput,
    ComprasPublicasResult,
    ConflitosMeiInput,
    ConflitosMeiResult,
    CreditoOficialInput,
    CreditoOficialResult,
    DesenquadramentoInput,
    DesenquadramentoResult,
    DiagnosticoXmlItem,
    ExportacaoProdutosInput,
    ExportacaoProdutosResult,
    ExportacaoServicosInput,
    ExportacaoServicosResult,
    FatorRInput,
    FatorRResult,
    FuncionarioMeiInput,
    FuncionarioMeiResult,
    GuiaOperacaoMeiInput,
    GuiaOperacaoMeiResult,
    ImportacaoProdutosInput,
    ImportacaoProdutosResult,
    IrpfMeiInput,
    IrpfMeiResult,
    ItemXmlNfeResumo,
    NanoempreendedorInput,
    NanoempreendedorResult,
    NcmMatchResumo,
    ObrigacaoCalendarioItem,
    ParcelamentoDividasInput,
    ParcelamentoDividasResult,
    PerdaoDividasInput,
    PerdaoDividasResult,
    PrecoNfseInput,
    PrecoNfseResult,
    PrevidenciaMeiInput,
    PrevidenciaMeiResult,
    ProjecaoMesSplit,
    RaioXInput,
    RaioXItemAcao,
    RaioXModuloResumo,
    RaioXResult,
    ReformaTributariaMeInput,
    ReformaTributariaMeResult,
    RescisaoEquipeInput,
    RescisaoEquipeResult,
    ResumoTrctRescisao,
    RetiradaSociosMeInput,
    RetiradaSociosMeResult,
    SegregacaoPgdasInput,
    SegregacaoPgdasResult,
    SimplesVsPresumidoInput,
    SimplesVsPresumidoResult,
    UnitEconomicsDifalInput,
    UnitEconomicsDifalResult,
    ValidadorXmlInput,
    ValidadorXmlResult,
)


def build_openapi_schema(version: str) -> dict[str, Any]:
    """Constrói especificação OpenAPI 3.1.0 completa com schemas Pydantic v2."""
    models: list[type[Any]] = [
        CnaeLookupInput,
        CnaeLookupResult,
        DesenquadramentoInput,
        DesenquadramentoResult,
        PerdaoDividasInput,
        PerdaoDividasResult,
        FuncionarioMeiInput,
        FuncionarioMeiResult,
        PrecoNfseInput,
        PrecoNfseResult,
        ComprasPublicasInput,
        ComprasPublicasResult,
        IrpfMeiInput,
        IrpfMeiResult,
        FatorRInput,
        FatorRResult,
        PrevidenciaMeiInput,
        PrevidenciaMeiResult,
        ReformaTributariaMeInput,
        ReformaTributariaMeResult,
        ExportacaoServicosInput,
        ExportacaoServicosResult,
        ConflitosMeiInput,
        ConflitosMeiResult,
        CreditoOficialInput,
        CreditoOficialResult,
        GuiaOperacaoMeiInput,
        GuiaOperacaoMeiResult,
        SegregacaoPgdasInput,
        SegregacaoPgdasResult,
        SimplesVsPresumidoInput,
        SimplesVsPresumidoResult,
        NanoempreendedorInput,
        NanoempreendedorResult,
        RetiradaSociosMeInput,
        RetiradaSociosMeResult,
        ParcelamentoDividasInput,
        ParcelamentoDividasResult,
        CanalVendaInput,
        CanalVendaResultado,
        UnitEconomicsDifalInput,
        UnitEconomicsDifalResult,
        ResumoTrctRescisao,
        CalendarioFeriasDecimoTerceiro,
        ComparativoRegimeEquipe,
        RescisaoEquipeInput,
        RescisaoEquipeResult,
        ObrigacaoCalendarioItem,
        ChecklistObrigacaoItem,
        CalendarioObrigacoesInput,
        CalendarioObrigacoesResult,
        ProjecaoMesSplit,
        CapitalGiroSplitInput,
        CapitalGiroSplitResult,
        DiagnosticoXmlItem,
        ItemXmlNfeResumo,
        ValidadorXmlInput,
        ValidadorXmlResult,
        RaioXItemAcao,
        RaioXModuloResumo,
        RaioXInput,
        RaioXResult,
        NcmMatchResumo,
        ComparativoRegimeImportacao,
        ImportacaoProdutosInput,
        ImportacaoProdutosResult,
        ComparativoRegimeExportacao,
        ExportacaoProdutosInput,
        ExportacaoProdutosResult,
    ]
    schemas: dict[str, Any] = {}
    for model in models:
        raw = model.model_json_schema(ref_template="#/components/schemas/{model}")
        defs = raw.pop("$defs", {})
        schemas.update(defs)
        schemas[model.__name__] = raw

    def _post_op(
        summary: str,
        req_cls: str,
        resp_cls: str,
    ) -> dict[str, Any]:
        return {
            "summary": summary,
            "parameters": [
                {
                    "name": "data_referencia",
                    "in": "query",
                    "required": False,
                    "schema": {"type": "string", "format": "date"},
                    "description": "Data ISO YYYY-MM-DD (ex.: 2026-10-25, 2027-01-15, 2028-01-15).",
                }
            ],
            "requestBody": {
                "required": True,
                "content": {
                    "application/json": {"schema": {"$ref": f"#/components/schemas/{req_cls}"}}
                },
            },
            "responses": {
                "200": {
                    "description": "Resultado determinístico e zero-PII",
                    "content": {
                        "application/json": {"schema": {"$ref": f"#/components/schemas/{resp_cls}"}}
                    },
                },
                "422": {"description": "Erro de validação ou PII rejeitado"},
            },
        }

    return {
        "openapi": "3.1.0",
        "info": {
            "title": "mei-br API (Zero-PII)",
            "version": version,
            "description": (
                "API determinística e zero-PII para regras do MEI e ME (LC 123/2006, LC 238/2026, "
                "CGSN 190/195/196/198). Jamais envie CPF, CNPJ, razão social ou e-mail."
            ),
        },
        "paths": {
            "/health": {
                "get": {
                    "summary": "Health check",
                    "responses": {"200": {"description": "Serviço ativo"}},
                }
            },
            "/api/v1/params": {
                "get": {
                    "summary": "Parâmetros normativos vigentes e lista de versões",
                    "parameters": [
                        {
                            "name": "data_referencia",
                            "in": "query",
                            "required": False,
                            "schema": {"type": "string", "format": "date"},
                        }
                    ],
                    "responses": {"200": {"description": "Parâmetros vigentes"}},
                }
            },
            "/api/v1/cnae": {
                "post": _post_op(
                    "Consultar CNAE e Anexo XI (471 ocupações + vedadas + art. 18-B)",
                    "CnaeLookupInput",
                    "CnaeLookupResult",
                )
            },
            "/api/v1/desenquadramento": {
                "post": _post_op(
                    "Simular limite MEI, 80% de compras e comparativo MEI vs ME",
                    "DesenquadramentoInput",
                    "DesenquadramentoResult",
                )
            },
            "/api/v1/perdao": {
                "post": _post_op(
                    "Avaliar perdão federal MEI (LC 238/2026) e detector anti-golpe",
                    "PerdaoDividasInput",
                    "PerdaoDividasResult",
                )
            },
            "/api/v1/funcionario": {
                "post": _post_op(
                    "Calcular custo real de 1 ou 2 empregados no MEI (art. 18-C)",
                    "FuncionarioMeiInput",
                    "FuncionarioMeiResult",
                )
            },
            "/api/v1/preco-nfse": {
                "post": _post_op(
                    "Simular formação de preço, regras de NFS-e/NF-e e multa MAED",
                    "PrecoNfseInput",
                    "PrecoNfseResult",
                )
            },
            "/api/v1/compras-publicas": {
                "post": _post_op(
                    "Avaliar venda para o governo como MEI/ME (Contrata+Brasil & PNCP)",
                    "ComprasPublicasInput",
                    "ComprasPublicasResult",
                )
            },
            "/api/v1/irpf-mei": {
                "post": _post_op(
                    "Apurar lucro isento vs. tributável do MEI no IRPF (Lei 15.270/2025)",
                    "IrpfMeiInput",
                    "IrpfMeiResult",
                )
            },
            "/api/v1/fator-r": {
                "post": _post_op(
                    "Otimizar Fator R (>= 28%) e pró-labore mínimo para Anexo III na ME",
                    "FatorRInput",
                    "FatorRResult",
                )
            },
            "/api/v1/previdencia": {
                "post": _post_op(
                    "Avaliar carências do MEI, qualidade de segurado e complementação GPS 1910",
                    "PrevidenciaMeiInput",
                    "PrevidenciaMeiResult",
                )
            },
            "/api/v1/reforma-tributaria": {
                "post": _post_op(
                    "Comparar Simples Unificado (DAS) vs. Híbrido (IBS/CBS por fora) na ME",
                    "ReformaTributariaMeInput",
                    "ReformaTributariaMeResult",
                )
            },
            "/api/v1/exportacao-servicos": {
                "post": _post_op(
                    "Simular exportação de serviços (MEI/ME), isenções PGDAS-D e IOF 0%",
                    "ExportacaoServicosInput",
                    "ExportacaoServicosResult",
                )
            },
            "/api/v1/conflitos-mei": {
                "post": _post_op(
                    "Diagnosticar conflitos CLT, INSS, Seguro-Desemprego, Bolsa Família e cargos",
                    "ConflitosMeiInput",
                    "ConflitosMeiResult",
                )
            },
            "/api/v1/credito-mei": {
                "post": _post_op(
                    "Comparar Crédito Oficial ProCred 360 vs. Pronampe vs. Capital de Giro",
                    "CreditoOficialInput",
                    "CreditoOficialResult",
                )
            },
            "/api/v1/guia-mei": {
                "post": _post_op(
                    "Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar MEI->ME ou Baixar)",
                    "GuiaOperacaoMeiInput",
                    "GuiaOperacaoMeiResult",
                )
            },
            "/api/v1/segregacao-pgdas": {
                "post": _post_op(
                    "Simular Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST e ISS Retido)",
                    "SegregacaoPgdasInput",
                    "SegregacaoPgdasResult",
                )
            },
            "/api/v1/simples-vs-presumido": {
                "post": _post_op(
                    "Comparar Simples Nacional (incluindo Anexo IV) vs. Lucro Presumido",
                    "SimplesVsPresumidoInput",
                    "SimplesVsPresumidoResult",
                )
            },
            "/api/v1/nanoempreendedor": {
                "post": _post_op(
                    "Comparar Nanoempreendedor (LC 214/2025) vs. MEI vs. ME (Virada 2027)",
                    "NanoempreendedorInput",
                    "NanoempreendedorResult",
                )
            },
            "/api/v1/retirada-socios-me": {
                "post": _post_op(
                    "Planejar retirada de socios ME (pro-labore, lucros, trava 50k) e EI/SLU/LTDA",
                    "RetiradaSociosMeInput",
                    "RetiradaSociosMeResult",
                )
            },
            "/api/v1/parcelamento-dividas": {
                "post": _post_op(
                    "Parcelamento de Dividas MEI/ME (PGFN vs. 60x) e Risco de Exclusao Simples",
                    "ParcelamentoDividasInput",
                    "ParcelamentoDividasResult",
                )
            },
            "/api/v1/unit-economics-difal": {
                "post": _post_op(
                    "Unit Economics por Canal (iFood, ML, Shopee, Maquininha) e DIFAL ICMS",
                    "UnitEconomicsDifalInput",
                    "UnitEconomicsDifalResult",
                )
            },
            "/api/v1/rescisao-equipe": {
                "post": _post_op(
                    "Rescisao TRCT, Ferias, 13o e Custo de Equipe MEI vs. ME",
                    "RescisaoEquipeInput",
                    "RescisaoEquipeResult",
                )
            },
            "/api/v1/calendario-obrigacoes": {
                "post": _post_op(
                    "Calendario Fiscal e Trabalhista Personalizado (.ics), DET e NFS-e",
                    "CalendarioObrigacoesInput",
                    "CalendarioObrigacoesResult",
                )
            },
            "/api/v1/capital-de-giro-split": {
                "post": _post_op(
                    "Capital de Giro (Ciclo Financeiro) e Split Payment LC 214/2025",
                    "CapitalGiroSplitInput",
                    "CapitalGiroSplitResult",
                )
            },
            "/api/v1/validador-xml": {
                "post": _post_op(
                    "Validador Offline XML (NFS-e Padrao Nacional e NF-e 2027) Zero-PII",
                    "ValidadorXmlInput",
                    "ValidadorXmlResult",
                )
            },
            "/api/v1/raio-x": {
                "post": _post_op(
                    "Raio-X Completo MEI/ME Zero-PII (Top 3 Riscos e Top 3 Economias)",
                    "RaioXInput",
                    "RaioXResult",
                )
            },
            "/api/v1/importacao-produtos": {
                "post": _post_op(
                    "Simular Importacao de Produtos (RTS/DUIMP, NCM offline, Radar e 5 Regimes)",
                    "ImportacaoProdutosInput",
                    "ImportacaoProdutosResult",
                )
            },
            "/api/v1/exportacao-produtos": {
                "post": _post_op(
                    "Simular Exportacao de Produtos (Exporta Facil/DU-E, Imunidades e 5 Regimes)",
                    "ExportacaoProdutosInput",
                    "ExportacaoProdutosResult",
                )
            },
        },
        "components": {"schemas": schemas},
    }


def render_docs_html(version: str) -> str:
    """Renderiza página simples e offline de documentação interativa das rotas REST e MCP."""
    safe_ver = html.escape(version)
    return f"""<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>mei-br API Docs (v{safe_ver})</title>
    <style>
      body {{
        font-family: system-ui, -apple-system, sans-serif; max-width: 860px;
        margin: 2rem auto; padding: 0 1rem; line-height: 1.55; color: #182430;
      }}
      code {{ background: #f3efe6; padding: 0.15rem 0.4rem; border-radius: 4px; }}
      li {{ margin: 0.45rem 0; }}
    </style>
  </head>
  <body>
    <h1>mei-br — API REST &amp; MCP Streamable HTTP (v{safe_ver})</h1>
    <p>Motor determinístico e estritamente <strong>zero-PII</strong> (nunca envie CNPJ ou CPF).</p>
    <ul>
      <li><code>GET /health</code> — status e metadados</li>
      <li><code>GET /api/v1/params?data_referencia=YYYY-MM-DD</code> — parâmetros normativos</li>
      <li><code>POST /api/v1/cnae</code> — Buscador CNAE / Anexo XI</li>
      <li><code>POST /api/v1/desenquadramento</code> — Termômetro de Limite &amp; MEI → ME</li>
      <li><code>POST /api/v1/perdao</code> — Perdão de Dívidas LC 238/2026 &amp; Anti-Golpe</li>
      <li><code>POST /api/v1/funcionario</code> — Custo de 1 ou 2 Empregados</li>
      <li><code>POST /api/v1/preco-nfse</code> — Formação de Preço, NFS-e &amp; MAED</li>
      <li><code>POST /api/v1/compras-publicas</code> — Contrata+Brasil / PNCP</li>
      <li><code>POST /api/v1/irpf-mei</code> — MEI no IRPF (Lei 15.270/2025)</li>
      <li><code>POST /api/v1/fator-r</code> — Otimizador Fator R &amp; Pró-Labore (ME)</li>
      <li><code>POST /api/v1/previdencia</code> — Previdência MEI &amp; GPS 1910</li>
      <li><code>POST /api/v1/reforma-tributaria</code> — Reforma Tributária ME (IBS/CBS)</li>
      <li><code>POST /api/v1/exportacao-servicos</code> — Exportação de Serviços MEI/ME</li>
      <li>
        <code>POST /api/v1/conflitos-mei</code> — Conflitos CLT, Seguro &amp; Bolsa Família
      </li>
      <li>
        <code>POST /api/v1/credito-mei</code> — Crédito Oficial (ProCred 360 vs. Pronampe)
      </li>
      <li>
        <code>POST /api/v1/guia-mei</code> — Guia Oficial .gov.br Anti-Golpe (Abrir/Alterar/Baixar)
      </li>
      <li>
        <code>POST /api/v1/segregacao-pgdas</code> — Segregação PGDAS-D (Monofásicos, ST &amp; ISS)
      </li>
      <li>
        <code>POST /api/v1/simples-vs-presumido</code> — Simples Nacional (Anexo IV) vs. Presumido
      </li>
      <li>
        <code>POST /api/v1/nanoempreendedor</code> — Nanoempreendedor (LC 214/2025) vs. MEI vs. ME
      </li>
      <li>
        <code>POST /api/v1/retirada-socios-me</code> — Retirada Sócios ME
        (Trava 50k) &amp; EI/SLU/LTDA
      </li>
      <li>
        <code>POST /api/v1/parcelamento-dividas</code> — Parcelamento Dívidas
        (PGFN vs. 60x) &amp; Exclusão
      </li>
      <li>
        <code>POST /api/v1/unit-economics-difal</code> — Unit Economics por Canal
        &amp; DIFAL ICMS
      </li>
      <li>
        <code>POST /api/v1/rescisao-equipe</code> — Rescisão TRCT, Férias, 13º
        &amp; Custo de Equipe MEI/ME
      </li>
      <li>
        <code>POST /api/v1/calendario-obrigacoes</code> — Calendário Fiscal &amp; Trabalhista
        (.ics), DET e NFS-e 2027
      </li>
      <li>
        <code>POST /api/v1/capital-de-giro-split</code> — Capital de Giro (Ciclo Financeiro)
        &amp; Split Payment LC 214/2025
      </li>
      <li>
        <code>POST /api/v1/validador-xml</code> — Validador Offline XML (NFS-e Padrão Nacional
        &amp; NF-e 2027) Zero-PII
      </li>
      <li>
        <code>POST /api/v1/raio-x</code> — Raio-X Completo MEI/ME Zero-PII (Top 3 Riscos
        e Top 3 Economias)
      </li>
      <li>
        <code>POST /api/v1/importacao-produtos</code> — Importação de Produtos
        (RTS/DUIMP, NCM offline, Radar &amp; 5 Regimes)
      </li>
      <li>
        <code>POST /api/v1/exportacao-produtos</code> — Exportação de Produtos
        (Exporta Fácil / DU-E, Imunidades, Drawback, Reintegra &amp; 5 Regimes)
      </li>
      <li><code>POST /mcp</code> — Endpoint MCP Streamable HTTP</li>
      <li><code>GET /openapi.json</code> — Especificação OpenAPI 3.1</li>
    </ul>
  </body>
</html>
"""


__all__ = ["build_openapi_schema", "render_docs_html"]
