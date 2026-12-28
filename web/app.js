import {
  DEFAULT_CANAIS_VENDA,
  centsToFixed,
  selectParams,
  toCents,
} from "./engine/core.js";
import { parseShareFragment, serializeShareFragment } from "./share-state.js";
import {
  HUB_GROUP_LABELS,
  TOOL_PROFILES,
  TRIAGE_MOMENTS,
  comparePinnedScenario,
  extractComparableMetrics,
  getCompanionEcosystemLinks,
  getGroupForTool,
  getProfileForTool,
  resolveTriageRecommendation,
} from "./hub-ux.js";
import {
  TOOL_IDS,
  TOOL_SLUGS,
  TOOL_TITLES,
  appState,
  getAssetPrefix,
  getInitialToolId,
  getRefDate,
  getToolIdFromSlugOrId,
} from "./app/state.js";
import { esc, money, safeHttpsUrl } from "./app/dom.js";
import {
  applyToolState as applyToolStateBase,
  readToolInput as readToolInputBase,
  renderUeChannelsTable,
} from "./app/forms.js";
import { PRESETS } from "./app/presets.js";
import {
  isReportToolsLoaded,
  loadAnexoCatalog,
  loadLivroCaixaUi,
  loadNcmCatalog,
  loadPncpUi,
  loadReportTools,
  loadToolBundle,
  loadWebMcp,
  loadXmlSanitizer,
  needsAnexoCatalog,
  needsNcmCatalog,
} from "./app/loaders.js";
import {
  bindHubSearchShortcuts,
  createCommandPalette,
  formatShortcutLabel,
} from "./vendor/ecobr/eco-shell.js";
import { initEcoPrefs } from "./vendor/ecobr/prefs.js";
import { applySharedMeiProfile, syncMeiControlToShared } from "./shared-state.js";

const HOME_DOCUMENT_TITLE =
  typeof document !== "undefined" ? document.title : "mei-br";

let lcModule = null;
let pncpModule = null;
let reportModule = null;

async function ensureAnexoCatalog() {
  if (!appState.anexoCatalog) {
    appState.anexoCatalog = await loadAnexoCatalog(getAssetPrefix());
  }
  return appState.anexoCatalog;
}

function populateNcmDatalist(catalog) {
  if (typeof document === "undefined") return;
  const itens = Array.isArray(catalog?.itens) ? catalog.itens : [];
  for (const listId of ["imp-ncm-datalist", "expp-ncm-datalist"]) {
    const datalist = document.getElementById(listId);
    if (!datalist || datalist.childElementCount > 0) continue;
    for (const item of itens) {
      const opt = document.createElement("option");
      opt.value = String(item.ncm || "");
      const anuentes =
        Array.isArray(item.orgaos_anuentes) && item.orgaos_anuentes.length > 0
          ? ` [${item.orgaos_anuentes.join(", ")}]`
          : "";
      opt.textContent = `${item.ncm_formatado || item.ncm} — ${item.descricao || ""}${anuentes}`;
      datalist.appendChild(opt);
    }
  }
}

async function ensureNcmCatalog() {
  if (!appState.ncmCatalog) {
    appState.ncmCatalog = await loadNcmCatalog(getAssetPrefix());
  }
  populateNcmDatalist(appState.ncmCatalog);
  return appState.ncmCatalog;
}

async function ensureLivroCaixaUi() {
  if (!lcModule) {
    const mod = await loadLivroCaixaUi();
    mod.initLivroCaixaUi({ runActiveTool });
    lcModule = mod;
  } else if (appState.pendingLivroCaixaShare) {
    const pending = appState.pendingLivroCaixaShare;
    appState.pendingLivroCaixaShare = null;
    lcModule.applyLivroCaixaFormState(pending, runActiveTool);
  }
  return lcModule;
}

async function ensurePncpUi() {
  if (!pncpModule) {
    const mod = await loadPncpUi();
    mod.initPncpUi({ applyToolState, ensureAnexoCatalog });
    pncpModule = mod;
  }
  return pncpModule;
}

async function ensureReportTools() {
  if (!reportModule) {
    reportModule = await loadReportTools();
  }
  return reportModule;
}

function readToolInput(toolId) {
  return readToolInputBase(
    toolId,
    lcModule ? { readLivroCaixaInput: lcModule.readLivroCaixaInput } : {},
  );
}

function updateVersionBadge() {
  const active = selectParams(appState.paramsPayload, getRefDate());
  const badge = document.getElementById("active-version-badge");
  if (!badge) return;
  badge.textContent =
    `Tabela ${active.meta.version}` + (active.meta.provisional ? " [Provisório]" : " [Vigente]");
  badge.className = "sr-only";
}

