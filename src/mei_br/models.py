"""Modelos Pydantic v2 estritamente tipados e zero-PII para as 6 ferramentas MEI/ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from mei_br.core.citations import ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO
from mei_br.core.zero_pii import StrictZeroPIIModel

CategoriaMei = Literal[
    "comercio_industria",
    "servicos",
    "comercio_e_servicos",
    "sem_icms_iss",
    "caminhoneiro_icms",
    "caminhoneiro_iss",
    "caminhoneiro_ambos",
]

AnexoSimplesMe = Literal["anexo_1", "anexo_2", "anexo_3", "anexo_5"]
AnexoSimplesTodos = Literal["anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"]
SituacaoCnpjMei = Literal["mei_ativo", "cnpj_baixado", "desenquadrado_me"]
BoletoSuspeitoTipo = Literal[
    "nenhum",
    "taxa_associativa_sindical",
    "renovacao_cnpj",
    "site_pago_abertura_dasn",
    "divida_municipal_estadual",
]
TipoOperacaoNf = Literal[
    "servicos_iss",
    "comercio_industria_icms",
    "transporte_intermunicipal_cargas",
]
TipoClienteNf = Literal["pessoa_fisica", "pessoa_juridica", "orgao_publico"]
ObjetoLicitacao = Literal[
    "bens_comuns",
    "servicos_comuns",
    "servicos_art_18b",
    "obras_engenharia",
]
ModalidadeLicitacao = Literal[
    "dispensa_eletronica",
    "pregao_eletronico",
    "concorrencia",
    "contratamais_brasil",
    "nao_sei",
]


# ---------------------------------------------------------------------------
# Tool 1: Buscador CNAE & Anexo XI
# ---------------------------------------------------------------------------
class CnaeLookupInput(StrictZeroPIIModel):
    """Entrada anônima para consulta ao Anexo XI (ocupações permitidas e vedadas)."""

    consulta: str = Field(
        min_length=1,
        max_length=120,
        description="Código CNAE (ex.: 4321-5/00) ou palavra-chave da ocupação.",
    )
    limite_resultados: int = Field(
        default=10,
        ge=1,
        le=50,
        description="Máximo de ocupações permitidas retornadas.",
    )


class CnaeMatchItem(BaseModel):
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
    das_mensal_estimado: Decimal
    das_inss: Decimal
    das_icms: Decimal
    das_iss: Decimal
    teto_anual_aplicavel: Decimal
    relevancia_score: int


class OcupacaoVedadaMatch(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    termo: str
    motivo_vedacao: str
    alternativa_legal: str
    relevancia_score: int


class CnaeLookupResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    consulta: str
    total_catalogo_oficial: int
    total_encontrados: int
    resultados: list[CnaeMatchItem]
    vedadas_relacionadas: list[OcupacaoVedadaMatch]
    provavel_vedado: bool
    alertas: list[str]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 2: Termômetro de Desenquadramento & MEI -> ME
# ---------------------------------------------------------------------------
class DesenquadramentoInput(StrictZeroPIIModel):
    """Entrada anônima para simulação de limite, regra dos 80% de compras e MEI -> ME."""

    categoria: CategoriaMei = "servicos"
    meses_atividade_no_ano: int = Field(default=12, ge=1, le=12)
    ano_abertura: bool = False
    faturamento_acumulado_ano: Decimal = Field(ge=ZERO)
    meses_decorridos: int = Field(default=12, ge=1, le=12)
    compras_mercadorias_ano: Decimal = Field(default=ZERO, ge=ZERO)
    despesas_operacionais_anuais: Decimal = Field(default=ZERO, ge=ZERO)
    anexo_me_destino: AnexoSimplesMe = "anexo_3"
    fator_r_atingivel: bool = True
    custo_contabilidade_mensal_me: Decimal = Field(default=Decimal("350.00"), ge=ZERO)


class ComparativoMeiVsMe(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    base_faturamento_anual: Decimal
    anexo_simples_efetivo: AnexoSimplesMe
    aliquota_efetiva_simples_pct: Decimal
    das_anual_mei: Decimal
    das_simples_anual_me: Decimal
    pro_labore_anual_me: Decimal
    inss_pro_labore_anual_me: Decimal
    contabilidade_anual_me: Decimal
    custo_tributario_total_mei: Decimal
    custo_tributario_burocratico_total_me: Decimal
    lucro_liquido_estimado_mei: Decimal
    lucro_liquido_estimado_me: Decimal
    diferenca_anual_me_menos_mei: Decimal


class DesenquadramentoResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    categoria: CategoriaMei
    limite_anual_integral: Decimal
    limite_proporcional_ano: Decimal
    limite_tolerancia_20: Decimal
    faturamento_acumulado_ano: Decimal
    ritmo_mensal_atual: Decimal
    faturamento_projetado_ano: Decimal
    percentual_limite_atingido: Decimal
    excedente_sobre_limite: Decimal
    mes_previsto_estouro_100: int | None
    mes_previsto_estouro_120: int | None
    das_mensal_mei: Decimal
    das_anual_mei: Decimal
    das_excesso_estimado: Decimal
    estimativa_simples_retroativo: Decimal
    status: Literal["regular", "excesso_ate_20_porcento", "desenquadramento_retroativo"]
    transicao_cgsn_198: Literal[
        "nao_aplicavel",
        "regular",
        "permanece_mei_2027_automatico",
        "desenquadra_2026_pode_reoptar_jan_2027",
        "desenquadra_2026_segue_me_2027",
    ]
    percentual_compras_sobre_receita: Decimal | None
    trava_80_compras_violada: bool
    comparativo_mei_vs_me: ComparativoMeiVsMe
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 3: Perdão de Dívidas MEI (LC 238/2026 art. 5º) & Anti-Golpe
# ---------------------------------------------------------------------------
class PerdaoDividasInput(StrictZeroPIIModel):
    """Entrada anônima para análise de elegibilidade ao perdão federal do MEI."""

    situacao_atual_cnpj: SituacaoCnpjMei = "mei_ativo"
    era_mei_no_vencimento: bool = True
    valor_divida_inss_ate_corte: Decimal = Field(default=ZERO, ge=ZERO)
    meses_em_atraso_ate_corte: int = Field(default=0, ge=0, le=240)
    possui_icms_no_das: bool = False
    possui_iss_no_das: bool = True
    valor_divida_apos_corte: Decimal = Field(default=ZERO, ge=ZERO)
    possui_meses_nao_apurados_pgmei: bool = False
    possui_dasn_pendente: bool = False
    possui_acao_judicial_divida: bool = False
    possui_parcelamento_ativo: bool = False
    cobranca_suspeita: BoletoSuspeitoTipo = "nenhum"


class CronogramaAdimplenciaItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    competencia: str
    data_vencimento: date
    obrigatorio: bool


class PerdaoDividasResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    data_corte_vencimento: date
    data_inicio_baixa_automatica: date
    elegivel_remissao: bool
    modalidade_remissao: Literal[
        "inelegivel",
        "automatica",
        "automatica_apos_apuracao_pgmei",
        "requer_desistencia_acao_judicial",
    ]
    pendencias_pre_31_12_2026: bool
    exige_6_meses_em_dia_2027: bool
    valor_estimado_perdoado: Decimal
    valor_residual_icms_iss_nao_perdoado: Decimal
    valor_fora_do_perdao: Decimal
    cronograma_6_meses_2027: list[CronogramaAdimplenciaItem]
    risco_golpe: Literal["nenhum", "golpe_provavel", "atencao_cobranca_devida"]
    alerta_golpe: str | None
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 4: Custo Real de 1 ou 2 Funcionários (LC 238/2026 art. 18-C)
# ---------------------------------------------------------------------------
class FuncionarioMeiInput(StrictZeroPIIModel):
    """Entrada anônima para cálculo de folha e encargos do MEI (1 ou 2 empregados)."""

    quantidade_empregados: int = Field(default=1, ge=1, le=5)
    salario_base_por_empregado: Decimal = Field(default=Decimal("1744.00"), gt=ZERO)
    piso_salarial_categoria: Decimal | None = Field(default=None, ge=ZERO)
    vale_transporte_mensal_por_empregado: Decimal = Field(default=ZERO, ge=ZERO)
    outros_beneficios_mensais_por_empregado: Decimal = Field(default=ZERO, ge=ZERO)
    incluir_provisao_rescisoria_40_fgts: bool = True
    faturamento_mensal_estimado: Decimal = Field(default=ZERO, ge=ZERO)


class FuncionarioMeiResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    quantidade_empregados: int
    limite_empregados_vigente: int
    excede_limite_empregados: bool
    salario_minimo_vigente: Decimal
    teto_salarial_permitido: Decimal
    salario_base_por_empregado: Decimal
    abaixo_salario_minimo: bool
    violacao_teto_salarial: bool
    inss_patronal_unitario: Decimal
    fgts_unitario: Decimal
    vt_desconto_empregado_unitario: Decimal
    vt_custo_empregador_unitario: Decimal
    desembolso_mensal_caixa_unitario: Decimal
    provisao_13_mensal_unitario: Decimal
    provisao_terco_ferias_mensal_unitario: Decimal
    provisao_multa_fgts_mensal_unitario: Decimal
    custo_real_mensal_unitario: Decimal
    desembolso_mensal_caixa_total: Decimal
    custo_real_mensal_total: Decimal
    custo_real_anual_total: Decimal
    percentual_folha_sobre_faturamento: Decimal | None
    alertas: list[str]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 5: Formação de Preço, Margem & Nota Fiscal
# ---------------------------------------------------------------------------
class PrecoNfseInput(StrictZeroPIIModel):
    """Entrada anônima para precificação, equilíbrio, regras de NF-e/NFS-e e MAED."""

    categoria_mei: CategoriaMei = "servicos"
    tipo_operacao: TipoOperacaoNf = "servicos_iss"
    tipo_cliente: TipoClienteNf = "pessoa_juridica"
    cliente_pf_solicitou_nf: bool = False
    cliente_pj_regime_regular_ibs_cbs: bool = False
    custo_direto_unitario: Decimal = Field(default=Decimal("50.00"), ge=ZERO)
    custo_fixo_mensal_outros: Decimal = Field(default=Decimal("200.00"), ge=ZERO)
    volume_mensal_estimado: int = Field(default=30, ge=1, le=1000000)
    taxa_meio_pagamento_pct: Decimal = Field(default=Decimal("3.50"), ge=ZERO, le=Decimal("90.00"))
    taxa_marketplace_pct: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("90.00"))
    margem_lucro_desejada_pct: Decimal = Field(
        default=Decimal("30.00"), ge=ZERO, le=Decimal("90.00")
    )
    meses_atraso_dasn: int = Field(default=0, ge=0, le=60)


class PrecoNfseResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    viavel: bool
    das_mensal: Decimal
    das_anual: Decimal
    custo_fixo_total_mensal: Decimal
    custo_fixo_unitario: Decimal
    soma_percentuais_pct: Decimal
    preco_venda_sugerido: Decimal
    taxas_por_unidade: Decimal
    lucro_liquido_unitario: Decimal
    margem_contribuicao_unitaria: Decimal
    ponto_equilibrio_unidades: int | None
    receita_mensal_projetada: Decimal
    receita_anual_projetada: Decimal
    teto_mei_categoria: Decimal
    estoura_teto_mei: bool
    emissao_nf_obrigatoria: bool
    modalidade_nf: Literal[
        "obrigatoria_individual",
        "obrigatoria_por_solicitacao",
        "dispensada_pf_2026",
        "obrigatoria_com_opcoes_simplificadas_2027",
    ]
    documento_fiscal_indicado: str
    portal_emissao_url: str
    opcoes_pf_2027: list[str]
    multa_maed_cheia: Decimal
    multa_maed_espontanea: Decimal
    alertas: list[str]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 6: Vender para o Governo (Compras Públicas MEI/ME)
# ---------------------------------------------------------------------------
class ComprasPublicasInput(StrictZeroPIIModel):
    """Entrada anônima para enquadramento de MEI/ME em contratações públicas."""

    porte_empresa: Literal["mei", "mei_caminhoneiro", "me", "epp"] = "mei"
    categoria_mei: CategoriaMei = "servicos"
    objeto: ObjetoLicitacao = "servicos_comuns"
    modalidade: ModalidadeLicitacao = "nao_sei"
    valor_estimado_item_ou_contrato: Decimal = Field(default=Decimal("25000.00"), gt=ZERO)
    faturamento_acumulado_ano: Decimal = Field(default=ZERO, ge=ZERO)
    meses_atividade_no_ano: int = Field(default=12, ge=1, le=12)
    objeto_divisivel_bens: bool = False
    custo_execucao_estimado: Decimal = Field(default=ZERO, ge=ZERO)


class ChecklistHabilitacaoItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    item: str
    orgao_sistema: str
    obrigatoriedade: Literal["obrigatorio", "dispensavel_ate_quarto_art75_ii", "recomendado"]
    url_oficial: str | None = None


class ComprasPublicasResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    porte_empresa: Literal["mei", "mei_caminhoneiro", "me", "epp"]
    valor_estimado_item_ou_contrato: Decimal
    elegivel_contratamais_brasil: bool
    enquadra_exclusivo_mei_art48_iv: bool
    enquadra_exclusivo_me_epp_art48_i: bool
    enquadra_cota_reservada_25_art48_iii: bool
    margem_empate_ficto_pct: Decimal
    enquadra_dispensa_por_valor_art75: bool
    habilitacao_simplificada_art70_iii: bool
    valor_comparativo_orgao: Decimal
    acrescimo_art_18b_inss: Decimal
    teto_mei_proporcional: Decimal | None
    faturamento_pos_contrato: Decimal | None
    impacto_teto_mei: Literal[
        "nao_aplicavel_me_epp",
        "dentro_teto",
        "excede_ate_20_porcento",
        "desenquadramento_retroativo",
    ]
    margem_bruta_estimada: Decimal | None
    exige_segregacao_pgdas_cgsn_196: bool
    rota_recomendada: str
    checklist_habilitacao: list[ChecklistHabilitacaoItem]
    alertas: list[str]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 7: MEI no IRPF (Lucro Isento vs. Tributável + Lei 15.270/2025)
# ---------------------------------------------------------------------------
IrpfAtividadeMei = Literal[
    "comercio_industria_carga",
    "transporte_passageiros",
    "servicos",
]


class IrpfMeiInput(StrictZeroPIIModel):
    """Entrada anônima para apuração do lucro isento vs. tributável do MEI no IRPF."""

    atividade: IrpfAtividadeMei = "servicos"
    receita_bruta_anual: Decimal = Field(default=Decimal("80000.00"), ge=ZERO)
    despesas_comprovadas_anuais: Decimal = Field(default=Decimal("10000.00"), ge=ZERO)
    possui_escrituracao_contabil: bool = False
    outros_rendimentos_tributaveis_anuais: Decimal = Field(default=ZERO, ge=ZERO)
    contribuicao_previdenciaria_anual: Decimal = Field(default=ZERO, ge=ZERO)
    dependentes: int = Field(default=0, ge=0, le=20)
    outras_deducoes_legais_anuais: Decimal = Field(default=ZERO, ge=ZERO)
    custo_anual_contador_escrituracao: Decimal = Field(default=Decimal("2400.00"), ge=ZERO)


class IrpfMeiResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    atividade: IrpfAtividadeMei
    receita_bruta_anual: Decimal
    despesas_comprovadas_anuais: Decimal
    lucro_liquido_mei: Decimal
    percentual_presuncao_isenta_pct: Decimal
    teto_presuncao_isenta: Decimal
    parcela_isenta_mei: Decimal
    parcela_tributavel_mei: Decimal
    total_rendimentos_tributaveis: Decimal
    melhor_modelo_declaracao: Literal["simplificado", "completo"]
    deducao_aplicada: Decimal
    base_calculo_irpf: Decimal
    imposto_tabela_progressiva: Decimal
    reducao_lei_15270: Decimal
    irpf_anual_devido: Decimal
    aliquota_efetiva_irpf_pct: Decimal
    irpf_sem_escrituracao_contabil: Decimal
    irpf_com_escrituracao_contabil: Decimal
    economia_escrituracao_contabil: Decimal
    escrituracao_contabil_compensa: bool
    obrigado_declarar_irpf: bool
    motivos_obrigatoriedade: list[str]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


class FatorRInput(StrictZeroPIIModel):
    """Entrada anônima para otimização do Fator R e pró-labore em Microempresa (Simples)."""

    faturamento_mensal: Decimal = Field(default=Decimal("15000.00"), gt=ZERO)
    rbt12_atual: Decimal | None = Field(default=None, gt=ZERO)
    folha_12m_atual: Decimal | None = Field(default=None, ge=ZERO)
    folha_empregados_mensal: Decimal = Field(default=ZERO, ge=ZERO)
    pro_labore_atual_mensal: Decimal | None = Field(default=None, ge=ZERO)
    dependentes_irpf: int = Field(default=0, ge=0, le=20)


class CenarioFatorR(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    anexo: Literal["anexo_3", "anexo_5"]
    aliquota_nominal_pct: Decimal
    parcela_deduzir_simples: Decimal
    aliquota_efetiva_simples_pct: Decimal
    das_mensal: Decimal
    pro_labore_mensal: Decimal
    folha_total_mensal: Decimal
    inss_pro_labore_mensal: Decimal
    modelo_irrf: Literal["simplificado", "legal"]
    imposto_irrf_tabela_mensal: Decimal
    reducao_irrf_lei_15270: Decimal
    irrf_mensal: Decimal
    carga_tributaria_total_mensal: Decimal
    carga_tributaria_total_anual: Decimal
    aliquota_carga_total_efetiva_pct: Decimal
    liquido_disponivel_socio_mensal: Decimal


class FatorRResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    faturamento_mensal: Decimal
    rbt12_utilizada: Decimal
    folha_12m_atual: Decimal
    folha_12m_minima_28: Decimal
    gap_folha_12m: Decimal
    fator_r_atual_pct: Decimal
    ja_atinge_fator_r_atual: bool
    folha_mensal_alvo_28: Decimal
    folha_empregados_mensal: Decimal
    pro_labore_otimo_mensal: Decimal
    cenario_anexo_v: CenarioFatorR
    cenario_anexo_iii_otimo: CenarioFatorR
    anexo_recomendado: Literal["anexo_3", "anexo_5"]
    fator_r_compensa: bool
    economia_mensal_fator_r: Decimal
    economia_anual_fator_r: Decimal
    diferenca_carga_mensal_iii_menos_v: Decimal
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


TipoMeiPrevidencia = Literal["mei_geral", "mei_caminhoneiro"]
SexoPrevidencia = Literal["feminino", "masculino"]
StatusQualidadeSegurado = Literal[
    "ativo_em_dia",
    "periodo_de_graca",
    "perda_qualidade_segurado",
    "sem_contribuicoes_validas",
]
StatusBeneficioInss = Literal[
    "elegivel",
    "em_carencia",
    "sem_qualidade_segurado",
    "requer_idade_e_ou_carencia",
    "requer_complementacao_gps_1910",
]


class PrevidenciaMeiInput(StrictZeroPIIModel):
    """Entrada anônima para análise previdenciária do MEI e complementação GPS 1910."""

    tipo_mei: TipoMeiPrevidencia = "mei_geral"
    sexo: SexoPrevidencia = "feminino"
    idade_atual: int = Field(default=35, ge=16, le=100)
    filiado_antes_ec103_2019: bool = True
    contribuicoes_em_dia_total: int = Field(default=24, ge=0, le=600)
    meses_sem_contribuir_recentes: int = Field(default=0, ge=0, le=120)
    meses_das_atrasados_ou_perdoados_lc238: int = Field(default=0, ge=0, le=240)
    meses_a_complementar_gps_1910: int = Field(default=12, ge=0, le=360)
    possui_outra_contribuicao_inss: bool = False
    salario_contribuicao_externo_mensal: Decimal = Field(default=ZERO, ge=ZERO)


class BeneficioCarenciaItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: str
    nome: str
    carencia_exigida_meses: int
    meses_faltantes_carencia: int
    status: StatusBeneficioInss
    observacao: str


class PrevidenciaMeiResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    tipo_mei: TipoMeiPrevidencia
    sexo: SexoPrevidencia
    salario_minimo_vigente: Decimal
    teto_inss_vigente: Decimal
    aliquota_das_inss_pct: Decimal
    inss_das_mensal: Decimal
    codigo_gps_complementacao: str
    aliquota_gps_complementacao_pct: Decimal
    gps_1910_mensal: Decimal
    inss_total_mensal_com_complementacao: Decimal
    meses_a_complementar_gps_1910: int
    gps_1910_total_principal_estimado: Decimal
    valor_beneficio_base_somente_mei: Decimal
    status_qualidade_segurado: StatusQualidadeSegurado
    possui_qualidade_segurado: bool
    periodo_graca_max_meses: int
    meses_restantes_periodo_graca: int
    idade_minima_aposentadoria: int
    carencia_aposentadoria_idade_meses: int
    anos_faltantes_idade_aposentadoria: int
    meses_faltantes_carencia_aposentadoria: int
    salario_contribuicao_combinado: Decimal
    excede_teto_inss_combinado: bool
    beneficios: list[BeneficioCarenciaItem]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


FaseReformaTributaria = Literal["vigente_2027_2028", "pleno_2033"]
RecomendacaoReformaMe = Literal[
    "simples_unificado_das",
    "simples_hibrido_fora_das",
    "avaliar_renegociacao_b2b",
]


class ReformaTributariaMeInput(StrictZeroPIIModel):
    """Entrada anônima para comparação Simples Unificado (DAS) vs. Híbrido (IBS/CBS fora)."""

    anexo: AnexoSimplesMe = "anexo_3"
    faturamento_mensal: Decimal = Field(default=Decimal("30000.00"), gt=ZERO)
    rbt12_atual: Decimal | None = Field(default=None, gt=ZERO)
    percentual_vendas_b2b: Decimal = Field(default=Decimal("80.00"), ge=ZERO, le=CEM)
    percentual_insumos_com_credito: Decimal = Field(default=Decimal("25.00"), ge=ZERO, le=CEM)
    fase_reforma: FaseReformaTributaria = "vigente_2027_2028"
    aliquota_iva_personalizada_pct: Decimal | None = Field(
        default=None, ge=ZERO, le=Decimal("40.00")
    )
    custo_contabilidade_extra_hibrido_mensal: Decimal = Field(default=Decimal("350.00"), ge=ZERO)


class CenarioReformaMe(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    regime: Literal["unificado_das", "hibrido_fora_das"]
    das_mensal: Decimal
    ibs_cbs_debito_mensal: Decimal
    ibs_cbs_credito_insumos_mensal: Decimal
    ibs_cbs_liquido_mensal: Decimal
    custo_contabilidade_extra_mensal: Decimal
    custo_total_empresa_mensal: Decimal
    custo_total_empresa_anual: Decimal
    carga_efetiva_empresa_pct: Decimal
    aliquota_credito_transferido_b2b_pct: Decimal
    credito_gerado_cliente_b2b_mensal: Decimal
    custo_liquido_cliente_b2b_mensal: Decimal


class ReformaTributariaMeResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    hibrido_vigente_na_data: bool
    fase_reforma: FaseReformaTributaria
    anexo: AnexoSimplesMe
    faturamento_mensal: Decimal
    rbt12_utilizada: Decimal
    receita_b2b_mensal: Decimal
    base_insumos_com_credito_mensal: Decimal
    aliquota_efetiva_das_cheio_pct: Decimal
    fracao_das_substituida_pct: Decimal
    aliquota_iva_externa_utilizada_pct: Decimal
    acima_sublimite_icms_iss: bool
    cenario_unificado_das: CenarioReformaMe
    cenario_hibrido_fora_das: CenarioReformaMe
    diferenca_custo_empresa_mensal_hibrido_menos_unificado: Decimal
    credito_extra_b2b_hibrido_mensal: Decimal
    saldo_competitivo_b2b_mensal: Decimal
    saldo_competitivo_b2b_anual: Decimal
    regime_recomendado: RecomendacaoReformaMe
    janela_opcao_1_semestre: str
    janela_opcao_2_semestre: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


PorteExportacao = Literal["mei", "me_anexo_3", "me_anexo_5"]
MoedaExportacao = Literal["USD", "EUR", "GBP"]


class ExportacaoServicosInput(StrictZeroPIIModel):
    """Entrada anônima para simulação de exportação de serviços (MEI vs. ME) e câmbio."""

    porte: PorteExportacao = "me_anexo_3"
    ocupacao_consulta: str = Field(default="", max_length=120)
    moeda: MoedaExportacao = "USD"
    valor_mensal_moeda_estrangeira: Decimal = Field(default=Decimal("3000.00"), gt=ZERO)
    cotacao_cambio: Decimal = Field(default=Decimal("5.80"), gt=ZERO, le=Decimal("100.00"))
    spread_cambio_pct: Decimal = Field(default=Decimal("1.00"), ge=ZERO, le=Decimal("20.00"))
    tarifa_fixa_remessa_brl: Decimal = Field(default=ZERO, ge=ZERO)
    iof_cambio_pct: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("10.00"))
    resultado_verificado_no_exterior: bool = True
    rbt12_atual: Decimal | None = Field(default=None, gt=ZERO)
    pro_labore_mensal: Decimal | None = Field(default=None, ge=ZERO)
    custo_contabilidade_mensal: Decimal = Field(default=Decimal("350.00"), ge=ZERO)


class ExportacaoServicosResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    porte: PorteExportacao
    moeda: MoedaExportacao
    valor_mensal_moeda_estrangeira: Decimal
    cotacao_cambio: Decimal
    receita_bruta_mensal_brl: Decimal
    receita_bruta_anual_brl: Decimal
    custo_spread_cambio_mensal: Decimal
    custo_iof_cambio_mensal: Decimal
    tarifa_fixa_remessa_brl: Decimal
    custo_cambial_total_mensal: Decimal
    valor_creditado_conta_brl: Decimal
    resultado_verificado_no_exterior: bool
    fracao_das_isenta_exportacao_pct: Decimal
    aliquota_efetiva_domestica_pct: Decimal
    aliquota_efetiva_exportacao_pct: Decimal
    das_sem_isencao_exportacao_mensal: Decimal
    das_com_isencao_exportacao_mensal: Decimal
    economia_tributaria_exportacao_mensal: Decimal
    economia_tributaria_exportacao_anual: Decimal
    pro_labore_utilizado_mensal: Decimal
    inss_pro_labore_mensal: Decimal
    irrf_pro_labore_mensal: Decimal
    tributos_totais_mensais: Decimal
    custo_contabilidade_aplicado: Decimal
    valor_liquido_mensal_brl: Decimal
    valor_liquido_anual_brl: Decimal
    carga_total_combinada_pct: Decimal
    teto_anual_aplicavel: Decimal
    excede_teto_enquadramento: bool
    ocupacao_vedada_mei: bool
    ocupacao_vedada_motivo: str | None
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


StatusConflitoItem = Literal["compativel", "atencao", "bloqueado_ou_risco_alto"]
StatusGeralConflitos = Literal["liberado", "atencao", "impedido"]
StatusSeguroDesempregoMei = Literal[
    "nao_aplicavel", "provavel_bloqueio_com_recurso", "inelegivel_renda_propria"
]
StatusBolsaFamiliaMei = Literal[
    "nao_aplicavel", "mantem_integral", "regra_protecao_50_pct", "acima_limite_desligamento"
]


class ConflitoItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    tema: str
    status: StatusConflitoItem
    resumo: str
    acao_recomendada: str
    link_direitos_br: str | None = None


class ConflitosMeiInput(StrictZeroPIIModel):
    """Entrada anônima para conflitos trabalhistas, assistenciais e societários do MEI."""

    possui_emprego_clt: bool = False
    salario_bruto_clt_mensal: Decimal = Field(
        default=Decimal("0.00"), ge=ZERO, le=Decimal("100000.00")
    )
    tipo_mei: TipoMeiPrevidencia = "mei_geral"
    demitido_sem_justa_causa_ou_pedindo_seguro: bool = False
    mei_teve_faturamento_recente: bool = False
    recebe_bolsa_familia: bool = False
    pessoas_na_familia: int = Field(default=3, ge=1, le=20)
    renda_familiar_outras_fontes_mensal: Decimal = Field(
        default=Decimal("0.00"), ge=ZERO, le=Decimal("100000.00")
    )
    lucro_mensal_mei_estimado: Decimal = Field(
        default=Decimal("0.00"), ge=ZERO, le=Decimal("50000.00")
    )
    socio_titular_outra_empresa: bool = False
    possui_filial: bool = False
    servidor_publico_federal: bool = False
    servidor_estadual_ou_municipal: bool = False
    recebe_beneficio_inss_incapacidade_ou_bpc: bool = False
    pensionista_ou_aposentado_idade: bool = False


class ConflitosMeiResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    pode_ser_mei: bool
    status_geral: StatusGeralConflitos
    salario_contribuicao_mei_mensal: Decimal
    salario_contribuicao_combinado_inss: Decimal
    teto_inss_mensal: Decimal
    excede_teto_inss: bool
    excedente_teto_inss_mensal: Decimal
    contribuicao_inss_das_mensal: Decimal
    seguro_desemprego_status: StatusSeguroDesempregoMei
    checklist_recurso_seguro_desemprego: list[str]
    bolsa_familia_status: StatusBolsaFamiliaMei
    renda_per_capita_familiar_mensal: Decimal
    limite_bolsa_familia_per_capita: Decimal
    limite_regra_protecao_per_capita: Decimal
    matriz_conflitos: list[ConflitoItem]
    links_direitos_br: list[str]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


PorteCredito = Literal["mei", "me_ate_360k", "me_geral"]
SistemaAmortizacao = Literal["price", "sac"]
CodigoLinhaCredito = Literal["procred_360", "pronampe", "capital_giro_mercado"]


class CreditoOficialInput(StrictZeroPIIModel):
    """Entrada anônima para comparação ProCred 360 vs. Pronampe vs. Capital de Giro."""

    porte: PorteCredito = "mei"
    faturamento_anual_declarado: Decimal = Field(
        default=Decimal("80000.00"), gt=ZERO, le=Decimal("4800000.00")
    )
    valor_desejado: Decimal = Field(default=Decimal("20000.00"), gt=ZERO, le=Decimal("1500000.00"))
    prazo_meses: int = Field(default=36, ge=6, le=60)
    carencia_meses: int = Field(default=3, ge=0, le=12)
    sistema: SistemaAmortizacao = "price"
    lideranca_feminina_ou_selo_mulher: bool = False
    saldo_devedor_pronampe_ativo: Decimal = Field(default=ZERO, ge=ZERO)
    taxa_selic_anual_pct: Decimal | None = Field(default=None, ge=ZERO, le=Decimal("50.00"))
    taxa_mercado_mensal_pct: Decimal | None = Field(default=None, gt=ZERO, le=Decimal("25.00"))
    pedido_taxa_antecipada_intermediario: bool = False


class ParcelaResumo(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    mes: int
    saldo_inicial: Decimal
    amortizacao: Decimal
    juros: Decimal
    valor_parcela: Decimal
    saldo_devedor_final: Decimal


class LinhaCreditoResumo(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: CodigoLinhaCredito
    nome: str
    elegivel: bool
    motivo_inelegibilidade: str | None
    limite_maximo_linha: Decimal
    valor_simulado_brl: Decimal
    limitado_pelo_teto_linha: bool
    prazo_aplicado_meses: int
    carencia_aplicada_meses: int
    taxa_anual_nominal_pct: Decimal
    taxa_mensal_equivalente_pct: Decimal
    cet_anual_aproximado_pct: Decimal
    juros_capitalizados_carencia: Decimal
    saldo_apos_carencia: Decimal
    primeira_parcela: Decimal
    ultima_parcela: Decimal
    total_juros: Decimal
    total_iof_estimado: Decimal
    total_pago: Decimal
    economia_vs_mercado_brl: Decimal
    resumo_amortizacao: list[ParcelaResumo]


class CreditoOficialResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    porte: PorteCredito
    sistema: SistemaAmortizacao
    taxa_selic_utilizada_pct: Decimal
    taxa_mercado_mensal_utilizada_pct: Decimal
    melhor_linha_codigo: CodigoLinhaCredito
    melhor_linha_nome: str
    economia_maxima_vs_mercado_brl: Decimal
    linhas: list[LinhaCreditoResumo]
    checklist_ecac_compartilhamento: list[str]
    alerta_golpe_taxa_antecipada: bool
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


OperacaoGuiaMei = Literal["abrir_mei", "alterar_mei", "migrar_mei_para_me", "baixar_mei"]


class GuiaOperacaoMeiInput(StrictZeroPIIModel):
    """Entrada Zero-PII para guia oficial .gov.br anti-golpe de operacoes MEI."""

    operacao: OperacaoGuiaMei = Field(default="abrir_mei")
    possui_empregado: bool = Field(default=False)
    possui_dividas_das: bool = Field(default=False)
    possui_inscricao_municipal_ou_estadual: bool = Field(default=False)
    recebeu_cobranca_taxa_abertura_ou_baixa: bool = Field(default=False)
    valor_taxa_cobrada_brl: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))


class RetencaoDocumentalItem(BaseModel):
    """Documento obrigatorio de arquivo e respectivo prazo legal de guarda."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    documento: str
    prazo_guarda_anos: int = Field(ge=1)
    base_legal: str
    observacao: str


