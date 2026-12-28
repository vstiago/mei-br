"""Utilitários compartilhados e tabelas de opções tipadas da CLI `mei-br`."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

import click

from mei_br.models import (
    AnexoSimplesMe,
    AnexoSimplesTodos,
    AtividadeExportacaoProdutos,
    AtividadeNanoMeiMe,
    AtividadeRaioX,
    AtividadeSimplesVsPresumido,
    BaseDifalTipo,
    BoletoSuspeitoTipo,
    CapagPgfn,
    CategoriaMei,
    DestinacaoImportacao,
    EnquadramentoRaioX,
    EstrategiaNfPf2027,
    FaseReformaExportacao,
    FaseReformaImportacao,
    FaseReformaTributaria,
    IrpfAtividadeMei,
    ModalidadeExportacao,
    ModalidadeImportacao,
    ModalidadeLicitacao,
    MoedaExportacao,
    MoedaExportacaoProdutos,
    MoedaImportacao,
    ObjetoLicitacao,
    OperacaoGuiaMei,
    PeriodicidadeDistribuicao,
    PlanoInssAutonomo,
    PorteCalendario,
    PorteCredito,
    PorteExportacao,
    PorteParcelamento,
    PorteUnitEconomics,
    RegimeEmitenteXml,
    RegimeEmpregadorEquipe,
    RegimeExportacaoProdutos,
    RegimeImportacao,
    RegimeSplitPayment,
    SexoPrevidencia,
    SistemaAmortizacao,
    SituacaoCnpjMei,
    TipoClienteNf,
    TipoDesligamentoTrct,
    TipoDestinatarioXml,
    TipoDocumentoXml,
    TipoMeiPrevidencia,
    TipoOperacaoNf,
    UfBrasil,
    ViaTransporteExportacao,
    ViaTransporteImportacao,
    VolumeVendasPf,
)

PorteComprasPublicas = Literal["mei", "mei_caminhoneiro", "me", "epp"]

CATEGORIA_MEI_OPTIONS: tuple[CategoriaMei, ...] = (
    "comercio_industria",
    "servicos",
    "comercio_e_servicos",
    "sem_icms_iss",
    "caminhoneiro_icms",
    "caminhoneiro_iss",
    "caminhoneiro_ambos",
)
ANEXO_ME_OPTIONS: tuple[AnexoSimplesMe, ...] = ("anexo_1", "anexo_2", "anexo_3", "anexo_5")
ANEXO_TODOS_OPTIONS: tuple[AnexoSimplesTodos, ...] = (
    "anexo_1",
    "anexo_2",
    "anexo_3",
    "anexo_4",
    "anexo_5",
)
SITUACAO_MEI_OPTIONS: tuple[SituacaoCnpjMei, ...] = (
    "mei_ativo",
    "cnpj_baixado",
    "desenquadrado_me",
)
BOLETO_SUSPEITO_OPTIONS: tuple[BoletoSuspeitoTipo, ...] = (
    "nenhum",
    "taxa_associativa_sindical",
    "renovacao_cnpj",
    "site_pago_abertura_dasn",
    "divida_municipal_estadual",
)
TIPO_OPERACAO_NF_OPTIONS: tuple[TipoOperacaoNf, ...] = (
    "servicos_iss",
    "comercio_industria_icms",
    "transporte_intermunicipal_cargas",
)
TIPO_CLIENTE_NF_OPTIONS: tuple[TipoClienteNf, ...] = (
    "pessoa_fisica",
    "pessoa_juridica",
    "orgao_publico",
    "misto_pf_pj",
)
VOLUME_VENDAS_PF_OPTIONS: tuple[VolumeVendasPf, ...] = (
    "nao_informado",
    "baixo_esporadico",
    "recorrente_alto",
)
PORTE_COMPRAS_OPTIONS: tuple[PorteComprasPublicas, ...] = (
    "mei",
    "mei_caminhoneiro",
    "me",
    "epp",
)
OBJETO_LICITACAO_OPTIONS: tuple[ObjetoLicitacao, ...] = (
    "bens_comuns",
    "servicos_comuns",
    "servicos_art_18b",
    "obras_engenharia",
)
MODALIDADE_LICITACAO_OPTIONS: tuple[ModalidadeLicitacao, ...] = (
    "dispensa_eletronica",
    "pregao_eletronico",
    "concorrencia",
    "contratamais_brasil",
    "nao_sei",
)
IRPF_ATIVIDADE_OPTIONS: tuple[IrpfAtividadeMei, ...] = (
    "comercio_industria_carga",
    "transporte_passageiros",
    "servicos",
)
TIPO_MEI_PREV_OPTIONS: tuple[TipoMeiPrevidencia, ...] = ("mei_geral", "mei_caminhoneiro")
SEXO_PREV_OPTIONS: tuple[SexoPrevidencia, ...] = ("feminino", "masculino")
FASE_REFORMA_OPTIONS: tuple[FaseReformaTributaria, ...] = ("vigente_2027_2028", "pleno_2033")
PORTE_EXPORTACAO_OPTIONS: tuple[PorteExportacao, ...] = ("mei", "me_anexo_3", "me_anexo_5")
MOEDA_EXPORTACAO_OPTIONS: tuple[MoedaExportacao, ...] = ("USD", "EUR", "GBP")
PORTE_CREDITO_OPTIONS: tuple[PorteCredito, ...] = ("mei", "me_ate_360k", "me_geral")
SISTEMA_AMORTIZACAO_OPTIONS: tuple[SistemaAmortizacao, ...] = ("price", "sac")
OPERACAO_GUIA_OPTIONS: tuple[OperacaoGuiaMei, ...] = (
    "abrir_mei",
    "alterar_mei",
    "migrar_mei_para_me",
    "baixar_mei",
)
ATIVIDADE_SVP_OPTIONS: tuple[AtividadeSimplesVsPresumido, ...] = (
    "comercio",
    "industria",
    "servicos_anexo_3",
    "servicos_anexo_4",
    "servicos_anexo_5_fator_r",
    "transporte_passageiros",
)
ATIVIDADE_NANO_OPTIONS: tuple[AtividadeNanoMeiMe, ...] = (
    "servicos",
    "comercio",
    "motorista_entregador_app",
)
PLANO_INSS_AUTONOMO_OPTIONS: tuple[PlanoInssAutonomo, ...] = (
    "simplificado_11",
    "normal_20",
    "nenhum",
)
PERIODICIDADE_DIST_OPTIONS: tuple[PeriodicidadeDistribuicao, ...] = (
    "mensal",
    "trimestral",
    "semestral",
    "anual_unica",
)
PORTE_PARCELAMENTO_OPTIONS: tuple[PorteParcelamento, ...] = ("mei", "me")
CAPAG_PGFN_OPTIONS: tuple[CapagPgfn, ...] = ("a_alta", "b_media", "c_baixa", "d_irrecuperavel")
PORTE_UE_OPTIONS: tuple[PorteUnitEconomics, ...] = ("mei", "me")
BASE_DIFAL_OPTIONS: tuple[BaseDifalTipo, ...] = ("base_simples", "base_dupla")
UF_BRASIL_OPTIONS: tuple[UfBrasil, ...] = (
    "AC",
    "AL",
    "AM",
    "AP",
    "BA",
    "CE",
    "DF",
    "ES",
    "GO",
    "MA",
    "MG",
    "MS",
    "MT",
    "PA",
    "PB",
    "PE",
    "PI",
    "PR",
    "RJ",
    "RN",
    "RO",
    "RR",
    "RS",
    "SC",
    "SE",
    "SP",
    "TO",
)
REGIME_EMPREGADOR_OPTIONS: tuple[RegimeEmpregadorEquipe, ...] = (
    "mei",
    "me_anexo_1_2_3_5",
    "me_anexo_4",
)
TIPO_DESLIGAMENTO_OPTIONS: tuple[TipoDesligamentoTrct, ...] = (
    "sem_justa_causa",
    "pedido_demissao",
    "acordo_484a",
    "termino_experiencia",
    "rescisao_antecipada_experiencia_empregador",
)
PORTE_CALENDARIO_OPTIONS: tuple[PorteCalendario, ...] = (
    "mei_geral",
    "mei_caminhoneiro",
    "me_simples",
)
ESTRATEGIA_NF_PF_OPTIONS: tuple[EstrategiaNfPf2027, ...] = (
    "nao_informada",
    "dasn_anual",
    "consolidada_mensal",
    "individual_por_operacao",
)
REGIME_SPLIT_OPTIONS: tuple[RegimeSplitPayment, ...] = (
    "mei_das_fixo",
    "me_simples_unificado",
    "me_simples_hibrido",
)
TIPO_DOC_XML_OPTIONS: tuple[TipoDocumentoXml, ...] = ("nfe", "nfce", "nfse_nacional")
REGIME_XML_OPTIONS: tuple[RegimeEmitenteXml, ...] = (
    "mei_das_fixo",
    "me_simples_unificado",
    "me_simples_hibrido",
    "regime_normal",
)
TIPO_DEST_XML_OPTIONS: tuple[TipoDestinatarioXml, ...] = (
    "pf_consumidor",
    "pj_b2b",
    "orgao_publico",
    "exterior",
)
ENQUADRAMENTO_RAIO_X_OPTIONS: tuple[EnquadramentoRaioX, ...] = (
    "mei_geral",
    "mei_caminhoneiro",
    "me_simples",
)
ATIVIDADE_RAIO_X_OPTIONS: tuple[AtividadeRaioX, ...] = (
    "comercio",
    "industria",
    "servicos_anexo_3",
    "servicos_anexo_4",
    "servicos_anexo_5_fator_r",
    "transporte_passageiros",
    "transporte_cargas",
)
REGIME_IMPORTACAO_OPTIONS: tuple[RegimeImportacao, ...] = (
    "mei",
    "me_simples_unificado",
    "me_simples_hibrido",
    "lucro_presumido",
    "lucro_real",
)
MODALIDADE_IMPORTACAO_OPTIONS: tuple[ModalidadeImportacao, ...] = (
    "auto",
    "rts_importa_facil",
    "formal_duimp",
)
VIA_IMPORTACAO_OPTIONS: tuple[ViaTransporteImportacao, ...] = (
    "aereo",
    "maritimo",
    "courier_expresso",
    "postal_correios",
    "rodoviario",
)
MOEDA_IMPORTACAO_OPTIONS: tuple[MoedaImportacao, ...] = ("USD", "EUR", "CNY", "GBP")
DESTINACAO_IMPORTACAO_OPTIONS: tuple[DestinacaoImportacao, ...] = (
    "revenda",
    "insumo_industrializacao",
    "uso_consumo_ativo",
)
FASE_REFORMA_IMPORTACAO_OPTIONS: tuple[FaseReformaImportacao, ...] = (
    "atual_vigente",
    "transicao_2027",
    "pleno_2033",
)
REGIME_EXPORTACAO_PRODUTOS_OPTIONS: tuple[RegimeExportacaoProdutos, ...] = (
    "mei",
    "me_simples_unificado",
    "me_simples_hibrido",
    "lucro_presumido",
    "lucro_real",
)
ATIVIDADE_EXPORTACAO_PRODUTOS_OPTIONS: tuple[AtividadeExportacaoProdutos, ...] = (
    "comercio_anexo_1",
    "industria_anexo_2",
)
MODALIDADE_EXPORTACAO_OPTIONS: tuple[ModalidadeExportacao, ...] = (
    "auto",
    "exporta_facil",
    "formal_due",
)
VIA_EXPORTACAO_OPTIONS: tuple[ViaTransporteExportacao, ...] = (
    "aereo",
    "maritimo",
    "courier_expresso",
    "postal_correios",
    "rodoviario",
)
MOEDA_EXPORTACAO_PRODUTOS_OPTIONS: tuple[MoedaExportacaoProdutos, ...] = (
    "USD",
    "EUR",
    "GBP",
    "CNY",
)
FASE_REFORMA_EXPORTACAO_OPTIONS: tuple[FaseReformaExportacao, ...] = (
    "atual_vigente",
    "transicao_2027",
    "pleno_2033",
)


def parse_date(raw: str | None) -> date | None:
    if raw is None:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise click.BadParameter(f"Data inválida '{raw}'. Use o formato YYYY-MM-DD.") from exc


def parse_decimal(raw: str, label: str = "valor") -> Decimal:
    try:
        return Decimal(raw.replace(",", "."))
    except InvalidOperation as exc:
        raise click.BadParameter(f"Valor decimal inválido para {label}: '{raw}'.") from exc


def parse_choice[T: str](value: str, allowed: tuple[T, ...], label: str = "opção") -> T:
    for item in allowed:
        if value == item:
            return item
    raise click.BadParameter(f"{label} inválido(a): {value}")


def print_json(payload: Any) -> None:
    click.echo(json.dumps(payload, ensure_ascii=False, indent=2))