function normalizeSearchText(raw) {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const TOOL_KEYWORDS = {
  cnae: "cnae anexo xi ocupacoes eletricista caminhoneiro programador das art 18b 20% inss",
  "guia-mei": "abrir alterar migrar baixar mei gov.br gratuito golpe taxa ccmei dasn",
  "calendario-obrigacoes": "calendario fiscal det dasn defis das nfse fgts ics agenda 2027 2028",
  "livro-caixa": "livro caixa anexo x extrato ofx csv excel xlsx dasn simei relatorio mensal",
  "previdencia-mei": "inss previdencia carencia maternidade aposentadoria auxilio doenca gps 1910 15% 8%",
  "preco-nfse": "preco nota fiscal nfse nfe cgsn 195 196 maed dasn pessoa fisica",
  "validador-xml": "validador xml nfse nfe nfce crt 4 csosn cfop ctribnac nbs ibs cbs",
  "unit-economics-difal": "unit economics canal ifood shopee mercado livre amazon maquininha pix difal icms",
  "compras-publicas": "vender governo licitacao pncp radar editais contratamais brasil cota 25 sicaf",
  "exportacao-servicos": "exportacao exterior usd eur gbp cambio iof 0 iss pis cofins dev ti",
  funcionario: "funcionario empregado folha 3% inss 8% fgts 13 ferias art 18c 2027",
  "rescisao-equipe": "rescisao trct demissao acordo 484a ferias 13 equipe multa fgts",
  "irpf-mei": "irpf dirpf imposto de renda lucro isento 8% 16% 32% 5000 lei 15270 contador",
  "conflitos-mei": "clt seguro desemprego bolsa familia bpc socio servidor teto inss conflito",
  perdao: "perdao remissao divida lc 238 2026 das atrasado pgmei portaria 740 golpe",
  "parcelamento-dividas": "parcelamento divida ativa pgfn 60x capag pequeno valor termo exclusao simples",
  "raio-x": "raio x diagnostico completo 14 motores top 3 riscos economias score",
  desenquadramento: "estouro teto 81k 110k 140k lc 238 regra 80% compras cgsn 198 desenquadramento",
  nanoempreendedor: "nanoempreendedor lc 214 2027 uber ifood app 25% ibs cbs mei me",
  "credito-mei": "credito emprestimo procred 360 pronampe acredita selic cet price sac",
  "fator-r": "fator r 28% pro-labore anexo v iii simples nacional inss 11% lei 15270",
  "segregacao-pgdas": "segregacao pgdas monofasico pis cofins icms st iss retido 5 anos restituicao",
  "simples-vs-presumido": "simples nacional anexo iv lucro presumido cpp 20% rat inss patronal terceiros",
  "retirada-socios-me": "retirada socios dividendos lucro isento trava 50k irrf 10% ei slu ltda dre",
  "reforma-tributaria": "reforma tributaria ibs cbs das hibrido credito b2b lc 214 cgsn 190",
  "capital-de-giro-split": "capital de giro ncg pme pmr pmp split payment lc 214 pix cartao",
  "importacao-produtos":
    "importacao produtos china eua ncm ii ipi pis cofins icms rts importa facil duimp siscomex radar afrmm landing cost",
  "exportacao-produtos":
    "exportacao produtos mercadorias exporta facil due du-e ncm imunidade pis cofins icms ipi teto adicional simples drawback reintegra iof 0",
};

function initMeiCommandPalette() {
  if (typeof document === "undefined") return null;
  const triggerEl = document.getElementById("btn-cmd-palette");
  const shortcutLabel = formatShortcutLabel();
  if (triggerEl) {
    triggerEl.textContent = `Buscar (${shortcutLabel})`;
    triggerEl.setAttribute("aria-label", `Buscar ferramenta (${shortcutLabel})`);
    triggerEl.setAttribute("title", `Busca rápida (${shortcutLabel})`);
  }
  const items = TOOL_IDS.map((id) => {
    const card = document.querySelector(`.hub-card[data-tool="${id}"]`);
    const kwRaw = card?.getAttribute("data-keywords") || TOOL_KEYWORDS[id] || "";
    const groupLabel = HUB_GROUP_LABELS[getGroupForTool(id)] || "Ferramentas";
    return {
      id,
      title: (TOOL_TITLES[id] || id).replace(/^\d+\.\s*/, ""),
      category: groupLabel,
      keywords: [id, TOOL_SLUGS[id] || id, groupLabel, ...kwRaw.split(/\s+/)].filter(Boolean),
    };
  });
  return createCommandPalette({
    items,
    triggerEl,
    placeholder: "Buscar ferramenta MEI / ME ou imposto...",
    onSelect: (item) => {
      if (item?.id) {
        switchTool(item.id, { updateHash: !getInitialToolId(), scrollTop: true });
      }
    },
  });
}

function openDialog(el) {
  if (!el) return;
  if (typeof el.showModal === "function") {
    if (!el.open) el.showModal();
  } else {
    el.setAttribute("open", "");
  }
}

function closeDialog(el) {
  if (!el) return;
  if (typeof el.close === "function") {
    if (el.open) el.close();
  } else {
    el.removeAttribute("open");
  }
}

function isDialogOpen(el) {
  if (!el) return false;
  return Boolean(el.open || el.hasAttribute("open"));
}

function syncProfileTabPills(activeProfile) {
  for (const pill of document.querySelectorAll("[data-profile-tab]")) {
    const val = pill.getAttribute("data-profile-tab");
    const active = val === activeProfile;
    pill.classList.toggle("is-active", active);
    pill.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

const GROUP_CHIP_LABELS = {
  all: "Todas",
  rotina_mei: "Rotina & CNAE",
  vendas_notas: "Preços & Governo",
  equipe_dividas: "Equipe & Dívidas",
  transicao_me: "Diagnóstico",
  estrategia_me: "Estratégia ME",
};

function syncGroupFilterChips(activeProfile, activeGroup) {
  const counts = { all: 0 };
  for (const card of document.querySelectorAll(".hub-card[data-tool]")) {
    const toolId = card.getAttribute("data-tool") || "";
    const cardProfile = card.getAttribute("data-profile") || getProfileForTool(toolId);
    if (activeProfile !== "all" && cardProfile !== activeProfile) continue;
    const grp = card.getAttribute("data-group") || getGroupForTool(toolId);
    counts.all += 1;
    counts[grp] = (counts[grp] || 0) + 1;
  }
  for (const pill of document.querySelectorAll("[data-group-filter]")) {
    const val = pill.getAttribute("data-group-filter") || "all";
    const count = counts[val] || 0;
    const baseLabel = GROUP_CHIP_LABELS[val] || val;
    pill.textContent = `${baseLabel} (${count})`;
    pill.hidden = val !== "all" && count === 0;
    const active = val === activeGroup;
    pill.classList.toggle("is-active", active);
    pill.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

function filterHubCards() {
  const hubView = document.getElementById("hub-view");
  if (!hubView) return;
  const searchInput = document.getElementById("hub-search");
  const clearBtn = document.getElementById("btn-clear-search");
  const statusEl = document.getElementById("hub-search-status");
  const emptyEl = document.getElementById("hub-empty");

  const query = normalizeSearchText(searchInput?.value || "");
  const tokens = query.split(/\s+/).filter(Boolean);
  const activeGroup = appState.activeGroup || "all";
  const activeProfile = appState.activeProfile || "mei";
  if (clearBtn) clearBtn.hidden = query.length === 0;

  syncGroupFilterChips(activeProfile, activeGroup);

  let visibleCount = 0;
  for (const groupEl of hubView.querySelectorAll(".hub-group[data-group-section]")) {
    const groupId = groupEl.getAttribute("data-group-section") || "";
    const groupAllowed = activeGroup === "all" || activeGroup === groupId;
    let groupVisible = 0;

    for (const card of groupEl.querySelectorAll(".hub-card[data-tool]")) {
      const toolId = card.getAttribute("data-tool") || "";
      const cardProfile = card.getAttribute("data-profile") || getProfileForTool(toolId);
      const profileAllowed =
        tokens.length > 0 || activeProfile === "all" || cardProfile === activeProfile;
      const cardText = normalizeSearchText(
        `${card.getAttribute("data-keywords") || ""} ${card.textContent || ""}`,
      );
      const matches =
        groupAllowed &&
        profileAllowed &&
        (tokens.length === 0 || tokens.every((tok) => cardText.includes(tok)));
      card.hidden = !matches;
      if (matches) {
        groupVisible += 1;
        visibleCount += 1;
      }
    }
    groupEl.hidden = groupVisible === 0;
  }

  if (emptyEl) emptyEl.hidden = visibleCount > 0;
  if (statusEl) {
    const totalTools = TOOL_IDS.length;
    const meiTotal = TOOL_PROFILES.mei.length;
    const meTotal = TOOL_PROFILES.me.length;
    if (tokens.length === 0 && activeGroup === "all") {
      if (activeProfile === "mei") {
        statusEl.textContent = `Exibindo ${meiTotal} de ${totalTools} ferramentas (MEI)`;
      } else if (activeProfile === "me") {
        statusEl.textContent = `Exibindo ${meTotal} de ${totalTools} ferramentas (ME)`;
      } else {
        statusEl.textContent = `Exibindo ${totalTools} de ${totalTools} ferramentas`;
      }
    } else {
      statusEl.textContent = `Exibindo ${visibleCount} de ${totalTools} ferramentas`;
    }
  }
}

function applyHubProfileFilter(profileId) {
  const nextProfile = profileId === "me" || profileId === "all" ? profileId : "mei";
  appState.activeProfile = nextProfile;
  if (appState.activeGroup && appState.activeGroup !== "all" && nextProfile !== "all") {
    const groupCards = Array.from(
      document.querySelectorAll(`.hub-card[data-group="${appState.activeGroup}"]`),
    );
    const hasMatchInProfile = groupCards.some(
      (c) =>
        (c.getAttribute("data-profile") || getProfileForTool(c.getAttribute("data-tool"))) ===
        nextProfile,
    );
    if (!hasMatchInProfile) {
      appState.activeGroup = "all";
    }
  }
  syncProfileTabPills(nextProfile);
  filterHubCards();
}

function applyHubGroupFilter(groupId) {
  const nextGroup = groupId || "all";
  appState.activeGroup = nextGroup;
  filterHubCards();
}

function navigateToToolPage(toolId, frag = "") {
  const base = getAssetPrefix();
  const slug = TOOL_SLUGS[toolId] || toolId;
  const suffix = frag || `#${toolId}`;
  const targetUrl =
    typeof navigator !== "undefined" && navigator.onLine === false
      ? `${base}${suffix}`
      : `${base}${slug}/${frag}`;
  if (typeof window !== "undefined" && window.location) {
    window.location.href = targetUrl;
  }
}

function showHub({ updateHash = true, scrollTop = true } = {}) {
  const hubView = document.getElementById("hub-view");
  if (!hubView) {
    if (typeof window !== "undefined" && window.location) {
      window.location.href = getAssetPrefix();
    }
    return;
  }

  appState.viewMode = "hub";
  if (typeof document !== "undefined") {
    document.body?.classList?.remove("is-tool-mode");
  }
  hubView.hidden = false;
  const activeBar = document.getElementById("active-calc-bar");
  const workspace = document.getElementById("workspace-view");
  const hero = document.getElementById("home-raiox-hero");
  const sharePanel = document.getElementById("share-panel");
  const protoPanel = document.getElementById("protocol-panel");

  if (activeBar) activeBar.hidden = true;
  if (workspace) workspace.hidden = true;
  if (hero) hero.hidden = false;
  closeDialog(sharePanel);
  closeDialog(protoPanel);
  for (const id of TOOL_IDS) {
    const panel = document.getElementById(`form-panel-${id}`);
    if (panel) panel.hidden = true;
  }

  if (typeof document !== "undefined") {
    document.title = HOME_DOCUMENT_TITLE;
  }
  if (updateHash && typeof window !== "undefined" && window.location?.hash) {
    window.history?.replaceState?.(null, "", window.location.pathname);
  }
  if (scrollTop && typeof window !== "undefined") {
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }
}

function applyToolState(toolId, refDate, formState) {
  if (!TOOL_IDS.includes(toolId)) return;
  if (!document.getElementById(`form-panel-${toolId}`)) {
    let frag = `#${toolId}`;
    try {
      frag = serializeShareFragment(toolId, refDate || getRefDate(), formState || {});
    } catch {
      frag = `#${toolId}`;
    }
    navigateToToolPage(toolId, frag);
    return;
  }
  return applyToolStateBase(toolId, refDate, formState, {
    updateVersionBadge,
    switchTool,
    applyLivroCaixaFormState: lcModule ? lcModule.applyLivroCaixaFormState : null,
  });
}

function switchTool(toolId, { preserveTitle = false, updateHash = false, scrollTop = true } = {}) {
  if (!TOOL_IDS.includes(toolId)) return;
  const targetPanel = document.getElementById(`form-panel-${toolId}`);
  if (!targetPanel) {
    navigateToToolPage(toolId);
    return;
  }

  const wasInHub = appState.viewMode === "hub";
  appState.viewMode = "tool";
  appState.activeTool = toolId;
  if (typeof document !== "undefined") {
    document.body?.classList?.add("is-tool-mode");
  }

  const hubView = document.getElementById("hub-view");
  const activeBar = document.getElementById("active-calc-bar");
  const workspace = document.getElementById("workspace-view");
  const hero = document.getElementById("home-raiox-hero");

  if (hubView) hubView.hidden = true;
  if (activeBar) activeBar.hidden = false;
  if (workspace) workspace.hidden = false;
  if (hero) hero.hidden = true;

  for (const id of TOOL_IDS) {
    const panel = document.getElementById(`form-panel-${id}`);
    if (panel) panel.hidden = id !== toolId;
  }

  const cleanTitle = (TOOL_TITLES[toolId] || toolId).replace(/^\d+\.\s*/, "");
  const crumb = document.getElementById("active-calc-breadcrumb");
  if (crumb) {
    const groupLabel = HUB_GROUP_LABELS[getGroupForTool(toolId)] || "Calculadoras";
    crumb.textContent = `${groupLabel} › ${cleanTitle}`;
  }
  const quickSel = document.getElementById("quick-calc-select");
  if (quickSel) quickSel.value = toolId;

  if (!preserveTitle && typeof document !== "undefined" && TOOL_TITLES[toolId]) {
    document.title = `${cleanTitle} — mei-br`;
  }

  if (
    updateHash &&
    !getInitialToolId() &&
    typeof window !== "undefined" &&
    !String(window.location?.hash || "").startsWith("#s=")
  ) {
    const nextHash = `#${toolId}`;
    if (wasInHub) {
      window.history?.pushState?.(null, "", nextHash);
    } else {
      window.history?.replaceState?.(null, "", nextHash);
    }
  }

  const sharePanel = document.getElementById("share-panel");
  closeDialog(sharePanel);
  const protoPanel = document.getElementById("protocol-panel");
  closeDialog(protoPanel);
  if (toolId === "compras-publicas") {
    void ensurePncpUi().then((mod) => mod.ensurePncpLoaded());
  }
  void runActiveTool();

  if (scrollTop && typeof window !== "undefined") {
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }
}

function buildCurrentShareUrl() {
  const rawInput = readToolInput(appState.activeTool);
  const payload =
    appState.activeTool === "livro-caixa" && lcModule
      ? lcModule.compactLivroCaixaState(rawInput)
      : rawInput;
  const frag = serializeShareFragment(appState.activeTool, getRefDate(), payload);
  const fullUrl = `${window.location.origin}${window.location.pathname}${frag}`;
  return { frag, fullUrl };
}

async function refreshPrintDossier() {
  const headerEl = document.getElementById("print-dossier-header");
  const footerEl = document.getElementById("print-dossier-footer");
  if (!headerEl && !footerEl) return;

  const rep = await ensureReportTools();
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
  const activePanel = document.getElementById(`form-panel-${appState.activeTool}`);
  const paramsSummary = rep.collectPanelParameters(activePanel);

  rep.populatePrintDossier({
    headerEl,
    footerEl,
    toolTitle: TOOL_TITLES[appState.activeTool] || "Simulação MEI / ME",
    versionLabel: versionBadge,
    refDateLabel,
    paramsSummary,
    shareUrl,
    includeQr,
    legalNotice: appState.lastResult?.aviso_legal || "",
    generatedAtLabel: new Date().toLocaleString("pt-BR"),
  });
}

async function refreshOpenSharePanel() {
  const sharePanel = document.getElementById("share-panel");
  const qrSlot = document.getElementById("share-qr-slot");
  const urlBox = document.getElementById("share-url-text");
  if (!sharePanel || !isDialogOpen(sharePanel)) return;

  const rep = await ensureReportTools();
  try {
    const { frag, fullUrl } = buildCurrentShareUrl();
    window.history.replaceState(null, "", frag);
    urlBox.textContent = fullUrl;
    rep.renderShareQrInto(qrSlot, fullUrl, { size: 152 });
  } catch (err) {
    qrSlot.replaceChildren();
    urlBox.textContent =
      err?.message || "Não foi possível gerar link com os dados informados.";
  }
}

async function refreshOpenProtocolPanel() {
  const protocolPanel = document.getElementById("protocol-panel");
  const textarea = document.getElementById("protocol-draft-text");
  if (!protocolPanel || !isDialogOpen(protocolPanel) || !textarea) return;

  const rep = await ensureReportTools();
  const refSelect = document.getElementById("ref-date-select");
  const selectedOpt = refSelect?.selectedOptions?.[0];
  const refDateLabel = selectedOpt ? selectedOpt.textContent.trim() : getRefDate();
  const versionBadge =
    document.getElementById("active-version-badge")?.textContent?.trim() || "";
  const activePanel = document.getElementById(`form-panel-${appState.activeTool}`);
  const paramsSummary = rep.collectPanelParameters(activePanel);

  textarea.value = rep.buildProtocolText({
    toolId: appState.activeTool,
    toolTitle: TOOL_TITLES[appState.activeTool] || "Simulação MEI / ME",
    refDateLabel,
    versionLabel: versionBadge,
    paramsSummary,
    result: appState.lastResult,
  });
}

function pinCurrentScenarioAsA() {
  if (!appState.lastResult) return;
  const refSelect = document.getElementById("ref-date-select");
  const refLabel = refSelect?.selectedOptions?.[0]?.textContent?.trim() || getRefDate();
  const metrics = extractComparableMetrics(appState.activeTool, appState.lastResult);
  appState.pinnedScenarios.set(appState.activeTool, {
    toolId: appState.activeTool,
    label: `Cenário A (${refLabel.split("(")[0].trim()} · Tab. ${appState.lastResult.versao_tabela})`,
    refDate: getRefDate(),
    versao_tabela: appState.lastResult.versao_tabela || "",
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

  const pinA = appState.pinnedScenarios.get(appState.activeTool);
  if (!pinA || !appState.lastResult) {
    comparePanel.hidden = true;
    comparePanel.innerHTML = "";
    if (wrapPrint) wrapPrint.hidden = true;
    if (pinBtn) pinBtn.textContent = "Fixar Cenário A (Comparar)";
    return;
  }

  const refSelect = document.getElementById("ref-date-select");
  const refLabel = refSelect?.selectedOptions?.[0]?.textContent?.trim() || getRefDate();
  const currentB = {
    toolId: appState.activeTool,
    label: `Cenário B (${refLabel.split("(")[0].trim()} · Tab. ${appState.lastResult.versao_tabela})`,
    refDate: getRefDate(),
    versao_tabela: appState.lastResult.versao_tabela || "",
    metrics: extractComparableMetrics(appState.activeTool, appState.lastResult),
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
    appState.pinnedScenarios.delete(appState.activeTool);
    renderComparePanel();
  });
}

function renderCompanionLinks(toolId) {
  const slot = document.getElementById("companion-links-slot");
  if (!slot) return;
  const links = getCompanionEcosystemLinks(toolId);
  if (!links.length) {
    slot.innerHTML = "";
    slot.hidden = true;
    return;
  }
  const portals = [...new Set(links.map((l) => l.portal).filter(Boolean))];
  const stripTitle =
    portals.length > 1
      ? `Simuladores Complementares nos Portais Irmãos (${portals.join(", ")}):`
      : `Simuladores Complementares no Portal Irmão (${portals[0] || "direitos-br"}):`;
  slot.hidden = false;
  slot.innerHTML = `
    <div class="companion-strip-title">${esc(stripTitle)}</div>
    <div class="companion-grid">
      ${links
        .map((l) => {
          const safeUrl = safeHttpsUrl(l.url);
          if (!safeUrl) return "";
          return `
          <a class="companion-link" href="${esc(safeUrl)}">
            <strong>${esc(l.title)} →</strong>
            <span>${esc(l.subtitle)}</span>
          </a>`;
        })
        .join("")}
    </div>
  `;
}

async function runActiveTool() {
  if (!appState.paramsPayload) return;
  const seq = ++appState.runSeq;
  const root = document.getElementById("results-root");
  try {
    await runActiveToolInner(root, seq);
  } catch (err) {
    if (seq !== appState.runSeq) return;
    if (root) {
      root.innerHTML = `<div class="alert-box red">Verifique os valores informados: ${esc(err?.message ?? err)}</div>`;
    }
  }
}

async function runActiveToolInner(root, seq) {
  const tool = appState.activeTool;
  const refDate = getRefDate();
  const paramsPayload = appState.paramsPayload;

  if (needsAnexoCatalog(tool) && !appState.anexoCatalog) {
    await ensureAnexoCatalog();
    if (seq !== appState.runSeq) return;
  }
  if (needsNcmCatalog(tool) && !appState.ncmCatalog) {
    await ensureNcmCatalog();
    if (seq !== appState.runSeq) return;
  }
  if (tool === "livro-caixa") {
    await ensureLivroCaixaUi();
    if (seq !== appState.runSeq) return;
  }

  const { engine, render } = await loadToolBundle(tool);
  if (seq !== appState.runSeq) return;

  const input = readToolInput(tool);
  const anexoCatalog = appState.anexoCatalog;

  if (tool === "cnae") {
    appState.lastResult = engine.evaluateCnaeMei(input, paramsPayload, anexoCatalog, refDate);
    root.innerHTML = render.renderCnaeResults(appState.lastResult);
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
        void ensurePncpUi().then((pncp) => {
          const qEl = document.getElementById("pncp-cnae-query");
          const grpEl = document.getElementById("pncp-cnae-group");
          const sortEl = document.getElementById("pncp-sort");
          const panelEl = document.getElementById("pncp-radar-panel");
          if (qEl) qEl.value = cnaeVal;
          if (grpEl) grpEl.value = "all";
          if (sortEl && cnaeVal) sortEl.value = "cnae_match";
          if (panelEl) panelEl.open = true;
          appState.pncpVisibleLimit = 20;
          switchTool("compras-publicas");
          if (appState.pncpBootstrapped) {
            pncp.renderPncpNoticeList();
          } else {
            void pncp.ensurePncpLoaded();
          }
          panelEl?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        });
      });
    }
  } else if (tool === "desenquadramento") {
    appState.lastResult = engine.evaluateDesenquadramentoMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderDesenquadramentoResults(appState.lastResult);
  } else if (tool === "perdao") {
    appState.lastResult = engine.evaluatePerdaoDividasMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderPerdaoResults(appState.lastResult);
    const icsBtn = document.getElementById("btn-perdao-ics");
    if (icsBtn) {
      icsBtn.addEventListener("click", async () => {
        const rep = await ensureReportTools();
        const content = rep.buildPerdao2027Ics(appState.lastResult.cronograma_6_meses_2027);
        rep.triggerIcsDownload("perdao-mei-6-das-2027.ics", content);
      });
    }
  } else if (tool === "funcionario") {
    appState.lastResult = engine.evaluateFuncionarioMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderFuncionarioResults(appState.lastResult);
  } else if (tool === "preco-nfse") {
    appState.lastResult = engine.evaluatePrecoNfseMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderPrecoNfseResults(appState.lastResult);
    document.getElementById("btn-preco-open-lc")?.addEventListener("click", () => {
      switchTool("livro-caixa");
    });
  } else if (tool === "compras-publicas") {
    appState.lastResult = engine.evaluateComprasPublicasMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderComprasPublicasResults(appState.lastResult);
    if (!appState.pncpBootstrapped) {
      void ensurePncpUi().then((pncp) => pncp.ensurePncpLoaded());
    }
  } else if (tool === "irpf-mei") {
    appState.lastResult = engine.evaluateIrpfMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderIrpfMeiResults(appState.lastResult);
  } else if (tool === "fator-r") {
    appState.lastResult = engine.evaluateFatorRMe(input, paramsPayload, refDate);
    root.innerHTML = render.renderFatorRResults(appState.lastResult);
  } else if (tool === "previdencia-mei") {
    appState.lastResult = engine.evaluatePrevidenciaMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderPrevidenciaMeiResults(appState.lastResult);
  } else if (tool === "reforma-tributaria") {
    appState.lastResult = engine.evaluateReformaTributariaMe(input, paramsPayload, refDate);
    root.innerHTML = render.renderReformaTributariaResults(appState.lastResult);
  } else if (tool === "exportacao-servicos") {
    appState.lastResult = engine.evaluateExportacaoServicos(
      input,
      paramsPayload,
      anexoCatalog,
      refDate,
    );
    root.innerHTML = render.renderExportacaoServicosResults(appState.lastResult);
  } else if (tool === "conflitos-mei") {
    appState.lastResult = engine.evaluateConflitosMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderConflitosMeiResults(appState.lastResult);
  } else if (tool === "credito-mei") {
    appState.lastResult = engine.evaluateCreditoOficialMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderCreditoOficialResults(appState.lastResult);
  } else if (tool === "livro-caixa") {
    appState.lastResult = engine.evaluateLivroCaixaCurrent(input, paramsPayload, refDate);
    for (const m of appState.lastResult.meses) {
      const cell = document.querySelector(`[data-lc-row-total="${m.mes}"]`);
      if (cell) cell.textContent = money(m.total_mes);
    }
    root.innerHTML = render.renderLivroCaixaResults(appState.lastResult);
    document.getElementById("btn-lc-send-desenq")?.addEventListener("click", () => {
      const catMap = {
        misto: "comercio_e_servicos",
        comercio: "comercio_industria",
        caminhoneiro: "caminhoneiro_icms",
        transporte_passageiros: "servicos",
        servicos: "servicos",
      };
      const r = appState.lastResult;
      const mesesMov = Math.max(1, Math.min(12, r.meses_com_movimento || 12));
      applyToolState("desenquadramento", getRefDate(), {
        categoria: catMap[r.categoria_mei] || "servicos",
        faturamento_acumulado_ano: r.receita_bruta_total_anual,
        compras_mercadorias_ano: r.compras_mercadorias_total,
        meses_atividade_no_ano: mesesMov,
        meses_decorridos: mesesMov,
        despesas_operacionais_anuais: r.despesas_comprovadas_total,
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
      const r = appState.lastResult;
      const despTot =
        toCents(r.compras_mercadorias_total) +
        toCents(r.despesas_comprovadas_total);
      applyToolState("irpf-mei", getRefDate(), {
        atividade: atvMap[r.categoria_mei] || "servicos",
        receita_bruta_anual: r.receita_bruta_total_anual,
        despesas_comprovadas_anuais: centsToFixed(despTot),
        possui_escrituracao_contabil: false,
        outros_rendimentos_tributaveis_anuais: "0",
        contribuicao_previdenciaria_anual: "0",
        dependentes: 0,
        outras_deducoes_legais_anuais: "0",
        custo_anual_contador_escrituracao: "2400",
      });
    });
  } else if (tool === "guia-mei") {
    appState.lastResult = engine.evaluateGuiaOperacaoMei(input, paramsPayload, refDate);
    root.innerHTML = render.renderGuiaMeiResults(appState.lastResult);
  } else if (tool === "segregacao-pgdas") {
    appState.lastResult = engine.evaluateSegregacaoPgdas(input, paramsPayload, refDate);
    root.innerHTML = render.renderSegregacaoPgdasResults(appState.lastResult);
    document.getElementById("btn-copy-seg-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(appState.lastResult.minuta_contador);
        const btn = document.getElementById("btn-copy-seg-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (tool === "simples-vs-presumido") {
    appState.lastResult = engine.evaluateSimplesVsPresumido(input, paramsPayload, refDate);
    root.innerHTML = render.renderSimplesVsPresumidoResults(appState.lastResult);
    document.getElementById("btn-sp-goto-reforma")?.addEventListener("click", () => {
      switchTool("reforma-tributaria");
    });
    document.getElementById("btn-sp-goto-fator-r")?.addEventListener("click", () => {
      switchTool("fator-r");
    });
    document.getElementById("btn-copy-sp-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(appState.lastResult.minuta_contador);
        const btn = document.getElementById("btn-copy-sp-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (tool === "nanoempreendedor") {
    appState.lastResult = engine.evaluateNanoempreendedor(input, paramsPayload, refDate);
    root.innerHTML = render.renderNanoempreendedorResults(appState.lastResult);
  } else if (tool === "retirada-socios-me") {
    appState.lastResult = engine.evaluateRetiradaSociosMe(input, paramsPayload, refDate);
    root.innerHTML = render.renderRetiradaSociosMeResults(appState.lastResult);
    document.getElementById("btn-copy-ret-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(appState.lastResult.minuta_contador);
        const btn = document.getElementById("btn-copy-ret-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (tool === "parcelamento-dividas") {
    appState.lastResult = engine.evaluateParcelamentoDividas(input, paramsPayload, refDate);
    root.innerHTML = render.renderParcelamentoDividasResults(appState.lastResult);
    document.getElementById("btn-copy-parc-minuta")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(appState.lastResult.minuta_contador);
        const btn = document.getElementById("btn-copy-parc-minuta");
        if (btn) btn.textContent = "Minuta copiada!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (tool === "unit-economics-difal") {
    appState.lastResult = engine.evaluateUnitEconomicsDifal(input, paramsPayload, refDate);
    root.innerHTML = render.renderUnitEconomicsDifalResults(appState.lastResult);
  } else if (tool === "rescisao-equipe") {
    appState.lastResult = engine.evaluateRescisaoEquipe(input, paramsPayload, refDate);
    root.innerHTML = render.renderRescisaoEquipeResults(appState.lastResult);
  } else if (tool === "calendario-obrigacoes") {
    appState.lastResult = engine.evaluateCalendarioObrigacoes(input, paramsPayload, refDate);
    const nfPfAtivo =
      (input.porte_perfil === "mei_geral" || input.porte_perfil === "mei_caminhoneiro") &&
      Number(input.ano_calendario) >= 2027;
    root.innerHTML = render.renderCalendarioObrigacoesResults(
      appState.lastResult,
      nfPfAtivo ? input.estrategia_nf_pf_2027 : null,
    );
    document.getElementById("btn-download-calendario-ics")?.addEventListener("click", async () => {
      const rep = await ensureReportTools();
      rep.triggerIcsDownload(appState.lastResult.ics_nome_arquivo, appState.lastResult.ics_conteudo);
    });
    document.getElementById("btn-copy-calendario-ics")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(appState.lastResult.ics_conteudo);
        const btn = document.getElementById("btn-copy-calendario-ics");
        if (btn) btn.textContent = "ICS copiado!";
      } catch {
        // Clipboard API bloqueado no ambiente atual.
      }
    });
  } else if (tool === "capital-de-giro-split") {
    appState.lastResult = engine.evaluateCapitalGiroSplit(input, paramsPayload, refDate);
    root.innerHTML = render.renderCapitalGiroSplitResults(appState.lastResult);
    document.getElementById("btn-ir-credito-oficial")?.addEventListener("click", () => {
      const sug = appState.lastResult?.valor_credito_sugerido_tool13 || "20000.00";
      const sugC = toCents(sug);
      const valC = sugC < 100000n ? 100000n : sugC;
      const fatAnualC = toCents(appState.lastResult?.faturamento_mensal || "40000.00") * 12n;
      applyToolState("credito-mei", getRefDate(), {
        porte: appState.lastResult?.regime_tributario === "mei_das_fixo" ? "mei" : "me",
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
  } else if (tool === "importacao-produtos") {
    appState.lastResult = engine.evaluateImportacaoProdutos(
      input,
      paramsPayload,
      appState.ncmCatalog,
      refDate,
    );
    root.innerHTML = render.renderImportacaoProdutosResults(appState.lastResult);
    const handoffBtn = root.querySelector("[data-handoff-difal]");
    handoffBtn?.addEventListener("click", () => {
      try {
        const raw = handoffBtn.getAttribute("data-handoff-difal");
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed) {
          applyToolState("unit-economics-difal", getRefDate(), {
            porte: parsed.porte || "me",
            custo_mercadoria_nf_unitario: parsed.custo_mercadoria_nf_unitario || "50.00",
            mercadoria_importada_4pct: true,
            uf_origem: parsed.uf_origem || "SP",
            uf_destino: parsed.uf_origem === "BA" ? "SP" : "BA",
          });
        }
      } catch {
        // Ignora payload malformado de botão local.
      }
    });
  } else if (tool === "exportacao-produtos") {
    appState.lastResult = engine.evaluateExportacaoProdutos(
      input,
      paramsPayload,
      appState.ncmCatalog,
      refDate,
    );
    root.innerHTML = render.renderExportacaoProdutosResults(appState.lastResult);
  } else if (tool === "validador-xml") {
    appState.lastResult = engine.evaluateValidadorXml(input, paramsPayload, refDate);
    root.innerHTML = render.renderValidadorXmlResults(appState.lastResult);
    document.getElementById("btn-xml-goto-pgdas")?.addEventListener("click", () => {
      const r = appState.lastResult;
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
  } else if (tool === "raio-x") {
    appState.lastResult = engine.evaluateRaioX(input, paramsPayload, anexoCatalog, refDate);
    root.innerHTML = render.renderRaioXResults(appState.lastResult);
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
    document.getElementById("btn-rx-print")?.addEventListener("click", async () => {
      await refreshPrintDossier();
      window.print();
    });
    document.getElementById("btn-rx-copy-minuta")?.addEventListener("click", async (evt) => {
      const btn = evt.currentTarget;
      const text = appState.lastResult?.minuta_dossie_contador || "";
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

  if (isReportToolsLoaded()) {
    await refreshPrintDossier();
    await refreshOpenSharePanel();
    await refreshOpenProtocolPanel();
  }
  renderComparePanel();
  renderCompanionLinks(appState.activeTool);
}

function wireEvents() {
  document.getElementById("btn-hero-open-raiox")?.addEventListener("click", () => {
    switchTool("raio-x", { updateHash: true });
    document.getElementById("rx-enquadramento")?.focus?.({ preventScroll: true });
  });

  const handleBackToHub = (evt) => {
    if (!getInitialToolId() && document.getElementById("hub-view")) {
      evt.preventDefault();
      showHub({ updateHash: true, scrollTop: true });
    }
  };
  document.getElementById("btn-back-hub")?.addEventListener("click", handleBackToHub);
  document.getElementById("btn-brand-home")?.addEventListener("click", handleBackToHub);

  document.getElementById("btn-jump-result")?.addEventListener("click", () => {
    document.getElementById("results-root")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  });

  const quickSel = document.getElementById("quick-calc-select");
  quickSel?.addEventListener("change", () => {
    const chosen = quickSel.value;
    if (chosen && TOOL_IDS.includes(chosen)) {
      switchTool(chosen, { updateHash: !getInitialToolId() });
    }
  });

  const searchInput = document.getElementById("hub-search");
  const clearSearchBtn = document.getElementById("btn-clear-search");
  searchInput?.addEventListener("input", () => filterHubCards());
  const clearHubFilters = () => {
    if (searchInput) searchInput.value = "";
    applyHubProfileFilter("all");
    applyHubGroupFilter("all");
    searchInput?.focus?.({ preventScroll: true });
  };
  bindHubSearchShortcuts(searchInput, {
    clearBtn: clearSearchBtn,
    onClear: () => filterHubCards(),
  });
  document.getElementById("btn-reset-search")?.addEventListener("click", clearHubFilters);

  const hubView = document.getElementById("hub-view");
  hubView?.addEventListener("keydown", (evt) => {
    const targetCard = evt.target?.closest?.(".hub-card[data-tool]");
    if (!targetCard) return;
    const visibleCards = [...hubView.querySelectorAll(".hub-card[data-tool]")].filter(
      (c) => !c.hidden && !c.closest(".hub-group")?.hidden,
    );
    const curIdx = visibleCards.indexOf(targetCard);
    if (curIdx < 0 || visibleCards.length === 0) return;

    let nextIdx = -1;
    if (evt.key === "ArrowRight" || evt.key === "ArrowDown") {
      nextIdx = (curIdx + 1) % visibleCards.length;
    } else if (evt.key === "ArrowLeft" || evt.key === "ArrowUp") {
      nextIdx = (curIdx - 1 + visibleCards.length) % visibleCards.length;
    } else if (evt.key === "Home") {
      nextIdx = 0;
    } else if (evt.key === "End") {
      nextIdx = visibleCards.length - 1;
    }
    if (nextIdx < 0) return;

    evt.preventDefault();
    visibleCards[nextIdx]?.focus?.();
  });

  for (const id of TOOL_IDS) {
    document.getElementById(`tab-${id}`)?.addEventListener("click", () => {
      switchTool(id, { updateHash: true });
    });
    const formPanel = document.getElementById(`form-panel-${id}`);
    if (!formPanel) continue;
    formPanel.addEventListener("input", (evt) => {
      if (evt.target?.closest?.("#pncp-radar-panel")) return;
      syncMeiControlToShared(evt.target, document);
      if (id === "validador-xml" && String(evt.target?.id || "").startsWith("xml-item-")) {
        appState.xmlLoadedItems = null;
        const noteEl = document.getElementById("xml-multi-item-note");
        if (noteEl) noteEl.hidden = true;
      }
      if (id === "cnae") {
        clearTimeout(appState.searchTimer);
        appState.searchTimer = setTimeout(() => {
          void runActiveTool();
        }, 90);
      } else if (id === "livro-caixa") {
        const tgt = evt.target;
        if (tgt?.id === "lc-ano") void runActiveTool();
      } else {
        void runActiveTool();
      }
    });
    formPanel.addEventListener("change", (evt) => {
      if (evt.target?.closest?.("#pncp-radar-panel")) return;
      if (evt.target?.id === "xml-file-input") return;
      syncMeiControlToShared(evt.target, document);
      if (id === "validador-xml" && String(evt.target?.id || "").startsWith("xml-item-")) {
        appState.xmlLoadedItems = null;
        const noteEl = document.getElementById("xml-multi-item-note");
        if (noteEl) noteEl.hidden = true;
      }
      if (id === "livro-caixa") {
        const tgt = evt.target;
        if (tgt?.id === "lc-ano") void runActiveTool();
        return;
      }
      void runActiveTool();
    });
  }

  const pncpRss = document.getElementById("pncp-rss-link");
  if (pncpRss) {
    pncpRss.setAttribute("href", `${getAssetPrefix()}pncp-mei.xml`);
  }
  const pncpPanel = document.getElementById("pncp-radar-panel");
  pncpPanel?.addEventListener("toggle", () => {
    if (pncpPanel.open) {
      void ensurePncpUi().then((mod) => mod.ensurePncpLoaded());
    }
  });

  document.getElementById("ref-date-select")?.addEventListener("change", () => {
    updateVersionBadge();
    void runActiveTool();
  });

  document.getElementById("btn-annual-ics")?.addEventListener("click", async () => {
    const rep = await ensureReportTools();
    const refYear = Number(getRefDate().slice(0, 4)) || 2027;
    rep.triggerIcsDownload(`calendario-mei-${refYear}.ics`, rep.buildAnnualMeiIcs(refYear));
  });

  document.getElementById("chk-print-qr")?.addEventListener("change", () => {
    void refreshPrintDossier();
  });

  document.getElementById("btn-print-dossier")?.addEventListener("click", async () => {
    await refreshPrintDossier();
    window.print();
  });

  window.addEventListener("beforeprint", () => {
    void refreshPrintDossier();
  });

  window.addEventListener("hashchange", () => {
    const shared = parseShareFragment(window.location.hash);
    if (shared?.toolId && TOOL_IDS.includes(shared.toolId)) {
      applyToolState(shared.toolId, shared.refDate, shared.formState);
      return;
    }
    const hashTool = getToolIdFromSlugOrId(window.location.hash);
    if (hashTool) {
      switchTool(hashTool, { updateHash: false, scrollTop: true });
    } else if (!window.location.hash && !getInitialToolId()) {
      showHub({ updateHash: false, scrollTop: true });
    }
  });

  const btnCopySummary = document.getElementById("btn-copy-summary");
  btnCopySummary?.addEventListener("click", async () => {
    if (!appState.lastResult) return;
    const text = [
      `mei-br (${appState.activeTool} | tabela ${appState.lastResult.versao_tabela})`,
      ...(appState.lastResult.alertas ?? []),
      appState.lastResult.aviso_legal,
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

  btnProtocol?.addEventListener("click", async () => {
    if (!protocolPanel) return;
    if (isDialogOpen(protocolPanel)) {
      closeDialog(protocolPanel);
      return;
    }
    openDialog(protocolPanel);
    await refreshOpenProtocolPanel();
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
    closeDialog(protocolPanel);
  });
  protocolPanel?.addEventListener("click", (evt) => {
    if (evt.target === protocolPanel) closeDialog(protocolPanel);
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
  const sharePanel = document.getElementById("share-panel");
  const btnCloseShare = document.getElementById("btn-close-share");
  btnCloseShare?.addEventListener("click", () => {
    closeDialog(sharePanel);
  });
  sharePanel?.addEventListener("click", (evt) => {
    if (evt.target === sharePanel) closeDialog(sharePanel);
  });

  btnShare?.addEventListener("click", async () => {
    const qrSlot = document.getElementById("share-qr-slot");
    const urlBox = document.getElementById("share-url-text");
    try {
      const rep = await ensureReportTools();
      const { frag, fullUrl } = buildCurrentShareUrl();
      window.history.replaceState(null, "", frag);
      urlBox.textContent = fullUrl;
      rep.renderShareQrInto(qrSlot, fullUrl, { size: 152 });
      openDialog(sharePanel);
      await refreshPrintDossier();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl).catch(() => {});
      }
      btnShare.textContent = "Link + QR prontos ✓";
      setTimeout(() => {
        btnShare.textContent = "Compartilhar Simulação + QR";
      }, 2200);
    } catch (err) {
      qrSlot.replaceChildren();
      urlBox.textContent = err?.message || "Erro ao gerar link/QR anônimo.";
      openDialog(sharePanel);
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

  const btnShareCardPng = document.getElementById("btn-share-card-png");
  btnShareCardPng?.addEventListener("click", async () => {
    try {
      const rep = await ensureReportTools();
      let shareUrl = "";
      try {
        shareUrl = buildCurrentShareUrl().fullUrl;
      } catch {
        shareUrl = "";
      }
      const toolId = appState.activeTool || "cnae";
      const refSelect = document.getElementById("ref-date-select");
      const refLabel = refSelect?.selectedOptions?.[0]?.textContent?.trim() || getRefDate();
      rep.downloadMeiResultCardPng({
        toolId,
        slug: TOOL_SLUGS[toolId] || toolId,
        toolTitle: (TOOL_TITLES[toolId] || "Simulação MEI / ME").replace(/^\d+\.\s*/, ""),
        category: HUB_GROUP_LABELS[getGroupForTool(toolId)] || "Simulador MEI / ME",
        refDateLabel: refLabel.split("(")[0].trim(),
        resultsEl: document.getElementById("results-root"),
        result: appState.lastResult,
        shareUrl,
      });
      btnShareCardPng.textContent = "Cartão PNG salvo ✓";
      setTimeout(() => {
        btnShareCardPng.textContent = "Baixar Cartão (PNG)";
      }, 2200);
    } catch {
      btnShareCardPng.textContent = "Erro ao gerar PNG";
      setTimeout(() => {
        btnShareCardPng.textContent = "Baixar Cartão (PNG)";
      }, 2200);
    }
  });

  for (const btn of document.querySelectorAll("[data-preset]")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-preset");
      const spec = PRESETS[key];
      if (spec) applyToolState(spec[0], spec[1], spec[2]);
    });
  }

  for (const btn of document.querySelectorAll("[data-profile-tab]")) {
    btn.addEventListener("click", () => {
      applyHubProfileFilter(btn.getAttribute("data-profile-tab") || "mei");
    });
  }

  for (const btn of document.querySelectorAll("[data-group-filter]")) {
    btn.addEventListener("click", () => {
      applyHubGroupFilter(btn.getAttribute("data-group-filter") || "all");
    });
  }

  const triageDetails = document.getElementById("triage-bar");
  const triageHint = triageDetails?.querySelector(".triage-hint");
  triageDetails?.addEventListener("toggle", () => {
    if (triageHint) {
      triageHint.textContent = triageDetails.open ? "Recolher" : "Abrir atalhos guiados";
    }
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
        hintBox.textContent = `${momentObj.subtitle} — clique na necessidade acima para abrir a ferramenta ideal.`;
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
        switchTool(rec.toolId, { updateHash: !getInitialToolId(), scrollTop: true });
      }
    });
  }

  document.getElementById("btn-ue-reset-canais")?.addEventListener("click", () => {
    renderUeChannelsTable(DEFAULT_CANAIS_VENDA);
    void runActiveTool();
  });

  const applyLoadedXmlText = async (rawInput, label) => {
    const badge = document.getElementById("xml-sanitize-badge");
    try {
      const sanitizer = await loadXmlSanitizer();
      const { entrada, resumo_sanitizacao } = sanitizer.sanitizeFiscalXml(rawInput);
      const removed = resumo_sanitizacao.pii_removidos_total;
      if (badge) {
        badge.className = "alert-box green";
        badge.innerHTML =
          `<strong>${esc(label)} carregado no seu aparelho:</strong> ` +
          `${removed} dado(s) pessoal(is) descartados automaticamente antes da conferência ` +
          `(identificação: ${resumo_sanitizacao.tags_identificacao_removidas}, ` +
          `endereço: ${resumo_sanitizacao.tags_endereco_removidas}, ` +
          `chaves/números: ${resumo_sanitizacao.tags_chaves_numeros_removidas}, ` +
          `observações: ${resumo_sanitizacao.tags_texto_livre_removidas}).`;
      }
      applyToolState("validador-xml", getRefDate(), entrada);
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
    const [buf, sanitizer] = await Promise.all([file.arrayBuffer(), loadXmlSanitizer()]);
    const xmlStr = sanitizer.decodeXmlBytes(buf);
    await applyLoadedXmlText(xmlStr, "Arquivo XML local");
  });
  document.getElementById("btn-xml-sample-mei")?.addEventListener("click", async () => {
    const sanitizer = await loadXmlSanitizer();
    await applyLoadedXmlText(sanitizer.SAMPLE_XML_NFE_MEI_2027, "NF-e Fictícia MEI 2027");
  });
  document.getElementById("btn-xml-sample-me-st")?.addEventListener("click", async () => {
    const sanitizer = await loadXmlSanitizer();
    await applyLoadedXmlText(sanitizer.SAMPLE_XML_NFE_ME_BITRIBUTACAO, "NF-e Fictícia ME ST/Mono");
  });
  document.getElementById("btn-xml-sample-nfse")?.addEventListener("click", async () => {
    const sanitizer = await loadXmlSanitizer();
    await applyLoadedXmlText(sanitizer.SAMPLE_XML_NFSE_NACIONAL_2027, "NFS-e Nacional Fictícia 2027");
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
    if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 768px)")?.matches) {
      document
        .getElementById("form-panel-raio-x")
        ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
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
  const basePrefix = `${getAssetPrefix()}data/`;
  const paramsResp = await fetch(`${basePrefix}params.json`);
  appState.paramsPayload = await paramsResp.json();

  updateVersionBadge();
  initEcoPrefs({
    cycle: "tri",
    themeButton: document.getElementById("btn-theme-toggle"),
    fontDecBtn: document.getElementById("btn-font-dec"),
    fontResetBtn: document.getElementById("btn-font-reset"),
    fontIncBtn: document.getElementById("btn-font-inc"),
  });
  initMeiCommandPalette();
  renderUeChannelsTable(DEFAULT_CANAIS_VENDA);
  wireEvents();
  filterHubCards();

  if (typeof navigator !== "undefined" && typeof navigator.modelContext?.registerTool === "function") {
    void Promise.all([loadWebMcp(), ensureAnexoCatalog()])
      .then(([wm, catalog]) => wm.registerWebMcpTools(appState.paramsPayload, catalog))
      .catch(() => {});
  }

  const shared = parseShareFragment(window.location.hash);
  const hashTool = getToolIdFromSlugOrId(window.location.hash);
  if (!(shared?.toolId && TOOL_IDS.includes(shared.toolId))) {
    applySharedMeiProfile(document);
  }
  if (shared?.toolId && TOOL_IDS.includes(shared.toolId)) {
    applyToolState(shared.toolId, shared.refDate, shared.formState);
  } else if (initialToolId && TOOL_IDS.includes(initialToolId)) {
    switchTool(initialToolId, { preserveTitle: true, scrollTop: false });
  } else if (hashTool) {
    switchTool(hashTool, { updateHash: false, scrollTop: false });
  } else {
    showHub({ updateHash: false, scrollTop: false });
  }

  if ("serviceWorker" in navigator) {
    const swPrefix = getAssetPrefix();
    navigator.serviceWorker.register(`${swPrefix}sw.js`, { scope: swPrefix, updateViaCache: "none" }).catch(() => {});
  }
}

init().catch((err) => {
  const root = document.getElementById("results-root");
  if (root) {
    root.innerHTML = `<div class="alert-box red">Erro ao inicializar motor local: ${esc(err?.message ?? err)}</div>`;
  }
});
