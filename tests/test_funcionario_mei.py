"""Testes da Ferramenta 4: Custo Real de 1 ou 2 Empregados no MEI (LC 238 art. 18-C)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_funcionario_mei
from mei_br.models import FuncionarioMeiInput


def test_funcionario_2_empregados_em_2026_desenquadra_e_em_2027_e_permitido() -> None:
    inp = FuncionarioMeiInput(
        quantidade_empregados=2,
        salario_base_por_empregado=Decimal("1744.00"),
        faturamento_mensal_estimado=Decimal("9000.00"),
    )
    res26 = run_funcionario_mei(inp, reference_date=date(2026, 12, 1))
    assert res26.limite_empregados_vigente == 1
    assert res26.excede_limite_empregados is True

    res27 = run_funcionario_mei(inp, reference_date=date(2027, 1, 15))
    assert res27.limite_empregados_vigente == 2
    assert res27.excede_limite_empregados is False
    assert res27.violacao_teto_salarial is False
    assert res27.inss_patronal_unitario == Decimal("52.32")
    assert res27.fgts_unitario == Decimal("139.52")
    assert res27.desembolso_mensal_caixa_unitario == Decimal("1935.84")
    assert res27.desembolso_mensal_caixa_total == Decimal("3871.68")


def test_funcionario_violacao_teto_salarial_sem_piso_categoria() -> None:
    res = run_funcionario_mei(
        FuncionarioMeiInput(
            quantidade_empregados=1,
            salario_base_por_empregado=Decimal("2200.00"),
            piso_salarial_categoria=Decimal("1900.00"),
            vale_transporte_mensal_por_empregado=Decimal("250.00"),
            incluir_provisao_rescisoria_40_fgts=False,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.violacao_teto_salarial is True
    assert res.teto_salarial_permitido == Decimal("1900.00")
    # VT empregador = 250 - (6% * 2200 = 132) = 118.00
    assert res.vt_desconto_empregado_unitario == Decimal("132.00")
    assert res.vt_custo_empregador_unitario == Decimal("118.00")
    assert res.provisao_multa_fgts_mensal_unitario == Decimal("0.00")
