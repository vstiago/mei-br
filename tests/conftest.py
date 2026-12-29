"""Fixtures compartilhadas do pytest para mei-br."""

from __future__ import annotations

import pytest
from scripts.build_web_pages import stage_web_data


@pytest.fixture(scope="session", autouse=True)
def _stage_web_data_files() -> None:
    """Materializa anexo_xi.json e cnae_sectors.json de src/mei_br/data/ em web/data/."""
    stage_web_data()
