"""Modelos de citações legais delegados a ``ecobr_core.citations`` e aviso legal MEI."""

from __future__ import annotations

from typing import Any

from ecobr_core.citations import ActionStep
from ecobr_core.citations import LegalCitation as _CoreLegalCitation
from ecobr_core.citations import StatutoryDeadline as _CoreStatutoryDeadline
from pydantic import SerializerFunctionWrapHandler, model_serializer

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


class LegalCitation(_CoreLegalCitation):
    """``ecobr_core.citations.LegalCitation`` omitindo ``provisional: False`` no JSON legado."""

    @model_serializer(mode="wrap")
    def _serialize_legacy(self, handler: SerializerFunctionWrapHandler) -> Any:
        data: Any = handler(self)
        if isinstance(data, dict) and not self.provisional:
            data.pop("provisional", None)
        return data


class StatutoryDeadline(_CoreStatutoryDeadline):
    """``ecobr_core.citations.StatutoryDeadline`` omitindo ``provisional: False`` no JSON."""

    @model_serializer(mode="wrap")
    def _serialize_legacy(self, handler: SerializerFunctionWrapHandler) -> Any:
        data: Any = handler(self)
        if isinstance(data, dict) and not self.provisional:
            data.pop("provisional", None)
        return data


__all__ = [
    "AVISO_LEGAL_MEI",
    "ActionStep",
    "LegalCitation",
    "StatutoryDeadline",
]
