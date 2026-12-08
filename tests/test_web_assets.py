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

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for required_id in (
        'id="print-dossier-header"',
        'id="print-dossier-footer"',
        'id="chk-print-qr"',
        'id="share-qr-slot"',
    ):
        assert required_id in index_html


def test_js_share_state_ics_and_qrcode_in_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para testes de módulos web.")

    script = """
import assert from "node:assert/strict";
import { serializeShareFragment, parseShareFragment, containsPiiInInput } from "./share-state.js";
import {
  buildPerdao2027Ics,
  buildAnnualMeiIcs,
  renderShareQrInto,
  populatePrintDossier,
} from "./report-tools.js";
import { __QR_TEST_INTERNALS } from "./qrcode.js";

function makeFakeDocument() {
  function createNode(tagName, ns = null) {
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: String(tagName),
      namespaceURI: ns,
      textContent: "",
      children,
      ownerDocument: null,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(child) {
        child.ownerDocument = doc;
        children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) node.appendChild(n);
      },
      replaceChildren(...nodes) {
        children.length = 0;
        for (const n of nodes) node.appendChild(n);
      },
      set className(val) { attrs.set("class", String(val)); },
      get className() { return attrs.get("class") ?? ""; },
      findByClass(cls) {
        const out = [];
        for (const ch of children) {
          if ((ch.className || "").split(/\\s+/).includes(cls)) out.push(ch);
          out.push(...ch.findByClass(cls));
        }
        return out;
      },
      findByTag(tag) {
        const out = [];
        for (const ch of children) {
          if (ch.tagName.toLowerCase() === tag.toLowerCase()) out.push(ch);
          out.push(...ch.findByTag(tag));
        }
        return out;
      },
    };
    node.ownerDocument = doc;
    return node;
  }
  const doc = {
    createElement(tag) { return createNode(tag); },
    createElementNS(ns, tag) { return createNode(tag, ns); },
  };
  return doc;
}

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

// 4. QR code rendering & PDF print dossier integration
assert.ok(__QR_TEST_INTERNALS.QR_VERSION_EC_L.length > 5);
const doc = makeFakeDocument();
const shareUrl = `https://vstiago.github.io/mei-br/${frag}`;

const shareSlot = doc.createElement("div");
const rendered = renderShareQrInto(shareSlot, shareUrl);
assert.equal(rendered, true);
const shareSvgs = shareSlot.findByTag("svg");
assert.equal(shareSvgs.length, 1);
assert.equal(shareSvgs[0].getAttribute("width"), "148");
assert.equal(shareSvgs[0].getAttribute("height"), "148");
assert.ok(shareSvgs[0].getAttribute("viewBox"));
assert.equal(shareSvgs[0].findByTag("rect").length, 1);
const sharePaths = shareSvgs[0].findByTag("path");
assert.equal(sharePaths.length, 1);
assert.ok(sharePaths[0].getAttribute("d").length > 20);

const headerEl = doc.createElement("div");
const footerEl = doc.createElement("div");
populatePrintDossier({
  headerEl,
  footerEl,
  toolTitle: "2. Termômetro de Desenquadramento & MEI → ME",
  versionLabel: "Tabela 2027-01 [Provisório]",
  refDateLabel: "2027-01-15",
  paramsSummary: [{ label: "Faturamento acumulado (R$)", value: "90000" }],
  shareUrl,
  includeQr: true,
  legalNotice: "Aviso legal teste.",
  generatedAtLabel: "08/12/2026 10:00",
});
assert.equal(headerEl.findByClass("print-params-grid").length, 1);
assert.equal(footerEl.findByClass("print-qr-block").length, 1);
assert.equal(footerEl.findByTag("svg").length, 1);

populatePrintDossier({
  headerEl,
  footerEl,
  toolTitle: "2. Termômetro de Desenquadramento & MEI → ME",
  shareUrl,
  includeQr: false,
});
assert.equal(footerEl.findByClass("print-qr-block").length, 0);
assert.equal(footerEl.findByTag("svg").length, 0);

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
