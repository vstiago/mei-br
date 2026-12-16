import {
  CNAE_SECTOR_GROUPS,
  PNCP_UFS,
  filterPncpNotices,
  formatDeadlineCountdown,
  mapNoticeToComprasInput,
  mapNoticeToPrecoInput,
  resolveCnaeProfile,
} from "../pncp-radar.js";
import { esc, money, safeHttpsUrl } from "./dom.js";
import { readToolInput } from "./forms.js";
import { PNCP_TAG_LABELS, appState, getAssetPrefix, getRefDate } from "./state.js";

let onApplyToolState = () => {};
let onEnsureAnexoCatalog = async () => appState.anexoCatalog;

export function formatPncpDateShort(isoStr) {
  if (!isoStr || typeof isoStr !== "string") return "";
  const m = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return isoStr.slice(0, 10);
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}h${m[5]}`;
}

export function populatePncpUfOptions(counts = null) {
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

export function populatePncpCnaeGroupOptions() {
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

export function renderPncpNoticeList() {
  const listEl = document.getElementById("pncp-results-list");
  const statusEl = document.getElementById("pncp-status-bar");
  const moreBtn = document.getElementById("btn-pncp-more");
  if (!listEl || !statusEl) return;

  const ufSel = document.getElementById("pncp-uf");
  const uf = ufSel?.value || "SP";
  const cached = appState.pncpUfCache.get(uf);

  if (!appState.pncpMeta) {
    statusEl.textContent = "Carregando índice nacional do PNCP...";
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (appState.pncpMeta.__offline) {
    statusEl.textContent =
      "Snapshot PNCP indisponível nesta prévia local ou sem rede. Use os parâmetros da calculadora normalmente.";
    listEl.replaceChildren();
    if (moreBtn) moreBtn.hidden = true;
    return;
  }

  if (appState.pncpMeta.status === "unavailable" && Number(appState.pncpMeta.total || 0) === 0) {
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
  if ((cnaeQ.trim() || cnaeGroup !== "all") && !appState.anexoCatalog) {
    void onEnsureAnexoCatalog().then(() => {
      if (appState.anexoCatalog) renderPncpNoticeList();
    });
  }
  const cnaeProfile = resolveCnaeProfile(cnaeQ, appState.anexoCatalog, cnaeGroup);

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

  const shown = filtered.slice(0, appState.pncpVisibleLimit);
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
      const isSelected = appState.pncpActiveNoticeId === n.id;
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
      appState.pncpActiveNoticeId = notice.id;
      const mapped = mapNoticeToComprasInput(notice, readToolInput("compras-publicas"));
      onApplyToolState("compras-publicas", getRefDate(), mapped);
      const banner = document.getElementById("pncp-active-banner");
      if (banner) {
        const locTxt = notice.mun ? `${notice.uf}/${notice.mun}` : notice.uf;
        const safeNoticeUrl = safeHttpsUrl(notice.url);
        banner.innerHTML = `
          <span><strong>Simulando edital:</strong> ${esc(locTxt)} · ${esc(notice.mod_label)} · ${esc(money(notice.val))}</span>
          <span style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;">
            <button type="button" class="btn btn-sm" id="btn-pncp-banner-preco">Simular Preço &amp; Margem →</button>
            <button type="button" class="btn btn-sm" id="btn-pncp-banner-share">Copiar link da simulação</button>
            ${safeNoticeUrl ? `<a class="pncp-rss-link" href="${esc(safeNoticeUrl)}" target="_blank" rel="noopener noreferrer">Abrir no PNCP ↗</a>` : ""}
          </span>`;
        banner.hidden = false;
        document.getElementById("btn-pncp-banner-preco")?.addEventListener("click", () => {
          const precoMapped = mapNoticeToPrecoInput(notice, readToolInput("preco-nfse"));
          onApplyToolState("preco-nfse", getRefDate(), precoMapped);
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
      appState.pncpActiveNoticeId = notice.id;
      const precoMapped = mapNoticeToPrecoInput(notice, readToolInput("preco-nfse"));
      onApplyToolState("preco-nfse", getRefDate(), precoMapped);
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

export async function loadPncpUf(uf) {
  if (!uf) return;
  if (appState.pncpUfCache.has(uf)) {
    renderPncpNoticeList();
    return;
  }
  const declaredCount = appState.pncpMeta?.counts ? Number(appState.pncpMeta.counts[uf] ?? 0) : null;
  if (declaredCount === 0) {
    appState.pncpUfCache.set(uf, []);
    renderPncpNoticeList();
    return;
  }
  renderPncpNoticeList();
  try {
    const resp = await fetch(`${getAssetPrefix()}data/pncp/${encodeURIComponent(uf)}.json`, {
      cache: "no-store",
    });
    if (resp.status === 404) {
      appState.pncpUfCache.set(uf, []);
    } else if (!resp.ok) {
      appState.pncpUfCache.set(uf, null);
    } else {
      const rows = await resp.json();
      appState.pncpUfCache.set(uf, Array.isArray(rows) ? rows : []);
    }
  } catch {
    appState.pncpUfCache.set(uf, null);
  }
  renderPncpNoticeList();
}

export async function ensurePncpLoaded() {
  const panel = document.getElementById("pncp-radar-panel");
  if (!panel) return;
  const rssLink = document.getElementById("pncp-rss-link");
  if (rssLink) {
    rssLink.setAttribute("href", `${getAssetPrefix()}pncp-mei.xml`);
  }
  if (appState.pncpBootstrapped) {
    if (appState.pncpMeta && !appState.pncpMeta.__offline) {
      const uf = document.getElementById("pncp-uf")?.value || "SP";
      await loadPncpUf(uf);
    }
    return;
  }
  appState.pncpBootstrapped = true;
  const badge = document.getElementById("pncp-meta-badge");
  try {
    const resp = await fetch(`${getAssetPrefix()}data/pncp/meta.json`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const meta = await resp.json();
    appState.pncpMeta = meta;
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
    appState.pncpMeta = { __offline: true };
    if (badge) badge.textContent = "Offline / Indisponível";
    renderPncpNoticeList();
  }
}

export function initPncpUi(callbacks = {}) {
  if (callbacks.applyToolState) onApplyToolState = callbacks.applyToolState;
  if (callbacks.ensureAnexoCatalog) onEnsureAnexoCatalog = callbacks.ensureAnexoCatalog;
  if (appState.pncpWired) return;
  appState.pncpWired = true;

  populatePncpUfOptions(null);
  populatePncpCnaeGroupOptions();
  const pncpRss = document.getElementById("pncp-rss-link");
  if (pncpRss) {
    pncpRss.setAttribute("href", `${getAssetPrefix()}pncp-mei.xml`);
  }
  const pncpPanel = document.getElementById("pncp-radar-panel");
  pncpPanel?.addEventListener("toggle", () => {
    if (pncpPanel.open) void ensurePncpLoaded();
  });
  document.getElementById("pncp-uf")?.addEventListener("change", (evt) => {
    appState.pncpVisibleLimit = 20;
    void loadPncpUf(evt.target.value);
  });
  for (const qId of ["pncp-query", "pncp-cnae-query"]) {
    document.getElementById(qId)?.addEventListener("input", (evt) => {
      if (qId === "pncp-cnae-query" && String(evt.target?.value || "").trim().length >= 3) {
        const sortEl = document.getElementById("pncp-sort");
        if (sortEl && sortEl.value === "soonest") sortEl.value = "cnae_match";
      }
      clearTimeout(appState.pncpQueryTimer);
      appState.pncpQueryTimer = setTimeout(() => {
        appState.pncpVisibleLimit = 20;
        renderPncpNoticeList();
      }, 120);
    });
  }
  document.getElementById("pncp-cnae-group")?.addEventListener("change", (evt) => {
    const sortEl = document.getElementById("pncp-sort");
    if (evt.target?.value !== "all" && sortEl && sortEl.value === "soonest") {
      sortEl.value = "cnae_match";
    }
    appState.pncpVisibleLimit = 20;
    renderPncpNoticeList();
  });
  for (const fId of ["pncp-mod", "pncp-tag", "pncp-faixa", "pncp-sort"]) {
    document.getElementById(fId)?.addEventListener("change", () => {
      appState.pncpVisibleLimit = 20;
      renderPncpNoticeList();
    });
  }
  document.getElementById("btn-pncp-more")?.addEventListener("click", () => {
    appState.pncpVisibleLimit += 20;
    renderPncpNoticeList();
  });
}
