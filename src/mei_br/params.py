"""Carregador versionado dos parâmetros normativos TOML e catálogo Anexo XI."""

from __future__ import annotations

import json
import tomllib
from datetime import date
from decimal import Decimal
from functools import lru_cache
from importlib.resources import files
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class MetaParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    version: str
    effective_from: date
    provisional: bool
    description: str
    legal_sources: list[str]


class SalarioMinimoParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    valor: Decimal
    legal_basis: str


class MeiParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    limite_anual_geral: Decimal
    limite_mensal_geral: Decimal
    limite_anual_caminhoneiro: Decimal
    limite_mensal_caminhoneiro: Decimal
    tolerancia_excesso_pct: Decimal
    limite_compras_pct: Decimal
    inss_aliquota_geral: Decimal
    inss_aliquota_caminhoneiro: Decimal
    icms_fixo: Decimal
    iss_fixo: Decimal
    max_empregados: int = Field(ge=1)
    empregado_inss_patronal: Decimal
    empregado_fgts: Decimal
    empregado_multa_fgts_rescisao: Decimal
    empregado_vt_desconto_max: Decimal
    art_18b_inss_tomador: Decimal
    das_excesso_geral_sem_icms_iss: Decimal
    das_excesso_geral_icms: Decimal
    das_excesso_geral_iss: Decimal
    das_excesso_caminhoneiro_sem_icms_iss: Decimal
    das_excesso_caminhoneiro_icms: Decimal
    das_excesso_caminhoneiro_iss: Decimal
    maed_pct_mes: Decimal
    maed_max_pct: Decimal
    maed_minimo: Decimal
    maed_reducao_espontanea: Decimal
    transicao_cgsn_198_teto_2027: Decimal
    legal_basis: str


