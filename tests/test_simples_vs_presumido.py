"""Testes unitários da Ferramenta 17: Simples Nacional (Anexo IV) x Lucro Presumido."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_simples_vs_presumido
from mei_br.models import SimplesVsPresumidoInput


def test_anexo_4_cpp_rat_fora_das_e_isencao_terceiros() -> None:
    res = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="servicos_anexo_4",
            faturamento_mensal=Decimal("30000.00"),
            folha_mensal_empregados=Decimal("6000.00"),
            pro_labore_mensal=Decimal("3000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    sn = res.simples_nacional
    lp = res.lucro_presumido

    assert sn.anexo_aplicado == "anexo_4"
    assert sn.elegivel is True
    # RBT12 = 360k -> Faixa 2 (9.00%, deducao 8100 -> DAS anual = 24300 -> 2025.00/mes)
    assert sn.faixa_simples == 2
    assert sn.das_mensal == Decimal("2025.00")
    # CPP 20% s/ (6000 + 3000) = 1800.00; RAT 2% s/ 6000 = 120.00
    assert sn.cpp_patronal_fora_das_mensal == Decimal("1800.00")
    assert sn.rat_fora_das_mensal == Decimal("120.00")
    assert sn.encargos_folha_mensal == Decimal("1920.00")
    # Presumido: 32% IRPJ (base 9600, sem adicional) + CSLL + PIS/COFINS + ISS 5% + 5.8% Terceiros
    assert lp.irpj_base_mensal == Decimal("1440.00")
    assert lp.irpj_adicional_mensal == Decimal("0.00")
    assert lp.csll_mensal == Decimal("864.00")
    assert lp.pis_mensal == Decimal("195.00")
    assert lp.cofins_mensal == Decimal("900.00")
    assert lp.tributo_indireto_tipo == "ISS"
    assert lp.tributo_indireto_mensal == Decimal("1500.00")
    assert lp.terceiros_sistema_s_mensal == Decimal("348.00")
    assert res.regime_recomendado == "simples_nacional"
    assert any("ANEXO IV" in a for a in res.alertas)
    assert any("JANEIRO" in a for a in res.alertas)


def test_anexo_5_fator_r_switch_e_adicional_irpj_presumido() -> None:
    sem_fr = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="servicos_anexo_5_fator_r",
            faturamento_mensal=Decimal("80000.00"),
            folha_mensal_empregados=Decimal("0.00"),
            pro_labore_mensal=Decimal("3000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert sem_fr.simples_nacional.anexo_aplicado == "anexo_5"
    # Base IRPJ = 32% * 80k = 25600 -> adicional 10% s/ 5600 = 560.00
    assert sem_fr.lucro_presumido.base_presumida_irpj_mensal == Decimal("25600.00")
    assert sem_fr.lucro_presumido.irpj_adicional_mensal == Decimal("560.00")
    assert sem_fr.regime_recomendado == "lucro_presumido"
    assert sem_fr.ponto_equilibrio_folha_receita_pct is not None
    assert sem_fr.ponto_equilibrio_folha_receita_pct > Decimal("0.00")

    com_fr = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="servicos_anexo_5_fator_r",
            faturamento_mensal=Decimal("80000.00"),
            folha_mensal_empregados=Decimal("10000.00"),
            pro_labore_mensal=Decimal("13000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert com_fr.simples_nacional.anexo_aplicado == "anexo_3"
    assert any("FATOR R ATINGIDO" in a for a in com_fr.alertas)


def test_comercio_transporte_sublimite_e_teto_4_8m() -> None:
    transp = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="transporte_passageiros",
            faturamento_mensal=Decimal("25000.00"),
            folha_mensal_empregados=Decimal("2000.00"),
            pro_labore_mensal=Decimal("2000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert transp.lucro_presumido.presuncao_irpj_pct == Decimal("16.00")
    assert transp.lucro_presumido.presuncao_csll_pct == Decimal("12.00")

    acima_sub = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="comercio",
            faturamento_mensal=Decimal("320000.00"),
            rbt12_atual=Decimal("4000000.00"),
            aliquota_icms_efetiva_pct=Decimal("4.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert acima_sub.simples_nacional.elegivel is True
    assert acima_sub.simples_nacional.acima_sublimite_iss_icms is True
    assert acima_sub.simples_nacional.tributo_indireto_fora_das_mensal == Decimal("12800.00")

    fora_teto = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="servicos_anexo_3",
            faturamento_mensal=Decimal("450000.00"),
            rbt12_atual=Decimal("5400000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert fora_teto.simples_nacional.elegivel is False
    assert fora_teto.regime_recomendado == "lucro_presumido"
    assert fora_teto.ponto_equilibrio_folha_receita_pct is None