class GuiaOperacaoMeiResult(BaseModel):
    """Resultado do guia oficial .gov.br anti-golpe para abrir, alterar, migrar ou baixar MEI."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    operacao: OperacaoGuiaMei
    titulo_fluxo: str
    custo_oficial_portal_brl: Decimal
    requer_contador: bool
    portal_principal_url: str
    alerta_golpe_ativo: bool
    mensagem_antigolpe: str
    sinais_de_golpe: list[str]
    requisitos_previos: list[str]
    retencao_documental: list[RetencaoDocumentalItem]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


CodigoParcelaSegregacao = Literal[
    "normal",
    "monofasico_pis_cofins",
    "icms_st",
    "monofasico_e_icms_st",
    "iss_retido",
]


class SegregacaoPgdasInput(StrictZeroPIIModel):
    """Entrada anônima para Segregação PGDAS-D (Monofásicos, ICMS-ST e ISS Retido)."""

    anexo: AnexoSimplesTodos = "anexo_1"
    rbt12_atual: Decimal | None = Field(default=None, gt=ZERO, le=Decimal("4800000.00"))
    receita_tributacao_normal_mensal: Decimal = Field(
        default=ZERO, ge=ZERO, le=Decimal("1000000.00")
    )
    receita_monofasico_pis_cofins_mensal: Decimal = Field(
        default=ZERO, ge=ZERO, le=Decimal("1000000.00")
    )
    receita_icms_st_mensal: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("1000000.00"))
    receita_monofasico_e_icms_st_mensal: Decimal = Field(
        default=ZERO, ge=ZERO, le=Decimal("1000000.00")
    )
    receita_iss_retido_mensal: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("1000000.00"))
    meses_retroativos_recuperacao: int = Field(default=60, ge=1, le=60)
    taxa_honorarios_recuperacao_pct: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("50.00"))

    @model_validator(mode="after")
    def _ensure_positive_total_revenue(self) -> SegregacaoPgdasInput:
        total = (
            self.receita_tributacao_normal_mensal
            + self.receita_monofasico_pis_cofins_mensal
            + self.receita_icms_st_mensal
            + self.receita_monofasico_e_icms_st_mensal
            + self.receita_iss_retido_mensal
        )
        if total <= ZERO:
            raise ValueError("Informe ao menos uma parcela de receita mensal maior que zero.")
        return self


class ParcelaSegregacaoPgdas(BaseModel):
    """Detalhe de uma parcela de receita mensal com e sem segregação no PGDAS-D."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: CodigoParcelaSegregacao
    descricao: str
    receita_mensal: Decimal
    aplicavel_ao_anexo: bool
    reducao_reparticao_pct: Decimal
    das_sem_segregacao_mensal: Decimal
    das_com_segregacao_mensal: Decimal
    economia_mensal: Decimal
    aliquota_efetiva_parcela_pct: Decimal


