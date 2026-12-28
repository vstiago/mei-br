"""Modelos Pydantic v2 Operacionais e Trabalhistas (Tools 9, 12, 13, 15, 21-24)."""

from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from mei_br.core.citations import ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO
from mei_br.core.zero_pii import StrictZeroPIIModel
from mei_br.models._base import (
    EstrategiaNfPf2027,
    FaseReformaTributaria,
    TipoMeiPrevidencia,
    UfBrasil,
)

# ---------------------------------------------------------------------------
# Tool 9: Previdência do MEI, Carências & GPS 1910
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 12: Conflitos do MEI (CLT, INSS, Seguro-Desemprego & Bolsa Família)
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 13: Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Mercado)
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 15: Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar, Baixar)
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 21: Unit Economics por Canal & DIFAL Interestadual
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 22: Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Tool 23: Calendário Fiscal & Trabalhista Personalizado (.ics)
# ---------------------------------------------------------------------------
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
    estrategia_nf_pf_2027: EstrategiaNfPf2027 = "nao_informada"
    dia_fechamento_nf_consolidada: int | None = Field(default=None, ge=1, le=28)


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


# ---------------------------------------------------------------------------
# Tool 24: Capital de Giro (Ciclo Financeiro) & Split Payment (LC 214/2025)
# ---------------------------------------------------------------------------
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
# Tool 27: Importação de Produtos (RTS / DUIMP + NCM + 5 Regimes)
# ---------------------------------------------------------------------------
RegimeImportacao = Literal[
    "mei",
    "me_simples_unificado",
    "me_simples_hibrido",
    "lucro_presumido",
    "lucro_real",
]
ModalidadeImportacao = Literal["auto", "rts_importa_facil", "formal_duimp"]
ModalidadeImportacaoEfetiva = Literal["rts_importa_facil", "formal_duimp"]
ViaTransporteImportacao = Literal[
    "aereo",
    "maritimo",
    "courier_expresso",
    "postal_correios",
    "rodoviario",
]
MoedaImportacao = Literal["USD", "EUR", "CNY", "GBP"]
DestinacaoImportacao = Literal["revenda", "insumo_industrializacao", "uso_consumo_ativo"]
FaseReformaImportacao = Literal["atual_vigente", "transicao_2027", "pleno_2033"]
FaseReformaImportacaoEfetiva = Literal["legado_2026", "transicao_2027", "pleno_2033"]
RadarSiscomexModalidade = Literal[
    "dispensado_importa_facil",
    "limitada_50k",
    "limitada_150k",
    "ilimitada",
]


