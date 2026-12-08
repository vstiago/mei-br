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
        "livro-caixa.js",
        "hub-ux.js",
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


def test_livro_caixa_engine_and_zero_pii_json_csv() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildLivroCaixaCsv,
  compactLivroCaixaForShare,
  computeLivroCaixaSummary,
  createDefaultLivroCaixaState,
  createExampleLivroCaixaState,
  expandLivroCaixaFromShare,
  parseLivroCaixaJson,
  serializeLivroCaixaJson,
} from "./livro-caixa.js";
import {
  MAX_SHARE_PAYLOAD_CHARS,
  parseShareFragment,
  serializeShareFragment,
} from "./share-state.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf-8"));
const example = createExampleLivroCaixaState(2027, "misto");
const summary = computeLivroCaixaSummary(example, paramsPayload, "2027-01-15");

assert.equal(summary.meses.length, 12);
assert.equal(summary.status_teto, "dentro_teto");
const dasnTotalCents =
  Math.round(Number(summary.dasn_comercio_industria_transporte) * 100) +
  Math.round(Number(summary.dasn_servicos_geral) * 100);
assert.equal(dasnTotalCents, Math.round(Number(summary.receita_bruta_total_anual) * 100));

// Trigger 80% purchases alert and 100%/120% crossing
const highState = createDefaultLivroCaixaState(2027, "servicos");
highState.meses[0].servicos_com_nf = "90000.00";
highState.meses[0].compras_mercadorias = "80000.00";
highState.meses[1].servicos_com_nf = "50000.00";
highState.meses[1].compras_mercadorias = "40000.00";
const highSummary = computeLivroCaixaSummary(highState, paramsPayload, "2027-01-15");
assert.equal(highSummary.alerta_regra_80_compras, true);
assert.equal(highSummary.mes_cruzou_100, 2);
assert.equal(highSummary.mes_cruzou_120, 2);
assert.equal(highSummary.status_teto, "desenquadrado_retroativo");

// JSON roundtrip & Zero-PII enforcement
const jsonText = serializeLivroCaixaJson(example);
const parsed = parseLivroCaixaJson(jsonText);
assert.equal(parsed.meses[11].servicos_com_nf, example.meses[11].servicos_com_nf);

assert.throws(() => parseLivroCaixaJson('{"ano":2027,"cnpj":"12.345.678/0001-99","meses":[]}'));
assert.throws(() => parseLivroCaixaJson('{"ano":2027,"nota":"123.456.789-01","meses":[]}'));
assert.throws(() => parseLivroCaixaJson('{"ano":2027,"email":"a@b.com","meses":[]}'));

// Compact URL share fragment roundtrip under 4096 chars
const compact = compactLivroCaixaForShare(example);
const frag = serializeShareFragment("livro-caixa", "2027-01-15", compact);
assert.ok(frag.length < MAX_SHARE_PAYLOAD_CHARS, `Fragment too large: ${frag.length}`);
const restoredShare = parseShareFragment(frag);
assert.equal(restoredShare.toolId, "livro-caixa");
const expanded = expandLivroCaixaFromShare(restoredShare.formState);
assert.equal(expanded.meses[0].servicos_com_nf, example.meses[0].servicos_com_nf);

// CSV BOM + semicolon + BR comma
const csv = buildLivroCaixaCsv(summary, example);
assert.ok(csv.startsWith("\uFEFF"));
assert.ok(csv.includes(";"));
assert.ok(csv.includes("3400,00"));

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


def test_hub_ux_triage_and_groups_coverage() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import {
  HUB_GROUPS,
  TRIAGE_MOMENTS,
  getGroupForTool,
  resolveTriageRecommendation,
} from "./hub-ux.js";

const allGroup = HUB_GROUPS.find((g) => g.id === "all");
assert.ok(allGroup);
assert.equal(allGroup.tools.length, 15);

const stageGroups = HUB_GROUPS.filter((g) => g.id !== "all");
assert.equal(stageGroups.length, 3);
const seen = [];
for (const grp of stageGroups) {
  for (const tid of grp.tools) {
    assert.ok(allGroup.tools.includes(tid), `Unknown tool ${tid}`);
    assert.equal(getGroupForTool(tid), grp.id);
    seen.push(tid);
  }
}
assert.equal(seen.length, 15);
assert.equal(new Set(seen).size, 15);

