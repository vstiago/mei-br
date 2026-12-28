"""Testes unitarios de MCP v2: 28 tools, 4 prompts guiados, 5 resources e cliente PNCP."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from mcp.server.mcpserver.exceptions import ToolError, UnexpectedResourceError
from mcp.types import GetPromptResult

from mei_br.core.pncp_client import (
    clear_pncp_cache,
    fetch_pncp_index,
    fetch_pncp_uf,
    validate_uf,
)
from mei_br.mcp_server import (
    MCP_PROMPT_NAMES,
    MCP_RESOURCE_TEMPLATE_URIS,
    MCP_RESOURCE_URIS,
    MCP_TOOL_NAMES,
    create_mcp_server,
)


def _sample_pncp_payloads() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    meta = {
        "schema": "mei-br-pncp-v1",
        "updated_at": "2026-12-13T09:00:00-03:00",
        "source": "PNCP /api/consulta/v1/contratacoes/proposta",
        "status": "ok",
        "max_value_brl": 110000,
        "total": 3,
        "counts": {"SP": 3},
    }
    rows: list[dict[str, Any]] = [
        {
            "id": "pncp-sp-1",
            "uf": "SP",
            "mun": "Campinas",
            "org": "Prefeitura de Campinas",
            "obj": "Contratacao de eletricista para manutencao predial de escolas",
            "mod": "dispensa",
            "mod_label": "Dispensa Eletronica",
            "val": "28500.00",
            "fim": "2099-06-30T18:00:00Z",
            "obj_tipo": "servicos_art_18b",
            "tags": ["exclusivo_me_epp", "art_18b", "ate_81k"],
            "cnae_grupos": ["obras_manutencao"],
            "url": "https://pncp.gov.br/app/editais/1",
        },
        {
            "id": "pncp-sp-2",
            "uf": "SP",
            "mun": "Santos",
            "org": "Prefeitura de Santos",
            "obj": "Aquisicao de papelaria e suprimentos de escritorio",
            "mod": "pregao",
            "mod_label": "Pregao Eletronico",
            "val": "95000.00",
            "fim": "2099-07-15T14:00:00Z",
            "obj_tipo": "bens_comuns",
            "tags": ["exclusivo_me_epp"],
            "url": "https://pncp.gov.br/app/editais/2",
        },
        {
            "id": "pncp-sp-expirado",
            "uf": "SP",
            "mun": "Sorocaba",
            "org": "Prefeitura de Sorocaba",
            "obj": "Servico eletrico ja encerrado",
            "mod": "dispensa",
            "mod_label": "Dispensa Eletronica",
            "val": "12000.00",
            "fim": "2020-01-01T12:00:00Z",
            "obj_tipo": "servicos_art_18b",
            "tags": ["art_18b", "ate_81k"],
            "url": "https://pncp.gov.br/app/editais/expired",
        },
    ]
    return meta, rows


def test_mcp_v2_tools_prompts_and_resources_inventory() -> None:
    meta, sp_rows = _sample_pncp_payloads()

    def _mock_fetcher(url: str, _timeout: float) -> Any:
        if url.endswith("/meta.json"):
            return meta
        if url.endswith("/SP.json"):
            return sp_rows
        raise OSError("unexpected url")

    server = create_mcp_server(pncp_fetcher=_mock_fetcher)

    async def _run() -> None:
        tools = await server.list_tools()
        assert len(tools) == 28
        assert [t.name for t in tools] == list(MCP_TOOL_NAMES)
        by_name = {t.name: t for t in tools}
        for t in tools:
            assert t.annotations is not None
            assert t.annotations.read_only_hint is True
            assert t.annotations.destructive_hint is False
            expected_open_world = t.name == "buscar_editais_pncp"
            assert t.annotations.open_world_hint is expected_open_world
        assert "buscar_editais_pncp" in by_name
        assert "simular_importacao_produtos" in by_name
        assert "simular_exportacao_produtos" in by_name

        prompts = await server.list_prompts()
        assert [p.name for p in prompts] == list(MCP_PROMPT_NAMES)
        assert len(prompts) == 4

        resources = await server.list_resources()
        assert [str(r.uri) for r in resources] == list(MCP_RESOURCE_URIS)
        assert "mei-br://ncm-comex" in [str(r.uri) for r in resources]

        templates = await server.list_resource_templates()
        assert [str(t.uri_template) for t in templates] == list(MCP_RESOURCE_TEMPLATE_URIS)

    asyncio.run(_run())


def test_mcp_prompts_execution_and_zero_pii_guard() -> None:
    server = create_mcp_server()

    async def _run() -> None:
        p1 = await server.get_prompt(
            "diagnostico-completo-mei",
            {
                "enquadramento": "mei_geral",
                "cnae_ou_ocupacao": "eletricista",
                "faturamento_12m": "95000",
            },
        )
        assert isinstance(p1, GetPromptResult)
        assert len(p1.messages) == 1
        assert "diagnostico_completo_mei_me" in str(p1.messages[0].content)

        p2 = await server.get_prompt(
            "planejar-migracao-mei-para-me",
            {"faturamento_12m": "135000", "folha_e_pro_labore_mensal": "3500"},
        )
        assert isinstance(p2, GetPromptResult)
        assert "simular_desenquadramento_mei" in str(p2.messages[0].content)
        assert "planejar_retirada_socios_me" in str(p2.messages[0].content)

        p3 = await server.get_prompt(
            "checklist-virada-2027",
            {"enquadramento": "mei_geral", "possui_empregados": "sim"},
        )
        assert isinstance(p3, GetPromptResult)
        p3_text = str(p3.messages[0].content)
        assert "mei-br://params/2027-01" in p3_text
        assert "simular_preco_e_nf_mei" in p3_text
        assert "estrategia_nf_pf_2027" in p3_text
        assert "dia_fechamento_nf_consolidada" in p3_text
        assert "misto_pf_pj" in p3_text
        assert "manuais/NTs operacionais pendentes" in p3_text
        assert "2028" in p3_text
        assert "último dia" in p3_text
        assert "Nanoempreendedor" in p3_text
        assert "cliente_pf_solicitou_nf" in p3_text
        assert "volume_vendas_pf" in p3_text

        p4 = await server.get_prompt(
            "avaliar-edital-pncp",
            {"uf": "sp", "cnae_ou_ocupacao": "eletricista"},
        )
        assert isinstance(p4, GetPromptResult)
        assert "buscar_editais_pncp" in str(p4.messages[0].content)
        assert "SP" in str(p4.messages[0].content)

        with pytest.raises((ToolError, ValueError), match=r"Error rendering prompt|zero-PII"):
            await server.get_prompt(
                "diagnostico-completo-mei",
                {"cnae_ou_ocupacao": "12345678900"},
            )

        with pytest.raises((ToolError, ValueError), match=r"Error rendering prompt|zero-PII"):
            await server.get_prompt(
                "checklist-virada-2027",
                {"enquadramento": "12345678900"},
            )

        with pytest.raises((ToolError, ValueError), match=r"Error rendering prompt|UF invalida"):
            await server.get_prompt("avaliar-edital-pncp", {"uf": "XX"})

    asyncio.run(_run())


def test_mcp_resources_anexo_xi_and_pncp_online_plus_validation() -> None:
    meta, sp_rows = _sample_pncp_payloads()

    def _online_fetcher(url: str, _timeout: float) -> Any:
        if url.endswith("/meta.json"):
            return meta
        if url.endswith("/SP.json"):
            return sp_rows
        raise OSError("404 not found")

    server = create_mcp_server(pncp_fetcher=_online_fetcher)

    async def _run() -> None:
        anexo_parts = await server.read_resource("mei-br://anexo-xi")
        anexo_json = json.loads("".join(getattr(p, "content", str(p)) for p in anexo_parts))
        assert anexo_json["total_ocupacoes"] == 471
        assert len(anexo_json["ocupacoes"]) == 471
        assert len(anexo_json["ocupacoes_vedadas"]) > 0

        ncm_parts = await server.read_resource("mei-br://ncm-comex")
        ncm_json = json.loads("".join(getattr(p, "content", str(p)) for p in ncm_parts))
        assert len(ncm_json["itens"]) == 50
        assert any(row["ncm"] == "85171300" for row in ncm_json["itens"])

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
        assert "85171300" in json.dumps(res_imp, default=str)

        res_exp = await server.call_tool(
            "simular_exportacao_produtos",
            {
                "entrada": {
                    "ncm_consulta": "09012100",
                    "via_transporte": "postal_correios",
                    "valor_fob_moeda": "12000.00",
                },
                "data_referencia": "2027-01-15",
            },
        )
        assert res_exp is not None
        assert "09012100" in json.dumps(res_exp, default=str)

        idx_parts = await server.read_resource("mei-br://pncp-radar/index")
        idx_json = json.loads("".join(getattr(p, "content", str(p)) for p in idx_parts))
        assert idx_json["status"] == "ok"
        assert idx_json["total"] == 3
        assert idx_json["counts"]["SP"] == 3

        sp_parts = await server.read_resource("mei-br://pncp-radar/SP")
        sp_json = json.loads("".join(getattr(p, "content", str(p)) for p in sp_parts))
        assert sp_json["status"] == "ok"
        assert sp_json["uf"] == "SP"
        assert sp_json["total"] == 2
        ids = [row["id"] for row in sp_json["editais"]]
        assert "pncp-sp-1" in ids
        assert "pncp-sp-2" in ids
        assert "pncp-sp-expirado" not in ids

        res_tool = await server.call_tool(
            "buscar_editais_pncp",
            {
                "entrada": {
                    "uf": "SP",
                    "cnae_ou_ocupacao": "eletricista",
                    "modalidade": "dispensa",
                    "tag": "art_18b",
                    "valor_maximo": "81000.00",
                    "limite": 5,
                }
            },
        )
        tool_text = json.dumps(res_tool, default=str)
        assert "pncp-sp-1" in tool_text
        assert "pncp-sp-2" not in tool_text
        assert "pncp-sp-expirado" not in tool_text

        with pytest.raises((ToolError, UnexpectedResourceError)):
            await server.read_resource("mei-br://pncp-radar/XX")
        with pytest.raises((ToolError, UnexpectedResourceError)):
            await server.read_resource("mei-br://pncp-radar/12345678900")

    asyncio.run(_run())


def test_mcp_pncp_graceful_offline_fallback_and_cache() -> None:
    def _failing_fetcher(_url: str, _timeout: float) -> Any:
        raise OSError("network unreachable offline")

    server = create_mcp_server(pncp_fetcher=_failing_fetcher)

    async def _run() -> None:
        idx_parts = await server.read_resource("mei-br://pncp-radar/index")
        idx_json = json.loads("".join(getattr(p, "content", str(p)) for p in idx_parts))
        assert idx_json["status"] == "offline_fallback"
        assert idx_json["total"] == 0

        uf_parts = await server.read_resource("mei-br://pncp-radar/MG")
        uf_json = json.loads("".join(getattr(p, "content", str(p)) for p in uf_parts))
        assert uf_json["status"] == "offline_fallback"
        assert uf_json["uf"] == "MG"
        assert uf_json["editais"] == []

        res_offline = await server.call_tool(
            "buscar_editais_pncp",
            {"entrada": {"uf": "MG", "consulta": "eletrica"}},
        )
        assert "offline_fallback" in json.dumps(res_offline, default=str)

    asyncio.run(_run())

    clear_pncp_cache()
    assert validate_uf(" sp ") == "SP"
    with pytest.raises(ValueError, match="zero-PII"):
        validate_uf("12345678900")

    offline_meta = fetch_pncp_index(fetcher=_failing_fetcher)
    assert offline_meta["status"] == "offline_fallback"
    offline_uf = fetch_pncp_uf("BA", fetcher=_failing_fetcher)
    assert offline_uf["status"] == "offline_fallback"


def test_pncp_client_ssrf_scheme_guard_and_size_cap(monkeypatch: pytest.MonkeyPatch) -> None:
    import urllib.request

    from mei_br.core.pncp_client import (
        MAX_PNCP_RESPONSE_BYTES,
        _default_fetcher,
        _resolve_base_url,
    )

    assert _resolve_base_url("https://vstiago.github.io/mei-br/data/pncp/") == (
        "https://vstiago.github.io/mei-br/data/pncp"
    )
    assert _resolve_base_url("http://127.0.0.1:8080/data/pncp") == (
        "http://127.0.0.1:8080/data/pncp"
    )

    for bad_url in (
        "file:///etc/passwd",
        "http://example.com/pncp",
        "ftp://example.com/pncp",
        "https://user:pass@vstiago.github.io/pncp",
    ):
        with pytest.raises(ValueError):
            _resolve_base_url(bad_url)
        with pytest.raises(ValueError):
            _default_fetcher(bad_url, 2.0)

    class _OversizedResp:
        def __enter__(self) -> _OversizedResp:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self, n: int = -1) -> bytes:
            limit = n if n > 0 else MAX_PNCP_RESPONSE_BYTES + 1
            return b"x" * limit

    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda *_args, **_kwargs: _OversizedResp(),
    )
    with pytest.raises(ValueError, match="excede o limite"):
        _default_fetcher("https://vstiago.github.io/mei-br/data/pncp/SP.json", 2.0)
