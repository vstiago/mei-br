import {
  DEFAULT_CANAIS_VENDA,
  evaluateCalendarioObrigacoes,
  evaluateCapitalGiroSplit,
  evaluateCnaeMei,
  evaluateComprasPublicasMei,
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateDesenquadramentoMei,
  evaluateExportacaoServicos,
  evaluateFatorRMe,
  evaluateFuncionarioMei,
  evaluateGuiaOperacaoMei,
  evaluateIrpfMei,
  evaluateNanoempreendedor,
  evaluateParcelamentoDividas,
  evaluatePerdaoDividasMei,
  evaluatePrecoNfseMei,
  evaluatePrevidenciaMei,
  evaluateRaioX,
  evaluateReformaTributariaMe,
  evaluateRescisaoEquipe,
  evaluateRetiradaSociosMe,
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
  evaluateUnitEconomicsDifal,
  evaluateValidadorXml,
  centsToFixed,
  formatBrlFromCents,
  selectParams,
  toCents,
} from "./engine.js";
import {
  MESES_LABELS,
  applyPastedGridToLivroCaixa,
  buildLivroCaixaCsv,
  buildLivroCaixaSheetsTsv,
  buildLivroCaixaXlsx,
  clearHiddenLivroCaixaFields,
  compactLivroCaixaForShare,
  computeLivroCaixaSummary,
  createDefaultLivroCaixaState,
  createExampleLivroCaixaState,
  expandLivroCaixaFromShare,
  getActiveLivroCaixaColumns,
  getColumnCellCents,
  getHiddenNonZeroFields,
  normalizeLivroCaixaState,
  parseLivroCaixaCsvOrTsv,
  parseLivroCaixaJson,
  parseLivroCaixaXlsx,
  serializeLivroCaixaJson,
  setColumnCellValue,
} from "./livro-caixa.js";
import {
  BANK_BATCH_CATEGORIES,
  applyBankBatchToLivroCaixa,
  decodeBankBuffer,
  parseBankStatementZeroPii,
  summarizeBankBatch,
} from "./bank-import.js";
import {
  SAMPLE_XML_NFE_MEI_2027,
  SAMPLE_XML_NFE_ME_BITRIBUTACAO,
  SAMPLE_XML_NFSE_NACIONAL_2027,
  decodeXmlBytes,
  sanitizeFiscalXml,
} from "./xml-sanitizer.js";
import {
  buildAnnualMeiIcs,
  buildPerdao2027Ics,
  buildProtocolText,
  collectPanelParameters,
  populatePrintDossier,
  renderShareQrInto,
  triggerIcsDownload,
} from "./report-tools.js";
import { parseShareFragment, serializeShareFragment } from "./share-state.js";
import {
  TRIAGE_MOMENTS,
  comparePinnedScenario,
  extractComparableMetrics,
  getCompanionDireitosBrLinks,
  getGroupForTool,
  resolveTriageRecommendation,
} from "./hub-ux.js";
import { registerWebMcpTools } from "./webmcp.js";
import {
  CNAE_SECTOR_GROUPS,
  PNCP_UFS,
  filterPncpNotices,
  formatDeadlineCountdown,
  mapNoticeToComprasInput,
  mapNoticeToPrecoInput,
  resolveCnaeProfile,
} from "./pncp-radar.js";

const TOOL_IDS = [
  "cnae",
  "desenquadramento",
  "perdao",
  "funcionario",
  "preco-nfse",
  "compras-publicas",
  "irpf-mei",
  "fator-r",
  "previdencia-mei",
  "reforma-tributaria",
  "exportacao-servicos",
  "conflitos-mei",
  "credito-mei",
  "livro-caixa",
  "guia-mei",
  "segregacao-pgdas",
  "simples-vs-presumido",
  "nanoempreendedor",
  "retirada-socios-me",
  "parcelamento-dividas",
  "unit-economics-difal",
  "rescisao-equipe",
  "calendario-obrigacoes",
  "capital-de-giro-split",
  "validador-xml",
  "raio-x",
];

const TOOL_TITLES = {
  cnae: "1. Buscador CNAE & Anexo XI (Art. 18-B)",
  desenquadramento: "2. Termômetro de Desenquadramento & MEI → ME",
  perdao: "3. Perdão de Dívidas MEI (LC 238/2026) & Anti-Golpe",
  funcionario: "4. Custo Real de 1 ou 2 Funcionários (Art. 18-C)",
  "preco-nfse": "5. Formação de Preço, NFS-e (CGSN 195/196) & MAED",
  "compras-publicas": "6. Vender para o Governo (Contrata+Brasil & PNCP)",
  "irpf-mei": "7. MEI no IRPF (Lucro Isento vs. Tributável & Lei 15.270)",
  "fator-r": "8. Otimizador Fator R (28%) & Pró-Labore para ME",
  "previdencia-mei": "9. Previdência do MEI, Carências & GPS 1910",
  "reforma-tributaria": "10. Reforma Tributária ME (IBS/CBS: DAS vs. Híbrido)",
  "exportacao-servicos": "11. Exportação de Serviços MEI & ME (USD/EUR & IOF 0%)",
  "conflitos-mei": "12. Conflitos do MEI (CLT, Seguro-Desemprego & Bolsa Família)",
  "credito-mei": "13. Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe)",
  "livro-caixa": "14. Livro-Caixa Zero-PII & Relatório Mensal (Anexo X)",
  "guia-mei": "15. Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar & Baixar)",
  "segregacao-pgdas": "16. Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido)",
  "simples-vs-presumido": "17. Simples Nacional (Anexo IV) × Lucro Presumido",
  nanoempreendedor: "18. Nanoempreendedor (LC 214/2025) × MEI × ME (Virada 2027)",
  "retirada-socios-me": "19. Retirada Sócios ME (Pró-Labore × Lucros × Trava R$ 50k) & EI/SLU/LTDA",
  "parcelamento-dividas": "20. Parcelamento de Dívidas MEI/ME (PGFN vs. 60x) & Exclusão Simples",
  "unit-economics-difal": "21. Unit Economics por Canal (iFood, ML, Shopee, Maquininha) + DIFAL ICMS",
  "rescisao-equipe": "22. Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME",
  "calendario-obrigacoes": "23. Calendário Fiscal & Trabalhista Personalizado (.ics) — DET & NFS-e",
  "capital-de-giro-split": "24. Simulador de Capital de Giro (NCG) & Split Payment (LC 214/2025)",
  "validador-xml": "25. Validador Offline de XML (NFS-e Padrão Nacional & NF-e 2027)",
  "raio-x": "26. Raio-X Completo MEI/ME em 1 Tela (Top 3 Riscos + Top 3 Economias)",
};

let PARAMS_PAYLOAD = null;
let ANEXO_CATALOG = null;
let ACTIVE_TOOL = "cnae";
let ACTIVE_GROUP = "all";

let LAST_RESULT = null;
let SEARCH_TIMER = null;
const PINNED_SCENARIOS = new Map();
let LIVRO_CAIXA_STATE = createDefaultLivroCaixaState(2027, "servicos");
let XML_LOADED_ITEMS = null;

const PNCP_UF_CACHE = new Map();
let PNCP_META = null;
let PNCP_BOOTSTRAPPED = false;
let PNCP_QUERY_TIMER = null;
let PNCP_VISIBLE_LIMIT = 20;
let PNCP_ACTIVE_NOTICE_ID = "";

const PNCP_TAG_LABELS = {
  contratamais: "Contrata+Brasil",
  excl_mei_2027: "Excl. MEI 2027",
  excl_me_epp: "Excl. ME/EPP",
  art_18b: "Art. 18-B (+20% INSS)",
  srp: "SRP",
};

function getInitialToolId() {
  return document.body?.dataset?.initialTool || window.__MEI_BR_INITIAL_TOOL__ || "";
}

function getPncpAssetPrefix() {
  return getInitialToolId() ? "../" : "./";
}

function formatPncpDateShort(isoStr) {
  if (!isoStr || typeof isoStr !== "string") return "";
  const m = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return isoStr.slice(0, 10);
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}h${m[5]}`;
}

function populatePncpUfOptions(counts = null) {
  const ufSel = document.getElementById("pncp-uf");
  if (!ufSel) return;
  const prev = ufSel.value;
  ufSel.replaceChildren();
  for (const item of PNCP_UFS) {
    const opt = document.createElement("option");
    opt.value = item.code;
    const n = counts && Number.isFinite(Number(counts[item.code])) ? Number(counts[item.code]) : null;
    opt.textContent = n === null ? `${item.code} — ${item.name}` : `${item.code} — ${item.name} (${n})`;
    ufSel.appendChild(opt);
  }
  if (prev && PNCP_UFS.some((u) => u.code === prev)) {
    ufSel.value = prev;
  } else if (counts && (!counts.SP || counts.SP === 0)) {
    const topUf = Object.entries(counts)
      .filter(([, v]) => Number(v) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0];
    ufSel.value = topUf || "SP";
  } else {
    ufSel.value = "SP";
  }
}

function populatePncpCnaeGroupOptions() {
  const grpSel = document.getElementById("pncp-cnae-group");
  if (!grpSel) return;
  const prev = grpSel.value || "all";
  grpSel.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = "Todos os setores Anexo XI";
  grpSel.appendChild(allOpt);
  for (const grp of CNAE_SECTOR_GROUPS) {
    const opt = document.createElement("option");
    opt.value = grp.id;
    opt.textContent = grp.label;
    grpSel.appendChild(opt);
  }
  grpSel.value = CNAE_SECTOR_GROUPS.some((g) => g.id === prev) ? prev : "all";
}

function renderPncpNoticeList() {
  const listEl = document.getElementById("pncp-results-list");
  const statusEl = document.getElementById("pncp-status-bar");
  const moreBtn = document.getElementById("btn-pncp-more");
  if (!listEl || !statusEl) return;

  const ufSel = document.getElementById("pncp-uf");
  const uf = ufSel?.value || "SP";
  const cached = PNCP_UF_CACHE.get(uf);

  if (!PNCP_META) {
    statusEl.textContent = "Carregando índice nacional do PNCP...";
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (PNCP_META.__offline) {
    statusEl.textContent =
      "Snapshot PNCP indisponível nesta prévia local ou sem rede. Use os parâmetros da calculadora normalmente.";
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (PNCP_META.status === "unavailable" && Number(PNCP_META.total || 0) === 0) {
    statusEl.textContent =
      "API pública do PNCP apresentou instabilidade na última coleta agendada. Próxima tentativa automática em até 6h (os simuladores continuam 100% operacionais offline).";
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (cached === undefined) {
    statusEl.textContent = `Carregando editais abertos de ${uf}...`;
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (cached === null) {
    statusEl.textContent = `Não foi possível carregar os editais de ${uf} (tente outra UF ou verifique a rede).`;
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  const cnaeQ = document.getElementById("pncp-cnae-query")?.value || "";
  const cnaeGroup = document.getElementById("pncp-cnae-group")?.value || "all";
  const cnaeProfile = resolveCnaeProfile(cnaeQ, ANEXO_CATALOG, cnaeGroup);

  const filtered = filterPncpNotices(cached, {
    query: document.getElementById("pncp-query")?.value || "",
    modalidade: document.getElementById("pncp-mod")?.value || "all",
    tag: document.getElementById("pncp-tag")?.value || "all",
    maxValue: document.getElementById("pncp-faixa")?.value || "",
    sortBy: document.getElementById("pncp-sort")?.value || "soonest",
    cnaeProfile,
  });

  if (!filtered.length) {
    statusEl.textContent = `0 editais em aberto encontrados em ${uf} para os filtros selecionados.`;
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  const shown = filtered.slice(0, PNCP_VISIBLE_LIMIT);
  const totalInUf = cached.length;
  statusEl.textContent = `${filtered.length} ${filtered.length === 1 ? "edital aberto" : "editais abertos"} em ${uf} (de ${totalInUf} no snapshot da UF)${cnaeProfile ? " · filtrado por aderência CNAE" : ""}.`;

  const html = shown
    .map((n) => {
      const countdown = formatDeadlineCountdown(n.fim);
      const matchBadge = n._cnaeMatch
        ? `<span class="pncp-tag pncp-tag-match">${esc(n._cnaeMatch.label)} (${esc(n._cnaeMatch.score)}%)</span>`
        : "";
      const tagsHtml = [
        matchBadge,
        `<span class="pncp-tag${countdown.urgent ? " pncp-tag-urgent" : ""}">${esc(countdown.label)}</span>`,
        `<span class="pncp-tag">${esc(n.mod_label || n.mod)}</span>`,
        ...(Array.isArray(n.tags)
          ? n.tags.map((t) => `<span class="pncp-tag">${esc(PNCP_TAG_LABELS[t] || t)}</span>`)
          : []),
      ]
        .filter(Boolean)
        .join("");
      const loc = n.mun ? `${n.uf}/${n.mun}` : n.uf;
      const fimFmt = formatPncpDateShort(n.fim);
      const isSelected = PNCP_ACTIVE_NOTICE_ID === n.id;
      return `
        <article class="pncp-card">
          <div class="pncp-card-head">
            <span class="pncp-card-val">${esc(money(n.val))}</span>
            <div class="pncp-card-tags">${tagsHtml}</div>
          </div>
          <div class="pncp-card-meta">${esc(loc)} · ${esc(n.org || "Órgão público")}${fimFmt ? ` · Encerra: ${esc(fimFmt)}` : ""}</div>
          <p class="pncp-card-obj">${esc(n.obj || "")}</p>
          <div class="pncp-card-actions">
            <button type="button" class="btn btn-sm" data-pncp-sim-id="${esc(n.id)}">
              ${isSelected ? "Reaplicar Margem & Teto ↓" : "Simular Margem & Teto ↓"}
            </button>
            <button type="button" class="btn btn-sm" data-pncp-preco-id="${esc(n.id)}">
              Preço/Margem (Ferr. 5) →
            </button>
            ${
              safeHttpsUrl(n.url)
                ? `<a class="pncp-rss-link" href="${esc(safeHttpsUrl(n.url))}" target="_blank" rel="noopener noreferrer">
              Edital no PNCP ↗
            </a>`
                : ""
            }
          </div>
        </article>`;
    })
    .join("");

  listEl.innerHTML = html;
  for (const btn of listEl.querySelectorAll("[data-pncp-sim-id]")) {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-pncp-sim-id");
      const notice = filtered.find((item) => item.id === targetId);
      if (!notice) return;
      PNCP_ACTIVE_NOTICE_ID = notice.id;
      const mapped = mapNoticeToComprasInput(notice, readToolInput("compras-publicas"));
      applyToolState("compras-publicas", getRefDate(), mapped);
      const banner = document.getElementById("pncp-active-banner");
      if (banner) {
        const locTxt = notice.mun ? `${notice.uf}/${notice.mun}` : notice.uf;
        const safeNoticeUrl = safeHttpsUrl(notice.url);
        banner.innerHTML = `
          <span><strong>Simulando edital:</strong> ${esc(locTxt)} · ${esc(notice.mod_label)} · ${esc(money(notice.val))}</span>
          <span style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;">
            <button type="button" class="btn btn-sm" id="btn-pncp-banner-preco">Simular Preço &amp; Margem (Ferr. 5) →</button>
            <button type="button" class="btn btn-sm" id="btn-pncp-banner-share">Gerar Link #s=</button>
            ${safeNoticeUrl ? `<a class="pncp-rss-link" href="${esc(safeNoticeUrl)}" target="_blank" rel="noopener noreferrer">Abrir no PNCP ↗</a>` : ""}
          </span>`;
        banner.hidden = false;
        document.getElementById("btn-pncp-banner-preco")?.addEventListener("click", () => {
          const precoMapped = mapNoticeToPrecoInput(notice, readToolInput("preco-nfse"));
          applyToolState("preco-nfse", getRefDate(), precoMapped);
        });
        document.getElementById("btn-pncp-banner-share")?.addEventListener("click", () => {
          document.getElementById("btn-share-link")?.click();
        });
      }
      renderPncpNoticeList();
      document.getElementById("results-root")?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    });
  }

  for (const btn of listEl.querySelectorAll("[data-pncp-preco-id]")) {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-pncp-preco-id");
      const notice = filtered.find((item) => item.id === targetId);
      if (!notice) return;
      PNCP_ACTIVE_NOTICE_ID = notice.id;
      const precoMapped = mapNoticeToPrecoInput(notice, readToolInput("preco-nfse"));
      applyToolState("preco-nfse", getRefDate(), precoMapped);
    });
  }

  if (moreBtn) {
    const remaining = filtered.length - shown.length;
    moreBtn.hidden = remaining <= 0;
    if (remaining > 0) {
      moreBtn.textContent = `Mostrar mais editais (+${remaining} restantes)`;
    }
  }
}

async function loadPncpUf(uf) {
  if (!uf) return;
  if (PNCP_UF_CACHE.has(uf)) {
    renderPncpNoticeList();
    return;
  }
  const declaredCount = PNCP_META?.counts ? Number(PNCP_META.counts[uf] ?? 0) : null;
  if (declaredCount === 0) {
    PNCP_UF_CACHE.set(uf, []);
    renderPncpNoticeList();
    return;
  }
  renderPncpNoticeList();
  try {
    const resp = await fetch(`${getPncpAssetPrefix()}data/pncp/${encodeURIComponent(uf)}.json`, {
      cache: "no-store",
    });
    if (resp.status === 404) {
      PNCP_UF_CACHE.set(uf, []);
    } else if (!resp.ok) {
      PNCP_UF_CACHE.set(uf, null);
    } else {
      const rows = await resp.json();
      PNCP_UF_CACHE.set(uf, Array.isArray(rows) ? rows : []);
    }
  } catch {
    PNCP_UF_CACHE.set(uf, null);
  }
  renderPncpNoticeList();
}

async function ensurePncpLoaded() {
  const panel = document.getElementById("pncp-radar-panel");
  if (!panel) return;
  const rssLink = document.getElementById("pncp-rss-link");
  if (rssLink) {
    rssLink.setAttribute("href", `${getPncpAssetPrefix()}pncp-mei.xml`);
  }
  if (PNCP_BOOTSTRAPPED) {
    if (PNCP_META && !PNCP_META.__offline) {
      const uf = document.getElementById("pncp-uf")?.value || "SP";
      await loadPncpUf(uf);
    }
    return;
  }
  PNCP_BOOTSTRAPPED = true;
  const badge = document.getElementById("pncp-meta-badge");
  try {
    const resp = await fetch(`${getPncpAssetPrefix()}data/pncp/meta.json`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const meta = await resp.json();
    PNCP_META = meta;
    populatePncpUfOptions(meta.counts || null);
    if (badge) {
      if (meta.status === "unavailable") {
        badge.textContent = "API PNCP instável · 6h";
      } else {
        const updFmt = formatPncpDateShort(meta.updated_at);
        const prefix = meta.status === "fallback_cache" ? "Cache anterior · " : "";
        badge.textContent = `${meta.total ?? 0} editais · ${prefix}${updFmt || "6h"}`;
      }
    }
    const chosenUf = document.getElementById("pncp-uf")?.value || "SP";
    await loadPncpUf(chosenUf);
  } catch {
    PNCP_META = { __offline: true };
    if (badge) badge.textContent = "Offline / Indisponível";
    renderPncpNoticeList();
  }
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHttpsUrl(rawUrl) {
  const s = String(rawUrl ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

function money(val) {
  return formatBrlFromCents(toCents(val ?? "0.00"));
}

function getRefDate() {
  return document.getElementById("ref-date-select").value || "2027-01-15";
}

function updateVersionBadge() {
  const active = selectParams(PARAMS_PAYLOAD, getRefDate());
  const badge = document.getElementById("active-version-badge");
  badge.textContent =
    `Tabela ${active.meta.version}` + (active.meta.provisional ? " [Provisório]" : " [Vigente]");
  badge.className = `badge ${active.meta.provisional ? "badge-amber" : "badge-green"}`;
}

function applyHubGroupFilter(groupId) {
  const nextGroup = groupId || "all";
  ACTIVE_GROUP = nextGroup;
  for (const pill of document.querySelectorAll("[data-group-filter]")) {
    const val = pill.getAttribute("data-group-filter");
    pill.setAttribute("aria-pressed", val === nextGroup ? "true" : "false");
  }
  for (const tab of document.querySelectorAll(".hub-tab[data-tool]")) {
    const tGroup = tab.getAttribute("data-group") || getGroupForTool(tab.getAttribute("data-tool"));
    tab.hidden = nextGroup !== "all" && tGroup !== nextGroup;
  }
}

function switchTool(toolId) {
  if (!TOOL_IDS.includes(toolId)) return;
  if (ACTIVE_GROUP !== "all" && getGroupForTool(toolId) !== ACTIVE_GROUP) {
    applyHubGroupFilter(getGroupForTool(toolId));
  }
  ACTIVE_TOOL = toolId;
  for (const id of TOOL_IDS) {
    const tab = document.getElementById(`tab-${id}`);
    const panel = document.getElementById(`form-panel-${id}`);
    const selected = id === toolId;
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    panel.hidden = !selected;
  }
  document.getElementById("share-panel").hidden = true;
  const protoPanel = document.getElementById("protocol-panel");
  if (protoPanel) protoPanel.hidden = true;
  if (toolId === "compras-publicas") {
    void ensurePncpLoaded();
  }
  runActiveTool();
}

function readToolInput(toolId) {
  if (toolId === "cnae") {
    return {
      consulta: document.getElementById("cnae-consulta").value || "eletricista",
      limite_resultados: Number(document.getElementById("cnae-limite").value || 10),
    };
  }
  if (toolId === "desenquadramento") {
    return {
      categoria: document.getElementById("desenq-categoria").value,
      faturamento_acumulado_ano: document.getElementById("desenq-faturamento").value || "0",
      compras_mercadorias_ano: document.getElementById("desenq-compras").value || "0",
      meses_atividade_no_ano: Number(document.getElementById("desenq-meses-ativo").value || 12),
      meses_decorridos: Number(document.getElementById("desenq-meses-dec").value || 12),
      despesas_operacionais_anuais: document.getElementById("desenq-despesas").value || "0",
      anexo_me_destino: document.getElementById("desenq-anexo").value,
      custo_contabilidade_mensal_me: document.getElementById("desenq-contab").value || "350",
      ano_abertura: document.getElementById("desenq-abertura").checked,
      fator_r_atingivel: document.getElementById("desenq-fator-r").checked,
    };
  }
  if (toolId === "perdao") {
    return {
      situacao_atual_cnpj: document.getElementById("perdao-situacao").value,
      era_mei_no_vencimento: document.getElementById("perdao-era-mei").checked,
      valor_divida_inss_ate_corte: document.getElementById("perdao-inss").value || "0",
      meses_em_atraso_ate_corte: Number(document.getElementById("perdao-meses").value || 0),
      possui_icms_no_das: document.getElementById("perdao-icms").checked,
      possui_iss_no_das: document.getElementById("perdao-iss").checked,
      valor_divida_apos_corte: document.getElementById("perdao-pos").value || "0",
      possui_meses_nao_apurados_pgmei: document.getElementById("perdao-nao-apurado").checked,
      possui_dasn_pendente: document.getElementById("perdao-dasn").checked,
      possui_acao_judicial_divida: document.getElementById("perdao-judicial").checked,
      possui_parcelamento_ativo: document.getElementById("perdao-parcelamento").checked,
      cobranca_suspeita: document.getElementById("perdao-golpe").value,
    };
  }
  if (toolId === "funcionario") {
    const pisoRaw = document.getElementById("func-piso").value.trim();
    return {
      quantidade_empregados: Number(document.getElementById("func-qtd").value || 1),
      salario_base_por_empregado: document.getElementById("func-salario").value || "1744",
      piso_salarial_categoria: pisoRaw !== "" ? pisoRaw : null,
      vale_transporte_mensal_por_empregado: document.getElementById("func-vt").value || "0",
      outros_beneficios_mensais_por_empregado:
        document.getElementById("func-beneficios").value || "0",
      faturamento_mensal_estimado: document.getElementById("func-fat").value || "0",
      incluir_provisao_rescisoria_40_fgts: document.getElementById("func-prov40").checked,
    };
  }
  if (toolId === "preco-nfse") {
    return {
      categoria_mei: document.getElementById("preco-cat").value,
      tipo_operacao: document.getElementById("preco-op").value,
      tipo_cliente: document.getElementById("preco-cliente").value,
      custo_direto_unitario: document.getElementById("preco-custo").value || "0",
      custo_fixo_mensal_outros: document.getElementById("preco-fixos").value || "0",
      volume_mensal_estimado: Number(document.getElementById("preco-volume").value || 1),
      taxa_meio_pagamento_pct: document.getElementById("preco-taxa-pgto").value || "0",
      taxa_marketplace_pct: document.getElementById("preco-taxa-mkt").value || "0",
      margem_lucro_desejada_pct: document.getElementById("preco-margem").value || "0",
      meses_atraso_dasn: Number(document.getElementById("preco-atraso-dasn").value || 0),
      cliente_pf_solicitou_nf: document.getElementById("preco-pf-pediu").checked,
      cliente_pj_regime_regular_ibs_cbs: document.getElementById("preco-ibs-cbs").checked,
    };
  }
  if (toolId === "compras-publicas") {
    return {
      porte_empresa: document.getElementById("gov-porte").value,
      objeto: document.getElementById("gov-objeto").value,
      modalidade: document.getElementById("gov-modalidade").value,
      valor_estimado_item_ou_contrato: document.getElementById("gov-valor").value || "1",
      faturamento_acumulado_ano: document.getElementById("gov-acumulado").value || "0",
      meses_atividade_no_ano: Number(document.getElementById("gov-meses").value || 12),
      custo_execucao_estimado: document.getElementById("gov-custo").value || "0",
      objeto_divisivel_bens: document.getElementById("gov-divisivel").checked,
    };
  }
  if (toolId === "irpf-mei") {
    return {
      atividade: document.getElementById("irpf-atividade").value,
      receita_bruta_anual: document.getElementById("irpf-receita").value || "0",
      despesas_comprovadas_anuais: document.getElementById("irpf-despesas").value || "0",
      possui_escrituracao_contabil: document.getElementById("irpf-escrituracao").checked,
      outros_rendimentos_tributaveis_anuais:
        document.getElementById("irpf-outros-trib").value || "0",
      contribuicao_previdenciaria_anual: document.getElementById("irpf-inss").value || "0",
      dependentes: Number(document.getElementById("irpf-deps").value || 0),
      outras_deducoes_legais_anuais: document.getElementById("irpf-outras-ded").value || "0",
      custo_anual_contador_escrituracao: document.getElementById("irpf-custo-contab").value || "0",
    };
  }
  if (toolId === "fator-r") {
    const rbt12Raw = document.getElementById("fatorr-rbt12").value.trim();
    const fs12Raw = document.getElementById("fatorr-fs12").value.trim();
    const proLabBaseRaw = document.getElementById("fatorr-prolabore-base").value.trim();
    return {
      faturamento_mensal: document.getElementById("fatorr-fat").value || "15000",
      rbt12_atual: rbt12Raw !== "" ? rbt12Raw : null,
      folha_12m_atual: fs12Raw !== "" ? fs12Raw : null,
      folha_empregados_mensal: document.getElementById("fatorr-emp").value || "0",
      pro_labore_atual_mensal: proLabBaseRaw !== "" ? proLabBaseRaw : null,
      dependentes_irpf: Number(document.getElementById("fatorr-deps").value || 0),
    };
  }
  if (toolId === "previdencia-mei") {
    return {
      tipo_mei: document.getElementById("prev-tipo-mei").value,
      sexo: document.getElementById("prev-sexo").value,
      idade_atual: Number(document.getElementById("prev-idade").value || 35),
      filiado_antes_ec103_2019: document.getElementById("prev-antes-2019").checked,
      contribuicoes_em_dia_total: Number(document.getElementById("prev-contrib").value || 0),
      meses_sem_contribuir_recentes: Number(document.getElementById("prev-sem-contrib").value || 0),
      meses_das_atrasados_ou_perdoados_lc238: Number(
        document.getElementById("prev-atrasados-lc238").value || 0,
      ),
      meses_a_complementar_gps_1910: Number(document.getElementById("prev-meses-gps").value || 0),
      possui_outra_contribuicao_inss: document.getElementById("prev-outra-contrib").checked,
      salario_contribuicao_externo_mensal: document.getElementById("prev-sal-ext").value || "0",
    };
  }
  if (toolId === "reforma-tributaria") {
    const rbt12RefRaw = document.getElementById("reforma-rbt12").value.trim();
    const ivaRefRaw = document.getElementById("reforma-iva").value.trim();
    return {
      anexo: document.getElementById("reforma-anexo").value,
      faturamento_mensal: document.getElementById("reforma-fat").value || "30000",
      rbt12_atual: rbt12RefRaw !== "" ? rbt12RefRaw : null,
      percentual_vendas_b2b: document.getElementById("reforma-b2b").value || "0",
      percentual_insumos_com_credito: document.getElementById("reforma-insumos").value || "0",
      fase_reforma: document.getElementById("reforma-fase").value,
      aliquota_iva_personalizada_pct: ivaRefRaw !== "" ? ivaRefRaw : null,
      custo_contabilidade_extra_hibrido_mensal:
        document.getElementById("reforma-contab-extra").value || "0",
    };
  }
  if (toolId === "exportacao-servicos") {
    const rbt12ExpRaw = document.getElementById("exp-rbt12").value.trim();
    const proLabExpRaw = document.getElementById("exp-prolabore").value.trim();
    return {
      porte: document.getElementById("exp-porte").value,
      ocupacao_consulta: document.getElementById("exp-ocupacao").value || "",
      moeda: document.getElementById("exp-moeda").value,
      valor_mensal_moeda_estrangeira: document.getElementById("exp-valor").value || "3000",
      cotacao_cambio: document.getElementById("exp-cotacao").value || "5.80",
      spread_cambio_pct: document.getElementById("exp-spread").value || "0",
      tarifa_fixa_remessa_brl: document.getElementById("exp-tarifa").value || "0",
      iof_cambio_pct: document.getElementById("exp-iof").value || "0",
      resultado_verificado_no_exterior: document.getElementById("exp-resultado-ext").checked,
      rbt12_atual: rbt12ExpRaw !== "" ? rbt12ExpRaw : null,
      pro_labore_mensal: proLabExpRaw !== "" ? proLabExpRaw : null,
      custo_contabilidade_mensal: document.getElementById("exp-contab").value || "0",
    };
  }
  if (toolId === "conflitos-mei") {
    return {
      possui_emprego_clt: document.getElementById("conf-clt").checked,
      salario_bruto_clt_mensal: document.getElementById("conf-salario-clt").value || "0",
      tipo_mei: document.getElementById("conf-tipo-mei").value,
      demitido_sem_justa_causa_ou_pedindo_seguro:
        document.getElementById("conf-seguro-desemprego").checked,
      mei_teve_faturamento_recente: document.getElementById("conf-mei-faturou").checked,
      recebe_bolsa_familia: document.getElementById("conf-bolsa-familia").checked,
      pessoas_na_familia: Number(document.getElementById("conf-pessoas").value || 3),
      renda_familiar_outras_fontes_mensal:
        document.getElementById("conf-renda-outras").value || "0",
      lucro_mensal_mei_estimado: document.getElementById("conf-lucro-mei").value || "0",
      socio_titular_outra_empresa: document.getElementById("conf-socio").checked,
      possui_filial: document.getElementById("conf-filial").checked,
      servidor_publico_federal: document.getElementById("conf-serv-federal").checked,
      servidor_estadual_ou_municipal: document.getElementById("conf-serv-local").checked,
      recebe_beneficio_inss_incapacidade_ou_bpc:
        document.getElementById("conf-inss-incap").checked,
      pensionista_ou_aposentado_idade: document.getElementById("conf-apos-pens").checked,
    };
  }
  if (toolId === "credito-mei") {
    const selicCredRaw = document.getElementById("cred-selic").value.trim();
    const mercadoCredRaw = document.getElementById("cred-mercado").value.trim();
    return {
      porte: document.getElementById("cred-porte").value,
      faturamento_anual_declarado: document.getElementById("cred-faturamento").value || "80000",
      valor_desejado: document.getElementById("cred-valor").value || "20000",
      prazo_meses: Number(document.getElementById("cred-prazo").value || 36),
      carencia_meses: Number(document.getElementById("cred-carencia").value || 3),
      sistema: document.getElementById("cred-sistema").value,
      lideranca_feminina_ou_selo_mulher: document.getElementById("cred-mulher").checked,
      saldo_devedor_pronampe_ativo: document.getElementById("cred-saldo-pronampe").value || "0",
      taxa_selic_anual_pct: selicCredRaw !== "" ? selicCredRaw : null,
      taxa_mercado_mensal_pct: mercadoCredRaw !== "" ? mercadoCredRaw : null,
      pedido_taxa_antecipada_intermediario: document.getElementById("cred-golpe").checked,
    };
  }
  if (toolId === "livro-caixa") {
    const anoEl = document.getElementById("lc-ano");
    const catEl = document.getElementById("lc-categoria");
    LIVRO_CAIXA_STATE = normalizeLivroCaixaState({
      ...LIVRO_CAIXA_STATE,
      ano: Number(anoEl?.value || LIVRO_CAIXA_STATE?.ano || 2027),
      categoria_mei: catEl?.value || LIVRO_CAIXA_STATE?.categoria_mei || "servicos",
    });
    return LIVRO_CAIXA_STATE;
  }
  if (toolId === "guia-mei") {
    return {
      operacao: document.getElementById("guia-operacao").value,
      possui_empregado: document.getElementById("guia-empregado").checked,
      possui_dividas_das: document.getElementById("guia-dividas").checked,
      possui_inscricao_municipal_ou_estadual: document.getElementById("guia-inscricao").checked,
      recebeu_cobranca_taxa_abertura_ou_baixa: document.getElementById("guia-cobranca-taxa").checked,
      valor_taxa_cobrada_brl: document.getElementById("guia-valor-taxa").value || "0",
    };
  }
  if (toolId === "segregacao-pgdas") {
    const rbt12SegRaw = document.getElementById("seg-rbt12").value.trim();
    return {
      anexo: document.getElementById("seg-anexo").value,
      rbt12_atual: rbt12SegRaw !== "" ? rbt12SegRaw : null,
      receita_tributacao_normal_mensal: document.getElementById("seg-normal").value || "0",
      receita_monofasico_pis_cofins_mensal: document.getElementById("seg-monofasico").value || "0",
      receita_icms_st_mensal: document.getElementById("seg-icms-st").value || "0",
      receita_monofasico_e_icms_st_mensal: document.getElementById("seg-monofasico-st").value || "0",
      receita_iss_retido_mensal: document.getElementById("seg-iss-retido").value || "0",
      meses_retroativos_recuperacao: Number(document.getElementById("seg-meses-ret").value || 60),
      taxa_honorarios_recuperacao_pct: document.getElementById("seg-honorarios").value || "0",
    };
  }
  if (toolId === "simples-vs-presumido") {
    const rbt12SpRaw = document.getElementById("sp-rbt12").value.trim();
    return {
      atividade: document.getElementById("sp-atividade").value,
      faturamento_mensal: document.getElementById("sp-fat").value || "30000",
      rbt12_atual: rbt12SpRaw !== "" ? rbt12SpRaw : null,
      folha_mensal_empregados: document.getElementById("sp-folha-emp").value || "0",
      pro_labore_mensal: document.getElementById("sp-pro-labore").value || "0",
      aliquota_iss_municipal_pct: document.getElementById("sp-iss").value || "5.00",
      aliquota_icms_efetiva_pct: document.getElementById("sp-icms").value || "4.00",
      aliquota_rat_pct: document.getElementById("sp-rat").value || "2.00",
      custo_contabilidade_simples_mensal: document.getElementById("sp-contab-sn").value || "0",
      custo_contabilidade_presumido_mensal: document.getElementById("sp-contab-lp").value || "0",
    };
  }
  if (toolId === "nanoempreendedor") {
    return {
      atividade: document.getElementById("nano-atividade").value,
      receita_bruta_anual: document.getElementById("nano-receita").value || "42000",
      despesas_comprovadas_anuais: document.getElementById("nano-despesas").value || "0",
      precisa_emitir_nf_pj_b2b: Boolean(document.getElementById("nano-b2b").checked),
      profissao_regulamentada_ou_socio_pj: Boolean(document.getElementById("nano-reg").checked),
      plano_inss_autonomo: document.getElementById("nano-inss-plano").value,
      anexo_me: document.getElementById("nano-anexo-me").value,
      custo_contabilidade_me_mensal: document.getElementById("nano-contab-me").value || "0",
      dependentes_irpf: Number(document.getElementById("nano-deps").value || 0),
    };
  }
  if (toolId === "retirada-socios-me") {
    const rbt12RetRaw = document.getElementById("ret-rbt12").value.trim();
    const plRetRaw = document.getElementById("ret-pro-labore").value.trim();
    const cotaRetRaw = document.getElementById("ret-cota-principal").value.trim();
    return {
      atividade: document.getElementById("ret-atividade").value,
      faturamento_mensal: document.getElementById("ret-fat").value || "35000",
      rbt12_atual: rbt12RetRaw !== "" ? rbt12RetRaw : null,
      despesas_operacionais_mensais: document.getElementById("ret-desp").value || "0",
      folha_mensal_empregados: document.getElementById("ret-folha-emp").value || "0",
      pro_labore_total_mensal: plRetRaw !== "" ? plRetRaw : null,
      quantidade_socios: Number(document.getElementById("ret-socios").value || 1),
      participacao_socio_principal_pct: cotaRetRaw !== "" ? cotaRetRaw : null,
      possui_escrituracao_contabil: Boolean(document.getElementById("ret-contab").checked),
      periodicidade_distribuicao: document.getElementById("ret-periodicidade").value,
      dependentes_socio_principal: Number(document.getElementById("ret-deps").value || 0),
      outras_rendas_pf_anuais_socio_principal:
        document.getElementById("ret-outras-rendas").value || "0",
      migrando_do_mei: Boolean(document.getElementById("ret-migrando-mei").checked),
    };
  }
  if (toolId === "parcelamento-dividas") {
    const selicParcRaw = document.getElementById("parc-selic").value.trim();
    return {
      porte: document.getElementById("parc-porte").value,
      valor_principal_das: document.getElementById("parc-principal").value || "18000",
      dias_atraso: Number(document.getElementById("parc-dias-atraso").value || 180),
      selic_anual_pct: selicParcRaw !== "" ? selicParcRaw : null,
      inscrito_divida_ativa_pgfn: Boolean(document.getElementById("parc-pgfn").checked),
      capacidade_pagamento_pgfn: document.getElementById("parc-capag").value,
      recebeu_termo_exclusao: Boolean(document.getElementById("parc-exclusao").checked),
      faturamento_mensal_atual: document.getElementById("parc-faturamento").value || "0",
      atividade_empresa: document.getElementById("parc-atividade").value,
      folha_mensal_total: document.getElementById("parc-folha").value || "0",
      aliquota_iss_ou_icms_pct: document.getElementById("parc-aliquota-local").value || "5.00",
    };
  }
  if (toolId === "unit-economics-difal") {
    const customCanais = readUeCanaisFromDom();
    return {
      porte: document.getElementById("ue-porte").value,
      preco_venda_unitario: document.getElementById("ue-preco").value || "100",
      custo_mercadoria_nf_unitario: document.getElementById("ue-custo-nf").value || "50",
      frete_compra_unitario: document.getElementById("ue-frete-compra").value || "0",
      custo_embalagem_envio_unitario: document.getElementById("ue-embalagem").value || "0",
      volume_mensal_estimado: Number(document.getElementById("ue-volume").value || 100),
      margem_alvo_pct: document.getElementById("ue-margem-alvo").value || "20",
      aliquota_das_me_pct: document.getElementById("ue-das-me").value || "6",
      uf_origem: document.getElementById("ue-uf-origem").value,
      uf_destino: document.getElementById("ue-uf-destino").value,
      mercadoria_importada_4pct: Boolean(document.getElementById("ue-importada").checked),
      base_difal_tipo: document.getElementById("ue-base-difal").value,
      incluir_fecp_destino: Boolean(document.getElementById("ue-fecp").checked),
      aplicar_difal_no_cmv: Boolean(document.getElementById("ue-aplicar-difal").checked),
      canais: customCanais,
    };
  }
  if (toolId === "rescisao-equipe") {
    const reSaldoFgtsRaw = document.getElementById("re-saldo-fgts").value.trim();
    return {
      regime_empregador: document.getElementById("re-regime").value,
      salario_mensal_empregado: document.getElementById("re-salario").value || "2200",
      quantidade_empregados_equipe: Number(document.getElementById("re-qtd").value || 1),
      aliquota_rat_anexo4_pct: document.getElementById("re-rat").value || "2.00",
      faturamento_mensal_empresa: document.getElementById("re-faturamento").value || "0",
      pro_labore_mensal_socios: document.getElementById("re-pro-labore").value || "0",
      atividade_sujeita_fator_r: Boolean(document.getElementById("re-fator-r").checked),
      tipo_desligamento: document.getElementById("re-tipo-deslig").value,
      meses_trabalhados_total: Number(document.getElementById("re-meses-total").value || 1),
      dias_trabalhados_no_mes_rescisao: Number(document.getElementById("re-dias-mes").value || 0),
      meses_13_proporcional_ano: Number(document.getElementById("re-meses-13").value || 0),
      meses_ferias_proporcionais: Number(document.getElementById("re-meses-ferias").value || 0),
      possui_ferias_vencidas: Boolean(document.getElementById("re-ferias-venc").checked),
      aviso_previo_indenizado: Boolean(document.getElementById("re-aviso-ind").checked),
      dias_restantes_experiencia: Number(document.getElementById("re-dias-exp").value || 0),
      saldo_fgts_informado: reSaldoFgtsRaw !== "" ? reSaldoFgtsRaw : null,
      dias_abono_pecuniario_ferias: Number(document.getElementById("re-abono-dias").value || 0),
      fracionamento_ferias_periodos: Number(document.getElementById("re-fracionamento").value || 1),
    };
  }
  if (toolId === "calendario-obrigacoes") {
    return {
      porte_perfil: document.getElementById("cal-porte").value,
      ano_calendario: Number(document.getElementById("cal-ano").value || 2027),
      possui_empregado: Boolean(document.getElementById("cal-empregado").checked),
      atividade_comercio_icms: Boolean(document.getElementById("cal-comercio").checked),
      atividade_servicos_iss: Boolean(document.getElementById("cal-servicos").checked),
      optante_hibrido_ibs_cbs: Boolean(document.getElementById("cal-ibs-cbs").checked),
      vende_para_governo: Boolean(document.getElementById("cal-governo").checked),
      sujeito_fator_r: Boolean(document.getElementById("cal-fator-r").checked),
      possui_perdao_lc238: Boolean(document.getElementById("cal-perdao-lc238").checked),
      dias_antecedencia_alerta: Number(document.getElementById("cal-antecedencia").value || 0),
      incluir_alerta_vespera: Boolean(document.getElementById("cal-vespera").checked),
    };
  }
  if (toolId === "capital-de-giro-split") {
    const cgIvaRaw = document.getElementById("cg-iva-custom").value.trim();
    return {
      regime_tributario: document.getElementById("cg-regime").value,
      fase_reforma: document.getElementById("cg-fase").value,
      faturamento_mensal: document.getElementById("cg-faturamento").value || "40000",
      margem_bruta_pct: document.getElementById("cg-margem").value || "45",
      despesas_fixas_mensais: document.getElementById("cg-despesas").value || "8000",
      aliquota_das_atual_pct: document.getElementById("cg-das-pct").value || "6.00",
      pct_vendas_pix_avista: document.getElementById("cg-pix").value || "0",
      pct_vendas_cartao_parcelado: document.getElementById("cg-cartao").value || "0",
      pct_vendas_boleto_prazo: document.getElementById("cg-boleto").value || "0",
      pme_dias: Number(document.getElementById("cg-pme").value || 0),
      pmr_dias: Number(document.getElementById("cg-pmr").value || 0),
      pmp_dias: Number(document.getElementById("cg-pmp").value || 0),
      pct_insumos_com_credito: document.getElementById("cg-insumos").value || "0",
      prazo_compensacao_credito_dias: Number(document.getElementById("cg-prazo-cred").value || 0),
      caixa_atual_disponivel: document.getElementById("cg-caixa").value || "0",
      aliquota_iva_personalizada_pct: cgIvaRaw !== "" ? cgIvaRaw : null,
    };
  }
  if (toolId === "raio-x") {
    const intOr = (id, fb) => {
      const raw = document.getElementById(id)?.value ?? "";
      return raw === "" ? fb : Number(raw);
    };
    return {
      enquadramento: document.getElementById("rx-enquadramento").value || "mei_geral",
      atividade_principal: document.getElementById("rx-atividade").value || "servicos_anexo_3",
      consulta_cnae_ou_ocupacao: document.getElementById("rx-cnae").value.trim(),
      faturamento_12m: document.getElementById("rx-fat-12m").value || "0",
      meses_atividade_no_ano: intOr("rx-meses-ativo", 12),
      meses_decorridos: intOr("rx-meses-dec", 12),
      ano_abertura: Boolean(document.getElementById("rx-ano-abertura").checked),
      compras_mercadorias_ano: document.getElementById("rx-compras").value || "0",
      despesas_operacionais_anuais: document.getElementById("rx-despesas").value || "0",
      quantidade_empregados: intOr("rx-empregados", 0),
      folha_empregados_mensal: document.getElementById("rx-folha-emp").value || "0",
      pro_labore_mensal: document.getElementById("rx-pro-labore").value || "0",
      possui_escrituracao_contabil: Boolean(document.getElementById("rx-escrituracao").checked),
      pct_vendas_b2b: document.getElementById("rx-b2b-pct").value || "0",
      pct_receita_st_monofasico_ou_iss_retido: document.getElementById("rx-st-mono-pct").value || "0",
      possui_emprego_clt: Boolean(document.getElementById("rx-clt").checked),
      salario_bruto_clt_mensal: document.getElementById("rx-salario-clt").value || "0",
      demitido_sem_justa_causa_ou_pedindo_seguro: Boolean(
        document.getElementById("rx-seguro-desemp").checked,
      ),
      recebe_bolsa_familia: Boolean(document.getElementById("rx-bolsa-familia").checked),
      socio_outra_empresa_ou_servidor_federal: Boolean(
        document.getElementById("rx-impedimento").checked,
      ),
      meses_das_atrasados_ou_perdoados_lc238: intOr("rx-meses-perdoados", 0),
      valor_divida_das_atraso: document.getElementById("rx-divida-das").value || "0",
      recebeu_termo_exclusao: Boolean(document.getElementById("rx-termo-exclusao").checked),
      exporta_servicos: Boolean(document.getElementById("rx-exporta").checked),
      vende_para_governo: Boolean(document.getElementById("rx-governo").checked),
      contribuicoes_inss_em_dia_total: intOr("rx-contrib-inss", 24),
      meses_sem_contribuir_recentes: intOr("rx-meses-sem-inss", 0),
      dependentes_irpf: intOr("rx-dependentes", 0),
    };
  }
  const xmlTipo = document.getElementById("xml-tipo").value;
  const xmlCrtRaw = document.getElementById("xml-crt").value.trim();
  const xmlOpRaw = document.getElementById("xml-op-simp-nac").value.trim();
  const xmlValorRaw = document.getElementById("xml-valor-total").value.trim();
  const xmlCtribRaw = document.getElementById("xml-ctribnac").value.trim();
  const xmlNbsRaw = document.getElementById("xml-nbs").value.trim();
  const xmlCstIbsRaw = document.getElementById("xml-cst-ibs").value.trim();
  const xmlCclassRaw = document.getElementById("xml-cclass-trib").value.trim();
  const xmlBlocoIbs = Boolean(document.getElementById("xml-bloco-ibs").checked);
  const manualItem = {
    numero_item: 1,
    ncm: document.getElementById("xml-item-ncm").value.trim(),
    cfop: document.getElementById("xml-item-cfop").value.trim() || "5102",
    csosn: document.getElementById("xml-item-csosn").value.trim() || null,
    cst_icms: document.getElementById("xml-item-cst-icms").value.trim() || null,
    cst_pis_cofins: document.getElementById("xml-item-cst-pis").value.trim() || null,
    valor_item: xmlValorRaw !== "" ? xmlValorRaw : "1000.00",
    possui_icms_st: Boolean(document.getElementById("xml-item-st").checked),
    possui_grupo_ibs_cbs: xmlBlocoIbs,
  };
  let xmlItens = [];
  if (xmlTipo === "nfe" || xmlTipo === "nfce") {
    xmlItens = XML_LOADED_ITEMS && XML_LOADED_ITEMS.length > 0 ? XML_LOADED_ITEMS : [manualItem];
  }
  return {
    tipo_documento: xmlTipo,
    regime_emitente: document.getElementById("xml-regime").value,
    tipo_destinatario: document.getElementById("xml-destinatario").value,
    ano_competencia: Number(document.getElementById("xml-ano").value || 2027),
    crt_informado: xmlCrtRaw !== "" ? Number(xmlCrtRaw) : null,
    op_simp_nac: xmlOpRaw !== "" ? Number(xmlOpRaw) : null,
    valor_total_documento: xmlValorRaw !== "" ? xmlValorRaw : null,
    c_trib_nac: xmlCtribRaw !== "" ? xmlCtribRaw : null,
    nbs: xmlNbsRaw !== "" ? xmlNbsRaw : null,
    iss_retido: Boolean(document.getElementById("xml-iss-retido").checked),
    exportacao_servico: Boolean(document.getElementById("xml-exportacao").checked),
    possui_bloco_ibs_cbs: xmlBlocoIbs,
    cst_ibs_cbs: xmlCstIbsRaw !== "" ? xmlCstIbsRaw : null,
    cclass_trib: xmlCclassRaw !== "" ? xmlCclassRaw : null,
    itens: xmlItens,
  };
}

const UE_CHANNEL_LABELS = {
  pix_balcao: "Pix / Dinheiro (Balcao)",
  maquininha_debito: "Maquininha (Debito)",
  maquininha_credito_antecipado: "Maquininha (Credito c/ Antecip.)",
  ifood: "iFood (Entrega + Pagto Online)",
  shopee: "Shopee (Frete Gratis Extra)",
  mercado_livre: "Mercado Livre (Classico + Tarifa)",
  amazon: "Amazon Brasil (Profissional + Env.)",
  personalizado: "Canal Personalizado",
};

function renderUeChannelsTable(canais) {
  const tbody = document.getElementById("ue-channels-tbody");
  if (!tbody) return;
  const rowsData = Array.isArray(canais) && canais.length > 0 ? canais : DEFAULT_CANAIS_VENDA;
  tbody.innerHTML = rowsData
    .map((ch, idx) => {
      const code = ch.codigo || "personalizado";
      const defLabel = UE_CHANNEL_LABELS[code] || "Canal Personalizado";
      return `
        <tr data-ue-row="${idx}" data-ue-codigo="${esc(code)}">
          <td>
            <input type="text" maxlength="60" data-ue-field="rotulo" placeholder="${esc(defLabel)}" value="${esc(ch.rotulo ?? "")}" aria-label="Rótulo canal ${esc(defLabel)}" style="min-width:165px;" />
          </td>
          <td><input type="number" step="0.01" min="0" max="60" data-ue-field="comissao_pct" value="${esc(ch.comissao_pct ?? "0.00")}" aria-label="Comissão % ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="500" data-ue-field="taxa_fixa_por_item" value="${esc(ch.taxa_fixa_por_item ?? "0.00")}" aria-label="Taxa fixa R$ ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="500" data-ue-field="frete_subsidiado_unitario" value="${esc(ch.frete_subsidiado_unitario ?? "0.00")}" aria-label="Frete sub. R$ ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="50" data-ue-field="cupom_desconto_pct" value="${esc(ch.cupom_desconto_pct ?? "0.00")}" aria-label="Cupom % ${esc(defLabel)}" style="width:70px;" /></td>
          <td><input type="number" step="0.01" min="0" max="30" data-ue-field="taxa_antecipacao_pct" value="${esc(ch.taxa_antecipacao_pct ?? "0.00")}" aria-label="Antecipação % ${esc(defLabel)}" style="width:74px;" /></td>
        </tr>
      `;
    })
    .join("");
}

function readUeCanaisFromDom() {
  const tbody = document.getElementById("ue-channels-tbody");
  if (!tbody) return null;
  const rows = [...tbody.querySelectorAll("tr[data-ue-codigo]")];
  if (rows.length === 0) return null;
  return rows.map((tr) => {
    const val = (f, fb = "0.00") => tr.querySelector(`[data-ue-field="${f}"]`)?.value ?? fb;
    const rotRaw = String(val("rotulo", "")).trim();
    return {
      codigo: tr.getAttribute("data-ue-codigo") || "personalizado",
      rotulo: rotRaw !== "" ? rotRaw : null,
      comissao_pct: val("comissao_pct") || "0.00",
      taxa_fixa_por_item: val("taxa_fixa_por_item") || "0.00",
      frete_subsidiado_unitario: val("frete_subsidiado_unitario") || "0.00",
      cupom_desconto_pct: val("cupom_desconto_pct") || "0.00",
      taxa_antecipacao_pct: val("taxa_antecipacao_pct") || "0.00",
    };
  });
}

function getLcViewOptions() {
  return {
    simplified: Boolean(document.getElementById("lc-simplified-mode")?.checked),
    showAll: Boolean(document.getElementById("lc-show-all-cols")?.checked),
  };
}

function refreshLcHiddenWarning(cols) {
  const box = document.getElementById("lc-hidden-warning");
  if (!box) return;
  const hiddenItems = getHiddenNonZeroFields(LIVRO_CAIXA_STATE, cols);
  if (!hiddenItems.length) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const itemsText = hiddenItems
    .map((h) => `${esc(h.label)} (${money(h.totalFixed)})`)
    .join(", ");
  box.hidden = false;
  box.innerHTML = `<div class="alert-box amber">
    <strong>Colunas ocultas com valores neste enquadramento:</strong> ${itemsText}. Os totais preservam esses lançamentos até que você exiba ou zere essas colunas.
    <div class="ledger-toolbar" style="margin-top:0.45rem;">
      <button type="button" id="btn-lc-warn-show-all" class="btn btn-sm">Mostrar todas as colunas</button>
      <button type="button" id="btn-lc-warn-clear-hidden" class="btn btn-sm">Zerar colunas ocultas</button>
    </div>
  </div>`;
  document.getElementById("btn-lc-warn-show-all")?.addEventListener("click", () => {
    const chkAll = document.getElementById("lc-show-all-cols");
    if (chkAll) chkAll.checked = true;
    renderLivroCaixaGrid(LIVRO_CAIXA_STATE);
    runActiveTool();
  });
  document.getElementById("btn-lc-warn-clear-hidden")?.addEventListener("click", () => {
    LIVRO_CAIXA_STATE = clearHiddenLivroCaixaFields(LIVRO_CAIXA_STATE, cols);
    renderLivroCaixaGrid(LIVRO_CAIXA_STATE);
    runActiveTool();
  });
}

function renderLivroCaixaGrid(state) {
  LIVRO_CAIXA_STATE = normalizeLivroCaixaState(state);
  const anoEl = document.getElementById("lc-ano");
  const catEl = document.getElementById("lc-categoria");
  if (anoEl) anoEl.value = String(LIVRO_CAIXA_STATE.ano);
  if (catEl) catEl.value = String(LIVRO_CAIXA_STATE.categoria_mei);

  const container = document.getElementById("lc-grid-container");
  if (!container) return;

  const cols = getActiveLivroCaixaColumns(
    LIVRO_CAIXA_STATE.categoria_mei,
    LIVRO_CAIXA_STATE,
    getLcViewOptions(),
  );

  const headHtml = [
    "<th>Mês</th>",
    ...cols.map(
      (col, colIdx) =>
        `<th title="${esc(col.label)}">${esc(col.shortLabel)} <button type="button" class="ledger-fill-col-btn" data-lc-fill-col="${colIdx}" title="Repetir último valor preenchido desta coluna nos meses vazios abaixo" aria-label="Repetir ${esc(col.shortLabel)} nos meses vazios">↓</button></th>`,
    ),
    "<th>Total Mês</th>",
  ].join("");

  const rowsHtml = LIVRO_CAIXA_STATE.meses
    .map((row) => {
      const cells = cols
        .map((col, colIdx) => {
          const centsVal = getColumnCellCents(row, col);
          const val = centsVal === 0n ? "" : centsToFixed(centsVal);
          return `<td><input type="number" step="0.01" min="0" class="ledger-cell-input" data-lc-mes="${row.mes}" data-lc-col-idx="${colIdx}" data-lc-col-id="${esc(col.id)}" placeholder="0" aria-label="${esc(MESES_LABELS[row.mes - 1])} ${esc(col.label)}" value="${esc(val)}" /></td>`;
        })
        .join("");
      return `<tr>
        <td>${esc(MESES_LABELS[row.mes - 1])}</td>
        ${cells}
        <td class="ledger-total-cell" data-lc-row-total="${row.mes}">R$ 0,00</td>
      </tr>`;
    })
    .join("");

  container.innerHTML = `
    <table class="ledger-table">
      <thead><tr>${headHtml}</tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
  refreshLcHiddenWarning(cols);
}

