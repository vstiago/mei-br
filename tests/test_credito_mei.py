"""Testes da Ferramenta 13: Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Mercado)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_credito_oficial_mei
from mei_br.models import CreditoOficialInput


def test_credito_mei_mulher_procred_50_porcento_price_e_sac() -> None:
    res_price = run_credito_oficial_mei(
        CreditoOficialInput(
            porte="mei",
            faturamento_anual_declarado=Decimal("80000.00"),
            valor_desejado=Decimal("45000.00"),
            prazo_meses=36,
            carencia_meses=3,
            sistema="price",
            lideranca_feminina_ou_selo_mulher=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_price.melhor_linha_codigo == "procred_360"
    procred = res_price.linhas[0]
    pronampe = res_price.linhas[1]
    assert procred.elegivel is True
    # 50% de R$ 80 mil = R$ 40 mil; pedido foi 45 mil -> limitado a 40 mil
    assert procred.limite_maximo_linha == Decimal("40000.00")
    assert procred.valor_simulado_brl == Decimal("40000.00")
    assert procred.limitado_pelo_teto_linha is True
    assert pronampe.limite_maximo_linha == Decimal("24000.00")
    assert procred.economia_vs_mercado_brl > Decimal("0.00")
    assert res_price.economia_maxima_vs_mercado_brl == procred.economia_vs_mercado_brl
    assert len(procred.resumo_amortizacao) == 4
    assert len(res_price.checklist_ecac_compartilhamento) == 4

    res_sac = run_credito_oficial_mei(
        CreditoOficialInput(
            porte="mei",
            faturamento_anual_declarado=Decimal("80000.00"),
            valor_desejado=Decimal("20000.00"),
            prazo_meses=24,
            carencia_meses=0,
            sistema="sac",
        ),
        reference_date=date(2027, 1, 15),
    )
    procred_sac = res_sac.linhas[0]
    assert procred_sac.juros_capitalizados_carencia == Decimal("0.00")
    assert procred_sac.primeira_parcela > procred_sac.ultima_parcela


def test_credito_me_acima_360k_pronampe_com_abatimento_saldo() -> None:
    res = run_credito_oficial_mei(
        CreditoOficialInput(
            porte="me_geral",
            faturamento_anual_declarado=Decimal("800000.00"),
            valor_desejado=Decimal("250000.00"),
            prazo_meses=48,
            carencia_meses=6,
            saldo_devedor_pronampe_ativo=Decimal("40000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    procred = res.linhas[0]
    pronampe = res.linhas[1]
    assert procred.elegivel is False
    assert procred.valor_simulado_brl == Decimal("0.00")
    assert pronampe.elegivel is True
    # 30% de 800k = 240k - 40k saldo anterior = 200k disponivel
    assert pronampe.limite_maximo_linha == Decimal("200000.00")
    assert pronampe.valor_simulado_brl == Decimal("200000.00")
    assert pronampe.limitado_pelo_teto_linha is True
    assert res.melhor_linha_codigo == "pronampe"


def test_credito_alerta_golpe_taxa_antecipada_e_carencia() -> None:
    res_car0 = run_credito_oficial_mei(
        CreditoOficialInput(
            valor_desejado=Decimal("15000.00"),
            carencia_meses=0,
            pedido_taxa_antecipada_intermediario=True,
        ),
        reference_date=date(2026, 10, 25),
    )
    res_car6 = run_credito_oficial_mei(
        CreditoOficialInput(
            valor_desejado=Decimal("15000.00"),
            carencia_meses=6,
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_car0.alerta_golpe_taxa_antecipada is True
    assert any("GOLPE DETECTADO (TAXA ANTECIPADA)" in a for a in res_car0.alertas)
    assert res_car6.linhas[0].juros_capitalizados_carencia > Decimal("0.00")
    assert res_car6.linhas[0].saldo_apos_carencia > res_car0.linhas[0].saldo_apos_carencia
    assert res_car6.linhas[0].total_juros > res_car0.linhas[0].total_juros
