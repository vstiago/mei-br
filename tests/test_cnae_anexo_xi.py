"""Testes da Ferramenta 1: Buscador CNAE & Anexo XI + art. 18-B + vedações."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.engine import run_cnae_mei
from mei_br.models import CnaeLookupInput


def test_cnae_exact_code_match_and_art_18b() -> None:
    res = run_cnae_mei(CnaeLookupInput(consulta="4321-5/00"), reference_date=date(2027, 1, 15))
    assert res.total_encontrados >= 1
    top = res.resultados[0]
    assert top.cnae == "4321-5/00"
    assert top.art_18b_inss_20 is True
    assert top.iss is True
    assert top.icms is False
    # 5% * 1744 = 87.20 + 5.00 ISS = 92.20
    assert top.das_inss == Decimal("87.20")
    assert top.das_iss == Decimal("5.00")
    assert top.das_mensal_estimado == Decimal("92.20")
    assert any("art. 18-B" in a for a in res.alertas)


def test_cnae_caminhoneiro_tabela_b() -> None:
    res = run_cnae_mei(CnaeLookupInput(consulta="4930-2/02"), reference_date=date(2026, 11, 1))
    assert res.total_encontrados >= 2
    tabela_b_rows = [r for r in res.resultados if r.tabela == "tabela_b"]
    assert tabela_b_rows
    top = tabela_b_rows[0]
    assert top.teto_anual_aplicavel == Decimal("251600.00")
    # 12% * 1621 = 194.52 + 1.00 ICMS = 195.52
    assert top.das_inss == Decimal("194.52")
    assert top.das_icms == Decimal("1.00")
    assert top.das_mensal_estimado == Decimal("195.52")


def test_cnae_vedada_programador_and_accent_insensitive() -> None:
    res = run_cnae_mei(CnaeLookupInput(consulta="programação de software"))
    assert res.provavel_vedado is True
    assert res.vedadas_relacionadas
    assert "Programador" in res.vedadas_relacionadas[0].termo


def test_cnae_accent_insensitive_search() -> None:
    res1 = run_cnae_mei(CnaeLookupInput(consulta="acougueiro"))
    res2 = run_cnae_mei(CnaeLookupInput(consulta="AÇOUGUEIRO"))
    assert res1.resultados and res2.resultados
    assert res1.resultados[0].cnae == res2.resultados[0].cnae == "4722-9/01"