class NcmMatchResumo(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    ncm: str
    ncm_formatado: str
    capitulo: str
    categoria: str
    descricao: str
    ii_pct: Decimal
    ipi_pct: Decimal
    pis_imp_pct: Decimal
    cofins_imp_pct: Decimal
    cofins_adicional_pct: Decimal
    imune_livros: bool
    orgaos_anuentes: list[str]
    observacao: str


class ComparativoRegimeImportacao(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    regime: RegimeImportacao
    rotulo: str
    desembolso_desembaraco_brl: Decimal
    credito_icms_brl: Decimal
    credito_ipi_brl: Decimal
    credito_pis_cofins_brl: Decimal
    credito_ibs_cbs_brl: Decimal
    creditos_totais_brl: Decimal
    custo_efetivo_total_brl: Decimal
    custo_efetivo_unitario_brl: Decimal
    economia_vs_simples_unificado_brl: Decimal
    observacao: str


class ImportacaoProdutosInput(StrictZeroPIIModel):
    """Entrada anônima para simulação de importação de produtos (RTS/DUIMP + 5 regimes)."""

    regime_tributario: RegimeImportacao = "me_simples_unificado"
    modalidade: ModalidadeImportacao = "auto"
    via_transporte: ViaTransporteImportacao = "aereo"
    moeda: MoedaImportacao = "USD"
    cotacao_cambio: Decimal = Field(
        default=Decimal("5.80"), ge=Decimal("0.01"), le=Decimal("50.00")
    )
    cotacao_usd_referencia: Decimal | None = Field(
        default=None, ge=Decimal("0.01"), le=Decimal("50.00")
    )
    valor_fob_moeda: Decimal = Field(default=Decimal("2000.00"), ge=Decimal("0.01"))
    frete_internacional_moeda: Decimal = Field(default=Decimal("300.00"), ge=ZERO)
    seguro_internacional_moeda: Decimal = Field(default=Decimal("20.00"), ge=ZERO)
    quantidade_unidades: int = Field(default=100, ge=1, le=10_000_000)
    uf_destino: UfBrasil = "SP"
    incluir_fecp_destino: bool = True
    ncm_consulta: str = Field(default="", max_length=120)
    aliquota_ii_pct: Decimal | None = Field(default=None, ge=ZERO, le=Decimal("100.00"))
    aliquota_ipi_pct: Decimal | None = Field(default=None, ge=ZERO, le=Decimal("100.00"))
    aliquota_pis_importacao_pct: Decimal | None = Field(default=None, ge=ZERO, le=Decimal("50.00"))
    aliquota_cofins_importacao_pct: Decimal | None = Field(
        default=None, ge=ZERO, le=Decimal("50.00")
    )
    aliquota_cofins_adicional_pct: Decimal | None = Field(
        default=None, ge=ZERO, le=Decimal("20.00")
    )
    quantidade_adicoes_duimp: int = Field(default=1, ge=1, le=200)
    despesas_aduaneiras_brl: Decimal = Field(default=ZERO, ge=ZERO)
    honorarios_despachante_frete_interno_brl: Decimal = Field(default=ZERO, ge=ZERO)
    iof_cambio_pct: Decimal = Field(default=Decimal("0.38"), ge=ZERO, le=Decimal("10.00"))
    spread_cambio_pct: Decimal = Field(default=Decimal("1.50"), ge=ZERO, le=Decimal("20.00"))
    fase_reforma: FaseReformaImportacao = "atual_vigente"
    faturamento_anual_mei_estimado: Decimal | None = Field(default=None, ge=ZERO)
    compras_ano_ja_realizadas_brl: Decimal = Field(default=ZERO, ge=ZERO)
    operacoes_semestre_estimadas: int = Field(default=1, ge=1, le=100)
    destinacao: DestinacaoImportacao = "revenda"

    @model_validator(mode="after")
    def _validate_positive_fob_brl(self) -> ImportacaoProdutosInput:
        fob_brl = (self.valor_fob_moeda * self.cotacao_cambio).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        if fob_brl < Decimal("0.01"):
            raise ValueError(
                "Valor FOB convertido em reais (valor_fob_moeda * cotacao_cambio) "
                "deve ser pelo menos R$ 0,01."
            )
        return self


class ImportacaoProdutosResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    regime_tributario: RegimeImportacao
    modalidade_efetiva: ModalidadeImportacaoEfetiva
    via_transporte: ViaTransporteImportacao
    moeda: MoedaImportacao
    uf_destino: UfBrasil
    destinacao: DestinacaoImportacao
    fase_reforma_efetiva: FaseReformaImportacaoEfetiva
    ncm_encontrado: NcmMatchResumo | None
    ncm_sugestoes: list[NcmMatchResumo]
    imune_livros: bool
    orgaos_anuentes: list[str]
    valor_fob_brl: Decimal
    frete_internacional_brl: Decimal
    seguro_internacional_brl: Decimal
    valor_aduaneiro_brl: Decimal
    valor_aduaneiro_usd: Decimal
    custo_spread_cambio_brl: Decimal
    custo_iof_cambio_brl: Decimal
    custo_cambio_total_brl: Decimal
    aliquota_ii_aplicada_pct: Decimal
    aliquota_ipi_aplicada_pct: Decimal
    aliquota_pis_aplicada_pct: Decimal
    aliquota_cofins_aplicada_pct: Decimal
    aliquota_cofins_adicional_aplicada_pct: Decimal
    aliquota_icms_interna_uf_pct: Decimal
    aliquota_fecp_uf_pct: Decimal
    aliquota_icms_total_uf_pct: Decimal
    aliquota_cbs_aplicada_pct: Decimal
    aliquota_ibs_aplicada_pct: Decimal
    valor_ii_brl: Decimal
    valor_ipi_brl: Decimal
    valor_pis_importacao_brl: Decimal
    valor_cofins_importacao_brl: Decimal
    valor_cofins_adicional_brl: Decimal
    valor_afrmm_brl: Decimal
    valor_tum_mercante_brl: Decimal
    valor_taxa_siscomex_brl: Decimal
    base_calculo_icms_brl: Decimal
    valor_icms_importacao_brl: Decimal
    base_calculo_ibs_cbs_brl: Decimal
    valor_cbs_importacao_brl: Decimal
    valor_ibs_importacao_brl: Decimal
    total_tributos_aduaneiros_brl: Decimal
    despesas_aduaneiras_brl: Decimal
    honorarios_despachante_frete_interno_brl: Decimal
    desembolso_total_brl: Decimal
    desembolso_unitario_brl: Decimal
    creditos_recuperaveis_regime_brl: Decimal
    custo_efetivo_total_brl: Decimal
    custo_efetivo_unitario_brl: Decimal
    multiplicador_sobre_fob: Decimal
    carga_tributaria_sobre_cif_pct: Decimal
    volume_semestral_usd: Decimal
    radar_modalidade: RadarSiscomexModalidade
    exige_radar_siscomex: bool
    compras_projetadas_ano_mei_brl: Decimal
    teto_compras_80_mei_brl: Decimal
    percentual_compras_sobre_receita_mei_pct: Decimal
    excede_trava_80_mei: bool
    comparativo_regimes: list[ComparativoRegimeImportacao]
    regime_menor_custo_efetivo: RegimeImportacao
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str


# ---------------------------------------------------------------------------
# Tool 28: Exportação de Produtos (Exporta Fácil / DU-E, NCM & 5 Regimes)
# ---------------------------------------------------------------------------
RegimeExportacaoProdutos = Literal[
    "mei",
    "me_simples_unificado",
    "me_simples_hibrido",
    "lucro_presumido",
    "lucro_real",
]
AtividadeExportacaoProdutos = Literal["comercio_anexo_1", "industria_anexo_2"]
ModalidadeExportacao = Literal["auto", "exporta_facil", "formal_due"]
ModalidadeExportacaoEfetiva = Literal["exporta_facil", "formal_due"]
ViaTransporteExportacao = Literal[
    "aereo",
    "maritimo",
    "courier_expresso",
    "postal_correios",
    "rodoviario",
]
MoedaExportacaoProdutos = Literal["USD", "EUR", "GBP", "CNY"]
FaseReformaExportacao = Literal["atual_vigente", "transicao_2027", "pleno_2033"]
FaseReformaExportacaoEfetiva = Literal["legado_2026", "transicao_2027", "pleno_2033"]
RadarExportacaoStatus = Literal["dispensado_exporta_facil", "radar_sem_limite_exportacao"]


class ComparativoRegimeExportacao(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    regime: RegimeExportacaoProdutos
    rotulo: str
    tributos_exportacao_brl: Decimal
    creditos_insumos_recuperaveis_brl: Decimal
    receita_liquida_operacao_brl: Decimal
    margem_liquida_operacao_pct: Decimal
    carga_tributaria_efetiva_pct: Decimal
    economia_vs_venda_interna_brl: Decimal
    observacao: str


class ExportacaoProdutosInput(StrictZeroPIIModel):
    """Entrada anônima para simulação de exportação de produtos (Exporta Fácil / DU-E)."""

    regime_tributario: RegimeExportacaoProdutos = "me_simples_unificado"
    atividade: AtividadeExportacaoProdutos = "comercio_anexo_1"
    modalidade: ModalidadeExportacao = "auto"
    via_transporte: ViaTransporteExportacao = "courier_expresso"
    moeda: MoedaExportacaoProdutos = "USD"
    cotacao_cambio: Decimal = Field(
        default=Decimal("5.80"), ge=Decimal("0.01"), le=Decimal("50.00")
    )
    cotacao_usd_referencia: Decimal | None = Field(
        default=None, ge=Decimal("0.01"), le=Decimal("50.00")
    )
    valor_fob_moeda: Decimal = Field(default=Decimal("5000.00"), ge=Decimal("0.01"))
    quantidade_unidades: int = Field(default=100, ge=1, le=10_000_000)
    uf_origem: UfBrasil = "SP"
    ncm_consulta: str = Field(default="", max_length=120)
    custo_mercadoria_insumos_brl: Decimal = Field(default=Decimal("12000.00"), ge=ZERO)
    despesas_exportacao_logistica_brl: Decimal = Field(default=Decimal("1200.00"), ge=ZERO)
    spread_cambio_pct: Decimal = Field(default=Decimal("1.00"), ge=ZERO, le=Decimal("20.00"))
    tarifa_fechamento_cambio_brl: Decimal = Field(default=ZERO, ge=ZERO)
    operacoes_ano_estimadas: int = Field(default=6, ge=1, le=365)
    faturamento_mercado_interno_12m: Decimal = Field(default=Decimal("120000.00"), ge=ZERO)
    rbt12_exportacao_atual: Decimal | None = Field(default=None, ge=ZERO)
    possui_insumos_importados: bool = False
    custo_insumos_importados_brl: Decimal = Field(default=ZERO, ge=ZERO)
    aliquota_credito_insumos_pct: Decimal | None = Field(default=None, ge=ZERO, le=Decimal("40.00"))
    fase_reforma: FaseReformaExportacao = "atual_vigente"

    @model_validator(mode="after")
    def _validate_positive_fob_brl(self) -> ExportacaoProdutosInput:
        fob_moeda = self.valor_fob_moeda.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        cotacao = self.cotacao_cambio.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        fob_brl = (fob_moeda * cotacao).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if fob_brl < Decimal("0.01"):
            raise ValueError(
                "Valor FOB convertido em reais (valor_fob_moeda * cotacao_cambio) "
                "deve ser pelo menos R$ 0,01."
            )
        return self


class ExportacaoProdutosResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    versao_tabela: str
    provisorio: bool
    regime_tributario: RegimeExportacaoProdutos
    atividade: AtividadeExportacaoProdutos
    modalidade_efetiva: ModalidadeExportacaoEfetiva
    via_transporte: ViaTransporteExportacao
    moeda: MoedaExportacaoProdutos
    uf_origem: UfBrasil
    fase_reforma_efetiva: FaseReformaExportacaoEfetiva
    ncm_encontrado: NcmMatchResumo | None
    ncm_sugestoes: list[NcmMatchResumo]
    orgaos_anuentes: list[str]
    valor_fob_brl: Decimal
    valor_fob_usd: Decimal
    custo_spread_cambio_brl: Decimal
    custo_iof_cambio_brl: Decimal
    tarifa_fechamento_cambio_brl: Decimal
    custo_cambio_total_brl: Decimal
    valor_liquido_cambio_brl: Decimal
    tributos_venda_interna_equivalente_brl: Decimal
    tributos_exportacao_brl: Decimal
    economia_imunidades_operacao_brl: Decimal
    fracao_segregada_pgdas_pct: Decimal
    creditos_insumos_recuperaveis_brl: Decimal
    estimativa_reintegra_brl: Decimal
    estimativa_economia_drawback_brl: Decimal
    custo_mercadoria_insumos_brl: Decimal
    despesas_exportacao_logistica_brl: Decimal
    lucro_operacional_liquido_brl: Decimal
    lucro_unitario_brl: Decimal
    margem_liquida_pct: Decimal
    carga_tributaria_efetiva_pct: Decimal
    radar_status: RadarExportacaoStatus
    exige_radar_siscomex: bool
    receita_exportacao_anual_projetada_brl: Decimal
    faturamento_mercado_interno_12m_brl: Decimal
    faturamento_global_anual_projetado_brl: Decimal
    teto_adicional_exportacao_simples_brl: Decimal
    excede_teto_mei: bool
    excede_teto_interno_simples: bool
    excede_teto_exportacao_simples: bool
    comparativo_regimes: list[ComparativoRegimeExportacao]
    regime_maior_margem: RegimeExportacaoProdutos
    alertas: list[str]
    prazos: list[StatutoryDeadline]
    passos_praticos: list[ActionStep]
    fundamento_legal: list[LegalCitation]
    aviso_legal: str
