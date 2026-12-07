"""Testes da Ferramenta 3: Perdão de Dívidas MEI (LC 238/2026) & Detector Anti-Golpe."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_perdao_dividas_mei
from mei_br.models import PerdaoDividasInput


def test_perdao_ativo_com_pgmei_nao_apurado_e_cronograma_6_meses() -> None:
    res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            situacao_atual_cnpj="mei_ativo",
            era_mei_no_vencimento=True,
            valor_divida_inss_ate_corte=Decimal("3500.00"),
            meses_em_atraso_ate_corte=24,
            possui_icms_no_das=True,
            possui_iss_no_das=True,
            valor_divida_apos_corte=Decimal("180.00"),
            possui_meses_nao_apurados_pgmei=True,
        ),
        reference_date=date(2026, 11, 20),
    )
    assert res.elegivel_remissao is True
    assert res.modalidade_remissao == "automatica_apos_apuracao_pgmei"
    assert res.exige_6_meses_em_dia_2027 is True
    # 24 * (1 + 5) = 144.00
    assert res.valor_residual_icms_iss_nao_perdoado == Decimal("144.00")
    assert res.valor_fora_do_perdao == Decimal("324.00")
    assert len(res.cronograma_6_meses_2027) == 6
    assert [c.data_vencimento.isoformat() for c in res.cronograma_6_meses_2027] == [
        "2027-02-22",
        "2027-03-22",
        "2027-04-20",
        "2027-05-20",
        "2027-06-21",
        "2027-07-20",
    ]
    assert all(c.obrigatorio for c in res.cronograma_6_meses_2027)


def test_perdao_cnpj_baixado_dispensa_regra_6_meses() -> None:
    res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            situacao_atual_cnpj="cnpj_baixado",
            era_mei_no_vencimento=True,
            valor_divida_inss_ate_corte=Decimal("1200.00"),
            possui_acao_judicial_divida=True,
        )
    )
    assert res.elegivel_remissao is True
    assert res.modalidade_remissao == "requer_desistencia_acao_judicial"
    assert res.exige_6_meses_em_dia_2027 is False
    assert all(not c.obrigatorio for c in res.cronograma_6_meses_2027)


def test_perdao_detector_anti_golpe() -> None:
    res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            valor_divida_inss_ate_corte=Decimal("0.00"),
            cobranca_suspeita="taxa_associativa_sindical",
        )
    )
    assert res.elegivel_remissao is False
    assert res.modalidade_remissao == "inelegivel"
    assert res.risco_golpe == "golpe_provavel"
    assert res.alerta_golpe is not None
