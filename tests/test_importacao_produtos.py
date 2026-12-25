"""Testes unitários da Ferramenta 27: Importação de Produtos (RTS/DUIMP, NCM e 5 Regimes)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from mei_br.engine import run_importacao_produtos
from mei_br.models import ImportacaoProdutosInput
from mei_br.params import load_ncm_comex_catalog, load_params
from mei_br.rules.importacao_produtos import compute_taxa_siscomex, lookup_ncm_comex


def test_taxa_siscomex_tiers_portaria_4131() -> None:
    cfg = load_params(date(2026, 11, 15)).comercio_exterior
    # 1 adição: 115.67 + 38.56 = 154.23
    assert compute_taxa_siscomex(1, cfg) == Decimal("154.23")
    # 3 adições: 115.67 + 2*38.56 + 1*30.85 = 223.64
    assert compute_taxa_siscomex(3, cfg) == Decimal("223.64")
    # 12 adições: 115.67 + 2*38.56 + 3*30.85 + 5*23.14 + 2*15.42 = 431.88
    assert compute_taxa_siscomex(12, cfg) == Decimal("431.88")


def test_ncm_catalog_lookup_exact_prefix_and_keyword() -> None:
    catalog = load_ncm_comex_catalog()
    assert len(catalog.itens) == 50

    match_exact, _ = lookup_ncm_comex("8517.13.00", catalog)
    assert match_exact is not None
    assert match_exact.ncm == "85171300"
    assert "ANATEL" in match_exact.orgaos_anuentes

    match_prefix, suggs = lookup_ncm_comex("8517", catalog)
    assert match_prefix is not None
    assert match_prefix.ncm.startswith("8517")
    assert len(suggs) >= 1

    match_kw, _ = lookup_ncm_comex("camiseta", catalog)
    assert match_kw is not None
    assert match_kw.ncm == "61091000"
    assert match_kw.ii_pct == Decimal("35.00")
    assert match_kw.cofins_adicional_pct == Decimal("1.00")

    match_book, _ = lookup_ncm_comex("livro", catalog)
    assert match_book is not None
    assert match_book.imune_livros is True


def test_rts_importa_facil_2026_and_2027_no_radar() -> None:
    inp = ImportacaoProdutosInput(
        regime_tributario="mei",
        modalidade="auto",
        via_transporte="postal_correios",
        moeda="USD",
        cotacao_cambio=Decimal("5.00"),
        valor_fob_moeda=Decimal("1000.00"),
        frete_internacional_moeda=Decimal("100.00"),
        seguro_internacional_moeda=Decimal("0.00"),
        quantidade_unidades=10,
        uf_destino="SP",
        faturamento_anual_mei_estimado=Decimal("81000.00"),
        compras_ano_ja_realizadas_brl=Decimal("60000.00"),
    )
    res26 = run_importacao_produtos(inp, date(2026, 11, 15))
    assert res26.modalidade_efetiva == "rts_importa_facil"
    assert res26.fase_reforma_efetiva == "legado_2026"
    assert res26.exige_radar_siscomex is False
    assert res26.radar_modalidade == "dispensado_importa_facil"
    assert res26.valor_aduaneiro_brl == Decimal("5500.00")
    assert res26.valor_ii_brl == Decimal("3300.00")  # 60%
    assert res26.valor_ipi_brl == Decimal("0.00")
    assert res26.valor_cbs_importacao_brl == Decimal("0.00")
    assert res26.valor_icms_importacao_brl == Decimal("1931.71")
    assert res26.excede_trava_80_mei is True
    assert any("TRAVA DE 80%" in a for a in res26.alertas)
    assert any("DESCAMINHO" in a for a in res26.alertas)

    res27 = run_importacao_produtos(inp, date(2027, 3, 1))
    assert res27.fase_reforma_efetiva == "transicao_2027"
    assert res27.base_calculo_ibs_cbs_brl == Decimal("8800.00")
    assert res27.valor_cbs_importacao_brl > Decimal("0.00")
    assert res27.valor_ibs_importacao_brl > Decimal("0.00")


def test_formal_duimp_maritime_afrmm_tum_and_5_regimes_2026() -> None:
    # NCM 61091000 (camiseta): II 35%, IPI 0%, PIS 2.10%, COFINS 9.65%, COFINS adic 1%
    inp = ImportacaoProdutosInput(
        regime_tributario="lucro_real",
        modalidade="formal_duimp",
        via_transporte="maritimo",
        moeda="USD",
        cotacao_cambio=Decimal("5.00"),
        valor_fob_moeda=Decimal("10000.00"),
        frete_internacional_moeda=Decimal("1000.00"),
        seguro_internacional_moeda=Decimal("100.00"),
        quantidade_unidades=500,
        uf_destino="SP",
        ncm_consulta="61091000",
        quantidade_adicoes_duimp=3,
        despesas_aduaneiras_brl=Decimal("500.00"),
        destinacao="revenda",
    )
    res = run_importacao_produtos(inp, date(2026, 11, 15))
    assert res.modalidade_efetiva == "formal_duimp"
    assert res.exige_radar_siscomex is True
    assert res.radar_modalidade == "limitada_50k"
    assert res.valor_afrmm_brl == Decimal("400.00")  # 8% of R$ 5,000 freight
    assert res.valor_tum_mercante_brl == Decimal("20.00")
    assert res.valor_taxa_siscomex_brl == Decimal("223.64")
    assert res.valor_cofins_adicional_brl == Decimal("555.00")  # 1% of R$ 55,500
    assert "INMETRO" in res.orgaos_anuentes

    by_reg = {c.regime: c for c in res.comparativo_regimes}
    assert len(by_reg) == 5
    # Lucro Real credits PIS + COFINS (excluding 1% adicional!), ICMS, IPI
    lr = by_reg["lucro_real"]
    assert lr.credito_pis_cofins_brl == (
        res.valor_pis_importacao_brl + res.valor_cofins_importacao_brl
    )
    assert lr.credito_icms_brl == res.valor_icms_importacao_brl
    assert by_reg["me_simples_unificado"].creditos_totais_brl == Decimal("0.00")
    assert by_reg["lucro_presumido"].credito_pis_cofins_brl == Decimal("0.00")
    assert by_reg["lucro_presumido"].credito_icms_brl == res.valor_icms_importacao_brl
    assert res.regime_menor_custo_efetivo == "lucro_real"


def test_uso_consumo_ativo_restricts_legacy_credits_but_keeps_iva_2033() -> None:
    inp = ImportacaoProdutosInput(
        regime_tributario="lucro_real",
        via_transporte="aereo",
        ncm_consulta="85171300",
        fase_reforma="pleno_2033",
        destinacao="uso_consumo_ativo",
    )
    res = run_importacao_produtos(inp, date(2027, 1, 15))
    assert res.fase_reforma_efetiva == "pleno_2033"
    assert res.valor_icms_importacao_brl == Decimal("0.00")
    assert res.valor_pis_importacao_brl == Decimal("0.00")
    assert res.valor_cbs_importacao_brl > Decimal("0.00")
    assert res.valor_ibs_importacao_brl > Decimal("0.00")
    assert res.valor_ipi_brl == Decimal("0.00")
    assert any("EC nº 132/2023" in a for a in res.alertas)
    by_reg = {c.regime: c for c in res.comparativo_regimes}
    expected_iva = res.valor_cbs_importacao_brl + res.valor_ibs_importacao_brl
    assert by_reg["me_simples_hibrido"].credito_ibs_cbs_brl == expected_iva
    assert by_reg["lucro_real"].credito_ibs_cbs_brl == expected_iva
    assert by_reg["lucro_real"].credito_ipi_brl == Decimal("0.00")

    # ZFM / exceção via override explícito de IPI
    res_zfm = run_importacao_produtos(
        inp.model_copy(update={"aliquota_ipi_pct": Decimal("9.75")}),
        date(2027, 1, 15),
    )
    assert res_zfm.valor_ipi_brl > Decimal("0.00")
    assert not any("EC nº 132/2023" in a for a in res_zfm.alertas)


def test_book_constitutional_immunity_and_override() -> None:
    res_book = run_importacao_produtos(
        ImportacaoProdutosInput(ncm_consulta="49019900", via_transporte="postal_correios"),
        date(2027, 1, 15),
    )
    assert res_book.imune_livros is True
    assert res_book.valor_ii_brl == Decimal("0.00")
    assert res_book.valor_ipi_brl == Decimal("0.00")
    assert res_book.valor_icms_importacao_brl == Decimal("0.00")
    assert res_book.base_calculo_ibs_cbs_brl == Decimal("0.00")
    assert res_book.valor_cbs_importacao_brl == Decimal("0.00")
    assert res_book.valor_ibs_importacao_brl == Decimal("0.00")
    assert any("10.865/2004 art. 8º § 12, XII" in a for a in res_book.alertas)

    # DUIMP 2027 com livro/periódico também zera base_calculo_ibs_cbs_brl
    res_duimp_book = run_importacao_produtos(
        ImportacaoProdutosInput(
            ncm_consulta="49029000",
            modalidade="formal_duimp",
            via_transporte="aereo",
        ),
        date(2027, 3, 1),
    )
    assert res_duimp_book.imune_livros is True
    assert res_duimp_book.base_calculo_ibs_cbs_brl == Decimal("0.00")
    assert res_duimp_book.valor_cbs_importacao_brl == Decimal("0.00")
    assert res_duimp_book.valor_ibs_importacao_brl == Decimal("0.00")

    # RTS mantém imunidade mesmo com override de II e avisa que overrides são ignorados
    res_rts_override = run_importacao_produtos(
        ImportacaoProdutosInput(
            ncm_consulta="49019900",
            modalidade="rts_importa_facil",
            via_transporte="postal_correios",
            aliquota_ii_pct=Decimal("10.00"),
        ),
        date(2027, 1, 15),
    )
    assert res_rts_override.imune_livros is True
    assert res_rts_override.valor_ii_brl == Decimal("0.00")
    assert any("IGNORADAS NO RTS" in a for a in res_rts_override.alertas)

    res_override = run_importacao_produtos(
        ImportacaoProdutosInput(
            ncm_consulta="49019900",
            via_transporte="aereo",
            aliquota_ii_pct=Decimal("10.00"),
        ),
        date(2027, 1, 15),
    )
    assert res_override.imune_livros is False
    assert res_override.valor_ii_brl > Decimal("0.00")


@pytest.mark.parametrize(
    "adicoes,expected",
    [
        (1, "154.23"),
        (2, "192.79"),
        (3, "223.64"),
        (5, "285.34"),
        (6, "308.48"),
        (10, "401.04"),
        (11, "416.46"),
        (20, "555.24"),
        (21, "562.95"),
        (50, "786.54"),
        (51, "790.40"),
        (52, "794.26"),
        (200, "1365.54"),
    ],
)
def test_taxa_siscomex_all_tier_boundaries(adicoes: int, expected: str) -> None:
    cfg = load_params(date(2026, 11, 15)).comercio_exterior
    assert compute_taxa_siscomex(adicoes, cfg) == Decimal(expected)


@pytest.mark.parametrize(
    "fob,ops,expected_radar",
    [
        ("50000.00", 1, "limitada_50k"),
        ("50000.01", 1, "limitada_150k"),
        ("150000.00", 1, "limitada_150k"),
        ("150000.01", 1, "ilimitada"),
    ],
)
def test_radar_siscomex_tiers(fob: str, ops: int, expected_radar: str) -> None:
    res = run_importacao_produtos(
        ImportacaoProdutosInput(
            via_transporte="aereo",
            valor_fob_moeda=Decimal(fob),
            frete_internacional_moeda=Decimal("0.00"),
            seguro_internacional_moeda=Decimal("0.00"),
            operacoes_semestre_estimadas=ops,
        ),
        date(2027, 1, 15),
    )
    assert res.radar_modalidade == expected_radar


def test_importa_facil_exact_boundary_over_cap_and_incompatible_modal() -> None:
    res_at = run_importacao_produtos(
        ImportacaoProdutosInput(
            modalidade="auto",
            via_transporte="courier_expresso",
            valor_fob_moeda=Decimal("3000.00"),
            frete_internacional_moeda=Decimal("0.00"),
            seguro_internacional_moeda=Decimal("0.00"),
        ),
        date(2027, 1, 15),
    )
    assert res_at.modalidade_efetiva == "rts_importa_facil"
    assert res_at.exige_radar_siscomex is False

    res_over = run_importacao_produtos(
        ImportacaoProdutosInput(
            modalidade="auto",
            via_transporte="courier_expresso",
            valor_fob_moeda=Decimal("3000.01"),
            frete_internacional_moeda=Decimal("0.00"),
            seguro_internacional_moeda=Decimal("0.00"),
        ),
        date(2027, 1, 15),
    )
    assert res_over.modalidade_efetiva == "formal_duimp"
    assert res_over.exige_radar_siscomex is True

    res_forced_over = run_importacao_produtos(
        ImportacaoProdutosInput(
            modalidade="rts_importa_facil",
            via_transporte="courier_expresso",
            valor_fob_moeda=Decimal("4000.00"),
            frete_internacional_moeda=Decimal("200.00"),
            seguro_internacional_moeda=Decimal("0.00"),
        ),
        date(2027, 1, 15),
    )
    assert any("US$ 3000.00" in a for a in res_forced_over.alertas)
    assert not any("R$ 3.000,00 USD" in a for a in res_forced_over.alertas)
    assert res_forced_over.exige_radar_siscomex is True
    assert res_forced_over.radar_modalidade == "limitada_50k"

    res_maritimo_rts = run_importacao_produtos(
        ImportacaoProdutosInput(
            modalidade="rts_importa_facil",
            via_transporte="maritimo",
            valor_fob_moeda=Decimal("1000.00"),
        ),
        date(2027, 1, 15),
    )
    assert res_maritimo_rts.exige_radar_siscomex is True
    assert any("MODAL INCOMPATÍVEL" in a for a in res_maritimo_rts.alertas)


def test_subcent_and_zero_quantized_inputs_rejected() -> None:
    from pydantic import ValidationError

    for bad_kwargs in (
        {"valor_fob_moeda": Decimal("0.001")},
        {"cotacao_cambio": Decimal("0.001")},
        {"moeda": "EUR", "cotacao_cambio": Decimal("6.00"), "cotacao_usd_referencia": Decimal("0")},
        {"valor_fob_moeda": Decimal("0.01"), "cotacao_cambio": Decimal("0.40")},
    ):
        with pytest.raises(ValidationError):
            ImportacaoProdutosInput(**bad_kwargs)


def test_transicao_2027_on_2026_table_and_hibrido_2026_vs_2027_and_currencies() -> None:
    res_pre = run_importacao_produtos(
        ImportacaoProdutosInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="transicao_2027",
            via_transporte="aereo",
            ncm_consulta="85171300",
        ),
        date(2026, 11, 15),
    )
    assert any("TABELA 2026-10" in a for a in res_pre.alertas)
    assert res_pre.creditos_recuperaveis_regime_brl > Decimal("0.00")

    res_hib26 = run_importacao_produtos(
        ImportacaoProdutosInput(
            regime_tributario="me_simples_hibrido",
            via_transporte="aereo",
            ncm_consulta="85171300",
            destinacao="uso_consumo_ativo",
        ),
        date(2026, 11, 15),
    )
    assert res_hib26.creditos_recuperaveis_regime_brl == Decimal("0.00")

    for moeda in ("CNY", "GBP"):
        res_fx = run_importacao_produtos(
            ImportacaoProdutosInput(
                moeda=moeda,
                cotacao_cambio=Decimal("0.80") if moeda == "CNY" else Decimal("7.30"),
                cotacao_usd_referencia=Decimal("5.80"),
                valor_fob_moeda=Decimal("5000.00"),
                via_transporte="aereo",
            ),
            date(2027, 1, 15),
        )
        assert res_fx.valor_aduaneiro_usd > Decimal("0.00")


def test_ncm_lookup_ignores_stopwords_and_single_chars() -> None:
    catalog = load_ncm_comex_catalog()
    match_a, suggs_a = lookup_ncm_comex("a", catalog)
    assert match_a is None
    assert suggs_a == []
    match_fone, _ = lookup_ncm_comex("fone de ouvido", catalog)
    assert match_fone is not None
    assert match_fone.ncm == "85183000"
