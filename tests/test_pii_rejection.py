"""Testes da política estrita zero-PII em todos os modelos de entrada."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from mei_br.models import (
    CalendarioObrigacoesInput,
    CapitalGiroSplitInput,
    CnaeLookupInput,
    ComprasPublicasInput,
    ConflitosMeiInput,
    CreditoOficialInput,
    DesenquadramentoInput,
    ExportacaoProdutosInput,
    ExportacaoServicosInput,
    FatorRInput,
    FuncionarioMeiInput,
    GuiaOperacaoMeiInput,
    ImportacaoProdutosInput,
    IrpfMeiInput,
    ItemXmlNfeResumo,
    NanoempreendedorInput,
    ParcelamentoDividasInput,
    PerdaoDividasInput,
    PncpBuscaInput,
    PrecoNfseInput,
    PrevidenciaMeiInput,
    RaioXInput,
    ReformaTributariaMeInput,
    RescisaoEquipeInput,
    RetiradaSociosMeInput,
    SegregacaoPgdasInput,
    SimplesVsPresumidoInput,
    UnitEconomicsDifalInput,
    ValidadorXmlInput,
)


@pytest.mark.parametrize(
    "pii_key,pii_value",
    [
        ("cnpj", "12345678000195"),
        ("cpf", "12345678900"),
        ("razao_social", "Empresa Exemplo MEI"),
        ("nome_fantasia", "Oficina do João"),
        ("nome", "Maria Silva"),
        ("email", "contato@exemplo.com.br"),
        ("telefone", "11999990000"),
        ("endereco", "Rua das Flores, 100"),
        ("cep", "01001-000"),
        ("chave_pix", "chave@pix.com.br"),
        ("chave_nfe", "35261212345678000195550010000000011000000011"),
        ("codigo_acesso_simples", "123456"),
        ("esocial_codigo", "999999"),
        ("senha", "segredo123"),
    ],
)
def test_all_models_reject_forbidden_pii_keys(pii_key: str, pii_value: str) -> None:
    payloads: list[tuple[type[object], dict[str, object]]] = [
        (CnaeLookupInput, {"consulta": "eletricista", pii_key: pii_value}),
        (DesenquadramentoInput, {"faturamento_acumulado_ano": "50000", pii_key: pii_value}),
        (PerdaoDividasInput, {"valor_divida_inss_ate_corte": "1000", pii_key: pii_value}),
        (FuncionarioMeiInput, {"quantidade_empregados": 1, pii_key: pii_value}),
        (PrecoNfseInput, {"custo_direto_unitario": "50", pii_key: pii_value}),
        (ComprasPublicasInput, {"valor_estimado_item_ou_contrato": "10000", pii_key: pii_value}),
        (IrpfMeiInput, {"receita_bruta_anual": "80000", pii_key: pii_value}),
        (FatorRInput, {"faturamento_mensal": "15000", pii_key: pii_value}),
        (PrevidenciaMeiInput, {"contribuicoes_em_dia_total": 12, pii_key: pii_value}),
        (ReformaTributariaMeInput, {"faturamento_mensal": "30000", pii_key: pii_value}),
        (ExportacaoServicosInput, {"valor_mensal_moeda_estrangeira": "3000", pii_key: pii_value}),
        (ConflitosMeiInput, {"possui_emprego_clt": True, pii_key: pii_value}),
        (CreditoOficialInput, {"faturamento_anual_declarado": "80000", pii_key: pii_value}),
        (GuiaOperacaoMeiInput, {"operacao": "baixar_mei", pii_key: pii_value}),
        (SegregacaoPgdasInput, {"receita_tributacao_normal_mensal": "10000", pii_key: pii_value}),
        (SimplesVsPresumidoInput, {"faturamento_mensal": "30000", pii_key: pii_value}),
        (NanoempreendedorInput, {"receita_bruta_anual": "42000", pii_key: pii_value}),
        (RetiradaSociosMeInput, {"faturamento_mensal": "35000", pii_key: pii_value}),
        (ParcelamentoDividasInput, {"valor_principal_das": "18000", pii_key: pii_value}),
        (UnitEconomicsDifalInput, {"preco_venda_unitario": "100", pii_key: pii_value}),
        (RescisaoEquipeInput, {"salario_mensal_empregado": "2200", pii_key: pii_value}),
        (CalendarioObrigacoesInput, {"ano_calendario": 2027, pii_key: pii_value}),
        (CapitalGiroSplitInput, {"faturamento_mensal": "40000", pii_key: pii_value}),
        (ItemXmlNfeResumo, {"ncm": "61091000", pii_key: pii_value}),
        (ValidadorXmlInput, {"tipo_documento": "nfe", pii_key: pii_value}),
        (ImportacaoProdutosInput, {"ncm_consulta": "85171300", pii_key: pii_value}),
        (ExportacaoProdutosInput, {"ncm_consulta": "09012100", pii_key: pii_value}),
        (RaioXInput, {"faturamento_12m": "95000", pii_key: pii_value}),
        (PncpBuscaInput, {"uf": "SP", "consulta": "eletricista", pii_key: pii_value}),
    ]
    for model_cls, data in payloads:
        with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
            model_cls.model_validate(data)  # type: ignore[attr-defined]


def test_unit_economics_rejects_nome_inside_canais() -> None:
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        UnitEconomicsDifalInput.model_validate(
            {
                "preco_venda_unitario": "100",
                "canais": [{"codigo": "personalizado", "nome": "Loja Propria"}],
            }
        )


@pytest.mark.parametrize(
    "embedded_pii",
    [
        "12.345.678/0001-95",
        "123.456.789-00",
        "123 456 789 00",
        "12345678000195",
        "11998765432",
        "(11) 99876-5432",
        "+55 11 99876-5432",
        "123.45678.90-1",
        "01001-000",
        "35261212345678000195550010000000011000000011",
        "550e8400-e29b-41d4-a716-446655440000",
        "dono@empresa.com.br",
    ],
)
def test_string_value_rejects_embedded_cpf_cnpj_email(embedded_pii: str) -> None:
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        CnaeLookupInput.model_validate({"consulta": f"buscar {embedded_pii}"})
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        RaioXInput.model_validate({"consulta_cnae_ou_ocupacao": f"buscar {embedded_pii}"})
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        PncpBuscaInput.model_validate({"uf": "SP", "cnae_ou_ocupacao": f"buscar {embedded_pii}"})


def test_extra_forbid_rejects_unknown_fields() -> None:
    with pytest.raises(ValidationError):
        DesenquadramentoInput.model_validate(
            {"faturamento_acumulado_ano": "10000", "campo_desconhecido": "valor"}
        )


@pytest.mark.parametrize(
    "safe_text",
    [
        "4321-5/00",
        "22021000",
        "115022000",
        "2027-01-15",
        "programador",
    ],
)
def test_cnae_format_is_not_falsely_flagged_as_pii(safe_text: str) -> None:
    model = CnaeLookupInput.model_validate({"consulta": safe_text})
    assert model.consulta == safe_text


def test_preco_nfse_rejects_invalid_enum_and_extra_fields() -> None:
    with pytest.raises(ValidationError):
        PrecoNfseInput.model_validate({"tipo_cliente": "cliente_12345678900"})
    with pytest.raises(ValidationError):
        PrecoNfseInput.model_validate({"volume_vendas_pf": "muito_alto"})
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        PrecoNfseInput.model_validate(
            {"tipo_cliente": "misto_pf_pj", "cpf_comprador": "12345678900"}
        )


def test_calendario_rejects_invalid_estrategia_and_dia_fechamento() -> None:
    with pytest.raises(ValidationError):
        CalendarioObrigacoesInput.model_validate({"estrategia_nf_pf_2027": "invalida"})
    with pytest.raises(ValidationError):
        CalendarioObrigacoesInput.model_validate({"dia_fechamento_nf_consolidada": 0})
    with pytest.raises(ValidationError):
        CalendarioObrigacoesInput.model_validate({"dia_fechamento_nf_consolidada": 29})
    with pytest.raises(ValidationError, match=r"(?i)zero-pii"):
        CalendarioObrigacoesInput.model_validate(
            {"estrategia_nf_pf_2027": "consolidada_mensal", "cnpj": "12345678000195"}
        )


def test_allowed_business_keys_still_reject_embedded_pii() -> None:
    from ecobr_core.zero_pii import scan_payload_zero_pii

    from mei_br.core.zero_pii import _MEI_ALLOWED_BUSINESS_KEYS, MEI_ZERO_PII_POLICY

    assert len(_MEI_ALLOWED_BUSINESS_KEYS) == 5
    for key in sorted(_MEI_ALLOWED_BUSINESS_KEYS):
        for pii in ("123.456.789-01", "12.345.678/0001-95"):
            with pytest.raises(ValueError, match=r"(?i)zero-pii") as exc_info:
                scan_payload_zero_pii({key: f"valor {pii}"}, policy=MEI_ZERO_PII_POLICY)
            assert pii not in str(exc_info.value)
