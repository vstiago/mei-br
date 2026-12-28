"""Testes unitarios da Ferramenta 23: Calendario Fiscal & Trabalhista Personalizado (.ics)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_calendario_obrigacoes
from mei_br.models import CalendarioObrigacoesInput


def test_mei_geral_2027_perdao_det_sem_empregado() -> None:
    res = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            possui_empregado=False,
            atividade_comercio_icms=False,
            atividade_servicos_iss=True,
            possui_perdao_lc238=True,
        ),
        reference_date=date(2027, 1, 15),
    )

    assert res.das_mensal_estimado_mei == Decimal("92.15")
    assert res.multa_minima_declaracao_atraso == Decimal("50.00")
    assert res.total_eventos_mensais == 12
    assert res.ics_nome_arquivo == "calendario-mei-geral-2027.ics"

    by_code = {ev.codigo: ev for ev in res.eventos}
    perdao_codes = [c for c in by_code if c.startswith("das-perdao-lc238-2027-")]
    assert len(perdao_codes) == 6
    assert [by_code[c].data_limite.isoformat() for c in sorted(perdao_codes)] == [
        "2027-02-22",
        "2027-03-22",
        "2027-04-20",
        "2027-05-20",
        "2027-06-21",
        "2027-07-20",
    ]
    assert by_code["dasn-simei-2027"].data_limite == date(2027, 5, 31)
    assert by_code["det-verificacao-sem1-2027"].data_limite == date(2027, 2, 10)
    assert by_code["det-verificacao-sem2-2027"].data_limite == date(2027, 8, 10)
    assert "TRIGGER:-P3D" in res.ics_conteudo
    assert "TRIGGER:-P1D" in res.ics_conteudo


def test_me_simples_2027_full_flags_fgts_antecipacao_vs_das_prorrogacao() -> None:
    res = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="me_simples",
            ano_calendario=2027,
            possui_empregado=True,
            atividade_comercio_icms=True,
            atividade_servicos_iss=True,
            optante_hibrido_ibs_cbs=True,
            vende_para_governo=True,
            sujeito_fator_r=True,
        ),
        reference_date=date(2027, 1, 15),
    )

    assert res.das_mensal_estimado_mei == Decimal("0.00")
    assert res.total_eventos_mensais == 24

    by_code = {ev.codigo: ev for ev in res.eventos}
    # 2027-02-20 is Saturday: DAS prorroga (Mon 2027-02-22), FGTS antecipa (Fri 2027-02-19)
    assert by_code["pgdas-das-me-2027-02"].data_limite == date(2027, 2, 22)
    assert by_code["esocial-fgts-dctfweb-me-2027-02"].data_limite == date(2027, 2, 19)
    assert by_code["defis-me-2027"].data_limite == date(2027, 3, 31)
    assert by_code["informes-rendimentos-me-2027"].data_limite == date(2027, 2, 26)
    assert by_code["decimo-terceiro-1p-2027"].data_limite == date(2027, 11, 30)
    assert by_code["decimo-terceiro-2p-2027"].data_limite == date(2027, 12, 20)
    assert by_code["janela-ibs-cbs-marco-2027"].data_limite == date(2027, 3, 31)
    assert by_code["janela-ibs-cbs-setembro-2027"].data_limite == date(2027, 9, 30)
    assert len([c for c in by_code if c.startswith("fator-r-revisao-")]) == 4
    assert len([c for c in by_code if c.startswith("governo-cnd-sicaf-")]) == 4


def test_bissexto_2028_e_precheck_2026_e_ics_sem_alarme() -> None:
    res_2028 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="me_simples",
            ano_calendario=2028,
            dias_antecedencia_alerta=0,
            incluir_alerta_vespera=False,
        ),
        reference_date=date(2028, 1, 15),
    )
    by_2028 = {ev.codigo: ev for ev in res_2028.eventos}
    assert by_2028["informes-rendimentos-me-2028"].data_limite == date(2028, 2, 29)
    assert "BEGIN:VALARM" not in res_2028.ics_conteudo

    res_2026 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2026,
            possui_perdao_lc238=True,
        ),
        reference_date=date(2026, 10, 25),
    )
    by_2026 = {ev.codigo: ev for ev in res_2026.eventos}
    assert "perdao-lc238-precheck-2026" in by_2026
    assert by_2026["perdao-lc238-precheck-2026"].data_limite == date(2026, 12, 18)


def test_rfc5545_ics_estrutura_e_checklists_det_nfse() -> None:
    res = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_caminhoneiro",
            ano_calendario=2027,
            possui_empregado=True,
            atividade_comercio_icms=True,
            atividade_servicos_iss=True,
        ),
        reference_date=date(2027, 1, 15),
    )

    assert "\r\n" in res.ics_conteudo
    assert res.ics_conteudo.startswith("BEGIN:VCALENDAR\r\n")
    assert res.ics_conteudo.endswith("END:VCALENDAR\r\n")
    assert res.ics_conteudo.count("BEGIN:VEVENT") == res.total_eventos
    assert res.ics_conteudo.count("END:VEVENT") == res.total_eventos

    uids = [line for line in res.ics_conteudo.split("\r\n") if line.startswith("UID:")]
    assert len(uids) == len(set(uids)) == res.total_eventos

    dates = [ev.data_limite for ev in res.eventos]
    assert dates == sorted(dates)

    assert len(res.checklist_det) == 4
    assert len(res.checklist_nfse_nacional) == 4


def test_consolidada_mensal_2027_default_26_e_custom_28_rfc5545() -> None:
    res_def = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            atividade_servicos_iss=True,
            estrategia_nf_pf_2027="consolidada_mensal",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_def.total_eventos_mensais == 24
    by_code = {ev.codigo: ev for ev in res_def.eventos}
    cons_codes = sorted(c for c in by_code if c.startswith("nf-consolidada-pf-2027-"))
    assert len(cons_codes) == 12
    assert by_code["nf-consolidada-pf-2027-01"].competencia == "2027-01"
    assert by_code["nf-consolidada-pf-2027-02"].data_limite == date(2027, 2, 26)
    assert by_code["nf-consolidada-pf-2027-06"].data_limite == date(2027, 6, 25)
    assert by_code["nf-consolidada-pf-2027-01"].categoria == "reforma_nfse"
    assert by_code["nf-consolidada-pf-2027-01"].criticidade == "alta"
    assert "ultimo dia do proprio mes da operacao" in by_code["nf-consolidada-pf-2027-01"].descricao
    assert "NAO incluir/duplicar vendas PJ" in by_code["nf-consolidada-pf-2027-01"].descricao
    assert "\r\n" in res_def.ics_conteudo
    uids = [line for line in res_def.ics_conteudo.split("\r\n") if line.startswith("UID:")]
    assert len(uids) == len(set(uids)) == res_def.total_eventos

    res_28 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            atividade_comercio_icms=True,
            atividade_servicos_iss=True,
            estrategia_nf_pf_2027="consolidada_mensal",
            dia_fechamento_nf_consolidada=28,
        ),
        reference_date=date(2027, 1, 15),
    )
    by_28 = {ev.codigo: ev for ev in res_28.eventos}
    # 2027-02-28 is Sunday -> rolls back to Fri 2027-02-26
    assert by_28["nf-consolidada-pf-2027-02"].data_limite == date(2027, 2, 26)
    # 2027-03-28 is Sunday -> rolls back to Fri 2027-03-26
    assert by_28["nf-consolidada-pf-2027-03"].data_limite == date(2027, 3, 26)
    assert "transito fisico" in by_28["nf-consolidada-pf-2027-01"].descricao
    assert any("LC no 123/2006 art. 26 par. 6 II" in c.norma for c in res_28.fundamento_legal)


def test_consolidada_nao_aplica_em_2026_ou_me_simples() -> None:
    res_2026 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2026,
            estrategia_nf_pf_2027="consolidada_mensal",
        ),
        reference_date=date(2026, 10, 25),
    )
    assert res_2026.total_eventos_mensais == 12
    assert not any(ev.codigo.startswith("nf-consolidada-pf-") for ev in res_2026.eventos)

    res_me = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="me_simples",
            ano_calendario=2027,
            estrategia_nf_pf_2027="consolidada_mensal",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_me.total_eventos_mensais == 12
    assert not any(ev.codigo.startswith("nf-consolidada-pf-") for ev in res_me.eventos)


def test_dasn_anual_2027_vs_2028_e_individual_por_operacao() -> None:
    res_2027 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            atividade_comercio_icms=True,
            estrategia_nf_pf_2027="dasn_anual",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_2027.total_eventos_mensais == 12
    by_27 = {ev.codigo: ev for ev in res_2027.eventos}
    # comp_y == 2026 (2026-12) must NOT carry 2027+ PF DF-e suffix; 2027-01 onwards must!
    assert "PF s/ NF individual" not in by_27["das-mei-2027-01"].descricao
    assert "PF s/ NF individual" in by_27["das-mei-2027-02"].descricao
    assert "transito fisico" in by_27["das-mei-2027-02"].descricao
    assert "CGSN 195/2026" not in by_27["dasn-simei-2027"].descricao
    assert any("maio/2027 refere-se ao ano-base 2026" in a for a in res_2027.alertas)

    res_2028 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2028,
            estrategia_nf_pf_2027="dasn_anual",
        ),
        reference_date=date(2028, 1, 15),
    )
    by_28 = {ev.codigo: ev for ev in res_2028.eventos}
    assert "CGSN 195/2026" in by_28["dasn-simei-2028"].descricao
    assert "ano-base 2027" in by_28["dasn-simei-2028"].descricao
    assert "106-c" in by_28["dasn-simei-2028"].base_legal.lower()
    assert "195/2026" in by_28["dasn-simei-2028"].base_legal

    res_ind = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            estrategia_nf_pf_2027="individual_por_operacao",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_ind.total_eventos_mensais == 12
    by_ind = {ev.codigo: ev for ev in res_ind.eventos}
    assert "sem consolidacao mensal" in by_ind["nfse-padrao-nacional-check-2027"].descricao
    assert any("INDIVIDUAL POR OPERACAO" in a for a in res_ind.alertas)

    assert len(res_2027.checklist_nfse_nacional) == 4
    chk_by_code = {it.codigo: it for it in res_2027.checklist_nfse_nacional}
    assert "opSimpNac=2 (MEI)" in chk_by_code["nfse-credenciamento"].acao_pratica
    assert "NT 009" in chk_by_code["nfse-credenciamento"].acao_pratica
    assert "ano-base 2027 entregue em 2028+" in chk_by_code["nfse-regra-pf-2027"].prazo_referencia
    assert "solicitar nota individual" in chk_by_code["nfse-regra-pf-2027"].acao_pratica
    assert "transito fisico" in chk_by_code["nfse-comercio-nfe-nfce"].acao_pratica


def test_review_edge_cases_dia1_bissexto_opsimpnac_caminhoneiro_36_mensais() -> None:
    # 2028-01-01 is Saturday -> rolls FORWARD to Mon 2028-01-03 (never 2027-12-31)
    # 2028-02-26 is Saturday (leap year) -> rolls back to Fri 2028-02-25
    res_dia1 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2028,
            estrategia_nf_pf_2027="consolidada_mensal",
            dia_fechamento_nf_consolidada=1,
        ),
        reference_date=date(2028, 1, 15),
    )
    by_dia1 = {ev.codigo: ev for ev in res_dia1.eventos}
    assert by_dia1["nf-consolidada-pf-2028-01"].data_limite == date(2028, 1, 3)

    res_biss = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2028,
            estrategia_nf_pf_2027="consolidada_mensal",
        ),
        reference_date=date(2028, 1, 15),
    )
    by_biss = {ev.codigo: ev for ev in res_biss.eventos}
    assert by_biss["nf-consolidada-pf-2028-02"].data_limite == date(2028, 2, 25)

    res_me = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="me_simples",
            ano_calendario=2027,
            atividade_servicos_iss=True,
        ),
        reference_date=date(2027, 1, 15),
    )
    me_chk = {it.codigo: it for it in res_me.checklist_nfse_nacional}
    assert "opSimpNac=3 (ME/EPP Simples Nacional)" in me_chk["nfse-credenciamento"].acao_pratica
    assert "opSimpNac=2" not in me_chk["nfse-credenciamento"].acao_pratica

    res_cam = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_caminhoneiro",
            ano_calendario=2027,
            possui_empregado=True,
            atividade_comercio_icms=True,
            atividade_servicos_iss=False,
            estrategia_nf_pf_2027="consolidada_mensal",
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_cam.total_eventos_mensais == 36
    by_cam = {ev.codigo: ev for ev in res_cam.eventos}
    assert (
        by_cam["nf-consolidada-pf-2027-01"].url_oficial
        == "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor"
    )
