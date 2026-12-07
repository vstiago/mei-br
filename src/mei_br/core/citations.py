"""Modelos estruturados de citações legais, prazos estatutários, etapas práticas e aviso legal."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

AVISO_LEGAL_MEI = (
    "Resultado informativo baseado exclusivamente na legislação federal vigente aplicável ao MEI "
    "e à Microempresa (LC nº 123/2006, LC nº 238/2026, Lei nº 14.133/2021, Resoluções CGSN nº "
    "140/2018, 182/2025, 190/2026, 195/2026, 196/2026 e 198/2026 e Portaria Conjunta RFB/PGFN "
    "nº 740/2026) e nos dados anônimos informados. Regras estaduais/municipais (alvará, "
    "vigilância sanitária, ICMS/ST, ISS local), acordos/convenções coletivas (piso sindical) e "
    "situações cadastrais concretas devem ser confirmadas nos portais oficiais (Portal do "
    "Empreendedor, Receita Federal/PGMEI, PGFN Regularize, eSocial, Sebrae ou PNCP). Não "
    "constitui parecer contábil nem jurídico."
)


class LegalCitation(BaseModel):
    """Citação normativa estruturada a fonte oficial primária."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    norma: str = Field(min_length=1, description="Identificação oficial da norma ou lei.")
    dispositivo: str = Field(
        min_length=1,
        description="Artigo, parágrafo, inciso ou anexo específico.",
    )
    url_oficial: str | None = Field(
        default=None,
        description=(
            "URL oficial (Planalto, Receita Federal, PGFN, Portal do Empreendedor ou PNCP)."
        ),
    )
    resumo: str | None = Field(
        default=None,
        description="Síntese objetiva do comando normativo aplicável.",
    )


class StatutoryDeadline(BaseModel):
    """Prazo legal ou regulatório determinístico."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    descricao: str = Field(min_length=1, description="Descrição do prazo aplicável.")
    prazo_quantidade: int = Field(ge=0, description="Quantidade numérica na unidade legal.")
    unidade: Literal["dias_corridos", "dias_uteis", "meses", "anos"]
    data_limite: date | None = Field(
        default=None,
        description="Data-limite calculada quando aplicável.",
    )
    base_legal: str = Field(min_length=1, description="Base legal ou regulatória do prazo.")


class ActionStep(BaseModel):
    """Passo prático e acionável em canal oficial."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    ordem: int = Field(ge=1, description="Ordem sequencial recomendada da etapa.")
    canal: str = Field(min_length=1, description="Canal oficial recomendado.")
    acao: str = Field(min_length=1, description="Ação objetiva a realizar nessa etapa.")
    documentos_sugeridos: list[str] = Field(
        default_factory=list,
        description="Documentos ou comprovantes habitualmente solicitados.",
    )
    url_oficial: str | None = Field(
        default=None,
        description="Link oficial do canal de atendimento.",
    )


__all__ = [
    "AVISO_LEGAL_MEI",
    "ActionStep",
    "LegalCitation",
    "StatutoryDeadline",
]
