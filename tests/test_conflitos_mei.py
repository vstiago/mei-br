"""Testes da Ferramenta 12: Conflitos do MEI (CLT, INSS, Seguro-Desemprego e Bolsa Família)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_conflitos_mei
from mei_br.models import ConflitosMeiInput


def test_conflito_clt_excedendo_teto_inss_e_recurso_seguro_desemprego() -> None:
    res = run_conflitos_mei(
        ConflitosMeiInput(
            possui_emprego_clt=True,
            salario_bruto_clt_mensal=Decimal("7500.00"),
            demitido_sem_justa_causa_ou_pedindo_seguro=True,
            mei_teve_faturamento_recente=False,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.pode_ser_mei is True
    assert res.status_geral == "atencao"
    # SM 2027 (1744.00) + CLT (7500.00) = 9244.00 > teto 8475.55 => excedente 768.45
    assert res.salario_contribuicao_combinado_inss == Decimal("9244.00")
    assert res.excede_teto_inss is True
    assert res.excedente_teto_inss_mensal == Decimal("768.45")
    assert res.seguro_desemprego_status == "provavel_bloqueio_com_recurso"
    assert len(res.checklist_recurso_seguro_desemprego) == 5
    assert any("DASN-SIMEI" in item for item in res.checklist_recurso_seguro_desemprego)
    assert len(res.matriz_conflitos) == 6
    assert "https://vstiago.github.io/direitos-br/seguro-desemprego/" in res.links_direitos_br


def test_conflito_impedimento_servidor_federal_e_socio() -> None:
    res = run_conflitos_mei(
        ConflitosMeiInput(
            socio_titular_outra_empresa=True,
            possui_filial=True,
            servidor_publico_federal=True,
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res.pode_ser_mei is False
    assert res.status_geral == "impedido"
    assert res.matriz_conflitos[0].status == "bloqueado_ou_risco_alto"
    assert res.matriz_conflitos[1].status == "bloqueado_ou_risco_alto"


def test_conflito_bolsa_familia_regra_protecao_vs_desligamento() -> None:
    # 3 pessoas, renda total = 1500.00 => 500.00 per capita -> Regra de Proteção (entre 218 e 706)
    res_prot = run_conflitos_mei(
        ConflitosMeiInput(
            recebe_bolsa_familia=True,
            pessoas_na_familia=3,
            lucro_mensal_mei_estimado=Decimal("1500.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_prot.bolsa_familia_status == "regra_protecao_50_pct"
    assert res_prot.renda_per_capita_familiar_mensal == Decimal("500.00")
    assert res_prot.status_geral == "atencao"

    # 3 pessoas, renda total = 2400.00 => 800.00 per capita > 706.00 -> Desligamento
    res_out = run_conflitos_mei(
        ConflitosMeiInput(
            recebe_bolsa_familia=True,
            pessoas_na_familia=3,
            lucro_mensal_mei_estimado=Decimal("2400.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_out.bolsa_familia_status == "acima_limite_desligamento"
    assert res_out.renda_per_capita_familiar_mensal == Decimal("800.00")


def test_conflito_beneficio_inss_incapacidade_e_aposentado() -> None:
    res_incap = run_conflitos_mei(
        ConflitosMeiInput(recebe_beneficio_inss_incapacidade_ou_bpc=True),
        reference_date=date(2027, 1, 15),
    )
    assert res_incap.status_geral == "atencao"
    assert res_incap.matriz_conflitos[5].status == "bloqueado_ou_risco_alto"

    res_apos = run_conflitos_mei(
        ConflitosMeiInput(pensionista_ou_aposentado_idade=True),
        reference_date=date(2027, 1, 15),
    )
    assert res_apos.status_geral == "liberado"
    assert res_apos.matriz_conflitos[5].status == "compativel"
