"""Testes unitarios da Ferramenta 19: Retirada de Socios ME & EI vs. SLU vs. LTDA."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_retirada_socios_me
from mei_br.models import RetiradaSociosMeInput


def test_trava_50k_anual_unica_vs_mensal_economiza_irrf() -> None:
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade="servicos_anexo_3",
            faturamento_mensal=Decimal("55000.00"),
            despesas_operacionais_mensais=Decimal("5000.00"),
            quantidade_socios=1,
            possui_escrituracao_contabil=True,
            periodicidade_distribuicao="anual_unica",
            outras_rendas_pf_anuais_socio_principal=Decimal("100000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.qualquer_socio_aciona_trava_50k is True
    assert res.qualquer_socio_aciona_irpfm_600k is True
    assert res.irrf_dividendos_anual_total_otimo_mensal == Decimal("0.00")
    assert res.economia_anual_calendario_total > Decimal("18000.00")
    assert res.natureza_juridica_recomendada == "slu"


def test_dois_socios_cotas_assimetricas_70_30_e_fator_r_ltda() -> None:
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade="servicos_anexo_5_fator_r",
            faturamento_mensal=Decimal("40000.00"),
            despesas_operacionais_mensais=Decimal("4000.00"),
            quantidade_socios=2,
            participacao_socio_principal_pct=Decimal("70.00"),
            possui_escrituracao_contabil=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.fator_r_aplicavel is True
    assert res.fator_r_atingido is True
    assert res.anexo_aplicado == "anexo_3"
    assert len(res.socios) == 2
    assert res.socios[0].participacao_pct == Decimal("70.00")
    assert res.socios[1].participacao_pct == Decimal("30.00")
    assert res.natureza_juridica_recomendada == "ltda"
    ltda_row = next(m for m in res.matriz_natureza_juridica if m.codigo == "ltda")
    slu_row = next(m for m in res.matriz_natureza_juridica if m.codigo == "slu")
    assert ltda_row.elegivel is True and ltda_row.recomendada is True
    assert slu_row.elegivel is False


def test_sem_contabilidade_vs_dre_e_armadilha_ei_migracao_mei() -> None:
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade="servicos_anexo_3",
            faturamento_mensal=Decimal("45000.00"),
            despesas_operacionais_mensais=Decimal("3000.00"),
            quantidade_socios=1,
            possui_escrituracao_contabil=False,
            migrando_do_mei=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.lucro_excedente_tributavel_mensal > Decimal("0.00")
    assert res.economia_anual_escrituracao_contabil > Decimal("0.00")
    assert res.natureza_juridica_recomendada == "slu"
    assert any("SEM CONTABILIDADE FORMAL" in a for a in res.alertas)
    assert any("ARMADILHA NA MIGRACAO MEI -> ME" in a for a in res.alertas)


def test_anexo_4_cpp_fora_das_e_pro_labore_manual_baixo() -> None:
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade="servicos_anexo_4",
            faturamento_mensal=Decimal("30000.00"),
            despesas_operacionais_mensais=Decimal("5000.00"),
            pro_labore_total_mensal=Decimal("1000.00"),
            quantidade_socios=1,
            possui_escrituracao_contabil=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.anexo_aplicado == "anexo_4"
    assert res.cpp_anexo4_fora_das_mensal == Decimal("200.00")
    assert any("PRO-LABORE ABAIXO DE 1 SALARIO MINIMO" in a for a in res.alertas)
