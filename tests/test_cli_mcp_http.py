"""Testes de integração da CLI (Click), servidor MCP (SDK v2) e servidor ASGI HTTP/REST."""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
from pathlib import Path

from click.testing import CliRunner
from starlette.testclient import TestClient

from mei_br import __version__
from mei_br.cli import main as cli_main
from mei_br.core.xml_sanitizer import SAMPLE_XML_NFE_MEI_2027
from mei_br.http_app import create_http_app
from mei_br.mcp_server import MCP_TOOL_NAMES, create_mcp_server


def test_cli_commands_and_json_output(tmp_path: Path) -> None:
    runner = CliRunner()

    r_params = runner.invoke(cli_main, ["params", "--list", "--json"])
    assert r_params.exit_code == 0
    assert "2026-10" in r_params.output
    assert "2027-01" in r_params.output

    r_demo = runner.invoke(cli_main, ["demo", "--date", "2027-01-15", "--json"])
    assert r_demo.exit_code == 0
    demo_payload = json.loads(r_demo.output)
    assert set(demo_payload.keys()) == {
        "cnae_eletricista",
        "desenquadramento",
        "perdao_dividas",
        "funcionario_mei",
        "preco_nfse",
        "compras_publicas",
        "irpf_mei",
        "fator_r_me",
        "previdencia_mei",
        "reforma_tributaria_me",
        "exportacao_servicos",
        "conflitos_mei",
        "credito_oficial",
        "guia_operacao_mei",
        "segregacao_pgdas",
        "simples_vs_presumido",
        "nanoempreendedor",
        "retirada_socios_me",
        "parcelamento_dividas",
        "unit_economics_difal",
        "rescisao_equipe",
        "calendario_obrigacoes",
        "capital_de_giro_split",
        "validador_xml",
        "importacao_produtos",
        "exportacao_produtos",
        "raio_x",
    }

    for args in (
        ["cnae", "4321-5/00", "--date", "2027-01-15", "--json"],
        ["desenquadramento", "--faturamento", "88500", "--date", "2026-12-01", "--json"],
        ["perdao", "--divida-inss", "2000", "--meses-atraso", "12", "--json"],
        ["funcionario", "--qtd", "2", "--salario", "1743", "--date", "2027-01-15", "--json"],
        ["preco-nfse", "--cliente", "pessoa_fisica", "--date", "2027-01-15", "--json"],
        ["compras-publicas", "--valor", "30000", "--objeto", "servicos_art_18b", "--json"],
        ["irpf", "--receita", "80000", "--despesas", "10000", "--date", "2027-01-15", "--json"],
        ["fator-r", "--faturamento", "15000", "--date", "2027-01-15", "--json"],
        ["previdencia", "--tipo-mei", "mei_geral", "--contribuicoes", "24", "--json"],
        ["reforma-me", "--faturamento", "30000", "--b2b", "80", "--date", "2027-01-15", "--json"],
        [
            "exportacao",
            "--porte",
            "me_anexo_3",
            "--valor",
            "3000",
            "--cotacao",
            "5.80",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "conflitos",
            "--clt",
            "--salario-clt",
            "7500",
            "--seguro-desemprego",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "credito",
            "--porte",
            "mei",
            "--faturamento",
            "80000",
            "--valor",
            "20000",
            "--lideranca-feminina",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "guia",
            "--operacao",
            "baixar_mei",
            "--dividas",
            "--cobranca-taxa",
            "--valor-taxa",
            "380",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "segregacao-pgdas",
            "--anexo",
            "anexo_1",
            "--normal",
            "10000",
            "--monofasico-st",
            "8000",
            "--icms-st",
            "7000",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "simples-presumido",
            "--atividade",
            "servicos_anexo_4",
            "--faturamento",
            "30000",
            "--folha-empregados",
            "6000",
            "--pro-labore",
            "3000",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "nanoempreendedor",
            "--atividade",
            "motorista_entregador_app",
            "--receita",
            "120000",
            "--despesas",
            "36000",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "retirada-socios",
            "--atividade",
            "servicos_anexo_3",
            "--faturamento",
            "40000",
            "--despesas",
            "5000",
            "--socios",
            "1",
            "--periodicidade",
            "anual_unica",
            "--migrando-mei",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "parcelamento",
            "--porte",
            "me",
            "--principal",
            "18000",
            "--dias-atraso",
            "180",
            "--pgfn",
            "--capag",
            "c_baixa",
            "--termo-exclusao",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "canais",
            "--porte",
            "mei",
            "--preco",
            "100",
            "--custo-nf",
            "50",
            "--frete-compra",
            "4",
            "--uf-origem",
            "SP",
            "--uf-destino",
            "BA",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "rescisao",
            "--regime",
            "me_anexo_1_2_3_5",
            "--salario",
            "2200",
            "--qtd",
            "2",
            "--faturamento",
            "25000",
            "--pro-labore",
            "3000",
            "--fator-r",
            "--tipo-desligamento",
            "acordo_484a",
            "--abono-dias",
            "10",
            "--fracionamento",
            "2",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "calendario",
            "--porte",
            "mei_geral",
            "--ano",
            "2027",
            "--perdao-lc238",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "capital-giro",
            "--regime",
            "me_simples_hibrido",
            "--fase",
            "pleno_2033",
            "--faturamento",
            "40000",
            "--caixa",
            "10000",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "validar-xml",
            "--tipo",
            "nfe",
            "--regime",
            "me_simples_unificado",
            "--crt",
            "1",
            "--cfop",
            "5405",
            "--csosn",
            "102",
            "--ncm",
            "22021000",
            "--valor",
            "5000",
            "--json",
        ],
        [
            "importar",
            "--ncm",
            "85171300",
            "--via",
            "aereo",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "exportar-produtos",
            "--ncm",
            "09012100",
            "--via",
            "postal_correios",
            "--fob",
            "12000",
            "--atividade",
            "industria_anexo_2",
            "--insumos-importados",
            "--custo-insumos-imp",
            "3000",
            "--date",
            "2027-01-15",
            "--json",
        ],
        [
            "raio-x",
            "--enquadramento",
            "mei_geral",
            "--faturamento-12m",
            "95000",
            "--date",
            "2027-01-15",
            "--json",
        ],
    ):
        res = runner.invoke(cli_main, args)
        assert res.exit_code == 0, res.output
        assert isinstance(json.loads(res.output), dict)

    sample_xml_file = tmp_path / "nota_mei.xml"
    sample_xml_file.write_text(SAMPLE_XML_NFE_MEI_2027, encoding="utf-8")
    xml_cli_res = runner.invoke(
        cli_main,
        ["validar-xml", "--xml", str(sample_xml_file), "--json"],
    )
    assert xml_cli_res.exit_code == 0, xml_cli_res.output
    xml_payload = json.loads(xml_cli_res.output)
    assert xml_payload["resumo_sanitizacao"]["pii_removidos_total"] >= 12
    assert "11222333000181" not in xml_cli_res.output
    assert "OFICINA EXEMPLO" not in xml_cli_res.output

    ics_res = runner.invoke(
        cli_main,
        ["calendario", "--porte", "me_simples", "--empregado", "--ics"],
    )
    assert ics_res.exit_code == 0, ics_res.output
    assert "BEGIN:VCALENDAR" in ics_res.output
    assert "END:VCALENDAR" in ics_res.output


