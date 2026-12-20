"""Testes da Virada 2026->2027 em mei-br (STF, CGSN 196/2026 art. 144-C e NT 009 NFS-e)."""

from __future__ import annotations

from datetime import date

from mei_br.engine import (
    run_calendario_obrigacoes,
    run_guia_operacao_mei,
    run_preco_nfse_mei,
    run_reforma_tributaria_me,
    run_simples_vs_presumido,
    run_validador_xml,
)
from mei_br.models import (
    CalendarioObrigacoesInput,
    GuiaOperacaoMeiInput,
    PrecoNfseInput,
    ReformaTributariaMeInput,
    SimplesVsPresumidoInput,
    ValidadorXmlInput,
)


def test_regime_de_caixa_art_144c_alertas_e_bordas() -> None:
    res_svp_27 = run_simples_vs_presumido(
        SimplesVsPresumidoInput(),
        reference_date=date(2027, 1, 15),
    )
    assert any("144-C" in a and "Regime de Caixa" in a for a in res_svp_27.alertas)

    res_svp_28 = run_simples_vs_presumido(
        SimplesVsPresumidoInput(),
        reference_date=date(2028, 1, 15),
    )
    assert not any("144-C" in a for a in res_svp_28.alertas)

    res_cal_me_27 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(porte_perfil="me_simples", ano_calendario=2027),
        reference_date=date(2027, 1, 15),
    )
    assert any("144-C" in a and "regime de caixa" in a.lower() for a in res_cal_me_27.alertas)

    res_cal_mei_27 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(porte_perfil="mei_geral", ano_calendario=2027),
        reference_date=date(2027, 1, 15),
    )
    assert not any("144-C" in a for a in res_cal_mei_27.alertas)

    res_cal_me_28 = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(porte_perfil="me_simples", ano_calendario=2028),
        reference_date=date(2028, 1, 15),
    )
    assert not any("144-C" in a for a in res_cal_me_28.alertas)


def test_reforma_tributaria_alerta_stf_somente_2027() -> None:
    res_26 = run_reforma_tributaria_me(
        ReformaTributariaMeInput(),
        reference_date=date(2026, 10, 25),
    )
    assert not any("01/03/2027" in a for a in res_26.alertas)

    res_27 = run_reforma_tributaria_me(
        ReformaTributariaMeInput(),
        reference_date=date(2027, 1, 15),
    )
    assert any("01/03/2027" in a and "STF" in a for a in res_27.alertas)

    res_28 = run_reforma_tributaria_me(
        ReformaTributariaMeInput(),
        reference_date=date(2028, 1, 15),
    )
    assert not any("01/03/2027" in a for a in res_28.alertas)


def test_nfse_nt009_orientacoes_validador_guia_e_bordas() -> None:
    res_xml = run_validador_xml(
        ValidadorXmlInput(tipo_documento="nfse_nacional", ano_competencia=2027),
        reference_date=date(2027, 1, 15),
    )
    assert any(
        "NT 009" in p.acao and "31/12/2026" in p.acao and "Cancelar NFS-e" in p.acao
        for p in res_xml.passos_praticos
    )

    res_guia_abrir = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(operacao="abrir_mei"),
        reference_date=date(2027, 1, 15),
    )
    assert any("NT 009" in p.acao for p in res_guia_abrir.passos_praticos)

    res_guia_alterar = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(operacao="alterar_mei"),
        reference_date=date(2027, 1, 15),
    )
    assert any(
        "NT 009" in p.acao and "Cancelar NFS-e" in p.acao for p in res_guia_alterar.passos_praticos
    )

    res_comercio = run_preco_nfse_mei(
        PrecoNfseInput(tipo_operacao="comercio_industria_icms"),
        reference_date=date(2027, 1, 15),
    )
    assert not any("NT 009" in a for a in res_comercio.alertas)
