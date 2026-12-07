"""Política estrita zero-PII: rejeição de identificadores pessoais e empresariais."""

from __future__ import annotations

import re
from typing import Any

from pydantic import BaseModel, ConfigDict, model_validator

FORBIDDEN_PII_KEYS: frozenset[str] = frozenset(
    {
        "cnpj",
        "cpf",
        "nis",
        "pis",
        "pasep",
        "nit",
        "nome",
        "name",
        "nome_completo",
        "razao_social",
        "nome_fantasia",
        "endereco",
        "address",
        "cep",
        "email",
        "telefone",
        "celular",
        "whatsapp",
        "rg",
        "inscricao_estadual",
        "ie",
        "inscricao_municipal",
        "im",
        "chave_nfe",
        "numero_nfe",
        "chave_nfse",
        "numero_nfse",
        "chave_pix",
        "pix",
        "conta_bancaria",
        "numero_conta",
        "agencia",
        "numero_cartao",
        "cartao_credito",
        "cvv",
        "codigo_acesso_simples",
        "codigo_acesso",
        "esocial_codigo",
        "codigo_acesso_esocial",
        "numero_dae",
        "nis_empregado",
        "codigo_barras",
        "linha_digitavel",
        "titulo_eleitoral",
        "numero_autos",
        "processo_judicial",
        "numero_recibo_dasn",
        "senha",
        "token",
    }
)

_FORMATTED_CPF_RE = re.compile(r"\b\d{3}\.\d{3}\.\d{3}-\d{2}\b")
_FORMATTED_CNPJ_RE = re.compile(r"\b\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}\b")
_ELEVEN_DIGITS_RE = re.compile(r"(?<!\d)\d{11}(?!\d)")
_FOURTEEN_DIGITS_RE = re.compile(r"(?<!\d)\d{14}(?!\d)")
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def detect_pii_in_string(value: str) -> str | None:
    """Detecta padrões de CPF, CNPJ, telefone de 11 dígitos ou e-mail em strings."""
    if _FORMATTED_CPF_RE.search(value):
        return "Possível CPF formatado detectado no texto."
    if _FORMATTED_CNPJ_RE.search(value):
        return "Possível CNPJ formatado detectado no texto."
    if _FOURTEEN_DIGITS_RE.search(value):
        return "Sequência de 14 dígitos (possível CNPJ/chave) detectada no texto."
    if _ELEVEN_DIGITS_RE.search(value):
        return "Sequência de 11 dígitos (possível CPF/NIS/telefone) detectada no texto."
    if _EMAIL_RE.search(value):
        return "Possível endereço de e-mail detectado no texto."
    return None


def _scan_value(val: Any) -> None:
    if isinstance(val, str):
        reason = detect_pii_in_string(val)
        if reason is not None:
            raise ValueError(
                f"Dado pessoal/identificador rejeitado pela política zero-PII: {reason}"
            )
    elif isinstance(val, list | tuple):
        for item in val:
            _scan_value(item)
    elif isinstance(val, dict):
        for k, v in val.items():
            normalized = str(k).strip().lower()
            if normalized in FORBIDDEN_PII_KEYS:
                raise ValueError(
                    f"Campo identificador rejeitado pela política zero-PII: '{k}'. "
                    "Nunca informe CNPJ, CPF, razão social, endereço ou dados pessoais."
                )
            _scan_value(v)


class StrictZeroPIIModel(BaseModel):
    """Base estrita que proíbe campos extras e rejeita chaves ou padrões de PII."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        validate_default=True,
    )

    @model_validator(mode="before")
    @classmethod
    def _reject_pii_payload(cls, data: Any) -> Any:
        if isinstance(data, dict):
            _scan_value(data)
        return data


__all__ = [
    "FORBIDDEN_PII_KEYS",
    "StrictZeroPIIModel",
    "detect_pii_in_string",
]
