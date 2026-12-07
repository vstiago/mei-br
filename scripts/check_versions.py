"""Verifica consistência de versão entre pyproject.toml, __init__.py, server.json e sw.js."""

from __future__ import annotations

import json
import re
import sys
import tomllib
from pathlib import Path

from mei_br import __version__

ROOT_DIR = Path(__file__).resolve().parents[1]


def main() -> int:
    pyproject_data = tomllib.loads((ROOT_DIR / "pyproject.toml").read_text(encoding="utf-8"))
    pyproject_version = str(pyproject_data["project"]["version"])

    server_data = json.loads((ROOT_DIR / "server.json").read_text(encoding="utf-8"))
    server_version = str(server_data["version"])
    pkg_version = str(server_data["packages"][0]["version"])

    sw_text = (ROOT_DIR / "web" / "sw.js").read_text(encoding="utf-8")
    sw_match = re.search(r'CACHE_NAME\s*=\s*["\']mei-br-v([^"\']+)["\']', sw_text)
    sw_version = sw_match.group(1) if sw_match else ""

    errors: list[str] = []
    if __version__ != pyproject_version:
        errors.append(f"__init__.py ({__version__}) != pyproject.toml ({pyproject_version})")
    if server_version != pyproject_version or pkg_version != pyproject_version:
        errors.append(
            f"server.json ({server_version}/{pkg_version}) != pyproject.toml ({pyproject_version})"
        )
    if sw_version != pyproject_version:
        errors.append(f"web/sw.js ({sw_version}) != pyproject.toml ({pyproject_version})")

    if errors:
        for err in errors:
            print(f"ERRO DE VERSÃO: {err}", file=sys.stderr)
        return 1

    print(f"OK: versão unificada {pyproject_version} em pyproject, pacote, server.json e sw.js.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
