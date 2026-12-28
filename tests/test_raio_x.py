"""Testes unitarios da Ferramenta 26: Raio-X Completo MEI/ME (orquestrador de 14 modulos)."""

from __future__ import annotations

import base64
import json
from datetime import date
from decimal import Decimal

import pytest

from mei_br.core.zero_pii import detect_pii_in_string
from mei_br.engine import run_raio_x
from mei_br.models import PrecoNfseInput, RaioXInput, RaioXResult
from mei_br.params import load_anexo_xi_catalog, load_params
from mei_br.rules.raio_x import (
    _build_context,
    _run_modulo_calendario,
    _run_modulo_cnae,
    _run_modulo_desenquadramento,
    _run_modulo_empregados_mei,
    _run_modulo_fator_r,
    _run_modulo_parcelamento,
)


def _decode_fragment(frag: str) -> dict[str, object]:
    assert frag.startswith("#s=")
    b64 = frag[3:]
    padded = b64 + ("=" * ((4 - (len(b64) % 4)) % 4))
    raw = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
    parsed = json.loads(raw)
    assert isinstance(parsed, dict)
    assert set(parsed.keys()) == {"t", "d", "f"}
    assert detect_pii_in_string(raw) is None
    return parsed


def _assert_all_fragments_valid_and_zero_pii(res: RaioXResult) -> None:
    for item in [*res.top_3_riscos, *res.top_3_economias, *res.todos_riscos, *res.todas_economias]:
        _decode_fragment(item.deep_link_fragment)
    for mod in res.modulos:
        if mod.deep_link_fragment:
            decoded = _decode_fragment(mod.deep_link_fragment)
            assert decoded["t"] == mod.tool_id
    assert detect_pii_in_string(res.minuta_dossie_contador) is None


def test_raio_x_mei_regular_saudavel_e_links_decodificaveis() -> None:
    inp = RaioXInput(
        enquadramento="mei_geral",
        atividade_principal="servicos_anexo_3",
        consulta_cnae_ou_ocupacao="eletricista",
        faturamento_12m=Decimal("60000.00"),
        despesas_operacionais_anuais=Decimal("8000.00"),
        contribuicoes_inss_em_dia_total=36,
    )
    res = run_raio_x(inp, reference_date=date(2027, 1, 15))
    assert res.saude_geral == "saudavel"
    assert res.score_saude_fiscal >= 85
    assert res.total_modulos_executados >= 6
    assert len(res.modulos) == res.total_modulos_executados
    risk_codes = {r.codigo for r in res.todos_riscos}
    assert "RISCO_ART_18B_INSS_20" in risk_codes
    assert "RISCO_CNAE_VEDADO_MEI" not in risk_codes
    _assert_all_fragments_valid_and_zero_pii(res)


def test_raio_x_mei_critico_estouro_compras_irpf_clt_inss() -> None:
    inp = RaioXInput(
        enquadramento="mei_geral",
        atividade_principal="comercio",
        consulta_cnae_ou_ocupacao="eletricista",
        faturamento_12m=Decimal("138000.00"),
        compras_mercadorias_ano=Decimal("116000.00"),
        despesas_operacionais_anuais=Decimal("10000.00"),
        possui_escrituracao_contabil=False,
        possui_emprego_clt=True,
        salario_bruto_clt_mensal=Decimal("4000.00"),
        demitido_sem_justa_causa_ou_pedindo_seguro=True,
        contribuicoes_inss_em_dia_total=6,
        meses_sem_contribuir_recentes=14,
        valor_divida_das_atraso=Decimal("4500.00"),
        meses_das_atrasados_ou_perdoados_lc238=10,
    )
    res = run_raio_x(inp, reference_date=date(2026, 10, 25))
    assert res.saude_geral == "critico"
    assert res.score_saude_fiscal <= 30
    assert len(res.top_3_riscos) == 3

    sev_rank = {"critico": 4, "alto": 3, "moderado": 2, "baixo": 1}
    ranks = [(sev_rank[r.severidade], r.impacto_financeiro_anual_brl) for r in res.top_3_riscos]
    assert ranks == sorted(ranks, reverse=True)
    codigos = {r.codigo for r in res.todos_riscos}
    assert "RISCO_DESENQUADRAMENTO_RETROATIVO" in codigos
    assert "RISCO_TRAVA_80_COMPRAS" in codigos
    assert "RISCO_SEGURO_DESEMPREGO_BOLSA" in codigos
    assert "RISCO_PERDA_QUALIDADE_SEGURADO_INSS" in codigos
    assert res.risco_financeiro_anual_top3 > Decimal("0.00")
    _assert_all_fragments_valid_and_zero_pii(res)


