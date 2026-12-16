"""Verifica consistência de versão entre pyproject.toml, __init__.py, server.json e sw.js."""

from __future__ import annotations

import sys
from pathlib import Path

from ecobr_kit.versions import VersionCheckConfig, check_project_versions

ROOT_DIR = Path(__file__).resolve().parents[1]


def main() -> int:
    errors = check_project_versions(
        VersionCheckConfig(
            root=ROOT_DIR,
            init_file_rel="src/mei_br/__init__.py",
            server_json_rel="server.json",
            expected_mcp_name="io.github.vstiago/mei-br",
            readme_rel="README.md",
            require_mcp_name_in_readme=True,
            sw_js_rel="web/sw.js",
            sw_cache_prefix="mei-br-",
        )
    )
    if errors:
        for err in errors:
            print(f"ERRO DE VERSÃO: {err}", file=sys.stderr)
        return 1

    print("OK: versão unificada em pyproject, pacote, server.json e sw.js.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
