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