def test_raio_x_me_anexo_v_economias_fator_r_pgdas_reforma_exportacao() -> None:
    inp = RaioXInput(
        enquadramento="me_simples",
        atividade_principal="servicos_anexo_5_fator_r",
        faturamento_12m=Decimal("360000.00"),
        despesas_operacionais_anuais=Decimal("90000.00"),
        pro_labore_mensal=Decimal("1621.00"),
        folha_empregados_mensal=Decimal("3000.00"),
        quantidade_empregados=1,
        pct_vendas_b2b=Decimal("85.00"),
        pct_receita_st_monofasico_ou_iss_retido=Decimal("35.00"),
        recebeu_termo_exclusao=True,
        valor_divida_das_atraso=Decimal("24000.00"),
        exporta_servicos=True,
        vende_para_governo=True,
    )
    res = run_raio_x(inp, reference_date=date(2027, 1, 15))
    assert len(res.top_3_economias) == 3
    assert res.economia_potencial_anual_top3 > Decimal("0.00")
    econ_codes = {e.codigo for e in res.todas_economias}
    assert "ECON_FATOR_R_ANEXO_III" in econ_codes
    assert "ECON_SEGREGACAO_PGDAS" in econ_codes
    assert "ECON_EXPORTACAO_ISENCAO_DAS" in econ_codes
    assert "RISCO_TERMO_EXCLUSAO_SIMPLES" in {r.codigo for r in res.todos_riscos}
    _assert_all_fragments_valid_and_zero_pii(res)


@pytest.mark.parametrize(
    ("ref_date", "expected_risk"),
    [
        (date(2026, 10, 25), True),
        (date(2027, 1, 15), False),
    ],
)
def test_raio_x_limite_empregados_2026_vs_2027_e_cnae_vedado(
    ref_date: date,
    expected_risk: bool,
) -> None:
    inp = RaioXInput(
        enquadramento="mei_geral",
        atividade_principal="servicos_anexo_3",
        consulta_cnae_ou_ocupacao="programador",
        faturamento_12m=Decimal("70000.00"),
        quantidade_empregados=2,
        folha_empregados_mensal=Decimal("3400.00"),
    )
    res = run_raio_x(inp, reference_date=ref_date)
    risk_codes = {r.codigo for r in res.todos_riscos}
    assert "RISCO_CNAE_VEDADO_MEI" in risk_codes
    assert ("RISCO_MEI_LIMITE_EMPREGADOS" in risk_codes) is expected_risk
    _assert_all_fragments_valid_and_zero_pii(res)