function applyToolState(toolId, refDate, formState) {
  if (refDate && document.querySelector(`#ref-date-select option[value="${refDate}"]`)) {
    document.getElementById("ref-date-select").value = refDate;
    updateVersionBadge();
  }
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = String(v);
  };
  const setChk = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined) el.checked = Boolean(v);
  };

  if (toolId === "cnae") {
    setVal("cnae-consulta", formState.consulta);
    setVal("cnae-limite", formState.limite_resultados);
  } else if (toolId === "desenquadramento") {
    setVal("desenq-categoria", formState.categoria);
    setVal("desenq-faturamento", formState.faturamento_acumulado_ano);
    setVal("desenq-compras", formState.compras_mercadorias_ano);
    setVal("desenq-meses-ativo", formState.meses_atividade_no_ano);
    setVal("desenq-meses-dec", formState.meses_decorridos);
    setVal("desenq-despesas", formState.despesas_operacionais_anuais);
    setVal("desenq-anexo", formState.anexo_me_destino);
    setVal("desenq-contab", formState.custo_contabilidade_mensal_me);
    setChk("desenq-abertura", formState.ano_abertura);
    setChk("desenq-fator-r", formState.fator_r_atingivel);
  } else if (toolId === "perdao") {
    setVal("perdao-situacao", formState.situacao_atual_cnpj);
    setVal("perdao-inss", formState.valor_divida_inss_ate_corte);
    setVal("perdao-meses", formState.meses_em_atraso_ate_corte);
    setVal("perdao-pos", formState.valor_divida_apos_corte);
    setVal("perdao-golpe", formState.cobranca_suspeita);
    setChk("perdao-era-mei", formState.era_mei_no_vencimento);
    setChk("perdao-icms", formState.possui_icms_no_das);
    setChk("perdao-iss", formState.possui_iss_no_das);
    setChk("perdao-nao-apurado", formState.possui_meses_nao_apurados_pgmei);
    setChk("perdao-dasn", formState.possui_dasn_pendente);
    setChk("perdao-judicial", formState.possui_acao_judicial_divida);
    setChk("perdao-parcelamento", formState.possui_parcelamento_ativo);
  } else if (toolId === "funcionario") {
    setVal("func-qtd", formState.quantidade_empregados);
    setVal("func-salario", formState.salario_base_por_empregado);
    setVal("func-piso", formState.piso_salarial_categoria ?? "");
    setVal("func-vt", formState.vale_transporte_mensal_por_empregado);
    setVal("func-beneficios", formState.outros_beneficios_mensais_por_empregado);
    setVal("func-fat", formState.faturamento_mensal_estimado);
    setChk("func-prov40", formState.incluir_provisao_rescisoria_40_fgts);
  } else if (toolId === "preco-nfse") {
    setVal("preco-cat", formState.categoria_mei);
    setVal("preco-op", formState.tipo_operacao);
    setVal("preco-cliente", formState.tipo_cliente);
    setVal("preco-custo", formState.custo_direto_unitario);
    setVal("preco-fixos", formState.custo_fixo_mensal_outros);
    setVal("preco-volume", formState.volume_mensal_estimado);
    setVal("preco-taxa-pgto", formState.taxa_meio_pagamento_pct);
    setVal("preco-taxa-mkt", formState.taxa_marketplace_pct);
    setVal("preco-margem", formState.margem_lucro_desejada_pct);
    setVal("preco-atraso-dasn", formState.meses_atraso_dasn);
    setChk("preco-pf-pediu", formState.cliente_pf_solicitou_nf);
    setChk("preco-ibs-cbs", formState.cliente_pj_regime_regular_ibs_cbs);
  } else if (toolId === "compras-publicas") {
    setVal("gov-porte", formState.porte_empresa);
    setVal("gov-objeto", formState.objeto);
    setVal("gov-modalidade", formState.modalidade);
    setVal("gov-valor", formState.valor_estimado_item_ou_contrato);
    setVal("gov-acumulado", formState.faturamento_acumulado_ano);
    setVal("gov-meses", formState.meses_atividade_no_ano);
    setVal("gov-custo", formState.custo_execucao_estimado);
    setChk("gov-divisivel", formState.objeto_divisivel_bens);
  } else if (toolId === "irpf-mei") {
    setVal("irpf-atividade", formState.atividade);
    setVal("irpf-receita", formState.receita_bruta_anual);
    setVal("irpf-despesas", formState.despesas_comprovadas_anuais);
    setVal("irpf-outros-trib", formState.outros_rendimentos_tributaveis_anuais);
    setVal("irpf-inss", formState.contribuicao_previdenciaria_anual);
    setVal("irpf-deps", formState.dependentes);
    setVal("irpf-outras-ded", formState.outras_deducoes_legais_anuais);
    setVal("irpf-custo-contab", formState.custo_anual_contador_escrituracao);
    setChk("irpf-escrituracao", formState.possui_escrituracao_contabil);
  } else if (toolId === "fator-r") {
    setVal("fatorr-fat", formState.faturamento_mensal);
    setVal("fatorr-rbt12", formState.rbt12_atual ?? "");
    setVal("fatorr-fs12", formState.folha_12m_atual ?? "");
    setVal("fatorr-emp", formState.folha_empregados_mensal);
    setVal("fatorr-prolabore-base", formState.pro_labore_atual_mensal ?? "");
    setVal("fatorr-deps", formState.dependentes_irpf);
  } else if (toolId === "previdencia-mei") {
    setVal("prev-tipo-mei", formState.tipo_mei);
    setVal("prev-sexo", formState.sexo);
    setVal("prev-idade", formState.idade_atual);
    setVal("prev-contrib", formState.contribuicoes_em_dia_total);
    setVal("prev-sem-contrib", formState.meses_sem_contribuir_recentes);
    setVal("prev-atrasados-lc238", formState.meses_das_atrasados_ou_perdoados_lc238);
    setVal("prev-meses-gps", formState.meses_a_complementar_gps_1910);
    setVal("prev-sal-ext", formState.salario_contribuicao_externo_mensal);
    setChk("prev-antes-2019", formState.filiado_antes_ec103_2019);
    setChk("prev-outra-contrib", formState.possui_outra_contribuicao_inss);
  } else if (toolId === "reforma-tributaria") {
    setVal("reforma-anexo", formState.anexo);
    setVal("reforma-fat", formState.faturamento_mensal);
    setVal("reforma-rbt12", formState.rbt12_atual ?? "");
    setVal("reforma-b2b", formState.percentual_vendas_b2b);
    setVal("reforma-insumos", formState.percentual_insumos_com_credito);
    setVal("reforma-fase", formState.fase_reforma);
    setVal("reforma-iva", formState.aliquota_iva_personalizada_pct ?? "");
    setVal("reforma-contab-extra", formState.custo_contabilidade_extra_hibrido_mensal);
  } else if (toolId === "exportacao-servicos") {
    setVal("exp-porte", formState.porte);
    setVal("exp-ocupacao", formState.ocupacao_consulta ?? "");
    setVal("exp-moeda", formState.moeda);
    setVal("exp-valor", formState.valor_mensal_moeda_estrangeira);
    setVal("exp-cotacao", formState.cotacao_cambio);
    setVal("exp-spread", formState.spread_cambio_pct);
    setVal("exp-tarifa", formState.tarifa_fixa_remessa_brl);
    setVal("exp-iof", formState.iof_cambio_pct);
    setChk("exp-resultado-ext", formState.resultado_verificado_no_exterior);
    setVal("exp-rbt12", formState.rbt12_atual ?? "");
    setVal("exp-prolabore", formState.pro_labore_mensal ?? "");
    setVal("exp-contab", formState.custo_contabilidade_mensal);
  } else if (toolId === "conflitos-mei") {
    setChk("conf-clt", formState.possui_emprego_clt);
    setVal("conf-salario-clt", formState.salario_bruto_clt_mensal);
    setVal("conf-tipo-mei", formState.tipo_mei);
    setChk("conf-seguro-desemprego", formState.demitido_sem_justa_causa_ou_pedindo_seguro);
    setChk("conf-mei-faturou", formState.mei_teve_faturamento_recente);
    setChk("conf-bolsa-familia", formState.recebe_bolsa_familia);
    setVal("conf-pessoas", formState.pessoas_na_familia);
    setVal("conf-renda-outras", formState.renda_familiar_outras_fontes_mensal);
    setVal("conf-lucro-mei", formState.lucro_mensal_mei_estimado);
    setChk("conf-socio", formState.socio_titular_outra_empresa);
    setChk("conf-filial", formState.possui_filial);
    setChk("conf-serv-federal", formState.servidor_publico_federal);
    setChk("conf-serv-local", formState.servidor_estadual_ou_municipal);
    setChk("conf-inss-incap", formState.recebe_beneficio_inss_incapacidade_ou_bpc);
    setChk("conf-apos-pens", formState.pensionista_ou_aposentado_idade);
  } else if (toolId === "credito-mei") {
    setVal("cred-porte", formState.porte);
    setVal("cred-faturamento", formState.faturamento_anual_declarado);
    setVal("cred-valor", formState.valor_desejado);
    setVal("cred-prazo", formState.prazo_meses);
    setVal("cred-carencia", formState.carencia_meses);
    setVal("cred-sistema", formState.sistema);
    setChk("cred-mulher", formState.lideranca_feminina_ou_selo_mulher);
    setVal("cred-saldo-pronampe", formState.saldo_devedor_pronampe_ativo);
    setVal("cred-selic", formState.taxa_selic_anual_pct ?? "");
    setVal("cred-mercado", formState.taxa_mercado_mensal_pct ?? "");
    setChk("cred-golpe", formState.pedido_taxa_antecipada_intermediario);
  } else if (toolId === "livro-caixa") {
    renderLivroCaixaGrid(expandLivroCaixaFromShare(formState));
  } else if (toolId === "guia-mei") {
    setVal("guia-operacao", formState.operacao);
    setChk("guia-empregado", formState.possui_empregado);
    setChk("guia-dividas", formState.possui_dividas_das);
    setChk("guia-inscricao", formState.possui_inscricao_municipal_ou_estadual);
    setChk("guia-cobranca-taxa", formState.recebeu_cobranca_taxa_abertura_ou_baixa);
    setVal("guia-valor-taxa", formState.valor_taxa_cobrada_brl);
  } else if (toolId === "segregacao-pgdas") {
    setVal("seg-anexo", formState.anexo);
    setVal("seg-rbt12", formState.rbt12_atual ?? "");
    setVal("seg-normal", formState.receita_tributacao_normal_mensal);
    setVal("seg-monofasico", formState.receita_monofasico_pis_cofins_mensal);
    setVal("seg-icms-st", formState.receita_icms_st_mensal);
    setVal("seg-monofasico-st", formState.receita_monofasico_e_icms_st_mensal);
    setVal("seg-iss-retido", formState.receita_iss_retido_mensal);
    setVal("seg-meses-ret", formState.meses_retroativos_recuperacao);
    setVal("seg-honorarios", formState.taxa_honorarios_recuperacao_pct);
  } else if (toolId === "simples-vs-presumido") {
    setVal("sp-atividade", formState.atividade);
    setVal("sp-fat", formState.faturamento_mensal);
    setVal("sp-rbt12", formState.rbt12_atual ?? "");
    setVal("sp-folha-emp", formState.folha_mensal_empregados);
    setVal("sp-pro-labore", formState.pro_labore_mensal);
    setVal("sp-iss", formState.aliquota_iss_municipal_pct);
    setVal("sp-icms", formState.aliquota_icms_efetiva_pct);
    setVal("sp-rat", formState.aliquota_rat_pct);
    setVal("sp-contab-sn", formState.custo_contabilidade_simples_mensal);
    setVal("sp-contab-lp", formState.custo_contabilidade_presumido_mensal);
  } else if (toolId === "nanoempreendedor") {
    setVal("nano-atividade", formState.atividade);
    setVal("nano-receita", formState.receita_bruta_anual);
    setVal("nano-despesas", formState.despesas_comprovadas_anuais);
    setChk("nano-b2b", formState.precisa_emitir_nf_pj_b2b);
    setChk("nano-reg", formState.profissao_regulamentada_ou_socio_pj);
    setVal("nano-inss-plano", formState.plano_inss_autonomo);
    setVal("nano-anexo-me", formState.anexo_me);
    setVal("nano-contab-me", formState.custo_contabilidade_me_mensal);
    setVal("nano-deps", formState.dependentes_irpf);
  } else if (toolId === "retirada-socios-me") {
    setVal("ret-atividade", formState.atividade);
    setVal("ret-fat", formState.faturamento_mensal);
    setVal("ret-rbt12", formState.rbt12_atual ?? "");
    setVal("ret-desp", formState.despesas_operacionais_mensais);
    setVal("ret-folha-emp", formState.folha_mensal_empregados);
    setVal("ret-pro-labore", formState.pro_labore_total_mensal ?? "");
    setVal("ret-socios", formState.quantidade_socios);
    setVal("ret-cota-principal", formState.participacao_socio_principal_pct ?? "");
    setChk("ret-contab", formState.possui_escrituracao_contabil);
    setVal("ret-periodicidade", formState.periodicidade_distribuicao);
    setVal("ret-deps", formState.dependentes_socio_principal);
    setVal("ret-outras-rendas", formState.outras_rendas_pf_anuais_socio_principal);
    setChk("ret-migrando-mei", formState.migrando_do_mei);
  } else if (toolId === "parcelamento-dividas") {
    setVal("parc-porte", formState.porte);
    setVal("parc-principal", formState.valor_principal_das);
    setVal("parc-dias-atraso", formState.dias_atraso);
    setVal("parc-selic", formState.selic_anual_pct ?? "");
    setChk("parc-pgfn", formState.inscrito_divida_ativa_pgfn);
    setVal("parc-capag", formState.capacidade_pagamento_pgfn);
    setChk("parc-exclusao", formState.recebeu_termo_exclusao);
    setVal("parc-faturamento", formState.faturamento_mensal_atual);
    setVal("parc-atividade", formState.atividade_empresa);
    setVal("parc-folha", formState.folha_mensal_total);
    setVal("parc-aliquota-local", formState.aliquota_iss_ou_icms_pct);
  } else if (toolId === "unit-economics-difal") {
    setVal("ue-porte", formState.porte);
    setVal("ue-preco", formState.preco_venda_unitario);
    setVal("ue-custo-nf", formState.custo_mercadoria_nf_unitario);
    setVal("ue-frete-compra", formState.frete_compra_unitario);
    setVal("ue-embalagem", formState.custo_embalagem_envio_unitario);
    setVal("ue-volume", formState.volume_mensal_estimado);
    setVal("ue-margem-alvo", formState.margem_alvo_pct);
    setVal("ue-das-me", formState.aliquota_das_me_pct);
    setVal("ue-uf-origem", formState.uf_origem);
    setVal("ue-uf-destino", formState.uf_destino);
    setVal("ue-base-difal", formState.base_difal_tipo);
    setChk("ue-importada", formState.mercadoria_importada_4pct);
    setChk("ue-fecp", formState.incluir_fecp_destino ?? true);
    setChk("ue-aplicar-difal", formState.aplicar_difal_no_cmv ?? true);
    renderUeChannelsTable(formState.canais || DEFAULT_CANAIS_VENDA);
  } else if (toolId === "rescisao-equipe") {
    setVal("re-regime", formState.regime_empregador ?? "me_anexo_1_2_3_5");
    setVal("re-salario", formState.salario_mensal_empregado ?? "2200");
    setVal("re-qtd", formState.quantidade_empregados_equipe ?? 2);
    setVal("re-rat", formState.aliquota_rat_anexo4_pct ?? "2.00");
    setVal("re-faturamento", formState.faturamento_mensal_empresa ?? "25000");
    setVal("re-pro-labore", formState.pro_labore_mensal_socios ?? "3000");
    setChk("re-fator-r", formState.atividade_sujeita_fator_r ?? false);
    setVal("re-tipo-deslig", formState.tipo_desligamento ?? "sem_justa_causa");
    setVal("re-meses-total", formState.meses_trabalhados_total ?? 14);
    setVal("re-dias-mes", formState.dias_trabalhados_no_mes_rescisao ?? 15);
    setVal("re-meses-13", formState.meses_13_proporcional_ano ?? 6);
    setVal("re-meses-ferias", formState.meses_ferias_proporcionais ?? 6);
    setChk("re-ferias-venc", formState.possui_ferias_vencidas ?? false);
    setChk("re-aviso-ind", formState.aviso_previo_indenizado ?? true);
    setVal("re-dias-exp", formState.dias_restantes_experiencia ?? 30);
    setVal("re-saldo-fgts", formState.saldo_fgts_informado ?? "");
    setVal("re-abono-dias", formState.dias_abono_pecuniario_ferias ?? 0);
    setVal("re-fracionamento", String(formState.fracionamento_ferias_periodos ?? 1));
  } else if (toolId === "calendario-obrigacoes") {
    setVal("cal-porte", formState.porte_perfil ?? "mei_geral");
    setVal("cal-ano", String(formState.ano_calendario ?? 2027));
    setVal("cal-antecedencia", formState.dias_antecedencia_alerta ?? 3);
    setChk("cal-vespera", formState.incluir_alerta_vespera ?? true);
    setChk("cal-empregado", formState.possui_empregado ?? false);
    setChk("cal-comercio", formState.atividade_comercio_icms ?? false);
    setChk("cal-servicos", formState.atividade_servicos_iss ?? true);
    setChk("cal-ibs-cbs", formState.optante_hibrido_ibs_cbs ?? false);
    setChk("cal-governo", formState.vende_para_governo ?? false);
    setChk("cal-fator-r", formState.sujeito_fator_r ?? false);
    setChk("cal-perdao-lc238", formState.possui_perdao_lc238 ?? false);
  } else if (toolId === "capital-de-giro-split") {
    setVal("cg-regime", formState.regime_tributario ?? "me_simples_hibrido");
    setVal("cg-fase", formState.fase_reforma ?? "vigente_2027_2028");
    setVal("cg-faturamento", formState.faturamento_mensal ?? "40000");
    setVal("cg-margem", formState.margem_bruta_pct ?? "45");
    setVal("cg-despesas", formState.despesas_fixas_mensais ?? "8000");
    setVal("cg-das-pct", formState.aliquota_das_atual_pct ?? "6.00");
    setVal("cg-pix", formState.pct_vendas_pix_avista ?? "40");
    setVal("cg-cartao", formState.pct_vendas_cartao_parcelado ?? "35");
    setVal("cg-boleto", formState.pct_vendas_boleto_prazo ?? "25");
    setVal("cg-pme", formState.pme_dias ?? 30);
    setVal("cg-pmr", formState.pmr_dias ?? 35);
    setVal("cg-pmp", formState.pmp_dias ?? 25);
    setVal("cg-insumos", formState.pct_insumos_com_credito ?? "70");
    setVal("cg-prazo-cred", formState.prazo_compensacao_credito_dias ?? 15);
    setVal("cg-caixa", formState.caixa_atual_disponivel ?? "15000");
    setVal("cg-iva-custom", formState.aliquota_iva_personalizada_pct ?? "");
  } else if (toolId === "validador-xml") {
    const tipo = formState.tipo_documento ?? "nfe";
    setVal("xml-tipo", tipo);
    setVal("xml-regime", formState.regime_emitente ?? "mei_das_fixo");
    setVal("xml-destinatario", formState.tipo_destinatario ?? "pj_b2b");
    setVal("xml-ano", formState.ano_competencia ?? 2027);
    setVal("xml-crt", formState.crt_informado ?? (tipo === "nfse_nacional" ? "" : "4"));
    setVal("xml-op-simp-nac", formState.op_simp_nac ?? "");
    setVal("xml-valor-total", formState.valor_total_documento ?? "");
    setVal("xml-ctribnac", formState.c_trib_nac ?? "");
    setVal("xml-nbs", formState.nbs ?? "");
    setChk("xml-iss-retido", formState.iss_retido ?? false);
    setChk("xml-exportacao", formState.exportacao_servico ?? false);
    setChk("xml-bloco-ibs", formState.possui_bloco_ibs_cbs ?? false);
    setVal("xml-cst-ibs", formState.cst_ibs_cbs ?? "");
    setVal("xml-cclass-trib", formState.cclass_trib ?? "");
    const rawItems = Array.isArray(formState.itens) ? formState.itens : [];
    const first = rawItems[0] ?? {};
    setVal("xml-item-ncm", first.ncm ?? "");
    setVal("xml-item-cfop", first.cfop ?? "5102");
    setVal("xml-item-csosn", first.csosn ?? "");
    setVal("xml-item-cst-icms", first.cst_icms ?? "");
    setVal("xml-item-cst-pis", first.cst_pis_cofins ?? "");
    setChk("xml-item-st", first.possui_icms_st ?? false);
    const noteEl = document.getElementById("xml-multi-item-note");
    if (rawItems.length > 1) {
      XML_LOADED_ITEMS = rawItems.slice(0, 50);
      if (noteEl) {
        noteEl.textContent =
          `${XML_LOADED_ITEMS.length} itens <det> carregados do XML em memória (sem PII). ` +
          "Editar os campos 'Item 1' substitui a lista por um item manual.";
        noteEl.hidden = false;
      }
    } else {
      XML_LOADED_ITEMS = null;
      if (noteEl) noteEl.hidden = true;
    }
  } else if (toolId === "raio-x") {
    setVal("rx-enquadramento", formState.enquadramento ?? "mei_geral");
    setVal("rx-atividade", formState.atividade_principal ?? "servicos_anexo_3");
    setVal("rx-cnae", formState.consulta_cnae_ou_ocupacao ?? "");
    setVal("rx-fat-12m", formState.faturamento_12m ?? "90000");
    setVal("rx-meses-ativo", formState.meses_atividade_no_ano ?? 12);
    setVal("rx-meses-dec", formState.meses_decorridos ?? 12);
    setChk("rx-ano-abertura", formState.ano_abertura ?? false);
    setVal("rx-compras", formState.compras_mercadorias_ano ?? "0");
    setVal("rx-despesas", formState.despesas_operacionais_anuais ?? "12000");
    setVal("rx-empregados", formState.quantidade_empregados ?? 0);
    setVal("rx-folha-emp", formState.folha_empregados_mensal ?? "0");
    setVal("rx-pro-labore", formState.pro_labore_mensal ?? "0");
    setChk("rx-escrituracao", formState.possui_escrituracao_contabil ?? false);
    setVal("rx-b2b-pct", formState.pct_vendas_b2b ?? "50");
    setVal("rx-st-mono-pct", formState.pct_receita_st_monofasico_ou_iss_retido ?? "0");
    setChk("rx-clt", formState.possui_emprego_clt ?? false);
    setVal("rx-salario-clt", formState.salario_bruto_clt_mensal ?? "0");
    setChk("rx-seguro-desemp", formState.demitido_sem_justa_causa_ou_pedindo_seguro ?? false);
    setChk("rx-bolsa-familia", formState.recebe_bolsa_familia ?? false);
    setChk("rx-impedimento", formState.socio_outra_empresa_ou_servidor_federal ?? false);
    setVal("rx-meses-perdoados", formState.meses_das_atrasados_ou_perdoados_lc238 ?? 0);
    setVal("rx-divida-das", formState.valor_divida_das_atraso ?? "0");
    setChk("rx-termo-exclusao", formState.recebeu_termo_exclusao ?? false);
    setChk("rx-exporta", formState.exporta_servicos ?? false);
    setChk("rx-governo", formState.vende_para_governo ?? false);
    setVal("rx-contrib-inss", formState.contribuicoes_inss_em_dia_total ?? 24);
    setVal("rx-meses-sem-inss", formState.meses_sem_contribuir_recentes ?? 0);
    setVal("rx-dependentes", formState.dependentes_irpf ?? 0);
  }
  switchTool(toolId);
}