class SegregacaoPgdasResult(BaseModel):
    """Resultado completo da segregação PGDAS-D e potencial de recuperação em 5 anos."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    anexo: AnexoSimplesTodos
    faixa_simples: int = Field(ge=1, le=6)
    acima_sublimite_iss_icms: bool
    faturamento_mensal_total: Decimal
    rbt12_utilizada: Decimal
    aliquota_efetiva_sem_segregacao_pct: Decimal
    aliquota_efetiva_com_segregacao_pct: Decimal
    reparticao_pis_cofins_pct: Decimal
    reparticao_icms_iss_pct: Decimal
    das_sem_segregacao_mensal: Decimal
    das_com_segregacao_mensal: Decimal
    economia_mensal: Decimal
    economia_anual: Decimal
    reducao_carga_pct: Decimal
    meses_retroativos_recuperacao: int = Field(ge=1, le=60)
    recuperacao_bruta_retroativa: Decimal
    honorarios_recuperacao_estimados: Decimal
    recuperacao_liquida_estimada: Decimal
    parcelas: list[ParcelaSegregacaoPgdas]
    minuta_contador: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 17: Simples Nacional (incluindo Anexo IV) x Lucro Presumido
# ---------------------------------------------------------------------------
AtividadeSimplesVsPresumido = Literal[
    "comercio",
    "industria",
    "servicos_anexo_3",
    "servicos_anexo_4",
    "servicos_anexo_5_fator_r",
    "transporte_passageiros",
]
RegimeRecomendadoSp = Literal["simples_nacional", "lucro_presumido", "empate_tecnico"]


class SimplesVsPresumidoInput(StrictZeroPIIModel):
    """Entrada anônima para comparar Simples Nacional (Anexos I-V / IV) vs. Lucro Presumido."""

    atividade: AtividadeSimplesVsPresumido = "servicos_anexo_4"
    faturamento_mensal: Decimal = Field(
        default=Decimal("30000.00"),
        gt=ZERO,
        le=Decimal("6500000.00"),
    )
    rbt12_atual: Decimal | None = Field(
        default=None,
        gt=ZERO,
        le=Decimal("78000000.00"),
    )
    folha_mensal_empregados: Decimal = Field(
        default=Decimal("6000.00"),
        ge=ZERO,
        le=Decimal("3000000.00"),
    )
    pro_labore_mensal: Decimal = Field(
        default=Decimal("3000.00"),
        ge=ZERO,
        le=Decimal("500000.00"),
    )
    aliquota_iss_municipal_pct: Decimal = Field(
        default=Decimal("5.00"),
        ge=Decimal("2.00"),
        le=Decimal("5.00"),
    )
    aliquota_icms_efetiva_pct: Decimal = Field(
        default=Decimal("4.00"),
        ge=ZERO,
        le=Decimal("25.00"),
    )
    aliquota_rat_pct: Decimal = Field(
        default=Decimal("2.00"),
        ge=Decimal("0.50"),
        le=Decimal("6.00"),
    )
    custo_contabilidade_simples_mensal: Decimal = Field(
        default=Decimal("250.00"),
        ge=ZERO,
        le=Decimal("50000.00"),
    )
    custo_contabilidade_presumido_mensal: Decimal = Field(
        default=Decimal("600.00"),
        ge=ZERO,
        le=Decimal("50000.00"),
    )


class ResumoSimplesNacionalSp(BaseModel):
    """Apuração mensal e anual no Simples Nacional (incluindo CPP/RAT fora do DAS no Anexo IV)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    elegivel: bool
    anexo_aplicado: AnexoSimplesTodos
    faixa_simples: int = Field(ge=1, le=6)
    acima_sublimite_iss_icms: bool
    aliquota_nominal_pct: Decimal
    aliquota_efetiva_das_pct: Decimal
    das_mensal: Decimal
    tributo_indireto_fora_das_mensal: Decimal
    cpp_patronal_fora_das_mensal: Decimal
    rat_fora_das_mensal: Decimal
    encargos_folha_mensal: Decimal
    carga_tributaria_mensal: Decimal
    carga_tributaria_anual: Decimal
    aliquota_carga_tributaria_efetiva_pct: Decimal
    custo_contabilidade_mensal: Decimal
    custo_total_mensal: Decimal
    custo_total_anual: Decimal


