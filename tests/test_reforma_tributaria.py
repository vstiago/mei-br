"""Testes unitários da Ferramenta 10: Reforma Tributária ME (IBS/CBS DAS vs. Híbrido)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_reforma_tributaria_me
from mei_br.models import ReformaTributariaMeInput


def test_reforma_me_anexo_3_b2b_recomenda_avaliar_renegociacao() -> None:
    res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo="anexo_3",
            faturamento_mensal=Decimal("30000.00"),
            percentual_vendas_b2b=Decimal("80.00"),
            percentual_insumos_com_credito=Decimal("25.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.versao_tabela == "2027-01"
    assert res.hibrido_vigente_na_data is True
    assert res.aliquota_efetiva_das_cheio_pct == Decimal("8.60")
    assert res.fracao_das_substituida_pct == Decimal("17.10")
    assert res.aliquota_iva_externa_utilizada_pct == Decimal("10.50")

    unif = res.cenario_unificado_das
    hib = res.cenario_hibrido_fora_das
    assert unif.das_mensal == Decimal("2580.00")
    assert unif.credito_gerado_cliente_b2b_mensal == Decimal("352.94")
    assert hib.das_mensal == Decimal("2138.82")
    assert hib.ibs_cbs_liquido_mensal == Decimal("2362.50")
    assert hib.custo_total_empresa_mensal == Decimal("4851.32")
    assert hib.credito_gerado_cliente_b2b_mensal == Decimal("2520.00")
    assert res.credito_extra_b2b_hibrido_mensal == Decimal("2167.06")
    assert res.saldo_competitivo_b2b_mensal < Decimal("0.00")
    assert res.regime_recomendado == "simples_unificado_das"
    assert any("01/03/2027" in a and "STF" in a for a in res.alertas)
    assert any("61/2026" in f.norma for f in res.fundamento_legal)


def test_reforma_me_comercio_pleno_2033_insumos_altos_vantagem_b2b() -> None:
    res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo="anexo_1",
            faturamento_mensal=Decimal("50000.00"),
            percentual_vendas_b2b=Decimal("90.00"),
            percentual_insumos_com_credito=Decimal("70.00"),
            fase_reforma="pleno_2033",
            custo_contabilidade_extra_hibrido_mensal=Decimal("300.00"),
        ),
        reference_date=date(2028, 1, 15),
    )
    assert res.fracao_das_substituida_pct == Decimal("49.00")
    assert res.aliquota_iva_externa_utilizada_pct == Decimal("26.50")
    assert res.credito_extra_b2b_hibrido_mensal > Decimal("0.00")
    assert res.saldo_competitivo_b2b_mensal > Decimal("0.00")
    assert res.regime_recomendado == "avaliar_renegociacao_b2b"


def test_reforma_me_hibrido_mais_barato_direto_com_credito_alto() -> None:
    res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo="anexo_1",
            faturamento_mensal=Decimal("100000.00"),
            percentual_vendas_b2b=Decimal("50.00"),
            percentual_insumos_com_credito=Decimal("90.00"),
            fase_reforma="pleno_2033",
            custo_contabilidade_extra_hibrido_mensal=Decimal("0.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert (
        res.cenario_hibrido_fora_das.custo_total_empresa_mensal
        <= res.cenario_unificado_das.custo_total_empresa_mensal
    )
    assert res.regime_recomendado == "simples_hibrido_fora_das"


def test_reforma_me_2026_dispensa_e_sublimite_36m_e_iva_custom() -> None:
    res_2026 = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            percentual_vendas_b2b=Decimal("10.00"),
            aliquota_iva_personalizada_pct=Decimal("25.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_2026.hibrido_vigente_na_data is False
    assert res_2026.aliquota_iva_externa_utilizada_pct == Decimal("25.00")
    assert res_2026.regime_recomendado == "simples_unificado_das"
    assert any("ANO DE TESTE EM 2026" in a for a in res_2026.alertas)
    assert any("PREDOMINANTEMENTE B2C" in a for a in res_2026.alertas)

    res_sub = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo="anexo_3",
            faturamento_mensal=Decimal("350000.00"),
            rbt12_atual=Decimal("4200000.00"),
            fase_reforma="pleno_2033",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_sub.acima_sublimite_icms_iss is True
    assert res_sub.fracao_das_substituida_pct == Decimal("19.50")
    assert any("SUBLIMITE ESTADUAL/MUNICIPAL" in a for a in res_sub.alertas)
