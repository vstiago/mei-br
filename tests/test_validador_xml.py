"""Testes deterministicos para o sanitizador local zero-PII e Ferramenta 25 (validador-xml)."""

from __future__ import annotations

import json
from decimal import Decimal

import pytest

from mei_br.core.xml_sanitizer import (
    SAMPLE_XML_NFE_ME_BITRIBUTACAO,
    SAMPLE_XML_NFE_MEI_2027,
    SAMPLE_XML_NFSE_NACIONAL_2027,
    sanitize_fiscal_xml,
)
from mei_br.engine import run_validador_xml
from mei_br.models import ItemXmlNfeResumo, ValidadorXmlInput


def test_xml_sanitizer_rejects_xxe_and_empty_inputs() -> None:
    with pytest.raises(ValueError, match="vazio"):
        sanitize_fiscal_xml("   ")

    xxe = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY bar "x">]><NFe/>'
    with pytest.raises(ValueError, match=r"DOCTYPE|ENTITY|XXE"):
        sanitize_fiscal_xml(xxe)


def test_xml_sanitizer_strips_all_pii_across_all_samples() -> None:
    env1 = sanitize_fiscal_xml(SAMPLE_XML_NFE_MEI_2027)
    dumped1 = json.dumps(env1.entrada.model_dump(mode="json"), ensure_ascii=False)
    for forbidden in (
        "11222333000181",
        "22333444000172",
        "OFICINA EXEMPLO",
        "COMPRADOR EXEMPLO",
        "RUA TESTE",
        "01001000",
        "compras@exemplo.invalid",
        "teste@exemplo.invalid",
        "123.456.789-00",
        "35270111222333000181550010000001231000001234",
        "REFRIGERANTE",
    ):
        assert forbidden not in dumped1
    assert env1.resumo_sanitizacao.pii_removidos_total >= 12
    assert env1.entrada.tipo_documento == "nfe"
    assert env1.entrada.crt_informado == 1
    assert env1.entrada.itens[0].cfop == "5405"
    assert env1.entrada.itens[0].csosn == "102"

    env2 = sanitize_fiscal_xml(SAMPLE_XML_NFE_ME_BITRIBUTACAO)
    assert len(env2.entrada.itens) == 2
    assert env2.entrada.valor_total_documento == Decimal("4000.00")
    assert env2.entrada.possui_bloco_ibs_cbs is True
    assert "DISTRIBUIDORA" not in json.dumps(env2.entrada.model_dump(mode="json"))

    env3 = sanitize_fiscal_xml(SAMPLE_XML_NFSE_NACIONAL_2027)
    dumped3 = json.dumps(env3.entrada.model_dump(mode="json"))
    assert "44555666000154" not in dumped3
    assert "CONTRATANTE" not in dumped3
    assert env3.entrada.tipo_documento == "nfse_nacional"
    assert env3.entrada.regime_emitente == "mei_das_fixo"
    assert env3.entrada.op_simp_nac == 2
    assert env3.entrada.c_trib_nac == "010701"
    assert env3.entrada.nbs == "115022000"
    assert env3.entrada.iss_retido is True
    assert env3.entrada.possui_bloco_ibs_cbs is True
    assert env3.entrada.cst_ibs_cbs == "000"
    assert env3.entrada.cclass_trib == "000001"


def test_validador_xml_detects_mei_crt_error_and_csosn_cfop_conflict() -> None:
    inp = ValidadorXmlInput(
        tipo_documento="nfe",
        regime_emitente="mei_das_fixo",
        crt_informado=1,
        itens=[
            ItemXmlNfeResumo(
                numero_item=1,
                ncm="22021000",
                cfop="5405",
                csosn="102",
                cst_pis_cofins="49",
                valor_item=Decimal("1800.00"),
                possui_icms_st=True,
            )
        ],
    )
    res = run_validador_xml(inp)
    codes = {d.codigo for d in res.diagnosticos}
    assert "CRT_MEI_DEVE_SER_4" in codes
    assert "CFOP_ST_COM_CSOSN_TRIBUTADO" in codes
    assert "MONO_CST_ATUALIZAR_REVENDA" in codes
    assert res.status_geral == "inconsistente_risco_rejeicao"
    assert res.total_erros == 2


def test_validador_xml_detects_monofasico_st_pgdas_and_clean_mei() -> None:
    env_me = sanitize_fiscal_xml(SAMPLE_XML_NFE_ME_BITRIBUTACAO)
    res_me = run_validador_xml(env_me.entrada)
    codes_me = {d.codigo for d in res_me.diagnosticos}
    assert "CRT_SIMPLES_OK" in codes_me
    assert "MONO_CST_TRIBUTADO_INTEGRAL" in codes_me
    assert "ICMS_ST_SEGREGAR_PGDAS" in codes_me
    assert "IBS_CBS_CODIGOS_INCOMPLETOS" in codes_me
    assert res_me.alerta_bitributacao_pgdas_tool16 is True
    assert res_me.receita_monofasica_identificada == Decimal("2500.00")
    assert res_me.receita_monofasico_e_st_identificada == Decimal("1500.00")

    clean = ValidadorXmlInput(
        tipo_documento="nfe",
        regime_emitente="mei_das_fixo",
        crt_informado=4,
        ano_competencia=2027,
        itens=[
            ItemXmlNfeResumo(
                numero_item=1,
                ncm="61091000",
                cfop="5102",
                csosn="102",
                cst_pis_cofins="49",
                valor_item=Decimal("1200.00"),
            )
        ],
    )
    res_clean = run_validador_xml(clean)
    assert res_clean.status_geral == "aprovado_sem_erros"
    assert res_clean.total_erros == 0
    assert res_clean.total_alertas == 0


def test_validador_xml_nfse_iss_mei_and_nfce_interestadual() -> None:
    env_nfse = sanitize_fiscal_xml(SAMPLE_XML_NFSE_NACIONAL_2027)
    res_nfse = run_validador_xml(env_nfse.entrada)
    codes_nfse = {d.codigo for d in res_nfse.diagnosticos}
    assert "ISS_RETIDO_INDEVIDO_MEI" in codes_nfse
    assert "IBS_CBS_PRESENTE_EM_MEI" in codes_nfse
    assert res_nfse.total_erros == 1

    nfce_err = ValidadorXmlInput(
        tipo_documento="nfce",
        regime_emitente="mei_das_fixo",
        crt_informado=4,
        itens=[ItemXmlNfeResumo(cfop="6102", csosn="101", valor_item=Decimal("500.00"))],
    )
    res_nfce = run_validador_xml(nfce_err)
    codes_nfce = {d.codigo for d in res_nfce.diagnosticos}
    assert "NFCE_CFOP_INTERESTADUAL" in codes_nfce
    assert "CSOSN_CREDITO_VEDADO_MEI" in codes_nfce
