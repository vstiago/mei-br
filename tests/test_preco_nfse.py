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


def test_preco_nfse_pf_solicitada_precedencia_2026_e_2027() -> None:
    inp = PrecoNfseInput(
        tipo_operacao="servicos_iss",
        tipo_cliente="pessoa_fisica",
        cliente_pf_solicitou_nf=True,
    )
    res26 = run_preco_nfse_mei(inp, reference_date=date(2026, 11, 1))
    assert res26.emissao_nf_obrigatoria is True
    assert res26.modalidade_nf == "obrigatoria_por_solicitacao"
    assert res26.estrategia_pf_recomendada == "individual_por_operacao"
    assert res26.opcoes_pf_2027 == []
    assert not any("anti-duplicidade" in a.lower() for a in res26.alertas)

    res27 = run_preco_nfse_mei(inp, reference_date=date(2027, 2, 1))
    assert res27.emissao_nf_obrigatoria is True
    assert res27.modalidade_nf == "obrigatoria_por_solicitacao"
    assert res27.estrategia_pf_recomendada == "individual_por_operacao"
    assert len(res27.opcoes_pf_2027) == 3
    assert any("anti-duplicidade" in a.lower() for a in res27.alertas)
    assert any("ressalva operacional pendente" in a.lower() for a in res27.alertas)
    assert any("nanoempreendedor" in a.lower() for a in res27.alertas)


def test_preco_nfse_misto_pf_pj_2026_vs_2027() -> None:
    base_sem = PrecoNfseInput(
        tipo_operacao="servicos_iss",
        tipo_cliente="misto_pf_pj",
        cliente_pf_solicitou_nf=False,
    )
    res26_sem = run_preco_nfse_mei(base_sem, reference_date=date(2026, 11, 1))
    assert res26_sem.emissao_nf_obrigatoria is True
    assert res26_sem.modalidade_nf == "mista_pj_individual_e_pf_dispensada_2026"
    assert res26_sem.estrategia_pf_recomendada == "nao_aplicavel"
    assert res26_sem.opcoes_pf_2027 == []

    res26_com = run_preco_nfse_mei(
        base_sem.model_copy(update={"cliente_pf_solicitou_nf": True}),
        reference_date=date(2026, 11, 1),
    )
    assert res26_com.emissao_nf_obrigatoria is True
    assert res26_com.modalidade_nf == "mista_pj_individual_e_pf_dispensada_2026"
    assert res26_com.estrategia_pf_recomendada == "individual_por_operacao"

    res27_sem = run_preco_nfse_mei(base_sem, reference_date=date(2027, 2, 1))
    assert res27_sem.emissao_nf_obrigatoria is True
    assert res27_sem.modalidade_nf == "mista_pj_individual_e_pf_simplificada_2027"
    assert res27_sem.estrategia_pf_recomendada == "consolidada_mensal"
    assert len(res27_sem.opcoes_pf_2027) == 3
    assert any("ressalva operacional pendente" in a.lower() for a in res27_sem.alertas)
    assert any("nanoempreendedor" in a.lower() for a in res27_sem.alertas)

    res27_com = run_preco_nfse_mei(
        base_sem.model_copy(update={"cliente_pf_solicitou_nf": True}),
        reference_date=date(2027, 2, 1),
    )
    assert res27_com.emissao_nf_obrigatoria is True
    assert res27_com.modalidade_nf == "mista_pj_individual_e_pf_simplificada_2027"
    assert res27_com.estrategia_pf_recomendada == "individual_por_operacao"
    assert any("anti-duplicidade" in a.lower() for a in res27_com.alertas)


def test_preco_nfse_volume_vendas_pf_e_operacoes() -> None:
    res_baixo = run_preco_nfse_mei(
        PrecoNfseInput(
            tipo_cliente="pessoa_fisica",
            tipo_operacao="servicos_iss",
            volume_vendas_pf="baixo_esporadico",
        ),
        reference_date=date(2027, 2, 1),
    )
    assert res_baixo.estrategia_pf_recomendada == "dasn_anual"
    assert any("gov.br prata/ouro" in a.lower() for a in res_baixo.alertas)
    assert any("serviço favorito" in a.lower() for a in res_baixo.alertas)

    res_alto = run_preco_nfse_mei(
        PrecoNfseInput(
            tipo_cliente="pessoa_fisica",
            tipo_operacao="comercio_industria_icms",
            volume_vendas_pf="recorrente_alto",
        ),
        reference_date=date(2027, 2, 1),
    )
    assert res_alto.estrategia_pf_recomendada == "consolidada_mensal"
    assert any("trânsito físico" in a.lower() and "correios" in a.lower() for a in res_alto.alertas)
    assert all("sefaz" in o.lower() for o in res_alto.opcoes_pf_2027)

    res_transp = run_preco_nfse_mei(
        PrecoNfseInput(
            tipo_cliente="pessoa_fisica",
            tipo_operacao="transporte_intermunicipal_cargas",
            volume_vendas_pf="nao_informado",
        ),
        reference_date=date(2027, 2, 1),
    )
    assert res_transp.estrategia_pf_recomendada == "dasn_anual"
    assert any("ct-e" in a.lower() and "mdf-e" in a.lower() for a in res_transp.alertas)


