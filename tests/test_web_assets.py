"""Testes de ativos web, sitemap, PWA, share-state zero-PII, QR Code e gerador .ics."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from scripts.build_web_pages import TOOL_SPECS, build_site, render_sitemap_xml
from scripts.export_web_params import render_anexo_xi_json, render_params_json

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT_DIR / "web"


def test_web_data_files_match_generators() -> None:
    assert (WEB_DIR / "data" / "params.json").read_text(encoding="utf-8") == render_params_json()
    assert (WEB_DIR / "data" / "anexo_xi.json").read_text(
        encoding="utf-8"
    ) == render_anexo_xi_json()


def test_sitemap_and_subroute_build(tmp_path: Path) -> None:
    assert (WEB_DIR / "sitemap.xml").read_text(encoding="utf-8") == render_sitemap_xml()
    build_site(tmp_path)
    for spec in TOOL_SPECS:
        page_file = tmp_path / spec.slug / "index.html"
        assert page_file.is_file()
        html_text = page_file.read_text(encoding="utf-8")
        assert f'window.__MEI_BR_INITIAL_TOOL__ = "{spec.tool_id}"' in html_text
        assert "../styles.css" in html_text
        assert "../app.js" in html_text


def test_pwa_and_discovery_assets_exist() -> None:
    for rel in (
        "index.html",
        "styles.css",
        "app.js",
        "engine.js",
        "share-state.js",
        "qrcode.js",
        "report-tools.js",
        "webmcp.js",
        "sw.js",
        "manifest.webmanifest",
        "icons/icon.svg",
        "llms.txt",
        "robots.txt",
        "sitemap.xml",
    ):
        assert (WEB_DIR / rel).is_file()


def test_js_share_state_ics_and_qrcode_in_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para testes de módulos web.")

    script = """
import assert from "node:assert/strict";
import { serializeShareFragment, parseShareFragment, containsPiiInInput } from "./share-state.js";
import { buildPerdao2027Ics, buildAnnualMeiIcs } from "./report-tools.js";
import { __QR_TEST_INTERNALS } from "./qrcode.js";

// 1. Share fragment round-trip
const frag = serializeShareFragment("desenquadramento", "2027-01-15", {
  categoria: "servicos",
  faturamento_acumulado_ano: "90000",
});
assert.ok(frag.startsWith("#s="));
const parsed = parseShareFragment(frag);
assert.equal(parsed.toolId, "desenquadramento");
assert.equal(parsed.refDate, "2027-01-15");
assert.equal(parsed.formState.faturamento_acumulado_ano, "90000");

// 2. PII rejection
assert.throws(() => serializeShareFragment("cnae", "2027-01-15", { cnpj: "12345678000195" }));
assert.ok(containsPiiInInput({ consulta: "buscar 12.345.678/0001-95" }));
assert.equal(containsPiiInInput({ consulta: "4321-5/00" }), null);

// 3. ICS calendars
const icsPerdao = buildPerdao2027Ics([
  { competencia: "2027-01", data_vencimento: "2027-02-22", obrigatorio: true },
  { competencia: "2027-06", data_vencimento: "2027-07-20", obrigatorio: true },
]);
assert.ok(icsPerdao.includes("BEGIN:VCALENDAR"));
assert.ok(icsPerdao.includes("DTSTART;VALUE=DATE:20270222"));
assert.ok(icsPerdao.includes("DTSTART;VALUE=DATE:20270720"));

const icsAnual = buildAnnualMeiIcs(2027);
assert.ok(icsAnual.includes("DASN-SIMEI"));

// 4. QR code internals
assert.ok(__QR_TEST_INTERNALS.QR_VERSION_EC_L.length > 5);
console.log(JSON.stringify({ ok: true }));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True
