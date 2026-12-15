import {
  DEFAULT_CANAIS_VENDA,
  centsToFixed,
  selectParams,
  toCents,
} from "./engine/core.js";
import { parseShareFragment, serializeShareFragment } from "./share-state.js";
import {
  TRIAGE_MOMENTS,
  comparePinnedScenario,
  extractComparableMetrics,
  getCompanionEcosystemLinks,
  getGroupForTool,
  resolveTriageRecommendation,
} from "./hub-ux.js";
import {
  TOOL_IDS,
  TOOL_TITLES,
  appState,
  getAssetPrefix,
  getInitialToolId,
  getRefDate,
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
  loadPncpUi,
  loadReportTools,
  loadToolBundle,
  loadWebMcp,
  loadXmlSanitizer,
  needsAnexoCatalog,
} from "./app/loaders.js";

let lcModule = null;
let pncpModule = null;
let reportModule = null;

async function ensureAnexoCatalog() {
  if (!appState.anexoCatalog) {
    appState.anexoCatalog = await loadAnexoCatalog(getAssetPrefix());
  }
  return appState.anexoCatalog;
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
  badge.className = `badge ${active.meta.provisional ? "badge-amber" : "badge-green"}`;
}

function applyHubGroupFilter(groupId) {
  const nextGroup = groupId || "all";
  appState.activeGroup = nextGroup;
  for (const pill of document.querySelectorAll("[data-group-filter]")) {
    const val = pill.getAttribute("data-group-filter");
    pill.setAttribute("aria-pressed", val === nextGroup ? "true" : "false");
  }
  const visibleTabs = [];
  for (const tab of document.querySelectorAll(".hub-tab[data-tool]")) {
    const tGroup = tab.getAttribute("data-group") || getGroupForTool(tab.getAttribute("data-tool"));
    const isHidden = nextGroup !== "all" && tGroup !== nextGroup;
    tab.hidden = isHidden;
    if (!isHidden) visibleTabs.push(tab);
  }
  const activeTab = document.getElementById(`tab-${appState.activeTool}`);
  if (activeTab && activeTab.hidden && visibleTabs.length > 0) {
    for (const tab of visibleTabs) {
      tab.tabIndex = tab === visibleTabs[0] ? 0 : -1;
    }
  } else {
    for (const tab of visibleTabs) {
      tab.tabIndex = tab.getAttribute("data-tool") === appState.activeTool ? 0 : -1;
    }
  }
}

function applyToolState(toolId, refDate, formState) {
  return applyToolStateBase(toolId, refDate, formState, {
    updateVersionBadge,
    switchTool,
    applyLivroCaixaFormState: lcModule ? lcModule.applyLivroCaixaFormState : null,
  });
}