class PerdaoLc238Params(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data_corte_vencimento: date
    data_inicio_baixa_automatica: date
    meses_adimplencia_obrigatoria: int = Field(ge=1)
    legal_basis: str


class NfRegrasParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    obriga_nf_pf: bool
    permite_dasn_como_nf_pf: bool
    permite_nf_consolidada_mensal_pf: bool
    legal_basis: str


class ComprasPublicasParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    limite_contratamais_brasil: Decimal
    limite_dispensa_obras_art75_i: Decimal
    limite_dispensa_bens_servicos_art75_ii: Decimal
    limite_habilitacao_simplificada_art70_iii: Decimal
    limite_exclusivo_me_epp_art48_i: Decimal
    limite_exclusivo_mei_art48_iv: Decimal
    cota_reservada_pct: Decimal
    empate_ficto_pregao_pct: Decimal
    empate_ficto_outras_pct: Decimal
    cgsn_196_segregacao_pgdas_vigente: bool
    legal_basis: str


class SimplesFaixa(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    limite: Decimal
    aliquota: Decimal
    deducao: Decimal
    pis_cofins_reparticao: Decimal
    icms_iss_reparticao: Decimal


class SimplesNacionalParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    fator_r_minimo: Decimal
    inss_pro_labore_aliquota: Decimal
    teto_anual_simples: Decimal
    teto_exportacao_adicional_simples: Decimal
    sublimite_iss_icms: Decimal
    anexo_1_faixas: list[SimplesFaixa]
    anexo_2_faixas: list[SimplesFaixa]
    anexo_3_faixas: list[SimplesFaixa]
    anexo_4_cpp_patronal_fora_das: Decimal
    anexo_4_rat_padrao: Decimal
    anexo_4_faixas: list[SimplesFaixa]
    anexo_5_faixas: list[SimplesFaixa]
    legal_basis: str


class IrpfFaixa(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    limite: Decimal
    aliquota: Decimal
    deducao: Decimal


class IrpfParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    presuncao_comercio_industria_carga: Decimal
    presuncao_transporte_passageiros: Decimal
    presuncao_servicos: Decimal
    deducao_mensal_dependente: Decimal
    desconto_simplificado_mensal: Decimal
    reducao_mensal_isencao_limite: Decimal
    reducao_mensal_isencao_max: Decimal
    reducao_mensal_transicao_limite: Decimal
    reducao_mensal_transicao_constante: Decimal
    reducao_mensal_transicao_fator: Decimal
    deducao_anual_dependente: Decimal
    desconto_simplificado_anual_pct: Decimal
    desconto_simplificado_anual_max: Decimal
    reducao_anual_isencao_limite: Decimal
    reducao_anual_isencao_max: Decimal
    reducao_anual_transicao_limite: Decimal
    reducao_anual_transicao_constante: Decimal
    reducao_anual_transicao_fator: Decimal
    limite_obrigatoriedade_tributaveis: Decimal
    limite_obrigatoriedade_isentos: Decimal
    faixas_mensais: list[IrpfFaixa]
    faixas_anuais: list[IrpfFaixa]
    legal_basis: str


class InssParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    teto_mensal: Decimal
    complementacao_aliquota_geral: Decimal
    complementacao_aliquota_caminhoneiro: Decimal
    gps_codigo_complementacao: str
    carencia_salario_maternidade_meses: int = Field(ge=1)
    carencia_incapacidade_meses: int = Field(ge=1)
    carencia_auxilio_reclusao_meses: int = Field(ge=1)
    carencia_aposentadoria_idade_meses: int = Field(ge=1)
    carencia_aposentadoria_idade_homem_pos_ec103_meses: int = Field(ge=1)
    idade_minima_aposentadoria_mulher: int = Field(ge=1)
    idade_minima_aposentadoria_homem: int = Field(ge=1)
    teto_baixa_renda_auxilio_reclusao: Decimal
    legal_basis: str


class ReformaTributariaParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    hibrido_vigente: bool
    cbs_aliquota_referencia: Decimal
    ibs_aliquota_referencia: Decimal
    cbs_aliquota_plena_2033: Decimal
    ibs_aliquota_plena_2033: Decimal
    janela_opcao_1_semestre: str
    janela_opcao_2_semestre: str
    legal_basis: str


class AssistenciaParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    bolsa_familia_limite_per_capita: Decimal
    bolsa_familia_regra_protecao_limite: Decimal
    bolsa_familia_regra_protecao_meses: int = Field(ge=1)
    bolsa_familia_regra_protecao_pct: Decimal
    seguro_desemprego_prazo_recurso_dias: int = Field(ge=1)
    legal_basis: str


class CreditoOficialParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    selic_anual_referencia_pct: Decimal
    procred_faturamento_max_anual: Decimal
    procred_limite_pct_geral: Decimal
    procred_limite_pct_mulher_selo: Decimal
    procred_teto_operacao: Decimal
    procred_spread_anual_max_pct: Decimal
    procred_prazo_max_meses: int = Field(ge=1)
    procred_carencia_max_meses: int = Field(ge=0)
    pronampe_faturamento_max_anual: Decimal
    pronampe_limite_pct: Decimal
    pronampe_spread_anual_max_pct: Decimal
    pronampe_prazo_max_meses: int = Field(ge=1)
    pronampe_carencia_max_meses: int = Field(ge=0)
    mercado_taxa_mensal_referencia_pct: Decimal
    legal_basis: str


class LucroPresumidoParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    presuncao_irpj_comercio: Decimal
    presuncao_irpj_servicos: Decimal
    presuncao_irpj_transporte_passageiros: Decimal
    presuncao_csll_comercio: Decimal
    presuncao_csll_servicos: Decimal
    aliquota_irpj: Decimal
    adicional_irpj_aliquota: Decimal
    adicional_irpj_limite_mensal: Decimal
    aliquota_csll: Decimal
    aliquota_pis: Decimal
    aliquota_cofins: Decimal
    iss_aliquota_min: Decimal
    iss_aliquota_max: Decimal
    iss_aliquota_padrao: Decimal
    cpp_patronal_folha: Decimal
    terceiros_sistema_s_padrao: Decimal
    rat_padrao: Decimal
    teto_anual_faturamento: Decimal
    legal_basis: str


class NanoempreendedorParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    vigente: bool
    limite_pct_teto_mei: Decimal
    limite_anual_referencia: Decimal
    fator_receita_app: Decimal
    inss_autonomo_aliquota_normal: Decimal
    inss_autonomo_aliquota_simplificada: Decimal
    legal_basis: str


class DividendosMeParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    irrf_aliquota_excesso: Decimal
    limite_mensal_isento_por_pj: Decimal
    incide_sobre_total_efeito_degrau: bool
    irpfm_limite_anual_renda_total: Decimal
    legal_basis: str


class ParcelamentoParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    ordinario_max_parcelas: int = Field(ge=1)
    parcela_minima_mei: Decimal
    parcela_minima_me: Decimal
    multa_mora_diaria_pct: Decimal
    multa_mora_max_pct: Decimal
    selic_anual_mora_pct: Decimal
    pgfn_pequeno_valor_limite_sm: int = Field(ge=1)
    pgfn_pequeno_valor_entrada_pct: Decimal
    pgfn_pequeno_valor_max_parcelas: int = Field(ge=1)
    pgfn_pequeno_valor_desconto_max_pct: Decimal
    pgfn_capag_max_parcelas_me_epp: int = Field(ge=1)
    pgfn_capag_desconto_max_encargos_pct: Decimal
    prazo_regularizacao_exclusao_dias: int = Field(ge=1)
    legal_basis: str


class DifalIcmsParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    aliquota_interestadual_padrao: Decimal
    aliquota_interestadual_reduzida: Decimal
    aliquota_interestadual_importados: Decimal
    origens_aliquota_reduzida: list[str]
    aliquotas_internas_uf: dict[str, Decimal]
    fecp_padrao_uf: dict[str, Decimal]
    legal_basis: str


class ComercioExteriorParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    limite_importa_facil_usd: Decimal
    limite_exporta_facil_usd: Decimal
    aliquota_ii_rts_pj: Decimal
    aliquota_pis_importacao_padrao: Decimal
    aliquota_cofins_importacao_padrao: Decimal
    aliquota_cofins_importacao_adicional: Decimal
    aliquota_afrmm_longo_curso: Decimal
    tum_mercante_brl: Decimal
    taxa_siscomex_declaracao_brl: Decimal
    taxa_siscomex_adicao_1_2_brl: Decimal
    taxa_siscomex_adicao_3_5_brl: Decimal
    taxa_siscomex_adicao_6_10_brl: Decimal
    taxa_siscomex_adicao_11_20_brl: Decimal
    taxa_siscomex_adicao_21_50_brl: Decimal
    taxa_siscomex_adicao_51_plus_brl: Decimal
    radar_limitada_1_usd: Decimal
    radar_limitada_2_usd: Decimal
    ibs_cbs_importacao_vigente: bool
    legal_basis: str


class StatutoryParams(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    meta: MetaParams
    salario_minimo: SalarioMinimoParams
    mei: MeiParams
    perdao_lc238: PerdaoLc238Params
    nf_regras: NfRegrasParams
    compras_publicas: ComprasPublicasParams
    simples_nacional: SimplesNacionalParams
    irpf: IrpfParams
    inss: InssParams
    reforma_tributaria: ReformaTributariaParams
    assistencia: AssistenciaParams
    credito_oficial: CreditoOficialParams
    lucro_presumido: LucroPresumidoParams
    nanoempreendedor: NanoempreendedorParams
    dividendos_me: DividendosMeParams
    parcelamento: ParcelamentoParams
    difal_icms: DifalIcmsParams
    comercio_exterior: ComercioExteriorParams


class AnexoXIOcupacao(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    ocupacao: str
    cnae: str
    descricao_cnae: str
    tabela: Literal["tabela_a", "tabela_b"]
    iss: bool
    icms: bool
    art_18b_inss_20: bool
    simples_anexo_referencia: Literal["anexo_1", "anexo_2", "anexo_3", "anexo_4", "misto"]
    alvara_atencao: Literal["baixo_risco_provavel", "verificar_vigilancia_bombeiros"]


class OcupacaoVedadaInfo(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    termo: str
    aliases: list[str]
    motivo_vedacao: str
    alternativa_legal: str


class AnexoXICatalog(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    fonte: str
    versao_normativa: str
    total_ocupacoes: int
    total_tabela_a: int
    total_tabela_b: int
    ocupacoes: list[AnexoXIOcupacao]
    ocupacoes_vedadas: list[OcupacaoVedadaInfo]


@lru_cache(maxsize=1)
def load_all_parameter_versions() -> tuple[StatutoryParams, ...]:
    """Carrega e ordena todas as tabelas TOML por `effective_from`."""
    data_pkg = files("mei_br.data")
    loaded: list[StatutoryParams] = []
    for entry in sorted(data_pkg.iterdir(), key=lambda p: p.name):
        if entry.name.endswith(".toml"):
            raw = tomllib.loads(entry.read_text(encoding="utf-8"))
            loaded.append(StatutoryParams.model_validate(raw))
    loaded.sort(key=lambda item: item.meta.effective_from)
    if not loaded:
        raise RuntimeError("Nenhuma tabela TOML encontrada em `mei_br.data`.")
    return tuple(loaded)


def list_parameter_versions() -> list[MetaParams]:
    """Retorna os metadados de todas as versões normativas disponíveis."""
    return [item.meta for item in load_all_parameter_versions()]


def load_params(reference_date: date | None = None) -> StatutoryParams:
    """Seleciona a tabela normativa vigente na data de referência (ou mais recente aplicável)."""
    ref = reference_date if reference_date is not None else date.today()
    versions = load_all_parameter_versions()
    selected = versions[0]
    for candidate in versions:
        if candidate.meta.effective_from <= ref:
            selected = candidate
    return selected


class NcmComexItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    ncm: str
    ncm_formatado: str
    capitulo: str
    categoria: str
    descricao: str
    aliases: list[str]
    ii_pct: Decimal
    ipi_pct: Decimal
    pis_imp_pct: Decimal
    cofins_imp_pct: Decimal
    cofins_adicional_pct: Decimal
    imune_livros: bool
    orgaos_anuentes: list[str]
    observacao: str


class NcmComexCatalog(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    fonte: str
    atualizacao: str
    nota_legal: str
    itens: list[NcmComexItem]


@lru_cache(maxsize=1)
def load_anexo_xi_catalog() -> AnexoXICatalog:
    """Carrega o catálogo oficial Anexo XI (`src/mei_br/data/anexo_xi.json`)."""
    raw = files("mei_br.data").joinpath("anexo_xi.json").read_text(encoding="utf-8")
    return AnexoXICatalog.model_validate(json.loads(raw))


@lru_cache(maxsize=1)
def load_ncm_comex_catalog() -> NcmComexCatalog:
    """Carrega o catálogo offline de NCM (`src/mei_br/data/ncm_comex.json`)."""
    raw = files("mei_br.data").joinpath("ncm_comex.json").read_text(encoding="utf-8")
    return NcmComexCatalog.model_validate(json.loads(raw))


__all__ = [
    "AnexoXICatalog",
    "AnexoXIOcupacao",
    "AssistenciaParams",
    "ComercioExteriorParams",
    "ComprasPublicasParams",
    "CreditoOficialParams",
    "DifalIcmsParams",
    "DividendosMeParams",
    "InssParams",
    "IrpfFaixa",
    "IrpfParams",
    "LucroPresumidoParams",
    "MeiParams",
    "MetaParams",
    "NanoempreendedorParams",
    "NcmComexCatalog",
    "NcmComexItem",
    "NfRegrasParams",
    "OcupacaoVedadaInfo",
    "ParcelamentoParams",
    "PerdaoLc238Params",
    "ReformaTributariaParams",
    "SalarioMinimoParams",
    "SimplesFaixa",
    "SimplesNacionalParams",
    "StatutoryParams",
    "list_parameter_versions",
    "load_all_parameter_versions",
    "load_anexo_xi_catalog",
    "load_ncm_comex_catalog",
    "load_params",
]
