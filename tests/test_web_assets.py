"""Testes de ativos web, sitemap, PWA, share-state zero-PII, QR Code e gerador .ics."""

from __future__ import annotations

import json
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import pytest
from scripts.build_web_pages import TOOL_SPECS, build_site, render_sitemap_xml
from scripts.export_web_params import (
    render_anexo_xi_json,
    render_cnae_sectors_js,
    render_cnae_sectors_json,
    render_ncm_comex_json,
    render_params_json,
)

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT_DIR / "web"


def test_web_data_files_match_generators() -> None:
    assert (WEB_DIR / "data" / "params.json").read_text(encoding="utf-8") == render_params_json()
    assert (WEB_DIR / "data" / "anexo_xi.json").read_text(
        encoding="utf-8"
    ) == render_anexo_xi_json()
    assert (WEB_DIR / "data" / "cnae_sectors.json").read_text(
        encoding="utf-8"
    ) == render_cnae_sectors_json()
    assert (WEB_DIR / "data" / "cnae-sectors.js").read_text(
        encoding="utf-8"
    ) == render_cnae_sectors_js()
    assert (WEB_DIR / "data" / "ncm_comex.json").read_text(
        encoding="utf-8"
    ) == render_ncm_comex_json()


def test_sitemap_and_subroute_build(tmp_path: Path) -> None:
    assert (WEB_DIR / "sitemap.xml").read_text(encoding="utf-8") == render_sitemap_xml()
    build_site(tmp_path)
    for spec in TOOL_SPECS:
        page_file = tmp_path / spec.slug / "index.html"
        assert page_file.is_file()
        html_text = page_file.read_text(encoding="utf-8")
        assert f'data-initial-tool="{spec.tool_id}"' in html_text
        assert "<script>" not in html_text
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
        "bank-import.js",
        "xlsx-mini.js",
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
        'id="lc-simplified-mode"',
        'id="lc-show-all-cols"',
        'id="btn-lc-export-xlsx"',
        'id="btn-lc-copy-sheets"',
        'id="btn-lc-import-bank"',
        'id="lc-bank-file-input"',
        'id="lc-bank-preview-panel"',
        'id="btn-lc-toggle-paste"',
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
  HUB_GROUP_LABELS,
  TRIAGE_MOMENTS,
  getGroupForTool,
  resolveTriageRecommendation,
} from "./hub-ux.js";

const allGroup = HUB_GROUPS.find((g) => g.id === "all");
assert.ok(allGroup);
assert.equal(allGroup.tools.length, 28);

