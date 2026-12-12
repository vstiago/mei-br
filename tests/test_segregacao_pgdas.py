"""Testes determinísticos da Ferramenta 16: Segregação PGDAS-D e Recuperação 5 Anos."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from mei_br.engine import run_segregacao_pgdas
from mei_br.models import SegregacaoPgdasInput


def test_segregacao_anexo1_monofasico_icms_st_e_recuperacao() -> None:
    res = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_1",
            receita_tributacao_normal_mensal=Decimal("5000.00"),
            receita_monofasico_pis_cofins_mensal=Decimal("2000.00"),
            receita_icms_st_mensal=Decimal("2000.00"),
            receita_monofasico_e_icms_st_mensal=Decimal("1000.00"),
            meses_retroativos_recuperacao=60,
            taxa_honorarios_recuperacao_pct=Decimal("20.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    # Total mensal = 10k, RBT12 = 120k (1ª faixa Anexo I = 4,00%)
    assert res.faixa_simples == 1
    assert res.das_sem_segregacao_mensal == Decimal("400.00")
    assert res.reparticao_pis_cofins_pct == Decimal("15.50")
    assert res.reparticao_icms_iss_pct == Decimal("34.00")

    by_code = {p.codigo: p for p in res.parcelas}
    assert by_code["normal"].economia_mensal == Decimal("0.00")
    assert by_code["monofasico_pis_cofins"].economia_mensal == Decimal("12.40")
    assert by_code["icms_st"].economia_mensal == Decimal("27.20")
    assert by_code["monofasico_e_icms_st"].economia_mensal == Decimal("19.80")

    assert res.economia_mensal == Decimal("59.40")
    assert res.das_com_segregacao_mensal == Decimal("340.60")
    assert res.economia_anual == Decimal("712.80")
    assert res.recuperacao_bruta_retroativa == Decimal("3564.00")
    assert res.honorarios_recuperacao_estimados == Decimal("712.80")
    assert res.recuperacao_liquida_estimada == Decimal("2851.20")
    assert "[CNPJ DA EMPRESA]" in res.minuta_contador


def test_segregacao_anexo3_e_anexo4_iss_retido() -> None:
    res_a3 = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_3",
            receita_tributacao_normal_mensal=Decimal("5000.00"),
            receita_iss_retido_mensal=Decimal("5000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_a3.faixa_simples == 1
    assert res_a3.das_sem_segregacao_mensal == Decimal("600.00")
    # 50% com 33,50% de redução sobre R$ 300,00 = R$ 100,50
    assert res_a3.economia_mensal == Decimal("100.50")
    assert res_a3.das_com_segregacao_mensal == Decimal("499.50")

    res_a4 = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_4",
            receita_iss_retido_mensal=Decimal("10000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_a4.faixa_simples == 1
    assert res_a4.das_sem_segregacao_mensal == Decimal("450.00")
    assert res_a4.reparticao_icms_iss_pct == Decimal("44.50")
    assert res_a4.economia_mensal == Decimal("200.25")
    assert res_a4.das_com_segregacao_mensal == Decimal("249.75")
    assert any("ANEXO IV (CPP FORA DO DAS)" in a for a in res_a4.alertas)


def test_segregacao_sexta_faixa_sublimite_icms_iss_zerado() -> None:
    res = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_1",
            rbt12_atual=Decimal("4000000.00"),
            receita_monofasico_pis_cofins_mensal=Decimal("100000.00"),
            receita_icms_st_mensal=Decimal("100000.00"),
        ),
        reference_date=date(2028, 1, 15),
    )
    assert res.faixa_simples == 6
    assert res.acima_sublimite_iss_icms is True
    assert res.reparticao_pis_cofins_pct == Decimal("34.40")
    assert res.reparticao_icms_iss_pct == Decimal("0.00")
    by_code = {p.codigo: p for p in res.parcelas}
    assert by_code["icms_st"].economia_mensal == Decimal("0.00")
    assert by_code["monofasico_pis_cofins"].economia_mensal > Decimal("0.00")
    assert any("SUBLIMITE ESTADUAL/MUNICIPAL" in a for a in res.alertas)


def test_segregacao_anexo_incompativel_e_receita_zero() -> None:
    res_err_com = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_1",
            receita_iss_retido_mensal=Decimal("10000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_err_com.economia_mensal == Decimal("0.00")
    assert res_err_com.parcelas[0].aplicavel_ao_anexo is False
    assert any("ISS RETIDO EM ANEXO DE COMÉRCIO" in a for a in res_err_com.alertas)

    res_err_serv = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_3",
            receita_monofasico_pis_cofins_mensal=Decimal("10000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res_err_serv.economia_mensal == Decimal("0.00")
    assert res_err_serv.parcelas[0].aplicavel_ao_anexo is False
    assert any("PARCELA INCOMPATÍVEL COM O ANEXO DE SERVIÇOS" in a for a in res_err_serv.alertas)

    with pytest.raises(ValidationError, match="maior que zero"):
        SegregacaoPgdasInput()