function switchTool(toolId, { preserveTitle = false } = {}) {
  if (!TOOL_IDS.includes(toolId)) return;
  if (appState.activeGroup !== "all" && getGroupForTool(toolId) !== appState.activeGroup) {
    applyHubGroupFilter(getGroupForTool(toolId));
  }
  appState.activeTool = toolId;
  for (const id of TOOL_IDS) {
    const tab = document.getElementById(`tab-${id}`);
    const panel = document.getElementById(`form-panel-${id}`);
    const selected = id === toolId;
    if (tab) {
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    }
    if (panel) panel.hidden = !selected;
  }
  const hero = document.getElementById("home-raiox-hero");
  if (hero) hero.hidden = toolId === "raio-x";

  if (!preserveTitle && typeof document !== "undefined" && TOOL_TITLES[toolId]) {
    const cleanTitle = TOOL_TITLES[toolId].replace(/^\d+\.\s*/, "");
    document.title = `${cleanTitle} — mei-br`;
  }

  const sharePanel = document.getElementById("share-panel");
  if (sharePanel) sharePanel.hidden = true;
  const protoPanel = document.getElementById("protocol-panel");
  if (protoPanel) protoPanel.hidden = true;
  if (toolId === "compras-publicas") {
    void ensurePncpUi().then((mod) => mod.ensurePncpLoaded());
  }
  void runActiveTool();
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
  if (!sharePanel || sharePanel.hidden) return;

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
  if (!protocolPanel || protocolPanel.hidden || !textarea) return;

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
  const hasEstudante = links.some((l) => l.url.includes("/estudante-br/"));
  const stripTitle = hasEstudante
    ? "Simuladores Complementares nos Portais Irmãos (direitos-br & estudante-br — zero-PII):"
    : "Simuladores Complementares no Portal Irmão (direitos-br — zero-PII):";
  slot.hidden = false;
  slot.innerHTML = `
    <div class="companion-strip-title">${esc(stripTitle)}</div>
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
    root.innerHTML = render.renderCalendarioObrigacoesResults(appState.lastResult);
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
    switchTool("raio-x");
    const panel = document.getElementById("form-panel-raio-x");
    panel?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    document.getElementById("rx-enquadramento")?.focus?.({ preventScroll: true });
  });

  const tablist = document.querySelector(".hub-nav[role='tablist']");
  tablist?.addEventListener("keydown", (evt) => {
    const targetTab = evt.target?.closest?.(".hub-tab[role='tab']");
    if (!targetTab) return;
    const visibleTabs = [...tablist.querySelectorAll(".hub-tab[role='tab']")].filter(
      (t) => !t.hidden,
    );
    const curIdx = visibleTabs.indexOf(targetTab);
    if (curIdx < 0 || visibleTabs.length === 0) return;

    let nextIdx = -1;
    if (evt.key === "ArrowRight" || evt.key === "ArrowDown") {
      nextIdx = (curIdx + 1) % visibleTabs.length;
    } else if (evt.key === "ArrowLeft" || evt.key === "ArrowUp") {
      nextIdx = (curIdx - 1 + visibleTabs.length) % visibleTabs.length;
    } else if (evt.key === "Home") {
      nextIdx = 0;
    } else if (evt.key === "End") {
      nextIdx = visibleTabs.length - 1;
    }
    if (nextIdx < 0) return;

    evt.preventDefault();
    const nextTab = visibleTabs[nextIdx];
    const nextTool = nextTab?.getAttribute("data-tool");
    if (nextTool) {
      switchTool(nextTool);
      nextTab.focus();
    }
  });

  for (const id of TOOL_IDS) {
    document.getElementById(`tab-${id}`)?.addEventListener("click", () => switchTool(id));
    const formPanel = document.getElementById(`form-panel-${id}`);
    if (!formPanel) continue;
    formPanel.addEventListener("input", (evt) => {
      if (evt.target?.closest?.("#pncp-radar-panel")) return;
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
      document
        .querySelector(".workspace")
        ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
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
    const willOpen = protocolPanel.hidden;
    protocolPanel.hidden = !willOpen;
    if (willOpen) {
      await refreshOpenProtocolPanel();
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
  btnShare?.addEventListener("click", async () => {
    const sharePanel = document.getElementById("share-panel");
    const qrSlot = document.getElementById("share-qr-slot");
    const urlBox = document.getElementById("share-url-text");
    try {
      const rep = await ensureReportTools();
      const { frag, fullUrl } = buildCurrentShareUrl();
      window.history.replaceState(null, "", frag);
      urlBox.textContent = fullUrl;
      rep.renderShareQrInto(qrSlot, fullUrl, { size: 152 });
      sharePanel.hidden = false;
      await refreshPrintDossier();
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

  for (const btn of document.querySelectorAll("[data-preset]")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-preset");
      const spec = PRESETS[key];
      if (spec) applyToolState(spec[0], spec[1], spec[2]);
    });
  }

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
          `<strong>${esc(label)} sanitizado em memória local (Zero-PII):</strong> ` +
          `${removed} tag(s)/atributo(s) sensíveis descartados ` +
          `(ID=${resumo_sanitizacao.tags_identificacao_removidas}, ` +
          `End=${resumo_sanitizacao.tags_endereco_removidas}, ` +
          `Chaves/Núm=${resumo_sanitizacao.tags_chaves_numeros_removidas}, ` +
          `Texto/Assin=${resumo_sanitizacao.tags_texto_livre_removidas}).`;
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
  renderUeChannelsTable(DEFAULT_CANAIS_VENDA);
  wireEvents();

  if (typeof navigator !== "undefined" && typeof navigator.modelContext?.registerTool === "function") {
    void Promise.all([loadWebMcp(), ensureAnexoCatalog()])
      .then(([wm, catalog]) => {
        wm.registerWebMcpTools(appState.paramsPayload, catalog);
      })
      .catch(() => {});
  }

  const shared = parseShareFragment(window.location.hash);
  if (shared?.toolId && TOOL_IDS.includes(shared.toolId)) {
    applyToolState(shared.toolId, shared.refDate, shared.formState);
    document
      .querySelector(".workspace")
      ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  } else if (initialToolId && TOOL_IDS.includes(initialToolId)) {
    switchTool(initialToolId, { preserveTitle: true });
  } else {
    void runActiveTool();
  }

  if ("serviceWorker" in navigator) {
    const swPrefix = getAssetPrefix();
    navigator.serviceWorker.register(`${swPrefix}sw.js`, { scope: swPrefix }).catch(() => {});
  }
}

init().catch((err) => {
  const root = document.getElementById("results-root");
  if (root) {
    root.innerHTML = `<div class="alert-box red">Erro ao inicializar motor local: ${esc(err?.message ?? err)}</div>`;
  }
});