class ResumoLucroPresumidoSp(BaseModel):
    """Apuração mensal e anual no Lucro Presumido (tributos federais, ISS/ICMS e folha)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    presuncao_irpj_pct: Decimal
    presuncao_csll_pct: Decimal
    base_presumida_irpj_mensal: Decimal
    irpj_base_mensal: Decimal
    irpj_adicional_mensal: Decimal
    csll_mensal: Decimal
    pis_mensal: Decimal
    cofins_mensal: Decimal
    tributo_indireto_tipo: Literal["ISS", "ICMS"]
    tributo_indireto_mensal: Decimal
    tributos_sobre_receita_mensal: Decimal
    cpp_patronal_mensal: Decimal
    rat_mensal: Decimal
    terceiros_sistema_s_mensal: Decimal
    encargos_folha_mensal: Decimal
    carga_tributaria_mensal: Decimal
    carga_tributaria_anual: Decimal
    aliquota_carga_tributaria_efetiva_pct: Decimal
    custo_contabilidade_mensal: Decimal
    custo_total_mensal: Decimal
    custo_total_anual: Decimal


class SimplesVsPresumidoResult(BaseModel):
    """Comparativo determinístico Simples Nacional (Anexo IV) x Lucro Presumido."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    atividade: AtividadeSimplesVsPresumido
    faturamento_mensal: Decimal
    rbt12_utilizada: Decimal
    folha_total_mensal: Decimal
    razao_folha_receita_pct: Decimal
    simples_nacional: ResumoSimplesNacionalSp
    lucro_presumido: ResumoLucroPresumidoSp
    regime_recomendado: RegimeRecomendadoSp
    economia_mensal_melhor_regime: Decimal
    economia_anual_melhor_regime: Decimal
    ponto_equilibrio_folha_receita_pct: Decimal | None
    minuta_contador: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 18: Nanoempreendedor (LC 214/2025) x MEI x ME (Virada 2027)
# ---------------------------------------------------------------------------
AtividadeNanoMeiMe = Literal["servicos", "comercio", "motorista_entregador_app"]
PlanoInssAutonomo = Literal["simplificado_11", "normal_20", "nenhum"]
EnquadramentoNanoMeiMe = Literal["nanoempreendedor_cpf", "mei", "me_simples"]


class NanoempreendedorInput(StrictZeroPIIModel):
    """Entrada anônima para comparar Nanoempreendedor (LC 214/2025) vs. MEI vs. ME."""

    atividade: AtividadeNanoMeiMe = "servicos"
    receita_bruta_anual: Decimal = Field(
        default=Decimal("42000.00"),
        gt=ZERO,
        le=Decimal("4800000.00"),
    )
    despesas_comprovadas_anuais: Decimal = Field(
        default=Decimal("6000.00"),
        ge=ZERO,
        le=Decimal("4800000.00"),
    )
    precisa_emitir_nf_pj_b2b: bool = False
    profissao_regulamentada_ou_socio_pj: bool = False
    plano_inss_autonomo: PlanoInssAutonomo = "simplificado_11"
    anexo_me: AnexoSimplesTodos = "anexo_3"
    custo_contabilidade_me_mensal: Decimal = Field(
        default=Decimal("250.00"),
        ge=ZERO,
        le=Decimal("20000.00"),
    )
    dependentes_irpf: int = Field(default=0, ge=0, le=20)


