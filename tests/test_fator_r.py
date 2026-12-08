"""Testes unitários da Ferramenta 8: Otimizador Fator R & Pró-Labore para ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_fator_r_me
from mei_br.models import FatorRInput


def test_fator_r_15k_lei_15270_zera_irrf_e_economiza_13k() -> None:
    res = run_fator_r_me(
        FatorRInput(faturamento_mensal=Decimal("15000.00")),
        reference_date=date(2027, 1, 15),
    )
    assert res.versao_tabela == "2027-01"
    assert res.rbt12_utilizada == Decimal("180000.00")
    assert res.folha_12m_minima_28 == Decimal("50400.00")
    assert res.folha_mensal_alvo_28 == Decimal("4200.00")
    assert res.pro_labore_otimo_mensal == Decimal("4200.00")

    cv = res.cenario_anexo_v
    assert cv.aliquota_efetiva_simples_pct == Decimal("15.50")
    assert cv.das_mensal == Decimal("2325.00")
    assert cv.pro_labore_mensal == Decimal("1744.00")
    assert cv.inss_pro_labore_mensal == Decimal("191.84")
    assert cv.irrf_mensal == Decimal("0.00")
    assert cv.carga_tributaria_total_mensal == Decimal("2516.84")

    ciii = res.cenario_anexo_iii_otimo
    assert ciii.aliquota_efetiva_simples_pct == Decimal("6.00")
    assert ciii.das_mensal == Decimal("900.00")
    assert ciii.pro_labore_mensal == Decimal("4200.00")
    assert ciii.inss_pro_labore_mensal == Decimal("462.00")
    # R$ 4.200 <= R$ 5.000 -> redutor Lei 15.270 zera integralmente o IRRF mensal
    assert ciii.imposto_irrf_tabela_mensal == Decimal("144.76")
    assert ciii.reducao_irrf_lei_15270 == Decimal("144.76")
    assert ciii.irrf_mensal == Decimal("0.00")
    assert ciii.carga_tributaria_total_mensal == Decimal("1362.00")

    assert res.anexo_recomendado == "anexo_3"
    assert res.fator_r_compensa is True
    assert res.economia_mensal_fator_r == Decimal("1154.84")
    assert res.economia_anual_fator_r == Decimal("13858.08")
    assert res.ja_atinge_fator_r_atual is False
    assert res.gap_folha_12m > Decimal("0.00")


def test_fator_r_centavo_ceiling_garante_28_porcento() -> None:
    res = run_fator_r_me(
        FatorRInput(
            faturamento_mensal=Decimal("100.01"),
            rbt12_atual=Decimal("100.01"),
            folha_12m_atual=Decimal("28.00"),
            pro_labore_atual_mensal=Decimal("0.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    # 100.01 * 0.28 = 28.0028 -> precisa subir para 28.01 e acusar gap de 0.01
    assert res.folha_12m_minima_28 == Decimal("28.01")
    assert res.gap_folha_12m == Decimal("0.01")
    assert res.ja_atinge_fator_r_atual is False
    assert res.folha_mensal_alvo_28 == Decimal("28.01")


def test_fator_r_teto_inss_e_irrf_com_dependentes() -> None:
    res = run_fator_r_me(
        FatorRInput(
            faturamento_mensal=Decimal("35000.00"),
            dependentes_irpf=2,
        ),
        reference_date=date(2027, 1, 15),
    )
    ciii = res.cenario_anexo_iii_otimo
    # 28% de 35k = 9.800 (> teto INSS 8.475,55)
    assert res.pro_labore_otimo_mensal == Decimal("9800.00")
    assert ciii.inss_pro_labore_mensal == Decimal("932.31")
    # Dedução legal = 932,31 + 2 * 189,59 = 1.311,49 (> simplificado 607,20)
    assert ciii.modelo_irrf == "legal"
    assert ciii.reducao_irrf_lei_15270 == Decimal("0.00")
    assert ciii.irrf_mensal > Decimal("0.00")
    assert any("Teto do INSS aplicado" in a for a in res.alertas)


def test_fator_r_folha_empregados_ja_cobre_e_sublimite_simples() -> None:
    res_emp = run_fator_r_me(
        FatorRInput(
            faturamento_mensal=Decimal("20000.00"),
            rbt12_atual=Decimal("240000.00"),
            folha_12m_atual=Decimal("80000.00"),
            folha_empregados_mensal=Decimal("6000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    # 28% de 20k = 5.600 <= 6.000 de empregados -> pró-labore fica no piso (1 SM = 1.621)
    assert res_emp.ja_atinge_fator_r_atual is True
    assert res_emp.gap_folha_12m == Decimal("0.00")
    assert res_emp.pro_labore_otimo_mensal == Decimal("1621.00")

    res_sub = run_fator_r_me(
        FatorRInput(
            faturamento_mensal=Decimal("350000.00"),
            rbt12_atual=Decimal("4200000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("SUBLIMITE ESTADUAL/MUNICIPAL" in a for a in res_sub.alertas)