const stageGroups = HUB_GROUPS.filter((g) => g.id !== "all");
assert.equal(stageGroups.length, 5);
const seen = [];
for (const grp of stageGroups) {
  assert.ok(typeof HUB_GROUP_LABELS[grp.id] === "string" && HUB_GROUP_LABELS[grp.id].length > 5);
  for (const tid of grp.tools) {
    assert.ok(allGroup.tools.includes(tid), `Unknown tool ${tid}`);
    assert.equal(getGroupForTool(tid), grp.id);
    seen.push(tid);
  }
}
assert.equal(seen.length, 28);
assert.equal(new Set(seen).size, 28);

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
assert.ok(totalNeeds >= 28);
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
  evaluateCalendarioObrigacoes,
  evaluateCapitalGiroSplit,
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateDesenquadramentoMei,
  evaluateFatorRMe,
  evaluateGuiaOperacaoMei,
  evaluateImportacaoProdutos,
  evaluateExportacaoProdutos,
  evaluateIrpfMei,
  evaluateNanoempreendedor,
  evaluateParcelamentoDividas,
  evaluatePerdaoDividasMei,
  evaluatePrevidenciaMei,
  evaluateRaioX,
  evaluateRescisaoEquipe,
  evaluateRetiradaSociosMe,
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
  evaluateUnitEconomicsDifal,
  evaluateValidadorXml,
} from "./engine.js";
import { computeLivroCaixaSummary, createExampleLivroCaixaState } from "./livro-caixa.js";
import { buildProtocolText, detectMeiProtocolChannel } from "./report-tools.js";
import { containsPiiInInput } from "./share-state.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf-8"));
const anexoCatalog = JSON.parse(fs.readFileSync("./data/anexo_xi.json", "utf-8"));
const ncmCatalog = JSON.parse(fs.readFileSync("./data/ncm_comex.json", "utf-8"));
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
  {
    toolId: "segregacao-pgdas",
    res: evaluateSegregacaoPgdas(
      {
        anexo: "anexo_1",
        receita_tributacao_normal_mensal: "10000",
        receita_monofasico_e_icms_st_mensal: "8000",
        receita_icms_st_mensal: "7000",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Auditoria PGDAS-D", "CTN art. 168"],
  },
  {
    toolId: "simples-vs-presumido",
    res: evaluateSimplesVsPresumido(
      {
        atividade: "servicos_anexo_4",
        faturamento_mensal: "30000",
        folha_mensal_empregados: "6000",
        pro_labore_mensal: "3000",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Anexo IV", "Lucro Presumido"],
  },
  {
    toolId: "nanoempreendedor",
    res: evaluateNanoempreendedor(
      {
        atividade: "motorista_entregador_app",
        receita_bruta_anual: "120000",
        despesas_comprovadas_anuais: "36000",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Teto Nanoempreendedor", "DAS-MEI"],
  },
  {
    toolId: "retirada-socios-me",
    res: evaluateRetiradaSociosMe(
      {
        atividade: "servicos_anexo_3",
        faturamento_mensal: "40000",
        despesas_operacionais_mensais: "5000",
        periodicidade_distribuicao: "anual_unica",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Pró-labore", "Trava R$ 50k"],
  },
  {
    toolId: "parcelamento-dividas",
    res: evaluateParcelamentoDividas(
      {
        porte: "me",
        valor_principal_das: "18000",
        dias_atraso: 180,
        inscrito_divida_ativa_pgfn: true,
        capacidade_pagamento_pgfn: "c_baixa",
        recebeu_termo_exclusao: true,
        faturamento_mensal_atual: "25000",
        atividade_empresa: "servicos_anexo_3",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Dívida consolidada", "Salto anual exclusão Simples"],
  },
  {
    toolId: "unit-economics-difal",
    res: evaluateUnitEconomicsDifal(
      {
        porte: "mei",
        preco_venda_unitario: "100.00",
        custo_mercadoria_nf_unitario: "50.00",
        frete_compra_unitario: "4.00",
        uf_origem: "SP",
        uf_destino: "BA",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["DIFAL", "CMV efetivo", "Melhor canal", "Trava 80% MEI"],
  },
  {
    toolId: "rescisao-equipe",
    res: evaluateRescisaoEquipe(
      {
        regime_empregador: "me_anexo_1_2_3_5",
        salario_mensal_empregado: "2200.00",
        quantidade_empregados_equipe: 2,
        tipo_desligamento: "acordo_484a",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Desembolso TRCT", "Picos 13º", "Reserva mensal equipe"],
  },
  {
    toolId: "calendario-obrigacoes",
    res: evaluateCalendarioObrigacoes(
      {
        porte_perfil: "mei_geral",
        ano_calendario: 2027,
        possui_perdao_lc238: true,
        atividade_servicos_iss: true,
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Calendário", "DET", "NFS-e"],
  },
  {
    toolId: "capital-de-giro-split",
    res: evaluateCapitalGiroSplit(
      {
        regime_tributario: "me_simples_hibrido",
        fase_reforma: "pleno_2033",
        faturamento_mensal: "40000.00",
        caixa_atual_disponivel: "10000.00",
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Ciclo financeiro", "NCG", "Split Payment"],
  },
  {
    toolId: "validador-xml",
    res: evaluateValidadorXml(
      {
        tipo_documento: "nfe",
        regime_emitente: "me_simples_unificado",
        crt_informado: 1,
        itens: [
          {
            numero_item: 1,
            ncm: "22021000",
            cfop: "5405",
            csosn: "102",
            cst_pis_cofins: "01",
            valor_item: "5000.00",
          },
        ],
      },
      paramsPayload,
      "2027-01-15",
    ),
    mustContain: ["Diagnóstico:", "PGDAS-D", "Monofásico"],
  },
  {
    toolId: "importacao-produtos",
    res: evaluateImportacaoProdutos(
      {
        ncm_consulta: "85171300",
        via_transporte: "aereo",
        valor_fob_moeda: "1500.00",
      },
      paramsPayload,
      ncmCatalog,
      "2027-01-15",
    ),
    mustContain: ["Modalidade:", "Valor Aduaneiro (CIF):", "Desembolso Total:"],
  },
  {
    toolId: "exportacao-produtos",
    res: evaluateExportacaoProdutos(
      {
        ncm_consulta: "09012100",
        via_transporte: "postal_correios",
        valor_fob_moeda: "12000.00",
      },
      paramsPayload,
      ncmCatalog,
      "2027-01-15",
    ),
    mustContain: [
      "Modalidade: Exporta Fácil / Remessa Expressa",
      "Radar: Dispensado (Exporta Fácil)",
      "Valor FOB",
      "IOF",
    ],
  },
  {
    toolId: "raio-x",
    res: evaluateRaioX(
      {
        enquadramento: "mei_geral",
        atividade_principal: "servicos_anexo_3",
        faturamento_12m: "95000.00",
      },
      paramsPayload,
      anexoCatalog,
      "2027-01-15",
    ),
    mustContain: ["Score Saúde Fiscal:", "Riscos identificados:", "Economias identificadas:"],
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
  CAMPO_BR_BASE_URL,
  DIREITOS_BR_BASE_URL,
  ESTUDANTE_BR_BASE_URL,
  HUB_GROUPS,
  SAUDE_BR_BASE_URL,
  VERIFIED_CAMPO_BR_SLUGS,
  VERIFIED_DIREITOS_BR_SLUGS,
  VERIFIED_ESTUDANTE_BR_SLUGS,
  VERIFIED_SAUDE_BR_SLUGS,
  comparePinnedScenario,
  extractComparableMetrics,
  getCompanionCampoBrLinks,
  getCompanionDireitosBrLinks,
  getCompanionEcosystemLinks,
  getCompanionEstudanteBrLinks,
  getCompanionSaudeBrLinks,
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
assert.equal(VERIFIED_ESTUDANTE_BR_SLUGS.length, 8);
assert.ok(VERIFIED_CAMPO_BR_SLUGS.length >= 9);
assert.ok(VERIFIED_SAUDE_BR_SLUGS.length >= 4);
const allTools = HUB_GROUPS.find((g) => g.id === "all").tools;
assert.equal(allTools.length, 28);
for (const toolId of allTools) {
  const links = getCompanionDireitosBrLinks(toolId);
  assert.ok(Array.isArray(links) && links.length >= 1, `Missing links for ${toolId}`);
  for (const lnk of links) {
    assert.ok(VERIFIED_DIREITOS_BR_SLUGS.includes(lnk.slug), `Invalid slug ${lnk.slug}`);
    assert.equal(lnk.url, `${DIREITOS_BR_BASE_URL}/${lnk.slug}/`);
    assert.ok(!lnk.url.includes("?") && !lnk.url.includes("#"));
    assert.ok(lnk.title.length > 0 && lnk.subtitle.length > 0);
  }
  const estLinks = getCompanionEstudanteBrLinks(toolId);
  assert.ok(Array.isArray(estLinks));
  for (const lnk of estLinks) {
    assert.ok(VERIFIED_ESTUDANTE_BR_SLUGS.includes(lnk.slug), `Invalid estudante slug ${lnk.slug}`);
    assert.equal(lnk.url, `${ESTUDANTE_BR_BASE_URL}/${lnk.slug}/`);
    assert.ok(!lnk.url.includes("?") && !lnk.url.includes("#"));
    assert.ok(lnk.title.length > 0 && lnk.subtitle.length > 0);
  }
  const campoLinks = getCompanionCampoBrLinks(toolId);
  assert.ok(Array.isArray(campoLinks));
  for (const lnk of campoLinks) {
    assert.ok(VERIFIED_CAMPO_BR_SLUGS.includes(lnk.slug), `Invalid campo slug ${lnk.slug}`);
    assert.equal(lnk.url, `${CAMPO_BR_BASE_URL}/${lnk.slug}/`);
    assert.ok(!lnk.url.includes("?") && !lnk.url.includes("#"));
    assert.ok(lnk.title.length > 0 && lnk.subtitle.length > 0);
  }
  const saudeLinks = getCompanionSaudeBrLinks(toolId);
  assert.ok(Array.isArray(saudeLinks));
  for (const lnk of saudeLinks) {
    assert.ok(VERIFIED_SAUDE_BR_SLUGS.includes(lnk.slug), `Invalid saude slug ${lnk.slug}`);
    assert.equal(lnk.url, `${SAUDE_BR_BASE_URL}/${lnk.slug}/`);
    assert.ok(!lnk.url.includes("?") && !lnk.url.includes("#"));
    assert.ok(lnk.title.length > 0 && lnk.subtitle.length > 0);
  }
  const ecoLinks = getCompanionEcosystemLinks(toolId);
  assert.equal(
    ecoLinks.length,
    links.length + estLinks.length + campoLinks.length + saudeLinks.length,
  );
}
for (const requiredTool of ["cnae", "funcionario", "rescisao-equipe", "conflitos-mei", "raio-x"]) {
  assert.ok(
    getCompanionEstudanteBrLinks(requiredTool).length >= 1,
    `Expected estudante-br companion links for ${requiredTool}`,
  );
}
for (const requiredCampoTool of [
  "exportacao-produtos",
  "compras-publicas",
  "previdencia-mei",
  "conflitos-mei",
  "simples-vs-presumido",
  "reforma-tributaria",
  "irpf-mei",
  "funcionario",
  "rescisao-equipe",
  "credito-mei",
  "parcelamento-dividas",
]) {
  assert.ok(
    getCompanionCampoBrLinks(requiredCampoTool).length >= 1,
    `Expected campo-br companion links for ${requiredCampoTool}`,
  );
}
for (const requiredSaudeTool of [
  "importacao-produtos",
  "rescisao-equipe",
  "conflitos-mei",
  "cnae",
]) {
  assert.ok(
    getCompanionSaudeBrLinks(requiredSaudeTool).length >= 1,
    `Expected saude-br companion links for ${requiredSaudeTool}`,
  );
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


def _write_deflated_test_xlsx(path: Path, strings: list[str], extra_cpf: bool = False) -> None:
    ss_items = "".join(f"<si><t>{s}</t></si>" for s in strings)
    wb_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Planilha1" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="/xl/worksheets/sheet1.xml"/>'
        "</Relationships>"
    )
    ss_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"{ss_items}</sst>"
    )
    pii_row = '<row r="3"><c r="A3" t="s"><v>4</v></c></row>' if extra_cpf else ""
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>"
        '<row r="1">'
        '<c r="A1" t="s"><v>0</v></c>'
        '<c r="B1" t="s"><v>1</v></c>'
        '<c r="C1" t="s"><v>2</v></c>'
        "</row>"
        '<row r="2">'
        '<c r="A2" t="s"><v>3</v></c>'
        '<c r="B2"><v>5250.75</v></c>'
        '<c r="C2"><v>910.25</v></c>'
        "</row>"
        f"{pii_row}"
        "</sheetData>"
        "</worksheet>"
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", wb_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/sharedStrings.xml", ss_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


def test_livro_caixa_adaptive_columns_xlsx_and_sheets_roundtrip(tmp_path: Path) -> None:
    node = shutil.which("node")
    assert node is not None

    deflated_ok = tmp_path / "deflated_ok.xlsx"
    deflated_pii = tmp_path / "deflated_pii.xlsx"
    _write_deflated_test_xlsx(
        deflated_ok,
        ["Mes", "Servicos Sem NF", "Despesas Comprovadas", "Janeiro"],
    )
    _write_deflated_test_xlsx(
        deflated_pii,
        ["Mes", "Servicos Sem NF", "Despesas Comprovadas", "Janeiro", "123.456.789-01"],
        extra_cpf=True,
    )

    out_serv = tmp_path / "servicos.xlsx"
    out_misto = tmp_path / "misto.xlsx"

    raw_script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  applyPastedGridToLivroCaixa,
  buildLivroCaixaCsv,
  buildLivroCaixaSheetsTsv,
  buildLivroCaixaXlsx,
  computeLivroCaixaSummary,
  createDefaultLivroCaixaState,
  createExampleLivroCaixaState,
  getActiveLivroCaixaColumns,
  parseLivroCaixaCsvOrTsv,
  parseLivroCaixaXlsx,
} from "./livro-caixa.js";

const params = JSON.parse(fs.readFileSync("./data/params.json", "utf-8"));

assert.equal(getActiveLivroCaixaColumns("servicos").length, 3);
assert.equal(getActiveLivroCaixaColumns("servicos", null, { simplified: true }).length, 2);
assert.equal(getActiveLivroCaixaColumns("comercio").length, 4);
assert.equal(getActiveLivroCaixaColumns("comercio", null, { simplified: true }).length, 3);
assert.equal(getActiveLivroCaixaColumns("transporte_passageiros").length, 3);
assert.equal(getActiveLivroCaixaColumns("caminhoneiro").length, 3);
assert.equal(getActiveLivroCaixaColumns("misto").length, 6);
assert.equal(getActiveLivroCaixaColumns("misto", null, { simplified: true }).length, 4);
assert.equal(getActiveLivroCaixaColumns("servicos", null, { showAll: true }).length, 8);
assert.equal(
  getActiveLivroCaixaColumns("servicos", null, { showAll: true, simplified: true }).length,
  5,
);

const servEx = createExampleLivroCaixaState(2027, "servicos");
for (const row of servEx.meses) {
  assert.equal(row.comercio_com_nf, "0.00");
  assert.equal(row.compras_mercadorias, "0.00");
}
const camEx = createExampleLivroCaixaState(2027, "caminhoneiro");
const camSum = computeLivroCaixaSummary(camEx, params, "2027-01-15");
assert.equal(camSum.dasn_servicos_geral, "0.00");
assert.ok(Number(camSum.dasn_comercio_industria_transporte) > 0);

const servSum = computeLivroCaixaSummary(servEx, params, "2027-01-15");
const servXlsx = buildLivroCaixaXlsx(servSum, servEx);
fs.writeFileSync(__OUT_SERV__, servXlsx);

const servBack = await parseLivroCaixaXlsx(servXlsx);
assert.equal(servBack.importedMonths, 12);
assert.equal(servBack.state.ano, 2027);
assert.equal(servBack.state.categoria_mei, "servicos");
assert.equal(servBack.state.meses[0].servicos_com_nf, servEx.meses[0].servicos_com_nf);
assert.equal(servBack.state.meses[11].despesas_comprovadas, servEx.meses[11].despesas_comprovadas);

const mistoEx = createExampleLivroCaixaState(2027, "misto");
const mistoSum = computeLivroCaixaSummary(mistoEx, params, "2027-01-15");
const mistoXlsx = buildLivroCaixaXlsx(mistoSum, mistoEx);
fs.writeFileSync(__OUT_MISTO__, mistoXlsx);
const mistoBack = await parseLivroCaixaXlsx(mistoXlsx);
assert.equal(mistoBack.state.categoria_mei, "misto");
assert.equal(mistoBack.state.meses[0].comercio_sem_nf, mistoEx.meses[0].comercio_sem_nf);

const csvOut = buildLivroCaixaCsv(mistoSum, mistoEx);
const csvBack = parseLivroCaixaCsvOrTsv(csvOut);
assert.equal(csvBack.state.categoria_mei, "misto");
assert.equal(csvBack.state.meses[0].servicos_com_nf, mistoEx.meses[0].servicos_com_nf);

const tsvOut = buildLivroCaixaSheetsTsv(servSum, servEx);
assert.ok(tsvOut.includes("=SUM(B2:C2)"));
assert.ok(!tsvOut.includes("=SUM(B2;"));

const genericTsv = "Mês\tReceita\tDespesas\nJaneiro\tR$ 4.500,50\t800,00\nFev\t3200\t500";
const genericRes = parseLivroCaixaCsvOrTsv(
  genericTsv,
  createDefaultLivroCaixaState(2027, "servicos"),
);
assert.equal(genericRes.importedMonths, 2);
assert.equal(genericRes.state.meses[0].servicos_com_nf, "4500.50");
assert.equal(genericRes.state.meses[0].despesas_comprovadas, "800.00");
assert.equal(genericRes.state.meses[1].servicos_com_nf, "3200.00");

const baseServ = createDefaultLivroCaixaState(2027, "servicos");
const servCols = getActiveLivroCaixaColumns("servicos", baseServ);
const pasteBlock = applyPastedGridToLivroCaixa(
  baseServ,
  "1200\t300\n1400,50\t350",
  3,
  0,
  servCols,
);
assert.equal(pasteBlock.mode, "cells");
assert.equal(pasteBlock.state.meses[2].servicos_sem_nf, "1200.00");
assert.equal(pasteBlock.state.meses[3].servicos_sem_nf, "1400.50");
assert.equal(pasteBlock.state.meses[3].servicos_com_nf, "350.00");

const singlePaste = applyPastedGridToLivroCaixa(baseServ, "R$ 4.500,50", 1, 1, servCols);
assert.equal(singlePaste.state.meses[0].servicos_com_nf, "4500.50");

assert.throws(() => applyPastedGridToLivroCaixa(baseServ, "123.456.789-01\t100", 1, 0, servCols));
assert.throws(() => parseLivroCaixaCsvOrTsv("Mes;Receita\nJan;a@b.com"));

const defOkBytes = fs.readFileSync(__DEFLATED_OK__);
const defOk = await parseLivroCaixaXlsx(defOkBytes);
assert.equal(defOk.state.meses[0].servicos_sem_nf, "5250.75");
assert.equal(defOk.state.meses[0].despesas_comprovadas, "910.25");

const defPiiBytes = fs.readFileSync(__DEFLATED_PII__);
await assert.rejects(() => parseLivroCaixaXlsx(defPiiBytes), /Zero-PII/i);

console.log(JSON.stringify({ ok: true }));
"""
    script = (
        raw_script.replace("__OUT_SERV__", json.dumps(str(out_serv)))
        .replace("__OUT_MISTO__", json.dumps(str(out_misto)))
        .replace("__DEFLATED_OK__", json.dumps(str(deflated_ok)))
        .replace("__DEFLATED_PII__", json.dumps(str(deflated_pii)))
    )
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True

    with zipfile.ZipFile(out_serv, "r") as zf:
        assert zf.testzip() is None
        names = set(zf.namelist())
        assert "xl/worksheets/sheet1.xml" in names
        assert "xl/worksheets/sheet2.xml" in names
        for name in names:
            if name.endswith((".xml", ".rels")):
                ET.fromstring(zf.read(name))
        styles_xml = zf.read("xl/styles.xml").decode("utf-8")
        assert 'patternType="gray125"' in styles_xml
        sheet1_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
        assert "<f>SUM(" in sheet1_xml
        assert "<f>=" not in sheet1_xml
        sheet2_tree = ET.fromstring(zf.read("xl/worksheets/sheet2.xml"))
        ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        formulas = [el.text or "" for el in sheet2_tree.findall(f".//{ns}f")]
        assert any("'Livro-Caixa 2027'!" in f for f in formulas)


def test_pncp_radar_assets_and_sw_rules() -> None:
    assert (WEB_DIR / "pncp-radar.js").is_file()
    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for dom_id in (
        "pncp-radar-panel",
        "pncp-uf",
        "pncp-cnae-query",
        "pncp-cnae-group",
        "pncp-tag",
        "pncp-results-list",
        "pncp-rss-link",
    ):
        assert f'id="{dom_id}"' in index_html, f"Missing #{dom_id} in web/index.html"
    assert "btn-secondary" not in index_html

    styles_css = (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    for token in (
        'input[type="search"]',
        "grid-template-columns: minmax(0, 1fr);",
        "min-width: 0;",
    ):
        assert token in styles_css, f"Missing '{token}' in web/styles.css"

    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    assert '"./pncp-radar.js"' in sw_js
    assert "PNCP_CACHE_NAME" in sw_js
    assert "isPncpDynamicRequest" in sw_js
    precache_block = sw_js.split("const PRECACHE_URLS = [", 1)[1].split("];", 1)[0]
    assert "data/pncp" not in precache_block


def test_pncp_radar_filter_and_zero_pii_mapping_in_node() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CNAE_SECTOR_GROUPS,
  PNCP_UFS,
  classifyNoticeCnaeGroups,
  filterPncpNotices,
  formatDeadlineCountdown,
  isNoticeStillOpen,
  mapNoticeToComprasInput,
  mapNoticeToPrecoInput,
  normalizeSearchText,
  resolveCnaeProfile,
  scoreNoticeForCnae,
} from "./pncp-radar.js";
import { containsPiiInInput } from "./share-state.js";

const catalog = JSON.parse(fs.readFileSync("./data/anexo_xi.json", "utf8"));
assert.equal(PNCP_UFS.length, 27);
assert.equal(CNAE_SECTOR_GROUPS.length, 10);
assert.equal(normalizeSearchText("Pintura Elétrica"), "pintura eletrica");

const nowMs = Date.parse("2027-01-15T12:00:00Z");
const notices = [
  {
    id: "12345678000199-1-000001/2027",
    uf: "SP",
    mun: "São Paulo",
    org: "Prefeitura Teste",
    mod: "dispensa",
    mod_label: "Dispensa Eletrônica",
    obj: "Pintura predial escolar e manutenção elétrica",
    obj_tipo: "servicos_art_18b",
    cnae_grupos: ["obras_manutencao"],
    val: "12500.00",
    fim: "2027-01-16T10:00:00Z",
    url: "https://pncp.gov.br/app/editais/12345678000199/2027/1",
    tags: ["contratamais", "excl_mei_2027", "excl_me_epp", "art_18b"],
  },
  {
    id: "12345678000199-1-000002/2027",
    uf: "SP",
    mun: "Campinas",
    org: "Autarquia Municipal",
    mod: "pregao",
    mod_label: "Pregão Eletrônico",
    obj: "Aquisição de suprimentos de informática",
    obj_tipo: "bens_comuns",
    cnae_grupos: ["comercio_suprimentos", "ti_telecom_grafica"],
    val: "65000.00",
    fim: "2027-01-25T18:00:00Z",
    url: "https://pncp.gov.br/app/editais/12345678000199/2027/2",
    tags: ["excl_me_epp"],
  },
  {
    id: "12345678000199-1-000003/2027",
    uf: "SP",
    mun: "Santos",
    org: "Empresa Expired",
    mod: "dispensa",
    mod_label: "Dispensa Eletrônica",
    obj: "Serviços expirados",
    obj_tipo: "servicos_comuns",
    val: "5000.00",
    fim: "2027-01-14T10:00:00Z",
    url: "https://pncp.gov.br/app/editais/12345678000199/2027/3",
    tags: [],
  },
];

assert.equal(isNoticeStillOpen(notices[0], nowMs), true);
assert.equal(isNoticeStillOpen(notices[2], nowMs), false);
const groupsReforma = classifyNoticeCnaeGroups({ obj: "Reforma elétrica predial" });
assert.ok(groupsReforma.includes("obras_manutencao"));

const urgentCd = formatDeadlineCountdown(notices[0].fim, nowMs);
assert.equal(urgentCd.urgent, true);
assert.ok(urgentCd.label.includes("22h"));

// Search ignores accents & drops expired item
const foundPaint = filterPncpNotices(notices, { query: "eletrica" }, nowMs);
assert.equal(foundPaint.length, 1);
assert.equal(foundPaint[0].mod, "dispensa");

// Max value + tag filter + sorting
const under30k = filterPncpNotices(notices, { maxValue: "30000" }, nowMs);
assert.equal(under30k.length, 1);

const contratamais = filterPncpNotices(notices, { tag: "contratamais" }, nowMs);
assert.equal(contratamais.length, 1);

const sortedDesc = filterPncpNotices(notices, { sortBy: "val_desc" }, nowMs);
assert.equal(sortedDesc.length, 2);
assert.equal(sortedDesc[0].val, "65000.00");

// CNAE matching via Anexo XI
const profile = resolveCnaeProfile("4321-5/00", catalog, "all");
assert.ok(profile && profile.targetGroups.includes("obras_manutencao"));
const score0 = scoreNoticeForCnae(notices[0], profile);
const score1 = scoreNoticeForCnae(notices[1], profile);
assert.ok(score0 && score0.score >= 60);
assert.equal(score1, null);

const matchedCnae = filterPncpNotices(
  notices,
  { cnaeQuery: "4321-5/00", anexoCatalog: catalog, sortBy: "cnae_match" },
  nowMs,
);
assert.equal(matchedCnae.length, 1);
assert.equal(matchedCnae[0].id, notices[0].id);
assert.ok(matchedCnae[0]._cnaeMatch.score >= 60);

// Mapping to Tool 6 stays zero-PII (no CNPJ, URL or control id leaks into mapped state)
const mapped = mapNoticeToComprasInput(notices[0], {
  porte_empresa: "mei",
  faturamento_acumulado_ano: "42000",
  meses_atividade_no_ano: 12,
  custo_execucao_estimado: "7000",
});
assert.equal(mapped.objeto, "servicos_art_18b");
assert.equal(mapped.modalidade, "dispensa_eletronica");
assert.equal(mapped.valor_estimado_item_ou_contrato, "12500.00");
assert.equal(mapped.faturamento_acumulado_ano, "42000");
assert.equal(mapped.objeto_divisivel_bens, false);
assert.equal(containsPiiInInput(mapped), null);
const serialized = JSON.stringify(mapped);
assert.ok(!serialized.includes("12345678000199"));
assert.ok(!serialized.includes("https://"));

// Mapping to Tool 5 (Preço/Margem) stays zero-PII and sets orgão público + 60% estimated unit cost
const mappedPreco = mapNoticeToPrecoInput(notices[0], { margem_lucro_desejada_pct: "28.00" });
assert.equal(mappedPreco.tipo_cliente, "orgao_publico");
assert.equal(mappedPreco.tipo_operacao, "servicos_iss");
assert.equal(mappedPreco.custo_direto_unitario, "7500.00");
assert.equal(mappedPreco.margem_lucro_desejada_pct, "28.00");
assert.equal(containsPiiInInput(mappedPreco), null);
const serializedPreco = JSON.stringify(mappedPreco);
assert.ok(!serializedPreco.includes("12345678000199"));
assert.ok(!serializedPreco.includes("https://"));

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


def test_bank_statement_ofx_csv_zero_pii_import_in_node() -> None:
    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    assert '"./bank-import.js"' in sw_js

    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  applyBankBatchToLivroCaixa,
  decodeBankBuffer,
  parseBankStatementZeroPii,
  summarizeBankBatch,
} from "./bank-import.js";
import {
  compactLivroCaixaForShare,
  computeLivroCaixaSummary,
  createDefaultLivroCaixaState,
} from "./livro-caixa.js";
import { containsPiiInInput, serializeShareFragment } from "./share-state.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));

const SECRET_PII_TOKENS = [
  "998877-6",
  "123.456.789-00",
  "12.345.678/0001-95",
  "cliente@teste.com.br",
  "JOAO DA SILVA",
  "MARIA OLIVEIRA",
  "fitid-secreto-99",
];

// 1) OFX SGML 1.x + XML 2.x mix com PII fake, transferencia propria, compras e despesas
const ofxSample = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKACCTFROM><BANKID>0260<ACCTID>998877-6</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20270310120000[-3:BRT]
<TRNAMT>4500.00
<FITID>fitid-secreto-99
<MEMO>PIX RECEBIDO DE JOAO DA SILVA CPF 123.456.789-00 cliente@teste.com.br
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20270312120000[-3:BRT]</DTPOSTED>
<TRNAMT>-3900.00</TRNAMT>
<MEMO>COMPRA ATACADAO FORNECEDOR CNPJ 12.345.678/0001-95</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20270315090000
<TRNAMT>-250.50
<MEMO>ENEL ENERGIA ELETRICA LOJA MARIA OLIVEIRA
<STMTTRN>
<TRNTYPE>OTHER
<DTPOSTED>20270320080000
<TRNAMT>-1000.00
<MEMO>RESGATE CDB MESMA TITULARIDADE 998877-6
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

const ofxParsed = parseBankStatementZeroPii(ofxSample, {
  defaultRevenueCategory: "receita_comercio",
});
assert.equal(ofxParsed.formato_origem, "ofx");
assert.equal(ofxParsed.total_itens, 4);
assert.equal(ofxParsed.itens_validos, 3);
assert.equal(ofxParsed.itens_ignorados, 1);
assert.equal(ofxParsed.total_receitas_brl, "4500.00");
assert.equal(ofxParsed.total_compras_brl, "3900.00");
assert.equal(ofxParsed.total_despesas_brl, "250.50");
assert.equal(ofxParsed.itens[0].categoria, "receita_comercio");
assert.equal(ofxParsed.itens[1].categoria, "compras_mercadorias");
assert.equal(ofxParsed.itens[2].categoria, "despesas_comprovadas");
assert.equal(ofxParsed.itens[3].categoria, "ignorar");
assert.equal(containsPiiInInput(ofxParsed), null);
const ofxSerialized = JSON.stringify(ofxParsed);
for (const tok of SECRET_PII_TOKENS) {
  assert.ok(!ofxSerialized.includes(tok), `PII token leaked in OFX output: ${tok}`);
}

// 2) Nubank CSV
const nubankCsv = [
  "Data,Valor,Identificador,Descrição",
  "05/04/2027,2200.00,id-pix-001,Transferência recebida pelo Pix - MARIA OLIVEIRA 123.456.789-00",
  "06/04/2027,-85.00,id-das-002,Pagamento DAS PGMEI",
].join("\n");
const nuParsed = parseBankStatementZeroPii(nubankCsv);
assert.equal(nuParsed.preset_detectado, "nubank");
assert.equal(nuParsed.total_receitas_brl, "2200.00");
assert.equal(nuParsed.total_despesas_brl, "85.00");
assert.equal(containsPiiInInput(nuParsed), null);
assert.ok(!JSON.stringify(nuParsed).includes("MARIA OLIVEIRA"));

// 3) Banco Inter CSV com preambulo de conta e linhas de saldo
const interCsv = [
  "Extrato Conta Corrente;Banco Inter",
  "Conta ;998877-6",
  "Saldo Disponivel;1.000,00",
  "",
  "Data Lançamento;Histórico;Descrição;Valor;Saldo",
  "10/05/2027;Pix recebido;JOAO DA SILVA cliente@teste.com.br;1.500,00;2.500,00",
  "11/05/2027;Compra fornecedor;Distribuidora Embalagens LTDA 12.345.678/0001-95;-600,00;1.900,00",
].join("\n");
const interParsed = parseBankStatementZeroPii(interCsv);
assert.equal(interParsed.preset_detectado, "inter");
assert.ok(interParsed.pii_descartados_resumo.campos_conta_cabecalho >= 3);
assert.equal(interParsed.total_receitas_brl, "1500.00");
assert.equal(interParsed.total_compras_brl, "600.00");
assert.ok(!JSON.stringify(interParsed).includes("cliente@teste.com.br"));

// 4) Itau CSV com colunas separadas Credito / Debito + ISO-8859-1 fallback decode
const itauLatin1Bytes = Buffer.from(
  [
    "Data;Lancamento;Ag./Origem;Credito;Debito",
    "12/06/2027;Recebimento servicos consultoria;0001;3200,00;",
    "13/06/2027;Tarifa Bancaria Mensal;0001;;49,90",
    "",
  ].join("\n"),
  "latin1",
);
const decodedItau = decodeBankBuffer(itauLatin1Bytes);
const itauParsed = parseBankStatementZeroPii(decodedItau);
assert.equal(itauParsed.preset_detectado, "itau");
assert.equal(itauParsed.total_receitas_brl, "3200.00");
assert.equal(itauParsed.total_despesas_brl, "49.90");

// 5) BB e Cora (ENTRADA / SAIDA + Saldo Anterior)
const bbCsv = [
  "Data;Dependencia Origem;Historico;Numero do documento;Valor",
  "01/07/2027;;Saldo Anterior;;500,00",
  "02/07/2027;0123;Pix Recebido Cliente 123.456.789-00;9988;1800,00 C",
  "03/07/2027;0123;Fornecedor Mercadoria Atacado;7766;1200,00 D",
].join("\n");
const bbParsed = parseBankStatementZeroPii(bbCsv);
assert.equal(bbParsed.total_receitas_brl, "1800.00");
assert.equal(bbParsed.total_compras_brl, "1200.00");
assert.ok(bbParsed.linhas_saldo_descartadas >= 1);

const coraCsv = [
  "Data;Tipo;Descrição;Valor",
  "05/08/2027;ENTRADA;Venda Loja Shopee;950,00",
  "06/08/2027;SAIDA;Internet Vivo Fibra;120,00",
].join("\n");
const coraParsed = parseBankStatementZeroPii(coraCsv, { preset: "cora" });
assert.equal(coraParsed.preset_detectado, "cora");
assert.equal(coraParsed.total_receitas_brl, "950.00");
assert.equal(coraParsed.total_despesas_brl, "120.00");

// 6) Aplicacao no Livro-Caixa (somar & substituir_meses), alerta 80% compras e link #s=
const initialLc = createDefaultLivroCaixaState(2027, "comercio");
const applied1 = applyBankBatchToLivroCaixa(initialLc, ofxParsed.itens, {
  mergeMode: "somar",
  useComNf: true,
  targetYear: 2027,
});
assert.equal(applied1.appliedCount, 3);
assert.equal(applied1.state.meses[2].comercio_com_nf, "4500.00");
assert.equal(applied1.state.meses[2].compras_mercadorias, "3900.00");
assert.equal(applied1.state.meses[2].despesas_comprovadas, "250.50");

const summary = computeLivroCaixaSummary(applied1.state, paramsPayload, "2027-01-15");
assert.equal(summary.receita_bruta_total_anual, "4500.00");
assert.equal(summary.compras_mercadorias_total, "3900.00");
assert.equal(summary.alerta_regra_80_compras, true);

const appliedReplace = applyBankBatchToLivroCaixa(applied1.state, ofxParsed.itens, {
  mergeMode: "substituir_meses",
  useComNf: true,
  targetYear: 2027,
});
assert.equal(appliedReplace.state.meses[2].comercio_com_nf, "4500.00");

const frag = serializeShareFragment(
  "livro-caixa",
  "2027-01-15",
  compactLivroCaixaForShare(applied1.state),
);
assert.ok(frag.startsWith("#s="));

const batchSum = summarizeBankBatch(ofxParsed.itens);
assert.equal(batchSum.total_receitas_brl, "4500.00");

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


def test_validador_xml_web_assets_and_sw_precache() -> None:
    assert (WEB_DIR / "xml-sanitizer.js").is_file()
    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    assert '"./xml-sanitizer.js"' in sw_js

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    assert "btn-secondary" not in index_html
    for token in (
        "Todas (14)",
        "Rotina &amp; CNAE (5)",
        "Diagnóstico (3)",
        "Estratégia ME (0)",
        'data-preset="eletricista-18b"',
        'data-preset="calendario-mei-2027-perdao"',
        'id="hub-profile-tabs"',
        'id="btn-theme-toggle"',
        'id="tab-validador-xml"',
        'id="form-panel-validador-xml"',
        'id="xml-file-input"',
        'id="btn-xml-load-file"',
        'id="btn-xml-sample-mei"',
        'id="xml-sanitize-badge"',
        'id="tab-raio-x"',
        'id="form-panel-raio-x"',
        'data-preset="raio-x-estouro-me"',
        'id="btn-rx-toggle-all"',
        'data-raiox-step="2"',
    ):
        assert token in index_html, f"Missing '{token}' in web/index.html"

    webmcp_js = (WEB_DIR / "webmcp.js").read_text(encoding="utf-8")
    assert "auditar_resumo_xml_fiscal" in webmcp_js
    assert "diagnostico_completo_mei_me" in webmcp_js


def test_hardening_zero_pii_patterns_and_safe_links() -> None:
    for js_file in WEB_DIR.rglob("*.js"):
        assert "var(--muted" not in js_file.read_text(encoding="utf-8"), str(js_file)
    dom_js = (WEB_DIR / "app" / "dom.js").read_text(encoding="utf-8")
    assert "function safeHttpsUrl(" in dom_js

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação Web.")
    script = r"""
import assert from "node:assert/strict";
import { containsPiiInInput } from "./share-state.js";

for (const sample of [
  "35261212345678000195550010000000011000000011",
  "(11) 99876-5432",
  "01001-000",
  "123.45678.90-1",
  "123 456 789 00",
  "550e8400-e29b-41d4-a716-446655440000",
]) {
  assert.ok(containsPiiInInput(sample) !== null, `Failed to reject ${sample}`);
}
for (const safe of ["4321-5/00", "22021000", "115022000", "2027-01-15"]) {
  assert.equal(containsPiiInInput(safe), null, `False positive on ${safe}`);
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


def test_strict_offline_privacy_csp_and_parser_caps() -> None:
    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    styles_css = (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    http_app_py = (ROOT_DIR / "src" / "mei_br" / "http_app.py").read_text(encoding="utf-8")

    for forbidden in ("fonts.googleapis.com", "fonts.gstatic.com"):
        assert forbidden not in index_html
        assert forbidden not in styles_css
        assert forbidden not in http_app_py

    assert 'http-equiv="Content-Security-Policy"' in index_html
    assert "script-src 'self'" in index_html
    assert "frame-ancestors" not in index_html

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação de limites dos parsers.")

    script = r"""
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  inflateRawBytes,
  unzipEntries,
  zipStoreEntries,
  MAX_ENTRY_BYTES,
  MAX_TOTAL_UNCOMPRESSED_BYTES,
} from "./xlsx-mini.js";
import {
  parseOfxZeroPii,
  parseBankCsvZeroPii,
  parseBankStatementZeroPii,
  MAX_BANK_FILE_CHARS,
  MAX_BANK_TRANSACTIONS,
} from "./bank-import.js";

assert.equal(MAX_ENTRY_BYTES, 10 * 1024 * 1024);
assert.equal(MAX_TOTAL_UNCOMPRESSED_BYTES, 20 * 1024 * 1024);
assert.equal(MAX_BANK_FILE_CHARS, 5 * 1024 * 1024);
assert.equal(MAX_BANK_TRANSACTIONS, 20000);

// Streaming inflate cap aborts before buffering entire stream
const zeros = new Uint8Array(64 * 1024);
const deflated = zlib.deflateRawSync(zeros);
await assert.rejects(inflateRawBytes(deflated, 4096), /limite máximo de segurança/);

// Crafted ZIP bomb whose header lies about uncompressedSize (declares 10, inflates >10 MB)
const bombPayload = new Uint8Array(MAX_ENTRY_BYTES + 4096);
const bombDeflated = zlib.deflateRawSync(bombPayload);
const storedZip = zipStoreEntries([{ name: "bomb.xml", data: bombDeflated }]);
const dv = new DataView(storedZip.buffer);
dv.setUint16(8, 8, true); // local header compression = deflate
dv.setUint32(22, 10, true); // lie uncompressedSize in local header
const cdOff = dv.getUint32(storedZip.byteLength - 6, true);
dv.setUint16(cdOff + 10, 8, true); // central dir compression = deflate
dv.setUint32(cdOff + 24, 10, true); // lie uncompressedSize in central directory
await assert.rejects(unzipEntries(storedZip), /limite máximo de segurança/);

// Bank parser caps: oversize raw input and oversize row counts
const bigStr = "A".repeat(MAX_BANK_FILE_CHARS + 1);
assert.throws(() => parseOfxZeroPii(bigStr), /limite máximo de segurança/);
assert.throws(() => parseBankCsvZeroPii(bigStr), /limite máximo de segurança/);
assert.throws(() => parseBankStatementZeroPii(bigStr), /limite máximo de segurança/);

const trn = "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270110<TRNAMT>10.00<MEMO>pix</STMTTRN>";
const manyTxns = `<OFX><BANKTRANLIST>${trn.repeat(MAX_BANK_TRANSACTIONS + 1)}</BANKTRANLIST></OFX>`;
assert.throws(() => parseOfxZeroPii(manyTxns), /limite de segurança/);

const csvRow = "2027-01-10;Venda pix;10,00\n";
const manyCsvRows = "Data;Descricao;Valor\n" + csvRow.repeat(MAX_BANK_TRANSACTIONS + 1);
assert.throws(() => parseBankCsvZeroPii(manyCsvRows), /limite de segurança/);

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


def test_sw_precaches_all_web_js_modules() -> None:
    import re

    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    m = re.search(r"const PRECACHE_URLS\s*=\s*\[(.*?)\];", sw_js, re.S)
    assert m is not None
    precache_block = m.group(1)
    assert "data/pncp" not in precache_block

    precache_entries = set(re.findall(r'"([^"]+)"', precache_block))
    for js_file in WEB_DIR.rglob("*.js"):
        rel = f"./{js_file.relative_to(WEB_DIR).as_posix()}"
        if rel == "./sw.js":
            continue
        assert rel in precache_entries, f"Missing {rel} in web/sw.js PRECACHE_URLS"

    assert "./data/cnae_sectors.json" in precache_entries
    assert "./data/cnae-sectors.js" in precache_entries
    assert "./data/ncm_comex.json" in precache_entries


def test_web_modular_esm_exports_in_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação de módulos ESM web.")

    script = r"""
import assert from "node:assert/strict";
import * as engine from "./engine.js";
import * as stateMod from "./app/state.js";
import * as domMod from "./app/dom.js";
import * as formsMod from "./app/forms.js";
import * as presetsMod from "./app/presets.js";
import * as renderMei from "./app/render-mei-core.js";
import * as renderTrib from "./app/render-tributario.js";
import * as renderOp from "./app/render-operacional.js";
import * as renderAud from "./app/render-auditoria.js";
import * as lcUi from "./app/livro-caixa-ui.js";
import * as pncpUi from "./app/pncp-ui.js";

const expectedEngineFns = [
  "evaluateCnaeMei",
  "evaluateDesenquadramentoMei",
  "evaluatePerdaoDividasMei",
  "evaluateFuncionarioMei",
  "evaluatePrecoNfseMei",
  "evaluateComprasPublicasMei",
  "evaluateIrpfMei",
  "evaluateFatorRMe",
  "evaluatePrevidenciaMei",
  "evaluateReformaTributariaMe",
  "evaluateExportacaoServicos",
  "evaluateConflitosMei",
  "evaluateCreditoOficialMei",
  "evaluateGuiaOperacaoMei",
  "evaluateSegregacaoPgdas",
  "evaluateSimplesVsPresumido",
  "evaluateNanoempreendedor",
  "evaluateRetiradaSociosMe",
  "evaluateParcelamentoDividas",
  "evaluateUnitEconomicsDifal",
  "evaluateRescisaoEquipe",
  "evaluateCalendarioObrigacoes",
  "evaluateCapitalGiroSplit",
  "evaluateValidadorXml",
  "evaluateImportacaoProdutos",
  "evaluateExportacaoProdutos",
  "evaluateRaioX",
];
for (const fnName of expectedEngineFns) {
  assert.equal(typeof engine[fnName], "function", `Missing export engine.${fnName}`);
}
assert.ok(Array.isArray(engine.DEFAULT_CANAIS_VENDA) && engine.DEFAULT_CANAIS_VENDA.length >= 7);
assert.equal(stateMod.TOOL_IDS.length, 28);
assert.equal(typeof domMod.safeHttpsUrl, "function");
assert.equal(typeof formsMod.readToolInput, "function");
assert.equal(typeof formsMod.applyToolState, "function");
assert.equal(typeof presetsMod.PRESETS, "object");
assert.equal(typeof renderMei.renderCnaeResults, "function");
assert.equal(typeof renderTrib.renderIrpfMeiResults, "function");
assert.equal(typeof renderOp.renderConflitosMeiResults, "function");
assert.equal(typeof renderAud.renderRaioXResults, "function");
assert.equal(typeof lcUi.initLivroCaixaUi, "function");
assert.equal(typeof pncpUi.initPncpUi, "function");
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


def test_accessibility_raiox_hero_and_lazy_loaders() -> None:
    """Garante Hub-First agrupado, ARIA regions/cards, zero btn-secondary e lazy import()."""
    import re as _re
    import shutil as _shutil
    from html.parser import HTMLParser as _HTMLParser

    html_text = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for req_id in (
        "hub-view",
        "home-raiox-hero",
        "btn-hero-open-raiox",
        "active-calc-bar",
        "btn-back-hub",
        "quick-calc-select",
        "hub-search",
        "workspace-view",
    ):
        assert f'id="{req_id}"' in html_text, req_id
    assert "btn-secondary" not in html_text

    for js_file in sorted(WEB_DIR.rglob("*.js")):
        assert "btn-secondary" not in js_file.read_text(encoding="utf-8"), str(js_file)

    class _AriaIndexParser(_HTMLParser):
        def __init__(self) -> None:
            super().__init__()
            self.groups: list[dict[str, str | None]] = []
            self.cards: list[dict[str, str | None]] = []
            self.panels: list[dict[str, str | None]] = []

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            attr_map = dict(attrs)
            classes = (attr_map.get("class") or "").split()
            el_id = attr_map.get("id") or ""
            if "hub-group" in classes:
                self.groups.append(attr_map)
            if tag == "button" and "hub-card" in classes:
                self.cards.append(attr_map)
            elif el_id.startswith("form-panel-"):
                self.panels.append(attr_map)

    parser = _AriaIndexParser()
    parser.feed(html_text)

    assert len(parser.groups) == 5
    assert len(parser.cards) == 28
    assert len(parser.panels) == 28

    for card in parser.cards:
        tab_id = card.get("id") or ""
        assert tab_id.startswith("tab-"), card
        suffix = tab_id.removeprefix("tab-")
        assert card.get("aria-controls") == f"form-panel-{suffix}", card

    for panel in parser.panels:
        panel_id = panel.get("id") or ""
        suffix = panel_id.removeprefix("form-panel-")
        assert panel.get("role") == "region", panel
        assert panel.get("aria-labelledby") == f"tab-{suffix}", panel

    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    static_imports = _re.findall(
        r'^\s*import\b[^;]*?\bfrom\s+["\']([^"\']+)["\']',
        app_js,
        flags=_re.MULTILINE,
    )
    assert "./app/loaders.js" in static_imports
    forbidden_static = {
        "./engine.js",
        "./livro-caixa.js",
        "./bank-import.js",
        "./xml-sanitizer.js",
        "./report-tools.js",
        "./pncp-radar.js",
        "./webmcp.js",
    }
    for imp in static_imports:
        assert imp not in forbidden_static, f"Static import proibido em app.js: {imp}"
        assert not imp.startswith("./app/render-"), f"Render estático em app.js: {imp}"

    for token in ("ArrowRight", "ArrowLeft", "Home", "End", "hashchange"):
        assert token in app_js

    for mod_name in (
        "hub-ux.js",
        "livro-caixa.js",
        "bank-import.js",
        "pncp-radar.js",
        "xml-sanitizer.js",
    ):
        mod_text = (WEB_DIR / mod_name).read_text(encoding="utf-8")
        assert _re.search(r'from\s+["\']\./engine/core\.js["\']', mod_text), mod_name
        assert "./engine.js" not in mod_text, mod_name

    node = _shutil.which("node")
    assert node is not None
    expected_slugs = json.dumps(
        {spec.tool_id: spec.slug for spec in TOOL_SPECS}, ensure_ascii=False
    )
    expected_groups = json.dumps(
        {spec.tool_id: spec.ui_group for spec in TOOL_SPECS}, ensure_ascii=False
    )
    script = f"""
import assert from "node:assert/strict";
import {{ loadToolBundle }} from './app/loaders.js';
import {{ TOOL_SLUGS }} from './app/state.js';
import {{ getGroupForTool }} from './hub-ux.js';
assert.deepEqual(TOOL_SLUGS, {expected_slugs});
const expectedGroups = {expected_groups};
for (const [tid, grp] of Object.entries(expectedGroups)) {{
  assert.equal(getGroupForTool(tid), grp);
}}
const cnae = await loadToolBundle('cnae');
const raiox = await loadToolBundle('raio-x');
const ok = (
  typeof cnae?.engine?.evaluateCnaeMei === 'function' &&
  typeof cnae?.render?.renderCnaeResults === 'function' &&
  typeof raiox?.engine?.evaluateRaioX === 'function' &&
  typeof raiox?.render?.renderRaioXResults === 'function'
);
console.log(JSON.stringify({{ ok }}));
if (!ok) process.exit(1);
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True


def test_social_cards_seo_icons_and_404(tmp_path: Path) -> None:
    """Valida ícones PNG, OG cards por ferramenta, JSON-LD, diretórios SEO, SW e 404."""
    import html as _html
    import re as _re

    from PIL import Image

    from mei_br import __version__

    icon_expectations = {
        "favicon-48.png": (48, 48),
        "apple-touch-icon.png": (180, 180),
        "icon-192.png": (192, 192),
        "icon-512.png": (512, 512),
        "icon-maskable-512.png": (512, 512),
    }
    for name, expected_size in icon_expectations.items():
        path = WEB_DIR / "icons" / name
        assert path.is_file(), f"Missing icon: {path}"
        with Image.open(path) as im:
            assert im.format == "PNG"
            assert im.size == expected_size

    favicon_ico = WEB_DIR / "favicon.ico"
    assert favicon_ico.is_file()
    with Image.open(favicon_ico) as im:
        assert im.format == "ICO"
        assert im.info.get("sizes") == {(16, 16), (32, 32), (48, 48)}

    expected_og_names = {"home.png", *(f"{spec.slug}.png" for spec in TOOL_SPECS)}
    actual_og_names = {p.name for p in (WEB_DIR / "og").glob("*.png")}
    assert actual_og_names == expected_og_names

    og_digests: set[bytes] = set()
    for name in sorted(expected_og_names):
        og_path = WEB_DIR / "og" / name
        assert og_path.is_file(), f"Missing committed OG card: {og_path}"
        with Image.open(og_path) as im:
            assert im.format == "PNG"
            assert im.size == (1200, 630)
            assert im.mode == "RGB"
            og_digests.add(og_path.read_bytes())
    assert len(og_digests) == 29

    manifest = json.loads((WEB_DIR / "manifest.webmanifest").read_text(encoding="utf-8"))
    icon_srcs = {entry["src"] for entry in manifest["icons"]}
    assert "./icons/icon-192.png" in icon_srcs
    assert "./icons/icon-512.png" in icon_srcs
    assert "./icons/icon-maskable-512.png" in icon_srcs

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    title_m = _re.search(r"<title>(.*?)</title>", index_html)
    assert title_m is not None
    assert len(title_m.group(1)) <= 65

    desc_m = _re.search(r'<meta\s+name="description"\s+content="([^"]*)"', index_html)
    assert desc_m is not None
    assert len(_html.unescape(desc_m.group(1))) <= 160

    for token in (
        'name="robots" content="index,follow,max-image-preview:large"',
        '<h1 class="brand-title">mei-br</h1>',
        'property="og:image" content="https://vstiago.github.io/mei-br/og/home.png"',
        'name="twitter:card" content="summary_large_image"',
        'rel="sitemap" type="application/xml" title="Sitemap" href="./sitemap.xml"',
        'type="application/rss+xml" href="./pncp-mei.xml"',
        'rel="icon" href="./favicon.ico" sizes="any"',
        'rel="icon" href="./icons/favicon-48.png"',
        'rel="apple-touch-icon" href="./icons/apple-touch-icon.png"',
        'href="https://vstiago.github.io/"',
        'href="https://vstiago.github.io/dev/"',
        "https://vstiago.github.io/estudante-br/",
        "https://vstiago.github.io/atlas-risco-br/",
    ):
        assert token in index_html, f"Missing token in index.html: {token}"
    assert index_html.count("https://vstiago.github.io/estudante-br/") >= 2

    ld_m = _re.search(
        r'<script id="structured-data" type="application/ld\+json">(.*?)</script>',
        index_html,
        flags=_re.DOTALL,
    )
    assert ld_m is not None
    home_ld = json.loads(ld_m.group(1))
    assert home_ld["@graph"][0]["@type"] == "WebSite"
    assert home_ld["@graph"][1]["@type"] == "WebApplication"
    assert home_ld["@graph"][1]["softwareVersion"] == __version__
    assert home_ld["@graph"][2]["@type"] == "FAQPage"
    assert len(home_ld["@graph"][2]["mainEntity"]) == 4

    all_slugs = {s.slug for s in TOOL_SPECS}
    for spec in TOOL_SPECS:
        assert len(spec.title) <= 60, f"{spec.slug} title too long: {spec.title}"
        assert spec.title.endswith(" — mei-br")
        assert len(spec.description) <= 160, f"{spec.slug} desc too long: {spec.description}"
        assert len(spec.faqs) == 3, spec.slug
        assert len(spec.related_slugs) >= 3, spec.slug
        assert all(rel in all_slugs and rel != spec.slug for rel in spec.related_slugs), spec.slug
        assert f'href="./{spec.slug}/"' in index_html

    page_404 = (WEB_DIR / "404.html").read_text(encoding="utf-8")
    assert "<script>" not in page_404.lower()
    assert _re.findall(r"<script\b[^>]*>", page_404.lower()) == [
        '<script src="/mei-br/vendor/ecobr/theme-init.js">'
    ]
    assert 'name="robots" content="noindex"' in page_404
    assert 'href="/mei-br/favicon.ico"' in page_404
    assert 'href="/mei-br/"' in page_404
    for spec in TOOL_SPECS:
        assert f'href="/mei-br/{spec.slug}/"' in page_404

    llms_txt = (WEB_DIR / "llms.txt").read_text(encoding="utf-8")
    for eco_url in (
        "https://vstiago.github.io/",
        "https://vstiago.github.io/dev/",
        "https://vstiago.github.io/atlas-risco-br/",
        "https://vstiago.github.io/atlas-risco-br/llms.txt",
    ):
        assert eco_url in llms_txt, f"Missing {eco_url} in llms.txt"

    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    assert '"./favicon.ico"' in sw_js
    assert '"./icons/icon-192.png"' in sw_js
    assert '"./icons/favicon-48.png"' in sw_js
    assert "/og/" not in sw_js and '"./og/' not in sw_js

    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    assert "document.title =" in app_js
    assert "navigator.serviceWorker.register(`${swPrefix}sw.js`" in app_js
    assert "!initialToolId" not in app_js

    from html.parser import HTMLParser as _HTMLParser

    class _TagBalanceParser(_HTMLParser):
        def __init__(self) -> None:
            super().__init__()
            self.depth = {"div": 0, "section": 0}

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            if tag in self.depth:
                self.depth[tag] += 1

        def handle_endtag(self, tag: str) -> None:
            if tag in self.depth:
                self.depth[tag] -= 1

    def _word_set(raw_html: str) -> set[str]:
        stripped = _re.sub(r"<(script|style)[^>]*>.*?</\1>|<[^>]+>", " ", raw_html, flags=_re.S)
        return set(_re.findall(r"\w+", stripped.lower()))

    def _main_word_set(raw_html: str) -> set[str]:
        match = _re.search(r"<main\b[^>]*>(.*?)</main>", raw_html, flags=_re.S | _re.I)
        return _word_set(match.group(1) if match else raw_html)

    subroute_main_words: dict[str, set[str]] = {}

    build_site(tmp_path)
    assert (tmp_path / "favicon.ico").is_file()
    with Image.open(tmp_path / "og" / "home.png") as im:
        assert im.size == (1200, 630)

    home_words = _word_set(index_html)
    subroute_words: dict[str, set[str]] = {}

    for spec in TOOL_SPECS:
        og_path = tmp_path / "og" / f"{spec.slug}.png"
        assert og_path.is_file(), f"Missing OG image for {spec.slug}"
        with Image.open(og_path) as im:
            assert im.size == (1200, 630)

        sub_html = (tmp_path / spec.slug / "index.html").read_text(encoding="utf-8")
        assert len(sub_html.encode("utf-8")) < 65_000, f"Subroute too large: {spec.slug}"

        bal = _TagBalanceParser()
        bal.feed(sub_html)
        assert bal.depth == {"div": 0, "section": 0}, f"Unbalanced HTML in {spec.slug}: {bal.depth}"

        assert 'name="robots" content="index,follow,max-image-preview:large"' in sub_html
        assert f"https://vstiago.github.io/mei-br/{spec.slug}/" in sub_html
        assert f"https://vstiago.github.io/mei-br/og/{spec.slug}.png" in sub_html
        assert 'href="../favicon.ico"' in sub_html
        assert 'href="../sitemap.xml"' in sub_html
        assert 'class="brand-title brand-title-subroute"' in sub_html
        assert 'id="subroute-heading"' in sub_html
        assert 'href="../raio-x/"' in sub_html
        assert 'id="home-raiox-hero"' not in sub_html
        assert 'id="hub-view"' not in sub_html
        assert '<div id="active-calc-bar" class="active-calc-bar no-print">' in sub_html
        assert 'id="btn-back-hub" class="btn btn-primary btn-sm" href="../"' in sub_html
        assert '<div id="workspace-view" class="workspace">' in sub_html
        assert "Carregando tabelas normativas e catálogo oficial…" not in sub_html
        assert 'class="static-tool-preview"' in sub_html
        assert 'id="route-seo-guide"' in sub_html
        assert sub_html.count('class="faq-item"') == 3
        for rel_slug in spec.related_slugs:
            assert f'href="../{rel_slug}/"' in sub_html

        sub_ld_m = _re.search(
            r'<script id="structured-data" type="application/ld\+json">(.*?)</script>',
            sub_html,
            flags=_re.DOTALL,
        )
        assert sub_ld_m is not None
        sub_ld = json.loads(sub_ld_m.group(1).replace("<\\/", "</"))
        assert sub_ld["@graph"][0]["@type"] == "SoftwareApplication"
        assert sub_ld["@graph"][0]["softwareVersion"] == __version__
        assert sub_ld["@graph"][1]["@type"] == "BreadcrumbList"
        assert len(sub_ld["@graph"][1]["itemListElement"]) == 3
        assert sub_ld["@graph"][2]["@type"] == "FAQPage"
        assert len(sub_ld["@graph"][2]["mainEntity"]) == 3

        assert (
            f'<div id="form-panel-{spec.tool_id}" class="tool-form" '
            'role="region" aria-labelledby="subroute-heading"' in sub_html
        )
        for other in TOOL_SPECS:
            if other.tool_id != spec.tool_id:
                assert f'id="form-panel-{other.tool_id}"' not in sub_html

        sub_words = _word_set(sub_html)
        subroute_words[spec.slug] = sub_words
        subroute_main_words[spec.slug] = _main_word_set(sub_html)
        jaccard_home = len(home_words & sub_words) / len(home_words | sub_words)
        assert jaccard_home < 0.40, f"Home vs {spec.slug} similarity too high: {jaccard_home:.3f}"

    slugs = sorted(subroute_words)
    for idx, slug_a in enumerate(slugs):
        for slug_b in slugs[idx + 1 :]:
            words_a = subroute_words[slug_a]
            words_b = subroute_words[slug_b]
            jac = len(words_a & words_b) / len(words_a | words_b)
            assert jac < 0.68, f"{slug_a} vs {slug_b} full similarity too high: {jac:.3f}"

            main_a = subroute_main_words[slug_a]
            main_b = subroute_main_words[slug_b]
            jac_main = len(main_a & main_b) / len(main_a | main_b)
            assert jac_main < 0.50, f"{slug_a} vs {slug_b} main similarity too high: {jac_main:.3f}"


def test_eco_wbs_1_1_wave1_regressions() -> None:
    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    sw_runtime = (WEB_DIR / "vendor" / "ecobr" / "sw-runtime.js").read_text(encoding="utf-8")
    assert 'cachePrefix: "mei-br-"' in sw_js
    assert "k.startsWith(cachePrefix)" in sw_runtime
    assert "ignoreSearch: true" in sw_runtime
    assert '"./icons/icon-512.png"' in sw_js
    assert '"./icons/icon-maskable-512.png"' in sw_js
    assert '"./icons/apple-touch-icon.png"' in sw_js
    assert "caches.open(cacheName)" in sw_runtime

    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    assert 'updateViaCache: "none"' in app_js

    conflitos_py = (WEB_DIR.parent / "src" / "mei_br" / "rules" / "conflitos_mei.py").read_text(
        encoding="utf-8"
    )
    conflitos_js = (WEB_DIR / "engine" / "conflitos-credito-guia.js").read_text(encoding="utf-8")
    assert "1.084/2025" not in conflitos_py
    assert "1.084/2025" not in conflitos_js
    assert "1.191/2026" in conflitos_py
    assert "1.191/2026" in conflitos_js

    manifest = json.loads((WEB_DIR / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert manifest["id"] == "/mei-br/"
    assert len(manifest.get("shortcuts", [])) >= 4
    sitemap_xml = (WEB_DIR / "sitemap.xml").read_text(encoding="utf-8")
    for shortcut in manifest["shortcuts"]:
        slug = shortcut["url"].removeprefix("./").strip("/")
        assert f"https://vstiago.github.io/mei-br/{slug}/" in sitemap_xml

    hub_ux = (WEB_DIR / "hub-ux.js").read_text(encoding="utf-8")
    assert "18 meses até R$ 706,00" in hub_ux

    node = shutil.which("node")
    if node is not None:
        script = r"""
import assert from "node:assert/strict";
import { parseShareFragment } from "./share-state.js";
import { registerWebMcpTools } from "./webmcp.js";

assert.equal(parseShareFragment("#s=%%%INVALID%%%"), null);
assert.equal(parseShareFragment("#s=eyJ0IjoiZGVz"), null);
assert.equal(parseShareFragment("#s=invalid_base64_and_json!!!"), null);
const badUtf8 = "#s=" + Buffer.from([0x7b, 0xff, 0x7d]).toString("base64url");
assert.equal(parseShareFragment(badUtf8), null);
assert.equal(parseShareFragment("#s=" + "A".repeat(4096 * 6 + 10)), null);
assert.equal(parseShareFragment("#s=" + Buffer.from("[]").toString("base64url")), null);
const arrFields = parseShareFragment("#s=eyJ0IjoicmFpby14IiwiZiI6WzEsMl19");
assert.deepEqual(arrFields?.formState, {});
assert.equal(parseShareFragment("#s=e30")?.toolId ?? null, null);

const registered = [];
let calls = 0;
Object.defineProperty(globalThis, "navigator", {
  value: {
    modelContext: {
      registerTool: async (tool) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("duplicate tool");
        }
        registered.push(tool.name);
      },
    },
  },
  configurable: true,
});
const ok = await registerWebMcpTools({}, {});
assert.equal(ok, true);
assert.equal(calls, 27);
assert.equal(registered.length, 26);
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


def test_eco_wbs_2_3_wave2_regressions(tmp_path: Path) -> None:
    import re

    from scripts.build_web_pages import build_site

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    styles_css = (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    tokens_css = (WEB_DIR / "vendor" / "ecobr" / "tokens.css").read_text(encoding="utf-8")
    components_css = (WEB_DIR / "vendor" / "ecobr" / "components.css").read_text(encoding="utf-8")
    combined_css = f"{tokens_css}\n{components_css}\n{styles_css}"
    manifest = json.loads((WEB_DIR / "manifest.webmanifest").read_text(encoding="utf-8"))
    page_404 = (WEB_DIR / "404.html").read_text(encoding="utf-8")
    sw_js = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    prefs_js = (WEB_DIR / "vendor" / "ecobr" / "prefs.js").read_text(encoding="utf-8")

    # 1. Teal identity & anti-FOUC + storage-synced controls
    assert manifest["theme_color"] == "#0f6b6e"
    assert (
        '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#0f6b6e"'
        in index_html
    )
    assert (
        '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0f1620"'
        in index_html
    )
    assert '<script src="./vendor/ecobr/theme-init.js"></script>' in index_html
    assert (WEB_DIR / "vendor" / "ecobr" / "theme-init.js").is_file()
    assert '"./vendor/ecobr/theme-init.js"' in sw_js
    assert "#0f6b6e" in combined_css and "#4fd1c5" in combined_css
    assert "--civic-green-btn" in combined_css
    for cid in ("btn-theme-toggle", "btn-font-dec", "btn-font-reset", "btn-font-inc"):
        assert f'id="{cid}"' in index_html

    # 2. Ecosystem Micro-Bar with all sibling portals opened in same tab
    assert '<nav class="eco-microbar' in index_html
    for sibling in ("direitos-br", "estudante-br", "saude-br", "campo-br", "atlas-risco-br"):
        assert f"vstiago.github.io/{sibling}/" in index_html
    assert not re.search(
        r'href="https://vstiago\.github\.io/[^"]*"[^>]*target="_blank"', index_html
    )

    # 3. Profile tabs (14 MEI / 14 ME) + no arbitrary 01..28 card numbers
    assert index_html.count('data-profile="mei"') == 14
    assert index_html.count('data-profile="me"') == 14
    assert not re.search(r'<span class="hub-card-kicker">\d{2}\s*·', index_html)
    assert not re.search(r'<h2 class="card-title">\d+\.\s+', index_html)

    # 4. Above-the-fold: collapsed native <details> triage, unified filter bar,
    #    moved ICS & XML details
    assert '<details id="triage-bar" class="triage-disclosure eco-triage no-print"' in index_html
    assert 'class="hub-filter-bar eco-filter-bar no-print"' in index_html
    assert "presets-disclosure" not in index_html
    header_slice = index_html.split("</header>", 1)[0]
    assert 'id="btn-annual-ics"' not in header_slice
    cal_slice = index_html.split('id="form-panel-calendario-obrigacoes"', 1)[1].split(
        'id="form-panel-capital-de-giro-split"', 1
    )[0]
    assert 'id="btn-annual-ics"' in cal_slice
    assert '<details id="xml-manual-fields"' in index_html

    # 5. Toolbar before results + native <dialog> panels & card wrapper
    results_slice = index_html.split('class="card results-card"', 1)[1].split("</section>", 1)[0]
    assert results_slice.index('class="toolbar-actions') < results_slice.index('id="results-root"')
    assert '<dialog id="share-panel"' in index_html
    assert '<dialog id="protocol-panel"' in index_html
    assert '<div class="eco-dialog-card">' in index_html

    # 6. CSS design token integrity, microbar parity & dark-print/404 sync
    defined_vars = set(re.findall(r"(--[a-z0-9-]+)\s*:", combined_css))
    for match in re.finditer(r"var\((--[a-z0-9-]+)(?:\s*,|\))", combined_css):
        var_name = match.group(1)
        if "," not in match.group(0):
            assert var_name in defined_vars, f"Undefined CSS custom property {var_name}"
    for legacy_var in ("--border-input", "--border-card", "--ink-main", "--bg-page"):
        assert legacy_var not in combined_css
    for micro_cls in (".eco-microbar", ".eco-pill", ".eco-microbar-utils", ".eco-util-btn"):
        assert micro_cls in combined_css
    assert ".eco-dialog-card" in styles_css
    assert "flex-wrap: wrap;" in styles_css.split(".eco-dialog-head {", 1)[1].split("}", 1)[0]
    assert ".eco-util-btn:disabled" in combined_css
    print_section = tokens_css.split("@media print", 1)[1]
    assert ':root:not([data-theme="light"])' in print_section
    assert "--civic-green: #0f6b6e;" in print_section
    assert "--civic-green-soft: #e6f5f5;" in print_section
    assert 'src="/mei-br/vendor/ecobr/theme-init.js"' in page_404
    assert page_404.index("/mei-br/vendor/ecobr/theme-init.js") < page_404.index(
        "/mei-br/styles.css"
    )
    assert "k === null ||" in prefs_js

    # 7. Plain-language hygiene across primary user-facing UI surfaces & buttons
    for forbidden in (
        "Zero-PII",
        "zero-PII",
        "RFC 5545",
        "Hub determinístico",
        "sem query string",
        "BigInt",
    ):
        assert forbidden not in index_html, f"Jargon {forbidden!r} left in web/index.html"
        assert forbidden not in page_404, f"Jargon {forbidden!r} left in web/404.html"
    assert "Zero-PII" not in json.dumps(manifest)
    assert "zero-PII" not in json.dumps(manifest)

    for rel_js in (
        "app/render-auditoria.js",
        "app/render-operacional.js",
        "app/render-tributario.js",
        "app/pncp-ui.js",
        "app/livro-caixa-ui.js",
        "app/forms.js",
    ):
        js_txt = (WEB_DIR / rel_js).read_text(encoding="utf-8")
        assert not re.search(r"Ferramenta \d+|Ferr\. \d+", js_txt), rel_js
        assert "Zero-PII" not in js_txt and "sem PII" not in js_txt, rel_js

    livro_caixa_js = (WEB_DIR / "livro-caixa.js").read_text(encoding="utf-8")
    assert "Ferramenta 2" not in livro_caixa_js
    assert "Ferramenta 7" not in livro_caixa_js
    assert "Zero-PII ativo" not in livro_caixa_js

    # 8. Subroute build preserves compact body.is-tool-mode, theme-init path, and unnumbered cards
    build_site(tmp_path)
    sub_xml = (tmp_path / "validador-xml" / "index.html").read_text(encoding="utf-8")
    assert 'class="is-tool-mode"' in sub_xml
    assert '<script src="../vendor/ecobr/theme-init.js"></script>' in sub_xml
    assert "Zero-PII" not in sub_xml and "zero-PII" not in sub_xml
    assert not re.search(r'class="related-tool-card"[^>]*>\s*<strong>\d{2}\s*·', sub_xml)
    built_pages = [p for p in tmp_path.rglob("index.html") if p.parent != tmp_path]
    assert len(built_pages) == 28
    for built_page in built_pages:
        page_txt = built_page.read_text(encoding="utf-8")
        for forbidden_sub in ("sem PII", "Zero-PII", "zero-PII", "Expurgo PII"):
            assert forbidden_sub not in page_txt, f"{forbidden_sub!r} left in {built_page}"

    node = shutil.which("node")
    if node is not None:
        script = r"""
import assert from "node:assert/strict";
import { TOOL_PROFILES, getProfileForTool } from "./hub-ux.js";
assert.equal(TOOL_PROFILES.mei.length, 14);
assert.equal(TOOL_PROFILES.me.length, 14);
const all = new Set([...TOOL_PROFILES.mei, ...TOOL_PROFILES.me]);
assert.equal(all.size, 28);
assert.equal(getProfileForTool("cnae"), "mei");
assert.equal(getProfileForTool("fator-r"), "me");
assert.equal(getProfileForTool("importacao-produtos"), "me");
assert.equal(getProfileForTool("exportacao-produtos"), "me");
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


def test_eco_wbs_3_3_ecobr_kit_adoption(tmp_path: Path) -> None:
    from ecobr_kit.audit import WebAuditConfig, audit_web_dir
    from ecobr_kit.sync import sync_web_assets
    from ecobr_kit.web_builder import check_balanced_tags

    sync_res = sync_web_assets(WEB_DIR / "vendor" / "ecobr", profile="core", check=True)
    assert sync_res.ok, f"Vendor assets out of sync: {sync_res}"

    issues = audit_web_dir(
        WebAuditConfig(
            web_dir=WEB_DIR,
            cache_prefix="mei-br-",
            require_all_js_precached=True,
        )
    )
    assert issues == [], f"Unexpected WebAuditConfig issues: {issues}"

    build_site(tmp_path)
    orig_index_len = len((WEB_DIR / "index.html").read_text(encoding="utf-8"))
    for slug, tool_id in (("validador-xml", "validador-xml"), ("raio-x", "raio-x")):
        sub_html = (tmp_path / slug / "index.html").read_text(encoding="utf-8")
        assert f'id="form-panel-{tool_id}"' in sub_html
        assert 'id="hub-view"' not in sub_html
        for other in TOOL_SPECS:
            if other.tool_id != tool_id:
                assert f'id="form-panel-{other.tool_id}"' not in sub_html
        assert check_balanced_tags(sub_html) == []
        assert len(sub_html) < orig_index_len

    assert len((tmp_path / "styles.css").read_text(encoding="utf-8")) < len(
        (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    )
    assert len((tmp_path / "vendor" / "ecobr" / "tokens.css").read_text(encoding="utf-8")) < len(
        (WEB_DIR / "vendor" / "ecobr" / "tokens.css").read_text(encoding="utf-8")
    )

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    node = shutil.which("node")
    assert node is not None
    node_script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MEI_SHARED_FIELD_LINKS,
  applySharedMeiProfile,
  clearSharedMeiProfile,
  syncMeiControlToShared,
} from "./shared-state.js";
import { buildMeiShareCardPayload, downloadMeiResultCardPng } from "./report-tools.js";
import { createCommandPalette } from "./vendor/ecobr/eco-shell.js";
import { ECO_FONT_KEY, ECO_THEME_KEY, initEcoPrefs } from "./vendor/ecobr/prefs.js";

const indexHtml = fs.readFileSync("./index.html", "utf-8");
for (const [key, spec] of Object.entries(MEI_SHARED_FIELD_LINKS)) {
  assert.ok(spec && Array.isArray(spec.controls) && spec.controls.length >= 2, key);
  for (const ctrlId of spec.controls) {
    assert.ok(indexHtml.includes(`id="${ctrlId}"`), `Missing shared control ID ${ctrlId}`);
  }
}

const sess = new Map();
const fakeSess = {
  getItem: (k) => sess.get(k) ?? null,
  setItem: (k, v) => sess.set(k, String(v)),
  removeItem: (k) => sess.delete(k),
};
Object.defineProperty(globalThis, "window", {
  value: { sessionStorage: fakeSess },
  configurable: true,
});
const controls = new Map([
  [
    "desenq-faturamento",
    { id: "desenq-faturamento", type: "number", value: "95000", tagName: "INPUT" },
  ],
  ["irpf-receita", { id: "irpf-receita", type: "number", value: "80000", tagName: "INPUT" }],
  ["rx-fat-12m", { id: "rx-fat-12m", type: "number", value: "0", tagName: "INPUT" }],
]);
const fakeDocShared = { getElementById: (id) => controls.get(id) || null };
syncMeiControlToShared(controls.get("desenq-faturamento"), fakeDocShared);
assert.equal(controls.get("irpf-receita").value, "95000");
assert.equal(controls.get("rx-fat-12m").value, "95000");
controls.get("irpf-receita").value = "120000";
syncMeiControlToShared(controls.get("irpf-receita"), fakeDocShared);
assert.equal(controls.get("desenq-faturamento").value, "95000");
assert.equal(controls.get("rx-fat-12m").value, "120000");
controls.set("nano-receita", { id: "nano-receita", type: "number", value: "0", tagName: "INPUT" });
applySharedMeiProfile(fakeDocShared);
assert.equal(controls.get("nano-receita").value, "120000");
clearSharedMeiProfile();

const cardOk = buildMeiShareCardPayload({
  toolId: "cnae",
  slug: "cnae-mei",
  toolTitle: "CNAE & Anexo XI",
  category: "Rotina MEI",
  refDateLabel: "2027",
  result: { alertas: ["Enquadrado no Anexo XI"], aviso_legal: "Simulador educativo offline." },
  shareUrl: "https://vstiago.github.io/mei-br/#s=abc",
});
assert.equal(cardOk.ok, true);
assert.equal(cardOk.payload.siteId, "mei");
assert.equal(cardOk.payload.appName, "mei-br");

const drawnFills = [];
const canvasStub = {
  width: 0,
  height: 0,
  getContext: () => ({
    font: "",
    textBaseline: "",
    strokeStyle: "",
    lineWidth: 1,
    set fillStyle(v) { drawnFills.push(v); },
    fillRect() {},
    beginPath() {},
    roundRect() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    fillText() {},
    measureText: (t) => ({ width: String(t).length * 9 }),
  }),
  toDataURL: () => "data:image/png;base64,iVBORw0KGgo=",
};
let clickedName = "";
const pngOut = downloadMeiResultCardPng({
  toolId: "cnae",
  slug: "cnae-mei",
  toolTitle: "CNAE & Anexo XI",
  result: { alertas: ["Enquadrado no Anexo XI"], aviso_legal: "Simulador educativo offline." },
  doc: {
    createElement: (tag) => {
      if (tag === "canvas") return canvasStub;
      return { href: "", download: "", click() { clickedName = this.download; } };
    },
  },
});
assert.equal(pngOut.ok, true);
assert.ok(drawnFills.includes("#0F6B6E"));
assert.ok(clickedName.endsWith(".png"));
assert.throws(() =>
  downloadMeiResultCardPng({
    toolId: "cnae",
    toolTitle: "CPF 123.456.789-01",
    doc: { createElement: () => canvasStub },
  }),
);

const ls = new Map();
const rootAttrs = new Map();
const rootEl = {
  dataset: {},
  setAttribute: (k, v) => rootAttrs.set(k, String(v)),
  removeAttribute: (k) => rootAttrs.delete(k),
};
function mkBtn() {
  const bMap = new Map();
  return {
    textContent: "",
    disabled: false,
    classList: { toggle() {} },
    setAttribute: (k, v) => bMap.set(k, String(v)),
    addEventListener() {},
    removeEventListener() {},
  };
}
const prefs = initEcoPrefs({
  cycle: "binary",
  themeButton: mkBtn(),
  fontDecBtn: mkBtn(),
  fontResetBtn: mkBtn(),
  fontIncBtn: mkBtn(),
  win: {
    localStorage: {
      getItem: (k) => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
  },
  doc: { documentElement: rootEl },
});
assert.equal(prefs.getThemeMode(), "auto");
prefs.cycleTheme();
assert.equal(prefs.getThemeMode(), "dark");
assert.equal(ls.get(ECO_THEME_KEY), "dark");
prefs.setFontScale("lg");
assert.equal(ls.get(ECO_FONT_KEY), "lg");
prefs.destroy();

function mkEl(tag) {
  return {
    tagName: tag.toUpperCase(),
    children: [],
    listeners: new Map(),
    attrs: new Map(),
    value: "",
    open: false,
    classList: { add() {} },
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    removeAttribute(k) { this.attrs.delete(k); },
    addEventListener(ev, fn) { this.listeners.set(ev, fn); },
    removeEventListener(ev) { this.listeners.delete(ev); },
    appendChild(c) { this.children.push(c); return c; },
    showModal() { this.open = true; },
    close() { this.open = false; },
    focus() {},
    remove() {},
    set innerHTML(v) { if (v === "") this.children = []; },
  };
}
const pDoc = {
  body: mkEl("body"),
  activeElement: null,
  createElement: (t) => mkEl(t),
  addEventListener() {},
  removeEventListener() {},
};
let picked = null;
const pal = createCommandPalette({
  items: [
    { id: "cnae", title: "Buscador CNAE & Anexo XI", category: "Rotina", keywords: ["cnae"] },
    { id: "fator-r", title: "Otimizador Fator R", category: "ME", keywords: ["pro-labore"] },
  ],
  onSelect: (it) => { picked = it.id; },
  doc: pDoc,
  win: { location: { href: "" } },
});
pal.open();
const inp = pDoc.body.children[0].children[0].children[0];
inp.value = "fator r";
inp.listeners.get("input")();
assert.equal(pal.getFiltered().length, 1);
assert.equal(pal.getFiltered()[0].id, "fator-r");
inp.listeners.get("keydown")({ key: "Enter", preventDefault() {} });
assert.equal(picked, "fator-r");
pal.destroy();
console.log(JSON.stringify({ ok: true }));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", node_script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True
    assert 'id="btn-cmd-palette"' in index_html
    assert 'id="btn-share-card-png"' in index_html


def test_wave3_r1_regressions() -> None:
    node = shutil.which("node")
    assert node is not None
    styles = (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    assert ".eco-microbar {" not in styles
    sw_text = (WEB_DIR / "sw.js").read_text(encoding="utf-8")
    assert 'CACHE_NAME = "mei-br-v0.13.0"' in sw_text

    app_text = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    assert "TOOL_KEYWORDS" in app_text
    assert 'replace(/^\\d+\\.\\s*/, "")' in app_text

    script = r"""
import assert from "node:assert/strict";
import { buildMeiShareCardPayload, renderShareQrInto } from "./report-tools.js";
import { extractResultLines } from "./vendor/ecobr/report-core.js";

// 1. metric-box DOM lines & protocol highlights both surface
const metricDom = {
  children: [],
  querySelectorAll(sel) {
    if (sel.includes(".metric-box")) {
      return [
        { className: "metric-box", textContent: "DAS mensal: R$ 75,90", children: [] },
      ];
    }
    return [];
  },
  get textContent() { return "DAS mensal: R$ 75,90"; },
};
const lines = extractResultLines(metricDom, { maxLines: 6 });
assert.ok(lines.some((l) => l.includes("DAS mensal")));

const cardPayload = buildMeiShareCardPayload({
  toolId: "desenquadramento",
  slug: "desenquadramento",
  toolTitle: "Estouro de Teto & Desenquadramento",
  resultsEl: metricDom,
  result: {
    status: "DENTRO_LIMITE",
    percentual_limite_atingido: "62.5",
    limite_proporcional_ano: "81000.00",
    das_excesso_estimado: "0.00",
    trava_80_compras_violada: false,
  },
});
assert.equal(cardPayload.ok, true);
assert.ok(cardPayload.payload.highlights.some((h) => h.includes("DAS mensal")));
assert.ok(cardPayload.payload.highlights.some((h) => /Dentro do limite/i.test(h)));

// 2. renderShareQrInto works cleanly without double encode errors
const container = {
  children: [],
  innerHTML: "",
  ownerDocument: {
    createElementNS(ns, tag) {
      return {
        tagName: tag,
        children: [],
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        appendChild(c) { this.children.push(c); return c; },
      };
    },
    createElement(tag) {
      return { tagName: tag, className: "", textContent: "" };
    },
  },
  replaceChildren() { this.children = []; },
  appendChild(c) { this.children.push(c); return c; },
};
assert.equal(renderShareQrInto(container, "https://vstiago.github.io/mei-br/"), true);
assert.equal(container.children.length, 1);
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


def test_wave3_r2_regressions() -> None:
    node = shutil.which("node")
    assert node is not None
    script = r"""
import assert from "node:assert/strict";
import { buildMeiShareCardPayload, downloadMeiResultCardPng } from "./report-tools.js";
import { registerWebMcpTools } from "./webmcp.js";

// 1. downloadMeiResultCardPng hits !out?.ok branch when 2D canvas returns empty toDataURL()
const ctxProxy = new Proxy(
  {
    measureText: (txt) => ({ width: String(txt || "").length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  },
  {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  },
);
const badDoc = {
  createElement(tag) {
    assert.equal(tag, "canvas");
    return {
      width: 0,
      height: 0,
      getContext: (kind) => (kind === "2d" ? ctxProxy : null),
      toDataURL: () => "",
    };
  },
  body: { appendChild() {}, removeChild() {} },
};
const sampleRes = {
  status: "DENTRO_LIMITE",
  percentual_limite_atingido: "62.5",
  limite_proporcional_ano: "81000.00",
  das_excesso_estimado: "0.00",
  trava_80_compras_violada: false,
};
assert.throws(
  () =>
    downloadMeiResultCardPng({
      toolId: "desenquadramento",
      slug: "desenquadramento",
      toolTitle: "Estouro de Teto & Desenquadramento",
      doc: badDoc,
      result: sampleRes,
    }),
  /Canvas indisponível/i,
);

// 2. buildMeiShareCardPayload blocks PII in query string and formatted fragment values
for (const badUrl of [
  "https://vstiago.github.io/mei-br/?a=1&s=12345678900",
  "https://vstiago.github.io/mei-br/#s=123.456.789-00",
]) {
  const blocked = buildMeiShareCardPayload({
    toolId: "desenquadramento",
    slug: "desenquadramento",
    toolTitle: "Estouro de Teto & Desenquadramento",
    shareUrl: badUrl,
    result: sampleRes,
  });
  assert.equal(blocked.ok, false, `Bypass de PII detectado em: ${badUrl}`);
}

// 3. registerWebMcpTools absorbs async registerTool rejections and blocks PII with exact prefix
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    modelContext: {
      async registerTool() {
        await Promise.resolve();
        throw new Error("boom");
      },
    },
  },
});
assert.equal(await registerWebMcpTools({}, {}), true);

const registered = [];
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    modelContext: {
      async registerTool(descriptor) {
        await Promise.resolve();
        registered.push(descriptor);
      },
    },
  },
});

const supported = await registerWebMcpTools({}, {});
assert.equal(supported, true);
assert.ok(registered.length >= 1);
let caughtMsg = "";
try {
  await registered[0].execute({ cpf: "12345678900" });
} catch (err) {
  caughtMsg = err?.message || "";
}
assert.ok(
  caughtMsg.startsWith("Solicitação bloqueada pela política zero-PII:"),
  `Prefixo inesperado: ${caughtMsg}`,
);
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


def test_comex_importacao_review_regressions(tmp_path: Path) -> None:
    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    assert "loadNcmCatalog" in app_js
    assert "needsNcmCatalog" in app_js
    assert "ensureNcmCatalog" in app_js
    assert "imp-ncm-datalist" in app_js
    assert "de 26 ferramentas" not in app_js
    assert "Exibindo 12 de" not in app_js
    assert "Exibindo 26 de" not in app_js

    page_404 = (WEB_DIR / "404.html").read_text(encoding="utf-8")
    assert "28 calculadoras gratuitas e sem cadastro." in page_404
    assert "27 calculadoras" not in page_404

    manifest = json.loads((WEB_DIR / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert "28 calculadoras MEI e ME" in manifest["description"]

    webmcp_js = (WEB_DIR / "webmcp.js").read_text(encoding="utf-8")
    assert "27 ferramentas locais" in webmcp_js

    build_site(tmp_path)
    sub_imp = (tmp_path / "importacao-produtos" / "index.html").read_text(encoding="utf-8")
    assert "Menu principal (28 ferramentas)" in sub_imp
    assert "Menu principal (27 ferramentas)" not in sub_imp

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação JS de regressões Comex.")

    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import { esc } from "./app/dom.js";
import { renderImportacaoProdutosResults } from "./app/render-operacional.js";
import { evaluateImportacaoProdutos } from "./engine.js";

assert.equal(esc("a'b\"c<d>e&f"), "a&#39;b&quot;c&lt;d&gt;e&amp;f");

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));
const ncmCatalog = JSON.parse(fs.readFileSync("./data/ncm_comex.json", "utf8"));

// Sub-cent / zero FOB and zero EUR USD ref throw clear error instead of crashing or silent fallback
assert.throws(
  () =>
    evaluateImportacaoProdutos(
      { valor_fob_moeda: "0" },
      paramsPayload,
      ncmCatalog,
      "2027-01-15",
    ),
  /valor FOB/i,
);
assert.throws(
  () =>
    evaluateImportacaoProdutos(
      { moeda: "EUR", cotacao_cambio: "6.20", cotacao_usd_referencia: "0" },
      paramsPayload,
      ncmCatalog,
      "2027-01-15",
    ),
  /USD/i,
);

// JS clamps negative II to >= 0
const negRes = evaluateImportacaoProdutos(
  { aliquota_ii_pct: "-5.00", via_transporte: "aereo" },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
assert.equal(negRes.aliquota_ii_aplicada_pct, "0.00");
assert.equal(negRes.valor_ii_brl, "0.00");

// Preset 2 (85183000 maritime) renders PT-BR US$, double-quoted handoff, scope="col", ANATEL
const res = evaluateImportacaoProdutos(
  {
    regime_tributario: "me_simples_unificado",
    via_transporte: "maritimo",
    ncm_consulta: "85183000",
    valor_fob_moeda: "10000.00",
    frete_internacional_moeda: "1500.00",
    seguro_internacional_moeda: "100.00",
    operacoes_semestre_estimadas: 3,
  },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
assert.ok(res.orgaos_anuentes.includes("ANATEL"));
const html = renderImportacaoProdutosResults(res);
assert.ok(html.includes("US$ 34.800,00"), "Volume semestral deve usar formato PT-BR");
assert.ok(html.includes("US$ 11.600,00"), "CIF USD deve usar formato PT-BR");
assert.ok(html.includes('data-handoff-difal="'), "data-handoff-difal deve usar aspas duplas");
assert.ok(html.includes('<th scope="col">'), "Cabeçalhos de tabela devem incluir scope='col'");
assert.ok(!html.includes("+-R$"), "Badge não deve exibir sinal duplo +-R$");

// Negative economia_vs_simples_unificado_brl renders +R$ without +-R$
const fakeNeg = structuredClone(res);
fakeNeg.comparativo_regimes[0].economia_vs_simples_unificado_brl = "-123.45";
const negHtml = renderImportacaoProdutosResults(fakeNeg);
assert.ok(negHtml.includes("+R$ 123,45"));
assert.ok(!negHtml.includes("+-R$"));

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


def test_comex_exportacao_review_regressions(tmp_path: Path) -> None:
    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")
    assert "expp-ncm-datalist" in app_js
    assert "evaluateExportacaoProdutos" in app_js
    assert "renderExportacaoProdutosResults" in app_js

    mcp_py = (ROOT_DIR / "src" / "mei_br" / "mcp_server.py").read_text(encoding="utf-8")
    assert "registra 28 ferramentas" in mcp_py
    assert "MCP v2 (28 ferramentas" in mcp_py
    assert "27 ferramentas" not in mcp_py

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    assert 'id="expp-ncm-datalist"' in index_html
    assert 'id="form-panel-exportacao-produtos"' in index_html
    assert 'id="expp-ncm" type="search" maxlength="120"' in index_html
    assert "€ 60.000" in index_html
    assert "btn-secondary" not in index_html

    build_site(tmp_path)
    sub_exp = (tmp_path / "exportacao-produtos" / "index.html").read_text(encoding="utf-8")
    assert "Menu principal (28 ferramentas)" in sub_exp
    assert "Menu principal (27 ferramentas)" not in sub_exp

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação JS de regressões Exportação.")

    script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import { PRESETS } from "./app/presets.js";
import { renderExportacaoProdutosResults } from "./app/render-operacional.js";
import { evaluateExportacaoProdutos } from "./engine.js";
import { buildProtocolText } from "./report-tools.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));
const ncmCatalog = JSON.parse(fs.readFileSync("./data/ncm_comex.json", "utf8"));

// Strict JS validation mirrors Python Pydantic constraints
assert.throws(
  () =>
    evaluateExportacaoProdutos(
      { valor_fob_moeda: "0.01", cotacao_cambio: "0.01" },
      paramsPayload,
      ncmCatalog,
      "2027-01-15",
    ),
  /R\$ 0,01/,
);
for (const badInput of [
  { aliquota_credito_insumos_pct: "-5.00" },
  { aliquota_credito_insumos_pct: "50.00" },
  { spread_cambio_pct: "25.00" },
  { custo_mercadoria_insumos_brl: "-10.00" },
  { regime_tributario: "bogus" },
  { moeda: "JPY" },
  { quantidade_unidades: 2.5 },
]) {
  assert.throws(
    () => evaluateExportacaoProdutos(badInput, paramsPayload, ncmCatalog, "2027-01-15"),
    Error,
    `Expected validation error for ${JSON.stringify(badInput)}`,
  );
}

// Both presets evaluate & render cleanly; EUR preset matches button label (~US$ 64k)
const [, p1Date, p1Input] = PRESETS["exportacao-prod-exporta-facil"];
const r1 = evaluateExportacaoProdutos(p1Input, paramsPayload, ncmCatalog, p1Date);
assert.equal(r1.modalidade_efetiva, "exporta_facil");
assert.ok(renderExportacaoProdutosResults(r1).includes("Constituição Federal de 1988"));

const [, p2Date, p2Input] = PRESETS["exportacao-prod-due-industria"];
const r2 = evaluateExportacaoProdutos(p2Input, paramsPayload, ncmCatalog, p2Date);
assert.equal(r2.modalidade_efetiva, "formal_due");
assert.equal(r2.valor_fob_usd, "64137.93");
const html2 = renderExportacaoProdutosResults(r2);
assert.ok(html2.includes("US$ 64.137,93"));
assert.ok(html2.includes("Segregação DAS: N/A"));
assert.ok(html2.includes("Alíquota zero"));
assert.ok(!html2.includes("Teto adicional do Simples"));

// Protocol briefing uses humanized PT-BR labels, comma decimals, and includes Reintegra/Drawback
const proto = buildProtocolText({
  toolId: "exportacao-produtos",
  toolTitle: "Exportação de Produtos",
  refDateLabel: "2027",
  versionLabel: "2027-01",
  result: r2,
});
assert.ok(proto.includes("DU-E Formal"));
assert.ok(!proto.includes("formal_due"));
assert.ok(!proto.includes("radar_sem_limite_exportacao"));
assert.ok(!/\(\d+\.\d+%\)/.test(proto), "Margem no protocolo deve usar vírgula decimal");
assert.ok(proto.includes("Incentivos potenciais separados:"));
assert.ok(proto.includes("Reintegra:"));
assert.ok(proto.includes("Drawback (est.):"));

// Non-zero-only incentives: industrial without imported inputs hides Drawback
const res = evaluateExportacaoProdutos(
  {
    regime_tributario: "me_simples_unificado",
    atividade: "industria_anexo_2",
    via_transporte: "postal_correios",
    ncm_consulta: "09012100",
    valor_fob_moeda: "12000.00",
    cotacao_cambio: "5.80",
    possui_insumos_importados: false,
  },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
assert.ok(Array.isArray(res.fundamento_legal) && res.fundamento_legal.length >= 4);
assert.equal("referencias_legais" in res, false);
const html = renderExportacaoProdutosResults(res);
assert.ok(html.includes("US$ 12.000,00"), "FOB USD deve usar formato PT-BR");
assert.ok(html.includes('<th scope="col">'), "Cabeçalhos devem incluir scope='col'");
assert.ok(html.includes("Constituição Federal de 1988"), "Fundamento legal deve renderizar");
assert.ok(html.includes("LC nº 123/2006"), "Fundamento legal deve listar LC 123");
assert.ok(html.includes("Reintegra (0,1% industrial)"));
assert.ok(!html.includes("Drawback (estimativa"));
assert.ok(!html.includes("+-R$"));
assert.ok(!html.includes("--R$"));
assert.ok(!html.includes('badge-green">-R$'), "Economia positiva não deve ter sinal negativo");

// Lucro Presumido above R$ 4.8M suppresses Simples cap banner & alerts
const resLp = evaluateExportacaoProdutos(
  {
    regime_tributario: "lucro_presumido",
    faturamento_mercado_interno_12m: "5000000.00",
    valor_fob_moeda: "10000.00",
  },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
const htmlLp = renderExportacaoProdutosResults(resLp);
assert.ok(htmlLp.includes("limite anual de R$ 78 mi"));
assert.ok(!htmlLp.includes("Teto adicional do Simples"));
assert.ok(htmlLp.includes("Segregação DAS: N/A"));

// Negative economy & profit render cleanly without double signs
const fakeNeg = structuredClone(res);
fakeNeg.comparativo_regimes[0].economia_vs_venda_interna_brl = "-123.45";
fakeNeg.lucro_operacional_liquido_brl = "-456.78";
const negHtml = renderExportacaoProdutosResults(fakeNeg);
assert.ok(negHtml.includes("-R$ 123,45"));
assert.ok(negHtml.includes("-R$ 456,78"));
assert.ok(!negHtml.includes("+-R$"));
assert.ok(!negHtml.includes("--R$"));

// Conditional agro-NCM (Cap. 01-24) cross-link banner to campo-br
const resCafe = evaluateExportacaoProdutos(
  {
    regime_tributario: "me_simples_unificado",
    valor_fob_moeda: "8000.00",
    ncm_consulta: "09012100",
  },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
const htmlCafe = renderExportacaoProdutosResults(resCafe);
assert.ok(htmlCafe.includes("https://vstiago.github.io/campo-br/pf-vs-pj-rural/"));
assert.ok(htmlCafe.includes("https://vstiago.github.io/campo-br/reforma-rural/"));
assert.ok(htmlCafe.includes("https://vstiago.github.io/campo-br/funrural/"));
assert.ok(!/href="https:\/\/vstiago\.github\.io\/[^"]*"[^>]*target="_blank"/.test(htmlCafe));

const resCamiseta = evaluateExportacaoProdutos(
  {
    regime_tributario: "me_simples_unificado",
    valor_fob_moeda: "8000.00",
    ncm_consulta: "61091000",
  },
  paramsPayload,
  ncmCatalog,
  "2027-01-15",
);
const htmlCamiseta = renderExportacaoProdutosResults(resCamiseta);
assert.ok(!htmlCamiseta.includes("https://vstiago.github.io/campo-br/pf-vs-pj-rural/"));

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


def test_preco_nfse_2027_webmcp_and_ui_alignment() -> None:
    from mei_br.models import PrecoNfseInput

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    assert 'value="misto_pf_pj"' in index_html
    assert 'id="preco-volume-pf"' in index_html
    assert 'value="baixo_esporadico"' in index_html
    assert 'value="recorrente_alto"' in index_html

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação de schema WebMCP.")

    expected_fields = sorted([*PrecoNfseInput.model_fields.keys(), "data_referencia"])
    script = f"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {{ registerWebMcpTools }} from "./webmcp.js";
import {{ evaluatePrecoNfseMei }} from "./engine.js";
import {{ renderPrecoNfseResults }} from "./app/render-mei-core.js";
import {{ PRESETS }} from "./app/presets.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));
const registered = [];
Object.defineProperty(globalThis, "navigator", {{
  value: {{
    modelContext: {{
      registerTool(tool) {{
        registered.push(tool);
      }},
    }},
  }},
  configurable: true,
}});
await registerWebMcpTools(paramsPayload, null);
const tool = registered.find((t) => t.name === "simular_preco_e_nf_mei");
assert.ok(tool);
assert.equal(tool.inputSchema.additionalProperties, false);
assert.deepEqual(Object.keys(tool.inputSchema.properties).sort(), {json.dumps(expected_fields)});
assert.ok(tool.inputSchema.properties.tipo_cliente.enum.includes("misto_pf_pj"));
assert.equal(tool.inputSchema.properties.custo_direto_unitario.minimum, 0);
assert.equal(tool.inputSchema.properties.custo_fixo_mensal_outros.minimum, 0);
assert.deepEqual(tool.inputSchema.properties.volume_vendas_pf.enum, [
  "nao_informado",
  "baixo_esporadico",
  "recorrente_alto",
]);

assert.equal(PRESETS["venda-pf-2027"][2].cliente_pf_solicitou_nf, false);
assert.equal(PRESETS["venda-pf-2027"][2].volume_vendas_pf, "baixo_esporadico");

const resMisto = evaluatePrecoNfseMei(
  {{
    tipo_cliente: "misto_pf_pj",
    tipo_operacao: "comercio_industria_icms",
    volume_vendas_pf: "recorrente_alto",
  }},
  paramsPayload,
  "2027-01-15",
);
const html = renderPrecoNfseResults(resMisto);
assert.ok(html.includes("Mista: PJ individual + PF simplificada (2027+)"));
assert.ok(html.includes("Nota consolidada mensal (CGSN 196)"));
assert.ok(html.includes("PF s/ NF indiv."));
assert.ok(html.includes("alert-box amber"));

const resSol = evaluatePrecoNfseMei(
  {{
    tipo_cliente: "pessoa_fisica",
    tipo_operacao: "servicos_iss",
    cliente_pf_solicitou_nf: true,
  }},
  paramsPayload,
  "2027-01-15",
);
const htmlSol = renderPrecoNfseResults(resSol);
assert.ok(
  htmlSol.includes("Demais vendas PF em que o cliente NÃO pediu nota individual"),
);
console.log(JSON.stringify({{ ok: true }}));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True


def test_calendario_nf_pf_2027_webmcp_and_ui_alignment() -> None:
    from mei_br.models import CalendarioObrigacoesInput

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    assert 'id="cal-estrategia-nf-pf"' in index_html
    assert 'id="cal-dia-nf-consolidada"' in index_html
    assert 'value="consolidada_mensal"' in index_html
    assert 'value="dasn_anual"' in index_html
    assert 'value="individual_por_operacao"' in index_html

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação WebMCP do calendário.")

    expected_fields = sorted([*CalendarioObrigacoesInput.model_fields.keys(), "data_referencia"])
    script = f"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {{ registerWebMcpTools }} from "./webmcp.js";
import {{ evaluateCalendarioObrigacoes }} from "./engine.js";
import {{ renderCalendarioObrigacoesResults }} from "./app/render-operacional.js";

const paramsPayload = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));
const registered = [];
Object.defineProperty(globalThis, "navigator", {{
  value: {{
    modelContext: {{
      registerTool(tool) {{
        registered.push(tool);
      }},
    }},
  }},
  configurable: true,
}});
await registerWebMcpTools(paramsPayload, null);
const tool = registered.find((t) => t.name === "gerar_calendario_obrigacoes_ics");
assert.ok(tool);
assert.equal(tool.inputSchema.additionalProperties, false);
assert.deepEqual(Object.keys(tool.inputSchema.properties).sort(), {json.dumps(expected_fields)});
assert.deepEqual(tool.inputSchema.properties.dia_fechamento_nf_consolidada.type, [
  "integer",
  "null",
]);
assert.equal(tool.inputSchema.properties.dia_fechamento_nf_consolidada.minimum, 1);
assert.equal(tool.inputSchema.properties.dia_fechamento_nf_consolidada.maximum, 28);
assert.deepEqual(tool.inputSchema.properties.estrategia_nf_pf_2027.enum, [
  "nao_informada",
  "dasn_anual",
  "consolidada_mensal",
  "individual_por_operacao",
]);

for (const badDia of [0, 29, 15.5, "abc"]) {{
  assert.throws(() =>
    evaluateCalendarioObrigacoes(
      {{
        porte_perfil: "mei_geral",
        ano_calendario: 2027,
        estrategia_nf_pf_2027: "consolidada_mensal",
        dia_fechamento_nf_consolidada: badDia,
      }},
      paramsPayload,
      "2027-01-15",
    ),
  );
}}

const resCons = evaluateCalendarioObrigacoes(
  {{
    porte_perfil: "mei_geral",
    ano_calendario: 2027,
    estrategia_nf_pf_2027: "consolidada_mensal",
    dia_fechamento_nf_consolidada: 28,
  }},
  paramsPayload,
  "2027-01-15",
);
const html = renderCalendarioObrigacoesResults(resCons, "consolidada_mensal");
assert.ok(html.includes("PF 2027+: Consolidada mensal (CGSN 196)"));

const resMe = evaluateCalendarioObrigacoes(
  {{
    porte_perfil: "me_simples",
    ano_calendario: 2027,
    estrategia_nf_pf_2027: "consolidada_mensal",
  }},
  paramsPayload,
  "2027-01-15",
);
const htmlMe = renderCalendarioObrigacoesResults(resMe, "consolidada_mensal");
assert.ok(!htmlMe.includes("PF 2027+"));

const res2026 = evaluateCalendarioObrigacoes(
  {{
    porte_perfil: "mei_geral",
    ano_calendario: 2026,
    estrategia_nf_pf_2027: "consolidada_mensal",
  }},
  paramsPayload,
  "2026-10-25",
);
const html2026 = renderCalendarioObrigacoesResults(res2026, "consolidada_mensal");
assert.ok(!html2026.includes("PF 2027+"));
console.log(JSON.stringify({{ ok: true }}));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True


def test_livro_caixa_nf_pf_2027_and_bank_classifier(tmp_path: Path) -> None:
    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for token in (
        'id="lc-estrategia-nf-pf"',
        'id="lc-simplified-2027-warning"',
        'id="lc-bank-default-indet-nf"',
        "Perfil / Destino NF",
    ):
        assert token in index_html, f"Missing {token} in web/index.html"

    lc_ui_js = (WEB_DIR / "app" / "livro-caixa-ui.js").read_text(encoding="utf-8")
    assert "Revisar PJ/PF" in lc_ui_js
    assert "data-lc-bank-nf-item-id" in lc_ui_js
    assert "refreshLcSimplifiedWarning" in lc_ui_js

    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para testes PF 2027 do Livro-Caixa.")

    xlsx_2027 = tmp_path / "lc_2027.xlsx"
    xlsx_2026 = tmp_path / "lc_2026.xlsx"
    script = f"""
import assert from "node:assert/strict";
import fs from "node:fs";
import {{
  LIVRO_CAIXA_FIELDS,
  LIVRO_CAIXA_SCHEMA,
  buildLivroCaixaCsv,
  buildLivroCaixaXlsx,
  compactLivroCaixaForShare,
  computeLivroCaixaSummary,
  createDefaultLivroCaixaState,
  createExampleLivroCaixaState,
  expandLivroCaixaFromShare,
  getActiveLivroCaixaColumns,
  parseLivroCaixaCsvOrTsv,
  parseLivroCaixaXlsx,
}} from "./livro-caixa.js";
import {{
  applyBankBatchToLivroCaixa,
  inferCounterpartyProfileEphemeral,
  isValidCnpjDigits,
  isValidCpfDigits,
  parseBankStatementZeroPii,
  summarizeBankBatch,
}} from "./bank-import.js";
import {{ renderLivroCaixaResults }} from "./app/render-operacional.js";
import {{ containsPiiInInput }} from "./share-state.js";

const params = JSON.parse(fs.readFileSync("./data/params.json", "utf8"));

// 1) Schema v1 e 8 campos posicionais intactos
assert.equal(LIVRO_CAIXA_SCHEMA, "mei-br-livro-caixa-v1");
assert.deepEqual(LIVRO_CAIXA_FIELDS, [
  "comercio_sem_nf",
  "comercio_com_nf",
  "industria_sem_nf",
  "industria_com_nf",
  "servicos_sem_nf",
  "servicos_com_nf",
  "compras_mercadorias",
  "despesas_comprovadas",
]);

// 2) Retrocompatibilidade #s= (sem 'e' quando nao_informada; com 'e' quando definida)
const stDefault = createExampleLivroCaixaState(2027, "misto");
const compDefault = compactLivroCaixaForShare(stDefault);
assert.equal("e" in compDefault, false);
assert.equal(expandLivroCaixaFromShare(compDefault).estrategia_nf_pf_2027, "nao_informada");

const stCons = createExampleLivroCaixaState(2027, "misto", "consolidada_mensal");
const compCons = compactLivroCaixaForShare(stCons);
assert.equal(compCons.e, "consolidada_mensal");
assert.equal(expandLivroCaixaFromShare(compCons).estrategia_nf_pf_2027, "consolidada_mensal");

// 3) Rotulos contextuais 2027+ vs legado 2026 e round-trip CSV/XLSX
const cols27 = getActiveLivroCaixaColumns(
  "servicos",
  createDefaultLivroCaixaState(2027, "servicos"),
);
assert.ok(cols27[0].shortLabel.includes("PF s/ NF"));
assert.ok(cols27[1].shortLabel.includes("c/ NF indiv."));
const cols26 = getActiveLivroCaixaColumns(
  "servicos",
  createDefaultLivroCaixaState(2026, "servicos"),
);
assert.equal(cols26[0].shortLabel, "Serv. s/ NF");
assert.equal(cols26[1].shortLabel, "Serv. c/ NF");

const sum27 = computeLivroCaixaSummary(stCons, params, "2027-01-15");
assert.equal(sum27.fechamento_nf_pf_2027.vigente, true);
assert.equal(sum27.fechamento_nf_pf_2027.estrategia_nf_pf_2027, "consolidada_mensal");
assert.equal(sum27.fechamento_nf_pf_2027.total_servicos_base_pf, sum27.servicos_sem_nf_total);
assert.equal(
  sum27.fechamento_nf_pf_2027.total_comercio_industria_base_pf,
  sum27.comercio_sem_nf_total,
);
assert.equal(sum27.fechamento_nf_pf_2027.meses.length, 12);
assert.ok(sum27.alertas.some((a) => a.includes("NÃO mova")));

const csv27 = buildLivroCaixaCsv(sum27, stCons);
assert.ok(csv27.includes("PF s/ NF indiv."));
const csv27Back = parseLivroCaixaCsvOrTsv(csv27);
assert.equal(csv27Back.state.meses[0].servicos_sem_nf, stCons.meses[0].servicos_sem_nf);
assert.equal(csv27Back.state.meses[0].comercio_com_nf, stCons.meses[0].comercio_com_nf);

const csvLegacy = [
  "Mes;Revenda Sem NF;Revenda Com NF;Servicos Sem NF;Servicos Com NF",
  "Jan;100;200;300;400",
].join("\\n");
const legacyBack = parseLivroCaixaCsvOrTsv(csvLegacy, createDefaultLivroCaixaState(2026, "misto"));
assert.equal(legacyBack.state.meses[0].comercio_sem_nf, "100.00");
assert.equal(legacyBack.state.meses[0].servicos_com_nf, "400.00");

// Alertas para individual_por_operacao e dasn_anual
const sumInd = computeLivroCaixaSummary(
  createExampleLivroCaixaState(2027, "servicos", "individual_por_operacao"),
  params,
  "2027-01-15",
);
assert.ok(sumInd.alertas.some((a) => a.includes("individual por operação")));
const sumDasn = computeLivroCaixaSummary(
  createExampleLivroCaixaState(2027, "comercio", "dasn_anual"),
  params,
  "2027-01-15",
);
assert.ok(sumDasn.alertas.some((a) => a.includes("maio/2027")));

// 4) XLSX 2027 (bloco na linha 15+) vs 2026 (sem bloco)
const xlsx27 = buildLivroCaixaXlsx(sum27, stCons);
fs.writeFileSync({json.dumps(str(xlsx_2027))}, xlsx27);
const xlsx27Back = await parseLivroCaixaXlsx(xlsx27);
assert.equal(xlsx27Back.state.meses[0].servicos_sem_nf, stCons.meses[0].servicos_sem_nf);

const st26 = createExampleLivroCaixaState(2026, "misto", "consolidada_mensal");
const sum26 = computeLivroCaixaSummary(st26, params, "2026-10-25");
assert.equal(sum26.fechamento_nf_pf_2027.vigente, false);
fs.writeFileSync({json.dumps(str(xlsx_2026))}, buildLivroCaixaXlsx(sum26, st26));

// 5) UI Card 2027 vs 2026
const html27 = renderLivroCaixaResults(sum27);
assert.ok(html27.includes("Resumo Mensal de Fechamento NF PF 2027"));
assert.ok(html27.includes("NÃO mova"));
const html26 = renderLivroCaixaResults(sum26);
assert.ok(!html26.includes("Resumo Mensal de Fechamento NF PF 2027"));

// 6) Mod-11 CPF/CNPJ e classificador efemero
assert.equal(isValidCpfDigits("52998224725"), true);
assert.equal(isValidCpfDigits("52998224726"), false);
assert.equal(isValidCpfDigits("00000000000"), false);
assert.equal(isValidCpfDigits("11987654321"), false); // celular 11 digitos
assert.equal(isValidCpfDigits("12345678900"), false);
assert.equal(isValidCnpjDigits("11222333000181"), true);
assert.equal(isValidCnpjDigits("11222333000182"), false);
assert.equal(isValidCnpjDigits("11111111111111"), false);

assert.equal(inferCounterpartyProfileEphemeral("Pix recebido", "529.982.247-25"), "pf");
assert.equal(inferCounterpartyProfileEphemeral("TED", "11.222.333/0001-81"), "pj");
assert.equal(inferCounterpartyProfileEphemeral("Pix 52998224725"), "pf");
assert.equal(inferCounterpartyProfileEphemeral("TED 11222333000181"), "pj");
assert.equal(inferCounterpartyProfileEphemeral("ACME COMERCIO LTDA"), "pj");
assert.equal(inferCounterpartyProfileEphemeral("Prefeitura Municipal"), "pj");
assert.equal(inferCounterpartyProfileEphemeral("OFICINA DO JOAO - ME"), "pj");
assert.equal(
  inferCounterpartyProfileEphemeral("Pix recebido para me pagar servico"),
  "indeterminado",
);
assert.equal(inferCounterpartyProfileEphemeral("STONE PAGAMENTOS LTDA"), "indeterminado");
assert.equal(inferCounterpartyProfileEphemeral("MERCADO LIVRE VENDAS"), "indeterminado");
assert.equal(inferCounterpartyProfileEphemeral("Pix 11987654321"), "indeterminado");

// 7) CSV com coluna CPF/CNPJ (descarta 100% e contabiliza piiColsCount) + OFX zero-PII
const csvBank = [
  "Data;Descrição;CPF/CNPJ;Valor",
  "05/03/2027;Pix cliente PF;529.982.247-25;300,00",
  "06/03/2027;Honorarios empresa;11.222.333/0001-81;1500,00",
  "07/03/2027;Pix recebido;11987654321;200,00",
].join("\\n");
const csvParsed = parseBankStatementZeroPii(csvBank, {{
  defaultIndeterminadoNf: "pf_sem_nf_individual",
}});
assert.ok(csvParsed.pii_descartados_resumo.campos_conta_cabecalho >= 1);
assert.equal(csvParsed.qtd_pf, 1);
assert.equal(csvParsed.qtd_pj, 1);
assert.equal(csvParsed.qtd_indeterminado, 1);
assert.equal(csvParsed.itens[0].perfil_cliente, "pf");
assert.equal(csvParsed.itens[0].destino_nf, "pf_sem_nf_individual");
assert.equal(csvParsed.itens[1].perfil_cliente, "pj");
assert.equal(csvParsed.itens[1].destino_nf, "com_nf_individual");
assert.equal(csvParsed.itens[2].perfil_cliente, "indeterminado");
assert.equal(csvParsed.itens[2].confianca, "revisar");
assert.equal(csvParsed.itens[2].destino_nf, "pf_sem_nf_individual");
assert.equal(containsPiiInInput(csvParsed), null);
const csvRawOut = JSON.stringify(csvParsed);
const leakedList = [
  "529.982.247-25",
  "52998224725",
  "11.222.333/0001-81",
  "11222333000181",
  "11987654321",
];
for (const leaked of leakedList) {{
  assert.ok(!csvRawOut.includes(leaked), `Vazamento PII: ${{leaked}}`);
}}

const ofxBank = [
  "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>",
  "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270410120000<TRNAMT>400.00" +
    "<NAME>FULANO DE TAL<MEMO>PIX CPF 529.982.247-25",
  "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270411120000<TRNAMT>900.00" +
    "<NAME>BETA TECH S.A.<MEMO>TED CNPJ 11.222.333/0001-81",
  "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>",
].join("\\n");
const ofxParsed = parseBankStatementZeroPii(ofxBank);
assert.equal(ofxParsed.itens[0].perfil_cliente, "pf");
assert.equal(ofxParsed.itens[1].perfil_cliente, "pj");
assert.equal(containsPiiInInput(ofxParsed), null);
assert.ok(!JSON.stringify(ofxParsed).includes("FULANO DE TAL"));
assert.ok(!JSON.stringify(ofxParsed).includes("BETA TECH"));

// 8) Override manual de PF que pediu nota + roteamento misto no mesmo mes + fallback legado
csvParsed.itens[0].destino_nf = "com_nf_individual"; // PF pediu nota
const batchSum27 = summarizeBankBatch(csvParsed.itens);
assert.equal(batchSum27.total_com_nf_individual_brl, "1800.00");
assert.equal(batchSum27.total_pf_sem_nf_individual_brl, "200.00");

const applied = applyBankBatchToLivroCaixa(
  createDefaultLivroCaixaState(2027, "servicos"),
  csvParsed.itens,
  {{ mergeMode: "somar", targetYear: 2027 }},
);
assert.equal(applied.state.meses[2].servicos_com_nf, "1800.00");
assert.equal(applied.state.meses[2].servicos_sem_nf, "200.00");

const legacyApplied = applyBankBatchToLivroCaixa(
  createDefaultLivroCaixaState(2027, "servicos"),
  [{{ id: 1, ano: 2027, mes: 5, categoria: "receita_servicos", valor_cents: 50000 }}],
  {{ useComNf: false, targetYear: 2027 }},
);
assert.equal(legacyApplied.state.meses[4].servicos_sem_nf, "500.00");

// 9) Adquirentes/marketplaces com CNPJ valido continuam "indeterminado"
assert.equal(isValidCnpjDigits("16501555000157"), true);
assert.equal(isValidCnpjDigits("10573521000191"), true);
assert.equal(
  inferCounterpartyProfileEphemeral(
    "STONE PAGAMENTOS S.A. 16.501.555/0001-57",
    "16.501.555/0001-57",
  ),
  "indeterminado",
);
assert.equal(
  inferCounterpartyProfileEphemeral("TED MERCADO PAGO 10.573.521/0001-91", "10573521000191"),
  "indeterminado",
);
assert.equal(
  inferCounterpartyProfileEphemeral("ASAAS GESTAO FINANCEIRA LTDA", "11.222.333/0001-81"),
  "indeterminado",
);
assert.equal(
  inferCounterpartyProfileEphemeral("PAGAR.ME PAGAMENTOS S.A.", "11.222.333/0001-81"),
  "indeterminado",
);

// 10) CSV com DUAS colunas em docCols (Documento=NSU + CPF/CNPJ=CPF valido)
const csvTwoDocs = [
  "Data;Descrição;Documento;CPF/CNPJ;Valor",
  "10/03/2027;Pix cliente;000123;529.982.247-25;350,00",
].join("\\n");
const twoDocsParsed = parseBankStatementZeroPii(csvTwoDocs);
assert.equal(twoDocsParsed.qtd_pf, 1);
assert.equal(twoDocsParsed.itens[0].perfil_cliente, "pf");
assert.equal(containsPiiInInput(twoDocsParsed), null);
assert.ok(!JSON.stringify(twoDocsParsed).includes("000123"));
assert.ok(!JSON.stringify(twoDocsParsed).includes("529.982.247-25"));

// 11) caminhoneiro e transporte_passageiros no card e xlsx + alerta transito fisico
const camSt = createExampleLivroCaixaState(2027, "caminhoneiro", "consolidada_mensal");
const camSum = computeLivroCaixaSummary(camSt, params, "2027-01-15");
assert.ok(camSum.alertas.some((a) => a.includes("CT-e/MDF-e/NFA-e")));
const camHtml = renderLivroCaixaResults(camSum);
assert.ok(camHtml.includes("Frete / Transporte de Cargas (SEFAZ: CT-e / MDF-e / NFA-e)"));
const camXlsx = buildLivroCaixaXlsx(camSum, camSt);
fs.writeFileSync({json.dumps(str(xlsx_2027))}, camXlsx);

const tpSt = createExampleLivroCaixaState(2027, "transporte_passageiros", "nao_informada");
const tpSum = computeLivroCaixaSummary(tpSt, params, "2027-01-15");
assert.ok(tpSum.alertas.some((a) => a.includes("CT-e OS")));
const tpHtml = renderLivroCaixaResults(tpSum);
assert.ok(
  tpHtml.includes("Transporte de Passageiros (NFS-e municipal ou SEFAZ: CT-e OS / BP-e)"),
);
assert.ok(tpHtml.includes("Na Nota Consolidada Mensal (CGSN 196)"));

// 12) industria_sem_nf > 0 soma em total_comercio_industria_base_pf + silencio em 2026
const indSt = createDefaultLivroCaixaState(2027, "misto", "nao_informada");
indSt.meses[0].industria_sem_nf = "750.00";
const indSum = computeLivroCaixaSummary(indSt, params, "2027-01-15");
assert.equal(indSum.fechamento_nf_pf_2027.total_comercio_industria_base_pf, "750.00");
assert.ok(indSum.alertas.some((a) => a.includes("trânsito físico")));
assert.ok(renderLivroCaixaResults(indSum).includes("Indústria PF s/ NF / c/ NF indiv."));
assert.ok(!sum26.alertas.some((a) => a.includes("Ressalva operacional pendente")));

// 13) substituir_meses zera sem_nf quando lote do mes traz apenas com_nf
const prevMixed = createDefaultLivroCaixaState(2027, "servicos");
prevMixed.meses[2].servicos_sem_nf = "800.00";
prevMixed.meses[2].servicos_com_nf = "100.00";
const replaced = applyBankBatchToLivroCaixa(
  prevMixed,
  [
    {{
      id: 1,
      ano: 2027,
      mes: 3,
      categoria: "receita_servicos",
      destino_nf: "com_nf_individual",
      valor_cents: 25000,
    }},
  ],
  {{ mergeMode: "substituir_meses", targetYear: 2027 }},
);
assert.equal(replaced.state.meses[2].servicos_com_nf, "250.00");
assert.equal(replaced.state.meses[2].servicos_sem_nf, "0.00");

console.log(JSON.stringify({{ ok: true }}));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert json.loads(proc.stdout)["ok"] is True

    assert "destino_nf_manual" in lc_ui_js
    assert 'item.perfil_cliente = "indeterminado"' in lc_ui_js
    assert "Exibindo os primeiros 120 lançamentos" in lc_ui_js
    assert 'curState.categoria_mei === "caminhoneiro"' in lc_ui_js
    assert "com_nf" in lc_ui_js and "sem_nf" in lc_ui_js

    # Inspect XLSX sheet2 rows 1-14 intact + row 15+ caminhoneiro block in 2027 and absent in 2026
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with zipfile.ZipFile(xlsx_2027, "r") as zf:
        root = ET.fromstring(zf.read("xl/worksheets/sheet2.xml"))
        all_refs = {c.attrib["r"] for c in root.findall(f".//{ns}c")}
        for ref in ("B3", "B4", "B6", "B8", "B10", "B12", "B13"):
            assert ref in all_refs, f"Missing cell {ref} in sheet2.xml"
        formulas_by_ref = {
            c.attrib["r"]: (c.find(f"{ns}f").text if c.find(f"{ns}f") is not None else "")  # type: ignore[union-attr]
            for c in root.findall(f".//{ns}c")
            if c.find(f"{ns}f") is not None
        }
        assert formulas_by_ref["B5"] == "SUM(B3:B4)"
        assert formulas_by_ref["B7"] == "IF(B6>0,B5/B6,0)"
        assert formulas_by_ref["B9"] == "IF(B5>0,B8/B5,0)"
        assert formulas_by_ref["B11"] == "B5-B8-B10"
        sheet2_xml = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
        assert 'r="14"' in sheet2_xml
        assert 'r="15"' in sheet2_xml
        assert "Fechamento NF PF 2027" in sheet2_xml
        assert "Frete / Transporte de Cargas" in sheet2_xml
        assert "NÃO mova após emitir a consolidada" in sheet2_xml

    with zipfile.ZipFile(xlsx_2026, "r") as zf:
        sheet2_xml_26 = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
        assert "Fechamento NF PF 2027" not in sheet2_xml_26


def test_report_tools_ics_malformed_date_and_crlf() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para testes de módulos web.")

    script = """
import assert from "node:assert/strict";
import { buildPerdao2027Ics } from "./report-tools.js";

const ics = buildPerdao2027Ics([
  { competencia: "2027-01\\r\\nX-EVIL:1", data_vencimento: "2027-02-22" },
  { competencia: "2027-02", data_vencimento: "data-invalida-9999" },
  { competencia: "2027-03", data_vencimento: "2027-03-20\\r\\nINJECT:2" },
]);
assert.ok(ics.includes("DTSTART;VALUE=DATE:20270222\\r\\n"));
assert.ok(ics.includes("DTEND;VALUE=DATE:20270223\\r\\n"));
assert.ok(!ics.includes("9999"));
assert.ok(!ics.includes("INJECT:2"));
assert.ok(!ics.includes("\\r\\nX-EVIL:1"));
assert.ok(!ics.includes("mei-br-perdao-2027-2@vstiago.github.io"));
assert.ok(!ics.includes("mei-br-perdao-2027-3@vstiago.github.io"));
console.log("OK");
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    assert proc.stdout.strip() == "OK"
