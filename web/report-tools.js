/**
 * Ferramentas de dossiê imprimível A4, cópia de resumo, QR Code offline e exportação `.ics` (Zero-PII).
 */

import { createQrSvgElement } from "./qrcode.js";

function escapeIcsText(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function addOneDayIso(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function compactIso(isoDate) {
  return String(isoDate).replace(/-/g, "");
}

export function buildPerdao2027Ics(cronograma) {
  const events = (cronograma ?? []).map((item, idx) => {
    const startCompact = compactIso(item.data_vencimento);
    const endCompact = addOneDayIso(item.data_vencimento);
    const summary = `Pagar em dia DAS-MEI ${item.competencia} (Manter Perdão LC 238/2026)`;
    const description =
      "Pagar em dia no PGMEI/App MEI (gov.br/mei). Pelo art. 5º § 4º da LC 238/2026 e art. 10 da Portaria RFB/PGFN 740/2026, o atraso em qualquer dos 6 meses (01-06/2027) cancela a remissão das dívidas federais.";
    return [
      "BEGIN:VEVENT",
      `UID:mei-br-perdao-2027-${idx + 1}@vstiago.github.io`,
      `DTSTAMP:20261207T120000Z`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      "BEGIN:VALARM",
      "TRIGGER:-P3D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(summary)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario MEI Zero-PII//PT-BR",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function buildAnnualMeiIcs(year = 2027) {
  const y = Number(year);
  const rows = [
    {
      date: `${y}-01-29`,
      summary: `Fim da janela de opção/reingresso SIMEI (${y})`,
      desc: "Último dia útil de janeiro para optar pelo Simples Nacional/SIMEI (art. 102 Res. CGSN 140).",
    },
    {
      date: `${y}-05-31`,
      summary: `Prazo final DASN-SIMEI (ano-calendário ${y - 1})`,
      desc: "Entregar Declaração Anual Simplificada do MEI gratuitamente em gov.br/mei para evitar multa MAED.",
    },
  ];
  for (let m = 1; m <= 12; m += 1) {
    const dt = new Date(Date.UTC(y, m - 1, 20));
    if (dt.getUTCDay() === 6) dt.setUTCDate(22);
    if (dt.getUTCDay() === 0) dt.setUTCDate(21);
    const iso = dt.toISOString().slice(0, 10);
    const compM = m === 1 ? 12 : m - 1;
    const compY = m === 1 ? y - 1 : y;
    rows.push({
      date: iso,
      summary: `Vencimento DAS-MEI (competência ${String(compM).padStart(2, "0")}/${compY}) + Relatório Mensal`,
      desc: "Emitir guia oficial apenas em gov.br/mei e atualizar o Relatório Mensal de Receitas Brutas.",
    });
  }

  const events = rows.map((row, idx) =>
    [
      "BEGIN:VEVENT",
      `UID:mei-br-anual-${y}-${idx + 1}@vstiago.github.io`,
      "DTSTAMP:20261207T120000Z",
      `DTSTART;VALUE=DATE:${compactIso(row.date)}`,
      `DTEND;VALUE=DATE:${addOneDayIso(row.date)}`,
      `SUMMARY:${escapeIcsText(row.summary)}`,
      `DESCRIPTION:${escapeIcsText(row.desc)}`,
      "END:VEVENT",
    ].join("\r\n"),
  );

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario Anual MEI//PT-BR",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function triggerIcsDownload(filename, icsContent) {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isElementHidden(el, stopAt) {
  let cur = el;
  while (cur && cur !== stopAt) {
    if (typeof cur.hasAttribute === "function" && cur.hasAttribute("hidden")) {
      return true;
    }
    if (cur.style && cur.style.display === "none") {
      return true;
    }
    cur = cur.parentElement || cur.parentNode || null;
  }
  return false;
}

function cleanText(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveControlLabel(control, panelEl) {
  const id = control.id || "";
  if (id && panelEl && typeof panelEl.querySelectorAll === "function") {
    for (const lbl of panelEl.querySelectorAll("label[for]")) {
      if (typeof lbl.getAttribute === "function" && lbl.getAttribute("for") === id) {
        return cleanText(lbl.textContent);
      }
    }
  }

  let cur = control.parentElement || null;
  for (let depth = 0; depth < 3 && cur; depth += 1) {
    const tag = (cur.tagName || "").toUpperCase();
    if (tag === "LABEL") {
      const span =
        typeof cur.querySelector === "function" ? cur.querySelector("span") : null;
      if (span) return cleanText(span.textContent);
      return cleanText(cur.textContent);
    }
    if (cur.classList && typeof cur.classList.contains === "function") {
      if (cur.classList.contains("field")) {
        const lbl =
          typeof cur.querySelector === "function" ? cur.querySelector("label") : null;
        if (lbl) return cleanText(lbl.textContent);
      }
    }
    cur = cur.parentElement || null;
  }

  return cleanText(control.getAttribute?.("aria-label") || id || "Parâmetro");
}

function readControlDisplayValue(control) {
  const tag = (control.tagName || "").toUpperCase();
  const type = String(control.type || "").toLowerCase();

  if (type === "checkbox" || type === "radio") {
    return control.checked ? "Sim" : "Não";
  }

  if (tag === "SELECT") {
    const options = Array.from(control.options || []);
    const selected = options.find((opt) => opt.selected || opt.value === control.value);
    const label = selected ? cleanText(selected.textContent) : "";
    return label || cleanText(control.value);
  }

  return cleanText(control.value);
}

/**
 * Coleta os parâmetros visíveis preenchidos no painel da calculadora ativa.
 */
export function collectPanelParameters(panelEl) {
  if (!panelEl || typeof panelEl.querySelectorAll !== "function") {
    return [];
  }

  const controls = Array.from(panelEl.querySelectorAll("input, select, textarea"));
  const seenIds = new Set();
  const items = [];

  for (const control of controls) {
    if (!control) continue;
    const type = String(control.type || "").toLowerCase();
    if (type === "button" || type === "submit" || type === "reset" || type === "hidden") {
      continue;
    }
    if (typeof control.closest === "function" && control.closest("[data-report-ignore]")) {
      continue;
    }
    if (isElementHidden(control, panelEl)) {
      continue;
    }

    const id = control.id || "";
    if (id && seenIds.has(id)) continue;
    if (id) seenIds.add(id);

    const value = readControlDisplayValue(control);
    if (value === "") continue;

    const label = resolveControlLabel(control, panelEl);
    if (!label) continue;

    items.push({ id, label, value });
  }

  return items;
}

export function renderShareQrInto(containerEl, shareUrl, { size = 148 } = {}) {
  if (!containerEl) return false;
  const doc = containerEl.ownerDocument || document;
  if (typeof containerEl.replaceChildren === "function") {
    containerEl.replaceChildren();
  } else {
    containerEl.innerHTML = "";
  }

  try {
    const qrSvg = createQrSvgElement(doc, shareUrl, {
      size,
      label: "QR Code com configuração anônima da simulação mei-br",
    });
    containerEl.appendChild(qrSvg);
    return true;
  } catch {
    const fallback = doc.createElement("p");
    fallback.className = "print-qr-fallback";
    fallback.textContent =
      "Configuração longa demais para caber em QR Code único; copie o link ao lado.";
    containerEl.appendChild(fallback);
    return false;
  }
}

/**
 * Preenche cabeçalho e rodapé do dossiê A4 visível no modo de impressão / PDF.
 */
export function populatePrintDossier({
  headerEl,
  footerEl,
  toolTitle = "",
  versionLabel = "",
  refDateLabel = "",
  paramsSummary = [],
  shareUrl = "",
  includeQr = true,
  legalNotice = "",
  generatedAtLabel = "",
}) {
  if (headerEl) {
    const doc = headerEl.ownerDocument || document;
    const brandRow = doc.createElement("div");
    brandRow.className = "print-brand-row";

    const brandTitle = doc.createElement("strong");
    brandTitle.textContent = "mei-br · Dossiê de Simulação (Zero-PII)";
    const brandVersion = doc.createElement("span");
    brandVersion.textContent = cleanText(versionLabel) || "Simulador Público";
    brandRow.append(brandTitle, brandVersion);

    const h2 = doc.createElement("h2");
    h2.className = "print-dossier-title";
    h2.textContent = cleanText(toolTitle) || "Simulação MEI / ME";

    const meta = doc.createElement("p");
    meta.className = "print-dossier-meta";
    const metaParts = [];
    if (refDateLabel) metaParts.push(`Vigência: ${cleanText(refDateLabel)}`);
    if (generatedAtLabel) metaParts.push(`Emitido localmente em ${cleanText(generatedAtLabel)}`);
    metaParts.push("Sem CNPJ, sem CPF e sem envio a servidores");
    meta.textContent = metaParts.join(" · ");

    const nodes = [brandRow, h2, meta];

    const items = Array.isArray(paramsSummary) ? paramsSummary.slice(0, 24) : [];
    if (items.length > 0) {
      const grid = doc.createElement("div");
      grid.className = "print-params-grid";
      for (const item of items) {
        if (!item || !item.label) continue;
        const cell = doc.createElement("div");
        cell.className = "print-param-item";
        const lbl = doc.createElement("span");
        lbl.className = "print-param-label";
        lbl.textContent = cleanText(item.label);
        const val = doc.createElement("strong");
        val.className = "print-param-value";
        val.textContent = cleanText(item.value);
        cell.append(lbl, val);
        grid.appendChild(cell);
      }
      if (grid.children.length > 0) {
        nodes.push(grid);
      }
    }

    headerEl.replaceChildren(...nodes);
  }

  if (footerEl) {
    const doc = footerEl.ownerDocument || document;
    const nodes = [];

    const noteWrap = doc.createElement("div");
    noteWrap.className = "print-footer-notes";

    const legalP = doc.createElement("p");
    legalP.textContent =
      cleanText(legalNotice) ||
      "Simulador informativo de caráter educacional. Não substitui protocolo oficial nem orientação contábil ou jurídica individualizada.";
    const privacyP = doc.createElement("p");
    privacyP.textContent =
      "Garantia Zero-PII: nenhum CNPJ, CPF ou dado pessoal é incluído neste documento ou no QR Code.";

    noteWrap.append(legalP, privacyP);
    nodes.push(noteWrap);

    if (includeQr && shareUrl) {
      const qrBox = doc.createElement("div");
      qrBox.className = "print-qr-block";
      try {
        const svg = createQrSvgElement(doc, shareUrl, {
          size: 112,
          label: "QR Code offline com os parâmetros da simulação mei-br",
        });
        const caption = doc.createElement("div");
        caption.className = "print-qr-caption";
        const capTitle = doc.createElement("strong");
        capTitle.textContent = "Reabrir esta simulação";
        const capDesc = doc.createElement("span");
        capDesc.textContent =
          "Escaneie para carregar estes parâmetros sem redigitar (100% no #fragmento offline).";
        caption.append(capTitle, capDesc);
        qrBox.append(svg, caption);
      } catch {
        const fallback = doc.createElement("p");
        fallback.className = "print-qr-fallback";
        fallback.textContent =
          "Configuração longa demais para caber em QR Code único; utilize a cópia do link na tela.";
        qrBox.appendChild(fallback);
      }
      nodes.push(qrBox);
    }

    footerEl.replaceChildren(...nodes);
  }
}
