"""Testes unitarios da Ferramenta 24: Capital de Giro & Impacto do Split Payment (LC 214/2025)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from mei_br.engine import run_capital_giro_split
from mei_br.models import CapitalGiroSplitInput


def test_ciclo_financeiro_classico_positivo_vs_negativo() -> None:
    res_pos = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_unificado",
            faturamento_mensal=Decimal("30000.00"),
            margem_bruta_pct=Decimal("40.00"),
            pme_dias=30,
            pmr_dias=30,
            pmp_dias=15,
            caixa_atual_disponivel=Decimal("60000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_pos.ciclo_operacional_dias == 60
    assert res_pos.ciclo_financeiro_dias == 45
    assert res_pos.cmv_mensal == Decimal("18000.00")
    assert res_pos.contas_a_receber_estimadas == Decimal("30000.00")
    assert res_pos.estoques_estimados == Decimal("18000.00")
    assert res_pos.fornecedores_a_pagar_estimados == Decimal("9000.00")
    assert res_pos.ncg_antes_split == Decimal("39000.00")
    assert res_pos.ncg_apos_split == Decimal("39000.00")

    res_neg = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="mei_das_fixo",
            faturamento_mensal=Decimal("10000.00"),
            margem_bruta_pct=Decimal("50.00"),
            pme_dias=0,
            pmr_dias=5,
            pmp_dias=45,
            despesas_fixas_mensais=Decimal("500.00"),
            caixa_atual_disponivel=Decimal("5000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_neg.ciclo_financeiro_dias == -40
    assert res_neg.ncg_antes_split < Decimal("0.00")
    assert res_neg.possui_deficit_caixa is False


def test_hibrido_2027_vs_pleno_2033_split_payment_e_deficit_tool13() -> None:
    res_27 = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="vigente_2027_2028",
            faturamento_mensal=Decimal("40000.00"),
            margem_bruta_pct=Decimal("45.00"),
            despesas_fixas_mensais=Decimal("8000.00"),
            caixa_atual_disponivel=Decimal("20000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    res_33 = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="pleno_2033",
            faturamento_mensal=Decimal("40000.00"),
            margem_bruta_pct=Decimal("45.00"),
            despesas_fixas_mensais=Decimal("8000.00"),
            caixa_atual_disponivel=Decimal("20000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )

    assert res_27.aliquota_ibs_cbs_aplicada_pct == Decimal("10.50")
    assert res_33.aliquota_ibs_cbs_aplicada_pct == Decimal("26.50")
    assert res_33.impacto_split_na_ncg > res_27.impacto_split_na_ncg
    assert res_33.ncg_apos_split == res_33.ncg_antes_split + res_33.impacto_split_na_ncg
    assert res_33.possui_deficit_caixa is True
    assert res_33.sugerir_credito_oficial_tool13 is True
    assert res_33.valor_credito_sugerido_tool13 >= res_33.deficit_capital_giro
    assert len(res_33.projecao_transicao_3m) == 3
    m1 = res_33.projecao_transicao_3m[0]
    assert m1.pressao_caixa_transicao_mes == res_33.impacto_split_na_ncg
    assert res_33.projecao_transicao_3m[1].pressao_caixa_transicao_mes == Decimal("0.00")


def test_unificado_e_mei_zeram_split_ativo_mas_mostram_referencia_sombra() -> None:
    res_unif = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_unificado",
            fase_reforma="pleno_2033",
            faturamento_mensal=Decimal("50000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_unif.aliquota_ibs_cbs_aplicada_pct == Decimal("0.00")
    assert res_unif.impacto_split_na_ncg == Decimal("0.00")
    assert res_unif.impacto_split_se_hibrido_referencia > Decimal("0.00")

    res_mei = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="mei_das_fixo",
            fase_reforma="vigente_2027_2028",
            faturamento_mensal=Decimal("8000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_mei.impacto_split_na_ncg == Decimal("0.00")
    assert res_mei.impacto_split_se_hibrido_referencia > Decimal("0.00")


def test_validacao_mix_100_e_dinheiro_fora_do_split() -> None:
    with pytest.raises(ValidationError, match="100%"):
        CapitalGiroSplitInput(
            pct_vendas_pix_avista=Decimal("50.00"),
            pct_vendas_cartao_parcelado=Decimal("30.00"),
            pct_vendas_boleto_prazo=Decimal("25.00"),
        )

    res_cash = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="pleno_2033",
            faturamento_mensal=Decimal("40000.00"),
            pct_vendas_pix_avista=Decimal("40.00"),
            pct_vendas_cartao_parcelado=Decimal("20.00"),
            pct_vendas_boleto_prazo=Decimal("20.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_cash.pct_meios_eletronicos_split == Decimal("80.00")
    assert res_cash.pct_vendas_dinheiro_fora_split == Decimal("20.00")
