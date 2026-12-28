// @ts-check
import { formatBrlFromCents, toCents } from "../engine/core.js";

/**
 * @typedef {object} PracticalStep
 * @property {string} canal
 * @property {string} acao
 * @property {string | null} [url_oficial]
 */

/**
 * @typedef {object} LegalCitation
 * @property {string} norma
 * @property {string} dispositivo
 * @property {string | null} [resumo]
 */

/**
 * @typedef {object} RenderFooterResult
 * @property {readonly string[]} [alertas]
 * @property {readonly PracticalStep[]} [passos_praticos]
 * @property {readonly LegalCitation[]} [fundamento_legal]
 * @property {string} [aviso_legal]
 */

/**
 * @param {unknown} str
 * @returns {string}
 */
export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * @param {unknown} rawUrl
 * @returns {string}
 */
export function safeHttpsUrl(rawUrl) {
  const s = String(rawUrl ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

/**
 * @param {string | number | bigint | null | undefined} val
 * @returns {string}
 */
export function money(val) {
  return formatBrlFromCents(toCents(val ?? "0.00"));
}

/**
 * @param {RenderFooterResult} res
 * @returns {string}
 */
export function renderAlertsAndFooter(res) {
  const alertsHtml = (res.alertas ?? [])
    .map((a) => {
      const cls =
        a.includes("CRÍTICO") || a.includes("GOLPE") || a.includes("ARMADILHA") || a.includes("DESENQUADRAMENTO")
          ? "red"
          : a.includes("provisór") ||
              a.includes("18-B") ||
              a.includes("Atenção") ||
              a.includes("anti-duplicidade") ||
              a.includes("trânsito físico") ||
              a.includes("manuais")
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