def test_raio_x_modulos_isolados_diretos() -> None:
    params = load_params(date(2027, 1, 15))
    catalog = load_anexo_xi_catalog()

    ctx_mei = _build_context(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="comercio",
            consulta_cnae_ou_ocupacao="programador",
            faturamento_12m=Decimal("135000.00"),
            compras_mercadorias_ano=Decimal("115000.00"),
            quantidade_empregados=2,
            valor_divida_das_atraso=Decimal("6000.00"),
        ),
        params,
        catalog,
        date(2027, 1, 15),
    )
    assert _run_modulo_cnae(ctx_mei) is not None
    assert _run_modulo_desenquadramento(ctx_mei) is not None
    assert ctx_mei.desenq_res is not None
    assert ctx_mei.me_ou_estouro() is True
    _run_modulo_empregados_mei(ctx_mei)
    assert _run_modulo_fator_r(ctx_mei) is None
    assert _run_modulo_parcelamento(ctx_mei) is not None
    cal_res = _run_modulo_calendario(ctx_mei)
    assert cal_res.total_eventos > 0
    assert [m.tool_id for m in ctx_mei.modulos] == [
        "cnae",
        "desenquadramento",
        "parcelamento-dividas",
        "calendario-obrigacoes",
    ]
    assert "RISCO_CNAE_VEDADO_MEI" in {r.codigo for r in ctx_mei.riscos}
    assert "RISCO_TRAVA_80_COMPRAS" in {r.codigo for r in ctx_mei.riscos}

    ctx_me = _build_context(
        RaioXInput(
            enquadramento="me_simples",
            atividade_principal="servicos_anexo_5_fator_r",
            faturamento_12m=Decimal("240000.00"),
            pro_labore_mensal=Decimal("1800.00"),
        ),
        params,
        catalog,
        date(2027, 1, 15),
    )
    assert _run_modulo_cnae(ctx_me) is None
    assert _run_modulo_desenquadramento(ctx_me) is None
    fr_res = _run_modulo_fator_r(ctx_me)
    assert fr_res is not None
    assert any(e.codigo == "ECON_FATOR_R_ANEXO_III" for e in ctx_me.economias)