class CenarioNanoMeiMe(BaseModel):
    """Resultado financeiro e tributário anual para um dos 3 enquadramentos."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    enquadramento: EnquadramentoNanoMeiMe
    titulo: str
    elegivel: bool
    motivos_inelegibilidade: list[str]
    receita_bruta_anual: Decimal
    despesas_anuais: Decimal
    tributos_pj_anual: Decimal
    inss_anual: Decimal
    irpf_anual: Decimal
    custo_contabilidade_anual: Decimal
    custo_total_anual: Decimal
    renda_liquida_anual: Decimal
    carga_total_pct: Decimal
    cobertura_inss_inclusa: bool


class NanoempreendedorResult(BaseModel):
    """Comparativo determinístico 2027: Nanoempreendedor (LC 214) vs. MEI vs. ME."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    atividade: AtividadeNanoMeiMe
    nanoempreendedor_vigente_na_data: bool
    limite_nanoempreendedor_anual: Decimal
    teto_bruto_efetivo_nano_anual: Decimal
    receita_considerada_nano_anual: Decimal
    limite_mei_anual: Decimal
    cenarios: list[CenarioNanoMeiMe]
    enquadramento_recomendado: EnquadramentoNanoMeiMe
    renda_liquida_recomendada_anual: Decimal
    economia_anual_vs_melhor_alternativa_elegivel: Decimal
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 19: Planejador de Retirada de Socios ME & Decisor EI vs. SLU vs. LTDA
# ---------------------------------------------------------------------------
PeriodicidadeDistribuicao = Literal["mensal", "trimestral", "semestral", "anual_unica"]
NaturezaJuridicaMe = Literal["ei", "slu", "ltda"]


class RetiradaSociosMeInput(StrictZeroPIIModel):
    """Entrada anonima para planejamento de pro-labore, lucros e tipo societario da ME."""

    atividade: AtividadeSimplesVsPresumido = "servicos_anexo_3"
    faturamento_mensal: Decimal = Field(
        default=Decimal("35000.00"),
        gt=ZERO,
        le=Decimal("400000.00"),
    )
    rbt12_atual: Decimal | None = Field(
        default=None,
        gt=ZERO,
        le=Decimal("4800000.00"),
    )
    despesas_operacionais_mensais: Decimal = Field(
        default=Decimal("5000.00"),
        ge=ZERO,
        le=Decimal("400000.00"),
    )
    folha_mensal_empregados: Decimal = Field(
        default=ZERO,
        ge=ZERO,
        le=Decimal("200000.00"),
    )
    pro_labore_total_mensal: Decimal | None = Field(
        default=None,
        ge=ZERO,
        le=Decimal("200000.00"),
    )
    quantidade_socios: int = Field(default=1, ge=1, le=10)
    participacao_socio_principal_pct: Decimal | None = Field(
        default=None,
        gt=ZERO,
        le=CEM,
    )
    possui_escrituracao_contabil: bool = True
    periodicidade_distribuicao: PeriodicidadeDistribuicao = "mensal"
    dependentes_socio_principal: int = Field(default=0, ge=0, le=20)
    outras_rendas_pf_anuais_socio_principal: Decimal = Field(
        default=ZERO,
        ge=ZERO,
        le=Decimal("10000000.00"),
    )
    migrando_do_mei: bool = False


class ResumoSocioRetirada(BaseModel):
    """Detalhamento mensal e anual das retiradas por socio (sem PII)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    indice_socio: int
    participacao_pct: Decimal
    pro_labore_mensal: Decimal
    inss_mensal: Decimal
    irrf_pro_labore_mensal: Decimal
    lucro_isento_mensal: Decimal
    lucro_tributavel_sem_contab_mensal: Decimal
    parcela_distribuicao_evento: Decimal
    irrf_dividendos_anual_escolhida: Decimal
    irrf_dividendos_anual_otimo_mensal: Decimal
    economia_anual_calendario: Decimal
    renda_total_anual_irpfm: Decimal
    aciona_trava_50k_mes: bool
    aciona_alerta_irpfm_600k: bool
    liquido_anual_socio: Decimal


class ComparativoNaturezaJuridica(BaseModel):
    """Comparativo deterministico EI vs. SLU vs. LTDA."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: NaturezaJuridicaMe
    nome: str
    elegivel: bool
    recomendada: bool
    protecao_patrimonial: str
    capital_minimo_legal: str
    exige_socio: bool
    observacao_migracao_mei: str


class RetiradaSociosMeResult(BaseModel):
    """Resultado completo de pro-labore, lucros isentos, trava R$ 50k e tipo societario."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    anexo_aplicado: AnexoSimplesTodos
    faixa_simples: int
    fator_r_aplicavel: bool
    fator_r_atingido: bool
    pro_labore_minimo_recomendado_total_mensal: Decimal
    pro_labore_aplicado_total_mensal: Decimal
    das_mensal: Decimal
    cpp_anexo4_fora_das_mensal: Decimal
    lucro_contabil_mensal: Decimal
    teto_lucro_isento_sem_contab_mensal: Decimal
    lucro_isento_total_mensal: Decimal
    lucro_excedente_tributavel_mensal: Decimal
    economia_anual_escrituracao_contabil: Decimal
    irrf_dividendos_anual_total_escolhida: Decimal
    irrf_dividendos_anual_total_otimo_mensal: Decimal
    economia_anual_calendario_total: Decimal
    qualquer_socio_aciona_trava_50k: bool
    qualquer_socio_aciona_irpfm_600k: bool
    socios: list[ResumoSocioRetirada]
    natureza_juridica_recomendada: NaturezaJuridicaMe
    matriz_natureza_juridica: list[ComparativoNaturezaJuridica]
    minuta_contador: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 20: Parcelamento de Dividas MEI/ME (PGFN vs. Ordinario 60x) & Exclusao
# ---------------------------------------------------------------------------
PorteParcelamento = Literal["mei", "me"]
CapagPgfn = Literal["a_alta", "b_media", "c_baixa", "d_irrecuperavel"]
CodigoModalidadeParcelamento = Literal[
    "a_vista",
    "ordinario_simples",
    "pgfn_pequeno_valor",
    "pgfn_capag",
]


class ParcelamentoDividasInput(StrictZeroPIIModel):
    """Entrada anonima para simulacao de dividas DAS, PGFN e risco de exclusao do Simples."""

    porte: PorteParcelamento = "me"
    valor_principal_das: Decimal = Field(
        default=Decimal("18000.00"),
        gt=ZERO,
        le=Decimal("10000000.00"),
    )
    dias_atraso: int = Field(default=180, ge=1, le=1825)
    selic_anual_pct: Decimal | None = Field(
        default=None,
        ge=ZERO,
        le=Decimal("50.00"),
    )
    inscrito_divida_ativa_pgfn: bool = False
    capacidade_pagamento_pgfn: CapagPgfn = "c_baixa"
    recebeu_termo_exclusao: bool = False
    faturamento_mensal_atual: Decimal = Field(
        default=Decimal("25000.00"),
        ge=ZERO,
        le=Decimal("400000.00"),
    )
    atividade_empresa: AtividadeSimplesVsPresumido = "servicos_anexo_3"
    folha_mensal_total: Decimal = Field(
        default=Decimal("3000.00"),
        ge=ZERO,
        le=Decimal("200000.00"),
    )
    aliquota_iss_ou_icms_pct: Decimal = Field(
        default=Decimal("5.00"),
        ge=ZERO,
        le=Decimal("25.00"),
    )


class ModalidadeParcelamento(BaseModel):
    """Detalhamento financeiro e de elegibilidade de uma modalidade de regularizacao."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: CodigoModalidadeParcelamento
    nome: str
    elegivel: bool
    disponivel_imediatamente: bool
    observacao_elegibilidade: str
    divida_base_calculo: Decimal
    desconto_estimado: Decimal
    valor_final_estimado: Decimal
    entrada_valor: Decimal
    numero_parcelas: int
    valor_parcela_inicial: Decimal
    economia_vs_consolidado: Decimal


