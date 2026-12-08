/**
 * Filtragem client-side e mapeamento zero-PII de editais PNCP para a Ferramenta 6.
 */

export const PNCP_UFS = [
  { code: "AC", name: "Acre" },
  { code: "AL", name: "Alagoas" },
  { code: "AM", name: "Amazonas" },
  { code: "AP", name: "Amapá" },
  { code: "BA", name: "Bahia" },
  { code: "CE", name: "Ceará" },
  { code: "DF", name: "Distrito Federal" },
  { code: "ES", name: "Espírito Santo" },
  { code: "GO", name: "Goiás" },
  { code: "MA", name: "Maranhão" },
  { code: "MG", name: "Minas Gerais" },
  { code: "MS", name: "Mato Grosso do Sul" },
  { code: "MT", name: "Mato Grosso" },
  { code: "PA", name: "Pará" },
  { code: "PB", name: "Paraíba" },
  { code: "PE", name: "Pernambuco" },
  { code: "PI", name: "Piauí" },
  { code: "PR", name: "Paraná" },
  { code: "RJ", name: "Rio de Janeiro" },
  { code: "RN", name: "Rio Grande do Norte" },
  { code: "RO", name: "Rondônia" },
  { code: "RR", name: "Roraima" },
  { code: "RS", name: "Rio Grande do Sul" },
  { code: "SC", name: "Santa Catarina" },
  { code: "SE", name: "Sergipe" },
  { code: "SP", name: "São Paulo" },
  { code: "TO", name: "Tocantins" },
];

export function normalizeSearchText(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isNoticeStillOpen(notice, nowMs = Date.now()) {
  if (!notice || !notice.fim) return false;
  const fimMs = Date.parse(notice.fim);
  return Number.isFinite(fimMs) && fimMs > nowMs;
}

export function formatDeadlineCountdown(isoFim, nowMs = Date.now()) {
  const fimMs = Date.parse(isoFim || "");
  if (!Number.isFinite(fimMs) || fimMs <= nowMs) {
    return { label: "Encerrado", urgent: false };
  }
  const diffHours = Math.max(1, Math.ceil((fimMs - nowMs) / 3600000));
  if (diffHours < 48) {
    return { label: `Fecha em ${diffHours}h`, urgent: true };
  }
  const days = Math.floor(diffHours / 24);
  const remHours = diffHours % 24;
  return {
    label: remHours > 0 ? `Fecha em ${days}d ${remHours}h` : `Fecha em ${days}d`,
    urgent: false,
  };
}

export function filterPncpNotices(notices, filters = {}, nowMs = Date.now()) {
  if (!Array.isArray(notices)) return [];
  const rawQuery = normalizeSearchText(filters.query || "");
  const tokens = rawQuery ? rawQuery.split(" ").filter(Boolean) : [];
  const modFilter = filters.modalidade || "all";
  const maxValNum = Number(filters.maxValue);
  const hasMaxVal = Number.isFinite(maxValNum) && maxValNum > 0;
  const tagFilter = filters.tag || "all";
  const sortBy = filters.sortBy || "soonest";

  const filtered = notices.filter((n) => {
    if (!isNoticeStillOpen(n, nowMs)) return false;
    if (modFilter !== "all" && n.mod !== modFilter) return false;
    const valNum = Number(n.val);
    if (hasMaxVal && (!Number.isFinite(valNum) || valNum > maxValNum)) return false;
    if (tagFilter !== "all" && !(Array.isArray(n.tags) && n.tags.includes(tagFilter))) {
      return false;
    }
    if (tokens.length > 0) {
      const hay = normalizeSearchText(`${n.mun || ""} ${n.org || ""} ${n.obj || ""} ${n.mod_label || ""}`);
      for (const tok of tokens) {
        if (!hay.includes(tok)) return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === "val_asc") {
      return Number(a.val) - Number(b.val);
    }
    if (sortBy === "val_desc") {
      return Number(b.val) - Number(a.val);
    }
    return Date.parse(a.fim) - Date.parse(b.fim);
  });

  return filtered;
}

const VALID_OBJ_TYPES = new Set([
  "bens_comuns",
  "servicos_comuns",
  "servicos_art_18b",
  "obras_engenharia",
]);

export function mapNoticeToComprasInput(notice, currentInput = {}) {
  const objTipo = VALID_OBJ_TYPES.has(notice?.obj_tipo) ? notice.obj_tipo : "servicos_comuns";
  const modalidade = notice?.mod === "dispensa" ? "dispensa_eletronica" : "pregao_eletronico";
  return {
    porte_empresa: currentInput?.porte_empresa || "mei",
    objeto: objTipo,
    modalidade,
    valor_estimado_item_ou_contrato: String(notice?.val || currentInput?.valor_estimado_item_ou_contrato || "1"),
    faturamento_acumulado_ano: String(currentInput?.faturamento_acumulado_ano ?? "0"),
    meses_atividade_no_ano: Number(currentInput?.meses_atividade_no_ano ?? 12),
    custo_execucao_estimado: String(currentInput?.custo_execucao_estimado ?? "0"),
    objeto_divisivel_bens: objTipo === "bens_comuns",
  };
}
