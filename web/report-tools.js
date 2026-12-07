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

export function renderShareQrInto(containerEl, shareUrl) {
  containerEl.innerHTML = "";
  const qrSvg = createQrSvgElement(shareUrl, {
    label: "QR Code com configuração anônima da simulação mei-br",
    sizePx: 148,
  });
  containerEl.appendChild(qrSvg);
}
