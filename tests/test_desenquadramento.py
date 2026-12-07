"""Testes da Ferramenta 2: Desenquadramento, DAS do excesso, 80% compras e MEI -> ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_desenquadramento_mei
from mei_br.models import DesenquadramentoInput


def test_desenquadramento_2026_excesso_ate_20_e_art_144g_i() -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="servicos",
            faturamento_acumulado_ano=Decimal("88500.00"),
            compras_mercadorias_ano=Decimal("5000.00"),
        ),
        reference_date=date(2026, 12, 1),
    )
    assert res.status == "excesso_ate_20_porcento"
    assert res.limite_proporcional_ano == Decimal("81000.00")
    assert res.limite_tolerancia_20 == Decimal("97200.00")
    assert res.excedente_sobre_limite == Decimal("7500.00")
    # 7500 * 4.61% = 345.75
    assert res.das_excesso_estimado == Decimal("345.75")
    assert res.transicao_cgsn_198 == "permanece_mei_2027_automatico"


def test_desenquadramento_2026_entre_97k_e_110k_pode_reoptar_jan_2027() -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="comercio_industria",
            faturamento_acumulado_ano=Decimal("105000.00"),
            compras_mercadorias_ano=Decimal("90000.00"),
        ),
        reference_date=date(2026, 12, 1),
    )
    assert res.status == "desenquadramento_retroativo"
    assert res.transicao_cgsn_198 == "desenquadra_2026_pode_reoptar_jan_2027"
    assert res.trava_80_compras_violada is True
    assert res.percentual_compras_sobre_receita == Decimal("85.71")
    assert res.estimativa_simples_retroativo > Decimal("0.00")


def test_desenquadramento_trava_80_isenta_no_ano_de_abertura() -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="comercio_industria",
            meses_atividade_no_ano=4,
            ano_abertura=True,
            faturamento_acumulado_ano=Decimal("20000.00"),
            compras_mercadorias_ano=Decimal("25000.00"),
        ),
        reference_date=date(2027, 9, 15),
    )
    assert res.trava_80_compras_violada is False
    # 110000 * 4 / 12 = 36666.67
    assert res.limite_proporcional_ano == Decimal("36666.67")
    assert res.faturamento_projetado_ano == Decimal("20000.00")


def test_desenquadramento_exato_no_teto_nao_marca_mes_de_estouro() -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="servicos",
            faturamento_acumulado_ano=Decimal("81000.00"),
            meses_decorridos=12,
        ),
        reference_date=date(2026, 12, 31),
    )
    assert res.status == "regular"
    assert res.mes_previsto_estouro_100 is None
    assert res.mes_previsto_estouro_120 is None


def test_caminhoneiro_limite_e_fator_r_me() -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="caminhoneiro_icms",
            meses_atividade_no_ano=5,
            ano_abertura=True,
            faturamento_acumulado_ano=Decimal("108000.00"),
            meses_decorridos=5,
            anexo_me_destino="anexo_5",
            fator_r_atingivel=True,
        ),
        reference_date=date(2027, 6, 1),
    )
    # 20966.67 * 5 = 104833.35
    assert res.limite_proporcional_ano == Decimal("104833.35")
    assert res.status == "excesso_ate_20_porcento"
    assert res.comparativo_mei_vs_me.anexo_simples_efetivo == "anexo_3"
