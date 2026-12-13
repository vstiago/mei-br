"""Modelos Pydantic v2 de Auditoria XML, Orquestrador Raio-X e Radar PNCP."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from mei_br.core.citations import ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO
from mei_br.core.zero_pii import StrictZeroPIIModel
from mei_br.models._base import UfBrasil, _normalize_optional_code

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


# ---------------------------------------------------------------------------
# Radar PNCP Zero-PII
# ---------------------------------------------------------------------------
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
