"""Política estrita Zero-PII delegada a ``ecobr_core.zero_pii`` (``BASE_ZERO_PII_POLICY``)."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ecobr_core.zero_pii import BASE_ZERO_PII_POLICY
from ecobr_core.zero_pii import detect_pii_in_string as _detect_pii_in_string
from ecobr_core.zero_pii import scan_payload_zero_pii as _scan_payload_zero_pii
from pydantic import BaseModel, ConfigDict, model_validator

# Campos de negócio legítimos (percentuais, enum e códigos fiscais) que contêm tokens
# como "pix", "pis" ou "cnpj" sem carregar identificadores reais. O valor segue sendo varrido.
_MEI_ALLOWED_BUSINESS_KEYS: frozenset[str] = frozenset(
    {
        "pct_vendas_pix_avista",
        "aliquota_pis_importacao_pct",
        "cst_pis_cofins",
        "situacao_atual_cnpj",
        "receita_monofasico_pis_cofins_mensal",
    }
)

MEI_ZERO_PII_POLICY = BASE_ZERO_PII_POLICY.extend(allowed_keys=_MEI_ALLOWED_BUSINESS_KEYS)
FORBIDDEN_PII_KEYS: frozenset[str] = MEI_ZERO_PII_POLICY.prohibited_keys


def detect_pii_in_string(value: str) -> str | None:
    """Detecta padrões de CPF, CNPJ, NIS, RG, chave NF-e, CEP, telefone, UUID ou e-mail."""
    return _detect_pii_in_string(value, policy=MEI_ZERO_PII_POLICY)


class StrictZeroPIIModel(BaseModel):
    """Base estrita vinculada à ``MEI_ZERO_PII_POLICY`` (``extra='forbid'``)."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        validate_default=True,
    )

    @model_validator(mode="before")
    @classmethod
    def _reject_pii_payload(cls, data: Any) -> Any:
        if isinstance(data, BaseModel):
            _scan_payload_zero_pii(data.model_dump(), policy=MEI_ZERO_PII_POLICY)
        elif isinstance(data, Mapping):
            _scan_payload_zero_pii(data, policy=MEI_ZERO_PII_POLICY)
        return data


__all__ = [
    "FORBIDDEN_PII_KEYS",
    "MEI_ZERO_PII_POLICY",
    "StrictZeroPIIModel",
    "detect_pii_in_string",
]
