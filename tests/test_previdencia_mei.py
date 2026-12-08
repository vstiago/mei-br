"""Testes unitários da Ferramenta 9: Previdência do MEI, Carências & GPS 1910."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_previdencia_mei
from mei_br.models import PrevidenciaMeiInput


def test_previdencia_mei_geral_maternidade_1_contribuicao_e_gps_1910() -> None:
    res = run_previdencia_mei(
        PrevidenciaMeiInput(
            tipo_mei="mei_geral",
            sexo="feminino",
            idade_atual=35,
            contribuicoes_em_dia_total=1,
            meses_a_complementar_gps_1910=12,
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res.aliquota_das_inss_pct == Decimal("5.00")
    assert res.inss_das_mensal == Decimal("81.05")
    assert res.aliquota_gps_complementacao_pct == Decimal("15.00")
    assert res.gps_1910_mensal == Decimal("243.15")
    assert res.inss_total_mensal_com_complementacao == Decimal("324.20")
    assert res.gps_1910_total_principal_estimado == Decimal("2917.80")
    assert res.valor_beneficio_base_somente_mei == Decimal("1621.00")
    assert res.possui_qualidade_segurado is True

    by_code = {b.codigo: b for b in res.beneficios}
    # ADIs 2.110/2.111 STF + IN 188/2025 -> 1 contribuição basta para salário-maternidade
    assert by_code["salario_maternidade"].carencia_exigida_meses == 1
    assert by_code["salario_maternidade"].status == "elegivel"
    assert by_code["incapacidade_temporaria"].status == "em_carencia"
    assert by_code["incapacidade_temporaria"].meses_faltantes_carencia == 11
    assert any("Tema 1.502" in a for a in res.alertas)
    assert any("ANTI-MITO DA GPS 1910" in a for a in res.alertas)


def test_previdencia_caminhoneiro_pos_2019_240_meses_e_reclusao() -> None:
    res = run_previdencia_mei(
        PrevidenciaMeiInput(
            tipo_mei="mei_caminhoneiro",
            sexo="masculino",
            idade_atual=45,
            filiado_antes_ec103_2019=False,
            contribuicoes_em_dia_total=60,
            meses_a_complementar_gps_1910=6,
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res.aliquota_das_inss_pct == Decimal("12.00")
    assert res.inss_das_mensal == Decimal("194.52")
    assert res.aliquota_gps_complementacao_pct == Decimal("8.00")
    assert res.gps_1910_mensal == Decimal("129.68")
    assert res.idade_minima_aposentadoria == 65
    # Homem filiado após EC 103/2019: carência de 240 meses (20 anos)
    assert res.carencia_aposentadoria_idade_meses == 240
    assert res.meses_faltantes_carencia_aposentadoria == 180
    assert any("Filiado após 13/11/2019" in a for a in res.alertas)


def test_previdencia_perda_qualidade_periodo_graca_24m_atraso_lc238_e_teto() -> None:
    # >= 120 contribuições -> período de graça de 24 meses; 18 meses sem pagar mantém qualidade
    res_graca = run_previdencia_mei(
        PrevidenciaMeiInput(
            contribuicoes_em_dia_total=130,
            meses_sem_contribuir_recentes=18,
            meses_das_atrasados_ou_perdoados_lc238=8,
            meses_a_complementar_gps_1910=0,
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_graca.periodo_graca_max_meses == 24
    assert res_graca.status_qualidade_segurado == "periodo_de_graca"
    assert res_graca.meses_restantes_periodo_graca == 6
    assert any("LC 238" in a for a in res_graca.alertas)

    # Perda de qualidade bloqueia auxílios, mas preserva elegibilidade à aposentadoria por idade
    res_perdida = run_previdencia_mei(
        PrevidenciaMeiInput(
            sexo="feminino",
            idade_atual=63,
            contribuicoes_em_dia_total=190,
            meses_sem_contribuir_recentes=30,
            possui_outra_contribuicao_inss=True,
            salario_contribuicao_externo_mensal=Decimal("7200.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_perdida.status_qualidade_segurado == "perda_qualidade_segurado"
    assert res_perdida.possui_qualidade_segurado is False
    assert res_perdida.excede_teto_inss_combinado is True
    by_code = {b.codigo: b for b in res_perdida.beneficios}
    assert by_code["salario_maternidade"].status == "sem_qualidade_segurado"
    assert by_code["incapacidade_temporaria"].meses_faltantes_carencia == 6
    assert by_code["aposentadoria_idade"].status == "elegivel"
    assert any("SOBREPOSIÇÃO ACIMA DO TETO" in a for a in res_perdida.alertas)
