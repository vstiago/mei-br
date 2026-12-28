import { centsToFixed } from "../engine/core.js";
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
} from "../livro-caixa.js";
import {
  BANK_BATCH_CATEGORIES,
  applyBankBatchToLivroCaixa,
  decodeBankBuffer,
  parseBankStatementZeroPii,
  summarizeBankBatch,
} from "../bank-import.js";
import { esc, money } from "./dom.js";
import { appState, getRefDate } from "./state.js";

let onRunActiveTool = () => {};

export function ensureLivroCaixaState() {
  if (!appState.livroCaixaState) {
    appState.livroCaixaState = createDefaultLivroCaixaState(2027, "servicos");
  }
  return appState.livroCaixaState;
}

export function readLivroCaixaInput() {
  const cur = ensureLivroCaixaState();
  const anoEl = document.getElementById("lc-ano");
  const catEl = document.getElementById("lc-categoria");
  const estEl = document.getElementById("lc-estrategia-nf-pf");
  appState.livroCaixaState = normalizeLivroCaixaState({
    ...cur,
    ano: Number(anoEl?.value || cur?.ano || 2027),
    categoria_mei: catEl?.value || cur?.categoria_mei || "servicos",
    estrategia_nf_pf_2027: estEl?.value || cur?.estrategia_nf_pf_2027 || "nao_informada",
  });
  return appState.livroCaixaState;
}

export function compactLivroCaixaState(rawInput) {
  return compactLivroCaixaForShare(rawInput);
}

export function evaluateLivroCaixaCurrent(input, paramsPayload, refDate) {
  return computeLivroCaixaSummary(input, paramsPayload, refDate);
}

export function applyLivroCaixaFormState(formState, runCallback = null) {
  if (runCallback) onRunActiveTool = runCallback;
  if (formState?.__presetExample) {
    const ex = formState.__presetExample;
    const curEst = ensureLivroCaixaState().estrategia_nf_pf_2027 || "nao_informada";
    renderLivroCaixaGrid(
      createExampleLivroCaixaState(
        ex.ano || 2027,
        ex.categoria_mei || "servicos",
        ex.estrategia_nf_pf_2027 || curEst,
      ),
    );
    return;
  }
  renderLivroCaixaGrid(expandLivroCaixaFromShare(formState));
}

export function getLcViewOptions() {
  return {
    simplified: Boolean(document.getElementById("lc-simplified-mode")?.checked),
    showAll: Boolean(document.getElementById("lc-show-all-cols")?.checked),
  };
}

export function refreshLcHiddenWarning(cols) {
  const box = document.getElementById("lc-hidden-warning");
  if (!box) return;
  const cur = ensureLivroCaixaState();
  const hiddenItems = getHiddenNonZeroFields(cur, cols);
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
    renderLivroCaixaGrid(ensureLivroCaixaState());
    onRunActiveTool();
  });
  document.getElementById("btn-lc-warn-clear-hidden")?.addEventListener("click", () => {
    appState.livroCaixaState = clearHiddenLivroCaixaFields(ensureLivroCaixaState(), cols);
    renderLivroCaixaGrid(appState.livroCaixaState);
    onRunActiveTool();
  });
}

export function refreshLcSimplifiedWarning(state) {
  const box = document.getElementById("lc-simplified-2027-warning");
  if (!box) return;
  const view = getLcViewOptions();
  const show = Boolean(view.simplified && Number(state?.ano) >= 2027);
  if (!show) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  box.innerHTML = `<div class="alert-box amber">
    <strong>Modo simplificado em 2027+:</strong> este modo funde as colunas &ldquo;PF s/ NF indiv.&rdquo; e &ldquo;Com NF indiv.&rdquo; em uma única coluna de receita (editar no modo simplificado consolida o valor em <code>com_nf</code> e zera <code>sem_nf</code>), impedindo separar PJ &times; PF e apurar a base da nota consolidada mensal ou da DASN 2027+.
  </div>`;
}

