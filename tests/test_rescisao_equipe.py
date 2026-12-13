"""Testes unitarios da Ferramenta 22: Rescisao (TRCT), Ferias, 13o & Equipe ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_rescisao_equipe
from mei_br.models import RescisaoEquipeInput


def test_trct_sem_justa_causa_vs_acordo_484a_aviso_proporcional() -> None:
    sem_jc = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("3000.00"),
            tipo_desligamento="sem_justa_causa",
            meses_trabalhados_total=14,
            dias_trabalhados_no_mes_rescisao=15,
            meses_13_proporcional_ano=6,
            meses_ferias_proporcionais=6,
            aviso_previo_indenizado=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    # 1 ano completo -> 33 dias de aviso previo; avos_proj = (33+15)//30 = 1
    assert sem_jc.trct.dias_aviso_previo_legal == 33
    assert sem_jc.trct.avos_projecao_aviso == 1
    assert sem_jc.trct.aviso_previo_valor == Decimal("3300.00")
    assert sem_jc.trct.multa_fgts_pct == Decimal("40.00")
    assert sem_jc.trct.prazo_pagamento_dias_corridos == 10

    acordo = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("3000.00"),
            tipo_desligamento="acordo_484a",
            meses_trabalhados_total=14,
            dias_trabalhados_no_mes_rescisao=15,
            meses_13_proporcional_ano=6,
            meses_ferias_proporcionais=6,
            aviso_previo_indenizado=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert acordo.trct.aviso_previo_valor == Decimal("1650.00")
    assert acordo.trct.multa_fgts_pct == Decimal("20.00")
    assert acordo.trct.desembolso_imediato_caixa_total < sem_jc.trct.desembolso_imediato_caixa_total
    assert any("ACORDO TRABALHISTA" in a for a in acordo.alertas)


def test_pedido_demissao_e_rescisao_antecipada_experiencia() -> None:
    pedido = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("2000.00"),
            tipo_desligamento="pedido_demissao",
            meses_trabalhados_total=12,
            dias_trabalhados_no_mes_rescisao=10,
            possui_ferias_vencidas=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert pedido.trct.aviso_previo_valor == Decimal("0.00")
    assert pedido.trct.multa_fgts_pct == Decimal("0.00")
    assert pedido.trct.multa_fgts_valor == Decimal("0.00")
    assert pedido.trct.ferias_vencidas_com_terco == Decimal("2666.67")
    assert pedido.trct.impacto_liquido_alem_provisao < Decimal("0.00")

    exp_ant = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("2000.00"),
            tipo_desligamento="rescisao_antecipada_experiencia_empregador",
            meses_trabalhados_total=2,
            dias_restantes_experiencia=30,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert exp_ant.trct.aviso_previo_valor == Decimal("1000.00")
    assert exp_ant.trct.multa_fgts_pct == Decimal("40.00")


def test_ferias_abono_isento_e_picos_13o_anexo_4() -> None:
    res = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_4",
            salario_mensal_empregado=Decimal("3000.00"),
            quantidade_empregados_equipe=2,
            aliquota_rat_anexo4_pct=Decimal("2.00"),
            dias_abono_pecuniario_ferias=10,
            fracionamento_ferias_periodos=3,
        ),
        reference_date=date(2027, 1, 15),
    )
    # Gozo 20d = 2000 + 666.67 = 2666.67; Abono 10d = 1000 + 333.33 = 1333.33 (isento)
    assert res.calendario_picos.dias_gozo_ferias == 20
    assert res.calendario_picos.ferias_gozo_com_terco_unitario == Decimal("2666.67")
    assert res.calendario_picos.abono_pecuniario_com_terco_unitario == Decimal("1333.33")
    # Encargos Anexo IV: 22% INSS + 8% FGTS = 30% apenas sobre o gozo (2666.67 * 0.30 = 800.00)
    assert res.calendario_picos.encargos_ferias_unitario == Decimal("800.00")
    # Pico dezembro inclui INSS 22% sobre 13o integral (660/un) + FGTS 8% s/ 2a parcela (120/un)
    assert (
        res.calendario_picos.pico_caixa_13_dezembro_equipe
        > res.calendario_picos.pico_caixa_13_novembro_equipe
    )
    assert any("ABONO PECUNIARIO" in a for a in res.alertas)


def test_comparativo_regimes_elegibilidade_mei_e_destrava_fator_r() -> None:
    res = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("2200.00"),
            quantidade_empregados_equipe=3,
            faturamento_mensal_empresa=Decimal("25000.00"),
            pro_labore_mensal_socios=Decimal("2000.00"),
            atividade_sujeita_fator_r=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    by_reg = {r.regime: r for r in res.comparativo_regimes}
    assert by_reg["mei"].elegivel is False
    assert by_reg["me_anexo_1_2_3_5"].elegivel is True
    assert (
        by_reg["me_anexo_4"].custo_real_mensal_equipe
        > by_reg["me_anexo_1_2_3_5"].custo_real_mensal_equipe
    )
    assert res.fator_r_sem_equipe_pct < Decimal("28.00")
    assert res.fator_r_com_equipe_pct >= Decimal("28.00")
    assert res.destrava_fator_r_anexo_iii is True
    assert res.economia_mensal_das_fator_r_estimada > Decimal("1000.00")
    assert any("DESTRAVAMENTO DE FATOR R" in a for a in res.alertas)