def test_mcp_server_v2_tools_and_resources() -> None:
    server = create_mcp_server()

    async def _run() -> None:
        tools = await server.list_tools()
        names = [t.name for t in tools]
        assert names == list(MCP_TOOL_NAMES)
        for t in tools:
            assert t.annotations is not None
            assert t.annotations.read_only_hint is True

        res1 = await server.call_tool(
            "consultar_cnae_mei",
            {"entrada": {"consulta": "eletricista"}, "data_referencia": "2027-01-15"},
        )
        assert res1 is not None

        res2 = await server.call_tool(
            "avaliar_venda_governo_mei",
            {
                "entrada": {
                    "porte_empresa": "mei",
                    "objeto": "servicos_art_18b",
                    "valor_estimado_item_ou_contrato": "30000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res2 is not None

        res3 = await server.call_tool(
            "simular_irpf_mei",
            {
                "entrada": {
                    "atividade": "servicos",
                    "receita_bruta_anual": "100000.00",
                    "despesas_comprovadas_anuais": "10000.00",
                    "outros_rendimentos_tributaveis_anuais": "15000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res3 is not None

        res4 = await server.call_tool(
            "otimizar_fator_r_me",
            {
                "entrada": {"faturamento_mensal": "15000.00"},
                "data_referencia": "2027-01-15",
            },
        )
        assert res4 is not None

        res5 = await server.call_tool(
            "avaliar_previdencia_mei",
            {
                "entrada": {"tipo_mei": "mei_geral", "contribuicoes_em_dia_total": 1},
                "data_referencia": "2026-10-25",
            },
        )
        assert res5 is not None

        res6 = await server.call_tool(
            "simular_reforma_tributaria_me",
            {
                "entrada": {
                    "anexo": "anexo_1",
                    "faturamento_mensal": "50000.00",
                    "fase_reforma": "pleno_2033",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res6 is not None

        res7 = await server.call_tool(
            "simular_exportacao_servicos",
            {
                "entrada": {
                    "porte": "me_anexo_3",
                    "ocupacao_consulta": "programador",
                    "valor_mensal_moeda_estrangeira": "3000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res7 is not None

        res8 = await server.call_tool(
            "diagnosticar_conflitos_mei",
            {
                "entrada": {
                    "possui_emprego_clt": True,
                    "salario_bruto_clt_mensal": "7500.00",
                    "demitido_sem_justa_causa_ou_pedindo_seguro": True,
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res8 is not None

        res9 = await server.call_tool(
            "simular_credito_oficial_mei",
            {
                "entrada": {
                    "porte": "mei",
                    "faturamento_anual_declarado": "80000.00",
                    "valor_desejado": "20000.00",
                    "lideranca_feminina_ou_selo_mulher": True,
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res9 is not None

        res10 = await server.call_tool(
            "guia_oficial_mei_antigolpe",
            {
                "entrada": {
                    "operacao": "baixar_mei",
                    "possui_dividas_das": True,
                    "recebeu_cobranca_taxa_abertura_ou_baixa": True,
                    "valor_taxa_cobrada_brl": "380.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res10 is not None

        res11 = await server.call_tool(
            "simular_segregacao_pgdas",
            {
                "entrada": {
                    "anexo": "anexo_1",
                    "receita_tributacao_normal_mensal": "10000.00",
                    "receita_monofasico_e_icms_st_mensal": "8000.00",
                    "receita_icms_st_mensal": "7000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res11 is not None

        res12 = await server.call_tool(
            "comparar_simples_vs_presumido",
            {
                "entrada": {
                    "atividade": "servicos_anexo_4",
                    "faturamento_mensal": "30000.00",
                    "folha_mensal_empregados": "6000.00",
                    "pro_labore_mensal": "3000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res12 is not None

        res13 = await server.call_tool(
            "comparar_nanoempreendedor_mei_me",
            {
                "entrada": {
                    "atividade": "motorista_entregador_app",
                    "receita_bruta_anual": "120000.00",
                    "despesas_comprovadas_anuais": "36000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res13 is not None

        res14 = await server.call_tool(
            "planejar_retirada_socios_me",
            {
                "entrada": {
                    "atividade": "servicos_anexo_3",
                    "faturamento_mensal": "40000.00",
                    "despesas_operacionais_mensais": "5000.00",
                    "periodicidade_distribuicao": "anual_unica",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res14 is not None
        res15 = await server.call_tool(
            "simular_parcelamento_dividas",
            {
                "entrada": {
                    "porte": "me",
                    "valor_principal_das": "18000.00",
                    "dias_atraso": 180,
                    "inscrito_divida_ativa_pgfn": True,
                    "capacidade_pagamento_pgfn": "c_baixa",
                    "recebeu_termo_exclusao": True,
                    "faturamento_mensal_atual": "25000.00",
                    "atividade_empresa": "servicos_anexo_3",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res15 is not None
        res16 = await server.call_tool(
            "simular_unit_economics_difal",
            {
                "entrada": {
                    "porte": "mei",
                    "preco_venda_unitario": "100.00",
                    "custo_mercadoria_nf_unitario": "50.00",
                    "frete_compra_unitario": "4.00",
                    "uf_origem": "SP",
                    "uf_destino": "BA",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res16 is not None
        res17 = await server.call_tool(
            "simular_rescisao_equipe_mei_me",
            {
                "entrada": {
                    "regime_empregador": "me_anexo_1_2_3_5",
                    "salario_mensal_empregado": "2200.00",
                    "quantidade_empregados_equipe": 2,
                    "tipo_desligamento": "acordo_484a",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res17 is not None
        res18 = await server.call_tool(
            "gerar_calendario_obrigacoes_ics",
            {
                "entrada": {
                    "porte_perfil": "mei_geral",
                    "ano_calendario": 2027,
                    "possui_perdao_lc238": True,
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res18 is not None
        res19 = await server.call_tool(
            "simular_capital_de_giro_split",
            {
                "entrada": {
                    "regime_tributario": "me_simples_hibrido",
                    "fase_reforma": "pleno_2033",
                    "faturamento_mensal": "40000.00",
                    "caixa_atual_disponivel": "10000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res19 is not None
        res20 = await server.call_tool(
            "auditar_resumo_xml_fiscal",
            {
                "entrada": {
                    "tipo_documento": "nfe",
                    "regime_emitente": "me_simples_unificado",
                    "crt_informado": 1,
                    "itens": [
                        {
                            "numero_item": 1,
                            "ncm": "22021000",
                            "cfop": "5405",
                            "csosn": "102",
                            "cst_pis_cofins": "01",
                            "valor_item": "5000.00",
                        }
                    ],
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res20 is not None
        res25 = await server.call_tool(
            "diagnostico_completo_mei_me",
            {
                "entrada": {
                    "enquadramento": "mei_geral",
                    "atividade_principal": "servicos_anexo_3",
                    "faturamento_12m": "95000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res25 is not None
        res_imp = await server.call_tool(
            "simular_importacao_produtos",
            {
                "entrada": {
                    "ncm_consulta": "85171300",
                    "via_transporte": "aereo",
                    "valor_fob_moeda": "1500.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res_imp is not None
        assert "buscar_editais_pncp" in names
        assert "simular_importacao_produtos" in names
        assert "simular_exportacao_produtos" in names
        assert len(names) == 28

        resource_data = await server.read_resource("mei-br://params/2027-01")
        text = "".join(getattr(part, "content", str(part)) for part in resource_data)
        assert "110000.00" in text

    asyncio.run(_run())


def test_http_app_rest_openapi_pii_redaction_and_mcp_streamable() -> None:
    app_discovery = create_http_app(serve_web=False)
    with TestClient(app_discovery) as d_client:
        r_disc = d_client.get("/")
        assert r_disc.status_code == 200
        assert r_disc.json()["endpoints"]["guia_mei"] == "/api/v1/guia-mei"
        assert r_disc.json()["endpoints"]["segregacao_pgdas"] == "/api/v1/segregacao-pgdas"
        assert r_disc.json()["endpoints"]["simples_vs_presumido"] == "/api/v1/simples-vs-presumido"
        assert r_disc.json()["endpoints"]["nanoempreendedor"] == "/api/v1/nanoempreendedor"
        assert r_disc.json()["endpoints"]["retirada_socios_me"] == "/api/v1/retirada-socios-me"
        assert r_disc.json()["endpoints"]["parcelamento_dividas"] == "/api/v1/parcelamento-dividas"
        assert r_disc.json()["endpoints"]["unit_economics_difal"] == "/api/v1/unit-economics-difal"
        assert r_disc.json()["endpoints"]["rescisao_equipe"] == "/api/v1/rescisao-equipe"
        assert (
            r_disc.json()["endpoints"]["calendario_obrigacoes"] == "/api/v1/calendario-obrigacoes"
        )
        assert (
            r_disc.json()["endpoints"]["capital_de_giro_split"] == "/api/v1/capital-de-giro-split"
        )
        assert r_disc.json()["endpoints"]["validador_xml"] == "/api/v1/validador-xml"
        assert r_disc.json()["endpoints"]["importacao_produtos"] == "/api/v1/importacao-produtos"
        assert r_disc.json()["endpoints"]["exportacao_produtos"] == "/api/v1/exportacao-produtos"
        assert r_disc.json()["endpoints"]["raio_x"] == "/api/v1/raio-x"

    app = create_http_app(serve_web=True)
    with TestClient(app) as client:
        r_health = client.get("/health")
        assert r_health.status_code == 200
        assert r_health.json()["version"] == __version__
        assert r_health.json()["zero_pii"] is True

        r_openapi = client.get("/openapi.json")
        assert r_openapi.status_code == 200
        assert "/api/v1/cnae" in r_openapi.json()["paths"]
        assert "/api/v1/irpf-mei" in r_openapi.json()["paths"]
        assert "/api/v1/fator-r" in r_openapi.json()["paths"]
        assert "/api/v1/previdencia" in r_openapi.json()["paths"]
        assert "/api/v1/reforma-tributaria" in r_openapi.json()["paths"]
        assert "/api/v1/exportacao-servicos" in r_openapi.json()["paths"]
        assert "/api/v1/conflitos-mei" in r_openapi.json()["paths"]
        assert "/api/v1/credito-mei" in r_openapi.json()["paths"]
        assert "/api/v1/guia-mei" in r_openapi.json()["paths"]
        assert "/api/v1/segregacao-pgdas" in r_openapi.json()["paths"]
        assert "/api/v1/simples-vs-presumido" in r_openapi.json()["paths"]
        assert "/api/v1/nanoempreendedor" in r_openapi.json()["paths"]
        assert "/api/v1/retirada-socios-me" in r_openapi.json()["paths"]
        assert "/api/v1/parcelamento-dividas" in r_openapi.json()["paths"]
        assert "/api/v1/unit-economics-difal" in r_openapi.json()["paths"]
        assert "/api/v1/rescisao-equipe" in r_openapi.json()["paths"]
        assert "/api/v1/calendario-obrigacoes" in r_openapi.json()["paths"]
        assert "/api/v1/capital-de-giro-split" in r_openapi.json()["paths"]
        assert "/api/v1/validador-xml" in r_openapi.json()["paths"]
        assert "/api/v1/importacao-produtos" in r_openapi.json()["paths"]
        assert "/api/v1/exportacao-produtos" in r_openapi.json()["paths"]
        assert "/api/v1/raio-x" in r_openapi.json()["paths"]

        r_docs = client.get("/docs")
        assert r_docs.status_code == 200

        r_params = client.get("/api/v1/params?data_referencia=2027-01-15")
        assert r_params.status_code == 200
        assert r_params.json()["vigente"]["mei"]["limite_anual_geral"] == "110000.00"

        endpoints_and_payloads: list[tuple[str, dict[str, object]]] = [
            ("/api/v1/cnae", {"consulta": "4321-5/00"}),
            ("/api/v1/desenquadramento", {"faturamento_acumulado_ano": "85000.00"}),
            ("/api/v1/perdao", {"valor_divida_inss_ate_corte": "3000.00"}),
            (
                "/api/v1/funcionario",
                {"quantidade_empregados": 2, "salario_base_por_empregado": "1743.00"},
            ),
            (
                "/api/v1/preco-nfse",
                {"custo_direto_unitario": "50.00", "volume_mensal_estimado": 30},
            ),
            ("/api/v1/compras-publicas", {"valor_estimado_item_ou_contrato": "28000.00"}),
            ("/api/v1/irpf-mei", {"receita_bruta_anual": "80000.00"}),
            ("/api/v1/fator-r", {"faturamento_mensal": "15000.00"}),
            ("/api/v1/previdencia", {"tipo_mei": "mei_geral", "contribuicoes_em_dia_total": 12}),
            ("/api/v1/reforma-tributaria", {"faturamento_mensal": "30000.00"}),
            (
                "/api/v1/exportacao-servicos",
                {"porte": "me_anexo_3", "valor_mensal_moeda_estrangeira": "3000.00"},
            ),
            (
                "/api/v1/conflitos-mei",
                {"possui_emprego_clt": True, "salario_bruto_clt_mensal": "7500.00"},
            ),
            (
                "/api/v1/credito-mei",
                {
                    "porte": "mei",
                    "faturamento_anual_declarado": "80000.00",
                    "valor_desejado": "20000.00",
                },
            ),
            (
                "/api/v1/guia-mei",
                {
                    "operacao": "baixar_mei",
                    "possui_dividas_das": True,
                    "recebeu_cobranca_taxa_abertura_ou_baixa": True,
                    "valor_taxa_cobrada_brl": "380.00",
                },
            ),
            (
                "/api/v1/segregacao-pgdas",
                {
                    "anexo": "anexo_1",
                    "receita_tributacao_normal_mensal": "10000.00",
                    "receita_monofasico_e_icms_st_mensal": "8000.00",
                    "receita_icms_st_mensal": "7000.00",
                },
            ),
            (
                "/api/v1/simples-vs-presumido",
                {
                    "atividade": "servicos_anexo_4",
                    "faturamento_mensal": "30000.00",
                    "folha_mensal_empregados": "6000.00",
                    "pro_labore_mensal": "3000.00",
                },
            ),
            (
                "/api/v1/nanoempreendedor",
                {
                    "atividade": "motorista_entregador_app",
                    "receita_bruta_anual": "120000.00",
                    "despesas_comprovadas_anuais": "36000.00",
                },
            ),
            (
                "/api/v1/retirada-socios-me",
                {
                    "atividade": "servicos_anexo_3",
                    "faturamento_mensal": "40000.00",
                    "despesas_operacionais_mensais": "5000.00",
                    "periodicidade_distribuicao": "anual_unica",
                },
            ),
            (
                "/api/v1/parcelamento-dividas",
                {
                    "porte": "me",
                    "valor_principal_das": "18000.00",
                    "dias_atraso": 180,
                    "inscrito_divida_ativa_pgfn": True,
                    "capacidade_pagamento_pgfn": "c_baixa",
                    "recebeu_termo_exclusao": True,
                    "faturamento_mensal_atual": "25000.00",
                    "atividade_empresa": "servicos_anexo_3",
                },
            ),
            (
                "/api/v1/unit-economics-difal",
                {
                    "porte": "mei",
                    "preco_venda_unitario": "100.00",
                    "custo_mercadoria_nf_unitario": "50.00",
                    "frete_compra_unitario": "4.00",
                    "uf_origem": "SP",
                    "uf_destino": "BA",
                },
            ),
            (
                "/api/v1/rescisao-equipe",
                {
                    "regime_empregador": "me_anexo_1_2_3_5",
                    "salario_mensal_empregado": "2200.00",
                    "quantidade_empregados_equipe": 2,
                    "faturamento_mensal_empresa": "25000.00",
                    "pro_labore_mensal_socios": "3000.00",
                    "atividade_sujeita_fator_r": True,
                    "tipo_desligamento": "acordo_484a",
                },
            ),
            (
                "/api/v1/calendario-obrigacoes",
                {
                    "porte_perfil": "mei_geral",
                    "ano_calendario": 2027,
                    "possui_perdao_lc238": True,
                    "atividade_servicos_iss": True,
                },
            ),
            (
                "/api/v1/capital-de-giro-split",
                {
                    "regime_tributario": "me_simples_hibrido",
                    "fase_reforma": "pleno_2033",
                    "faturamento_mensal": "40000.00",
                    "caixa_atual_disponivel": "10000.00",
                },
            ),
            (
                "/api/v1/validador-xml",
                {
                    "tipo_documento": "nfe",
                    "regime_emitente": "me_simples_unificado",
                    "crt_informado": 1,
                    "itens": [
                        {
                            "numero_item": 1,
                            "ncm": "22021000",
                            "cfop": "5405",
                            "csosn": "102",
                            "cst_pis_cofins": "01",
                            "valor_item": "5000.00",
                        }
                    ],
                },
            ),
            (
                "/api/v1/importacao-produtos",
                {
                    "ncm_consulta": "85171300",
                    "via_transporte": "aereo",
                    "valor_fob_moeda": "1500.00",
                },
            ),
            (
                "/api/v1/exportacao-produtos",
                {
                    "ncm_consulta": "09012100",
                    "via_transporte": "postal_correios",
                    "valor_fob_moeda": "12000.00",
                    "atividade": "industria_anexo_2",
                    "possui_insumos_importados": True,
                    "custo_insumos_importados_brl": "3000.00",
                },
            ),
            (
                "/api/v1/raio-x",
                {
                    "enquadramento": "mei_geral",
                    "atividade_principal": "servicos_anexo_3",
                    "consulta_cnae_ou_ocupacao": "eletricista",
                    "faturamento_12m": "95000.00",
                },
            ),
        ]
        for path, body in endpoints_and_payloads:
            resp = client.post(f"{path}?data_referencia=2027-01-15", json=body)
            assert resp.status_code == 200, resp.text
            assert resp.headers.get("cache-control") == "no-store"
            assert "default-src 'none'" in resp.headers.get("content-security-policy", "")
            assert "geolocation=()" in resp.headers.get("permissions-policy", "")

        docs_csp = r_docs.headers.get("content-security-policy", "")
        assert "default-src 'self'" in docs_csp
        assert "script-src 'self'" in docs_csp
        assert "font-src 'self'" in docs_csp
        assert "fonts.googleapis.com" not in docs_csp
        assert "fonts.gstatic.com" not in docs_csp

        # Garante rejeição zero-PII com status 422 e sem vazar o CNPJ na resposta
        secret_cnpj = "12.345.678/0001-95"
        r_pii = client.post(
            "/api/v1/desenquadramento",
            json={"faturamento_acumulado_ano": "50000.00", "cnpj": secret_cnpj},
        )
        assert r_pii.status_code == 422
        assert secret_cnpj not in r_pii.text

        # Garante bloqueio 413 quando POST /mcp ultrapassa 128 KB
        r_mcp_big = client.post(
            "/mcp",
            headers={
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            },
            content=b'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"pad":"'
            + (b"a" * 140_000)
            + b'"}}',
        )
        assert r_mcp_big.status_code == 413

        # MCP Streamable HTTP endpoint
        r_mcp = client.post(
            "/mcp",
            headers={
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            },
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/list",
                "params": {},
            },
        )
        assert r_mcp.status_code == 200, r_mcp.text
        tools_payload = r_mcp.json()
        tool_names = [t["name"] for t in tools_payload["result"]["tools"]]
        assert tool_names == list(MCP_TOOL_NAMES)


def test_http_app_module_lazy_app_init() -> None:
    script = (
        "import mei_br.http_app as m; "
        "from starlette.applications import Starlette; "
        "assert m._DEFAULT_APP is None; "
        "inst = m.app; "
        "assert isinstance(inst, Starlette); "
        "assert m._DEFAULT_APP is inst; "
        "assert m.app is inst"
    )
    proc = subprocess.run(
        [sys.executable, "-c", script],
        check=True,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0


def test_cli_preco_nfse_misto_pf_pj_and_volume_vendas_pf() -> None:
    runner = CliRunner()
    res = runner.invoke(
        cli_main,
        [
            "preco-nfse",
            "--tipo-cliente",
            "misto_pf_pj",
            "--volume-vendas-pf",
            "recorrente_alto",
            "--operacao",
            "comercio_industria_icms",
            "--date",
            "2027-01-15",
            "--json",
        ],
    )
    assert res.exit_code == 0, res.output
    payload = json.loads(res.output)
    assert payload["emissao_nf_obrigatoria"] is True
    assert payload["modalidade_nf"] == "mista_pj_individual_e_pf_simplificada_2027"
    assert payload["estrategia_pf_recomendada"] == "consolidada_mensal"
    assert any("trânsito físico" in a.lower() for a in payload["alertas"])

    res_alias = runner.invoke(
        cli_main,
        [
            "preco-nfse",
            "--cliente",
            "pessoa_fisica",
            "--volume-vendas-pf",
            "baixo_esporadico",
            "--date",
            "2027-01-15",
            "--json",
        ],
    )
    assert res_alias.exit_code == 0, res_alias.output
    payload_alias = json.loads(res_alias.output)
    assert payload_alias["estrategia_pf_recomendada"] == "dasn_anual"


def test_cli_calendario_nf_pf_2027() -> None:
    runner = CliRunner()
    res = runner.invoke(
        cli_main,
        [
            "calendario",
            "--porte",
            "mei_geral",
            "--ano",
            "2027",
            "--estrategia-nf-pf",
            "consolidada_mensal",
            "--dia-fechamento-nf-consolidada",
            "28",
            "--date",
            "2027-01-15",
            "--json",
        ],
    )
    assert res.exit_code == 0, res.output
    payload = json.loads(res.output)
    assert payload["total_eventos_mensais"] == 24
    codes = [e["codigo"] for e in payload["eventos"]]
    assert sum(1 for c in codes if c.startswith("nf-consolidada-pf-2027-")) == 12


def test_http_data_fallback_routes_without_web_data(tmp_path: Path) -> None:
    empty_web_dir = tmp_path / "web_without_data"
    empty_web_dir.mkdir()
    (empty_web_dir / "index.html").write_text("<html><body>ok</body></html>", encoding="utf-8")

    app = create_http_app(serve_web=True, web_dir=empty_web_dir)
    with TestClient(app) as client:
        for route_path, expected_key in (
            ("/data/anexo_xi.json", "ocupacoes"),
            ("/data/cnae_sectors.json", "groups"),
        ):
            resp = client.get(route_path)
            assert resp.status_code == 200, route_path
            assert resp.headers["content-type"].startswith("application/json")
            data = resp.json()
            assert isinstance(data, dict)
            assert expected_key in data
            assert len(data[expected_key]) > 0