const validDates = new Set(["2026-10-25", "2027-01-15", "2028-01-15"]);
assert.equal(TRIAGE_MOMENTS.length, 4);
let totalNeeds = 0;
for (const m of TRIAGE_MOMENTS) {
  assert.ok(m.needs.length >= 4);
  for (const n of m.needs) {
    totalNeeds += 1;
    const rec = resolveTriageRecommendation(m.id, n.id);
    assert.ok(rec);
    assert.ok(allGroup.tools.includes(rec.toolId), `Invalid toolId ${rec.toolId}`);
    assert.ok(validDates.has(rec.refDate), `Invalid refDate ${rec.refDate}`);
  }
}
assert.ok(totalNeeds >= 16);
assert.equal(resolveTriageRecommendation("nao_existe", "x"), null);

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


def test_protocol_text_generator_zero_pii_in_node() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateDesenquadramentoMei,
  evaluateFatorRMe,
  evaluateGuiaOperacaoMei,
  evaluateIrpfMei,
  evaluatePerdaoDividasMei,
  evaluatePrevidenciaMei,
} from "./engine.js";
import { computeLivroCaixaSummary, createExampleLivroCaixaState } from "./livro-caixa.js";
import { buildProtocolText, detectMeiProtocolChannel } from "./report-tools.js";
import { containsPiiInInput } from "./share-state.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf-8"));
const scenarios = [
  {
    toolId: "desenquadramento",
    res: evaluateDesenquadramentoMei(
      { faturamento_acumulado_ano: "90000" },
      paramsPayload,
      "2026-10-25",
    ),
    mustContain: ["Escritório de Contabilidade", "DAS do excesso"],
  },
  {
    toolId: "perdao",
    res: evaluatePerdaoDividasMei(
      { valor_divida_inss_ate_corte: "3800", possui_meses_nao_apurados_pgmei: true },
      paramsPayload,
      "2026-10-25",
    ),
    mustContain: ["PGFN Regularize", "LC nº 238/2026"],
  },
  {
    toolId: "irpf-mei",
    res: evaluateIrpfMei(
      { receita_bruta_anual: "80000", despesas_comprovadas_anuais: "10000" },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Escritório de Contabilidade", "Lei nº 15.270/2025"],
  },
  {
    toolId: "fator-r",
    res: evaluateFatorRMe({ faturamento_mensal: "15000" }, paramsPayload, "2027-01-15"),
    mustContain: ["Fator R", "Anexo III"],
  },
  {
    toolId: "previdencia-mei",
    res: evaluatePrevidenciaMei(
      { tipo_mei: "mei_geral", contribuicoes_em_dia_total: 12 },
      paramsPayload,
      "2026-10-25",
    ),
    mustContain: ["Meu INSS", "GPS"],
  },
  {
    toolId: "conflitos-mei",
    res: evaluateConflitosMei(
      {
        possui_emprego_clt: true,
        salario_bruto_clt_mensal: "7500",
        demitido_sem_justa_causa_ou_pedindo_seguro: true,
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Seguro-Desemprego", "120 dias"],
  },
  {
    toolId: "credito-mei",
    res: evaluateCreditoOficialMei(
      { porte: "mei", faturamento_anual_declarado: "80000", valor_desejado: "20000" },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["ProCred 360", "CET"],
  },
  {
    toolId: "livro-caixa",
    res: computeLivroCaixaSummary(
      createExampleLivroCaixaState(2027, "misto"),
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["DASN-SIMEI", "Anexo X"],
  },
  {
    toolId: "guia-mei",
    res: evaluateGuiaOperacaoMei(
      { operacao: "baixar_mei", possui_dividas_das: true },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: [".gov.br", "R$ 0,00"],
  },
];

for (const item of scenarios) {
  const ch = detectMeiProtocolChannel(item.toolId, item.res);
  assert.ok(ch.destino.length > 0);
  const txt = buildProtocolText({
    toolId: item.toolId,
    toolTitle: item.toolId,
    refDateLabel: "2027-01-15",
    versionLabel: "Tabela 2027-01 [Provisório]",
    paramsSummary: [{ label: "Exemplo", value: "Teste" }],
    result: item.res,
  });
  assert.ok(txt.includes("[NOME DO TITULAR]"), `Missing nome placeholder for ${item.toolId}`);
  assert.ok(txt.includes("[CNPJ DO MEI]"), `Missing CNPJ placeholder for ${item.toolId}`);
  const piiReason = containsPiiInInput(txt);
  assert.equal(piiReason, null, `Unexpected PII in ${item.toolId}: ${piiReason}`);
  for (const token of item.mustContain) {
    assert.ok(txt.includes(token), `Missing token '${token}' in ${item.toolId}`);
  }
}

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


def test_scenario_comparator_and_direitos_br_links_in_node() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  evaluateDesenquadramentoMei,
  evaluateFatorRMe,
  evaluateFuncionarioMei,
} from "./engine.js";
import {
  DIREITOS_BR_BASE_URL,
  HUB_GROUPS,
  VERIFIED_DIREITOS_BR_SLUGS,
  comparePinnedScenario,
  extractComparableMetrics,
  getCompanionDireitosBrLinks,
} from "./hub-ux.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf-8"));

const des2026 = evaluateDesenquadramentoMei(
  { faturamento_acumulado_ano: "90000" },
  paramsPayload,
  "2026-10-25",
);
const des2027 = evaluateDesenquadramentoMei(
  { faturamento_acumulado_ano: "90000" },
  paramsPayload,
  "2027-01-15",
);
const makePin = (toolId, label, res) => ({
  toolId,
  label,
  versao_tabela: res.versao_tabela,
  metrics: extractComparableMetrics(toolId, res),
});
assert.ok(extractComparableMetrics("desenquadramento", des2026).length >= 2);
const cmpDes = comparePinnedScenario(
  makePin("desenquadramento", "2026", des2026),
  makePin("desenquadramento", "2027", des2027),
);
assert.equal(cmpDes.labelA, "2026");
assert.equal(cmpDes.labelB, "2027");
assert.equal(cmpDes.versaoA, des2026.versao_tabela);
assert.equal(cmpDes.versaoB, des2027.versao_tabela);
const tetoRow = cmpDes.rows.find((r) => /teto|limite/i.test(`${r.key} ${r.label}`));
assert.ok(tetoRow, "Expected teto/limite metric in desenquadramento comparator");
assert.equal(tetoRow.deltaFormatted, "+R$ 29.000,00");

const func1 = evaluateFuncionarioMei({ quantidade_empregados: 1 }, paramsPayload, "2027-01-15");
const func2 = evaluateFuncionarioMei({ quantidade_empregados: 2 }, paramsPayload, "2027-01-15");
const cmpFunc = comparePinnedScenario(
  makePin("funcionario", "1 func", func1),
  makePin("funcionario", "2 func", func2),
);
const empRow = cmpFunc.rows.find((r) => r.deltaFormatted === "+1");
assert.ok(empRow, "Expected +1 employee delta row");
assert.equal(empRow.pctFormatted, "+100,00%");

const fat15 = evaluateFatorRMe({ faturamento_mensal: "15000" }, paramsPayload, "2027-01-15");
const fat22 = evaluateFatorRMe({ faturamento_mensal: "22000" }, paramsPayload, "2027-01-15");
const cmpFator = comparePinnedScenario(
  makePin("fator-r", "R$ 15k", fat15),
  makePin("fator-r", "R$ 22k", fat22),
);
assert.ok(cmpFator.rows.length >= 2);
for (const row of cmpFator.rows) {
  assert.ok(["good", "warn", "neutral"].includes(row.tone), `Invalid tone ${row.tone}`);
}
assert.ok(cmpFator.rows.some((r) => r.deltaFormatted.startsWith("+R$")));

assert.equal(VERIFIED_DIREITOS_BR_SLUGS.length, 8);
const allTools = HUB_GROUPS.find((g) => g.id === "all").tools;
assert.equal(allTools.length, 15);
for (const toolId of allTools) {
  const links = getCompanionDireitosBrLinks(toolId);
  assert.ok(Array.isArray(links) && links.length >= 1, `Missing links for ${toolId}`);
  for (const lnk of links) {
    assert.ok(VERIFIED_DIREITOS_BR_SLUGS.includes(lnk.slug), `Invalid slug ${lnk.slug}`);
    assert.equal(lnk.url, `${DIREITOS_BR_BASE_URL}/${lnk.slug}/`);
    assert.ok(!lnk.url.includes("?") && !lnk.url.includes("#"));
    assert.ok(lnk.title.length > 0 && lnk.subtitle.length > 0);
  }
}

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
