"""Testes unitarios da Ferramenta 21: Unit Economics por Canal & DIFAL Interestadual."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_unit_economics_difal
from mei_br.models import CanalVendaInput, UnitEconomicsDifalInput


def test_difal_sp_ba_simples_vs_dupla_e_rj_fecp_importado() -> None:
    res_ba = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("50.00"),
            frete_compra_unitario=Decimal("0.00"),
            uf_origem="SP",
            uf_destino="BA",
            base_difal_tipo="base_simples",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_ba.operacao_interestadual is True
    assert res_ba.aliquota_interestadual_pct == Decimal("7.00")
    assert res_ba.aliquota_interna_destino_pct == Decimal("20.50")
    assert res_ba.fecp_destino_pct == Decimal("0.00")
    # 50.00 * (20.5% - 7%) = 6.75
    assert res_ba.difal_base_simples_unitario == Decimal("6.75")
    # Base dupla > base simples
    assert res_ba.difal_base_dupla_unitario > res_ba.difal_base_simples_unitario
    assert res_ba.difal_aplicado_unitario == Decimal("6.75")
    assert res_ba.cmv_efetivo_unitario == Decimal("56.75")
    assert any("DIFAL INTERESTADUAL" in a for a in res_ba.alertas)

    res_rj = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="me",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("50.00"),
            uf_origem="SP",
            uf_destino="RJ",
            mercadoria_importada_4pct=True,
            base_difal_tipo="base_dupla",
            incluir_fecp_destino=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_rj.aliquota_interestadual_pct == Decimal("4.00")
    assert res_rj.aliquota_interna_destino_pct == Decimal("20.00")
    assert res_rj.fecp_destino_pct == Decimal("2.00")
    assert res_rj.difal_aplicado_unitario == res_rj.difal_base_dupla_unitario
    # Verifica imposto DAS ME aplicado nos canais
    pix_me = next(c for c in res_rj.canais if c.codigo == "pix_balcao")
    assert pix_me.imposto_das_valor == Decimal("6.00")


def test_venda_no_prejuizo_e_canais_editados_com_rotulo() -> None:
    res = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("40.00"),
            custo_mercadoria_nf_unitario=Decimal("25.00"),
            custo_embalagem_envio_unitario=Decimal("3.00"),
            uf_origem="SP",
            uf_destino="BA",
            margem_alvo_pct=Decimal("20.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.quantidade_canais_prejuizo > 0
    assert any("ALERTA DE VENDA NO PREJUIZO" in a for a in res.alertas)
    shopee = next(c for c in res.canais if c.codigo == "shopee")
    assert shopee.venda_no_prejuizo is True
    assert shopee.preco_sugerido_margem_alvo > Decimal("40.00")

    custom = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("120.00"),
            custo_mercadoria_nf_unitario=Decimal("50.00"),
            uf_origem="SP",
            uf_destino="SP",
            canais=[
                CanalVendaInput(
                    codigo="personalizado",
                    rotulo="Loja Integrada + Pix",
                    comissao_pct=Decimal("2.50"),
                    cupom_desconto_pct=Decimal("5.00"),
                )
            ],
        ),
        reference_date=date(2027, 1, 15),
    )
    assert len(custom.canais) == 1
    assert custom.canais[0].nome == "Loja Integrada + Pix"
    assert custom.canais[0].comissao_valor == Decimal("3.00")
    assert custom.canais[0].cupom_valor == Decimal("6.00")


def test_trava_80_mei_por_difal_e_operacao_interna_zerada() -> None:
    # Sem DIFAL: 75/100 = 75% (abaixo de 80%). Com DIFAL SP->MA (23%-7% = 16% -> +12.00):
    # CMV = 87.00 -> 87% (> 80%), disparando a trava de 80% do MEI.
    sem_difal = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("75.00"),
            uf_origem="SP",
            uf_destino="MA",
            aplicar_difal_no_cmv=False,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert sem_difal.trava_80_compras_violada is False

    com_difal = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("75.00"),
            uf_origem="SP",
            uf_destino="MA",
            aplicar_difal_no_cmv=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert com_difal.difal_aplicado_unitario == Decimal("12.00")
    assert com_difal.cmv_efetivo_unitario == Decimal("87.00")
    assert com_difal.razao_compras_faturamento_pct == Decimal("87.00")
    assert com_difal.trava_80_compras_violada is True
    assert any("TRAVA 80%" in a for a in com_difal.alertas)

    interna = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("50.00"),
            uf_origem="SP",
            uf_destino="SP",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert interna.operacao_interestadual is False
    assert interna.difal_base_simples_unitario == Decimal("0.00")
    assert interna.difal_base_dupla_unitario == Decimal("0.00")
    assert interna.difal_aplicado_unitario == Decimal("0.00")
