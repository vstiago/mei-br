"""Testes da Virada 2026->2027 em mei-br (STF 19/12/2026, CGSN 196/2026 e NT 009 NFS-e)."""

from __future__ import annotations

from datetime import date

from mei_br.engine import (
    run_calendario_obrigacoes,
    run_guia_operacao_mei,
    run_simples_vs_presumido,
    run_validador_xml,
)
from mei_br.models import (
    CalendarioObrigacoesInput,
    GuiaOperacaoMeiInput,
    SimplesVsPresumidoInput,
    ValidadorXmlInput,
)


def test_regime_de_caixa_art_144c_alertas_me() -> None:
    res_svp = run_simples_vs_presumido(
        SimplesVsPresumidoInput(),
        reference_date=date(2027, 1, 15),
    )
    assert any("144-C" in a and "Regime de Caixa" in a for a in res_svp.alertas)

    res_cal = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(porte_perfil="me_simples", ano_calendario=2027),
        reference_date=date(2027, 1, 15),
    )
    assert any("144-C" in a and "regime de caixa" in a.lower() for a in res_cal.alertas)


def test_nfse_nt009_orientacoes_validador_e_guia() -> None:
    res_xml = run_validador_xml(
        ValidadorXmlInput(tipo_documento="nfse_nacional", ano_competencia=2027),
        reference_date=date(2027, 1, 15),
    )
    assert any("NT 009" in p.acao or "07/12/2026" in p.acao for p in res_xml.passos_praticos)

    res_guia = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(operacao="alterar_mei"),
        reference_date=date(2027, 1, 15),
    )
    assert any(
        "NT 009" in p.acao or "07/12/2026" in p.acao or "cancelamento" in p.acao.lower()
        for p in res_guia.passos_praticos
    )