def test_preco_nfse_respeita_flags_nf_regras() -> None:
    from mei_br.params import load_params
    from mei_br.rules.preco_nfse import evaluate_preco_nfse_mei

    base_params = load_params(date(2027, 2, 1))
    no_dasn = base_params.model_copy(
        update={
            "nf_regras": base_params.nf_regras.model_copy(update={"permite_dasn_como_nf_pf": False})
        }
    )
    res_no_dasn = evaluate_preco_nfse_mei(
        PrecoNfseInput(tipo_cliente="pessoa_fisica", volume_vendas_pf="baixo_esporadico"),
        no_dasn,
    )
    assert res_no_dasn.estrategia_pf_recomendada == "consolidada_mensal"
    assert len(res_no_dasn.opcoes_pf_2027) == 2
    assert not any(
        "dasn-simei" in a.lower() for a in res_no_dasn.alertas if "regra 2027" in a.lower()
    )

    no_cons = base_params.model_copy(
        update={
            "nf_regras": base_params.nf_regras.model_copy(
                update={"permite_nf_consolidada_mensal_pf": False}
            )
        }
    )
    res_no_cons = evaluate_preco_nfse_mei(
        PrecoNfseInput(tipo_cliente="misto_pf_pj"),
        no_cons,
    )
    assert res_no_cons.estrategia_pf_recomendada == "dasn_anual"
    assert len(res_no_cons.opcoes_pf_2027) == 2
    assert any("sem nota consolidada mensal disponível" in a.lower() for a in res_no_cons.alertas)
    assert not any(
        "emitir a nota fiscal consolidada mensal" in a.lower() for a in res_no_cons.alertas
    )

    only_ind = base_params.model_copy(
        update={
            "nf_regras": base_params.nf_regras.model_copy(
                update={
                    "permite_dasn_como_nf_pf": False,
                    "permite_nf_consolidada_mensal_pf": False,
                }
            )
        }
    )
    res_only_ind = evaluate_preco_nfse_mei(
        PrecoNfseInput(tipo_cliente="pessoa_fisica", volume_vendas_pf="recorrente_alto"),
        only_ind,
    )
    assert res_only_ind.estrategia_pf_recomendada == "individual_por_operacao"
    assert len(res_only_ind.opcoes_pf_2027) == 1
    assert any("apenas via nota individual" in a.lower() for a in res_only_ind.alertas)
    assert not any("dasn-simei como df-e" in a.lower() for a in res_only_ind.alertas)
    assert not any("consolidada mensal" in a.lower() for a in res_only_ind.alertas)

    res_only_ind_sol = evaluate_preco_nfse_mei(
        PrecoNfseInput(
            tipo_cliente="pessoa_fisica",
            cliente_pf_solicitou_nf=True,
        ),
        only_ind,
    )
    assert not any("não some essa venda" in a.lower() for a in res_only_ind_sol.alertas)


def test_preco_nfse_prazos_ano_base_b2b_e_base_legal() -> None:
    res = run_preco_nfse_mei(
        PrecoNfseInput(
            tipo_cliente="misto_pf_pj",
            tipo_operacao="comercio_industria_icms",
            cliente_pf_solicitou_nf=True,
            cliente_pj_regime_regular_ibs_cbs=True,
        ),
        reference_date=date(2027, 2, 1),
    )
    assert any("maio/2027" in o and "entregue em 2028" in o for o in res.opcoes_pf_2027)
    assert any(
        "último dia do próprio mês da operação" in o
        and "NÃO incluir vendas PJ nem PF com nota individual" in o
        for o in res.opcoes_pf_2027
    )
    assert any(
        "mesmo sem pedido pf" in a.lower() and "trânsito físico" in a.lower() for a in res.alertas
    )
    assert any("sem destaque de ibs/cbs" in a.lower() for a in res.alertas)
    assert not any("art. 169" in a.lower() for a in res.alertas)

    passo1 = next(p for p in res.passos_praticos if p.ordem == 1)
    passo2 = next(p for p in res.passos_praticos if p.ordem == 2)
    assert "gov.br Prata/Ouro" in passo1.documentos_sugeridos[0]
    assert "PF que solicitar nota" in passo1.acao
    assert "dia 20 do mês seguinte" in passo2.acao
    assert "último dia do próprio mês da operação" in passo2.acao

    normas = {c.norma: c.dispositivo for c in res.fundamento_legal}
    assert "LC nº 123/2006 (alterada pela LC nº 214/2025)" in normas
    assert normas["LC nº 123/2006 (alterada pela LC nº 214/2025)"] == "Art. 26, § 6º, II"
    assert "LC nº 214/2025" in normas
    assert "Arts. 41, 516 e 517" in normas["LC nº 214/2025"]
    assert "169" not in normas["LC nº 214/2025"]
