"""Testes da Ferramenta 5: Formação de Preço, Nota Fiscal (CGSN 190/195/196) e MAED."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_preco_nfse_mei
from mei_br.models import PrecoNfseInput


def test_preco_nfse_pf_2026_vs_2027_cgsn_195_196() -> None:
    inp = PrecoNfseInput(
        categoria_mei="servicos",
        tipo_operacao="servicos_iss",
        tipo_cliente="pessoa_fisica",
        cliente_pf_solicitou_nf=False,
    )
    res26 = run_preco_nfse_mei(inp, reference_date=date(2026, 11, 1))
    assert res26.emissao_nf_obrigatoria is False
    assert res26.modalidade_nf == "dispensada_pf_2026"
    assert res26.opcoes_pf_2027 == []

    res27 = run_preco_nfse_mei(inp, reference_date=date(2027, 2, 1))
    assert res27.emissao_nf_obrigatoria is True
    assert res27.modalidade_nf == "obrigatoria_com_opcoes_simplificadas_2027"
    assert len(res27.opcoes_pf_2027) == 3


def test_preco_nfse_calculo_exato_inviavel_e_maed() -> None:
    res_ok = run_preco_nfse_mei(
        PrecoNfseInput(
            custo_direto_unitario=Decimal("100.00"),
            custo_fixo_mensal_outros=Decimal("307.80"),
            volume_mensal_estimado=10,
            taxa_meio_pagamento_pct=Decimal("5.00"),
            taxa_marketplace_pct=Decimal("10.00"),
            margem_lucro_desejada_pct=Decimal("25.00"),
            meses_atraso_dasn=3,
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_ok.viavel is True
    # DAS 2027 servicos = 92.15; cf_total = 399.95; cf_unit = 40.00 (half-up de 39.995)
    # preco = (100 + 40) / (1 - 0.40) = 140 / 0.60 = 233.33
    assert res_ok.das_mensal == Decimal("92.15")
    assert res_ok.custo_fixo_unitario == Decimal("40.00")
    assert res_ok.preco_venda_sugerido == Decimal("233.33")
    assert res_ok.ponto_equilibrio_unidades is not None
    # 3 meses * 2% * 1105.80 = 66.348 -> 66.35 cheia, 33.18 espontânea
    assert res_ok.multa_maed_cheia == Decimal("66.35")
    assert res_ok.multa_maed_espontanea == Decimal("33.18")
    assert any("07/12/2026" in a and "NT 009" in a for a in res_ok.alertas)
    assert any(p.ordem == 3 and "cancel" in p.acao.lower() for p in res_ok.passos_praticos)

    res_bad = run_preco_nfse_mei(
        PrecoNfseInput(
            taxa_meio_pagamento_pct=Decimal("20.00"),
            taxa_marketplace_pct=Decimal("30.00"),
            margem_lucro_desejada_pct=Decimal("50.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_bad.viavel is False
    assert res_bad.preco_venda_sugerido == Decimal("0.00")
    assert res_bad.ponto_equilibrio_unidades is None
