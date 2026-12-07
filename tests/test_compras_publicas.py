"""Testes da Ferramenta 6: Vender para o Governo como MEI/ME (Contrata+Brasil, LC 238, CGSN 196)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_compras_publicas_mei
from mei_br.models import ComprasPublicasInput


def test_compras_publicas_contratamais_brasil_e_habilitacao_simplificada() -> None:
    res = run_compras_publicas_mei(
        ComprasPublicasInput(
            porte_empresa="mei",
            objeto="bens_comuns",
            modalidade="contratamais_brasil",
            valor_estimado_item_ou_contrato=Decimal("10000.00"),
            faturamento_acumulado_ano=Decimal("20000.00"),
        ),
        reference_date=date(2027, 2, 10),
    )
    assert res.elegivel_contratamais_brasil is True
    assert res.enquadra_exclusivo_mei_art48_iv is True
    assert res.enquadra_exclusivo_me_epp_art48_i is True
    assert res.habilitacao_simplificada_art70_iii is True
    assert res.impacto_teto_mei == "dentro_teto"
    assert res.faturamento_pos_contrato == Decimal("30000.00")


def test_compras_publicas_art_18b_e_novos_tetos_lc_238() -> None:
    inp = ComprasPublicasInput(
        porte_empresa="mei",
        objeto="servicos_art_18b",
        modalidade="pregao_eletronico",
        valor_estimado_item_ou_contrato=Decimal("30000.00"),
        faturamento_acumulado_ano=Decimal("105000.00"),
    )
    res26 = run_compras_publicas_mei(inp, reference_date=date(2026, 11, 10))
    assert res26.enquadra_exclusivo_mei_art48_iv is False

    res27 = run_compras_publicas_mei(inp, reference_date=date(2027, 2, 10))
    assert res27.enquadra_exclusivo_mei_art48_iv is True
    assert res27.enquadra_exclusivo_me_epp_art48_i is True
    assert res27.acrescimo_art_18b_inss == Decimal("6000.00")
    assert res27.valor_comparativo_orgao == Decimal("36000.00")
    assert res27.impacto_teto_mei == "desenquadramento_retroativo"
    assert res27.exige_segregacao_pgdas_cgsn_196 is False


def test_compras_publicas_me_cota_25_e_cgsn_196() -> None:
    res = run_compras_publicas_mei(
        ComprasPublicasInput(
            porte_empresa="me",
            objeto="bens_comuns",
            modalidade="concorrencia",
            valor_estimado_item_ou_contrato=Decimal("200000.00"),
            objeto_divisivel_bens=True,
            custo_execucao_estimado=Decimal("150000.00"),
        ),
        reference_date=date(2027, 3, 1),
    )
    assert res.enquadra_exclusivo_me_epp_art48_i is False
    assert res.enquadra_cota_reservada_25_art48_iii is True
    assert res.margem_empate_ficto_pct == Decimal("10.00")
    assert res.exige_segregacao_pgdas_cgsn_196 is True
    assert res.margem_bruta_estimada == Decimal("50000.00")
    assert res.impacto_teto_mei == "nao_aplicavel_me_epp"
