"""Testes unitários e de segurança .gov.br para a Ferramenta 15 (`guia-mei`)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from urllib.parse import urlparse

from mei_br.engine import run_guia_operacao_mei
from mei_br.models import GuiaOperacaoMeiInput, OperacaoGuiaMei

_ALL_OPS: tuple[OperacaoGuiaMei, ...] = (
    "abrir_mei",
    "alterar_mei",
    "migrar_mei_para_me",
    "baixar_mei",
)


def test_guia_quatro_operacoes_gratuitas_e_contador() -> None:
    for op in _ALL_OPS:
        res = run_guia_operacao_mei(
            GuiaOperacaoMeiInput(operacao=op),
            reference_date=date(2027, 1, 15),
        )
        assert res.custo_oficial_portal_brl == Decimal("0.00")
        assert res.requer_contador is (op == "migrar_mei_para_me")
        assert len(res.passos_praticos) >= 3
        assert len(res.retencao_documental) >= 4
        assert any(r.prazo_guarda_anos >= 5 for r in res.retencao_documental)


def test_guia_alerta_golpe_e_empregado_e_dividas() -> None:
    res = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(
            operacao="baixar_mei",
            possui_empregado=True,
            possui_dividas_das=True,
            possui_inscricao_municipal_ou_estadual=True,
            recebeu_cobranca_taxa_abertura_ou_baixa=True,
            valor_taxa_cobrada_brl=Decimal("380.00"),
        ),
        reference_date=date(2027, 1, 15),
    )
    assert res.alerta_golpe_ativo is True
    assert "R$ 380,00" in res.mensagem_antigolpe
    assert "R$ 0,00" in res.mensagem_antigolpe
    assert len(res.retencao_documental) == 5
    alert_text = " ".join(res.alertas)
    assert "CPF" in alert_text
    assert "eSocial" in alert_text
    assert "Municipal/Estadual" in alert_text


def test_all_guia_urls_are_strictly_gov_br() -> None:
    for op in _ALL_OPS:
        for flag in (False, True):
            res = run_guia_operacao_mei(
                GuiaOperacaoMeiInput(
                    operacao=op,
                    possui_empregado=flag,
                    possui_dividas_das=flag,
                    possui_inscricao_municipal_ou_estadual=flag,
                    recebeu_cobranca_taxa_abertura_ou_baixa=flag,
                    valor_taxa_cobrada_brl=Decimal("250.00") if flag else Decimal("0.00"),
                ),
                reference_date=date(2027, 1, 15),
            )
            urls: list[str] = [res.portal_principal_url]
            for passo in res.passos_praticos:
                if passo.url_oficial is not None:
                    urls.append(passo.url_oficial)
            for cit in res.fundamento_legal:
                if cit.url_oficial is not None:
                    urls.append(cit.url_oficial)

            assert len(urls) >= 6
            for url in urls:
                parsed = urlparse(url)
                assert parsed.scheme == "https", f"Esquema nao HTTPS: {url}"
                assert parsed.hostname is not None and parsed.hostname.endswith(".gov.br"), (
                    f"Dominio fora de .gov.br detectado: {url}"
                )
