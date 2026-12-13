"""Utilitários de aritmética exata em centavos (`Decimal` + `ROUND_HALF_UP`) e datas úteis."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

ZERO = Decimal("0.00")
CEM = Decimal("100")
CENTAVOS = Decimal("0.01")


def quantize_brl(value: Decimal) -> Decimal:
    """Arredonda um Decimal para 2 casas decimais usando `ROUND_HALF_UP`."""
    return value.quantize(CENTAVOS, rounding=ROUND_HALF_UP)


def format_brl(value: Decimal) -> str:
    """Formata um valor monetário no padrão brasileiro (ex.: `R$ 1.234,56`)."""
    q = quantize_brl(value)
    neg = q < ZERO
    abs_q = -q if neg else q
    raw = f"{abs_q:,.2f}"
    br = raw.replace(",", "_").replace(".", ",").replace("_", ".")
    return f"-R$ {br}" if neg else f"R$ {br}"


def next_business_day_weekend_only(dt: date) -> date:
    """Prorroga sábado ou domingo para a segunda-feira seguinte (Res. CGSN 140 art. 40 § 3º)."""
    wd = dt.weekday()  # Monday=0 ... Saturday=5, Sunday=6
    if wd == 5:
        return dt + timedelta(days=2)
    if wd == 6:
        return dt + timedelta(days=1)
    return dt


def prev_business_day_weekend_only(dt: date) -> date:
    """Antecipa sábado ou domingo para a sexta-feira anterior (FGTS Digital / eSocial / DET)."""
    wd = dt.weekday()  # Monday=0 ... Saturday=5, Sunday=6
    if wd == 5:
        return dt - timedelta(days=1)
    if wd == 6:
        return dt - timedelta(days=2)
    return dt


__all__ = [
    "CEM",
    "CENTAVOS",
    "ZERO",
    "format_brl",
    "next_business_day_weekend_only",
    "prev_business_day_weekend_only",
    "quantize_brl",
]
