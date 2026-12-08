"""Testes unitários da Ferramenta 7: MEI no IRPF (Lucro Isento vs. Tributável + Lei 15.270)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_irpf_mei
from mei_br.models import IrpfMeiInput


def test_irpf_servicos_80k_lei_15270_zera_ir_mas_exige_dirpf() -> None:
    res = run_irpf_mei(
        IrpfMeiInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("80000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.lucro_liquido_mei == Decimal("70000.00")
    assert res.percentual_presuncao_isenta_pct == Decimal("32.00")
    assert res.teto_presuncao_isenta == Decimal("25600.00")
    assert res.parcela_isenta_mei == Decimal("25600.00")
    assert res.parcela_tributavel_mei == Decimal("44400.00")
    assert res.total_rendimentos_tributaveis == Decimal("44400.00")
    # Desconto simplificado anual = min(17640, 20% * 44400 = 8880) = 8880 -> base = 35520
    assert res.melhor_modelo_declaracao == "simplificado"
    assert res.deducao_aplicada == Decimal("8880.00")
    assert res.base_calculo_irpf == Decimal("35520.00")
    # Lei 15.270/2025 zera para rendimentos tributaveis <= 60.000
    assert res.imposto_tabela_progressiva > Decimal("0.00")
    assert res.reducao_lei_15270 == res.imposto_tabela_progressiva
    assert res.irpf_anual_devido == Decimal("0.00")
    # Mesmo com IR zerado, 44.400 > 35.584 -> entrega obrigatoria
    assert res.obrigado_declarar_irpf is True
    assert len(res.motivos_obrigatoriedade) == 1
    assert res.economia_escrituracao_contabil == Decimal("0.00")
    assert res.escrituracao_contabil_compensa is False


def test_irpf_faixa_transicao_e_acima_88200_compensa_escrituracao() -> None:
    # Transicao linear da Lei 15.270 (entre R$ 60 mil e R$ 88,2 mil)
    res_transicao = run_irpf_mei(
        IrpfMeiInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("100000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
            outros_rendimentos_tributaveis_anuais=Decimal("15000.00"),
            custo_anual_contador_escrituracao=Decimal("2400.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    # Lucro = 90k; isento = 32k; tributavel MEI = 58k; total = 73k (na faixa 60k..88,2k)
    assert res_transicao.parcela_isenta_mei == Decimal("32000.00")
    assert res_transicao.parcela_tributavel_mei == Decimal("58000.00")
    assert res_transicao.total_rendimentos_tributaveis == Decimal("73000.00")
    assert Decimal("0.00") < res_transicao.reducao_lei_15270 < Decimal("2694.15")
    assert res_transicao.irpf_anual_devido > Decimal("0.00")
    assert res_transicao.irpf_com_escrituracao_contabil == Decimal("0.00")
    assert res_transicao.economia_escrituracao_contabil == res_transicao.irpf_anual_devido
    assert res_transicao.escrituracao_contabil_compensa is True

    # Acima de 88.200: sem reducao da Lei 15.270
    res_alto = run_irpf_mei(
        IrpfMeiInput(
            atividade="comercio_industria_carga",
            receita_bruta_anual=Decimal("200000.00"),
            despesas_comprovadas_anuais=Decimal("50000.00"),
            outros_rendimentos_tributaveis_anuais=Decimal("24000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_alto.percentual_presuncao_isenta_pct == Decimal("8.00")
    assert res_alto.parcela_isenta_mei == Decimal("16000.00")
    assert res_alto.parcela_tributavel_mei == Decimal("134000.00")
    assert res_alto.reducao_lei_15270 == Decimal("0.00")
    assert res_alto.escrituracao_contabil_compensa is True


def test_irpf_escrituracao_contabil_e_modelo_completo() -> None:
    res_esc = run_irpf_mei(
        IrpfMeiInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("110000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
            possui_escrituracao_contabil=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_esc.parcela_isenta_mei == Decimal("100000.00")
    assert res_esc.parcela_tributavel_mei == Decimal("0.00")
    assert res_esc.irpf_anual_devido == Decimal("0.00")
    assert res_esc.obrigado_declarar_irpf is False
    # Pela Lei 15.270/2025 (faixa 64,8k), IR sem escrituracao cai para R$ 1.321,68 (< R$ 2.400)
    assert res_esc.economia_escrituracao_contabil == Decimal("1321.68")
    assert res_esc.escrituracao_contabil_compensa is False

    # Modelo completo vence simplificado (17.640) com INSS + dependentes + saude
    res_comp = run_irpf_mei(
        IrpfMeiInput(
            atividade="transporte_passageiros",
            receita_bruta_anual=Decimal("100000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
            contribuicao_previdenciaria_anual=Decimal("12000.00"),
            dependentes=2,
            outras_deducoes_legais_anuais=Decimal("6000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_comp.percentual_presuncao_isenta_pct == Decimal("16.00")
    assert res_comp.melhor_modelo_declaracao == "completo"
    assert res_comp.deducao_aplicada == Decimal("22550.16")


def test_irpf_caminhoneiro_lucro_isento_acima_200k_exige_dirpf() -> None:
    res = run_irpf_mei(
        IrpfMeiInput(
            atividade="comercio_industria_carga",
            receita_bruta_anual=Decimal("250000.00"),
            despesas_comprovadas_anuais=Decimal("40000.00"),
            possui_escrituracao_contabil=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.lucro_liquido_mei == Decimal("210000.00")
    assert res.parcela_isenta_mei == Decimal("210000.00")
    assert res.parcela_tributavel_mei == Decimal("0.00")
    assert res.obrigado_declarar_irpf is True
    assert any("200.000,00" in m for m in res.motivos_obrigatoriedade)
