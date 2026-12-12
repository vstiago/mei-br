"""Testes unitários da Ferramenta 18: Nanoempreendedor (LC 214/2025) x MEI x ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_nanoempreendedor_mei_me
from mei_br.models import NanoempreendedorInput


def test_regra_estrita_menor_que_50_porcento_em_2026_e_2027() -> None:
    exato_2026 = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("40500.00"),
            despesas_comprovadas_anuais=Decimal("0.00"),
        ),
        reference_date=date(2026, 10, 25),
    )
    assert exato_2026.nanoempreendedor_vigente_na_data is False
    assert exato_2026.limite_nanoempreendedor_anual == Decimal("40500.00")
    cen_nano_26 = next(c for c in exato_2026.cenarios if c.enquadramento == "nanoempreendedor_cpf")
    assert cen_nano_26.elegivel is False
    assert any("REGRA ESTRITA (< 50%)" in a for a in exato_2026.alertas)

    abaixo_2027 = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("54999.99"),
            despesas_comprovadas_anuais=Decimal("5000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert abaixo_2027.nanoempreendedor_vigente_na_data is True
    assert abaixo_2027.limite_nanoempreendedor_anual == Decimal("55000.00")
    cen_nano_27 = next(c for c in abaixo_2027.cenarios if c.enquadramento == "nanoempreendedor_cpf")
    assert cen_nano_27.elegivel is True
    assert cen_nano_27.irpf_anual == Decimal("0.00")


def test_app_driver_fator_25_porcento_apenas_no_teto_nano() -> None:
    res = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="motorista_entregador_app",
            receita_bruta_anual=Decimal("120000.00"),
            despesas_comprovadas_anuais=Decimal("36000.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.receita_considerada_nano_anual == Decimal("30000.00")
    assert res.teto_bruto_efetivo_nano_anual == Decimal("220000.00")
    cen_nano = next(c for c in res.cenarios if c.enquadramento == "nanoempreendedor_cpf")
    cen_mei = next(c for c in res.cenarios if c.enquadramento == "mei")
    assert cen_nano.elegivel is True
    assert cen_mei.elegivel is False  # > R$ 110 mil em 2027
    # IRPF incide sobre lucro operacional (84k), nunca aplicando o redutor de 25% de plataformas
    assert cen_nano.irpf_anual > Decimal("0.00")
    assert any("25%" in a and "NÃO se aplica ao IRPF" in a for a in res.alertas)


def test_b2b_regulamentada_inss_e_anexo4_me() -> None:
    b2b = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("42000.00"),
            despesas_comprovadas_anuais=Decimal("0.00"),
            precisa_emitir_nf_pj_b2b=True,
            plano_inss_autonomo="nenhum",
        ),
        reference_date=date(2027, 1, 15),
    )
    cen_nano_b2b = next(c for c in b2b.cenarios if c.enquadramento == "nanoempreendedor_cpf")
    assert cen_nano_b2b.elegivel is False
    assert cen_nano_b2b.cobertura_inss_inclusa is False
    assert b2b.enquadramento_recomendado == "mei"
    assert any("SEM COBERTURA DO INSS" in a for a in b2b.alertas)

    reg = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("90000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
            profissao_regulamentada_ou_socio_pj=True,
            anexo_me="anexo_4",
        ),
        reference_date=date(2027, 1, 15),
    )
    cen_nano_reg = next(c for c in reg.cenarios if c.enquadramento == "nanoempreendedor_cpf")
    cen_mei_reg = next(c for c in reg.cenarios if c.enquadramento == "mei")
    cen_me_reg = next(c for c in reg.cenarios if c.enquadramento == "me_simples")
    assert cen_nano_reg.elegivel is False
    assert cen_mei_reg.elegivel is False
    assert cen_me_reg.elegivel is True
    assert reg.enquadramento_recomendado == "me_simples"
    # ME Anexo IV inclui CPP 20% sobre 1 SM/mês fora do DAS além do DAS anual
    assert cen_me_reg.tributos_pj_anual > Decimal("4050.00")
