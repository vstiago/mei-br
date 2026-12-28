"""Tipos compartilhados e utilitários base para os modelos Pydantic v2 zero-PII."""

from __future__ import annotations

from typing import Literal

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
TipoMeiPrevidencia = Literal["mei_geral", "mei_caminhoneiro"]
FaseReformaTributaria = Literal["vigente_2027_2028", "pleno_2033"]
EstrategiaNfPf2027 = Literal[
    "nao_informada",
    "dasn_anual",
    "consolidada_mensal",
    "individual_por_operacao",
]

AtividadeSimplesVsPresumido = Literal[
    "comercio",
    "industria",
    "servicos_anexo_3",
    "servicos_anexo_4",
    "servicos_anexo_5_fator_r",
    "transporte_passageiros",
]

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


def _normalize_optional_code(v: object) -> object:
    if isinstance(v, str):
        cleaned = v.strip()
        return cleaned if cleaned != "" else None
    return v