function renderAlertsAndFooter(res) {
  const alertsHtml = (res.alertas ?? [])
    .map((a) => {
      const cls =
        a.includes("CRÍTICO") || a.includes("GOLPE") || a.includes("ARMADILHA") || a.includes("DESENQUADRAMENTO")
          ? "red"
          : a.includes("provisór") || a.includes("18-B") || a.includes("Atenção")
            ? "amber"
            : "blue";
      return `<div class="alert-box ${cls}">${esc(a)}</div>`;
    })
    .join("");

  const passosHtml =
    res.passos_praticos && res.passos_praticos.length
      ? `<h3 style="margin:1rem 0 0.35rem;font-size:0.96rem;">Passos práticos oficiais</h3>
         <ul class="cite-list">${res.passos_praticos
           .map(
             (p) =>
               `<li><strong>${esc(p.canal)}:</strong> ${esc(p.acao)}${
                 safeHttpsUrl(p.url_oficial)
                   ? ` — <a href="${esc(safeHttpsUrl(p.url_oficial))}" target="_blank" rel="noopener">Acessar portal ↗</a>`
                   : ""
               }</li>`,
           )
           .join("")}</ul>`
      : "";

  const citesHtml =
    res.fundamento_legal && res.fundamento_legal.length
      ? `<h3 style="margin:0.9rem 0 0.35rem;font-size:0.92rem;">Base legal</h3>
         <ul class="cite-list">${res.fundamento_legal
           .map(
             (c) =>
               `<li><strong>${esc(c.norma)} (${esc(c.dispositivo)}):</strong> ${esc(c.resumo ?? "")}</li>`,
           )
           .join("")}</ul>`
      : "";

  return `${alertsHtml}${passosHtml}${citesHtml}<p class="legal-disclaimer">${esc(res.aviso_legal)}</p>`;
}

function inferCategoryFromCnaeItem(item) {
  if (item.tabela === "tabela_b") {
    if (item.icms && item.iss) return "caminhoneiro_ambos";
    return item.icms ? "caminhoneiro_icms" : "caminhoneiro_iss";
  }
  if (item.icms && item.iss) return "comercio_e_servicos";
  if (item.icms) return "comercio_industria";
  if (item.iss) return "servicos";
  return "sem_icms_iss";
}