class ParcelamentoDividasResult(BaseModel):
    """Comparativo de quitacao DAS/PGFN e impacto da exclusao do Simples para o Presumido."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    porte: PorteParcelamento
    valor_principal: Decimal
    dias_atraso: int
    multa_mora_pct: Decimal
    multa_mora_valor: Decimal
    juros_selic_pct: Decimal
    juros_selic_valor: Decimal
    encargo_legal_pgfn_valor: Decimal
    divida_consolidada_total: Decimal
    limite_pgfn_pequeno_valor: Decimal
    parcela_minima_legal: Decimal
    modalidades: list[ModalidadeParcelamento]
    modalidade_recomendada: CodigoModalidadeParcelamento
    economia_maxima_estimada: Decimal
    custo_anual_simples_atual: Decimal
    custo_anual_lucro_presumido_se_excluido: Decimal
    salto_tributario_anual_exclusao: Decimal
    prazo_regularizacao_exclusao_dias: int
    minuta_contador: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


UfBrasil = Literal[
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
]
PorteUnitEconomics = Literal["mei", "me"]
BaseDifalTipo = Literal["base_simples", "base_dupla"]
CodigoCanalVenda = Literal[
    "pix_balcao",
    "maquininha_debito",
    "maquininha_credito_antecipado",
    "ifood",
    "shopee",
    "mercado_livre",
    "amazon",
    "personalizado",
]


class CanalVendaInput(StrictZeroPIIModel):
    """Canal de venda com taxas editáveis (zero-PII; usa `rotulo` em vez de `nome`)."""

    codigo: CodigoCanalVenda = "personalizado"
    rotulo: str | None = Field(default=None, max_length=60)
    comissao_pct: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("60.00"))
    taxa_fixa_por_item: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("500.00"))
    frete_subsidiado_unitario: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("500.00"))
    cupom_desconto_pct: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("50.00"))
    taxa_antecipacao_pct: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("30.00"))


class UnitEconomicsDifalInput(StrictZeroPIIModel):
    """Entrada anônima para simulação de Unit Economics por canal e DIFAL interestadual."""

    porte: PorteUnitEconomics = "mei"
    preco_venda_unitario: Decimal = Field(default=Decimal("100.00"), gt=0, le=Decimal("1000000.00"))
    custo_mercadoria_nf_unitario: Decimal = Field(
        default=Decimal("50.00"), ge=0, le=Decimal("1000000.00")
    )
    frete_compra_unitario: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("100000.00"))
    custo_embalagem_envio_unitario: Decimal = Field(
        default=Decimal("2.00"), ge=0, le=Decimal("100000.00")
    )
    volume_mensal_estimado: int = Field(default=100, ge=1, le=1000000)
    margem_alvo_pct: Decimal = Field(default=Decimal("20.00"), ge=0, le=Decimal("80.00"))
    aliquota_das_me_pct: Decimal = Field(default=Decimal("6.00"), ge=0, le=Decimal("35.00"))
    uf_origem: UfBrasil = "SP"
    uf_destino: UfBrasil = "BA"
    mercadoria_importada_4pct: bool = False
    base_difal_tipo: BaseDifalTipo = "base_simples"
    incluir_fecp_destino: bool = True
    aplicar_difal_no_cmv: bool = True
    canais: list[CanalVendaInput] | None = Field(default=None, min_length=1, max_length=12)


class CanalVendaResultado(BaseModel):
    """Resultado detalhado de unit economics por canal de venda."""

    codigo: CodigoCanalVenda
    nome: str
    comissao_pct: Decimal
    comissao_valor: Decimal
    taxa_fixa_por_item: Decimal
    frete_subsidiado_unitario: Decimal
    cupom_desconto_pct: Decimal
    cupom_valor: Decimal
    taxa_antecipacao_pct: Decimal
    antecipacao_valor: Decimal
    imposto_das_valor: Decimal
    taxas_variaveis_totais: Decimal
    custo_total_unitario: Decimal
    margem_liquida_unitaria: Decimal
    margem_liquida_pct: Decimal
    lucro_mensal_estimado: Decimal
    venda_no_prejuizo: bool
    abaixo_margem_alvo: bool
    preco_minimo_empate: Decimal
    preco_sugerido_margem_alvo: Decimal
    meta_viavel: bool


class UnitEconomicsDifalResult(BaseModel):
    """Resultado completo de Unit Economics por Canal, DIFAL e Trava 80% MEI."""

    versao_tabela: str
    provisorio: bool
    porte: PorteUnitEconomics
    uf_origem: UfBrasil
    uf_destino: UfBrasil
    operacao_interestadual: bool
    aliquota_interestadual_pct: Decimal
    aliquota_interna_destino_pct: Decimal
    fecp_destino_pct: Decimal
    base_difal_tipo: BaseDifalTipo
    aplicar_difal_no_cmv: bool
    difal_base_simples_unitario: Decimal
    difal_base_dupla_unitario: Decimal
    difal_aplicado_unitario: Decimal
    cmv_efetivo_unitario: Decimal
    preco_venda_unitario: Decimal
    volume_mensal_estimado: int
    faturamento_anual_estimado: Decimal
    compras_anuais_estimadas: Decimal
    razao_compras_faturamento_pct: Decimal
    trava_80_compras_violada: bool
    estoura_teto_mei: bool
    canais: list[CanalVendaResultado]
    melhor_canal_codigo: CodigoCanalVenda
    melhor_canal_nome: str
    melhor_margem_unitaria: Decimal
    pior_canal_codigo: CodigoCanalVenda
    pior_canal_nome: str
    pior_margem_unitaria: Decimal
    quantidade_canais_prejuizo: int
    alertas: list[str]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


RegimeEmpregadorEquipe = Literal["mei", "me_anexo_1_2_3_5", "me_anexo_4"]
TipoDesligamentoTrct = Literal[
    "sem_justa_causa",
    "pedido_demissao",
    "acordo_484a",
    "termino_experiencia",
    "rescisao_antecipada_experiencia_empregador",
]


class RescisaoEquipeInput(StrictZeroPIIModel):
    """Entrada anônima para simulador de TRCT, Férias, 13º e Custo de Equipe MEI/ME."""

    regime_empregador: RegimeEmpregadorEquipe = "me_anexo_1_2_3_5"
    salario_mensal_empregado: Decimal = Field(
        default=Decimal("2200.00"), gt=0, le=Decimal("50000.00")
    )
    quantidade_empregados_equipe: int = Field(default=2, ge=1, le=10)
    aliquota_rat_anexo4_pct: Decimal = Field(
        default=Decimal("2.00"), ge=Decimal("1.00"), le=Decimal("3.00")
    )
    faturamento_mensal_empresa: Decimal = Field(
        default=Decimal("25000.00"), ge=0, le=Decimal("400000.00")
    )
    pro_labore_mensal_socios: Decimal = Field(
        default=Decimal("3000.00"), ge=0, le=Decimal("200000.00")
    )
    atividade_sujeita_fator_r: bool = False
    tipo_desligamento: TipoDesligamentoTrct = "sem_justa_causa"
    meses_trabalhados_total: int = Field(default=14, ge=1, le=360)
    dias_trabalhados_no_mes_rescisao: int = Field(default=15, ge=0, le=30)
    meses_13_proporcional_ano: int = Field(default=6, ge=0, le=12)
    meses_ferias_proporcionais: int = Field(default=6, ge=0, le=11)
    possui_ferias_vencidas: bool = False
    aviso_previo_indenizado: bool = True
    dias_restantes_experiencia: int = Field(default=30, ge=0, le=89)
    saldo_fgts_informado: Decimal | None = Field(default=None, ge=0, le=Decimal("500000.00"))
    dias_abono_pecuniario_ferias: int = Field(default=0, ge=0, le=10)
    fracionamento_ferias_periodos: int = Field(default=1, ge=1, le=3)


class ResumoTrctRescisao(BaseModel):
    """Verbas rescisórias detalhadas e comparação caixa imediato vs. provisão acumulada."""

    tipo_desligamento: TipoDesligamentoTrct
    dias_aviso_previo_legal: int
    avos_projecao_aviso: int
    saldo_salario: Decimal
    aviso_previo_valor: Decimal
    decimo_terceiro_proporcional: Decimal
    ferias_vencidas_com_terco: Decimal
    ferias_proporcionais_com_terco: Decimal
    total_bruto_verbas_trct: Decimal
    saldo_fgts_base_utilizado: Decimal
    fgts_sobre_verbas_rescisao: Decimal
    multa_fgts_pct: Decimal
    multa_fgts_valor: Decimal
    inss_patronal_rescisao: Decimal
    desembolso_imediato_caixa_total: Decimal
    valor_provisionado_estimado: Decimal
    impacto_liquido_alem_provisao: Decimal
    prazo_pagamento_dias_corridos: int


class CalendarioFeriasDecimoTerceiro(BaseModel):
    """Picos sazonais de caixa em Férias (c/ abono e fracionamento) e 13º (nov/dez)."""

    dias_gozo_ferias: int
    dias_abono_pecuniario: int
    fracionamento_periodos: int
    regra_fracionamento_resumo: str
    ferias_gozo_com_terco_unitario: Decimal
    abono_pecuniario_com_terco_unitario: Decimal
    encargos_ferias_unitario: Decimal
    desembolso_ferias_unitario: Decimal
    desembolso_ferias_equipe: Decimal
    pico_caixa_13_novembro_equipe: Decimal
    pico_caixa_13_dezembro_equipe: Decimal
    reserva_mensal_recomendada_equipe: Decimal


class ComparativoRegimeEquipe(BaseModel):
    """Custo mensal e anual de contratação por regime tributário (MEI vs. ME Anexos)."""

    regime: RegimeEmpregadorEquipe
    nome: str
    elegivel: bool
    motivo_elegibilidade: str
    inss_patronal_pct: Decimal
    fgts_pct: Decimal
    desembolso_mensal_caixa_unitario: Decimal
    provisoes_mensais_unitario: Decimal
    custo_real_mensal_unitario: Decimal
    custo_real_mensal_equipe: Decimal
    custo_real_anual_equipe: Decimal
    fator_multiplicador_salario: Decimal


class RescisaoEquipeResult(BaseModel):
    """Resultado completo de TRCT, picos Férias/13º, equipe ME e ganho Fator R."""

    versao_tabela: str
    provisorio: bool
    regime_empregador: RegimeEmpregadorEquipe
    salario_mensal_empregado: Decimal
    quantidade_empregados_equipe: int
    trct: ResumoTrctRescisao
    calendario_picos: CalendarioFeriasDecimoTerceiro
    comparativo_regimes: list[ComparativoRegimeEquipe]
    fator_r_sem_equipe_pct: Decimal
    fator_r_com_equipe_pct: Decimal
    destrava_fator_r_anexo_iii: bool
    economia_mensal_das_fator_r_estimada: Decimal
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


PorteCalendario = Literal["mei_geral", "mei_caminhoneiro", "me_simples"]
CategoriaObrigacao = Literal[
    "tributaria",
    "trabalhista",
    "declaracao",
    "reforma_nfse",
    "governo",
    "perdao_lc238",
]
CriticidadeObrigacao = Literal["critica", "alta", "media"]


class CalendarioObrigacoesInput(StrictZeroPIIModel):
    """Perfil anonimo para geracao de calendario fiscal/trabalhista e .ics."""

    porte_perfil: PorteCalendario = "mei_geral"
    ano_calendario: int = Field(default=2027, ge=2026, le=2030)
    possui_empregado: bool = False
    atividade_comercio_icms: bool = False
    atividade_servicos_iss: bool = True
    optante_hibrido_ibs_cbs: bool = False
    vende_para_governo: bool = False
    sujeito_fator_r: bool = False
    possui_perdao_lc238: bool = False
    dias_antecedencia_alerta: int = Field(default=3, ge=0, le=30)
    incluir_alerta_vespera: bool = True


class ObrigacaoCalendarioItem(BaseModel):
    """Obrigacao fiscal, trabalhista ou acessoria com data-limite e base legal."""

    codigo: str
    data_limite: date
    competencia: str
    titulo: str
    categoria: CategoriaObrigacao
    criticidade: CriticidadeObrigacao
    descricao: str
    multa_atraso_resumo: str
    base_legal: str
    url_oficial: str


class ChecklistObrigacaoItem(BaseModel):
    """Item de verificacao obrigatoria (DET ou NFS-e Padrao Nacional)."""

    codigo: str
    titulo: str
    obrigatorio_para_perfil: bool
    prazo_referencia: str
    acao_pratica: str
    risco_ou_multa: str
    url_oficial: str


class CalendarioObrigacoesResult(BaseModel):
    """Planejador anual personalizado, checklists DET/NFS-e e exportacao RFC 5545 .ics."""

    versao_tabela: str
    provisorio: bool
    porte_perfil: PorteCalendario
    ano_calendario: int
    total_eventos: int
    eventos_criticos: int
    total_eventos_mensais: int
    total_eventos_anuais_periodicos: int
    dias_antecedencia_alerta: int
    incluir_alerta_vespera: bool
    das_mensal_estimado_mei: Decimal
    multa_minima_declaracao_atraso: Decimal
    eventos: list[ObrigacaoCalendarioItem]
    checklist_det: list[ChecklistObrigacaoItem]
    checklist_nfse_nacional: list[ChecklistObrigacaoItem]
    ics_nome_arquivo: str
    ics_conteudo: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


RegimeSplitPayment = Literal["mei_das_fixo", "me_simples_unificado", "me_simples_hibrido"]


class CapitalGiroSplitInput(StrictZeroPIIModel):
    """Entrada anonima para simulador de ciclo financeiro (NCG) e Split Payment LC 214/2025."""

    regime_tributario: RegimeSplitPayment = "me_simples_hibrido"
    fase_reforma: FaseReformaTributaria = "vigente_2027_2028"
    faturamento_mensal: Decimal = Field(default=Decimal("40000.00"), gt=0, le=Decimal("400000.00"))
    margem_bruta_pct: Decimal = Field(
        default=Decimal("45.00"), ge=Decimal("5.00"), le=Decimal("95.00")
    )
    despesas_fixas_mensais: Decimal = Field(
        default=Decimal("8000.00"), ge=0, le=Decimal("300000.00")
    )
    aliquota_das_atual_pct: Decimal = Field(default=Decimal("6.00"), ge=0, le=Decimal("33.00"))
    pct_vendas_pix_avista: Decimal = Field(default=Decimal("40.00"), ge=0, le=Decimal("100.00"))
    pct_vendas_cartao_parcelado: Decimal = Field(
        default=Decimal("35.00"), ge=0, le=Decimal("100.00")
    )
    pct_vendas_boleto_prazo: Decimal = Field(default=Decimal("25.00"), ge=0, le=Decimal("100.00"))
    pme_dias: int = Field(default=30, ge=0, le=360)
    pmr_dias: int = Field(default=35, ge=0, le=360)
    pmp_dias: int = Field(default=25, ge=0, le=360)
    pct_insumos_com_credito: Decimal = Field(default=Decimal("70.00"), ge=0, le=Decimal("100.00"))
    prazo_compensacao_credito_dias: int = Field(default=15, ge=0, le=60)
    caixa_atual_disponivel: Decimal = Field(
        default=Decimal("15000.00"), ge=0, le=Decimal("2000000.00")
    )
    aliquota_iva_personalizada_pct: Decimal | None = Field(default=None, ge=0, le=Decimal("40.00"))

    @model_validator(mode="after")
    def _validate_payment_mix(self) -> CapitalGiroSplitInput:
        total = (
            self.pct_vendas_pix_avista
            + self.pct_vendas_cartao_parcelado
            + self.pct_vendas_boleto_prazo
        )
        if total > Decimal("100.00"):
            raise ValueError("A soma de Pix + Cartao + Boleto nao pode ultrapassar 100%.")
        return self


class ProjecaoMesSplit(BaseModel):
    """Fluxo mensal de transicao durante a virada do Split Payment (3 primeiros meses)."""

    mes_numero: int
    rotulo: str
    retencao_split_mes: Decimal
    credito_fornecedor_compensado_mes: Decimal
    pressao_caixa_transicao_mes: Decimal
    geracao_operacional_liquida_mes: Decimal
    saldo_caixa_final_mes: Decimal


class CapitalGiroSplitResult(BaseModel):
    """Resultado completo de ciclo financeiro, NCG classica, Split Payment e alerta ProCred."""

    versao_tabela: str
    provisorio: bool
    regime_tributario: RegimeSplitPayment
    fase_reforma: FaseReformaTributaria
    faturamento_mensal: Decimal
    cmv_mensal: Decimal
    despesas_fixas_mensais: Decimal
    pct_meios_eletronicos_split: Decimal
    pct_vendas_dinheiro_fora_split: Decimal
    ciclo_operacional_dias: int
    ciclo_financeiro_dias: int
    contas_a_receber_estimadas: Decimal
    estoques_estimados: Decimal
    fornecedores_a_pagar_estimados: Decimal
    ncg_antes_split: Decimal
    aliquota_ibs_cbs_aplicada_pct: Decimal
    ibs_cbs_bruto_retido_mensal: Decimal
    ibs_cbs_credito_fornecedores_mensal: Decimal
    ibs_cbs_liquido_mensal: Decimal
    tributo_mensal_total_estimado: Decimal
    perda_float_tributario_ncg: Decimal
    trava_credito_fornecedores_ncg: Decimal
    impacto_split_na_ncg: Decimal
    ncg_apos_split: Decimal
    impacto_split_se_hibrido_referencia: Decimal
    reserva_minima_recomendada: Decimal
    caixa_atual_disponivel: Decimal
    deficit_capital_giro: Decimal
    menor_saldo_caixa_transicao: Decimal
    possui_deficit_caixa: bool
    sugerir_credito_oficial_tool13: bool
    valor_credito_sugerido_tool13: Decimal
    projecao_transicao_3m: list[ProjecaoMesSplit]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 25: Validador Offline de XML (NFS-e Padrao Nacional & NF-e 2027)
# ---------------------------------------------------------------------------
TipoDocumentoXml = Literal["nfe", "nfce", "nfse_nacional"]
RegimeEmitenteXml = Literal[
    "mei_das_fixo",
    "me_simples_unificado",
    "me_simples_hibrido",
    "regime_normal",
]
TipoDestinatarioXml = Literal["pf_consumidor", "pj_b2b", "orgao_publico", "exterior"]
SeveridadeDiagnosticoXml = Literal["erro", "alerta", "ok"]
CategoriaDiagnosticoXml = Literal[
    "regime_crt",
    "csosn_cfop",
    "iss_nfse",
    "bitributacao_st_mono",
    "ibs_cbs_2027",
]
StatusGeralXml = Literal[
    "aprovado_sem_erros",
    "atencao_pendencias",
    "inconsistente_risco_rejeicao",
]


def _normalize_optional_code(v: object) -> object:
    if isinstance(v, str):
        cleaned = v.strip()
        return cleaned if cleaned != "" else None
    return v


class ItemXmlNfeResumo(StrictZeroPIIModel):
    """Resumo anonimizado de um item <det> de NF-e/NFC-e sem descricao ou PII."""

    numero_item: int = Field(default=1, ge=1, le=990)
    ncm: str = Field(default="61091000", pattern=r"^(\d{8}|\d{4}|\d{2})?$")
    cfop: str = Field(default="5102", pattern=r"^\d{4}$")
    csosn: str | None = Field(default="102", pattern=r"^(\d{3})?$")
    cst_icms: str | None = Field(default=None, pattern=r"^(\d{2})?$")
    cst_pis_cofins: str | None = Field(default="49", pattern=r"^(\d{2})?$")
    valor_item: Decimal = Field(default=Decimal("1000.00"), ge=0, le=Decimal("5000000.00"))
    possui_icms_st: bool = False
    possui_grupo_ibs_cbs: bool = False

    @model_validator(mode="before")
    @classmethod
    def _clean_blank_codes(cls, data: object) -> object:
        if isinstance(data, dict):
            out = dict(data)
            for key in ("csosn", "cst_icms", "cst_pis_cofins"):
                if key in out:
                    out[key] = _normalize_optional_code(out[key])
            if "ncm" in out and isinstance(out["ncm"], str):
                out["ncm"] = out["ncm"].strip()
            return out
        return data


class ValidadorXmlInput(StrictZeroPIIModel):
    """Entrada anonima e zero-PII para auditoria de XML NF-e/NFC-e/NFS-e Padrao Nacional."""

    tipo_documento: TipoDocumentoXml = "nfe"
    regime_emitente: RegimeEmitenteXml = "mei_das_fixo"
    tipo_destinatario: TipoDestinatarioXml = "pj_b2b"
    ano_competencia: int = Field(default=2027, ge=2025, le=2033)
    crt_informado: int | None = Field(default=4, ge=1, le=4)
    op_simp_nac: int | None = Field(default=None, ge=1, le=3)
    valor_total_documento: Decimal | None = Field(default=None, ge=0, le=Decimal("10000000.00"))
    c_trib_nac: str | None = Field(default=None, pattern=r"^(\d{6})?$")
    nbs: str | None = Field(default=None, pattern=r"^(\d{9})?$")
    iss_retido: bool = False
    exportacao_servico: bool = False
    possui_bloco_ibs_cbs: bool = False
    cst_ibs_cbs: str | None = Field(default=None, pattern=r"^(\d{3})?$")
    cclass_trib: str | None = Field(default=None, pattern=r"^(\d{6})?$")
    itens: list[ItemXmlNfeResumo] = Field(
        default_factory=lambda: [ItemXmlNfeResumo()],
        max_length=50,
    )

    @model_validator(mode="before")
    @classmethod
    def _clean_blank_fields(cls, data: object) -> object:
        if isinstance(data, dict):
            out = dict(data)
            for key in ("c_trib_nac", "nbs", "cst_ibs_cbs", "cclass_trib"):
                if key in out:
                    out[key] = _normalize_optional_code(out[key])
            if "valor_total_documento" in out and out["valor_total_documento"] == "":
                out["valor_total_documento"] = None
            return out
        return data


class DiagnosticoXmlItem(BaseModel):
    """Achado deterministico de conformidade fiscal do documento XML."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: str
    categoria: CategoriaDiagnosticoXml
    severidade: SeveridadeDiagnosticoXml
    item_referencia: int | None = None
    titulo: str
    detalhe: str
    recomendacao: str
    base_legal: str


