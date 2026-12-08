"""Testes unitários da Ferramenta 11: Exportação de Serviços MEI & ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_exportacao_servicos
from mei_br.models import ExportacaoServicosInput


def test_exportacao_me_anexo_3_reduz_das_para_3_05_e_iof_zero() -> None:
    res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="me_anexo_3",
            ocupacao_consulta="programador",
            moeda="USD",
            valor_mensal_moeda_estrangeira=Decimal("3000.00"),
            cotacao_cambio=Decimal("5.80"),
            spread_cambio_pct=Decimal("1.00"),
            tarifa_fixa_remessa_brl=Decimal("0.00"),
            iof_cambio_pct=Decimal("0.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.versao_tabela == "2027-01"
    assert res.receita_bruta_mensal_brl == Decimal("17400.00")
    assert res.receita_bruta_anual_brl == Decimal("208800.00")
    assert res.custo_spread_cambio_mensal == Decimal("174.00")
    assert res.custo_iof_cambio_mensal == Decimal("0.00")
    assert res.valor_creditado_conta_brl == Decimal("17226.00")

    # RBT12 = 208.800 (2a faixa Anexo III -> efetiva domestica 6,72% e isencao 49,10%)
    assert res.fracao_das_isenta_exportacao_pct == Decimal("49.10")
    assert res.aliquota_efetiva_domestica_pct == Decimal("6.72")
    assert res.das_com_isencao_exportacao_mensal < res.das_sem_isencao_exportacao_mensal
    assert res.aliquota_efetiva_exportacao_pct == Decimal("3.42")
    assert res.economia_tributaria_exportacao_mensal > Decimal("0.00")
    assert res.ocupacao_vedada_mei is True
    assert any("Imunidade garantida na Reforma Tributária" in a for a in res.alertas)


def test_exportacao_me_anexo_3_faixa_1_exata_3_05_porcento() -> None:
    res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="me_anexo_3",
            valor_mensal_moeda_estrangeira=Decimal("2000.00"),
            cotacao_cambio=Decimal("5.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res.receita_bruta_mensal_brl == Decimal("10000.00")
    assert res.receita_bruta_anual_brl == Decimal("120000.00")
    assert res.aliquota_efetiva_domestica_pct == Decimal("6.00")
    assert res.das_sem_isencao_exportacao_mensal == Decimal("600.00")
    assert res.das_com_isencao_exportacao_mensal == Decimal("305.40")
    assert res.aliquota_efetiva_exportacao_pct == Decimal("3.05")


def test_exportacao_mei_ocupacao_vedada_e_estouro_teto() -> None:
    res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="mei",
            ocupacao_consulta="programador",
            moeda="USD",
            valor_mensal_moeda_estrangeira=Decimal("2000.00"),
            cotacao_cambio=Decimal("5.00"),
            iof_cambio_pct=Decimal("0.38"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res.ocupacao_vedada_mei is True
    assert res.ocupacao_vedada_motivo is not None
    assert res.excede_teto_enquadramento is True
    assert res.custo_iof_cambio_mensal == Decimal("38.00")
    assert res.economia_tributaria_exportacao_mensal == Decimal("0.00")
    assert any("ATIVIDADE CRÍTICA VEDADA AO MEI" in a for a in res.alertas)
    assert any("ESTOURO DO TETO DO MEI" in a for a in res.alertas)
    assert any("ATENÇÃO AO IOF CÂMBIO" in a for a in res.alertas)


def test_exportacao_anexo_5_resultado_no_brasil_e_teto_48m() -> None:
    res_brasil = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="me_anexo_5",
            resultado_verificado_no_exterior=False,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_brasil.economia_tributaria_exportacao_mensal == Decimal("0.00")
    assert (
        res_brasil.das_com_isencao_exportacao_mensal == res_brasil.das_sem_isencao_exportacao_mensal
    )
    assert any("SEM ISENÇÃO" in a for a in res_brasil.alertas)
    assert any("DICA DO FATOR R" in a for a in res_brasil.alertas)

    res_teto = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="me_anexo_3",
            moeda="EUR",
            valor_mensal_moeda_estrangeira=Decimal("70000.00"),
            cotacao_cambio=Decimal("6.20"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_teto.excede_teto_enquadramento is True
    assert res_teto.teto_anual_aplicavel == Decimal("4800000.00")
    assert any("ESTOURO DO LIMITE ADICIONAL DE EXPORTAÇÃO" in a for a in res_teto.alertas)
