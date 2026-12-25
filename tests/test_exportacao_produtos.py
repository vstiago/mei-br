"""Testes unitários da Ferramenta 28: Exportação de Produtos (Exporta Fácil, DU-E e 5 Regimes)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from mei_br.engine import run_exportacao_produtos
from mei_br.models import ExportacaoProdutosInput


def test_exporta_facil_vs_due_exact_boundary() -> None:
    res_at_cap = run_exportacao_produtos(
        ExportacaoProdutosInput(
            via_transporte="postal_correios",
            valor_fob_moeda=Decimal("50000.00"),
            cotacao_cambio=Decimal("5.50"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_at_cap.modalidade_efetiva == "exporta_facil"
    assert res_at_cap.radar_status == "dispensado_exporta_facil"
    assert res_at_cap.exige_radar_siscomex is False
    assert res_at_cap.custo_iof_cambio_brl == Decimal("0.00")
    assert any("DISPENSA RADAR" in a for a in res_at_cap.alertas)
    assert len(res_at_cap.fundamento_legal) >= 4

    res_over_cap = run_exportacao_produtos(
        ExportacaoProdutosInput(
            via_transporte="postal_correios",
            valor_fob_moeda=Decimal("50000.01"),
            cotacao_cambio=Decimal("5.50"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_over_cap.modalidade_efetiva == "formal_due"
    assert res_over_cap.radar_status == "radar_sem_limite_exportacao"
    assert res_over_cap.exige_radar_siscomex is True
    assert any("SEM LIMITE DE VALOR" in a for a in res_over_cap.alertas)


def test_forced_exporta_facil_over_cap_and_incompatible_modal() -> None:
    res_over = run_exportacao_produtos(
        ExportacaoProdutosInput(
            modalidade="exporta_facil",
            via_transporte="courier_expresso",
            valor_fob_moeda=Decimal("55000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_over.modalidade_efetiva == "exporta_facil"
    assert res_over.exige_radar_siscomex is True
    assert res_over.radar_status == "radar_sem_limite_exportacao"
    assert any("ACIMA DO TETO DO EXPORTA FÁCIL" in a for a in res_over.alertas)

    res_modal = run_exportacao_produtos(
        ExportacaoProdutosInput(
            modalidade="exporta_facil",
            via_transporte="maritimo",
            valor_fob_moeda=Decimal("10000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_modal.exige_radar_siscomex is True
    assert res_modal.radar_status == "radar_sem_limite_exportacao"
    assert any("MODAL INCOMPATÍVEL" in a for a in res_modal.alertas)


def test_anexo_2_ipi_repartition_2026_vs_2027_and_brackets() -> None:
    # Current 2026-2028 anexo_2_faixas tables are IPI-inclusive, so 2027+ preserves IPI slice
    # to avoid an artificial tax hike on industrial exports.
    inp_b1 = ExportacaoProdutosInput(
        atividade="industria_anexo_2",
        rbt12_exportacao_atual=Decimal("150000.00"),
        valor_fob_moeda=Decimal("5000.00"),
        cotacao_cambio=Decimal("5.00"),
        fase_reforma="atual_vigente",
    )
    res_b1_26 = run_exportacao_produtos(inp_b1, reference_date=date(2026, 10, 25))
    res_b1_27 = run_exportacao_produtos(inp_b1, reference_date=date(2027, 1, 15))
    assert res_b1_26.fase_reforma_efetiva == "legado_2026"
    assert res_b1_27.fase_reforma_efetiva == "transicao_2027"
    assert res_b1_26.fracao_segregada_pgdas_pct == Decimal("53.50")
    assert res_b1_27.fracao_segregada_pgdas_pct == Decimal("53.50")
    assert res_b1_27.tributos_exportacao_brl <= res_b1_26.tributos_exportacao_brl
    assert res_b1_26.estimativa_reintegra_brl == Decimal("25.00")
    assert any("NOTA ANEXO II (2027+)" in a for a in res_b1_27.alertas)

    # Bracket 6 (> R$ 3.6M): preserves 35.00% IPI slice and adds ICMS por fora in domestic comp
    inp_b6 = ExportacaoProdutosInput(
        atividade="industria_anexo_2",
        rbt12_exportacao_atual=Decimal("4200000.00"),
        valor_fob_moeda=Decimal("20000.00"),
        cotacao_cambio=Decimal("5.00"),
        uf_origem="SP",
        fase_reforma="atual_vigente",
    )
    res_b6_26 = run_exportacao_produtos(inp_b6, reference_date=date(2026, 10, 25))
    res_b6_27 = run_exportacao_produtos(inp_b6, reference_date=date(2027, 1, 15))
    assert res_b6_26.fracao_segregada_pgdas_pct == Decimal("60.50")
    assert res_b6_27.fracao_segregada_pgdas_pct == Decimal("60.50")
    assert res_b6_27.tributos_exportacao_brl <= res_b6_26.tributos_exportacao_brl
    # Sublimite comparison includes 18% ICMS por fora (R$ 18.000,00 on R$ 100.000,00 FOB)
    assert res_b6_26.economia_imunidades_operacao_brl > Decimal("20000.00")

    # Anexo I has no IPI repartition and no Reintegra
    res_com = run_exportacao_produtos(
        ExportacaoProdutosInput(
            atividade="comercio_anexo_1",
            rbt12_exportacao_atual=Decimal("150000.00"),
            valor_fob_moeda=Decimal("5000.00"),
            cotacao_cambio=Decimal("5.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_com.estimativa_reintegra_brl == Decimal("0.00")


def test_combined_rbt12_default_and_zero_rbt12_nominal_rate() -> None:
    # Default RBT12 combines domestic + annual export revenue (120k + 174k = 294k -> bracket 2)
    res_def = run_exportacao_produtos(
        ExportacaoProdutosInput(
            faturamento_mercado_interno_12m=Decimal("120000.00"),
            valor_fob_moeda=Decimal("5000.00"),
            cotacao_cambio=Decimal("5.80"),
            operacoes_ano_estimadas=6,
        ),
        reference_date=date(2026, 10, 25),
    )
    res_explicit = run_exportacao_produtos(
        ExportacaoProdutosInput(
            faturamento_mercado_interno_12m=Decimal("120000.00"),
            valor_fob_moeda=Decimal("5000.00"),
            cotacao_cambio=Decimal("5.80"),
            operacoes_ano_estimadas=6,
            rbt12_exportacao_atual=Decimal("294000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_def.tributos_exportacao_brl == res_explicit.tributos_exportacao_brl
    assert res_def.tributos_venda_interna_equivalente_brl == (
        res_explicit.tributos_venda_interna_equivalente_brl
    )

    # Explicit RBT12 = 0 uses 1st-bracket nominal rate (4.00%), never collapses to R$ 0,00
    res_zero = run_exportacao_produtos(
        ExportacaoProdutosInput(
            atividade="comercio_anexo_1",
            valor_fob_moeda=Decimal("100.00"),
            cotacao_cambio=Decimal("5.00"),
            rbt12_exportacao_atual=Decimal("0.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_zero.tributos_venda_interna_equivalente_brl == Decimal("20.00")
    assert res_zero.tributos_exportacao_brl > Decimal("0.00")


def test_mei_global_cap_80_trap_vs_simples_vs_lp_lr() -> None:
    res_mei = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="mei",
            valor_fob_moeda=Decimal("5000.00"),
            cotacao_cambio=Decimal("5.00"),
            operacoes_ano_estimadas=2,
            faturamento_mercado_interno_12m=Decimal("40000.00"),
            custo_mercadoria_insumos_brl=Decimal("40000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_mei.faturamento_global_anual_projetado_brl == Decimal("90000.00")
    assert res_mei.excede_teto_mei is True
    assert any("ALERTA TETO GLOBAL DO MEI" in a for a in res_mei.alertas)
    assert any("TRAVA DE 80%" in a for a in res_mei.alertas)
    assert any("alíquota zero" in a.lower() for a in res_mei.alertas)

    res_sn = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="me_simples_unificado",
            valor_fob_moeda=Decimal("100000.00"),
            cotacao_cambio=Decimal("5.50"),
            operacoes_ano_estimadas=10,
            faturamento_mercado_interno_12m=Decimal("4900000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_sn.excede_teto_interno_simples is True
    assert res_sn.excede_teto_exportacao_simples is True
    assert any("TETO INTERNO DO SIMPLES" in a for a in res_sn.alertas)
    assert any("TETO ADICIONAL DE EXPORTAÇÃO" in a for a in res_sn.alertas)

    # Lucro Presumido and Lucro Real must NOT emit Simples R$ 4.8M cap alerts
    for non_sn_regime in ("lucro_presumido", "lucro_real"):
        res_ns = run_exportacao_produtos(
            ExportacaoProdutosInput(
                regime_tributario=non_sn_regime,
                valor_fob_moeda=Decimal("100000.00"),
                cotacao_cambio=Decimal("5.50"),
                operacoes_ano_estimadas=10,
                faturamento_mercado_interno_12m=Decimal("4900000.00"),
            ),
            reference_date=date(2027, 1, 15),
        )
        assert not any("TETO INTERNO DO SIMPLES" in a for a in res_ns.alertas)
        assert not any("TETO ADICIONAL DE EXPORTAÇÃO" in a for a in res_ns.alertas)


def test_five_regimes_credit_override_tema69_and_por_fora_iva() -> None:
    res_26_trans = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="transicao_2027",
            custo_mercadoria_insumos_brl=Decimal("10000.00"),
            aliquota_credito_insumos_pct=Decimal("20.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert any("PARA CENÁRIO 2027" in a for a in res_26_trans.alertas)
    by_reg = {c.regime: c for c in res_26_trans.comparativo_regimes}
    assert set(by_reg) == {
        "mei",
        "me_simples_unificado",
        "me_simples_hibrido",
        "lucro_presumido",
        "lucro_real",
    }
    assert by_reg["mei"].creditos_insumos_recuperaveis_brl == Decimal("0.00")
    assert by_reg["me_simples_unificado"].creditos_insumos_recuperaveis_brl == Decimal("0.00")
    assert by_reg["me_simples_hibrido"].creditos_insumos_recuperaveis_brl == Decimal("2000.00")
    assert by_reg["lucro_presumido"].creditos_insumos_recuperaveis_brl == Decimal("2000.00")
    assert by_reg["lucro_real"].creditos_insumos_recuperaveis_brl == Decimal("2000.00")

    # Lucro Real 2026 excludes ICMS from PIS/COFINS credit base (STF Tema 69):
    # SP 18% ICMS on R$ 100k = R$ 18k; PIS/COFINS 9.25% on R$ 82k = R$ 7,585 -> total R$ 25,585
    res_lr26 = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="lucro_real",
            uf_origem="SP",
            custo_mercadoria_insumos_brl=Decimal("100000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_lr26.creditos_insumos_recuperaveis_brl == Decimal("25585.00")

    # Pleno 2033 extracts IBS/CBS 'por fora' from gross R$ 126,500 -> exactly R$ 26,500.00
    res_lr33 = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="lucro_real",
            fase_reforma="pleno_2033",
            custo_mercadoria_insumos_brl=Decimal("126500.00"),
        ),
        reference_date=date(2028, 1, 15),
    )
    assert res_lr33.creditos_insumos_recuperaveis_brl == Decimal("26500.00")

    # Hybrid in legado_2026 ignores custom credit override and emits explicit alert
    res_hib26 = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="atual_vigente",
            custo_mercadoria_insumos_brl=Decimal("10000.00"),
            aliquota_credito_insumos_pct=Decimal("20.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    hib_row = next(c for c in res_hib26.comparativo_regimes if c.regime == "me_simples_hibrido")
    assert hib_row.creditos_insumos_recuperaveis_brl == Decimal("0.00")
    assert res_hib26.creditos_insumos_recuperaveis_brl == Decimal("0.00")
    assert any("CRÉDITO PERSONALIZADO IGNORADO" in a for a in res_hib26.alertas)


def test_drawback_multicurrency_ncm_citations_and_edge_cases() -> None:
    res_eur = run_exportacao_produtos(
        ExportacaoProdutosInput(
            moeda="EUR",
            cotacao_cambio=Decimal("6.20"),
            cotacao_usd_referencia=Decimal("5.50"),
            valor_fob_moeda=Decimal("40000.00"),
            via_transporte="postal_correios",
            ncm_consulta="09012100",
            possui_insumos_importados=True,
            custo_insumos_importados_brl=Decimal("10000.00"),
            atividade="industria_anexo_2",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_eur.valor_fob_brl == Decimal("248000.00")
    assert res_eur.valor_fob_usd == Decimal("45090.91")
    assert res_eur.modalidade_efetiva == "exporta_facil"
    assert res_eur.estimativa_economia_drawback_brl == Decimal("3500.00")
    assert any("DRAWBACK" in a for a in res_eur.alertas)
    assert any("IN RFB nº 1.737/2017" in a for a in res_eur.alertas)
    assert res_eur.ncm_encontrado is not None
    assert "MAPA" in res_eur.orgaos_anuentes

    # Forced Exporta Fácil over cap formats USD in PT-BR
    res_over = run_exportacao_produtos(
        ExportacaoProdutosInput(
            modalidade="exporta_facil",
            via_transporte="courier_expresso",
            valor_fob_moeda=Decimal("55000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("US$ 50.000,00" in a and "US$ 55.000,00" in a for a in res_over.alertas)

    # Default USD ref fallback (5.80) when cotacao_usd_referencia omitted
    res_cny = run_exportacao_produtos(
        ExportacaoProdutosInput(
            moeda="CNY",
            cotacao_cambio=Decimal("0.80"),
            valor_fob_moeda=Decimal("1000.00"),
            ncm_consulta="cafe",
            tarifa_fechamento_cambio_brl=Decimal("5000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_cny.valor_fob_brl == Decimal("800.00")
    assert res_cny.valor_fob_usd == Decimal("137.93")
    assert res_cny.valor_liquido_cambio_brl == Decimal("0.00")
    assert len(res_cny.ncm_sugestoes) >= 1

    # Negative profit scenario clamps LAIR to 0 in Lucro Real and allows negative margin
    res_loss = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="lucro_real",
            valor_fob_moeda=Decimal("1000.00"),
            cotacao_cambio=Decimal("5.00"),
            custo_mercadoria_insumos_brl=Decimal("10000.00"),
            despesas_exportacao_logistica_brl=Decimal("2000.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_loss.tributos_exportacao_brl == Decimal("0.00")
    assert res_loss.lucro_operacional_liquido_brl < Decimal("0.00")
    assert res_loss.margem_liquida_pct < Decimal("0.00")

    # Quantized validator matches JS BigInt (0.015->0.02 * 0.250->0.25 = 0.005->0.01 accepted)
    inp_q = ExportacaoProdutosInput(
        valor_fob_moeda=Decimal("0.015"),
        cotacao_cambio=Decimal("0.250"),
    )
    res_q = run_exportacao_produtos(inp_q, reference_date=date(2027, 1, 15))
    assert res_q.valor_fob_brl == Decimal("0.01")

    # Sub-cent BRL total rejected cleanly
    with pytest.raises(ValidationError, match="pelo menos R\\$ 0,01"):
        ExportacaoProdutosInput(
            valor_fob_moeda=Decimal("0.01"),
            cotacao_cambio=Decimal("0.01"),
        )