export function renderLivroCaixaGrid(state) {
  appState.livroCaixaState = normalizeLivroCaixaState(state);
  const anoEl = document.getElementById("lc-ano");
  const catEl = document.getElementById("lc-categoria");
  const estEl = document.getElementById("lc-estrategia-nf-pf");
  if (anoEl) anoEl.value = String(appState.livroCaixaState.ano);
  if (catEl) catEl.value = String(appState.livroCaixaState.categoria_mei);
  if (estEl) estEl.value = String(appState.livroCaixaState.estrategia_nf_pf_2027 || "nao_informada");
  refreshLcSimplifiedWarning(appState.livroCaixaState);

  const container = document.getElementById("lc-grid-container");
  if (!container) return;

  const cols = getActiveLivroCaixaColumns(
    appState.livroCaixaState.categoria_mei,
    appState.livroCaixaState,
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

  const rowsHtml = appState.livroCaixaState.meses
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

export function initLivroCaixaUi(callbacks = {}) {
  if (callbacks.runActiveTool) onRunActiveTool = callbacks.runActiveTool;
  if (appState.pendingLivroCaixaShare) {
    const pending = appState.pendingLivroCaixaShare;
    appState.pendingLivroCaixaShare = null;
    applyLivroCaixaFormState(pending);
  } else if (!appState.livroCaixaState) {
    renderLivroCaixaGrid(createDefaultLivroCaixaState(2027, "servicos"));
  }
  if (appState.lcWired) return;
  appState.lcWired = true;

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

  const getCurrentLcColumns = () => {
    const cur = ensureLivroCaixaState();
    return getActiveLivroCaixaColumns(cur.categoria_mei, cur, getLcViewOptions());
  };

  document.getElementById("lc-categoria")?.addEventListener("change", (evt) => {
    const nextCat = evt.target?.value || "servicos";
    renderLivroCaixaGrid({
      ...readLivroCaixaInput(),
      categoria_mei: nextCat,
    });
    onRunActiveTool();
  });

  document.getElementById("lc-ano")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readLivroCaixaInput());
    onRunActiveTool();
  });

  document.getElementById("lc-estrategia-nf-pf")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readLivroCaixaInput());
    onRunActiveTool();
  });

  document.getElementById("lc-simplified-mode")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readLivroCaixaInput());
    onRunActiveTool();
  });

  document.getElementById("lc-show-all-cols")?.addEventListener("change", () => {
    renderLivroCaixaGrid(readLivroCaixaInput());
    onRunActiveTool();
  });

  const lcGridContainer = document.getElementById("lc-grid-container");
  lcGridContainer?.addEventListener("input", (evt) => {
    const inp = evt.target?.closest?.(".ledger-cell-input");
    if (!inp) return;
    const mes = Number(inp.getAttribute("data-lc-mes") || 0);
    const colIdx = Number(inp.getAttribute("data-lc-col-idx") || -1);
    const cols = getCurrentLcColumns();
    const col = cols[colIdx];
    const cur = ensureLivroCaixaState();
    if (!mes || !col || !cur.meses[mes - 1]) return;
    setColumnCellValue(cur.meses[mes - 1], col, inp.value);
    onRunActiveTool();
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

    const current = readLivroCaixaInput();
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
      setLcFeedback(
        `Todos os meses abaixo de ${MESES_LABELS[sourceIdx]} já estão preenchidos em "${col.shortLabel}".`,
        "blue",
      );
      return;
    }
    renderLivroCaixaGrid(current);
    setLcFeedback(
      `Repetido ${money(sourceFixed)} em ${filled} ${filled === 1 ? "mês vazio" : "meses vazios"} de "${col.shortLabel}".`,
      "green",
    );
    onRunActiveTool();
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
        readLivroCaixaInput(),
        pasted,
        mes,
        colIdx,
        getCurrentLcColumns(),
      );
      renderLivroCaixaGrid(res.state);
      setLcFeedback(
        res.mode === "table"
          ? `Tabela colada com sucesso (${res.importedMonths} meses, sem dados pessoais).`
          : `${res.cellsUpdated} ${res.cellsUpdated === 1 ? "célula colada" : "células coladas"} a partir de ${MESES_LABELS[mes - 1]} (sem dados pessoais).`,
        "green",
      );
      onRunActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao colar dados da planilha.", "red");
    }
  });

  document.getElementById("btn-lc-example")?.addEventListener("click", () => {
    const ano = Number(document.getElementById("lc-ano")?.value || 2027);
    const cat = document.getElementById("lc-categoria")?.value || "servicos";
    const est = document.getElementById("lc-estrategia-nf-pf")?.value || "nao_informada";
    renderLivroCaixaGrid(createExampleLivroCaixaState(ano, cat, est));
    setLcFeedback("Exemplo realista de 12 meses preenchido para o Enquadramento selecionado.", "blue");
    onRunActiveTool();
  });

  document.getElementById("btn-lc-clear")?.addEventListener("click", () => {
    const ano = Number(document.getElementById("lc-ano")?.value || 2027);
    const cat = document.getElementById("lc-categoria")?.value || "servicos";
    const est = document.getElementById("lc-estrategia-nf-pf")?.value || "nao_informada";
    renderLivroCaixaGrid(createDefaultLivroCaixaState(ano, cat, est));
    setLcFeedback("Planilha zerada.", "blue");
    onRunActiveTool();
  });

  document.getElementById("btn-lc-export-xlsx")?.addEventListener("click", () => {
    try {
      const st = readLivroCaixaInput();
      const summary = computeLivroCaixaSummary(st, appState.paramsPayload, getRefDate());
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
      const st = readLivroCaixaInput();
      const summary = computeLivroCaixaSummary(st, appState.paramsPayload, getRefDate());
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
      const st = readLivroCaixaInput();
      const jsonStr = serializeLivroCaixaJson(st);
      downloadTextFile(`livro-caixa-mei-${st.ano}.json`, jsonStr, "application/json;charset=utf-8");
      setLcFeedback("Backup JSON (sem dados pessoais) exportado com sucesso.", "green");
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao exportar JSON.", "red");
    }
  });

  document.getElementById("btn-lc-export-csv")?.addEventListener("click", () => {
    try {
      const st = readLivroCaixaInput();
      const summary = computeLivroCaixaSummary(st, appState.paramsPayload, getRefDate());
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
        const res = await parseLivroCaixaXlsx(buf, readLivroCaixaInput(), getCurrentLcColumns());
        renderLivroCaixaGrid(res.state);
        setLcFeedback(
          `Planilha Excel/Sheets (.xlsx — ${res.importedMonths} meses, ${res.state.ano}) importada e verificada no aparelho.`,
          "green",
        );
      } else {
        const rawText = new TextDecoder("utf-8").decode(buf);
        const trimmed = rawText.replace(/^\uFEFF/, "").trim();
        if (lowerName.endsWith(".json") || trimmed.startsWith("{")) {
          const restored = parseLivroCaixaJson(rawText);
          renderLivroCaixaGrid(restored);
          setLcFeedback(
            `Backup JSON (${restored.ano}, ${restored.categoria_mei}) restaurado no aparelho.`,
            "green",
          );
        } else {
          const res = parseLivroCaixaCsvOrTsv(
            rawText,
            readLivroCaixaInput(),
            getCurrentLcColumns(),
          );
          renderLivroCaixaGrid(res.state);
          setLcFeedback(
            `Planilha CSV/TSV (${res.importedMonths} meses, ${res.state.ano}) importada e verificada no aparelho.`,
            "green",
          );
        }
      }
      onRunActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao importar arquivo.", "red");
    } finally {
      lcFileInput.value = "";
    }
  });

  let lcBankBatch = null;
  const lcBankFileInput = document.getElementById("lc-bank-file-input");
  const lcBankPreviewPanel = document.getElementById("lc-bank-preview-panel");
  const lcBankSummaryEl = document.getElementById("lc-bank-summary");
  const lcBankTbody = document.getElementById("lc-bank-preview-tbody");
  const lcBankPrivacyBadge = document.getElementById("lc-bank-privacy-badge");

  const renderLcBankPreview = () => {
    if (!lcBankPreviewPanel || !lcBankSummaryEl || !lcBankTbody) return;
    if (!lcBankBatch || !Array.isArray(lcBankBatch.itens) || lcBankBatch.itens.length === 0) {
      lcBankPreviewPanel.hidden = true;
      lcBankTbody.replaceChildren();
      lcBankSummaryEl.replaceChildren();
      return;
    }
    const sum = summarizeBankBatch(lcBankBatch.itens);
    const pii = lcBankBatch.pii_descartados_resumo || {};
    if (lcBankPrivacyBadge) {
      const removedTotal =
        Number(pii.campos_conta_cabecalho || 0) +
        Number(pii.ids_bancarios_descartados || 0) +
        Number(pii.padroes_cpf_cnpj_email_removidos || 0) +
        Number(pii.descricoes_originais_descartadas || 0);
      lcBankPrivacyBadge.textContent = `Proteção ativa · ${removedTotal} campos e descrições descartados no aparelho`;
    }
    const renderSummaryBoxes = (sum) => {
      lcBankSummaryEl.innerHTML = `
        <div class="metric-box"><span class="metric-label">Receitas (Serv + Com)</span><span class="metric-val">${money(sum.total_receitas_brl)}</span></div>
        <div class="metric-box"><span class="metric-label">Com NF indiv. (PJ / pedido)</span><span class="metric-val">${money(sum.total_com_nf_individual_brl)}</span></div>
        <div class="metric-box"><span class="metric-label">PF s/ NF indiv. (Cons./DASN)</span><span class="metric-val">${money(sum.total_pf_sem_nf_individual_brl)}</span></div>
        <div class="metric-box"><span class="metric-label">Perfil PJ / PF / Revisar</span><span class="metric-val">${esc(sum.qtd_pj)} / ${esc(sum.qtd_pf)} / ${esc(sum.qtd_indeterminado)}</span></div>
        <div class="metric-box"><span class="metric-label">Compras Mercadorias</span><span class="metric-val">${money(sum.total_compras_brl)}</span></div>
        <div class="metric-box"><span class="metric-label">Despesas Operac.</span><span class="metric-val">${money(sum.total_despesas_brl)}</span></div>
        <div class="metric-box"><span class="metric-label">Lançamentos Válidos / Ign.</span><span class="metric-val">${esc(sum.itens_validos)} / ${esc(sum.itens_ignorados)}</span></div>
      `;
    };
    renderSummaryBoxes(sum);

    const getDefaultIndetNf = () => {
      const selEl = document.getElementById("lc-bank-default-indet-nf");
      return selEl?.value === "pf_sem_nf_individual" ? "pf_sem_nf_individual" : "com_nf_individual";
    };

    lcBankTbody.innerHTML = lcBankBatch.itens
      .slice(0, 120)
      .map((it) => {
        const mesStr = `${String(it.mes).padStart(2, "0")}/${it.ano}`;
        const dirLabel = it.direcao === "credito" ? "Crédito" : "Débito";
        const isRev = it.categoria === "receita_servicos" || it.categoria === "receita_comercio";
        const optsHtml = BANK_BATCH_CATEGORIES.map(
          (c) => `<option value="${esc(c.id)}"${it.categoria === c.id ? " selected" : ""}>${esc(c.label)}</option>`,
        ).join("");
        let nfCellHtml = `<span style="color:var(--ink-muted);font-size:0.76rem;">—</span>`;
        if (isRev) {
          const badgeHtml =
            it.perfil_cliente === "pj"
              ? '<span class="badge badge-blue">PJ</span>'
              : it.perfil_cliente === "pf"
                ? '<span class="badge badge-green">PF</span>'
                : '<span class="badge badge-amber">Revisar PJ/PF</span>';
          const curDest =
            it.destino_nf === "pf_sem_nf_individual"
              ? "pf_sem_nf_individual"
              : "com_nf_individual";
          nfCellHtml = `<div style="display:flex;flex-direction:column;gap:0.2rem;">
            ${badgeHtml}
            <select data-lc-bank-nf-item-id="${esc(it.id)}" aria-label="Destino NF lançamento ${esc(it.id)}" style="font-size:0.76rem;max-width:170px;">
              <option value="com_nf_individual"${curDest === "com_nf_individual" ? " selected" : ""}>Com NF indiv.</option>
              <option value="pf_sem_nf_individual"${curDest === "pf_sem_nf_individual" ? " selected" : ""}>PF s/ NF indiv.</option>
            </select>
          </div>`;
        }
        return `
          <tr>
            <td class="mono">${esc(mesStr)}</td>
            <td><span class="badge ${it.direcao === "credito" ? "badge-green" : "badge-amber"}">${esc(dirLabel)}</span></td>
            <td class="mono">${money(it.valor)}</td>
            <td><select data-lc-bank-item-id="${esc(it.id)}" style="font-size:0.78rem;max-width:220px;">${optsHtml}</select></td>
            <td>${nfCellHtml}</td>
            <td><small>${esc(it.motivo_anonimo)}</small></td>
          </tr>
        `;
      })
      .join("");

    for (const sel of lcBankTbody.querySelectorAll("[data-lc-bank-item-id]")) {
      sel.addEventListener("change", () => {
        const targetId = Number(sel.getAttribute("data-lc-bank-item-id"));
        const item = lcBankBatch?.itens?.find((x) => x.id === targetId);
        if (item) {
          item.categoria = sel.value;
          const isRev = item.categoria === "receita_servicos" || item.categoria === "receita_comercio";
          if (!isRev) {
            item.destino_nf = null;
            item.destino_nf_manual = false;
          } else {
            if (!item.perfil_cliente) {
              item.perfil_cliente = "indeterminado";
            }
            if (!item.destino_nf) {
              item.destino_nf =
                item.perfil_cliente === "pf" ? "pf_sem_nf_individual" : getDefaultIndetNf();
            }
          }
          renderLcBankPreview();
        }
      });
    }
    for (const sel of lcBankTbody.querySelectorAll("[data-lc-bank-nf-item-id]")) {
      sel.addEventListener("change", () => {
        const targetId = Number(sel.getAttribute("data-lc-bank-nf-item-id"));
        const item = lcBankBatch?.itens?.find((x) => x.id === targetId);
        if (item) {
          item.destino_nf =
            sel.value === "pf_sem_nf_individual" ? "pf_sem_nf_individual" : "com_nf_individual";
          item.destino_nf_manual = true;
          renderSummaryBoxes(summarizeBankBatch(lcBankBatch.itens));
        }
      });
    }
    if (lcBankBatch.itens.length > 120) {
      const warnRow = document.createElement("tr");
      warnRow.innerHTML = `<td colspan="6"><small style="color:var(--ink-muted);">Exibindo os primeiros 120 lançamentos de ${esc(lcBankBatch.itens.length)} — todos os ${esc(lcBankBatch.itens.length)} serão aplicados ao confirmar.</small></td>`;
      lcBankTbody.appendChild(warnRow);
    }
    lcBankPreviewPanel.hidden = false;
  };

  document.getElementById("lc-bank-default-indet-nf")?.addEventListener("change", (evt) => {
    const nextDefault =
      evt.target?.value === "pf_sem_nf_individual" ? "pf_sem_nf_individual" : "com_nf_individual";
    if (!lcBankBatch?.itens) return;
    for (const it of lcBankBatch.itens) {
      const isRev = it.categoria === "receita_servicos" || it.categoria === "receita_comercio";
      if (isRev && it.perfil_cliente === "indeterminado" && !it.destino_nf_manual) {
        it.destino_nf = nextDefault;
      }
    }
    renderLcBankPreview();
  });

  document.getElementById("btn-lc-import-bank")?.addEventListener("click", () => {
    lcBankFileInput?.click();
  });

  lcBankFileInput?.addEventListener("change", async (evt) => {
    const file = evt.target?.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rawText = decodeBankBuffer(buf);
      const curState = readLivroCaixaInput();
      const defaultRevCat =
        curState.categoria_mei === "comercio" || curState.categoria_mei === "caminhoneiro"
          ? "receita_comercio"
          : "receita_servicos";
      const preset = document.getElementById("lc-bank-preset")?.value || "auto";
      const defaultIndetEl = document.getElementById("lc-bank-default-indet-nf");
      const defaultIndeterminadoNf =
        defaultIndetEl?.value === "pf_sem_nf_individual"
          ? "pf_sem_nf_individual"
          : "com_nf_individual";
      lcBankBatch = parseBankStatementZeroPii(rawText, {
        preset,
        defaultRevenueCategory: defaultRevCat,
        defaultIndeterminadoNf,
      });
      renderLcBankPreview();
      if (lcBankBatch.total_itens === 0) {
        setLcFeedback("Nenhuma transação válida localizada no extrato selecionado.", "amber");
      } else {
        setLcFeedback(
          `Extrato (${lcBankBatch.preset_detectado.toUpperCase()}) sanitizado em memória: ${lcBankBatch.total_itens} lançamentos anônimos prontos para revisão.`,
          "green",
        );
      }
    } catch (err) {
      lcBankBatch = null;
      renderLcBankPreview();
      setLcFeedback(err?.message || "Falha ao processar extrato bancário.", "red");
    } finally {
      lcBankFileInput.value = "";
    }
  });

  document.getElementById("btn-lc-bank-apply")?.addEventListener("click", () => {
    if (!lcBankBatch) return;
    try {
      const curState = readLivroCaixaInput();
      const mergeMode = document.getElementById("lc-bank-merge-mode")?.value || "somar";
      const defaultIndetEl = document.getElementById("lc-bank-default-indet-nf");
      const useComNf = defaultIndetEl?.value !== "pf_sem_nf_individual";
      const res = applyBankBatchToLivroCaixa(curState, lcBankBatch.itens, {
        mergeMode,
        useComNf,
        targetYear: curState.ano,
      });
      renderLivroCaixaGrid(res.state);
      lcBankBatch = null;
      renderLcBankPreview();
      setLcFeedback(
        `Lote aplicado: ${res.appliedCount} lançamentos consolidados em ${res.monthsAffected} meses (sem dados pessoais).`,
        "green",
      );
      onRunActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Erro ao aplicar extrato no Livro-Caixa.", "red");
    }
  });

  document.getElementById("btn-lc-bank-clear")?.addEventListener("click", () => {
    lcBankBatch = null;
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
        readLivroCaixaInput(),
        raw,
        1,
        0,
        getCurrentLcColumns(),
      );
      renderLivroCaixaGrid(res.state);
      if (lcPastePanel) lcPastePanel.hidden = true;
      setLcFeedback(
        res.mode === "table"
          ? `Tabela colada com sucesso (${res.importedMonths} meses, sem dados pessoais).`
          : `${res.cellsUpdated} células coladas a partir de Janeiro (sem dados pessoais).`,
        "green",
      );
      onRunActiveTool();
    } catch (err) {
      setLcFeedback(err?.message || "Falha ao processar dados colados.", "red");
    }
  });
}
