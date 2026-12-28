"""Política estrita Zero-PII delegada a ``ecobr_core.zero_pii`` (``BASE_ZERO_PII_POLICY``)."""

from __future__ import annotations

from ecobr_core.zero_pii import (
    BASE_ZERO_PII_POLICY,
    StrictZeroPIIModel,
)
from ecobr_core.zero_pii import (
    detect_pii_in_string as _detect_pii_in_string,
)

MEI_ZERO_PII_POLICY = BASE_ZERO_PII_POLICY
FORBIDDEN_PII_KEYS: frozenset[str] = MEI_ZERO_PII_POLICY.prohibited_keys


def detect_pii_in_string(value: str) -> str | None:
    """Detecta padrões de CPF, CNPJ, NIS, RG, chave NF-e, CEP, telefone, UUID ou e-mail."""
    return _detect_pii_in_string(value, policy=MEI_ZERO_PII_POLICY)


__all__ = [
    "FORBIDDEN_PII_KEYS",
    "MEI_ZERO_PII_POLICY",
    "StrictZeroPIIModel",
    "detect_pii_in_string",
]
