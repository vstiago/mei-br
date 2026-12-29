"""Compila tabelas TOML em `web/data/params.json` e espelha JSONs derivados em `web/data/`."""

from __future__ import annotations

import argparse
import json
from importlib import resources
from pathlib import Path

from ecobr_kit.params_export import dump_canonical_json, sync_text_targets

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
    return dump_canonical_json(payload, indent=2, sort_keys=False, ensure_ascii=False)


def render_anexo_xi_json() -> str:
    """Serializa o catálogo Anexo XI para checagem de paridade em ``test_web_assets.py``."""
    catalog = load_anexo_xi_catalog()
    return dump_canonical_json(
        catalog.model_dump(mode="json"), indent=2, sort_keys=False, ensure_ascii=False
    )


def render_ncm_comex_json() -> str:
    """Serializa o catálogo offline de NCM (`ncm_comex.json`) para o app estático."""
    catalog = load_ncm_comex_catalog()
    return dump_canonical_json(
        catalog.model_dump(mode="json"), indent=2, sort_keys=False, ensure_ascii=False
    )


def render_cnae_sectors_json() -> str:
    """Serializa grupos setoriais CNAE (usado por ``render_cnae_sectors_js`` e testes)."""
    raw = resources.files("mei_br.data").joinpath("cnae_sectors.json").read_text(encoding="utf-8")
    data = json.loads(raw)
    return dump_canonical_json(data, indent=2, sort_keys=False, ensure_ascii=False)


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
        help="Verifica sem sobrescrever se os arquivos gerados em web/data/ estão sincronizados.",
    )
    args = parser.parse_args()

    targets = {
        PARAMS_OUT: render_params_json(),
        CNAE_SECTORS_JS_OUT: render_cnae_sectors_js(),
        NCM_COMEX_OUT: render_ncm_comex_json(),
    }
    rc = sync_text_targets(
        targets,
        check=args.check,
        fix_hint="Execute: uv run python scripts/export_web_params.py",
    )
    if rc == 0:
        if args.check:
            print("OK: web/data/params.json, cnae-sectors.js e ncm_comex.json sincronizados.")
        else:
            print(f"OK: escritos {[p.name for p in targets]} em {WEB_DATA_DIR}.")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