class ValidadorXmlResult(BaseModel):
    """Resultado completo e zero-PII do Validador Offline de XML (Ferramenta 25)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    tipo_documento: TipoDocumentoXml
    regime_emitente: RegimeEmitenteXml
    tipo_destinatario: TipoDestinatarioXml
    ano_competencia: int
    valor_total_documento: Decimal
    total_itens_analisados: int
    total_erros: int
    total_alertas: int
    total_ok: int
    status_geral: StatusGeralXml
    possui_bloco_ibs_cbs: bool
    alerta_bitributacao_pgdas_tool16: bool
    receita_monofasica_identificada: Decimal
    receita_icms_st_identificada: Decimal
    receita_monofasico_e_st_identificada: Decimal
    receita_iss_retido_identificada: Decimal
    receita_tributacao_normal_estimada: Decimal
    diagnosticos: list[DiagnosticoXmlItem]
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 26: Raio-X Completo MEI/ME (Orquestrador Unificado)
# ---------------------------------------------------------------------------
EnquadramentoRaioX = Literal["mei_geral", "mei_caminhoneiro", "me_simples"]
AtividadeRaioX = Literal[
    "comercio",
    "industria",
    "servicos_anexo_3",
    "servicos_anexo_4",
    "servicos_anexo_5_fator_r",
    "transporte_passageiros",
    "transporte_cargas",
]
SeveridadeRaioX = Literal["critico", "alto", "moderado", "baixo"]
SaudeGeralRaioX = Literal["critico", "atencao", "saudavel"]
StatusModuloRaioX = Literal["ok", "atencao", "critico", "nao_aplicavel"]


class RaioXInput(StrictZeroPIIModel):
    """Entrada compacta e estritamente zero-PII para o Raio-X Completo MEI/ME."""

    enquadramento: EnquadramentoRaioX = "mei_geral"
    atividade_principal: AtividadeRaioX = "servicos_anexo_3"
    consulta_cnae_ou_ocupacao: str = Field(default="", max_length=120)
    faturamento_12m: Decimal = Field(
        default=Decimal("90000.00"),
        ge=ZERO,
        le=Decimal("4800000.00"),
    )
    meses_atividade_no_ano: int = Field(default=12, ge=1, le=12)
    meses_decorridos: int = Field(default=12, ge=1, le=12)
    ano_abertura: bool = False
    compras_mercadorias_ano: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("4800000.00"))
    despesas_operacionais_anuais: Decimal = Field(
        default=Decimal("12000.00"),
        ge=ZERO,
        le=Decimal("4800000.00"),
    )
    quantidade_empregados: int = Field(default=0, ge=0, le=50)
    folha_empregados_mensal: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("250000.00"))
    pro_labore_mensal: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("100000.00"))
    possui_escrituracao_contabil: bool = False
    pct_vendas_b2b: Decimal = Field(default=Decimal("50.00"), ge=ZERO, le=CEM)
    pct_receita_st_monofasico_ou_iss_retido: Decimal = Field(default=ZERO, ge=ZERO, le=CEM)
    possui_emprego_clt: bool = False
    salario_bruto_clt_mensal: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("100000.00"))
    demitido_sem_justa_causa_ou_pedindo_seguro: bool = False
    recebe_bolsa_familia: bool = False
    socio_outra_empresa_ou_servidor_federal: bool = False
    meses_das_atrasados_ou_perdoados_lc238: int = Field(default=0, ge=0, le=120)
    valor_divida_das_atraso: Decimal = Field(default=ZERO, ge=ZERO, le=Decimal("1000000.00"))
    recebeu_termo_exclusao: bool = False
    exporta_servicos: bool = False
    vende_para_governo: bool = False
    contribuicoes_inss_em_dia_total: int = Field(default=24, ge=0, le=600)
    meses_sem_contribuir_recentes: int = Field(default=0, ge=0, le=120)
    dependentes_irpf: int = Field(default=0, ge=0, le=20)


class RaioXItemAcao(BaseModel):
    """Item ranqueado de risco urgente ou economia imediata identificado no Raio-X."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    codigo: str
    tipo: Literal["risco", "economia"]
    severidade: SeveridadeRaioX
    titulo: str
    resumo: str
    impacto_financeiro_anual_brl: Decimal
    modulo_origem: str
    deep_link_fragment: str
    base_legal: str