def test_raio_x_nf_pf_2027_alerta_deeplink_e_guardrails() -> None:
    # 1) MEI 2027+, pct_vendas_b2b == 0 -> alerta + passo preco-nfse pessoa_fisica
    res_pf = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="servicos_anexo_3",
            faturamento_12m=Decimal("60000.00"),
            pct_vendas_b2b=Decimal("0.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("NF Pessoa Física 2027+" in a and "106-C" in a for a in res_pf.alertas)
    assert any("manuais e notas técnicas operacionais" in a for a in res_pf.alertas)
    assert len(res_pf.passos_praticos) <= 10
    pf_steps = [s for s in res_pf.passos_praticos if "Roteador Preço & NF" in s.canal]
    assert len(pf_steps) == 1
    assert pf_steps[0].url_oficial is not None
    frag = pf_steps[0].url_oficial.split("#s=", 1)[1]
    decoded = _decode_fragment(f"#s={frag}")
    assert decoded["t"] == "preco-nfse"
    assert decoded["f"] == {
        "categoria_mei": "servicos",
        "tipo_operacao": "servicos_iss",
        "tipo_cliente": "pessoa_fisica",
    }

    # 2) Invariante: score, riscos e contagem de modulos identicos com b2b=0 vs b2b=100
    res_b2b = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="servicos_anexo_3",
            faturamento_12m=Decimal("60000.00"),
            pct_vendas_b2b=Decimal("100.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_pf.score_saude_fiscal == res_b2b.score_saude_fiscal
    assert res_pf.todos_riscos == res_b2b.todos_riscos
    assert res_pf.total_riscos_identificados == res_b2b.total_riscos_identificados
    assert res_pf.total_modulos_executados == res_b2b.total_modulos_executados
    assert not any("NF Pessoa Física 2027+" in a for a in res_b2b.alertas)
    assert not any("Roteador Preço & NF" in s.canal for s in res_b2b.passos_praticos)

    # 3) MEI 2027+, 0 < pct_vendas_b2b < 100, comercio -> misto_pf_pj + comercio_industria_icms
    res_misto = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="comercio",
            faturamento_12m=Decimal("60000.00"),
            pct_vendas_b2b=Decimal("50.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("trânsito físico" in a for a in res_misto.alertas)
    misto_step = next(s for s in res_misto.passos_praticos if "Roteador Preço & NF" in s.canal)
    assert misto_step.url_oficial is not None
    decoded_m = _decode_fragment("#s=" + misto_step.url_oficial.split("#s=", 1)[1])
    assert decoded_m["f"] == {
        "categoria_mei": "comercio_industria",
        "tipo_operacao": "comercio_industria_icms",
        "tipo_cliente": "misto_pf_pj",
    }

    # 4) Caminhoneiro -> caminhoneiro_icms + transporte_intermunicipal_cargas
    res_cam = run_raio_x(
        RaioXInput(
            enquadramento="mei_caminhoneiro",
            atividade_principal="transporte_cargas",
            faturamento_12m=Decimal("120000.00"),
            pct_vendas_b2b=Decimal("40.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("CT-e/MDF-e/NFA-e" in a for a in res_cam.alertas)
    cam_step = next(s for s in res_cam.passos_praticos if "Roteador Preço & NF" in s.canal)
    assert cam_step.url_oficial is not None
    decoded_c = _decode_fragment("#s=" + cam_step.url_oficial.split("#s=", 1)[1])
    assert decoded_c["f"] == {
        "categoria_mei": "caminhoneiro_icms",
        "tipo_operacao": "transporte_intermunicipal_cargas",
        "tipo_cliente": "misto_pf_pj",
    }
    assert decoded_c["d"] == res_cam.data_referencia_utilizada
    PrecoNfseInput.model_validate(decoded_c["f"])

    # 4b) Caminhoneiro + transporte_passageiros -> caminhoneiro_iss + servicos_iss
    res_cam_pass = run_raio_x(
        RaioXInput(
            enquadramento="mei_caminhoneiro",
            atividade_principal="transporte_passageiros",
            faturamento_12m=Decimal("120000.00"),
            pct_vendas_b2b=Decimal("20.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert any("CT-e OS" in a for a in res_cam_pass.alertas)
    cp_step = next(s for s in res_cam_pass.passos_praticos if "Roteador Preço & NF" in s.canal)
    assert cp_step.url_oficial is not None
    decoded_cp = _decode_fragment("#s=" + cp_step.url_oficial.split("#s=", 1)[1])
    assert decoded_cp["d"] == res_cam_pass.data_referencia_utilizada
    assert decoded_cp["f"] == {
        "categoria_mei": "caminhoneiro_iss",
        "tipo_operacao": "servicos_iss",
        "tipo_cliente": "misto_pf_pj",
    }
    PrecoNfseInput.model_validate(decoded_cp["f"])

    # 4c) 2028 + industria + saturacao do teto de 10 passos + ordem sequencial
    res_2028 = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="industria",
            consulta_cnae_ou_ocupacao="programador",
            faturamento_12m=Decimal("135000.00"),
            compras_mercadorias_ano=Decimal("115000.00"),
            quantidade_empregados=3,
            folha_empregados_mensal=Decimal("5100.00"),
            valor_divida_das_atraso=Decimal("6000.00"),
            recebe_bolsa_familia=True,
            pct_vendas_b2b=Decimal("0.00"),
        ),
        reference_date=date(2028, 1, 15),
    )
    assert any("Correios/transportadora" in a for a in res_2028.alertas)
    assert len(res_2028.passos_praticos) == 10
    assert [s.ordem for s in res_2028.passos_praticos] == list(
        range(1, len(res_2028.passos_praticos) + 1)
    )
    assert [s.ordem for s in res_pf.passos_praticos] == list(
        range(1, len(res_pf.passos_praticos) + 1)
    )

    # 5) Guardrails: 2026 e me_simples NAO disparam
    res_2026 = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="comercio",
            faturamento_12m=Decimal("60000.00"),
            pct_vendas_b2b=Decimal("0.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert not any("NF Pessoa Física 2027+" in a for a in res_2026.alertas)
    assert not any("Roteador Preço & NF" in s.canal for s in res_2026.passos_praticos)

    res_me = run_raio_x(
        RaioXInput(
            enquadramento="me_simples",
            atividade_principal="servicos_anexo_3",
            faturamento_12m=Decimal("240000.00"),
            pct_vendas_b2b=Decimal("0.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert not any("NF Pessoa Física 2027+" in a for a in res_me.alertas)
    assert not any("Roteador Preço & NF" in s.canal for s in res_me.passos_praticos)
