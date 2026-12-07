"""Compila tabelas TOML em `web/data/params.json` e espelha `web/data/anexo_xi.json`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from mei_br.params import load_all_parameter_versions, load_anexo_xi_catalog

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DATA_DIR = ROOT_DIR / "web" / "data"
PARAMS_OUT = WEB_DATA_DIR / "params.json"
ANEXO_XI_OUT = WEB_DATA_DIR / "anexo_xi.json"


def render_params_json() -> str:
    """Serializa todas as versões normativas TOML em JSON determinístico."""
    versions = load_all_parameter_versions()
    payload = {
        "generated_from": "src/mei_br/data/*.toml",
        "versions": [item.model_dump(mode="json") for item in versions],
    }
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def render_anexo_xi_json() -> str:
    """Serializa o catálogo Anexo XI em JSON determinístico para o app estático."""
    catalog = load_anexo_xi_catalog()
    return json.dumps(catalog.model_dump(mode="json"), ensure_ascii=False, indent=2) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Exporta JSONs estáticos para web/data/.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verifica sem sobrescrever se web/data/*.json está sincronizado.",
    )
    args = parser.parse_args()

    expected_params = render_params_json()
    expected_anexo = render_anexo_xi_json()

    if args.check:
        ok = True
        for path, expected in ((PARAMS_OUT, expected_params), (ANEXO_XI_OUT, expected_anexo)):
            if not path.is_file() or path.read_text(encoding="utf-8") != expected:
                print(f"DESINCRONIZADO: {path}", file=sys.stderr)
                ok = False
        if not ok:
            print("Execute: uv run python scripts/export_web_params.py", file=sys.stderr)
            return 1
        print("OK: web/data/params.json e web/data/anexo_xi.json sincronizados.")
        return 0

    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)
    PARAMS_OUT.write_text(expected_params, encoding="utf-8")
    ANEXO_XI_OUT.write_text(expected_anexo, encoding="utf-8")
    print(f"OK: escritos {PARAMS_OUT} e {ANEXO_XI_OUT}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