class RaioXModuloResumo(BaseModel):
    """Resumo de execução de cada calculadora orquestrada no Raio-X."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    tool_id: str
    titulo: str
    aplicavel: bool
    status: StatusModuloRaioX
    indicador_chave: str
    resumo: str
    deep_link_fragment: str


class RaioXResult(BaseModel):
    """Diagnóstico unificado em 1 tela do Raio-X Completo MEI/ME (Ferramenta 26)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    data_referencia_utilizada: str
    enquadramento: EnquadramentoRaioX
    atividade_principal: AtividadeRaioX
    faturamento_12m: Decimal
    faturamento_mensal_medio: Decimal
    score_saude_fiscal: int = Field(ge=0, le=100)
    saude_geral: SaudeGeralRaioX
    total_modulos_executados: int
    total_riscos_identificados: int
    total_economias_identificadas: int
    risco_financeiro_anual_top3: Decimal
    economia_potencial_anual_top3: Decimal
    top_3_riscos: list[RaioXItemAcao]
    top_3_economias: list[RaioXItemAcao]
    todos_riscos: list[RaioXItemAcao]
    todas_economias: list[RaioXItemAcao]
    modulos: list[RaioXModuloResumo]
    proximos_prazos_criticos: list[StatutoryDeadline]
    minuta_dossie_contador: str
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


ModalidadeBuscaPncp = Literal["todas", "dispensa", "pregao"]
TagBuscaPncp = Literal[
    "todas",
    "exclusivo_me_epp",
    "art_18b",
    "contratamais",
    "srp",
    "ate_81k",
]


class PncpBuscaInput(StrictZeroPIIModel):
    """Parametros anonimos e zero-PII para consulta ao radar PNCP por UF."""

    uf: UfBrasil
    consulta: str = Field(default="", max_length=120)
    cnae_ou_ocupacao: str = Field(default="", max_length=120)
    grupo_setorial: str = Field(default="all", max_length=60)
    modalidade: ModalidadeBuscaPncp = "todas"
    tag: TagBuscaPncp = "todas"
    valor_maximo: Decimal | None = Field(
        default=None,
        gt=ZERO,
        le=Decimal("10000000.00"),
    )
    limite: int = Field(default=10, ge=1, le=25)


class PncpEditalResumo(BaseModel):
    """Resumo sanitizado e ranqueado de um edital aberto do PNCP."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    id: str
    uf: str
    municipio: str
    orgao: str
    objeto: str
    modalidade: str
    modalidade_label: str
    valor_estimado: Decimal
    encerramento_iso: str
    objeto_tipo: str
    tags: list[str]
    cnae_grupos: list[str]
    url_pncp: str
    aderencia_cnae_score: int | None = None
    aderencia_cnae_label: str | None = None
    termos_cnae_encontrados: list[str] = Field(default_factory=list)


class PncpBuscaResult(BaseModel):
    """Resultado estruturado da consulta ao feed aberto PNCP por UF."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    status: Literal["ok", "offline_fallback"]
    uf: UfBrasil
    atualizado_em: str | None
    fonte_url: str
    total_disponivel_uf: int
    total_filtrado: int
    editais: list[PncpEditalResumo]
    alertas: list[str]
    aviso_legal: str


__all__ = [
    "AnexoSimplesMe",
    "AnexoSimplesTodos",
    "AtividadeNanoMeiMe",
    "AtividadeRaioX",
    "AtividadeSimplesVsPresumido",
    "BaseDifalTipo",
    "BeneficioCarenciaItem",
    "BoletoSuspeitoTipo",
    "CalendarioFeriasDecimoTerceiro",
    "CalendarioObrigacoesInput",
    "CalendarioObrigacoesResult",
    "CanalVendaInput",
    "CanalVendaResultado",
    "CapagPgfn",
    "CapitalGiroSplitInput",
    "CapitalGiroSplitResult",
    "CategoriaDiagnosticoXml",
    "CategoriaMei",
    "CategoriaObrigacao",
    "CenarioFatorR",
    "CenarioNanoMeiMe",
    "CenarioReformaMe",
    "ChecklistHabilitacaoItem",
    "ChecklistObrigacaoItem",
    "CnaeLookupInput",
    "CnaeLookupResult",
    "CnaeMatchItem",
    "CodigoCanalVenda",
    "CodigoLinhaCredito",
    "CodigoModalidadeParcelamento",
    "CodigoParcelaSegregacao",
    "ComparativoMeiVsMe",
    "ComparativoNaturezaJuridica",
    "ComparativoRegimeEquipe",
    "ComprasPublicasInput",
    "ComprasPublicasResult",
    "ConflitoItem",
    "ConflitosMeiInput",
    "ConflitosMeiResult",
    "CreditoOficialInput",
    "CreditoOficialResult",
    "CriticidadeObrigacao",
    "CronogramaAdimplenciaItem",
    "DesenquadramentoInput",
    "DesenquadramentoResult",
    "DiagnosticoXmlItem",
    "EnquadramentoNanoMeiMe",
    "EnquadramentoRaioX",
    "ExportacaoServicosInput",
    "ExportacaoServicosResult",
    "FaseReformaTributaria",
    "FatorRInput",
    "FatorRResult",
    "FuncionarioMeiInput",
    "FuncionarioMeiResult",
    "GuiaOperacaoMeiInput",
    "GuiaOperacaoMeiResult",
    "IrpfAtividadeMei",
    "IrpfMeiInput",
    "IrpfMeiResult",
    "ItemXmlNfeResumo",
    "LinhaCreditoResumo",
    "ModalidadeBuscaPncp",
    "ModalidadeLicitacao",
    "ModalidadeParcelamento",
    "MoedaExportacao",
    "NanoempreendedorInput",
    "NanoempreendedorResult",
    "NaturezaJuridicaMe",
    "ObjetoLicitacao",
    "ObrigacaoCalendarioItem",
    "OcupacaoVedadaMatch",
    "OperacaoGuiaMei",
    "ParcelaResumo",
    "ParcelaSegregacaoPgdas",
    "ParcelamentoDividasInput",
    "ParcelamentoDividasResult",
    "PerdaoDividasInput",
    "PerdaoDividasResult",
    "PeriodicidadeDistribuicao",
    "PlanoInssAutonomo",
    "PncpBuscaInput",
    "PncpBuscaResult",
    "PncpEditalResumo",
    "PorteCalendario",
    "PorteCredito",
    "PorteExportacao",
    "PorteParcelamento",
    "PorteUnitEconomics",
    "PrecoNfseInput",
    "PrecoNfseResult",
    "PrevidenciaMeiInput",
    "PrevidenciaMeiResult",
    "ProjecaoMesSplit",
    "RaioXInput",
    "RaioXItemAcao",
    "RaioXModuloResumo",
    "RaioXResult",
    "RecomendacaoReformaMe",
    "ReformaTributariaMeInput",
    "ReformaTributariaMeResult",
    "RegimeEmitenteXml",
    "RegimeEmpregadorEquipe",
    "RegimeRecomendadoSp",
    "RegimeSplitPayment",
    "RescisaoEquipeInput",
    "RescisaoEquipeResult",
    "ResumoLucroPresumidoSp",
    "ResumoSimplesNacionalSp",
    "ResumoSocioRetirada",
    "ResumoTrctRescisao",
    "RetencaoDocumentalItem",
    "RetiradaSociosMeInput",
    "RetiradaSociosMeResult",
    "SaudeGeralRaioX",
    "SegregacaoPgdasInput",
    "SegregacaoPgdasResult",
    "SeveridadeDiagnosticoXml",
    "SeveridadeRaioX",
    "SexoPrevidencia",
    "SimplesVsPresumidoInput",
    "SimplesVsPresumidoResult",
    "SistemaAmortizacao",
    "SituacaoCnpjMei",
    "StatusBeneficioInss",
    "StatusBolsaFamiliaMei",
    "StatusConflitoItem",
    "StatusGeralConflitos",
    "StatusGeralXml",
    "StatusModuloRaioX",
    "StatusQualidadeSegurado",
    "StatusSeguroDesempregoMei",
    "TagBuscaPncp",
    "TipoClienteNf",
    "TipoDesligamentoTrct",
    "TipoDestinatarioXml",
    "TipoDocumentoXml",
    "TipoMeiPrevidencia",
    "TipoOperacaoNf",
    "UfBrasil",
    "UnitEconomicsDifalInput",
    "UnitEconomicsDifalResult",
    "ValidadorXmlInput",
    "ValidadorXmlResult",
]