function renderCnaeResults(res) {
  const vedadasHtml = res.vedadas_relacionadas.length
    ? res.vedadas_relacionadas
        .map(
          (v) => `<div class="alert-box red">
            <strong>Atividade vedada ao MEI: ${esc(v.termo)}</strong><br/>
            <span>${esc(v.motivo_vedacao)}</span><br/>
            <em>Alternativa legal: ${esc(v.alternativa_legal)}</em>
          </div>`,
        )
        .join("")
    : "";

  const itemsHtml = res.resultados
    .map((item, idx) => {
      const cat = inferCategoryFromCnaeItem(item);
      return `<div class="cnae-item">
        <div class="cnae-item-head">
          <strong>${esc(item.ocupacao)}</strong>
          <span class="cnae-code">CNAE ${esc(item.cnae)}</span>
        </div>
        <div style="font-size:0.83rem;color:var(--ink-secondary);margin:0.2rem 0 0.45rem;">
          ${esc(item.descricao_cnae)}
        </div>
        <div class="badges-row">
          <span class="badge ${item.tabela === "tabela_b" ? "badge-amber" : "badge-green"}">
            ${item.tabela === "tabela_b" ? "Tabela B (Caminhoneiro)" : "Tabela A (MEI Geral)"}
          </span>
          <span class="badge">DAS: ${money(item.das_mensal_estimado)}/mês</span>
          <span class="badge">Teto: ${money(item.teto_anual_aplicavel)}/ano</span>
          <span class="badge">ISS: ${item.iss ? "Sim" : "Não"} | ICMS: ${item.icms ? "Sim" : "Não"}</span>
          ${item.art_18b_inss_20 ? '<span class="badge badge-amber">Art. 18-B: 20% INSS Tomador</span>' : ""}
          ${
            item.alvara_atencao === "verificar_vigilancia_bombeiros"
              ? '<span class="badge badge-blue">Verificar Vigilância/Bombeiros</span>'
              : '<span class="badge badge-green">Baixo Risco Provável</span>'
          }
          <button type="button" class="btn btn-sm no-print" data-use-cat="${esc(cat)}" data-index="${idx}">
            Simular no Termômetro →
          </button>
          <button type="button" class="btn btn-sm no-print" data-cnae-pncp="${esc(item.cnae)}">
            Editais PNCP p/ este CNAE →
          </button>
        </div>
      </div>`;
    })
    .join("");

  return `
    <h2 class="card-title">Resultados no Anexo XI Oficial (${res.total_encontrados} encontrados de ${res.total_catalogo_oficial})</h2>
    ${vedadasHtml}
    <div class="cnae-list">${itemsHtml || "<p>Nenhuma ocupação permitida encontrada para essa busca.</p>"}</div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderDesenquadramentoResults(res) {
  const pctNum = Math.min(130, Number(res.percentual_limite_atingido));
  const fillCls = res.status === "desenquadramento_retroativo" ? "red" : res.status === "excesso_ate_20_porcento" ? "amber" : "";
  const compPct = res.percentual_compras_sobre_receita !== null ? Number(res.percentual_compras_sobre_receita) : 0;
  const comp = res.comparativo_mei_vs_me;

  const statusLabel = {
    regular: "Regular dentro do teto",
    excesso_ate_20_porcento: "Excesso até 20% (DAS complementar)",
    desenquadramento_retroativo: "Acima de 120% — Desenquadramento retroativo",
  }[res.status];

  return `
    <h2 class="card-title">Diagnóstico de Faturamento, 80% de Compras &amp; MEI → ME</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Status</span><span class="metric-val">${esc(statusLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Teto proporcional</span><span class="metric-val">${money(res.limite_proporcional_ano)}</span></div>
      <div class="metric-box"><span class="metric-label">Tolerância 20%</span><span class="metric-val">${money(res.limite_tolerancia_20)}</span></div>
      <div class="metric-box"><span class="metric-label">Uso do teto</span><span class="metric-val">${esc(res.percentual_limite_atingido)}%</span></div>
      <div class="metric-box"><span class="metric-label">DAS do excesso</span><span class="metric-val">${money(res.das_excesso_estimado)}</span></div>
      <div class="metric-box"><span class="metric-label">Estouro 100% / 120%</span><span class="metric-val">${res.mes_previsto_estouro_100 ? `Mês ${res.mes_previsto_estouro_100}` : "Não"} / ${res.mes_previsto_estouro_120 ? `Mês ${res.mes_previsto_estouro_120}` : "Não"}</span></div>
    </div>

    <div class="gauge-wrap">
      <div class="gauge-head">
        <span>Termômetro do Teto Anual (100% em ${money(res.limite_proporcional_ano)} | 120% em ${money(res.limite_tolerancia_20)})</span>
        <span>${esc(res.percentual_limite_atingido)}%</span>
      </div>
      <div class="gauge-track"><div class="gauge-fill ${fillCls}" style="width:${Math.min(100, (pctNum / 120) * 100).toFixed(1)}%"></div></div>
    </div>

    <div class="gauge-wrap">
      <div class="gauge-head">
        <span>Regra dos 80% de Compras / Faturamento (art. 105, III)</span>
        <span>${res.percentual_compras_sobre_receita !== null ? `${esc(res.percentual_compras_sobre_receita)}%` : "Sem receita"}</span>
      </div>
      <div class="gauge-track"><div class="gauge-fill ${res.trava_80_compras_violada ? "red" : ""}" style="width:${Math.min(100, compPct).toFixed(1)}%"></div></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Anual: Permanecer MEI vs. Migrar para ME (${esc(comp.anexo_simples_efetivo)} — ${esc(comp.aliquota_efetiva_simples_pct)}%)</h3>
    <table class="data-table">
      <thead><tr><th>Indicador (base ${money(comp.base_faturamento_anual)})</th><th>Como MEI</th><th>Como ME (Simples)</th></tr></thead>
      <tbody>
        <tr><td>DAS / Impostos diretos</td><td class="mono">${money(comp.custo_tributario_total_mei)}</td><td class="mono">${money(comp.das_simples_anual_me)}</td></tr>
        <tr><td>INSS 11% s/ Pró-labore (${money(comp.pro_labore_anual_me)})</td><td class="mono">Incluso no DAS</td><td class="mono">${money(comp.inss_pro_labore_anual_me)}</td></tr>
        <tr><td>Contabilidade anual</td><td class="mono">R$ 0,00</td><td class="mono">${money(comp.contabilidade_anual_me)}</td></tr>
        <tr><td><strong>Lucro Líquido Estimado</strong></td><td class="mono"><strong>${money(comp.lucro_liquido_estimado_mei)}</strong></td><td class="mono"><strong>${money(comp.lucro_liquido_estimado_me)}</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderPerdaoResults(res) {
  const golpeBanner = res.alerta_golpe
    ? `<div class="alert-box ${res.risco_golpe === "golpe_provavel" ? "red" : "amber"}">${esc(res.alerta_golpe)}</div>`
    : "";
  const cronoRows = res.cronograma_6_meses_2027
    .map(
      (c) => `<tr>
        <td>${esc(c.competencia)}</td>
        <td class="mono">${esc(c.data_vencimento)}</td>
        <td>${c.obrigatorio ? '<span class="badge badge-red">Obrigatório em dia</span>' : '<span class="badge">Dispensado (baixado/ME)</span>'}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Análise do Perdão Federal (LC 238/2026 art. 5º)</h2>
    ${golpeBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Elegibilidade</span><span class="metric-val">${res.elegivel_remissao ? "Elegível" : "Inelegível"}</span></div>
      <div class="metric-box"><span class="metric-label">INSS perdoado estimado</span><span class="metric-val">${money(res.valor_estimado_perdoado)}</span></div>
      <div class="metric-box"><span class="metric-label">ICMS/ISS residual</span><span class="metric-val">${money(res.valor_residual_icms_iss_nao_perdoado)}</span></div>
      <div class="metric-box"><span class="metric-label">Fora do perdão</span><span class="metric-val">${money(res.valor_fora_do_perdao)}</span></div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-top:0.5rem;">
      <h3 style="margin:0;font-size:0.96rem;">Cronograma Crítico: 6 DAS de 2027 (art. 5º, § 4º)</h3>
      <button type="button" class="btn btn-sm no-print" id="btn-perdao-ics">Baixar Lembretes 2027 (.ics)</button>
    </div>
    <table class="data-table">
      <thead><tr><th>Competência</th><th>Vencimento Oficial</th><th>Condição</th></tr></thead>
      <tbody>${cronoRows}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderFuncionarioResults(res) {
  return `
    <h2 class="card-title">Custo de Folha e Conformidade (art. 18-C)</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Empregados / Teto</span><span class="metric-val">${res.quantidade_empregados} / ${res.limite_empregados_vigente}</span></div>
      <div class="metric-box"><span class="metric-label">Caixa mensal total</span><span class="metric-val">${money(res.desembolso_mensal_caixa_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Custo real c/ provisões</span><span class="metric-val">${money(res.custo_real_mensal_total)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Custo anual total</span><span class="metric-val">${money(res.custo_real_anual_total)}</span></div>
    </div>
    <table class="data-table">
      <thead><tr><th>Rubrica (por empregado)</th><th>Valor Mensal</th></tr></thead>
      <tbody>
        <tr><td>Salário base (teto legal: ${money(res.teto_salarial_permitido)})</td><td class="mono">${money(res.salario_base_por_empregado)}</td></tr>
        <tr><td>INSS patronal MEI (3%)</td><td class="mono">${money(res.inss_patronal_unitario)}</td></tr>
        <tr><td>FGTS (8%)</td><td class="mono">${money(res.fgts_unitario)}</td></tr>
        <tr><td>Vale-transporte custeado pelo MEI (desconto máx. 6% = ${money(res.vt_desconto_empregado_unitario)})</td><td class="mono">${money(res.vt_custo_empregador_unitario)}</td></tr>
        <tr><td><strong>Desembolso mensal em caixa (1 empregado)</strong></td><td class="mono"><strong>${money(res.desembolso_mensal_caixa_unitario)}</strong></td></tr>
        <tr><td>Provisão mensal 13º + encargos (1/12)</td><td class="mono">${money(res.provisao_13_mensal_unitario)}</td></tr>
        <tr><td>Provisão mensal 1/3 férias + encargos (1/36)</td><td class="mono">${money(res.provisao_terco_ferias_mensal_unitario)}</td></tr>
        <tr><td>Provisão mensal multa 40% FGTS</td><td class="mono">${money(res.provisao_multa_fgts_mensal_unitario)}</td></tr>
        <tr><td><strong>Custo real mensal (1 empregado)</strong></td><td class="mono"><strong>${money(res.custo_real_mensal_unitario)}</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderPrecoNfseResults(res) {
  const pfList = res.opcoes_pf_2027.length
    ? `<div class="alert-box blue"><strong>Opções simplificadas para Pessoa Física (CGSN 195/196):</strong><ul>${res.opcoes_pf_2027
        .map((o) => `<li>${esc(o)}</li>`)
        .join("")}</ul></div>`
    : "";

  return `
    <h2 class="card-title">Precificação, Equilíbrio &amp; Emissão Fiscal</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Preço sugerido</span><span class="metric-val">${res.viavel ? money(res.preco_venda_sugerido) : "Inviável"}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro líquido / unidade</span><span class="metric-val">${money(res.lucro_liquido_unitario)}</span></div>
      <div class="metric-box"><span class="metric-label">Ponto de equilíbrio</span><span class="metric-val">${res.ponto_equilibrio_unidades !== null ? `${res.ponto_equilibrio_unidades} un./mês` : "—"}</span></div>
      <div class="metric-box"><span class="metric-label">Receita anual proj.</span><span class="metric-val">${money(res.receita_anual_projetada)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS mensal MEI</span><span class="metric-val">${money(res.das_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">NF obrigatória?</span><span class="metric-val">${res.emissao_nf_obrigatoria ? "Sim" : "Dispensada (PF 2026)"}</span></div>
    </div>
    <p style="font-size:0.86rem;"><strong>Documento indicado:</strong> ${esc(res.documento_fiscal_indicado)}${safeHttpsUrl(res.portal_emissao_url) ? ` — <a href="${esc(safeHttpsUrl(res.portal_emissao_url))}" target="_blank" rel="noopener">Abrir portal ↗</a>` : ""}</p>
    ${pfList}
    ${
      Number(res.multa_maed_cheia) > 0
        ? `<div class="alert-box amber"><strong>Multa MAED estimada:</strong> ${money(res.multa_maed_cheia)} cheia | <strong>${money(res.multa_maed_espontanea)} à vista (-50%)</strong> até o vencimento (DARF 1506).</div>`
        : ""
    }
    <div class="relatorio-mensal-print">
      <strong>Modelo Local Zero-PII — Relatório Mensal de Receitas Brutas (Res. CGSN 140 art. 106)</strong>
      <div style="font-size:0.78rem;color:var(--ink-muted);margin-bottom:0.4rem;">Preencha após imprimir (CNPJ / Nome / Mês mantidos apenas no papel):</div>
      <table class="data-table">
        <tbody>
          <tr><td>Revenda / Comércio com NF: ______________</td><td>Sem NF (PF): ______________</td></tr>
          <tr><td>Indústria com NF: ______________</td><td>Sem NF (PF): ______________</td></tr>
          <tr><td>Serviços com NF: ______________</td><td>Sem NF (PF): ______________</td></tr>
        </tbody>
      </table>
      <button type="button" id="btn-preco-open-lc" class="btn btn-sm no-print" style="margin-top:0.5rem;">Abrir Livro-Caixa Interativo de 12 Meses (Ferramenta 14) →</button>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderComprasPublicasResults(res) {
  const chkRows = res.checklist_habilitacao
    .map(
      (c) => `<tr>
        <td>${esc(c.item)}${safeHttpsUrl(c.url_oficial) ? ` (<a href="${esc(safeHttpsUrl(c.url_oficial))}" target="_blank" rel="noopener">Portal ↗</a>)` : ""}</td>
        <td>${esc(c.orgao_sistema)}</td>
        <td><span class="badge ${c.obrigatoriedade === "obrigatorio" ? "badge-blue" : "badge-green"}">${esc(c.obrigatoriedade)}</span></td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Enquadramento em Compras Públicas</h2>
    <div class="alert-box green"><strong>Rota recomendada:</strong> ${esc(res.rota_recomendada)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Contrata+Brasil</span><span class="metric-val">${res.elegivel_contratamais_brasil ? "Elegível" : "Acima / ME-EPP"}</span></div>
      <div class="metric-box"><span class="metric-label">Excl. MEI (art. 48 IV)</span><span class="metric-val">${res.enquadra_exclusivo_mei_art48_iv ? "Sim" : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">Excl. ME/EPP (art. 48 I)</span><span class="metric-val">${res.enquadra_exclusivo_me_epp_art48_i ? "Sim" : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">Empate ficto</span><span class="metric-val">${esc(res.margem_empate_ficto_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Comparativo Art. 18-B</span><span class="metric-val">${money(res.valor_comparativo_orgao)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto teto MEI</span><span class="metric-val">${esc(res.impacto_teto_mei)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Checklist de Habilitação (SICAF / PNCP)</h3>
    <table class="data-table">
      <thead><tr><th>Documento / Sistema</th><th>Órgão</th><th>Exigência</th></tr></thead>
      <tbody>${chkRows}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderIrpfMeiResults(res) {
  const obrigBanner = res.obrigado_declarar_irpf
    ? `<div class="alert-box amber"><strong>DIRPF obrigatória no CPF:</strong> ${res.motivos_obrigatoriedade.map(esc).join(" ")}</div>`
    : `<div class="alert-box green"><strong>Dispensado da DIRPF pelos limites de renda anuais</strong> (mantenha apenas a entrega obrigatória da DASN-SIMEI do CNPJ até 31/05).</div>`;

  return `
    <h2 class="card-title">MEI no IRPF (Lucro Isento vs. Tributável)</h2>
    ${obrigBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Lucro líquido MEI</span><span class="metric-val">${money(res.lucro_liquido_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela isenta (${esc(res.percentual_presuncao_isenta_pct)}%)</span><span class="metric-val">${money(res.parcela_isenta_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela tributável MEI</span><span class="metric-val">${money(res.parcela_tributavel_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Redução Lei 15.270</span><span class="metric-val">${money(res.reducao_lei_15270)}</span></div>
      <div class="metric-box"><span class="metric-label">IRPF anual devido</span><span class="metric-val">${money(res.irpf_anual_devido)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia c/ contabilidade</span><span class="metric-val">${money(res.economia_escrituracao_contabil)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Detalhamento do Ajuste Anual &amp; Contabilidade</h3>
    <table class="data-table">
      <tbody>
        <tr><td>Total de rendimentos tributáveis no CPF</td><td class="mono">${money(res.total_rendimentos_tributaveis)}</td></tr>
        <tr><td>Melhor modelo de declaração / dedução</td><td>${esc(res.melhor_modelo_declaracao)} (${money(res.deducao_aplicada)})</td></tr>
        <tr><td>Base de cálculo IRPF → Imposto tabela</td><td class="mono">${money(res.base_calculo_irpf)} → ${money(res.imposto_tabela_progressiva)}</td></tr>
        <tr><td>IRPF sem contabilidade formal vs. com escrituração</td><td class="mono">${money(res.irpf_sem_escrituracao_contabil)} vs. ${money(res.irpf_com_escrituracao_contabil)}</td></tr>
        <tr><td>Alíquota efetiva IRPF / Escrituração compensa?</td><td class="mono">${esc(res.aliquota_efetiva_irpf_pct)}% | ${res.escrituracao_contabil_compensa ? "Sim (compensa)" : "Não / Indiferente"}</td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderFatorRResults(res) {
  const cv = res.cenario_anexo_v;
  const ciii = res.cenario_anexo_iii_otimo;
  const recBanner = res.fator_r_compensa
    ? `<div class="alert-box green"><strong>Anexo III com Fator R >= 28% compensa!</strong> Pró-labore ótimo de <strong>${money(res.pro_labore_otimo_mensal)}/mês</strong> gera economia líquida de <strong>${money(res.economia_mensal_fator_r)}/mês</strong> (<strong>${money(res.economia_anual_fator_r)}/ano</strong>) frente ao Anexo V.</div>`
    : `<div class="alert-box amber"><strong>Manter Anexo V é mais econômico nesta faixa:</strong> o aumento de pró-labore necessário eleva INSS/IRRF acima da redução do DAS (diferença de ${money(res.diferenca_carga_mensal_iii_menos_v)}/mês).</div>`;

  return `
    <h2 class="card-title">Otimizador Fator R &amp; Pró-Labore (ME — Anexo V → III)</h2>
    ${recBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pró-labore ótimo/mês</span><span class="metric-val">${money(res.pro_labore_otimo_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia mensal</span><span class="metric-val">${money(res.economia_mensal_fator_r)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia anual</span><span class="metric-val">${money(res.economia_anual_fator_r)}</span></div>
      <div class="metric-box"><span class="metric-label">Fator R atual (FS12)</span><span class="metric-val">${esc(res.fator_r_atual_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Gap na folha 12m</span><span class="metric-val">${money(res.gap_folha_12m)}</span></div>
      <div class="metric-box"><span class="metric-label">IRRF no pró-labore ótimo</span><span class="metric-val">${money(ciii.irrf_mensal)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Mensal: Anexo V vs. Anexo III (Otimizado)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Rubrica mensal</th>
          <th>Anexo V (sem Fator R)</th>
          <th>Anexo III (Fator R ≥ 28%)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Alíquota nominal → efetiva Simples</td><td class="mono">${esc(cv.aliquota_nominal_pct)}% → ${esc(cv.aliquota_efetiva_simples_pct)}%</td><td class="mono">${esc(ciii.aliquota_nominal_pct)}% → ${esc(ciii.aliquota_efetiva_simples_pct)}%</td></tr>
        <tr><td>DAS mensal (PGDAS-D)</td><td class="mono">${money(cv.das_mensal)}</td><td class="mono">${money(ciii.das_mensal)}</td></tr>
        <tr><td>Pró-labore do sócio</td><td class="mono">${money(cv.pro_labore_mensal)}</td><td class="mono">${money(ciii.pro_labore_mensal)}</td></tr>
        <tr><td>INSS sobre pró-labore (11% até o teto)</td><td class="mono">${money(cv.inss_pro_labore_mensal)}</td><td class="mono">${money(ciii.inss_pro_labore_mensal)}</td></tr>
        <tr><td>IRRF tabela → Redução Lei 15.270 → IRRF</td><td class="mono">${money(cv.imposto_irrf_tabela_mensal)} − ${money(cv.reducao_irrf_lei_15270)} = ${money(cv.irrf_mensal)}</td><td class="mono">${money(ciii.imposto_irrf_tabela_mensal)} − ${money(ciii.reducao_irrf_lei_15270)} = ${money(ciii.irrf_mensal)}</td></tr>
        <tr><td><strong>Carga tributária total mensal</strong></td><td class="mono"><strong>${money(cv.carga_tributaria_total_mensal)}</strong> (${esc(cv.aliquota_carga_total_efetiva_pct)}%)</td><td class="mono"><strong>${money(ciii.carga_tributaria_total_mensal)}</strong> (${esc(ciii.aliquota_carga_total_efetiva_pct)}%)</td></tr>
        <tr><td>Carga total anual (×12)</td><td class="mono">${money(cv.carga_tributaria_total_anual)}</td><td class="mono">${money(ciii.carga_tributaria_total_anual)}</td></tr>
        <tr><td>Líquido disponível ao sócio (salário + lucro)</td><td class="mono">${money(cv.liquido_disponivel_socio_mensal)}</td><td class="mono">${money(ciii.liquido_disponivel_socio_mensal)}</td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderPrevidenciaMeiResults(res) {
  const qsMap = {
    ativo_em_dia: ["green", "Qualidade de segurado ATIVA (contribuições em dia)"],
    periodo_de_graca: [
      "amber",
      `Em PERÍODO DE GRAÇA (restam ${res.meses_restantes_periodo_graca} de ${res.periodo_graca_max_meses} meses)`,
    ],
    perda_qualidade_segurado: [
      "red",
      "QUALIDADE DE SEGURADO PERDIDA (auxílios e pensão bloqueados até cumprir metade da carência em dia)",
    ],
    sem_contribuicoes_validas: ["red", "Sem contribuições válidas informadas"],
  };
  const [qsCls, qsText] = qsMap[res.status_qualidade_segurado] || ["blue", res.status_qualidade_segurado];

  const statusBadgeMap = {
    elegivel: '<span class="badge badge-green">Elegível</span>',
    em_carencia: '<span class="badge badge-amber">Em carência</span>',
    sem_qualidade_segurado: '<span class="badge badge-red">Sem qualidade</span>',
    requer_idade_e_ou_carencia: '<span class="badge badge-blue">Idade/Carência</span>',
    requer_complementacao_gps_1910: '<span class="badge badge-amber">Requer GPS 1910</span>',
  };

  const rowsHtml = (res.beneficios ?? [])
    .map(
      (b) => `
      <tr>
        <td><strong>${esc(b.nome)}</strong><div style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.15rem;">${esc(b.observacao)}</div></td>
        <td class="mono">${b.carencia_exigida_meses}m (faltam ${b.meses_faltantes_carencia}m)</td>
        <td>${statusBadgeMap[b.status] || esc(b.status)}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Previdência do MEI, Carências &amp; Complementação GPS ${esc(res.codigo_gps_complementacao)}</h2>
    <div class="alert-box ${qsCls}"><strong>Qualidade de Segurado:</strong> ${esc(qsText)}.</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">INSS no DAS (${esc(res.aliquota_das_inss_pct)}%)</span><span class="metric-val">${money(res.inss_das_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">GPS ${esc(res.codigo_gps_complementacao)} (+${esc(res.aliquota_gps_complementacao_pct)}%)</span><span class="metric-val">${money(res.gps_1910_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Total mensal (20% SM)</span><span class="metric-val">${money(res.inss_total_mensal_com_complementacao)}</span></div>
      <div class="metric-box"><span class="metric-label">GPS acumulada (${res.meses_a_complementar_gps_1910}m)</span><span class="metric-val">${money(res.gps_1910_total_principal_estimado)}</span></div>
      <div class="metric-box"><span class="metric-label">Base benefício MEI</span><span class="metric-val">${money(res.valor_beneficio_base_somente_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Aposentadoria por idade</span><span class="metric-val">${res.idade_minima_aposentadoria}a / ${res.carencia_aposentadoria_idade_meses}m</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Matriz de Benefícios &amp; Carências INSS</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Benefício</th>
          <th>Carência / Faltante</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderReformaTributariaResults(res) {
  const cu = res.cenario_unificado_das;
  const ch = res.cenario_hibrido_fora_das;
  const recMap = {
    simples_hibrido_fora_das: [
      "green",
      `Regime Híbrido (por fora do DAS) É MAIS ECONÔMICO diretamente: gera economia própria de ${money(toCents(cu.custo_total_empresa_mensal) - toCents(ch.custo_total_empresa_mensal))}/mês e transfere ${money(res.credito_extra_b2b_hibrido_mensal)}/mês de crédito extra aos clientes B2B.`,
    ],
    avaliar_renegociacao_b2b: [
      "blue",
      `Avaliar Regime Híbrido c/ Renegociação B2B: seu custo sobe ${money(res.diferenca_custo_empresa_mensal_hibrido_menos_unificado)}/mês, mas o cliente PJ ganha ${money(res.credito_extra_b2b_hibrido_mensal)}/mês de crédito extra (saldo competitivo positivo de +${money(res.saldo_competitivo_b2b_mensal)}/mês).`,
    ],
    simples_unificado_das: [
      "amber",
      `Permanecer no Simples Unificado (Dentro do DAS): menor carga tributária total (${money(cu.custo_total_empresa_mensal)}/mês vs. ${money(ch.custo_total_empresa_mensal)}/mês no Híbrido) e menos custo acessório contábil.`,
    ],
  };
  const [recCls, recText] = recMap[res.regime_recomendado] || ["blue", res.regime_recomendado];

  return `
    <h2 class="card-title">Reforma Tributária ME: Unificado (DAS) vs. Híbrido (IBS/CBS)</h2>
    <div class="alert-box ${recCls}"><strong>Recomendação:</strong> ${esc(recText)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">DAS cheio / Fração subst.</span><span class="metric-val">${esc(res.aliquota_efetiva_das_cheio_pct)}% (${esc(res.fracao_das_substituida_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">IVA externo (IBS+CBS)</span><span class="metric-val">${esc(res.aliquota_iva_externa_utilizada_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Diferença custo ME</span><span class="metric-val">${money(res.diferenca_custo_empresa_mensal_hibrido_menos_unificado)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Crédito extra p/ B2B</span><span class="metric-val">${money(res.credito_extra_b2b_hibrido_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Saldo competitivo B2B</span><span class="metric-val">${money(res.saldo_competitivo_b2b_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Saldo competitivo anual</span><span class="metric-val">${money(res.saldo_competitivo_b2b_anual)}/ano</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Mensal Lado a Lado (Faturamento ${money(res.faturamento_mensal)})</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Indicador mensal</th>
          <th>Unificado (Dentro do DAS)</th>
          <th>Híbrido (IBS/CBS por fora)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>DAS mensal devido (PGDAS-D)</td><td class="mono">${money(cu.das_mensal)}</td><td class="mono">${money(ch.das_mensal)}</td></tr>
        <tr><td>IBS/CBS débito s/ vendas (${esc(res.aliquota_iva_externa_utilizada_pct)}%)</td><td class="mono">Incluso no DAS</td><td class="mono">${money(ch.ibs_cbs_debito_mensal)}</td></tr>
        <tr><td>(-) Crédito IBS/CBS s/ insumos (${money(res.base_insumos_com_credito_mensal)})</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.ibs_cbs_credito_insumos_mensal)}</td></tr>
        <tr><td>IBS/CBS líquido a recolher por fora</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.ibs_cbs_liquido_mensal)}</td></tr>
        <tr><td>Custo contábil/ERP extra</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.custo_contabilidade_extra_mensal)}</td></tr>
        <tr><td><strong>Custo tributário + acessório total/mês</strong></td><td class="mono"><strong>${money(cu.custo_total_empresa_mensal)}</strong> (${esc(cu.carga_efetiva_empresa_pct)}%)</td><td class="mono"><strong>${money(ch.custo_total_empresa_mensal)}</strong> (${esc(ch.carga_efetiva_empresa_pct)}%)</td></tr>
        <tr><td>Custo anual (×12)</td><td class="mono">${money(cu.custo_total_empresa_anual)}</td><td class="mono">${money(ch.custo_total_empresa_anual)}</td></tr>
        <tr><td>Crédito transferido ao cliente B2B (${money(res.receita_b2b_mensal)})</td><td class="mono">${money(cu.credito_gerado_cliente_b2b_mensal)} (${esc(cu.aliquota_credito_transferido_b2b_pct)}%)</td><td class="mono">${money(ch.credito_gerado_cliente_b2b_mensal)} (${esc(ch.aliquota_credito_transferido_b2b_pct)}%)</td></tr>
        <tr><td>Custo líquido efetivo para o cliente B2B</td><td class="mono">${money(cu.custo_liquido_cliente_b2b_mensal)}</td><td class="mono">${money(ch.custo_liquido_cliente_b2b_mensal)}</td></tr>
      </tbody>
    </table>
    <div class="alert-box blue">
      <strong>Janelas semestrais de opção (Res. CGSN nº 190/2026 art. 40-D):</strong><br/>
      • 1º Semestre: ${esc(res.janela_opcao_1_semestre)}<br/>
      • 2º Semestre: ${esc(res.janela_opcao_2_semestre)}
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderExportacaoServicosResults(res) {
  const porteLabel = {
    mei: "MEI (DAS fixo)",
    me_anexo_3: "Microempresa - Anexo III (Fator R >= 28%)",
    me_anexo_5: "Microempresa - Anexo V",
  }[res.porte] || res.porte;

  let verdictCls = "green";
  let verdictMsg = `Líquido estimado no bolso de ${money(res.valor_liquido_mensal_brl)}/mês (${money(res.valor_liquido_anual_brl)}/ano), com DAS de exportação de ${esc(res.aliquota_efetiva_exportacao_pct)}% e carga total combinada de ${esc(res.carga_total_combinada_pct)}%.`;
  if (res.porte === "mei" && res.ocupacao_vedada_mei) {
    verdictCls = "red";
    verdictMsg = `Atividade vedada ao MEI pelo Anexo XI! Mesmo com liquidez mensal simulada de ${money(res.valor_liquido_mensal_brl)}, migre para ME (SLU/LTDA) no Anexo III com Fator R >= 28%.`;
  } else if (res.excede_teto_enquadramento) {
    verdictCls = "red";
    verdictMsg = `Receita anual (${money(res.receita_bruta_anual_brl)}) excede o teto de ${money(res.teto_anual_aplicavel)} para ${porteLabel}. Líquido simulado: ${money(res.valor_liquido_mensal_brl)}/mês.`;
  } else if (!res.resultado_verificado_no_exterior) {
    verdictCls = "amber";
    verdictMsg = `Sem isenção de exportação (resultado no Brasil): alíquota efetiva cheia de ${esc(res.aliquota_efetiva_exportacao_pct)}% e líquido de ${money(res.valor_liquido_mensal_brl)}/mês (carga total ${esc(res.carga_total_combinada_pct)}%).`;
  }

  const vedacaoHtml =
    res.ocupacao_vedada_mei && res.ocupacao_vedada_motivo
      ? `<div class="alert-box ${res.porte === "mei" ? "red" : "blue"}"><strong>Enquadramento CNAE / Anexo XI:</strong> ${esc(res.ocupacao_vedada_motivo)}</div>`
      : "";

  return `
    <h2 class="card-title">Exportação de Serviços MEI &amp; ME (${esc(res.moeda)} → BRL)</h2>
    <div class="alert-box ${verdictCls}"><strong>Diagnóstico (${esc(porteLabel)}):</strong> ${esc(verdictMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Receita bruta/mês</span><span class="metric-val">${money(res.receita_bruta_mensal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Creditado pós-câmbio</span><span class="metric-val">${money(res.valor_creditado_conta_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS exportação/mês</span><span class="metric-val">${money(res.das_com_isencao_exportacao_mensal)} (${esc(res.aliquota_efetiva_exportacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia tributária/ano</span><span class="metric-val">${money(res.economia_tributaria_exportacao_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">Líquido no bolso/mês</span><span class="metric-val">${money(res.valor_liquido_mensal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Carga combinada total</span><span class="metric-val">${esc(res.carga_total_combinada_pct)}%</span></div>
    </div>
    ${vedacaoHtml}
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Detalhamento Cambial, PGDAS-D &amp; Líquido Mensal</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Componente</th>
          <th>Detalhe / Base</th>
          <th>Valor</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Faturamento bruto convertido</td><td>${esc(res.moeda)} ${esc(res.valor_mensal_moeda_estrangeira)} × R$ ${esc(res.cotacao_cambio)}</td><td class="mono">${money(res.receita_bruta_mensal_brl)} (${money(res.receita_bruta_anual_brl)}/ano)</td></tr>
        <tr><td>(-) Spread cambial + Tarifa + IOF</td><td>IOF ${money(res.custo_iof_cambio_mensal)} | Tarifa ${money(res.tarifa_fixa_remessa_brl)} | Spread ${money(res.custo_spread_cambio_mensal)}</td><td class="mono">${money(res.custo_cambial_total_mensal)}</td></tr>
        <tr><td>(=) Valor creditado em conta BRL</td><td>Receita bruta menos custos de câmbio</td><td class="mono">${money(res.valor_creditado_conta_brl)}</td></tr>
        <tr><td>DAS doméstico (sem segregação)</td><td>Alíquota efetiva ${esc(res.aliquota_efetiva_domestica_pct)}%</td><td class="mono">${money(res.das_sem_isencao_exportacao_mensal)}</td></tr>
        <tr><td>(-) Isenção ISS/PIS/COFINS exportação</td><td>Fração isenta: ${esc(res.fracao_das_isenta_exportacao_pct)}% (${res.resultado_verificado_no_exterior ? "resultado no exterior" : "sem isenção"})</td><td class="mono">-${money(res.economia_tributaria_exportacao_mensal)}/mês</td></tr>
        <tr><td>DAS devido na exportação</td><td>Alíquota efetiva exportação: ${esc(res.aliquota_efetiva_exportacao_pct)}%</td><td class="mono">${money(res.das_com_isencao_exportacao_mensal)}</td></tr>
        <tr><td>Pró-labore / INSS / IRRF</td><td>Pró-labore ${money(res.pro_labore_utilizado_mensal)} | INSS ${money(res.inss_pro_labore_mensal)} | IRRF ${money(res.irrf_pro_labore_mensal)}</td><td class="mono">${money(res.tributos_totais_mensais)} (tributos totais)</td></tr>
        <tr><td>Contabilidade / ERP aplicada</td><td>Custo operacional informado</td><td class="mono">${money(res.custo_contabilidade_aplicado)}</td></tr>
        <tr><td>Teto anual aplicável (${esc(porteLabel)})</td><td>${res.excede_teto_enquadramento ? "EXCEDE O TETO" : "Dentro do teto"}</td><td class="mono">${money(res.teto_anual_aplicavel)}</td></tr>
        <tr><td><strong>Líquido disponível no bolso</strong></td><td><strong>Carga combinada total: ${esc(res.carga_total_combinada_pct)}%</strong></td><td class="mono"><strong>${money(res.valor_liquido_mensal_brl)}/mês (${money(res.valor_liquido_anual_brl)}/ano)</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderConflitosMeiResults(res) {
  const statusMap = {
    liberado: [
      "green",
      "SEM IMPEDIMENTOS FORMAIS: os parâmetros informados são compatíveis com o SIMEI e os regimes paralelos.",
    ],
    atencao: [
      "amber",
      "ATENÇÃO RECOMENDADA: pode manter o MEI, mas há pontos críticos (INSS teto, Seguro-Desemprego, Bolsa Família ou estatuto local).",
    ],
    impedido: [
      "red",
      "IMPEDIMENTO FORMAL AO MEI: há vedação expressa para atuar no SIMEI (outra empresa/filial ou servidor público federal).",
    ],
  };
  const [stCls, stText] = statusMap[res.status_geral] || ["blue", res.status_geral];

  const rowsHtml = (res.matriz_conflitos ?? [])
    .map((item) => {
      const badgeCls =
        item.status === "compativel"
          ? "badge-green"
          : item.status === "atencao"
            ? "badge-amber"
            : "badge-red";
      const badgeLbl =
        item.status === "compativel"
          ? "Compatível"
          : item.status === "atencao"
            ? "Atenção / Recurso"
            : "Impedido / Risco Alto";
      const safeLink = safeHttpsUrl(item.link_direitos_br);
      const linkHtml = safeLink
        ? `<div style="margin-top:0.3rem;"><a href="${esc(safeLink)}" target="_blank" rel="noopener">Abrir no direitos-br ↗</a></div>`
        : "";
      return `
        <tr>
          <td><strong>${esc(item.tema)}</strong><br/><span class="badge ${badgeCls}" style="margin-top:0.3rem;">${esc(badgeLbl)}</span></td>
          <td>${esc(item.resumo)}</td>
          <td>${esc(item.acao_recomendada)}${linkHtml}</td>
        </tr>
      `;
    })
    .join("");

  const checklistSd = res.checklist_recurso_seguro_desemprego ?? [];
  const sdHtml =
    checklistSd.length > 0
      ? `
        <div class="alert-box blue">
          <strong>Checklist Seguro-Desemprego (${esc(res.seguro_desemprego_status)}):</strong>
          <ul class="steps-list" style="margin-top:0.4rem;">
            ${checklistSd.map((step) => `<li>${esc(step)}</li>`).join("")}
          </ul>
        </div>
      `
      : "";

  return `
    <h2 class="card-title">Diagnóstico de Conflitos MEI (CLT, INSS, Seguro &amp; Bolsa)</h2>
    <div class="alert-box ${stCls}"><strong>Conclusão Geral:</strong> ${esc(stText)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pode ser MEI?</span><span class="metric-val">${res.pode_ser_mei ? "Sim" : "Não (Vedado)"}</span></div>
      <div class="metric-box"><span class="metric-label">Base INSS combinada</span><span class="metric-val">${money(res.salario_contribuicao_combinado_inss)}</span></div>
      <div class="metric-box"><span class="metric-label">Excede teto INSS?</span><span class="metric-val">${res.excede_teto_inss ? `+${money(res.excedente_teto_inss_mensal)}/mês` : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">INSS dentro do DAS</span><span class="metric-val">${money(res.contribuicao_inss_das_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Renda per capita (CadÚnico)</span><span class="metric-val">${money(res.renda_per_capita_familiar_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">Teto Regra de Proteção</span><span class="metric-val">${money(res.limite_regra_protecao_per_capita)}/pessoa</span></div>
    </div>
    ${sdHtml}
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Matriz de Compatibilidade em 6 Eixos</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Eixo / Norma</th>
          <th>Diagnóstico</th>
          <th>Ação &amp; Módulo direitos-br</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderCreditoOficialResults(res) {
  const golpeBanner = res.alerta_golpe_taxa_antecipada
    ? `<div class="alert-box red"><strong>GOLPE DE TAXA ANTECIPADA DETECTADO:</strong> Nenhuma linha oficial (ProCred 360 / Pronampe) nem banco público/privado autorizado cobra Pix, seguro fiança ou depósito prévio para liberar crédito!</div>`
    : "";

  const linhas = res.linhas ?? [];
  const bestLine = linhas.find((l) => l.codigo === res.melhor_linha_codigo) || linhas[0];

  const rowsHtml = linhas
    .map((l) => {
      const badge = l.elegivel
        ? l.codigo === res.melhor_linha_codigo
          ? '<span class="badge badge-green">Melhor opção</span>'
          : '<span class="badge badge-blue">Elegível</span>'
        : `<span class="badge badge-red">Inelegível</span>`;
      const detalheSub = l.elegivel
        ? `Teto: ${money(l.limite_maximo_linha)} | Simulado: ${money(l.valor_simulado_brl)} (${l.prazo_aplicado_meses}m + ${l.carencia_aplicada_meses}m car.)`
        : esc(l.motivo_inelegibilidade || "Não enquadrado.");
      return `
        <tr>
          <td><strong>${esc(l.nome)}</strong><br/>${badge}<div style="font-size:0.8rem;color:var(--ink-secondary);margin-top:0.2rem;">${detalheSub}</div></td>
          <td class="mono">${esc(l.taxa_anual_nominal_pct)}% a.a.<br/><small>(${esc(l.taxa_mensal_equivalente_pct)}% a.m.)</small></td>
          <td class="mono">${l.elegivel ? `${esc(l.cet_anual_aproximado_pct)}% a.a.` : "—"}</td>
          <td class="mono">${l.elegivel ? money(l.juros_capitalizados_carencia) : "—"}</td>
          <td class="mono">${l.elegivel ? `${money(l.primeira_parcela)} → ${money(l.ultima_parcela)}` : "—"}</td>
          <td class="mono">${l.elegivel ? `${money(l.total_pago)}<br/><small>IOF ${money(l.total_iof_estimado)}</small>` : "—"}</td>
          <td class="mono"><strong>${l.elegivel ? money(l.economia_vs_mercado_brl) : "—"}</strong></td>
        </tr>
      `;
    })
    .join("");

  const resumoHtml = (bestLine?.resumo_amortizacao ?? [])
    .map(
      (p) => `
        <tr>
          <td class="mono">${p.mes}</td>
          <td class="mono">${money(p.saldo_inicial)}</td>
          <td class="mono">${money(p.amortizacao)}</td>
          <td class="mono">${money(p.juros)}</td>
          <td class="mono"><strong>${money(p.valor_parcela)}</strong></td>
          <td class="mono">${money(p.saldo_devedor_final)}</td>
        </tr>
      `,
    )
    .join("");

  const ecacHtml = (res.checklist_ecac_compartilhamento ?? [])
    .map((item) => `<li>${esc(item)}</li>`)
    .join("");

  return `
    <h2 class="card-title">Crédito Oficial: ProCred 360 vs. Pronampe vs. Mercado</h2>
    ${golpeBanner}
    <div class="alert-box green">
      <strong>Melhor linha elegível:</strong> ${esc(res.melhor_linha_nome)} (${esc(res.sistema.toUpperCase())}) — economia estimada de <strong>${money(res.economia_maxima_vs_mercado_brl)}</strong> em juros vs. capital de giro comum de mercado.
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Selic de referência</span><span class="metric-val">${esc(res.taxa_selic_utilizada_pct)}% a.a.</span></div>
      <div class="metric-box"><span class="metric-label">Taxa mercado ref.</span><span class="metric-val">${esc(res.taxa_mercado_mensal_utilizada_pct)}% a.m.</span></div>
      <div class="metric-box"><span class="metric-label">CET a.a. (melhor)</span><span class="metric-val">${esc(bestLine?.cet_anual_aproximado_pct ?? "0.00")}%</span></div>
      <div class="metric-box"><span class="metric-label">1ª parcela (melhor)</span><span class="metric-val">${money(bestLine?.primeira_parcela ?? "0.00")}</span></div>
      <div class="metric-box"><span class="metric-label">Juros carência</span><span class="metric-val">${money(bestLine?.juros_capitalizados_carencia ?? "0.00")}</span></div>
      <div class="metric-box"><span class="metric-label">Economia máxima</span><span class="metric-val">${money(res.economia_maxima_vs_mercado_brl)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Lado a Lado (Faturamento &amp; Custo Total)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Linha &amp; Limite</th>
          <th>Taxa nominal</th>
          <th>CET a.a.</th>
          <th>Carência (juros)</th>
          <th>1ª → Última parc.</th>
          <th>Total pago + IOF</th>
          <th>Economia vs. mercado</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <h3 style="margin:0.9rem 0 0.3rem;font-size:0.96rem;">Marcos de Amortização — ${esc(res.melhor_linha_nome)} (${esc(res.sistema.toUpperCase())})</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Mês</th>
          <th>Saldo inicial</th>
          <th>Amortização</th>
          <th>Juros</th>
          <th>Parcela</th>
          <th>Saldo final</th>
        </tr>
      </thead>
      <tbody>${resumoHtml}</tbody>
    </table>
    <div class="alert-box blue">
      <strong>Checklist Seguro de Compartilhamento no Portal e-CAC:</strong>
      <ul class="steps-list" style="margin-top:0.4rem;">${ecacHtml}</ul>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderLivroCaixaResults(res) {
  const statusBannerMap = {
    dentro_teto: [
      "green",
      `Dentro do teto anual MEI: acumulado de ${money(res.receita_bruta_total_anual)} (${esc(res.percentual_teto_atingido_pct)}% do teto de ${money(res.limite_anual)}).`,
    ],
    tolerancia_20: [
      "amber",
      `Faixa de tolerância até 20%: superou ${money(res.limite_anual)} no mês ${res.mes_cruzou_100}, ainda abaixo de ${money(res.limite_tolerancia_20)}. Prepara transição para ME no ano seguinte.`,
    ],
    desenquadrado_retroativo: [
      "red",
      `Ultrapassou 120% do teto (${money(res.limite_tolerancia_20)}) no mês ${res.mes_cruzou_120}: desenquadramento retroativo a janeiro!`,
    ],
  };
  const [stCls, stMsg] = statusBannerMap[res.status_teto] || ["blue", res.status_teto];

  const hasCom = toCents(res.total_comercio) > 0n;
  const hasInd = toCents(res.total_industria) > 0n;
  const hasServ = toCents(res.total_servicos) > 0n;
  const hasPur = toCents(res.compras_mercadorias_total) > 0n;

  const showCom =
    hasCom ||
    res.categoria_mei === "comercio" ||
    res.categoria_mei === "misto" ||
    res.categoria_mei === "caminhoneiro";
  const showInd = hasInd;
  const showServ =
    hasServ ||
    res.categoria_mei === "servicos" ||
    res.categoria_mei === "misto" ||
    res.categoria_mei === "transporte_passageiros";
  const showPur = hasPur || res.categoria_mei === "comercio" || res.categoria_mei === "misto";

  const comHeader = res.categoria_mei === "caminhoneiro" ? "Frete s/ CT-e / c/ CT-e" : "Comércio Sem/Com NF";
  const servHeader =
    res.categoria_mei === "transporte_passageiros"
      ? "Transporte Sem/Com NF"
      : "Serviços Sem/Com NF";

  const rowsHtml = (res.meses ?? [])
    .map(
      (m) => `
      <tr>
        <td>${esc(m.label)}</td>
        ${showCom ? `<td class="mono">${money(m.comercio_sem_nf)} / ${money(m.comercio_com_nf)}</td>` : ""}
        ${showInd ? `<td class="mono">${money(m.industria_sem_nf)} / ${money(m.industria_com_nf)}</td>` : ""}
        ${showServ ? `<td class="mono">${money(m.servicos_sem_nf)} / ${money(m.servicos_com_nf)}</td>` : ""}
        <td class="mono"><strong>${money(m.total_mes)}</strong></td>
        ${showPur ? `<td class="mono">${money(m.compras_mercadorias)}</td>` : ""}
        <td class="mono">${money(m.despesas_comprovadas)}</td>
        <td class="mono">${money(m.saldo_caixa_mes)}</td>
        <td class="mono">${money(m.acumulado_ano)}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Livro-Caixa &amp; Relatório Mensal Consolidado — ${esc(res.ano)} (Anexo X)</h2>
    <div class="alert-box ${stCls}"><strong>Termômetro do Ano:</strong> ${esc(stMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Receita bruta anual</span><span class="metric-val">${money(res.receita_bruta_total_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">Uso do teto MEI</span><span class="metric-val">${esc(res.percentual_teto_atingido_pct)}%</span></div>
      ${
        showPur
          ? `<div class="metric-box"><span class="metric-label">Compras mercadorias</span><span class="metric-val">${money(res.compras_mercadorias_total)} (${res.percentual_compras_sobre_receita_pct ? `${esc(res.percentual_compras_sobre_receita_pct)}%` : "0%"})</span></div>`
          : ""
      }
      <div class="metric-box"><span class="metric-label">Despesas comprovadas</span><span class="metric-val">${money(res.despesas_comprovadas_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro líquido anual</span><span class="metric-val">${money(res.lucro_liquido_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">Receita Sem NF</span><span class="metric-val">${money(res.receita_sem_nf_total)} (${esc(res.percentual_sem_nf_pct)}%)</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Espelho DASN-SIMEI (Campos Oficiais da Declaração Anual)</h3>
    <div class="dasn-mirror-grid">
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">1. Receita Comércio / Indústria / Transp. Interm.</span>
        <span class="dasn-mirror-value">${money(res.dasn_comercio_industria_transporte)}</span>
      </div>
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">2. Receita Prestação de Serviços em Geral</span>
        <span class="dasn-mirror-value">${money(res.dasn_servicos_geral)}</span>
      </div>
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">3. Parcela Isenta vs. Tributável no IRPF (CPF)</span>
        <span class="dasn-mirror-value">${money(res.parcela_isenta_estimada)} / ${money(res.parcela_tributavel_sem_contabilidade)}</span>
      </div>
    </div>

    <div class="ledger-toolbar" style="margin-bottom:0.75rem;">
      <button type="button" id="btn-lc-send-desenq" class="btn btn-sm">Enviar totais p/ Termômetro Desenquadramento →</button>
      <button type="button" id="btn-lc-send-irpf" class="btn btn-sm">Enviar lucro p/ Simulador IRPF do MEI →</button>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Relatório Mensal das Receitas Brutas (Anexo X Res. CGSN 140/2018)</h3>
    <div class="ledger-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Mês</th>
            ${showCom ? `<th>${esc(comHeader)}</th>` : ""}
            ${showInd ? "<th>Indústria Sem/Com NF</th>" : ""}
            ${showServ ? `<th>${esc(servHeader)}</th>` : ""}
            <th>Total Mês</th>
            ${showPur ? "<th>Compras</th>" : ""}
            <th>Despesas</th>
            <th>Saldo Caixa</th>
            <th>Acumulado</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td><strong>TOTAL</strong></td>
            ${showCom ? `<td class="mono"><strong>${money(res.comercio_sem_nf_total)} / ${money(res.comercio_com_nf_total)}</strong></td>` : ""}
            ${showInd ? `<td class="mono"><strong>${money(res.industria_sem_nf_total)} / ${money(res.industria_com_nf_total)}</strong></td>` : ""}
            ${showServ ? `<td class="mono"><strong>${money(res.servicos_sem_nf_total)} / ${money(res.servicos_com_nf_total)}</strong></td>` : ""}
            <td class="mono"><strong>${money(res.receita_bruta_total_anual)}</strong></td>
            ${showPur ? `<td class="mono"><strong>${money(res.compras_mercadorias_total)}</strong></td>` : ""}
            <td class="mono"><strong>${money(res.despesas_comprovadas_total)}</strong></td>
            <td class="mono"><strong>${money(res.lucro_liquido_anual)}</strong></td>
            <td class="mono"><strong>${money(res.receita_bruta_total_anual)}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderGuiaMeiResults(res) {
  const antiGolpeCls = res.alerta_golpe_ativo ? "red" : "green";
  const sinaisHtml = (res.sinais_de_golpe ?? []).map((s) => `<li>${esc(s)}</li>`).join("");
  const reqHtml = (res.requisitos_previos ?? []).map((r) => `<li>${esc(r)}</li>`).join("");
  const retHtml = (res.retencao_documental ?? [])
    .map(
      (d) => `
      <tr>
        <td><strong>${esc(d.documento)}</strong><div style="font-size:0.78rem;color:var(--ink-secondary);margin-top:0.15rem;">${esc(d.observacao)}</div></td>
        <td class="mono"><span class="badge badge-blue">${esc(d.prazo_guarda_anos)} anos</span></td>
        <td>${esc(d.base_legal)}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Guia Oficial .gov.br: ${esc(res.titulo_fluxo)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-green">100% Links .gov.br Verificados</span>
      <span class="badge badge-green">Taxa Oficial no Portal: ${money(res.custo_oficial_portal_brl)}</span>
      <span class="badge ${res.requer_contador ? "badge-amber" : "badge-blue"}">${res.requer_contador ? "Requer contador após migração para ME" : "Dispensado de contador"}</span>
    </div>
    <div class="alert-box ${antiGolpeCls}">
      <strong>${res.alerta_golpe_ativo ? "ALERTA ANTI-GOLPE:" : "Segurança .gov.br:"}</strong>
      ${esc(res.mensagem_antigolpe)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Custo oficial (.gov.br)</span><span class="metric-val">${money(res.custo_oficial_portal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Contador obrigatório</span><span class="metric-val">${res.requer_contador ? "Sim (após migrar p/ ME)" : "Não exigido"}</span></div>
      <div class="metric-box"><span class="metric-label">Portal oficial principal</span><span class="metric-val">${safeHttpsUrl(res.portal_principal_url) ? `<a href="${esc(safeHttpsUrl(res.portal_principal_url))}" target="_blank" rel="noopener">Abrir .gov.br ↗</a>` : "—"}</span></div>
    </div>

    <div class="alert-box amber" style="margin-top:0.75rem;">
      <strong>Principais Sinais de Golpe para Evitar:</strong>
      <ul class="steps-list" style="margin-top:0.35rem;">${sinaisHtml}</ul>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Requisitos Prévios no Portal Oficial</h3>
    <ul class="steps-list">${reqHtml}</ul>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Guarda Documental Obrigatória (Prazos Legais)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Documento / Comprovante</th>
          <th>Prazo mínimo</th>
          <th>Base legal</th>
        </tr>
      </thead>
      <tbody>${retHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderSegregacaoPgdasResults(res) {
  const hasEcon = toCents(res.economia_mensal) > 0n;
  const verdictCls = hasEcon ? "green" : "amber";
  const verdictMsg = hasEcon
    ? `ECONOMIA IDENTIFICADA: ${money(res.economia_mensal)}/mês (${money(res.economia_anual)}/ano, -${esc(res.reducao_carga_pct)}% no DAS) e potencial líquido retroativo de ${money(res.recuperacao_liquida_estimada)} em ${esc(res.meses_retroativos_recuperacao)} meses.`
    : "Sem redução aplicável para a combinação de Anexo e parcelas informadas.";

  const rowsHtml = (res.parcelas ?? [])
    .map(
      (p) => `
      <tr>
        <td><strong>${esc(p.descricao)}</strong><br/><span class="badge ${p.aplicavel_ao_anexo ? "badge-blue" : "badge-amber"}">${p.aplicavel_ao_anexo ? "Segregável neste Anexo" : "Não segregável neste Anexo"}</span></td>
        <td class="mono">${money(p.receita_mensal)}</td>
        <td class="mono">${esc(p.reducao_reparticao_pct)}%</td>
        <td class="mono">${money(p.das_sem_segregacao_mensal)}</td>
        <td class="mono">${money(p.das_com_segregacao_mensal)} (${esc(p.aliquota_efetiva_parcela_pct)}%)</td>
        <td class="mono"><strong>${money(p.economia_mensal)}</strong></td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Segregação PGDAS-D (${esc(res.anexo.replace("_", " ").toUpperCase())} • Faixa ${esc(res.faixa_simples)})</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">PIS/COFINS na faixa: ${esc(res.reparticao_pis_cofins_pct)}%</span>
      <span class="badge badge-blue">ICMS/ISS na faixa: ${esc(res.reparticao_icms_iss_pct)}%</span>
      <span class="badge ${res.acima_sublimite_iss_icms ? "badge-amber" : "badge-green"}">${res.acima_sublimite_iss_icms ? "Acima do Sublimite (ICMS/ISS fora do DAS)" : "Dentro do Sublimite"}</span>
    </div>
    <div class="alert-box ${verdictCls}"><strong>Diagnóstico PGDAS-D:</strong> ${esc(verdictMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">DAS cheio sem segregação</span><span class="metric-val">${money(res.das_sem_segregacao_mensal)} (${esc(res.aliquota_efetiva_sem_segregacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">DAS segregado/mês</span><span class="metric-val">${money(res.das_com_segregacao_mensal)} (${esc(res.aliquota_efetiva_com_segregacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia mensal / anual</span><span class="metric-val">${money(res.economia_mensal)} (${money(res.economia_anual)}/ano)</span></div>
      <div class="metric-box"><span class="metric-label">Recuperação ${esc(res.meses_retroativos_recuperacao)}m (bruta)</span><span class="metric-val">${money(res.recuperacao_bruta_retroativa)}</span></div>
      <div class="metric-box"><span class="metric-label">Honorários estimados</span><span class="metric-val">${money(res.honorarios_recuperacao_estimados)}</span></div>
      <div class="metric-box"><span class="metric-label">Recuperação líquida est.</span><span class="metric-val">${money(res.recuperacao_liquida_estimada)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Detalhamento por Parcela de Receita</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Parcela</th>
          <th>Receita/mês</th>
          <th>Redução DAS</th>
          <th>DAS cheio</th>
          <th>DAS segregado</th>
          <th>Economia/mês</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Texto Pronto para o Contador (Auditoria PGDAS-D / NCM)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-seg-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="10" aria-label="Texto pronto para o contador sobre segregação PGDAS-D">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderSimplesVsPresumidoResults(res) {
  const sn = res.simples_nacional;
  const lp = res.lucro_presumido;
  const recLabel =
    res.regime_recomendado === "simples_nacional"
      ? `Simples Nacional (${sn.anexo_aplicado.replace("_", " ").toUpperCase()})`
      : res.regime_recomendado === "lucro_presumido"
        ? "Lucro Presumido"
        : "Empate Técnico";
  const bannerCls =
    !sn.elegivel
      ? "amber"
      : res.regime_recomendado === "simples_nacional"
        ? "green"
        : "blue";
  const bannerMsg = !sn.elegivel
    ? `RBT12 acima do teto do Simples (R$ 4,8M): enquadramento indicado no Lucro Presumido (${money(lp.custo_total_mensal)}/mês).`
    : res.regime_recomendado === "empate_tecnico"
      ? `Empate técnico no custo total mensal (${money(sn.custo_total_mensal)}/mês).`
      : `${recLabel} economiza ${money(res.economia_mensal_melhor_regime)}/mês (${money(res.economia_anual_melhor_regime)}/ano).`;

  const eqText =
    res.ponto_equilibrio_folha_receita_pct !== null
      ? `${esc(res.ponto_equilibrio_folha_receita_pct)}%`
      : "N/A";
  const anexoBadge =
    sn.anexo_aplicado === "anexo_4"
      ? '<span class="badge badge-amber">Anexo IV: CPP 20% + RAT fora do DAS (Isento de 5,8% Terceiros)</span>'
      : `<span class="badge badge-blue">${esc(sn.anexo_aplicado.replace("_", " ").toUpperCase())} • Faixa ${esc(sn.faixa_simples)}</span>`;

  return `
    <h2 class="card-title">Simples Nacional (${esc(sn.anexo_aplicado.replace("_", " ").toUpperCase())}) × Lucro Presumido</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      ${anexoBadge}
      <span class="badge badge-blue">Folha + Pró-labore: ${esc(res.razao_folha_receita_pct)}% da receita</span>
      ${
        sn.acima_sublimite_iss_icms
          ? `<span class="badge badge-amber">Acima do Sublimite (R$ 3,6M): ${esc(lp.tributo_indireto_tipo)} por fora do DAS</span>`
          : ""
      }
    </div>
    <div class="alert-box ${bannerCls}"><strong>Resultado Comparativo:</strong> ${esc(bannerMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Regime indicado</span><span class="metric-val">${esc(recLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Simples Nacional (total/mês)</span><span class="metric-val">${sn.elegivel ? `${money(sn.custo_total_mensal)} (${esc(sn.aliquota_carga_tributaria_efetiva_pct)}%)` : "Inelegível (> R$ 4,8M)"}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro Presumido (total/mês)</span><span class="metric-val">${money(lp.custo_total_mensal)} (${esc(lp.aliquota_carga_tributaria_efetiva_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia estimada/ano</span><span class="metric-val">${money(res.economia_anual_melhor_regime)}</span></div>
      <div class="metric-box"><span class="metric-label">Ponto de equilíbrio folha/receita</span><span class="metric-val">${eqText}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição Mensal Lado a Lado (Centavos Exatos)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Rubrica Mensal</th>
          <th>Simples Nacional</th>
          <th>Lucro Presumido</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>DAS (PGDAS-D — nominal ${esc(sn.aliquota_nominal_pct)}% / efetiva ${esc(sn.aliquota_efetiva_das_pct)}%)</td><td class="mono">${money(sn.das_mensal)}</td><td class="mono">N/A</td></tr>
        <tr><td>IRPJ (${esc(lp.presuncao_irpj_pct)}% presunção) + adicional 10%</td><td class="mono">Incluso no DAS</td><td class="mono">${money(lp.irpj_base_mensal)} + ${money(lp.irpj_adicional_mensal)}</td></tr>
        <tr><td>CSLL (${esc(lp.presuncao_csll_pct)}% presunção) + PIS/COFINS (3,65%)</td><td class="mono">Incluso no DAS</td><td class="mono">${money(lp.csll_mensal)} + ${money(lp.pis_mensal)} + ${money(lp.cofins_mensal)}</td></tr>
        <tr><td>${esc(lp.tributo_indireto_tipo)} por fora (${sn.acima_sublimite_iss_icms ? "Simples acima R$ 3,6M" : "Simples dentro DAS"})</td><td class="mono">${money(sn.tributo_indireto_fora_das_mensal)}</td><td class="mono">${money(lp.tributo_indireto_mensal)}</td></tr>
        <tr><td>CPP Patronal 20% sobre folha + pró-labore</td><td class="mono">${money(sn.cpp_patronal_fora_das_mensal)}</td><td class="mono">${money(lp.cpp_patronal_mensal)}</td></tr>
        <tr><td>RAT/FAP sobre empregados</td><td class="mono">${money(sn.rat_fora_das_mensal)}</td><td class="mono">${money(lp.rat_mensal)}</td></tr>
        <tr><td>Terceiros / Sistema S (5,8% s/ empregados)</td><td class="mono">Isento (R$ 0,00)</td><td class="mono">${money(lp.terceiros_sistema_s_mensal)}</td></tr>
        <tr><td><strong>Carga Tributária Total (Mensal / Anual)</strong></td><td class="mono"><strong>${money(sn.carga_tributaria_mensal)}</strong> (${money(sn.carga_tributaria_anual)}/ano)</td><td class="mono"><strong>${money(lp.carga_tributaria_mensal)}</strong> (${money(lp.carga_tributaria_anual)}/ano)</td></tr>
        <tr><td>Honorários contábeis mensais</td><td class="mono">${money(sn.custo_contabilidade_mensal)}</td><td class="mono">${money(lp.custo_contabilidade_mensal)}</td></tr>
        <tr><td><strong>Custo Total Empresa (Tributos + Contabilidade)</strong></td><td class="mono"><strong>${money(sn.custo_total_mensal)}</strong> (${money(sn.custo_total_anual)}/ano)</td><td class="mono"><strong>${money(lp.custo_total_mensal)}</strong> (${money(lp.custo_total_anual)}/ano)</td></tr>
      </tbody>
    </table>

    <div class="ledger-toolbar no-print" style="margin-top:0.65rem;">
      <button type="button" class="btn btn-sm" id="btn-sp-goto-reforma">Avaliar Reforma 2027+ (IBS/CBS B2B — Ferramenta 10) →</button>
      <button type="button" class="btn btn-sm" id="btn-sp-goto-fator-r">Ajustar Pró-Labore Fator R (Ferramenta 8) →</button>
    </div>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Texto Pronto para o Contador (Janela de Janeiro — Simples × Presumido)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-sp-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="10" aria-label="Texto pronto para o contador sobre Simples vs. Presumido">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderNanoempreendedorResults(res) {
  const labels = {
    nanoempreendedor_cpf: "Nanoempreendedor (CPF — LC 214/2025)",
    mei: "MEI (SIMEI)",
    me_simples: "Microempresa — ME (Simples Nacional)",
  };
  const recLabel = labels[res.enquadramento_recomendado] || res.enquadramento_recomendado;
  const cenarios = Array.isArray(res.cenarios) ? res.cenarios : [];
  const recCen = cenarios.find((c) => c.enquadramento === res.enquadramento_recomendado);
  const bannerCls = res.nanoempreendedor_vigente_na_data
    ? recCen && !recCen.cobertura_inss_inclusa
      ? "amber"
      : "green"
    : "blue";
  const tetoNanoCard =
    res.atividade === "motorista_entregador_app"
      ? `${money(res.limite_nanoempreendedor_anual)} (bruto efetivo 4×: ${money(res.teto_bruto_efetivo_nano_anual)})`
      : money(res.limite_nanoempreendedor_anual);

  const rowsHtml = cenarios
    .map((c) => {
      const isWinner = c.enquadramento === res.enquadramento_recomendado;
      const eligBadge = c.elegivel
        ? '<span class="badge badge-green">Elegível</span>'
        : '<span class="badge badge-red">Inelegível</span>';
      const inssBadge = c.cobertura_inss_inclusa
        ? '<span class="badge badge-green">Com INSS</span>'
        : '<span class="badge badge-amber">Sem INSS</span>';
      const motivosHtml =
        c.motivos_inelegibilidade && c.motivos_inelegibilidade.length
          ? `<div style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.2rem;">${c.motivos_inelegibilidade.map((m) => esc(m)).join(" • ")}</div>`
          : "";
      return `
        <tr>
          <td>
            <strong>${esc(c.titulo)}</strong>
            ${isWinner ? '<div style="margin-top:0.2rem;"><span class="badge badge-blue">Indicado</span></div>' : ""}
          </td>
          <td>${eligBadge}${motivosHtml}</td>
          <td class="mono">${money(c.tributos_pj_anual)}</td>
          <td class="mono">${money(c.inss_anual)}<div style="margin-top:0.2rem;">${inssBadge}</div></td>
          <td class="mono">${money(c.irpf_anual)}</td>
          <td class="mono">${money(c.custo_contabilidade_anual)}</td>
          <td class="mono">${money(c.custo_total_anual)}</td>
          <td class="mono"><strong>${money(c.renda_liquida_anual)}</strong></td>
          <td class="mono">${esc(c.carga_total_pct)}%</td>
        </tr>
      `;
    })
    .join("");

  return `
    <h2 class="card-title">Nanoempreendedor (LC nº 214/2025) × MEI × ME (Simples)</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${res.nanoempreendedor_vigente_na_data ? "badge-green" : "badge-amber"}">
        ${res.nanoempreendedor_vigente_na_data ? "Nanoempreendedor vigente (2027+)" : "Pré-vigência 2026 (LC 214 vale em 01/01/2027)"}
      </span>
      <span class="badge badge-blue">Enquadramento estrito: receita considerada &lt; ${money(res.limite_nanoempreendedor_anual)}</span>
      ${
        res.atividade === "motorista_entregador_app"
          ? `<span class="badge badge-blue">Regra app 25% IBS/CBS: considerada ${money(res.receita_considerada_nano_anual)}/ano</span>`
          : ""
      }
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Melhor enquadramento elegível na data:</strong> ${esc(recLabel)} — renda líquida final de ${money(res.renda_liquida_recomendada_anual)}/ano (economia anual de ${money(res.economia_anual_vs_melhor_alternativa_elegivel)} vs. melhor alternativa elegível).
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Enquadramento indicado</span><span class="metric-val">${esc(recLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Renda líquida recomendada</span><span class="metric-val">${money(res.renda_liquida_recomendada_anual)}/ano</span></div>
      <div class="metric-box"><span class="metric-label">Teto Nanoempreendedor</span><span class="metric-val">${tetoNanoCard}</span></div>
      <div class="metric-box"><span class="metric-label">Economia vs. alternativa</span><span class="metric-val">${money(res.economia_anual_vs_melhor_alternativa_elegivel)}/ano</span></div>
      <div class="metric-box"><span class="metric-label">Teto MEI na data</span><span class="metric-val">${money(res.limite_mei_anual)}/ano</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Anual: Nanoempreendedor × MEI × ME</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Enquadramento</th>
          <th>Elegibilidade &amp; Motivos</th>
          <th>Tributos PJ</th>
          <th>INSS</th>
          <th>IRPF (Lei 15.270)</th>
          <th>Contabilidade</th>
          <th>Custo Total</th>
          <th>Renda Líquida Final</th>
          <th>Carga</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderRetiradaSociosMeResults(res) {
  const natLabel = String(res.natureza_juridica_recomendada || "slu").toUpperCase();
  const bannerCls = res.qualquer_socio_aciona_trava_50k ? "amber" : "green";
  const bannerMsg = res.qualquer_socio_aciona_trava_50k
    ? `Atenção: a periodicidade escolhida aciona a trava de 10% IRRF (> R$ 50 mil/mês por PJ), gerando ${money(res.irrf_dividendos_anual_total_escolhida)}/ano de retenção — distribuir mensalmente economiza ${money(res.economia_anual_calendario_total)}/ano.`
    : `Planejamento otimizado: distribuição mensal isenta (${money(res.lucro_isento_total_mensal)}/mês) sem acionar IRRF 10% (> R$ 50 mil/mês) — tipo societário indicado: ${natLabel}.`;

  const sociosRows = (res.socios || [])
    .map((s) => {
      const travaBadge = s.aciona_trava_50k_mes
        ? '<span class="badge badge-red">Trava 10% &gt; 50k</span>'
        : '<span class="badge badge-green">Isento &le; 50k</span>';
      const irpfmBadge = s.aciona_alerta_irpfm_600k
        ? '<div style="margin-top:0.2rem;"><span class="badge badge-amber">IRPFM &gt; 600k/ano</span></div>'
        : "";
      return `
        <tr>
          <td><strong>Sócio #${esc(s.indice_socio)}</strong> (${esc(s.participacao_pct)}%)</td>
          <td class="mono">${money(s.pro_labore_mensal)}</td>
          <td class="mono">${money(s.inss_mensal)}</td>
          <td class="mono">${money(s.irrf_pro_labore_mensal)}</td>
          <td class="mono">${money(s.lucro_isento_mensal)}</td>
          <td class="mono">${money(s.parcela_distribuicao_evento)}<div style="margin-top:0.2rem;">${travaBadge}</div></td>
          <td class="mono">${money(s.irrf_dividendos_anual_escolhida)}/ano</td>
          <td class="mono">${money(s.renda_total_anual_irpfm)}${irpfmBadge}</td>
          <td class="mono"><strong>${money(s.liquido_anual_socio)}/ano</strong></td>
        </tr>
      `;
    })
    .join("");

  const matrizRows = (res.matriz_natureza_juridica || [])
    .map((m) => {
      const statusBadge = m.recomendada
        ? '<span class="badge badge-green">Recomendada</span>'
        : m.elegivel
          ? '<span class="badge badge-amber">Evitar (Sem proteção)</span>'
          : '<span class="badge badge-red">Inelegível</span>';
      return `
        <tr>
          <td><strong>${esc(m.codigo.toUpperCase())}</strong> — ${esc(m.nome)}</td>
          <td>${statusBadge}</td>
          <td>${esc(m.protecao_patrimonial)}</td>
          <td>${esc(m.capital_minimo_legal)}</td>
          <td>${esc(m.observacao_migracao_mei)}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <h2 class="card-title">Planejador de Retirada de Sócios ME &amp; Decisor EI × SLU × LTDA</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(res.anexo_aplicado.replace("_", " ").toUpperCase())} • Faixa ${esc(res.faixa_simples)}</span>
      ${
        res.fator_r_aplicavel
          ? `<span class="badge ${res.fator_r_atingido ? "badge-green" : "badge-amber"}">${res.fator_r_atingido ? "Fator R ≥ 28% (Anexo III)" : "Fator R &lt; 28% (Anexo V)"}</span>`
          : ""
      }
      <span class="badge ${res.qualquer_socio_aciona_trava_50k ? "badge-red" : "badge-green"}">
        ${res.qualquer_socio_aciona_trava_50k ? "Trava 10% (> R$ 50k/mês) acionada" : "Sem IRRF 10% sobre dividendos"}
      </span>
      <span class="badge badge-blue">Tipo societário indicado: ${esc(natLabel)}</span>
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pró-labore total / mês</span><span class="metric-val">${money(res.pro_labore_aplicado_total_mensal)} (mín.: ${money(res.pro_labore_minimo_recomendado_total_mensal)})</span></div>
      <div class="metric-box"><span class="metric-label">DAS Simples / mês</span><span class="metric-val">${money(res.das_mensal)}${res.anexo_aplicado === "anexo_4" ? ` + CPP ${money(res.cpp_anexo4_fora_das_mensal)}` : ""}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro contábil isento / mês</span><span class="metric-val">${money(res.lucro_isento_total_mensal)}${res.lucro_excedente_tributavel_mensal !== "0.00" ? ` (trib.: ${money(res.lucro_excedente_tributavel_mensal)})` : ""}</span></div>
      <div class="metric-box"><span class="metric-label">IRRF dividendos (&gt; R$ 50k/mês)</span><span class="metric-val">${money(res.irrf_dividendos_anual_total_escolhida)}/ano (econ.: ${money(res.economia_anual_calendario_total)})</span></div>
      <div class="metric-box"><span class="metric-label">Natureza jurídica / Economia DRE</span><span class="metric-val">${esc(natLabel)} (DRE: ${money(res.economia_anual_escrituracao_contabil)}/ano)</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Distribuição e Retenção por Sócio (Zero-PII)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Sócio / Cota</th>
          <th>Pró-Labore</th>
          <th>INSS (11%)</th>
          <th>IRRF Pró-Lab.</th>
          <th>Lucro Isento</th>
          <th>Parcela p/ Evento</th>
          <th>IRRF 10% Div.</th>
          <th>Renda Anual IRPFM</th>
          <th>Líquido Anual</th>
        </tr>
      </thead>
      <tbody>
        ${sociosRows}
      </tbody>
    </table>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Decisor de Natureza Jurídica: EI × SLU × LTDA</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Natureza Jurídica</th>
          <th>Enquadramento</th>
          <th>Proteção Patrimonial</th>
          <th>Capital Mínimo</th>
          <th>Orientação Redesim / Migração MEI</th>
        </tr>
      </thead>
      <tbody>
        ${matrizRows}
      </tbody>
    </table>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Minuta Pronto para o Contador (Pró-Labore, DRE &amp; SLU/LTDA)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-ret-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="8" aria-label="Minuta para o contador sobre retirada de sócios">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderParcelamentoDividasResults(res) {
  const modList = res.modalidades || [];
  const bestMod = modList.find((m) => m.codigo === res.modalidade_recomendada) || modList[0] || {};
  const ordMod = modList.find((m) => m.codigo === "ordinario_simples");
  const isPgfn = ordMod ? !ordMod.elegivel : res.encargo_legal_pgfn_valor !== "0.00";
  const hasTermoExclusao = (res.alertas || []).some((a) => a.includes("TERMO DE EXCLUSAO"));
  const saltoVal = Number(res.salto_tributario_anual_exclusao || 0);
  const hasSalto = saltoVal > 0;

  const bannerCls = hasTermoExclusao ? "red" : isPgfn ? "green" : "amber";
  const bannerMsg = hasTermoExclusao
    ? `URGENTE: Termo de Exclusão recebido — prazo de ${esc(res.prazo_regularizacao_exclusao_dias)} dias corridos para regularizar e evitar saída para o Lucro Presumido (+${money(res.salto_tributario_anual_exclusao)}/ano). Indicação atual: ${esc(bestMod.nome || "")}.`
    : isPgfn
      ? `Débito já inscrito em Dívida Ativa da União (PGFN): modalidade indicada hoje é ${esc(bestMod.nome || "")}, total estimado de ${money(bestMod.valor_final_estimado || res.divida_consolidada_total)} (economia máxima de até ${money(res.economia_maxima_estimada)}).`
      : `Débito ainda na Receita Federal (RFB): hoje cabem quitação à vista ou parcelamento ordinário 60x sem desconto (${money(res.divida_consolidada_total)}). Após inscrição em Dívida Ativa PGFN, o desconto simulado pode chegar a ${money(res.economia_maxima_estimada)}.`;

  const modalidadesRows = modList
    .map((m) => {
      const isRec = m.codigo === res.modalidade_recomendada;
      const statusBadge = m.disponivel_imediatamente
        ? '<span class="badge badge-green">Disponível hoje</span>'
        : m.elegivel
          ? '<span class="badge badge-amber">Aguarda PGFN</span>'
          : '<span class="badge badge-red">Inelegível</span>';
      const recBadge = isRec
        ? ' <span class="badge badge-blue">Indicada</span>'
        : "";
      return `
        <tr>
          <td><strong>${esc(m.nome)}</strong>${recBadge}</td>
          <td>${statusBadge}<div style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.2rem;">${esc(m.observacao_elegibilidade)}</div></td>
          <td class="mono">${money(m.desconto_estimado)}</td>
          <td class="mono">${money(m.entrada_valor)}</td>
          <td class="mono"><strong>${money(m.valor_final_estimado)}</strong></td>
          <td class="mono">${esc(m.numero_parcelas)}x de ${money(m.valor_parcela_inicial)}</td>
          <td class="mono">${money(m.economia_vs_consolidado)}</td>
        </tr>
      `;
    })
    .join("");

  const exclusaoCallout = hasSalto
    ? `<div class="alert-box amber" style="margin-top:0.85rem;">
        <strong>Risco de Exclusão (Simples/MEI → Lucro Presumido):</strong>
        custo anual atual estimado de <strong>${money(res.custo_anual_simples_atual)}</strong>/ano contra
        <strong>${money(res.custo_anual_lucro_presumido_se_excluido)}</strong>/ano se excluído para o Lucro Presumido —
        salto de <strong>+${money(res.salto_tributario_anual_exclusao)}/ano</strong> em tributos diretos (fora obrigações acessórias).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Comparativo Exclusão (Simples/MEI → Lucro Presumido):</strong>
        atual <strong>${money(res.custo_anual_simples_atual)}</strong>/ano vs. Lucro Presumido
        <strong>${money(res.custo_anual_lucro_presumido_se_excluido)}</strong>/ano. Informe um faturamento mensal maior que R$ 0 para dimensionar o salto anual da exclusão.
      </div>`;

  return `
    <h2 class="card-title">Simulador de Parcelamento de Dívidas MEI/ME (PGFN vs. 60x) &amp; Risco de Exclusão</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${hasTermoExclusao ? "badge-red" : "badge-green"}">
        ${hasTermoExclusao ? `Termo de Exclusão ativo (${esc(res.prazo_regularizacao_exclusao_dias)} dias)` : "Sem Termo de Exclusão ativo"}
      </span>
      <span class="badge ${isPgfn ? "badge-amber" : "badge-blue"}">
        ${isPgfn ? "Dívida Ativa PGFN (+20% encargo DL 1.025)" : "Cobrança RFB (sem encargo PGFN)"}
      </span>
      <span class="badge badge-blue">Porte: ${esc(String(res.porte || "me").toUpperCase())} • ${esc(res.dias_atraso)} dias em atraso</span>
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Dívida consolidada</span><span class="metric-val">${money(res.divida_consolidada_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Modalidade indicada</span><span class="metric-val">${esc(bestMod.nome || res.modalidade_recomendada)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia máxima estimada</span><span class="metric-val">${money(res.economia_maxima_estimada)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela mínima legal</span><span class="metric-val">${money(res.parcela_minima_legal)} (teto PV: ${money(res.limite_pgfn_pequeno_valor)})</span></div>
      <div class="metric-box"><span class="metric-label">Salto exclusão Simples/ano</span><span class="metric-val">${hasSalto ? `+${money(res.salto_tributario_anual_exclusao)}/ano` : money(res.salto_tributario_anual_exclusao)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição da Dívida Consolidada (${esc(res.dias_atraso)} dias de atraso)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Principal</th>
          <th>Multa Mora (${esc(res.multa_mora_pct)}%)</th>
          <th>Juros Selic (${esc(res.juros_selic_pct)}%)</th>
          <th>Encargo PGFN (20%)</th>
          <th>Total Consolidado</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="mono">${money(res.valor_principal)}</td>
          <td class="mono">${money(res.multa_mora_valor)}</td>
          <td class="mono">${money(res.juros_selic_valor)}</td>
          <td class="mono">${money(res.encargo_legal_pgfn_valor)}</td>
          <td class="mono"><strong>${money(res.divida_consolidada_total)}</strong></td>
        </tr>
      </tbody>
    </table>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo de Modalidades (RFB 60x vs. Transação PGFN)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Modalidade</th>
          <th>Elegibilidade</th>
          <th>Desconto</th>
          <th>Entrada</th>
          <th>Valor Final</th>
          <th>Parcelas</th>
          <th>Economia</th>
        </tr>
      </thead>
      <tbody>
        ${modalidadesRows}
      </tbody>
    </table>

    ${exclusaoCallout}

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Minuta Pronto para o Contador / Portal Regularize (Zero-PII)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-parc-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="8" aria-label="Minuta para o contador sobre parcelamento de dívidas">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderUnitEconomicsDifalResults(res) {
  const canais = res.canais || [];
  const hasLoss = (res.quantidade_canais_prejuizo || 0) > 0;
  const bannerCls = hasLoss || res.trava_80_compras_violada ? "red" : res.operacao_interestadual ? "amber" : "green";
  const bannerMsg = hasLoss
    ? `Atenção: ${res.quantidade_canais_prejuizo} canal(is) vendem com prejuízo ao preço de ${money(res.preco_venda_unitario)}. Pior canal: ${res.pior_canal_nome} (${money(res.pior_margem_unitaria)}/un.) vs. melhor canal: ${res.melhor_canal_nome} (${money(res.melhor_margem_unitaria)}/un.).`
    : `Todos os canais operam no azul com CMV efetivo de ${money(res.cmv_efetivo_unitario)}/un. Melhor canal: ${res.melhor_canal_nome} (${money(res.melhor_margem_unitaria)}/un.) vs. ${res.pior_canal_nome} (${money(res.pior_margem_unitaria)}/un.).`;

  const fmtPct = (v) => `${String(v ?? "0.00").replace(".", ",")}%`;

  const canalRows = canais
    .map((c) => {
      const isBest = c.codigo === res.melhor_canal_codigo && c.nome === res.melhor_canal_nome;
      let statusBadge = '<span class="badge badge-green">Na meta</span>';
      if (c.venda_no_prejuizo) {
        statusBadge = '<span class="badge badge-red">Prejuízo</span>';
      } else if (c.abaixo_margem_alvo) {
        statusBadge = '<span class="badge badge-amber">Abaixo meta</span>';
      } else if (isBest) {
        statusBadge = '<span class="badge badge-green">Melhor canal</span>';
      }
      const pctVarSum =
        Number(c.comissao_valor || 0) + Number(c.cupom_valor || 0) + Number(c.antecipacao_valor || 0);
      const fixoSoma =
        Number(c.taxa_fixa_por_item || 0) +
        Number(c.frete_subsidiado_unitario || 0) +
        Number(c.imposto_das_valor || 0);
      const rowStyle = c.venda_no_prejuizo ? ' style="background:rgba(220,38,38,0.06);"' : "";
      const marginStyle = c.venda_no_prejuizo ? ' style="color:#b91c1c;font-weight:700;"' : "";
      const suggestedHtml = c.meta_viavel
        ? `<strong>${money(c.preco_sugerido_margem_alvo)}</strong>`
        : '<span class="badge badge-red">Meta inviável</span>';
      return `
        <tr${rowStyle}>
          <td><strong>${esc(c.nome)}</strong><div style="margin-top:0.2rem;">${statusBadge}</div></td>
          <td class="mono">${money(pctVarSum)} <small>(${fmtPct(c.comissao_pct)} com.)</small></td>
          <td class="mono">${money(fixoSoma)}${res.porte === "me" ? ` <small>(DAS ${money(c.imposto_das_valor)})</small>` : ""}</td>
          <td class="mono">${money(c.custo_total_unitario)}</td>
          <td class="mono"${marginStyle}>${money(c.margem_liquida_unitaria)}<br><small>${fmtPct(c.margem_liquida_pct)}</small></td>
          <td class="mono"${marginStyle}>${money(c.lucro_mensal_estimado)}/mês</td>
          <td class="mono">${money(c.preco_minimo_empate)}</td>
          <td class="mono">${suggestedHtml}</td>
        </tr>
      `;
    })
    .join("");

  const difalCardHtml = res.operacao_interestadual
    ? `<div class="alert-box amber" style="margin-top:0.85rem;">
        <strong>DIFAL Interestadual (${esc(res.uf_origem)} → ${esc(res.uf_destino)}) — STF Tema 517:</strong>
        Alíquota interestadual <strong>${fmtPct(res.aliquota_interestadual_pct)}</strong> vs. interna de destino
        <strong>${fmtPct(res.aliquota_interna_destino_pct)}</strong>${res.fecp_destino_pct !== "0.00" ? ` + FECP <strong>${fmtPct(res.fecp_destino_pct)}</strong>` : ""}.
        Base simples ("por fora"): <strong>${money(res.difal_base_simples_unitario)}/un.</strong> |
        Base dupla ("por dentro"): <strong>${money(res.difal_base_dupla_unitario)}/un.</strong>
        (${res.aplicar_difal_no_cmv ? `incorporado no CMV: ${money(res.difal_aplicado_unitario)}/un.` : "não incorporado ao CMV nesta simulação"}).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Operação Interna (${esc(res.uf_origem)} → ${esc(res.uf_destino)}):</strong>
        Compra e venda dentro da mesma UF (alíquota interna ${fmtPct(res.aliquota_interna_destino_pct)}) — sem incidência de DIFAL interestadual (R$ 0,00).
      </div>`;

  return `
    <h2 class="card-title">Unit Economics por Canal &amp; DIFAL Interestadual (${esc(res.porte.toUpperCase())})</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${hasLoss ? "badge-red" : "badge-green"}">
        ${hasLoss ? `${esc(res.quantidade_canais_prejuizo)} canal(is) no prejuízo` : "Nenhum canal no prejuízo"}
      </span>
      <span class="badge ${res.operacao_interestadual ? "badge-amber" : "badge-blue"}">
        ${res.operacao_interestadual ? `DIFAL ${esc(res.uf_origem)}→${esc(res.uf_destino)}: ${money(res.difal_aplicado_unitario)}/un.` : `Compra interna ${esc(res.uf_origem)}`}
      </span>
      ${
        res.porte === "mei"
          ? `<span class="badge ${res.trava_80_compras_violada ? "badge-red" : "badge-green"}">
              ${res.trava_80_compras_violada ? `Trava 80% MEI violada (${fmtPct(res.razao_compras_faturamento_pct)})` : `Trava 80% MEI OK (${fmtPct(res.razao_compras_faturamento_pct)})`}
            </span>`
          : ""
      }
      ${res.estoura_teto_mei ? '<span class="badge badge-red">Faturamento acima do teto MEI</span>' : ""}
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Melhor canal líquido</span><span class="metric-val">${esc(res.melhor_canal_nome)} (${money(res.melhor_margem_unitaria)}/un.)</span></div>
      <div class="metric-box"><span class="metric-label">Pior canal líquido</span><span class="metric-val">${esc(res.pior_canal_nome)} (${money(res.pior_margem_unitaria)}/un.)</span></div>
      <div class="metric-box"><span class="metric-label">DIFAL aplicado / unid.</span><span class="metric-val">${money(res.difal_aplicado_unitario)} (${esc(res.base_difal_tipo === "base_dupla" ? "Base dupla" : "Base simples")})</span></div>
      <div class="metric-box"><span class="metric-label">CMV efetivo / unid.</span><span class="metric-val">${money(res.cmv_efetivo_unitario)} (${fmtPct(res.razao_compras_faturamento_pct)} da venda)</span></div>
      <div class="metric-box"><span class="metric-label">Faturamento anual est.</span><span class="metric-val">${money(res.faturamento_anual_estimado)} (${esc(res.volume_mensal_estimado)} un./mês)</span></div>
    </div>

    ${difalCardHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Lado a Lado por Canal de Venda (Preço base: ${money(res.preco_venda_unitario)})</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Canal</th>
            <th>Comiss. + Cupom + Antec.</th>
            <th>Fixa + Frete${res.porte === "me" ? " + DAS" : ""}</th>
            <th>Custo Total/un.</th>
            <th>Margem Líq.</th>
            <th>Lucro Mensal</th>
            <th>Empate (0%)</th>
            <th>Preço p/ Meta</th>
          </tr>
        </thead>
        <tbody>
          ${canalRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderRescisaoEquipeResults(res) {
  const t = res.trct;
  const cal = res.calendario_picos;
  const regimeLabelMap = {
    mei: "MEI (3% INSS Patronal)",
    me_anexo_1_2_3_5: "ME Simples (Anexos I/II/III/V)",
    me_anexo_4: "ME Simples Anexo IV (20% CPP + RAT)",
  };
  const tipoDesligLabelMap = {
    sem_justa_causa: "Dispensa Sem Justa Causa",
    pedido_demissao: "Pedido de Demissão",
    acordo_484a: "Acordo Trabalhista (CLT art. 484-A)",
    termino_experiencia: "Término do Contrato de Experiência",
    rescisao_antecipada_experiencia_empregador: "Rescisão Antecipada Experiência (Art. 479)",
  };
  const regimeTitle = regimeLabelMap[res.regime_empregador] || res.regime_empregador;
  const tipoTitle = tipoDesligLabelMap[t.tipo_desligamento] || t.tipo_desligamento;

  const regimeRows = (res.comparativo_regimes ?? [])
    .map((r) => {
      const isSelected = r.regime === res.regime_empregador;
      const rowStyle = isSelected ? ' style="background:#f3f8ff;"' : "";
      const eligBadge = r.elegivel
        ? '<span class="badge badge-green">Elegível</span>'
        : '<span class="badge badge-red">Inelegível</span>';
      return `
        <tr${rowStyle}>
          <td>
            <strong>${esc(r.nome)}</strong>${isSelected ? ' <span class="badge badge-blue">Selecionado</span>' : ""}
            <div style="margin-top:0.2rem;">${eligBadge} <small>${esc(r.motivo_elegibilidade)}</small></div>
          </td>
          <td class="mono">${fmtPct(r.inss_patronal_pct)} + ${fmtPct(r.fgts_pct)}</td>
          <td class="mono">${money(r.desembolso_mensal_caixa_unitario)}</td>
          <td class="mono">${money(r.provisoes_mensais_unitario)}</td>
          <td class="mono"><strong>${money(r.custo_real_mensal_unitario)}</strong><br><small>${esc(r.fator_multiplicador_salario)}x salário</small></td>
          <td class="mono"><strong>${money(r.custo_real_mensal_equipe)}</strong>/mês<br><small>${money(r.custo_real_anual_equipe)}/ano</small></td>
        </tr>
      `;
    })
    .join("");

  const frBannerHtml = res.destrava_fator_r_anexo_iii
    ? `<div class="alert-box green" style="margin-top:0.85rem;">
        <strong>Destrave do Fator R ≥ 28% (Anexo V → Anexo III):</strong>
        Sem a equipe, o Fator R era <strong>${fmtPct(res.fator_r_sem_equipe_pct)}</strong>; com a folha + encargos da equipe, sobe para
        <strong>${fmtPct(res.fator_r_com_equipe_pct)}</strong>! Economia estimada no DAS de <strong>${money(res.economia_mensal_das_fator_r_estimada)}/mês</strong>
        (${money(String(Number(res.economia_mensal_das_fator_r_estimada) * 12))}/ano).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Fator R estimado:</strong> Sem equipe <strong>${fmtPct(res.fator_r_sem_equipe_pct)}</strong> →
        com equipe <strong>${fmtPct(res.fator_r_com_equipe_pct)}</strong>
        ${res.fator_r_com_equipe_pct !== "0.00" ? "(atinge ≥ 28% quando marcada atividade sujeita ao Fator R)." : "."}
      </div>`;

  return `
    <h2 class="card-title">Rescisão (TRCT), Férias, 13º &amp; Custo de Equipe — ${esc(regimeTitle)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(regimeTitle)}</span>
      <span class="badge badge-amber">${esc(tipoTitle)} (Prazo ${esc(t.prazo_pagamento_dias_corridos)}d)</span>
      <span class="badge ${res.destrava_fator_r_anexo_iii ? "badge-green" : "badge-blue"}">
        ${res.destrava_fator_r_anexo_iii ? `Fator R destravado (${fmtPct(res.fator_r_com_equipe_pct)})` : `Equipe: ${esc(res.quantidade_empregados_equipe)} empr.`}
      </span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Desembolso Imediato TRCT</span><span class="metric-val">${money(t.desembolso_imediato_caixa_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto além da provisão</span><span class="metric-val">${money(t.impacto_liquido_alem_provisao)}</span></div>
      <div class="metric-box"><span class="metric-label">Férias da Equipe (gozo+abono)</span><span class="metric-val">${money(cal.desembolso_ferias_equipe)}</span></div>
      <div class="metric-box"><span class="metric-label">Pico 13º Dezembro (Equipe)</span><span class="metric-val">${money(cal.pico_caixa_13_dezembro_equipe)}</span></div>
      <div class="metric-box"><span class="metric-label">Reserva Mensal Anti-Sufoco</span><span class="metric-val">${money(cal.reserva_mensal_recomendada_equipe)}/mês</span></div>
    </div>

    <div class="alert-box amber" style="margin-top:0.85rem;">
      <strong>Calendário Sazonal (Férias &amp; 13º da Equipe):</strong>
      ${esc(cal.regra_fracionamento_resumo)}.
      Férias unitário: gozo (${esc(cal.dias_gozo_ferias)}d) + 1/3 = <strong>${money(cal.ferias_gozo_com_terco_unitario)}</strong>,
      abono (${esc(cal.dias_abono_pecuniario)}d, isento FGTS/INSS) + 1/3 = <strong>${money(cal.abono_pecuniario_com_terco_unitario)}</strong>,
      encargos = <strong>${money(cal.encargos_ferias_unitario)}</strong>.
      Picos de 13º da equipe: Novembro (até 30/11) = <strong>${money(cal.pico_caixa_13_novembro_equipe)}</strong> |
      Dezembro (até 20/12 c/ encargos) = <strong>${money(cal.pico_caixa_13_dezembro_equipe)}</strong>.
    </div>

    ${frBannerHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Detalhamento do TRCT (1 Empregado Desligado — Aviso Legal ${esc(t.dias_aviso_previo_legal)}d / Projeção +${esc(t.avos_projecao_aviso)} avo)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Verba / Encargo no TRCT</th>
            <th>Valor (R$)</th>
            <th>Regra / Observação</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Saldo de salário</td><td class="mono">${money(t.saldo_salario)}</td><td>Dias trabalhados no mês da saída</td></tr>
          <tr><td>Aviso prévio indenizado / art. 479</td><td class="mono">${money(t.aviso_previo_valor)}</td><td>${esc(t.dias_aviso_previo_legal)} dias (Lei 12.506/2011; 50% no acordo 484-A)</td></tr>
          <tr><td>13º salário proporcional</td><td class="mono">${money(t.decimo_terceiro_proporcional)}</td><td>Inclui avos projetados quando indenizado</td></tr>
          <tr><td>Férias vencidas + 1/3</td><td class="mono">${money(t.ferias_vencidas_com_terco)}</td><td>Indenizável inclusive no pedido de demissão</td></tr>
          <tr><td>Férias proporcionais + 1/3</td><td class="mono">${money(t.ferias_proporcionais_com_terco)}</td><td>Súmula 261 TST + projeção do aviso prévio</td></tr>
          <tr><td><strong>Total Bruto das Verbas TRCT</strong></td><td class="mono"><strong>${money(t.total_bruto_verbas_trct)}</strong></td><td>Base para guias e quitação em ${esc(t.prazo_pagamento_dias_corridos)} dias corridos</td></tr>
          <tr><td>FGTS (8% sobre verbas rescisórias)</td><td class="mono">${money(t.fgts_sobre_verbas_rescisao)}</td><td>Saldo base utilizado na multa: ${money(t.saldo_fgts_base_utilizado)}</td></tr>
          <tr><td>Multa rescisória FGTS (${fmtPct(t.multa_fgts_pct)})</td><td class="mono">${money(t.multa_fgts_valor)}</td><td>40% sem justa causa / 20% acordo / 0% pedido</td></tr>
          <tr><td>INSS patronal sobre verbas salariais TRCT</td><td class="mono">${money(t.inss_patronal_rescisao)}</td><td>3% MEI / 0% Anexos I-III-V / CPP+RAT Anexo IV</td></tr>
          <tr style="background:#f9f6ee;"><td><strong>Desembolso Imediato de Caixa Total</strong></td><td class="mono"><strong>${money(t.desembolso_imediato_caixa_total)}</strong></td><td>Provisão mensal acumulada est.: ${money(t.valor_provisionado_estimado)} (Sufoco líquido: ${money(t.impacto_liquido_alem_provisao)})</td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo por Regime (MEI × ME Anexos I/II/III/V × ME Anexo IV — Equipe de ${esc(res.quantidade_empregados_equipe)})</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Regime Tributário</th>
            <th>INSS Patr. + FGTS</th>
            <th>Caixa Mensal/un.</th>
            <th>Provisões/un.</th>
            <th>Custo Real/un.</th>
            <th>Custo Equipe</th>
          </tr>
        </thead>
        <tbody>
          ${regimeRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderCalendarioObrigacoesResults(res) {
  const porteLabelMap = {
    mei_geral: "MEI Geral",
    mei_caminhoneiro: "MEI Caminhoneiro",
    me_simples: "Microempresa (Simples Nacional)",
  };
  const critBadgeMap = {
    critica: '<span class="badge badge-red">Crítica</span>',
    alta: '<span class="badge badge-amber">Alta</span>',
    media: '<span class="badge badge-blue">Média</span>',
  };
  const catLabelMap = {
    tributaria: "Tributária",
    trabalhista: "Trabalhista / DET",
    declaracao: "Declaração",
    reforma_nfse: "NFS-e / IBS-CBS",
    governo: "Compras Públicas",
    perdao_lc238: "Perdão LC 238",
  };
  const porteTitle = porteLabelMap[res.porte_perfil] || res.porte_perfil;
  const fmtIsoToBr = (iso) => {
    const parts = String(iso || "").split("-");
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
  };

  const renderChecklistRows = (items) =>
    (items ?? [])
      .map(
        (it) => `
          <tr>
            <td>
              <strong>${esc(it.titulo)}</strong>
              <div style="margin-top:0.2rem;">
                <span class="badge ${it.obrigatorio_para_perfil ? "badge-green" : "badge-blue"}">
                  ${it.obrigatorio_para_perfil ? "Obrigatório no perfil" : "Preventivo / Opcional"}
                </span>
              </div>
            </td>
            <td>${esc(it.prazo_referencia)}</td>
            <td>${esc(it.acao_pratica)}</td>
            <td>${esc(it.risco_ou_multa)}</td>
            <td>${safeHttpsUrl(it.url_oficial) ? `<a href="${esc(safeHttpsUrl(it.url_oficial))}" target="_blank" rel="noopener">Portal .gov.br</a>` : "—"}</td>
          </tr>
        `,
      )
      .join("");

  const eventRows = (res.eventos ?? [])
    .map(
      (ev) => `
        <tr>
          <td class="mono"><strong>${esc(fmtIsoToBr(ev.data_limite))}</strong><br><small>${esc(ev.competencia)}</small></td>
          <td>${critBadgeMap[ev.criticidade] || ""}<br><small>${esc(catLabelMap[ev.categoria] || ev.categoria)}</small></td>
          <td>
            <strong>${esc(ev.titulo)}</strong>
            <div><small>${esc(ev.descricao)}</small></div>
            <div><small><strong>Risco/Multa:</strong> ${esc(ev.multa_atraso_resumo)}</small></div>
          </td>
          <td><small>${esc(ev.base_legal)}</small></td>
          <td>${safeHttpsUrl(ev.url_oficial) ? `<a href="${esc(safeHttpsUrl(ev.url_oficial))}" target="_blank" rel="noopener">Acessar</a>` : "—"}</td>
        </tr>
      `,
    )
    .join("");

  return `
    <h2 class="card-title">Calendário Fiscal &amp; Trabalhista ${esc(res.ano_calendario)} — ${esc(porteTitle)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(porteTitle)}</span>
      <span class="badge badge-amber">${esc(res.total_eventos)} eventos (${esc(res.eventos_criticos)} críticos)</span>
      <span class="badge badge-green">Alarme .ics: ${esc(res.dias_antecedencia_alerta)}d${res.incluir_alerta_vespera ? " + véspera" : ""}</span>
    </div>

    <div class="ledger-toolbar no-print" style="margin-bottom:0.85rem;">
      <button type="button" class="btn btn-primary" id="btn-download-calendario-ics">
        Baixar Calendário Personalizado (.ics)
      </button>
      <button type="button" class="btn" id="btn-copy-calendario-ics">
        Copiar .ics
      </button>
      <small class="mono">${esc(res.ics_nome_arquivo)}</small>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Total de eventos no ano</span><span class="metric-val">${esc(res.total_eventos)}</span></div>
      <div class="metric-box"><span class="metric-label">Obrigações críticas</span><span class="metric-val">${esc(res.eventos_criticos)}</span></div>
      <div class="metric-box"><span class="metric-label">Mensais vs. periódicos</span><span class="metric-val">${esc(res.total_eventos_mensais)} / ${esc(res.total_eventos_anuais_periodicos)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS-MEI mensal est.</span><span class="metric-val">${res.porte_perfil === "me_simples" ? "PGDAS-D (%)" : money(res.das_mensal_estimado_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Multa mínima atraso decl.</span><span class="metric-val">${money(res.multa_minima_declaracao_atraso)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Checklist Obrigatório — DET (Domicílio Eletrônico Trabalhista)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Verificação DET</th>
            <th>Prazo / Regra</th>
            <th>Ação Prática (.gov.br)</th>
            <th>Risco / Multa</th>
            <th>Canal</th>
          </tr>
        </thead>
        <tbody>
          ${renderChecklistRows(res.checklist_det)}
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Checklist — NFS-e Padrão Nacional 2027 &amp; Documentos Fiscais</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Item Documental</th>
            <th>Prazo / Vigência</th>
            <th>Ação Prática</th>
            <th>Risco / Bloqueio</th>
            <th>Canal</th>
          </tr>
        </thead>
        <tbody>
          ${renderChecklistRows(res.checklist_nfse_nacional)}
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Cronograma Anual Completo (${esc(res.total_eventos)} Datas em Ordem Cronológica)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Data-limite</th>
            <th>Prioridade</th>
            <th>Obrigação &amp; Risco de Atraso</th>
            <th>Base Legal</th>
            <th>Portal</th>
          </tr>
        </thead>
        <tbody>
          ${eventRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderCapitalGiroSplitResults(res) {
  const regimeMap = {
    me_simples_hibrido: "ME Simples Híbrido (IBS/CBS c/ Split)",
    me_simples_unificado: "ME Simples Unificado (DAS mensal)",
    mei_das_fixo: "MEI (DAS fixo mensal)",
  };
  const faseLabel =
    res.fase_reforma === "vigente_2027_2028" ? "Transição 2027–2028" : "Regime Pleno 2033+";
  const pctFmt = (v) => `${String(v ?? "0.00").replace(".", ",")}%`;
  const cicloBadgeCls = res.ciclo_financeiro_dias > 0 ? "badge-amber" : "badge-green";
  const deficitBadgeCls = res.possui_deficit_caixa ? "badge-red" : "badge-green";

  const ctaBox = res.sugerir_credito_oficial_tool13
    ? `
      <div class="alert alert-amber" style="margin:0.75rem 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.65rem;">
        <div>
          <strong>Aperto de Capital de Giro (${money(res.valor_credito_sugerido_tool13)}):</strong>
          o caixa disponível (${money(res.caixa_atual_disponivel)}) não cobre integralmente a virada do Split + reserva mínima (${money(res.reserva_minima_recomendada)}).
        </div>
        <button type="button" class="btn btn-primary" id="btn-ir-credito-oficial">
          Simular ProCred 360 / Pronampe (Ferramenta 13) →
        </button>
      </div>
    `
    : "";

  const projRows = (res.projecao_transicao_3m ?? [])
    .map(
      (p) => `
        <tr>
          <td><strong>${esc(p.rotulo)}</strong></td>
          <td class="mono">${money(p.retencao_split_mes)}</td>
          <td class="mono">${money(p.credito_fornecedor_compensado_mes)}</td>
          <td class="mono">${money(p.pressao_caixa_transicao_mes)}</td>
          <td class="mono">${money(p.geracao_operacional_liquida_mes)}</td>
          <td class="mono"><strong>${money(p.saldo_caixa_final_mes)}</strong></td>
        </tr>
      `,
    )
    .join("");

  return `
    <h2 class="card-title">Capital de Giro (NCG) &amp; Split Payment — LC nº 214/2025</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(regimeMap[res.regime_tributario] || res.regime_tributario)}</span>
      <span class="badge badge-amber">${esc(faseLabel)} (IBS/CBS: ${esc(pctFmt(res.aliquota_ibs_cbs_aplicada_pct))})</span>
      <span class="badge ${cicloBadgeCls}">Ciclo financeiro: ${esc(res.ciclo_financeiro_dias)} dias</span>
      <span class="badge ${deficitBadgeCls}">${res.possui_deficit_caixa ? `Déficit: ${money(res.valor_credito_sugerido_tool13)}` : "Caixa Cobre Transição"}</span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Ciclo Financeiro (PME+PMR-PMP)</span><span class="metric-val">${esc(res.ciclo_financeiro_dias)} dias (Op. ${esc(res.ciclo_operacional_dias)}d)</span></div>
      <div class="metric-box"><span class="metric-label">NCG Clássica (Antes Split)</span><span class="metric-val">${money(res.ncg_antes_split)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto Split Payment</span><span class="metric-val">+${money(res.impacto_split_na_ncg)}</span></div>
      <div class="metric-box"><span class="metric-label">NCG Total Após Split</span><span class="metric-val">${money(res.ncg_apos_split)}</span></div>
      <div class="metric-box"><span class="metric-label">Reserva Mín. / Déficit</span><span class="metric-val">${money(res.reserva_minima_recomendada)} / ${money(res.deficit_capital_giro)}</span></div>
    </div>

    ${ctaBox}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição da NCG, Float Tributário &amp; Liquidez</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Indicador Financeiro / Tributário</th>
            <th>Base / Regra</th>
            <th>Valor / Saldo</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Contas a Receber Estimadas</td><td>Faturamento (${money(res.faturamento_mensal)}) × PMR</td><td class="mono">${money(res.contas_a_receber_estimadas)}</td></tr>
          <tr><td>Estoques Estimados</td><td>CMV (${money(res.cmv_mensal)}) × PME</td><td class="mono">${money(res.estoques_estimados)}</td></tr>
          <tr><td>(-) Fornecedores a Pagar</td><td>CMV × PMP</td><td class="mono">-${money(res.fornecedores_a_pagar_estimados)}</td></tr>
          <tr><td><strong>(=) NCG Clássica (Antes do Split)</strong></td><td>Receber + Estoques − Fornecedores</td><td class="mono"><strong>${money(res.ncg_antes_split)}</strong></td></tr>
          <tr><td>(+) Perda de Float Tributário no Split</td><td>Mix eletrônico ${esc(pctFmt(res.pct_meios_eletronicos_split))} (fora Split: ${esc(pctFmt(res.pct_vendas_dinheiro_fora_split))})</td><td class="mono">${money(res.perda_float_tributario_ncg)}</td></tr>
          <tr><td>(+) Trava de Crédito de Fornecedores</td><td>Crédito IBS/CBS mensal (${money(res.ibs_cbs_credito_fornecedores_mensal)})</td><td class="mono">${money(res.trava_credito_fornecedores_ncg)}</td></tr>
          <tr><td><strong>(=) Impacto Total do Split na NCG</strong></td><td>Se regime híbrido nesta fase (ref.): ${money(res.impacto_split_se_hibrido_referencia)}</td><td class="mono"><strong>+${money(res.impacto_split_na_ncg)}</strong></td></tr>
          <tr><td><strong>(=) NCG Total Após Split Payment</strong></td><td>Necessidade estrutural de giro</td><td class="mono"><strong>${money(res.ncg_apos_split)}</strong></td></tr>
          <tr><td>IBS/CBS Retido Bruto → Líquido</td><td>Bruto ${money(res.ibs_cbs_bruto_retido_mensal)} − Crédito ${money(res.ibs_cbs_credito_fornecedores_mensal)}</td><td class="mono">${money(res.ibs_cbs_liquido_mensal)}</td></tr>
          <tr><td>Tributo Mensal Total Estimado</td><td>DAS / DAS Residual + IBS/CBS Líquido</td><td class="mono">${money(res.tributo_mensal_total_estimado)}</td></tr>
          <tr><td>Reserva Mínima Recomendada vs. Caixa</td><td>NCG positiva + Desp. Fixas (${money(res.despesas_fixas_mensais)}) vs. Caixa ${money(res.caixa_atual_disponivel)}</td><td class="mono">${money(res.reserva_minima_recomendada)} (Menor saldo 3m: ${money(res.menor_saldo_caixa_transicao)})</td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Projeção de Caixa na Virada do Split Payment (3 Primeiros Meses)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Período</th>
            <th>Retenção Split</th>
            <th>Crédito Compensado</th>
            <th>Pressão Transição</th>
            <th>Geração Líq. Mensal</th>
            <th>Saldo Caixa Final</th>
          </tr>
        </thead>
        <tbody>
          ${projRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderValidadorXmlResults(res) {
  const statusMap = {
    aprovado_sem_erros: { label: "Aprovado sem Erros Estruturais", cls: "badge-green" },
    atencao_pendencias: { label: "Atenção — Há Alertas / Segregação", cls: "badge-amber" },
    inconsistente_risco_rejeicao: {
      label: "Inconsistente — Risco de Rejeição / Glosa",
      cls: "badge-red",
    },
  };
  const stInfo = statusMap[res.status_geral] || { label: res.status_geral, cls: "badge-blue" };
  const docLabels = {
    nfe: "NF-e (mod. 55)",
    nfce: "NFC-e (mod. 65)",
    nfse_nacional: "NFS-e Padrão Nacional",
  };

  const diagRows = (res.diagnosticos ?? [])
    .map((d) => {
      const sevCls =
        d.severidade === "erro"
          ? "badge-red"
          : d.severidade === "alerta"
            ? "badge-amber"
            : "badge-green";
      const sevTxt =
        d.severidade === "erro" ? "ERRO" : d.severidade === "alerta" ? "ALERTA" : "OK";
      const refTxt = d.item_referencia !== null && d.item_referencia !== undefined
        ? `Item ${d.item_referencia}`
        : "Documento";
      return `
        <tr>
          <td><span class="badge ${sevCls}">${sevTxt}</span></td>
          <td class="mono">${esc(refTxt)}<br /><small>${esc(d.categoria)}</small></td>
          <td>
            <strong>${esc(d.titulo)}</strong><br />
            <small>${esc(d.detalhe)}</small>
          </td>
          <td>
            <small>${esc(d.recomendacao)}</small><br />
            <small style="color:var(--ink-muted);"><em>${esc(d.base_legal)}</em></small>
          </td>
        </tr>
      `;
    })
    .join("");

  const segC =
    toCents(res.receita_monofasica_identificada || "0.00") +
    toCents(res.receita_icms_st_identificada || "0.00") +
    toCents(res.receita_monofasico_e_st_identificada || "0.00") +
    toCents(res.receita_iss_retido_identificada || "0.00");

  const ctaBox =
    res.alerta_bitributacao_pgdas_tool16 || segC > 0n
      ? `<div class="alert-box amber" style="margin:0.75rem 0;">
          <strong>Segregação PGDAS-D identificada (${money(centsToFixed(segC))}):</strong> Monofásicos PIS/COFINS, ICMS-ST ou ISS retido presentes neste XML permitem reduzir o DAS (e recuperar últimos 60 meses).
          <div style="margin-top:0.45rem;">
            <button type="button" class="btn btn-sm btn-primary" id="btn-xml-goto-pgdas">
              Simular Economia no PGDAS-D (Ferramenta 16) →
            </button>
          </div>
        </div>`
      : "";

  return `
    <h2 class="card-title">Diagnóstico Offline do XML — ${esc(docLabels[res.tipo_documento] || res.tipo_documento)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${stInfo.cls}">${esc(stInfo.label)}</span>
      <span class="badge badge-blue">Competência: ${esc(res.ano_competencia)}</span>
      <span class="badge ${res.possui_bloco_ibs_cbs ? "badge-green" : "badge-amber"}">
        Bloco &lt;IBSCBS&gt;: ${res.possui_bloco_ibs_cbs ? "Presente" : "Ausente"}
      </span>
      <span class="badge badge-green">Zero-PII em Memória</span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Valor Auditado</span><span class="metric-val">${money(res.valor_total_documento)}</span></div>
      <div class="metric-box"><span class="metric-label">Erros / Alertas / OK</span><span class="metric-val">${esc(res.total_erros)} / ${esc(res.total_alertas)} / ${esc(res.total_ok)}</span></div>
      <div class="metric-box"><span class="metric-label">Monofásico PIS/COFINS</span><span class="metric-val">${money(res.receita_monofasica_identificada)}</span></div>
      <div class="metric-box"><span class="metric-label">ICMS-ST / Ambos</span><span class="metric-val">${money(res.receita_icms_st_identificada)} / ${money(res.receita_monofasico_e_st_identificada)}</span></div>
      <div class="metric-box"><span class="metric-label">ISS Retido / Normal</span><span class="metric-val">${money(res.receita_iss_retido_identificada)} / ${money(res.receita_tributacao_normal_estimada)}</span></div>
    </div>

    ${ctaBox}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Regras Auditadas (CRT, CSOSN × CFOP, NFS-e, Monofásicos/ST &amp; IBS/CBS)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Escopo</th>
            <th>Diagnóstico</th>
            <th>Ação Recomendada &amp; Base Legal</th>
          </tr>
        </thead>
        <tbody>
          ${diagRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

function renderRaioXResults(res) {
  const saudeMap = {
    critico: { cls: "badge-red", label: "Saúde Crítica — Ação Imediata" },
    atencao: { cls: "badge-amber", label: "Atenção Necessária" },
    saudavel: { cls: "badge-green", label: "Situação Regular / Saudável" },
  };
  const sg = saudeMap[res.saude_geral] || { cls: "badge-blue", label: res.saude_geral };
  const scoreColor =
    res.saude_geral === "critico"
      ? "var(--civic-red, #c53030)"
      : res.saude_geral === "atencao"
        ? "var(--civic-amber, #b7791f)"
        : "var(--civic-green)";

  const sevLabels = {
    critico: { cls: "badge-red", label: "CRÍTICO" },
    alto: { cls: "badge-amber", label: "ALTO" },
    moderado: { cls: "badge-blue", label: "MODERADO" },
    baixo: { cls: "badge-green", label: "BAIXO" },
  };
  const renderCard = (item, isEconomy) => {
    const sv = sevLabels[item.severidade] || { cls: "badge-blue", label: item.severidade };
    const cardCls = isEconomy
      ? "raiox-action-card is-economia"
      : item.severidade === "critico"
        ? "raiox-action-card is-critico"
        : "raiox-action-card";
    const impactC = toCents(item.impacto_financeiro_anual_brl || "0.00");
    const impactTxt =
      impactC > 0n
        ? `${isEconomy ? "Economia" : "Impacto"}: ${money(item.impacto_financeiro_anual_brl)}/ano`
        : "Sem custo direto apurado";
    return `
      <article class="${cardCls}">
        <div class="raiox-card-head">
          <span class="badge ${sv.cls}">${esc(sv.label)}</span>
          <span class="mono" style="font-size:0.78rem;color:var(--ink-secondary);">${esc(impactTxt)}</span>
        </div>
        <h4 class="raiox-card-title">${esc(item.titulo)}</h4>
        <p class="raiox-card-desc">${esc(item.resumo)}</p>
        <small style="color:var(--ink-muted);font-size:0.74rem;">${esc(item.base_legal)}</small>
        <div class="raiox-action-row no-print">
          <span style="font-size:0.74rem;color:var(--ink-muted);">Módulo: ${esc(item.modulo_origem)}</span>
          <button type="button" class="btn btn-sm btn-primary" data-raiox-frag="${esc(item.deep_link_fragment)}">
            Aprofundar no módulo →
          </button>
        </div>
      </article>
    `;
  };

  const riscosHtml = (res.top_3_riscos ?? []).length
    ? `<div class="raiox-action-grid">${res.top_3_riscos.map((it) => renderCard(it, false)).join("")}</div>`
    : `<div class="alert-box green">Nenhum risco fiscal ou trabalhista relevante detectado para os parâmetros informados.</div>`;

  const economiasHtml = (res.top_3_economias ?? []).length
    ? `<div class="raiox-action-grid">${res.top_3_economias.map((it) => renderCard(it, true)).join("")}</div>`
    : `<div class="alert-box blue">Nenhuma economia incremental adicional identificada com os dados atuais.</div>`;

  const modStatusMap = {
    critico: { cls: "badge-red", label: "CRÍTICO" },
    atencao: { cls: "badge-amber", label: "ATENÇÃO" },
    ok: { cls: "badge-green", label: "OK" },
    nao_aplicavel: { cls: "badge-blue", label: "N/A" },
  };
  const modRows = (res.modulos ?? [])
    .map((m) => {
      const st = modStatusMap[m.status] || { cls: "badge-blue", label: m.status };
      const btn = m.deep_link_fragment
        ? `<button type="button" class="btn btn-sm" data-raiox-frag="${esc(m.deep_link_fragment)}">Abrir →</button>`
        : "—";
      return `
        <tr>
          <td><span class="badge ${st.cls}">${esc(st.label)}</span></td>
          <td><strong>${esc(m.titulo)}</strong><br /><small>${esc(m.resumo)}</small></td>
          <td class="mono">${esc(m.indicador_chave)}</td>
          <td class="no-print">${btn}</td>
        </tr>
      `;
    })
    .join("");

  const prazosHtml = (res.proximos_prazos_criticos ?? []).length
    ? `<h3 style="margin:0.9rem 0 0.35rem;font-size:0.95rem;">Próximos Prazos Críticos</h3>
       <ul class="cite-list">${res.proximos_prazos_criticos
         .map(
           (p) =>
             `<li><strong>${esc(p.descricao)}</strong> (${esc(p.prazo_quantidade)} ${esc(p.unidade)}${
               p.data_limite ? ` · até ${esc(p.data_limite)}` : ""
             }) — <em>${esc(p.base_legal)}</em></li>`,
         )
         .join("")}</ul>`
    : "";

  return `
    <h2 class="card-title">Raio-X Completo MEI/ME — Plano de Ação Priorizado</h2>
    <div class="raiox-score-banner">
      <div>
        <div class="raiox-score-circle" style="color:${scoreColor};">
          <span>${esc(res.score_saude_fiscal)}</span><small style="font-size:0.92rem;color:var(--ink-muted);">/100</small>
        </div>
        <div style="margin-top:0.25rem;">
          <span class="badge ${sg.cls}">${esc(sg.label)}</span>
          <span class="badge badge-blue">Vigência: ${esc(res.versao_tabela)}</span>
          ${res.provisorio ? `<span class="badge badge-amber">Regra Provisória</span>` : ""}
        </div>
      </div>
      <div class="no-print" style="display:flex;gap:0.45rem;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm btn-primary" id="btn-rx-print">Imprimir Dossiê A4</button>
      </div>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Faturamento 12m</span><span class="metric-val">${money(res.faturamento_12m)}</span></div>
      <div class="metric-box"><span class="metric-label">Média Mensal</span><span class="metric-val">${money(res.faturamento_mensal_medio)}</span></div>
      <div class="metric-box"><span class="metric-label">Módulos Executados</span><span class="metric-val">${esc(res.total_modulos_executados)} / ${(res.modulos ?? []).length}</span></div>
      <div class="metric-box"><span class="metric-label">Risco Top 3 / Ano</span><span class="metric-val">${money(res.risco_financeiro_anual_top3)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia Top 3 / Ano</span><span class="metric-val">${money(res.economia_potencial_anual_top3)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.98rem;">Top 3 Riscos Urgentes (${esc(res.total_riscos_identificados)} identificados)</h3>
    ${riscosHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.98rem;">Top 3 Economias Imediatas em R$ (${esc(res.total_economias_identificadas)} identificadas)</h3>
    ${economiasHtml}

    <h3 style="margin:0.9rem 0 0.3rem;font-size:0.96rem;">Módulos Orquestrados (14 Regras Determinísticas)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Módulo &amp; Síntese</th>
            <th>Indicador-Chave</th>
            <th class="no-print">Simular</th>
          </tr>
        </thead>
        <tbody>
          ${modRows}
        </tbody>
      </table>
    </div>

    ${prazosHtml}

    <div style="margin:0.95rem 0;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.35rem;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:0.95rem;">Minuta Zero-PII p/ Contador ou Protocolo</h3>
        <button type="button" class="btn btn-sm no-print" id="btn-rx-copy-minuta">Copiar Minuta</button>
      </div>
      <textarea id="rx-minuta-text" class="protocol-textarea" readonly rows="10" aria-label="Minuta consolidada zero-PII para contador">${esc(res.minuta_dossie_contador)}</textarea>
    </div>

    ${renderAlertsAndFooter(res)}
  `;
}

function buildCurrentShareUrl() {
  const rawInput = readToolInput(ACTIVE_TOOL);
  const payload = ACTIVE_TOOL === "livro-caixa" ? compactLivroCaixaForShare(rawInput) : rawInput;
  const frag = serializeShareFragment(ACTIVE_TOOL, getRefDate(), payload);
  const fullUrl = `${window.location.origin}${window.location.pathname}${frag}`;
  return { frag, fullUrl };
}

function refreshPrintDossier() {
  const headerEl = document.getElementById("print-dossier-header");
  const footerEl = document.getElementById("print-dossier-footer");
  if (!headerEl && !footerEl) return;

  let shareUrl = "";
  try {
    shareUrl = buildCurrentShareUrl().fullUrl;
  } catch {
    shareUrl = "";
  }

  const chkPrintQr = document.getElementById("chk-print-qr");
  const includeQr = chkPrintQr ? Boolean(chkPrintQr.checked) : true;
  const refSelect = document.getElementById("ref-date-select");
  const selectedOpt = refSelect?.selectedOptions?.[0];
  const refDateLabel = selectedOpt ? selectedOpt.textContent.trim() : getRefDate();
  const versionBadge =
    document.getElementById("active-version-badge")?.textContent?.trim() || "";
  const activePanel = document.getElementById(`form-panel-${ACTIVE_TOOL}`);
  const paramsSummary = collectPanelParameters(activePanel);

  populatePrintDossier({
    headerEl,
    footerEl,
    toolTitle: TOOL_TITLES[ACTIVE_TOOL] || "Simulação MEI / ME",
    versionLabel: versionBadge,
    refDateLabel,
    paramsSummary,
    shareUrl,
    includeQr,
    legalNotice: LAST_RESULT?.aviso_legal || "",
    generatedAtLabel: new Date().toLocaleString("pt-BR"),
  });
}

function refreshOpenSharePanel() {
  const sharePanel = document.getElementById("share-panel");
  const qrSlot = document.getElementById("share-qr-slot");
  const urlBox = document.getElementById("share-url-text");
  if (!sharePanel || sharePanel.hidden) return;

  try {
    const { frag, fullUrl } = buildCurrentShareUrl();
    window.history.replaceState(null, "", frag);
    urlBox.textContent = fullUrl;
    renderShareQrInto(qrSlot, fullUrl, { size: 152 });
  } catch (err) {
    qrSlot.replaceChildren();
    urlBox.textContent =
      err?.message || "Não foi possível gerar link com os dados informados.";
  }
}

function refreshOpenProtocolPanel() {
  const protocolPanel = document.getElementById("protocol-panel");
  const textarea = document.getElementById("protocol-draft-text");
  if (!protocolPanel || protocolPanel.hidden || !textarea) return;

  const refSelect = document.getElementById("ref-date-select");
  const selectedOpt = refSelect?.selectedOptions?.[0];
  const refDateLabel = selectedOpt ? selectedOpt.textContent.trim() : getRefDate();
  const versionBadge =
    document.getElementById("active-version-badge")?.textContent?.trim() || "";
  const activePanel = document.getElementById(`form-panel-${ACTIVE_TOOL}`);
  const paramsSummary = collectPanelParameters(activePanel);

  textarea.value = buildProtocolText({
    toolId: ACTIVE_TOOL,
    toolTitle: TOOL_TITLES[ACTIVE_TOOL] || "Simulação MEI / ME",
    refDateLabel,
    versionLabel: versionBadge,
    paramsSummary,
    result: LAST_RESULT,
  });
}

function pinCurrentScenarioAsA() {
  if (!LAST_RESULT) return;
  const refSelect = document.getElementById("ref-date-select");
  const refLabel = refSelect?.selectedOptions?.[0]?.textContent?.trim() || getRefDate();
  const metrics = extractComparableMetrics(ACTIVE_TOOL, LAST_RESULT);
  PINNED_SCENARIOS.set(ACTIVE_TOOL, {
    toolId: ACTIVE_TOOL,
    label: `Cenário A (${refLabel.split("(")[0].trim()} · Tab. ${LAST_RESULT.versao_tabela})`,
    refDate: getRefDate(),
    versao_tabela: LAST_RESULT.versao_tabela || "",
    metrics,
  });
  renderComparePanel();
  document.getElementById("compare-panel")?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
}

function renderComparePanel() {
  const comparePanel = document.getElementById("compare-panel");
  const wrapPrint = document.getElementById("wrap-print-compare");
  const chkPrint = document.getElementById("chk-print-compare");
  const pinBtn = document.getElementById("btn-pin-scenario");
  if (!comparePanel) return;

  const pinA = PINNED_SCENARIOS.get(ACTIVE_TOOL);
  if (!pinA || !LAST_RESULT) {
    comparePanel.hidden = true;
    comparePanel.innerHTML = "";
    if (wrapPrint) wrapPrint.hidden = true;
    if (pinBtn) pinBtn.textContent = "Fixar Cenário A (Comparar)";
    return;
  }

  const refSelect = document.getElementById("ref-date-select");
  const refLabel = refSelect?.selectedOptions?.[0]?.textContent?.trim() || getRefDate();
  const currentB = {
    toolId: ACTIVE_TOOL,
    label: `Cenário B (${refLabel.split("(")[0].trim()} · Tab. ${LAST_RESULT.versao_tabela})`,
    refDate: getRefDate(),
    versao_tabela: LAST_RESULT.versao_tabela || "",
    metrics: extractComparableMetrics(ACTIVE_TOOL, LAST_RESULT),
  };

  const diff = comparePinnedScenario(pinA, currentB);
  const rowsHtml = diff.rows
    .map(
      (r) => `
      <tr>
        <td>${esc(r.label)}</td>
        <td class="mono">${esc(r.valueAFormatted)}</td>
        <td class="mono">${esc(r.valueBFormatted)}</td>
        <td class="mono delta-${esc(r.tone)}">${esc(r.deltaFormatted)}</td>
        <td class="mono delta-${esc(r.tone)}">${esc(r.pctFormatted)}</td>
      </tr>`,
    )
    .join("");

  comparePanel.innerHTML = `
    <div class="compare-head">
      <div>
        <strong>Comparativo Lado a Lado: ${esc(diff.labelA)} × ${esc(diff.labelB)}</strong>
        <div style="font-size:0.76rem;color:var(--ink-muted);">Altere parâmetros ou vigência acima para atualizar o Cenário B em tempo real (apenas em memória).</div>
      </div>
      <div class="compare-actions no-print">
        <button type="button" id="btn-update-pin-a" class="btn btn-sm">Atualizar A</button>
        <button type="button" id="btn-clear-pin-a" class="btn btn-sm">Limpar A</button>
      </div>
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th>Indicador</th>
          <th>${esc(diff.labelA)}</th>
          <th>${esc(diff.labelB)}</th>
          <th>Variação</th>
          <th>Δ %</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
  comparePanel.hidden = false;
  if (wrapPrint) wrapPrint.hidden = false;
  if (chkPrint) {
    comparePanel.classList.toggle("print-hide-compare", !chkPrint.checked);
  }
  if (pinBtn) pinBtn.textContent = "Re-fixar Cenário A";

  document.getElementById("btn-update-pin-a")?.addEventListener("click", pinCurrentScenarioAsA);
  document.getElementById("btn-clear-pin-a")?.addEventListener("click", () => {
    PINNED_SCENARIOS.delete(ACTIVE_TOOL);
    renderComparePanel();
  });
}

function renderCompanionLinks(toolId) {
  const slot = document.getElementById("companion-links-slot");
  if (!slot) return;
  const links = getCompanionDireitosBrLinks(toolId);
  if (!links.length) {
    slot.innerHTML = "";
    slot.hidden = true;
    return;
  }
  slot.hidden = false;
  slot.innerHTML = `
    <div class="companion-strip-title">Simuladores Complementares no Portal Irmão (direitos-br — zero-PII):</div>
    <div class="companion-grid">
      ${links
        .map((l) => {
          const safeUrl = safeHttpsUrl(l.url);
          if (!safeUrl) return "";
          return `
          <a class="companion-link" href="${esc(safeUrl)}" target="_blank" rel="noopener">
            <strong>${esc(l.title)} ↗</strong>
            <span>${esc(l.subtitle)}</span>
          </a>`;
        })
        .join("")}
    </div>
  `;
}

function runActiveTool() {
  if (!PARAMS_PAYLOAD || !ANEXO_CATALOG) return;
  const root = document.getElementById("results-root");
  try {
    runActiveToolInner(root);
  } catch (err) {
    if (root) {
      root.innerHTML = `<div class="alert-box red">Verifique os valores informados: ${esc(err?.message ?? err)}</div>`;
    }
  }
}

function runActiveToolInner(root) {
  const refDate = getRefDate();
  const input = readToolInput(ACTIVE_TOOL);

  if (ACTIVE_TOOL === "cnae") {
    LAST_RESULT = evaluateCnaeMei(input, PARAMS_PAYLOAD, ANEXO_CATALOG, refDate);
    root.innerHTML = renderCnaeResults(LAST_RESULT);
    for (const btn of root.querySelectorAll("[data-use-cat]")) {
      btn.addEventListener("click", () => {
        const cat = btn.getAttribute("data-use-cat");
        document.getElementById("desenq-categoria").value = cat;
        document.getElementById("preco-cat").value = cat;
        switchTool("desenquadramento");
      });
    }
    for (const btn of root.querySelectorAll("[data-cnae-pncp]")) {
      btn.addEventListener("click", () => {
        const cnaeVal = btn.getAttribute("data-cnae-pncp") || "";
        const qEl = document.getElementById("pncp-cnae-query");
        const grpEl = document.getElementById("pncp-cnae-group");
        const sortEl = document.getElementById("pncp-sort");
        const panelEl = document.getElementById("pncp-radar-panel");
        if (qEl) qEl.value = cnaeVal;
        if (grpEl) grpEl.value = "all";
        if (sortEl && cnaeVal) sortEl.value = "cnae_match";
        if (panelEl) panelEl.open = true;
        PNCP_VISIBLE_LIMIT = 20;
        switchTool("compras-publicas");
        if (PNCP_BOOTSTRAPPED) {
          renderPncpNoticeList();
        } else {
          void ensurePncpLoaded();
        }
        panelEl?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      });
    }
  } else if (ACTIVE_TOOL === "desenquadramento") {
    LAST_RESULT = evaluateDesenquadramentoMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderDesenquadramentoResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "perdao") {
    LAST_RESULT = evaluatePerdaoDividasMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderPerdaoResults(LAST_RESULT);
    const icsBtn = document.getElementById("btn-perdao-ics");
    if (icsBtn) {
      icsBtn.addEventListener("click", () => {
        const content = buildPerdao2027Ics(LAST_RESULT.cronograma_6_meses_2027);
        triggerIcsDownload("perdao-mei-6-das-2027.ics", content);
      });
    }
  } else if (ACTIVE_TOOL === "funcionario") {
    LAST_RESULT = evaluateFuncionarioMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderFuncionarioResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "preco-nfse") {
    LAST_RESULT = evaluatePrecoNfseMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderPrecoNfseResults(LAST_RESULT);
    document.getElementById("btn-preco-open-lc")?.addEventListener("click", () => {
      switchTool("livro-caixa");
    });
  } else if (ACTIVE_TOOL === "compras-publicas") {
    LAST_RESULT = evaluateComprasPublicasMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderComprasPublicasResults(LAST_RESULT);
    if (!PNCP_BOOTSTRAPPED) {
      void ensurePncpLoaded();
    }
  } else if (ACTIVE_TOOL === "irpf-mei") {
    LAST_RESULT = evaluateIrpfMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderIrpfMeiResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "fator-r") {
    LAST_RESULT = evaluateFatorRMe(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderFatorRResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "previdencia-mei") {
    LAST_RESULT = evaluatePrevidenciaMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderPrevidenciaMeiResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "reforma-tributaria") {
    LAST_RESULT = evaluateReformaTributariaMe(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderReformaTributariaResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "exportacao-servicos") {
    LAST_RESULT = evaluateExportacaoServicos(input, PARAMS_PAYLOAD, ANEXO_CATALOG, refDate);
    root.innerHTML = renderExportacaoServicosResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "conflitos-mei") {
    LAST_RESULT = evaluateConflitosMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderConflitosMeiResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "credito-mei") {
    LAST_RESULT = evaluateCreditoOficialMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderCreditoOficialResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "livro-caixa") {
    LAST_RESULT = computeLivroCaixaSummary(input, PARAMS_PAYLOAD, refDate);
    for (const m of LAST_RESULT.meses) {
      const cell = document.querySelector(`[data-lc-row-total="${m.mes}"]`);
      if (cell) cell.textContent = money(m.total_mes);
    }
    root.innerHTML = renderLivroCaixaResults(LAST_RESULT);
    document.getElementById("btn-lc-send-desenq")?.addEventListener("click", () => {
      const catMap = {
        misto: "comercio_e_servicos",
        comercio: "comercio_industria",
        caminhoneiro: "caminhoneiro_icms",
        transporte_passageiros: "servicos",
        servicos: "servicos",
      };
      const mesesMov = Math.max(1, Math.min(12, LAST_RESULT.meses_com_movimento || 12));
      applyToolState("desenquadramento", getRefDate(), {
        categoria: catMap[LAST_RESULT.categoria_mei] || "servicos",
        faturamento_acumulado_ano: LAST_RESULT.receita_bruta_total_anual,
        compras_mercadorias_ano: LAST_RESULT.compras_mercadorias_total,
        meses_atividade_no_ano: mesesMov,
        meses_decorridos: mesesMov,
        despesas_operacionais_anuais: LAST_RESULT.despesas_comprovadas_total,
        anexo_me_destino: "automatico",
        custo_contabilidade_mensal_me: "350",
        ano_abertura: false,
        fator_r_atingivel: true,
      });
    });
    document.getElementById("btn-lc-send-irpf")?.addEventListener("click", () => {
      const atvMap = {
        comercio: "comercio_industria_carga",
        caminhoneiro: "comercio_industria_carga",
        transporte_passageiros: "transporte_passageiros",
        misto: "servicos",
        servicos: "servicos",
      };
      const despTot =
        toCents(LAST_RESULT.compras_mercadorias_total) +
        toCents(LAST_RESULT.despesas_comprovadas_total);
      applyToolState("irpf-mei", getRefDate(), {
        atividade: atvMap[LAST_RESULT.categoria_mei] || "servicos",
        receita_bruta_anual: LAST_RESULT.receita_bruta_total_anual,
        despesas_comprovadas_anuais: centsToFixed(despTot),
        possui_escrituracao_contabil: false,
        outros_rendimentos_tributaveis_anuais: "0",
        contribuicao_previdenciaria_anual: "0",
        dependentes: 0,
        outras_deducoes_legais_anuais: "0",
        custo_anual_contador_escrituracao: "2400",
      });
    });
  } else if (ACTIVE_TOOL === "guia-mei") {
    LAST_RESULT = evaluateGuiaOperacaoMei(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderGuiaMeiResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "segregacao-pgdas") {
    LAST_RESULT = evaluateSegregacaoPgdas(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderSegregacaoPgdasResults(LAST_RESULT);
    document.getElementById("btn-copy-seg-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(LAST_RESULT.minuta_contador);
        const btn = document.getElementById("btn-copy-seg-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (ACTIVE_TOOL === "simples-vs-presumido") {
    LAST_RESULT = evaluateSimplesVsPresumido(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderSimplesVsPresumidoResults(LAST_RESULT);
    document.getElementById("btn-sp-goto-reforma")?.addEventListener("click", () => {
      switchTool("reforma-tributaria");
    });
    document.getElementById("btn-sp-goto-fator-r")?.addEventListener("click", () => {
      switchTool("fator-r");
    });
    document.getElementById("btn-copy-sp-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(LAST_RESULT.minuta_contador);
        const btn = document.getElementById("btn-copy-sp-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (ACTIVE_TOOL === "nanoempreendedor") {
    LAST_RESULT = evaluateNanoempreendedor(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderNanoempreendedorResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "retirada-socios-me") {
    LAST_RESULT = evaluateRetiradaSociosMe(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderRetiradaSociosMeResults(LAST_RESULT);
    document.getElementById("btn-copy-ret-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(LAST_RESULT.minuta_contador);
        const btn = document.getElementById("btn-copy-ret-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (ACTIVE_TOOL === "parcelamento-dividas") {
    LAST_RESULT = evaluateParcelamentoDividas(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderParcelamentoDividasResults(LAST_RESULT);
    document.getElementById("btn-copy-parc-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(LAST_RESULT.minuta_contador);
        const btn = document.getElementById("btn-copy-parc-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (ACTIVE_TOOL === "unit-economics-difal") {
    LAST_RESULT = evaluateUnitEconomicsDifal(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderUnitEconomicsDifalResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "rescisao-equipe") {
    LAST_RESULT = evaluateRescisaoEquipe(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderRescisaoEquipeResults(LAST_RESULT);
  } else if (ACTIVE_TOOL === "calendario-obrigacoes") {
    LAST_RESULT = evaluateCalendarioObrigacoes(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderCalendarioObrigacoesResults(LAST_RESULT);
    document.getElementById("btn-download-calendario-ics")?.addEventListener("click", () => {
      triggerIcsDownload(LAST_RESULT.ics_nome_arquivo, LAST_RESULT.ics_conteudo);
    });
    document.getElementById("btn-copy-calendario-ics")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(LAST_RESULT.ics_conteudo);
        const btn = document.getElementById("btn-copy-calendario-ics");
        if (btn) btn.textContent = "ICS copiado!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (ACTIVE_TOOL === "capital-de-giro-split") {
    LAST_RESULT = evaluateCapitalGiroSplit(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderCapitalGiroSplitResults(LAST_RESULT);
    document.getElementById("btn-ir-credito-oficial")?.addEventListener("click", () => {
      const sug = LAST_RESULT?.valor_credito_sugerido_tool13 || "20000.00";
      const sugC = toCents(sug);
      const valC = sugC < 100000n ? 100000n : sugC;
      const fatAnualC = toCents(LAST_RESULT?.faturamento_mensal || "40000.00") * 12n;
      applyToolState("credito-mei", getRefDate(), {
        porte: LAST_RESULT?.regime_tributario === "mei_das_fixo" ? "mei" : "me",
        faturamento_anual_declarado: centsToFixed(fatAnualC),
        valor_desejado: centsToFixed(valC),
        prazo_meses: 36,
        carencia_meses: 3,
        sistema: "price",
        lideranca_feminina_ou_selo_mulher: false,
        saldo_devedor_pronampe_ativo: "0",
        taxa_selic_anual_pct: null,
        taxa_mercado_mensal_pct: null,
        pedido_taxa_antecipada_intermediario: false,
      });
    });
  } else if (ACTIVE_TOOL === "validador-xml") {
    LAST_RESULT = evaluateValidadorXml(input, PARAMS_PAYLOAD, refDate);
    root.innerHTML = renderValidadorXmlResults(LAST_RESULT);
    document.getElementById("btn-xml-goto-pgdas")?.addEventListener("click", () => {
      const r = LAST_RESULT;
      if (!r) return;
      const isServ = r.tipo_documento === "nfse_nacional";
      const recNormC = toCents(r.receita_tributacao_normal_estimada || "0.00");
      const recMonoC = toCents(r.receita_monofasica_identificada || "0.00");
      const recStC = toCents(r.receita_icms_st_identificada || "0.00");
      const recAmbC = toCents(r.receita_monofasico_e_st_identificada || "0.00");
      const recIssC = toCents(r.receita_iss_retido_identificada || "0.00");
      const somaC = recNormC + recMonoC + recStC + recAmbC + recIssC;
      const rbt12C = (somaC > 0n ? somaC : toCents("10000.00")) * 12n;
      applyToolState("segregacao-pgdas", getRefDate(), {
        anexo: isServ ? "anexo_3" : "anexo_1",
        receita_tributacao_normal_mensal: centsToFixed(recNormC),
        receita_monofasico_pis_cofins_mensal: centsToFixed(recMonoC),
        receita_icms_st_mensal: centsToFixed(recStC),
        receita_monofasico_e_icms_st_mensal: centsToFixed(recAmbC),
        receita_iss_retido_mensal: centsToFixed(recIssC),
        rbt12_atual: centsToFixed(rbt12C),
        meses_retroativos_recuperacao: 24,
        honorarios_recuperacao_pct: "0",
      });
    });
  } else if (ACTIVE_TOOL === "raio-x") {
    LAST_RESULT = evaluateRaioX(input, PARAMS_PAYLOAD, ANEXO_CATALOG, refDate);
    root.innerHTML = renderRaioXResults(LAST_RESULT);
    for (const btn of root.querySelectorAll("[data-raiox-frag]")) {
      btn.addEventListener("click", () => {
        const frag = btn.getAttribute("data-raiox-frag") || "";
        const parsed = parseShareFragment(frag);
        if (parsed && parsed.toolId) {
          applyToolState(parsed.toolId, parsed.refDate || refDate, parsed.formState || {});
          window.history.replaceState(null, "", frag);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }
    document.getElementById("btn-rx-print")?.addEventListener("click", () => {
      refreshPrintDossier();
      window.print();
    });
    document.getElementById("btn-rx-copy-minuta")?.addEventListener("click", async (evt) => {
      const btn = evt.currentTarget;
      const text = LAST_RESULT?.minuta_dossie_contador || "";
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        const oldText = btn.textContent;
        btn.textContent = "Copiado!";
        setTimeout(() => {
          btn.textContent = oldText;
        }, 1600);
      } catch {
        const pre = document.getElementById("rx-minuta-text");
        if (pre) {
          pre.focus();
          pre.select?.();
        }
      }
    });
  }

  refreshPrintDossier();
  refreshOpenSharePanel();
  refreshOpenProtocolPanel();
  renderComparePanel();
  renderCompanionLinks(ACTIVE_TOOL);
}

function wireEvents() {
  for (const id of TOOL_IDS) {
    document.getElementById(`tab-${id}`).addEventListener("click", () => switchTool(id));
    const formPanel = document.getElementById(`form-panel-${id}`);
    formPanel.addEventListener("input", (evt) => {
      if (evt.target?.closest?.("#pncp-radar-panel")) return;
      if (id === "validador-xml" && String(evt.target?.id || "").startsWith("xml-item-")) {
        XML_LOADED_ITEMS = null;
        const noteEl = document.getElementById("xml-multi-item-note");
        if (noteEl) noteEl.hidden = true;
      }
      if (id === "cnae") {
        clearTimeout(SEARCH_TIMER);
        SEARCH_TIMER = setTimeout(runActiveTool, 90);
      } else if (id === "livro-caixa") {
        const tgt = evt.target;
        if (tgt?.id === "lc-ano") runActiveTool();
      } else {
        runActiveTool();
      }
    });
    formPanel.addEventListener("change", (evt) => {
      if (evt.target?.closest?.("#pncp-radar-panel")) return;
      if (evt.target?.id === "xml-file-input") return;
      if (id === "validador-xml" && String(evt.target?.id || "").startsWith("xml-item-")) {
        XML_LOADED_ITEMS = null;
        const noteEl = document.getElementById("xml-multi-item-note");
        if (noteEl) noteEl.hidden = true;
      }
      if (id === "livro-caixa") {
        const tgt = evt.target;
        if (tgt?.id === "lc-ano") runActiveTool();
        return;
      }
      runActiveTool();
    });
  }

  populatePncpUfOptions(null);
  populatePncpCnaeGroupOptions();
  const pncpRss = document.getElementById("pncp-rss-link");
  if (pncpRss) {
    pncpRss.setAttribute("href", `${getPncpAssetPrefix()}pncp-mei.xml`);
  }
  const pncpPanel = document.getElementById("pncp-radar-panel");
  pncpPanel?.addEventListener("toggle", () => {
    if (pncpPanel.open) void ensurePncpLoaded();
  });
  document.getElementById("pncp-uf")?.addEventListener("change", (evt) => {
    PNCP_VISIBLE_LIMIT = 20;
    void loadPncpUf(evt.target.value);
  });
  for (const qId of ["pncp-query", "pncp-cnae-query"]) {
    document.getElementById(qId)?.addEventListener("input", (evt) => {
      if (qId === "pncp-cnae-query" && String(evt.target?.value || "").trim().length >= 3) {
        const sortEl = document.getElementById("pncp-sort");
        if (sortEl && sortEl.value === "soonest") sortEl.value = "cnae_match";
      }
      clearTimeout(PNCP_QUERY_TIMER);
      PNCP_QUERY_TIMER = setTimeout(() => {
        PNCP_VISIBLE_LIMIT = 20;
        renderPncpNoticeList();
      }, 120);
    });
  }
  document.getElementById("pncp-cnae-group")?.addEventListener("change", (evt) => {
    const sortEl = document.getElementById("pncp-sort");
    if (evt.target?.value !== "all" && sortEl && sortEl.value === "soonest") {
      sortEl.value = "cnae_match";
    }
    PNCP_VISIBLE_LIMIT = 20;
    renderPncpNoticeList();
  });
  for (const fId of ["pncp-mod", "pncp-tag", "pncp-faixa", "pncp-sort"]) {
    document.getElementById(fId)?.addEventListener("change", () => {
      PNCP_VISIBLE_LIMIT = 20;
      renderPncpNoticeList();
    });
  }
  document.getElementById("btn-pncp-more")?.addEventListener("click", () => {
    PNCP_VISIBLE_LIMIT += 20;
    renderPncpNoticeList();
  });
  queueMicrotask(() => {
    if (ACTIVE_TOOL === "compras-publicas" && !PNCP_BOOTSTRAPPED) {
      void ensurePncpLoaded();
    }
  });

  document.getElementById("ref-date-select").addEventListener("change", () => {
    updateVersionBadge();
    runActiveTool();
  });

  document.getElementById("btn-annual-ics").addEventListener("click", () => {
    const refYear = Number(getRefDate().slice(0, 4)) || 2027;
    triggerIcsDownload(`calendario-mei-${refYear}.ics`, buildAnnualMeiIcs(refYear));
  });

  document.getElementById("chk-print-qr")?.addEventListener("change", refreshPrintDossier);

  document.getElementById("btn-print-dossier").addEventListener("click", () => {
    refreshPrintDossier();
    window.print();
  });

  window.addEventListener("beforeprint", refreshPrintDossier);

  const btnCopySummary = document.getElementById("btn-copy-summary");
  btnCopySummary.addEventListener("click", async () => {
    if (!LAST_RESULT) return;
    const text = [
      `mei-br (${ACTIVE_TOOL} | tabela ${LAST_RESULT.versao_tabela})`,
      ...(LAST_RESULT.alertas ?? []),
      LAST_RESULT.aviso_legal,
    ].join("\n\n");
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text).catch(() => {});
      btnCopySummary.textContent = "Resumo copiado ✓";
      setTimeout(() => {
        btnCopySummary.textContent = "Copiar Resumo";
      }, 2200);
    }
  });

  const btnProtocol = document.getElementById("btn-protocol-text");
  const protocolPanel = document.getElementById("protocol-panel");
  const btnCopyProtocol = document.getElementById("btn-copy-protocol");
  const btnCloseProtocol = document.getElementById("btn-close-protocol");

  btnProtocol?.addEventListener("click", () => {
    if (!protocolPanel) return;
    const willOpen = protocolPanel.hidden;
    protocolPanel.hidden = !willOpen;
    if (willOpen) {
      refreshOpenProtocolPanel();
      protocolPanel.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    }
  });

  btnCopyProtocol?.addEventListener("click", async () => {
    const val = document.getElementById("protocol-draft-text")?.value || "";
    if (!val || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(val).catch(() => {});
    btnCopyProtocol.textContent = "Texto copiado ✓";
    setTimeout(() => {
      btnCopyProtocol.textContent = "Copiar texto";
    }, 2200);
  });

  btnCloseProtocol?.addEventListener("click", () => {
    if (protocolPanel) protocolPanel.hidden = true;
  });

  document.getElementById("btn-pin-scenario")?.addEventListener("click", () => {
    pinCurrentScenarioAsA();
  });

  document.getElementById("chk-print-compare")?.addEventListener("change", (evt) => {
    const comparePanel = document.getElementById("compare-panel");
    if (comparePanel) {
      comparePanel.classList.toggle("print-hide-compare", !evt.target?.checked);
    }
  });

  const btnShare = document.getElementById("btn-share-link");
  btnShare.addEventListener("click", async () => {
    const sharePanel = document.getElementById("share-panel");
    const qrSlot = document.getElementById("share-qr-slot");
    const urlBox = document.getElementById("share-url-text");
    try {
      const { frag, fullUrl } = buildCurrentShareUrl();
      window.history.replaceState(null, "", frag);
      urlBox.textContent = fullUrl;
      renderShareQrInto(qrSlot, fullUrl, { size: 152 });
      sharePanel.hidden = false;
      refreshPrintDossier();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl).catch(() => {});
      }
      btnShare.textContent = "Link + QR prontos ✓";
      setTimeout(() => {
        btnShare.textContent = "Gerar Link # + QR Offline";
      }, 2200);
    } catch (err) {
      qrSlot.replaceChildren();
      urlBox.textContent = err?.message || "Erro ao gerar link/QR anônimo.";
      sharePanel.hidden = false;
    }
  });

  const btnCopyShareUrl = document.getElementById("btn-copy-share-url");
  btnCopyShareUrl?.addEventListener("click", async () => {
    const urlText = document.getElementById("share-url-text")?.textContent?.trim();
    if (!urlText || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(urlText).catch(() => {});
    btnCopyShareUrl.textContent = "Link copiado ✓";
    setTimeout(() => {
      btnCopyShareUrl.textContent = "Copiar link";
    }, 2200);
  });

  const presets = {
    "eletricista-18b": ["cnae", "2027-01-15", { consulta: "eletricista", limite_resultados: 10 }],
    "estouro-90k-2026": [
      "desenquadramento",
      "2026-10-25",
      { categoria: "servicos", faturamento_acumulado_ano: "90000", compras_mercadorias_ano: "12000", meses_atividade_no_ano: 12, meses_decorridos: 12 },
    ],
    "perdao-nao-apurado": [
      "perdao",
      "2026-10-25",
      { situacao_atual_cnpj: "mei_ativo", era_mei_no_vencimento: true, valor_divida_inss_ate_corte: "3800", meses_em_atraso_ate_corte: 24, possui_iss_no_das: true, possui_meses_nao_apurados_pgmei: true, cobranca_suspeita: "nenhum" },
    ],
    "dois-empregados-2027": [
      "funcionario",
      "2027-01-15",
      { quantidade_empregados: 2, salario_base_por_empregado: "1744", vale_transporte_mensal_por_empregado: "0", faturamento_mensal_estimado: "9000", incluir_provisao_rescisoria_40_fgts: true },
    ],
    "venda-pf-2027": [
      "preco-nfse",
      "2027-01-15",
      { categoria_mei: "servicos", tipo_operacao: "servicos_iss", tipo_cliente: "pessoa_fisica", custo_direto_unitario: "45", volume_mensal_estimado: 40 },
    ],
    "edital-30k-2027": [
      "compras-publicas",
      "2027-01-15",
      { porte_empresa: "mei", objeto: "servicos_art_18b", modalidade: "dispensa_eletronica", valor_estimado_item_ou_contrato: "30000", faturamento_acumulado_ano: "50000", custo_execucao_estimado: "18000" },
    ],
    "mei-irpf-80k": [
      "irpf-mei",
      "2027-01-15",
      { atividade: "servicos", receita_bruta_anual: "80000", despesas_comprovadas_anuais: "10000", possui_escrituracao_contabil: false, outros_rendimentos_tributaveis_anuais: "0", contribuicao_previdenciaria_anual: "0", dependentes: 0, outras_deducoes_legais_anuais: "0", custo_anual_contador_escrituracao: "2400" },
    ],
    "fator-r-15k": [
      "fator-r",
      "2027-01-15",
      { faturamento_mensal: "15000", rbt12_atual: null, folha_12m_atual: null, folha_empregados_mensal: "0", pro_labore_atual_mensal: null, dependentes_irpf: 0 },
    ],
    "inss-mei-gps-1910": [
      "previdencia-mei",
      "2026-10-25",
      { tipo_mei: "mei_geral", sexo: "feminino", idade_atual: 35, filiado_antes_ec103_2019: true, contribuicoes_em_dia_total: 24, meses_sem_contribuir_recentes: 0, meses_das_atrasados_ou_perdoados_lc238: 0, meses_a_complementar_gps_1910: 12, possui_outra_contribuicao_inss: false, salario_contribuicao_externo_mensal: "0" },
    ],
    "reforma-me-b2b": [
      "reforma-tributaria",
      "2027-01-15",
      { anexo: "anexo_1", faturamento_mensal: "50000", rbt12_atual: null, percentual_vendas_b2b: "90", percentual_insumos_com_credito: "70", fase_reforma: "pleno_2033", aliquota_iva_personalizada_pct: null, custo_contabilidade_extra_hibrido_mensal: "300" },
    ],
    "exportacao-dev-usd": [
      "exportacao-servicos",
      "2027-01-15",
      { porte: "me_anexo_3", ocupacao_consulta: "programador", moeda: "USD", valor_mensal_moeda_estrangeira: "3000", cotacao_cambio: "5.80", spread_cambio_pct: "1.00", tarifa_fixa_remessa_brl: "0", iof_cambio_pct: "0", resultado_verificado_no_exterior: true, rbt12_atual: null, pro_labore_mensal: null, custo_contabilidade_mensal: "350" },
    ],
    "conflitos-clt-seguro": [
      "conflitos-mei",
      "2027-01-15",
      { possui_emprego_clt: true, salario_bruto_clt_mensal: "7500", tipo_mei: "mei_geral", demitido_sem_justa_causa_ou_pedindo_seguro: true, mei_teve_faturamento_recente: false, recebe_bolsa_familia: false, pessoas_na_familia: 3, renda_familiar_outras_fontes_mensal: "0", lucro_mensal_mei_estimado: "0", socio_titular_outra_empresa: false, possui_filial: false, servidor_publico_federal: false, servidor_estadual_ou_municipal: false, recebe_beneficio_inss_incapacidade_ou_bpc: false, pensionista_ou_aposentado_idade: false },
    ],
    "credito-procred-mulher": [
      "credito-mei",
      "2027-01-15",
      { porte: "mei", faturamento_anual_declarado: "80000", valor_desejado: "40000", prazo_meses: 36, carencia_meses: 3, sistema: "price", lideranca_feminina_ou_selo_mulher: true, saldo_devedor_pronampe_ativo: "0", taxa_selic_anual_pct: null, taxa_mercado_mensal_pct: null, pedido_taxa_antecipada_intermediario: false },
    ],
    "livro-caixa-exemplo": [
      "livro-caixa",
      "2027-01-15",
      compactLivroCaixaForShare(createExampleLivroCaixaState(2027, "misto")),
    ],
    "guia-baixar-antigolpe": [
      "guia-mei",
      "2027-01-15",
      { operacao: "baixar_mei", possui_empregado: false, possui_dividas_das: true, possui_inscricao_municipal_ou_estadual: false, recebeu_cobranca_taxa_abertura_ou_baixa: true, valor_taxa_cobrada_brl: "380.00" },
    ],
    "segregacao-comercio-st": [
      "segregacao-pgdas",
      "2027-01-15",
      {
        anexo: "anexo_1",
        rbt12_atual: null,
        receita_tributacao_normal_mensal: "10000",
        receita_monofasico_pis_cofins_mensal: "0",
        receita_icms_st_mensal: "7000",
        receita_monofasico_e_icms_st_mensal: "8000",
        receita_iss_retido_mensal: "0",
        meses_retroativos_recuperacao: 60,
        taxa_honorarios_recuperacao_pct: "0",
      },
    ],
    "segregacao-servicos-iss": [
      "segregacao-pgdas",
      "2027-01-15",
      {
        anexo: "anexo_3",
        rbt12_atual: null,
        receita_tributacao_normal_mensal: "8000",
        receita_monofasico_pis_cofins_mensal: "0",
        receita_icms_st_mensal: "0",
        receita_monofasico_e_icms_st_mensal: "0",
        receita_iss_retido_mensal: "12000",
        meses_retroativos_recuperacao: 60,
        taxa_honorarios_recuperacao_pct: "0",
      },
    ],
    "simples-presumido-anexo4": [
      "simples-vs-presumido",
      "2027-01-15",
      {
        atividade: "servicos_anexo_4",
        faturamento_mensal: "30000",
        rbt12_atual: null,
        folha_mensal_empregados: "6000",
        pro_labore_mensal: "3000",
        aliquota_iss_municipal_pct: "5.0",
        aliquota_icms_efetiva_pct: "4.0",
        aliquota_rat_pct: "2.0",
        custo_contabilidade_simples_mensal: "250",
        custo_contabilidade_presumido_mensal: "600",
      },
    ],
    "simples-presumido-ti": [
      "simples-vs-presumido",
      "2027-01-15",
      {
        atividade: "servicos_anexo_5_fator_r",
        faturamento_mensal: "50000",
        rbt12_atual: null,
        folha_mensal_empregados: "0",
        pro_labore_mensal: "3000",
        aliquota_iss_municipal_pct: "2.5",
        aliquota_icms_efetiva_pct: "4.0",
        aliquota_rat_pct: "2.0",
        custo_contabilidade_simples_mensal: "250",
        custo_contabilidade_presumido_mensal: "600",
      },
    ],
    "nano-app-2027": [
      "nanoempreendedor",
      "2027-01-15",
      {
        atividade: "motorista_entregador_app",
        receita_bruta_anual: "120000",
        despesas_comprovadas_anuais: "36000",
        precisa_emitir_nf_pj_b2b: false,
        profissao_regulamentada_ou_socio_pj: false,
        plano_inss_autonomo: "simplificado_11",
        anexo_me: "anexo_3",
        custo_contabilidade_me_mensal: "250",
        dependentes_irpf: 0,
      },
    ],
    "nano-servicos-2027": [
      "nanoempreendedor",
      "2027-01-15",
      {
        atividade: "servicos",
        receita_bruta_anual: "48000",
        despesas_comprovadas_anuais: "4000",
        precisa_emitir_nf_pj_b2b: false,
        profissao_regulamentada_ou_socio_pj: false,
        plano_inss_autonomo: "simplificado_11",
        anexo_me: "anexo_3",
        custo_contabilidade_me_mensal: "250",
        dependentes_irpf: 0,
      },
    ],
    "retirada-trava-50k": [
      "retirada-socios-me",
      "2027-01-15",
      {
        atividade: "servicos_anexo_3",
        faturamento_mensal: "55000",
        rbt12_atual: null,
        despesas_operacionais_mensais: "5000",
        folha_mensal_empregados: "0",
        pro_labore_total_mensal: null,
        quantidade_socios: 1,
        participacao_socio_principal_pct: null,
        possui_escrituracao_contabil: true,
        periodicidade_distribuicao: "anual_unica",
        dependentes_socio_principal: 0,
        outras_rendas_pf_anuais_socio_principal: "0",
        migrando_do_mei: true,
      },
    ],
    "retirada-migracao-mei": [
      "retirada-socios-me",
      "2027-01-15",
      {
        atividade: "servicos_anexo_5_fator_r",
        faturamento_mensal: "40000",
        rbt12_atual: null,
        despesas_operacionais_mensais: "4000",
        folha_mensal_empregados: "0",
        pro_labore_total_mensal: null,
        quantidade_socios: 2,
        participacao_socio_principal_pct: "70.00",
        possui_escrituracao_contabil: true,
        periodicidade_distribuicao: "mensal",
        dependentes_socio_principal: 1,
        outras_rendas_pf_anuais_socio_principal: "0",
        migrando_do_mei: false,
      },
    ],
    "parcelamento-pgfn-exclusao": [
      "parcelamento-dividas",
      "2027-01-15",
      {
        porte: "me",
        valor_principal_das: "18000",
        dias_atraso: 180,
        selic_anual_pct: null,
        inscrito_divida_ativa_pgfn: true,
        capacidade_pagamento_pgfn: "c_baixa",
        recebeu_termo_exclusao: true,
        faturamento_mensal_atual: "25000",
        atividade_empresa: "servicos_anexo_3",
        folha_mensal_total: "0",
        aliquota_iss_ou_icms_pct: "5.00",
      },
    ],
    "parcelamento-mei-ordinario": [
      "parcelamento-dividas",
      "2027-01-15",
      {
        porte: "mei",
        valor_principal_das: "2000",
        dias_atraso: 30,
        selic_anual_pct: null,
        inscrito_divida_ativa_pgfn: false,
        capacidade_pagamento_pgfn: "c_baixa",
        recebeu_termo_exclusao: false,
        faturamento_mensal_atual: "4000",
        atividade_empresa: "comercio",
        folha_mensal_total: "0",
        aliquota_iss_ou_icms_pct: "18.00",
      },
    ],
    "unit-econ-ecommerce-difal": [
      "unit-economics-difal",
      "2027-01-15",
      {
        porte: "mei",
        preco_venda_unitario: "100",
        custo_mercadoria_nf_unitario: "50",
        frete_compra_unitario: "4",
        custo_embalagem_envio_unitario: "2",
        volume_mensal_estimado: 100,
        margem_alvo_pct: "20",
        aliquota_das_me_pct: "6",
        uf_origem: "SP",
        uf_destino: "BA",
        mercadoria_importada_4pct: false,
        base_difal_tipo: "base_simples",
        incluir_fecp_destino: true,
        aplicar_difal_no_cmv: true,
        canais: DEFAULT_CANAIS_VENDA,
      },
    ],
    "unit-econ-ifood-prejuizo": [
      "unit-economics-difal",
      "2027-01-15",
      {
        porte: "mei",
        preco_venda_unitario: "40",
        custo_mercadoria_nf_unitario: "25",
        frete_compra_unitario: "4",
        custo_embalagem_envio_unitario: "3",
        volume_mensal_estimado: 150,
        margem_alvo_pct: "20",
        aliquota_das_me_pct: "6",
        uf_origem: "SP",
        uf_destino: "BA",
        mercadoria_importada_4pct: false,
        base_difal_tipo: "base_simples",
        incluir_fecp_destino: true,
        aplicar_difal_no_cmv: true,
        canais: DEFAULT_CANAIS_VENDA,
      },
    ],
    "rescisao-trct-acordo": [
      "rescisao-equipe",
      "2027-01-15",
      {
        regime_empregador: "me_anexo_1_2_3_5",
        salario_mensal_empregado: "2200",
        quantidade_empregados_equipe: 2,
        aliquota_rat_anexo4_pct: "2.00",
        faturamento_mensal_empresa: "25000",
        pro_labore_mensal_socios: "3000",
        atividade_sujeita_fator_r: true,
        tipo_desligamento: "acordo_484a",
        meses_trabalhados_total: 26,
        dias_trabalhados_no_mes_rescisao: 20,
        meses_13_proporcional_ano: 8,
        meses_ferias_proporcionais: 7,
        possui_ferias_vencidas: false,
        aviso_previo_indenizado: true,
        dias_restantes_experiencia: 30,
        saldo_fgts_informado: null,
        dias_abono_pecuniario_ferias: 0,
        fracionamento_ferias_periodos: 1,
      },
    ],
    "equipe-me-fator-r-anexo4": [
      "rescisao-equipe",
      "2027-01-15",
      {
        regime_empregador: "me_anexo_4",
        salario_mensal_empregado: "3000",
        quantidade_empregados_equipe: 3,
        aliquota_rat_anexo4_pct: "3.00",
        faturamento_mensal_empresa: "45000",
        pro_labore_mensal_socios: "4000",
        atividade_sujeita_fator_r: false,
        tipo_desligamento: "sem_justa_causa",
        meses_trabalhados_total: 36,
        dias_trabalhados_no_mes_rescisao: 15,
        meses_13_proporcional_ano: 6,
        meses_ferias_proporcionais: 6,
        possui_ferias_vencidas: false,
        aviso_previo_indenizado: true,
        dias_restantes_experiencia: 30,
        saldo_fgts_informado: null,
        dias_abono_pecuniario_ferias: 10,
        fracionamento_ferias_periodos: 3,
      },
    ],
    "calendario-mei-2027-perdao": [
      "calendario-obrigacoes",
      "2027-01-15",
      {
        porte_perfil: "mei_geral",
        ano_calendario: 2027,
        possui_empregado: false,
        atividade_comercio_icms: false,
        atividade_servicos_iss: true,
        optante_hibrido_ibs_cbs: false,
        vende_para_governo: false,
        sujeito_fator_r: false,
        possui_perdao_lc238: true,
        dias_antecedencia_alerta: 3,
        incluir_alerta_vespera: true,
      },
    ],
    "calendario-me-2027-completo": [
      "calendario-obrigacoes",
      "2027-01-15",
      {
        porte_perfil: "me_simples",
        ano_calendario: 2027,
        possui_empregado: true,
        atividade_comercio_icms: true,
        atividade_servicos_iss: true,
        optante_hibrido_ibs_cbs: true,
        vende_para_governo: true,
        sujeito_fator_r: true,
        possui_perdao_lc238: false,
        dias_antecedencia_alerta: 5,
        incluir_alerta_vespera: true,
      },
    ],
    "capital-giro-split-2033": [
      "capital-de-giro-split",
      "2027-01-15",
      {
        regime_tributario: "me_simples_hibrido",
        fase_reforma: "pleno_2033",
        faturamento_mensal: "40000",
        margem_bruta_pct: "45",
        despesas_fixas_mensais: "8000",
        aliquota_das_atual_pct: "6.00",
        pct_vendas_pix_avista: "40",
        pct_vendas_cartao_parcelado: "35",
        pct_vendas_boleto_prazo: "25",
        pme_dias: 30,
        pmr_dias: 35,
        pmp_dias: 25,
        pct_insumos_com_credito: "70",
        prazo_compensacao_credito_dias: 15,
        caixa_atual_disponivel: "15000",
        aliquota_iva_personalizada_pct: null,
      },
    ],
    "capital-giro-unificado-folgado": [
      "capital-de-giro-split",
      "2027-01-15",
      {
        regime_tributario: "me_simples_unificado",
        fase_reforma: "vigente_2027_2028",
        faturamento_mensal: "30000",
        margem_bruta_pct: "40",
        despesas_fixas_mensais: "5000",
        aliquota_das_atual_pct: "6.00",
        pct_vendas_pix_avista: "60",
        pct_vendas_cartao_parcelado: "20",
        pct_vendas_boleto_prazo: "0",
        pme_dias: 10,
        pmr_dias: 5,
        pmp_dias: 30,
        pct_insumos_com_credito: "50",
        prazo_compensacao_credito_dias: 15,
        caixa_atual_disponivel: "35000",
        aliquota_iva_personalizada_pct: null,
      },
    ],
    "validador-xml-nfe-st-erro": [
      "validador-xml",
      "2027-01-15",
      {
        tipo_documento: "nfe",
        regime_emitente: "me_simples_unificado",
        tipo_destinatario: "pj_b2b",
        ano_competencia: 2027,
        crt_informado: 1,
        op_simp_nac: null,
        valor_total_documento: "5000.00",
        c_trib_nac: null,
        nbs: null,
        iss_retido: false,
        exportacao_servico: false,
        possui_bloco_ibs_cbs: false,
        cst_ibs_cbs: null,
        cclass_trib: null,
        itens: [
          {
            numero_item: 1,
            ncm: "22021000",
            cfop: "5405",
            csosn: "102",
            cst_icms: null,
            cst_pis_cofins: "01",
            valor_item: "5000.00",
            possui_icms_st: true,
            possui_grupo_ibs_cbs: false,
          },
        ],
      },
    ],
    "validador-xml-nfse-mei-iss": [
      "validador-xml",
      "2027-01-15",
      {
        tipo_documento: "nfse_nacional",
        regime_emitente: "mei_das_fixo",
        tipo_destinatario: "pj_b2b",
        ano_competencia: 2027,
        crt_informado: null,
        op_simp_nac: 2,
        valor_total_documento: "3200.00",
        c_trib_nac: "010701",
        nbs: "115022000",
        iss_retido: true,
        exportacao_servico: false,
        possui_bloco_ibs_cbs: true,
        cst_ibs_cbs: "000",
        cclass_trib: "000001",
        itens: [],
      },
    ],
    "raio-x-estouro-me": [
      "raio-x",
      "2027-01-15",
      {
        enquadramento: "mei_geral",
        atividade_principal: "servicos_anexo_5_fator_r",
        consulta_cnae_ou_ocupacao: "programador",
        faturamento_12m: "135000",
        meses_atividade_no_ano: 12,
        meses_decorridos: 12,
        ano_abertura: false,
        compras_mercadorias_ano: "0",
        despesas_operacionais_anuais: "18000",
        quantidade_empregados: 1,
        folha_empregados_mensal: "1621",
        pro_labore_mensal: "1621",
        possui_escrituracao_contabil: false,
        pct_vendas_b2b: "85",
        pct_receita_st_monofasico_ou_iss_retido: "0",
        possui_emprego_clt: true,
        salario_bruto_clt_mensal: "4500",
        demitido_sem_justa_causa_ou_pedindo_seguro: false,
        recebe_bolsa_familia: false,
        socio_outra_empresa_ou_servidor_federal: false,
        meses_das_atrasados_ou_perdoados_lc238: 0,
        valor_divida_das_atraso: "0",
        recebeu_termo_exclusao: false,
        exporta_servicos: true,
        vende_para_governo: true,
        contribuicoes_inss_em_dia_total: 24,
        meses_sem_contribuir_recentes: 0,
        dependentes_irpf: 0,
      },
    ],
  };

  for (const btn of document.querySelectorAll("[data-preset]")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-preset");
      const spec = presets[key];
      if (spec) applyToolState(spec[0], spec[1], spec[2]);
    });
  }

  const downloadFileBlob = (filename, blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const downloadTextFile = (filename, content, mimeType) => {
    downloadFileBlob(filename, new Blob([content], { type: mimeType }));
  };

  const setLcFeedback = (msg, kind = "green", isHtml = false) => {
    const box = document.getElementById("lc-import-feedback");
    if (!box) return;
    if (!msg) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML = `<div class="alert-box ${kind}">${isHtml ? msg : esc(msg)}</div>`;
  };

  const getCurrentLcColumns = () =>
    getActiveLivroCaixaColumns(
      LIVRO_CAIXA_STATE.categoria_mei,
      LIVRO_CAIXA_STATE,
      getLcViewOptions(),
    );

  document.getElementById("lc-categoria")?.addEventListener("change", (evt) => {
    const nextCat = evt.target?.value || "servicos";
    renderLivroCaixaGrid({
      ...readToolInput("livro-caixa"),
      categoria_mei: nextCat,
    });
    runActiveTool();
  });

  document.getElementById("lc-simplified-mode")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readToolInput("livro-caixa"));
    runActiveTool();
  });

  document.getElementById("lc-show-all-cols")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readToolInput("livro-caixa"));
    runActiveTool();
  });

  const lcGridContainer = document.getElementById("lc-grid-container");
  lcGridContainer?.addEventListener("input", (evt) => {
    const inp = evt.target?.closest?.(".ledger-cell-input");
    if (!inp) return;
    const mes = Number(inp.getAttribute("data-lc-mes") || 0);
    const colIdx = Number(inp.getAttribute("data-lc-col-idx") || -1);
    const cols = getCurrentLcColumns();
    const col = cols[colIdx];
    if (!mes || !col || !LIVRO_CAIXA_STATE.meses[mes - 1]) return;
    setColumnCellValue(LIVRO_CAIXA_STATE.meses[mes - 1], col, inp.value);
    runActiveTool();
  });

  lcGridContainer?.addEventListener("keydown", (evt) => {
    const inp = evt.target?.closest?.(".ledger-cell-input");
    if (!inp) return;
    if (evt.key !== "Enter" && evt.key !== "ArrowDown" && evt.key !== "ArrowUp") return;
    const mes = Number(inp.getAttribute("data-lc-mes") || 0);
    const colIdx = Number(inp.getAttribute("data-lc-col-idx") || -1);
    const nextMes = evt.key === "ArrowUp" ? mes - 1 : mes + 1;
    if (nextMes >= 1 && nextMes <= 12) {
      evt.preventDefault();
      const target = lcGridContainer.querySelector(
        `.ledger-cell-input[data-lc-mes="${nextMes}"][data-lc-col-idx="${colIdx}"]`,
      );
      target?.focus();
      target?.select?.();
    }
  });

  lcGridContainer?.addEventListener("click", (evt) => {
    const btn = evt.target?.closest?.(".ledger-fill-col-btn");
    if (!btn) return;
    const colIdx = Number(btn.getAttribute("data-lc-fill-col") || -1);
    const cols = getCurrentLcColumns();
    const col = cols[colIdx];
    if (!col) return;

    const current = readToolInput("livro-caixa");
    let sourceIdx = -1;
    let sourceCents = 0n;
    for (let i = 0; i < current.meses.length; i++) {
      const c = getColumnCellCents(current.meses[i], col);
      if (c > 0n) {
        sourceIdx = i;
        sourceCents = c;
      }
    }
    if (sourceIdx < 0 || sourceCents === 0n) {
      setLcFeedback(`Preencha ao menos um mês em "${col.shortLabel}" antes de repetir.`, "amber");
      return;
    }
    let filled = 0;
    const sourceFixed = centsToFixed(sourceCents);
    for (let i = sourceIdx + 1; i < current.meses.length; i++) {
      if (getColumnCellCents(current.meses[i], col) === 0n) {
        setColumnCellValue(current.meses[i], col, sourceFixed);
        filled += 1;
      }
    }
    if (filled === 0) {
      setLcFeedback(`Todos os meses abaixo de ${MESES_LABELS[sourceIdx]} já estão preenchidos em "${col.shortLabel}".`, "blue");
      return;
    }
    renderLivroCaixaGrid(current);
    setLcFeedback(
      `Repetido ${money(sourceFixed)} em ${filled} ${filled === 1 ? "mês vazio" : "meses vazios"} de "${col.shortLabel}".`,
      "green",
    );
    runActiveTool();
  });

  lcGridContainer?.addEventListener("paste", (evt) => {
    const inp = evt.target?.closest?.(".ledger-cell-input");
    if (!inp) return;
    const pasted = evt.clipboardData?.getData("text/plain") || "";
    if (!pasted || !/[\t\r\n,a-zA-Z$]/.test(pasted)) return;

    evt.preventDefault();
    const mes = Number(inp.getAttribute("data-lc-mes") || 1);
    const colIdx = Number(inp.getAttribute("data-lc-col-idx") || 0);
    try {
      const res = applyPastedGridToLivroCaixa(
        readToolInput("livro-caixa"),
        pasted,
        mes,
        colIdx,
        getCurrentLcColumns(),
      );
      renderLivroCaixaGrid(res.state);
      setLcFeedback(
        res.mode === "table"
          ? `Tabela colada com sucesso (${res.importedMonths} meses, Zero-PII validado).`
          : `${res.cellsUpdated} ${res.cellsUpdated === 1 ? "célula colada" : "células coladas"} a partir de ${MESES_LABELS[mes - 1]} (Zero-PII validado).`,
        "green",
      );
      runActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao colar dados da planilha.", "red");
    }
  });

  document.getElementById("btn-lc-example")?.addEventListener("click", () => {
    const ano = Number(document.getElementById("lc-ano")?.value || 2027);
    const cat = document.getElementById("lc-categoria")?.value || "servicos";
    renderLivroCaixaGrid(createExampleLivroCaixaState(ano, cat));
    setLcFeedback("Exemplo realista de 12 meses preenchido para o Enquadramento selecionado.", "blue");
    runActiveTool();
  });

  document.getElementById("btn-lc-clear")?.addEventListener("click", () => {
    const ano = Number(document.getElementById("lc-ano")?.value || 2027);
    const cat = document.getElementById("lc-categoria")?.value || "servicos";
    renderLivroCaixaGrid(createDefaultLivroCaixaState(ano, cat));
    setLcFeedback("Planilha zerada.", "blue");
    runActiveTool();
  });

  document.getElementById("btn-lc-export-xlsx")?.addEventListener("click", () => {
    try {
      const st = readToolInput("livro-caixa");
      const summary = computeLivroCaixaSummary(st, PARAMS_PAYLOAD, getRefDate());
      const xlsxBytes = buildLivroCaixaXlsx(summary, st, getLcViewOptions());
      downloadFileBlob(
        `livro-caixa-mei-${st.ano}.xlsx`,
        new Blob([xlsxBytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      setLcFeedback(
        "Planilha Excel / Google Sheets (.xlsx) com fórmulas e aba DASN-SIMEI baixada.",
        "green",
      );
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao gerar .xlsx.", "red");
    }
  });

  document.getElementById("btn-lc-copy-sheets")?.addEventListener("click", async () => {
    try {
      const st = readToolInput("livro-caixa");
      const summary = computeLivroCaixaSummary(st, PARAMS_PAYLOAD, getRefDate());
      const tsvStr = buildLivroCaixaSheetsTsv(summary, st, getLcViewOptions());
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tsvStr);
        setLcFeedback(
          'Tabela com fórmulas copiada! Cole na célula A1 do Excel ou <a href="https://sheets.new" target="_blank" rel="noopener">abrir nova planilha em sheets.new ↗</a>.',
          "green",
          true,
        );
      } else {
        const pastePanel = document.getElementById("lc-paste-panel");
        const pasteTa = document.getElementById("lc-paste-textarea");
        if (pastePanel && pasteTa) {
          pasteTa.value = tsvStr;
          pastePanel.hidden = false;
        }
        setLcFeedback("Copie o texto exibido abaixo e cole na célula A1 do Google Sheets.", "blue");
      }
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao copiar tabela para Google Sheets.", "red");
    }
  });

  document.getElementById("btn-lc-export-json")?.addEventListener("click", () => {
    try {
      const st = readToolInput("livro-caixa");
      const jsonStr = serializeLivroCaixaJson(st);
      downloadTextFile(`livro-caixa-mei-${st.ano}.json`, jsonStr, "application/json;charset=utf-8");
      setLcFeedback("Backup JSON Zero-PII exportado com sucesso.", "green");
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao exportar JSON.", "red");
    }
  });

  document.getElementById("btn-lc-export-csv")?.addEventListener("click", () => {
    try {
      const st = readToolInput("livro-caixa");
      const summary = computeLivroCaixaSummary(st, PARAMS_PAYLOAD, getRefDate());
      const csvStr = buildLivroCaixaCsv(summary, st, getLcViewOptions());
      downloadTextFile(`relatorio-mensal-anexo-x-${st.ano}.csv`, csvStr, "text/csv;charset=utf-8");
      setLcFeedback("Planilha CSV (Anexo X + DASN-SIMEI) exportada com sucesso.", "green");
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao exportar CSV.", "red");
    }
  });

  const lcFileInput = document.getElementById("lc-file-input");
  document.getElementById("btn-lc-import-file")?.addEventListener("click", () => {
    lcFileInput?.click();
  });

  lcFileInput?.addEventListener("change", async (evt) => {
    const file = evt.target?.files?.[0];
    if (!file) return;
    try {
      const lowerName = (file.name || "").toLowerCase();
      const buf = await file.arrayBuffer();
      const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
      const isZipXlsx = lowerName.endsWith(".xlsx") || (head[0] === 0x50 && head[1] === 0x4b);

      if (isZipXlsx) {
        const res = await parseLivroCaixaXlsx(
          buf,
          readToolInput("livro-caixa"),
          getCurrentLcColumns(),
        );
        renderLivroCaixaGrid(res.state);
        setLcFeedback(
          `Planilha Excel/Sheets (.xlsx — ${res.importedMonths} meses, ${res.state.ano}) importada e validada como Zero-PII.`,
          "green",
        );
      } else {
        const rawText = new TextDecoder("utf-8").decode(buf);
        const trimmed = rawText.replace(/^\uFEFF/, "").trim();
        if (lowerName.endsWith(".json") || trimmed.startsWith("{")) {
          const restored = parseLivroCaixaJson(rawText);
          renderLivroCaixaGrid(restored);
          setLcFeedback(
            `Backup JSON (${restored.ano}, ${restored.categoria_mei}) restaurado e validado como Zero-PII.`,
            "green",
          );
        } else {
          const res = parseLivroCaixaCsvOrTsv(
            rawText,
            readToolInput("livro-caixa"),
            getCurrentLcColumns(),
          );
          renderLivroCaixaGrid(res.state);
          setLcFeedback(
            `Planilha CSV/TSV (${res.importedMonths} meses, ${res.state.ano}) importada e validada como Zero-PII.`,
            "green",
          );
        }
      }
      runActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao importar arquivo.", "red");
    } finally {
      lcFileInput.value = "";
    }
  });

  let LC_BANK_BATCH = null;
  const lcBankFileInput = document.getElementById("lc-bank-file-input");
  const lcBankPreviewPanel = document.getElementById("lc-bank-preview-panel");
  const lcBankSummaryEl = document.getElementById("lc-bank-summary");
  const lcBankTbody = document.getElementById("lc-bank-preview-tbody");
  const lcBankPrivacyBadge = document.getElementById("lc-bank-privacy-badge");

  const renderLcBankPreview = () => {
    if (!lcBankPreviewPanel || !lcBankSummaryEl || !lcBankTbody) return;
    if (!LC_BANK_BATCH || !Array.isArray(LC_BANK_BATCH.itens) || LC_BANK_BATCH.itens.length === 0) {
      lcBankPreviewPanel.hidden = true;
      lcBankTbody.replaceChildren();
      lcBankSummaryEl.replaceChildren();
      return;
    }
    const sum = summarizeBankBatch(LC_BANK_BATCH.itens);
    const pii = LC_BANK_BATCH.pii_descartados_resumo || {};
    if (lcBankPrivacyBadge) {
      const removedTotal =
        Number(pii.campos_conta_cabecalho || 0) +
        Number(pii.ids_bancarios_descartados || 0) +
        Number(pii.padroes_cpf_cnpj_email_removidos || 0) +
        Number(pii.descricoes_originais_descartadas || 0);
      lcBankPrivacyBadge.textContent = `Zero-PII ativo · ${removedTotal} campos/descrições descartados em RAM`;
    }
    lcBankSummaryEl.innerHTML = `
      <div class="metric-box"><span class="metric-label">Receitas (Serv + Com)</span><span class="metric-val">${money(sum.total_receitas_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Compras Mercadorias</span><span class="metric-val">${money(sum.total_compras_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Despesas Operac.</span><span class="metric-val">${money(sum.total_despesas_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Lançamentos Válidos / Ign.</span><span class="metric-val">${esc(sum.itens_validos)} / ${esc(sum.itens_ignorados)}</span></div>
    `;

    lcBankTbody.innerHTML = LC_BANK_BATCH.itens
      .slice(0, 120)
      .map((it) => {
        const mesStr = `${String(it.mes).padStart(2, "0")}/${it.ano}`;
        const dirLabel = it.direcao === "credito" ? "Crédito" : "Débito";
        const optsHtml = BANK_BATCH_CATEGORIES.map(
          (c) => `<option value="${esc(c.id)}"${it.categoria === c.id ? " selected" : ""}>${esc(c.label)}</option>`,
        ).join("");
        return `
          <tr>
            <td class="mono">${esc(mesStr)}</td>
            <td><span class="badge ${it.direcao === "credito" ? "badge-green" : "badge-amber"}">${esc(dirLabel)}</span></td>
            <td class="mono">${money(it.valor)}</td>
            <td><select data-lc-bank-item-id="${esc(it.id)}" style="font-size:0.78rem;max-width:220px;">${optsHtml}</select></td>
            <td><small>${esc(it.motivo_anonimo)}</small></td>
          </tr>
        `;
      })
      .join("");

    for (const sel of lcBankTbody.querySelectorAll("[data-lc-bank-item-id]")) {
      sel.addEventListener("change", () => {
        const targetId = Number(sel.getAttribute("data-lc-bank-item-id"));
        const item = LC_BANK_BATCH?.itens?.find((x) => x.id === targetId);
        if (item) {
          item.categoria = sel.value;
          const nextSum = summarizeBankBatch(LC_BANK_BATCH.itens);
          lcBankSummaryEl.innerHTML = `
            <div class="metric-box"><span class="metric-label">Receitas (Serv + Com)</span><span class="metric-val">${money(nextSum.total_receitas_brl)}</span></div>
            <div class="metric-box"><span class="metric-label">Compras Mercadorias</span><span class="metric-val">${money(nextSum.total_compras_brl)}</span></div>
            <div class="metric-box"><span class="metric-label">Despesas Operac.</span><span class="metric-val">${money(nextSum.total_despesas_brl)}</span></div>
            <div class="metric-box"><span class="metric-label">Lançamentos Válidos / Ign.</span><span class="metric-val">${esc(nextSum.itens_validos)} / ${esc(nextSum.itens_ignorados)}</span></div>
          `;
        }
      });
    }
    lcBankPreviewPanel.hidden = false;
  };

  document.getElementById("btn-lc-import-bank")?.addEventListener("click", () => {
    lcBankFileInput?.click();
  });

  lcBankFileInput?.addEventListener("change", async (evt) => {
    const file = evt.target?.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rawText = decodeBankBuffer(buf);
      const curState = readToolInput("livro-caixa");
      const defaultRevCat =
        curState.categoria_mei === "comercio" ? "receita_comercio" : "receita_servicos";
      const preset = document.getElementById("lc-bank-preset")?.value || "auto";
      LC_BANK_BATCH = parseBankStatementZeroPii(rawText, {
        preset,
        defaultRevenueCategory: defaultRevCat,
      });
      renderLcBankPreview();
      if (LC_BANK_BATCH.total_itens === 0) {
        setLcFeedback("Nenhuma transação válida localizada no extrato selecionado.", "amber");
      } else {
        setLcFeedback(
          `Extrato (${LC_BANK_BATCH.preset_detectado.toUpperCase()}) sanitizado em memória: ${LC_BANK_BATCH.total_itens} lançamentos anônimos prontos para revisão.`,
          "green",
        );
      }
    } catch (err) {
      LC_BANK_BATCH = null;
      renderLcBankPreview();
      setLcFeedback(err?.message || "Falha ao processar extrato bancário.", "red");
    } finally {
      lcBankFileInput.value = "";
    }
  });

  document.getElementById("btn-lc-bank-apply")?.addEventListener("click", () => {
    if (!LC_BANK_BATCH) return;
    try {
      const curState = readToolInput("livro-caixa");
      const mergeMode = document.getElementById("lc-bank-merge-mode")?.value || "somar";
      const useComNf = Boolean(document.getElementById("lc-bank-nf-mode")?.checked ?? true);
      const res = applyBankBatchToLivroCaixa(curState, LC_BANK_BATCH.itens, {
        mergeMode,
        useComNf,
        targetYear: curState.ano,
      });
      renderLivroCaixaGrid(res.state);
      LC_BANK_BATCH = null;
      renderLcBankPreview();
      setLcFeedback(
        `Lote aplicado: ${res.appliedCount} lançamentos consolidados em ${res.monthsAffected} meses (Zero-PII validado).`,
        "green",
      );
      runActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao aplicar extrato no Livro-Caixa.", "red");
    }
  });

  document.getElementById("btn-lc-bank-clear")?.addEventListener("click", () => {
    LC_BANK_BATCH = null;
    renderLcBankPreview();
    setLcFeedback("Lote temporário descartado da memória.", "green");
  });

  const lcPastePanel = document.getElementById("lc-paste-panel");
  const lcPasteTextarea = document.getElementById("lc-paste-textarea");
  document.getElementById("btn-lc-toggle-paste")?.addEventListener("click", () => {
    if (!lcPastePanel) return;
    lcPastePanel.hidden = !lcPastePanel.hidden;
    if (!lcPastePanel.hidden) lcPasteTextarea?.focus();
  });
  document.getElementById("btn-lc-close-paste")?.addEventListener("click", () => {
    if (lcPastePanel) lcPastePanel.hidden = true;
  });
  document.getElementById("btn-lc-apply-paste")?.addEventListener("click", () => {
    const raw = lcPasteTextarea?.value || "";
    try {
      const res = applyPastedGridToLivroCaixa(
        readToolInput("livro-caixa"),
        raw,
        1,
        0,
        getCurrentLcColumns(),
      );
      renderLivroCaixaGrid(res.state);
      if (lcPastePanel) lcPastePanel.hidden = true;
      setLcFeedback(
        res.mode === "table"
          ? `Tabela colada com sucesso (${res.importedMonths} meses, Zero-PII validado).`
          : `${res.cellsUpdated} células coladas a partir de Janeiro (Zero-PII validado).`,
        "green",
      );
      runActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao processar dados colados.", "red");
    }
  });

  for (const btn of document.querySelectorAll("[data-group-filter]")) {
    btn.addEventListener("click", () => {
      applyHubGroupFilter(btn.getAttribute("data-group-filter") || "all");
    });
  }

  const toggleTriageBtn = document.getElementById("btn-toggle-triage");
  const triageBody = document.getElementById("triage-body");
  toggleTriageBtn?.addEventListener("click", () => {
    if (!triageBody) return;
    const isExpanded = toggleTriageBtn.getAttribute("aria-expanded") !== "false";
    triageBody.hidden = isExpanded;
    toggleTriageBtn.setAttribute("aria-expanded", isExpanded ? "false" : "true");
    toggleTriageBtn.textContent = isExpanded ? "Expandir" : "Recolher";
  });

  const momentsBox = document.getElementById("triage-moments");
  const needsBox = document.getElementById("triage-needs");
  const hintBox = document.getElementById("triage-needs-hint");
  if (momentsBox && needsBox) {
    momentsBox.innerHTML = TRIAGE_MOMENTS.map(
      (m) =>
        `<button type="button" class="triage-chip" data-triage-moment="${esc(m.id)}" aria-pressed="false" title="${esc(m.subtitle)}">${esc(m.label)}</button>`,
    ).join("");

    let selectedMoment = "";
    momentsBox.addEventListener("click", (evt) => {
      const btn = evt.target?.closest?.("[data-triage-moment]");
      if (!btn) return;
      const momentId = btn.getAttribute("data-triage-moment");
      selectedMoment = momentId || "";
      for (const mBtn of momentsBox.querySelectorAll("[data-triage-moment]")) {
        mBtn.setAttribute("aria-pressed", mBtn === btn ? "true" : "false");
      }
      const momentObj = TRIAGE_MOMENTS.find((m) => m.id === selectedMoment);
      if (!momentObj) return;
      needsBox.innerHTML = momentObj.needs
        .map(
          (n) =>
            `<button type="button" class="triage-chip" data-triage-need="${esc(n.id)}" title="${esc(n.hint)}">${esc(n.label)}</button>`,
        )
        .join("");
      needsBox.hidden = false;
      if (hintBox) {
        hintBox.textContent = `${momentObj.subtitle} — clique na necessidade acima para abrir a calculadora ideal.`;
        hintBox.hidden = false;
      }
    });

    needsBox.addEventListener("click", (evt) => {
      const btn = evt.target?.closest?.("[data-triage-need]");
      if (!btn || !selectedMoment) return;
      const needId = btn.getAttribute("data-triage-need");
      const rec = resolveTriageRecommendation(selectedMoment, needId);
      if (!rec) return;
      for (const nBtn of needsBox.querySelectorAll("[data-triage-need]")) {
        nBtn.setAttribute("aria-pressed", nBtn === btn ? "true" : "false");
      }
      if (hintBox) {
        hintBox.textContent = rec.hint;
        hintBox.hidden = false;
      }
      if (rec.refDate && document.querySelector(`#ref-date-select option[value="${rec.refDate}"]`)) {
        document.getElementById("ref-date-select").value = rec.refDate;
        updateVersionBadge();
      }
      if (rec.formState) {
        applyToolState(rec.toolId, rec.refDate || getRefDate(), rec.formState);
      } else {
        switchTool(rec.toolId);
      }
      document.querySelector(".workspace")?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    });
  }

  document.getElementById("btn-ue-reset-canais")?.addEventListener("click", () => {
    renderUeChannelsTable(DEFAULT_CANAIS_VENDA);
    runActiveTool();
  });

  const applyLoadedXmlText = (rawInput, label) => {
    const badge = document.getElementById("xml-sanitize-badge");
    try {
      const { entrada, resumo_sanitizacao } = sanitizeFiscalXml(rawInput);
      const removed = resumo_sanitizacao.pii_removidos_total;
      if (badge) {
        badge.className = "alert-box green";
        badge.innerHTML =
          `<strong>${esc(label)} sanitizado em memória local (Zero-PII):</strong> ` +
          `${removed} tag(s)/atributo(s) sensíveis descartados ` +
          `(ID=${resumo_sanitizacao.tags_identificacao_removidas}, ` +
          `End=${resumo_sanitizacao.tags_endereco_removidas}, ` +
          `Chaves/Núm=${resumo_sanitizacao.tags_chaves_numeros_removidas}, ` +
          `Texto/Assin=${resumo_sanitizacao.tags_texto_livre_removidas}).`;
      }
      applyToolState("validador-xml", getRefDate(), entrada);
      runActiveTool();
    } catch (err) {
      if (badge) {
        badge.className = "alert-box red";
        badge.textContent = `Falha ao ler XML: ${err?.message ?? err}`;
      }
    }
  };

  const xmlFileInput = document.getElementById("xml-file-input");
  document.getElementById("btn-xml-load-file")?.addEventListener("click", () => {
    if (xmlFileInput) {
      xmlFileInput.value = "";
      xmlFileInput.click();
    }
  });
  xmlFileInput?.addEventListener("change", async (evt) => {
    const file = evt.target?.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const xmlStr = decodeXmlBytes(buf);
    applyLoadedXmlText(xmlStr, "Arquivo XML local");
  });
  document.getElementById("btn-xml-sample-mei")?.addEventListener("click", () => {
    applyLoadedXmlText(SAMPLE_XML_NFE_MEI_2027, "NF-e Fictícia MEI 2027");
  });
  document.getElementById("btn-xml-sample-me-st")?.addEventListener("click", () => {
    applyLoadedXmlText(SAMPLE_XML_NFE_ME_BITRIBUTACAO, "NF-e Fictícia ME ST/Mono");
  });
  document.getElementById("btn-xml-sample-nfse")?.addEventListener("click", () => {
    applyLoadedXmlText(SAMPLE_XML_NFSE_NACIONAL_2027, "NFS-e Nacional Fictícia 2027");
  });

  let raioxShowAll = false;
  const setRaioXStep = (stepStr) => {
    raioxShowAll = false;
    const toggleBtn = document.getElementById("btn-rx-toggle-all");
    if (toggleBtn) toggleBtn.textContent = "Ver todos os passos";
    for (const panel of document.querySelectorAll(".raiox-step-panel")) {
      panel.hidden = panel.getAttribute("data-raiox-panel") !== String(stepStr);
    }
    for (const pill of document.querySelectorAll(".raiox-step-pill")) {
      if (pill.getAttribute("data-raiox-step") === String(stepStr)) {
        pill.setAttribute("aria-current", "step");
      } else {
        pill.removeAttribute("aria-current");
      }
    }
  };
  for (const btn of document.querySelectorAll("[data-raiox-step]")) {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-raiox-step");
      if (target) setRaioXStep(target);
    });
  }
  document.getElementById("btn-rx-toggle-all")?.addEventListener("click", (evt) => {
    raioxShowAll = !raioxShowAll;
    if (raioxShowAll) {
      for (const panel of document.querySelectorAll(".raiox-step-panel")) {
        panel.hidden = false;
      }
      for (const pill of document.querySelectorAll(".raiox-step-pill")) {
        pill.removeAttribute("aria-current");
      }
      evt.currentTarget.textContent = "Modo passo a passo";
    } else {
      setRaioXStep("1");
    }
  });
}

async function init() {
  const initialToolId = getInitialToolId();
  const basePrefix = initialToolId ? "../data/" : "./data/";
  const [paramsResp, anexoResp] = await Promise.all([
    fetch(`${basePrefix}params.json`),
    fetch(`${basePrefix}anexo_xi.json`),
  ]);
  PARAMS_PAYLOAD = await paramsResp.json();
  ANEXO_CATALOG = await anexoResp.json();

  updateVersionBadge();
  renderLivroCaixaGrid(createDefaultLivroCaixaState(2027, "servicos"));
  renderUeChannelsTable(DEFAULT_CANAIS_VENDA);
  wireEvents();
  registerWebMcpTools(PARAMS_PAYLOAD, ANEXO_CATALOG);

  const shared = parseShareFragment(window.location.hash);
  if (shared?.toolId && TOOL_IDS.includes(shared.toolId)) {
    applyToolState(shared.toolId, shared.refDate, shared.formState);
  } else if (initialToolId && TOOL_IDS.includes(initialToolId)) {
    switchTool(initialToolId);
  } else {
    runActiveTool();
  }

  if ("serviceWorker" in navigator && !initialToolId) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

init().catch((err) => {
  const root = document.getElementById("results-root");
  if (root) {
    root.innerHTML = `<div class="alert-box red">Erro ao inicializar motor local: ${esc(err?.message ?? err)}</div>`;
  }
});
