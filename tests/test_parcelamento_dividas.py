"""Testes unitarios da Ferramenta 20: Parcelamento MEI/ME (PGFN vs. 60x) & Exclusao."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_parcelamento_dividas
from mei_br.models import ParcelamentoDividasInput


def test_atraso_curto_multa_diaria_e_parcela_minima_mei_50() -> None:
    res = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte="mei",
            valor_principal_das=Decimal("2000.00"),
            dias_atraso=30,
            inscrito_divida_ativa_pgfn=False,
            faturamento_mensal_atual=Decimal("4000.00"),
            atividade_empresa="servicos_anexo_3",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.multa_mora_pct == Decimal("9.90")
    assert res.multa_mora_valor == Decimal("198.00")
    assert res.parcela_minima_legal == Decimal("50.00")
    assert res.modalidade_recomendada == "ordinario_simples"
    ord_mod = next(m for m in res.modalidades if m.codigo == "ordinario_simples")
    assert ord_mod.elegivel is True
    assert ord_mod.numero_parcelas == 44


def test_pgfn_pequeno_valor_vs_capag_c_e_a_alta() -> None:
    pv = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte="me",
            valor_principal_das=Decimal("18000.00"),
            dias_atraso=180,
            inscrito_divida_ativa_pgfn=True,
            capacidade_pagamento_pgfn="c_baixa",
            recebeu_termo_exclusao=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert pv.multa_mora_pct == Decimal("20.00")
    assert pv.encargo_legal_pgfn_valor > Decimal("0.00")
    assert pv.modalidade_recomendada == "pgfn_pequeno_valor"
    assert pv.economia_maxima_estimada > Decimal("10000.00")
    assert any("TERMO DE EXCLUSAO RECEBIDO" in a for a in pv.alertas)

    alta = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte="me",
            valor_principal_das=Decimal("250000.00"),
            dias_atraso=360,
            inscrito_divida_ativa_pgfn=True,
            capacidade_pagamento_pgfn="a_alta",
        ),
        reference_date=date(2027, 1, 15),
    )
    mod_pv_alta = next(m for m in alta.modalidades if m.codigo == "pgfn_pequeno_valor")
    mod_capag_alta = next(m for m in alta.modalidades if m.codigo == "pgfn_capag")
    assert mod_pv_alta.elegivel is False
    assert mod_capag_alta.desconto_estimado == Decimal("0.00")
    assert any("CAPAG A ou B" in a for a in alta.alertas)


def test_salto_exclusao_simples_para_presumido_e_clamp_icms_18() -> None:
    res = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte="me",
            valor_principal_das=Decimal("30000.00"),
            dias_atraso=90,
            faturamento_mensal_atual=Decimal("40000.00"),
            atividade_empresa="comercio",
            folha_mensal_total=Decimal("4000.00"),
            aliquota_iss_ou_icms_pct=Decimal("18.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.custo_anual_lucro_presumido_se_excluido > res.custo_anual_simples_atual
    assert res.salto_tributario_anual_exclusao > Decimal("50000.00")
    assert res.prazo_regularizacao_exclusao_dias == 30
