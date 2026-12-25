"""Compila tabelas TOML em `web/data/params.json` e espelha `web/data/anexo_xi.json`."""

from __future__ import annotations

import argparse
import json
import sys
from importlib import resources
from pathlib import Path

from mei_br.params import (
    load_all_parameter_versions,
    load_anexo_xi_catalog,
    load_ncm_comex_catalog,
)

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DATA_DIR = ROOT_DIR / "web" / "data"
PARAMS_OUT = WEB_DATA_DIR / "params.json"
ANEXO_XI_OUT = WEB_DATA_DIR / "anexo_xi.json"
CNAE_SECTORS_OUT = WEB_DATA_DIR / "cnae_sectors.json"
CNAE_SECTORS_JS_OUT = WEB_DATA_DIR / "cnae-sectors.js"
NCM_COMEX_OUT = WEB_DATA_DIR / "ncm_comex.json"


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


def render_ncm_comex_json() -> str:
    """Serializa o catálogo offline de NCM (`ncm_comex.json`) para o app estático."""
    catalog = load_ncm_comex_catalog()
    return json.dumps(catalog.model_dump(mode="json"), ensure_ascii=False, indent=2) + "\n"


def render_cnae_sectors_json() -> str:
    """Serializa grupos setoriais CNAE do pacote para `web/data/cnae_sectors.json`."""
    raw = resources.files("mei_br.data").joinpath("cnae_sectors.json").read_text(encoding="utf-8")
    data = json.loads(raw)
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def render_cnae_sectors_js() -> str:
    """Gera módulo ES `web/data/cnae-sectors.js` a partir de `src/mei_br/data/cnae_sectors.json`."""
    json_body = render_cnae_sectors_json().rstrip("\n")
    return (
        "// Gerado automaticamente por scripts/export_web_params.py "
        "a partir de src/mei_br/data/cnae_sectors.json.\n"
        f"export const CNAE_SECTORS_DATA = {json_body};\n"
    )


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
    expected_sectors = render_cnae_sectors_json()
    expected_sectors_js = render_cnae_sectors_js()
    expected_ncm = render_ncm_comex_json()

    targets = (
        (PARAMS_OUT, expected_params),
        (ANEXO_XI_OUT, expected_anexo),
        (CNAE_SECTORS_OUT, expected_sectors),
        (CNAE_SECTORS_JS_OUT, expected_sectors_js),
        (NCM_COMEX_OUT, expected_ncm),
    )

    if args.check:
        ok = True
        for path, expected in targets:
            if not path.is_file() or path.read_text(encoding="utf-8") != expected:
                print(f"DESINCRONIZADO: {path}", file=sys.stderr)
                ok = False
        if not ok:
            print("Execute: uv run python scripts/export_web_params.py", file=sys.stderr)
            return 1
        print(
            "OK: web/data/params.json, anexo_xi.json, cnae_sectors.json, "
            "cnae-sectors.js e ncm_comex.json sincronizados."
        )
        return 0

    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)
    for path, content in targets:
        path.write_text(content, encoding="utf-8")
    print(f"OK: escritos {[p.name for p, _ in targets]} em {WEB_DATA_DIR}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
