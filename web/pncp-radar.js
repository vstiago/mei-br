/**
 * Filtragem client-side, match por CNAE (Anexo XI) e mapeamento zero-PII de editais PNCP
 * para as Ferramentas 5 (Preço/Margem) e 6 (Vender para o Governo).
 */

import { centsToFixed, divHalfUpBigInt, toCents } from "./engine.js";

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

export const CNAE_SECTOR_GROUPS = [
  {
    id: "obras_manutencao",
    label: "Obras, Elétrica, Hidráulica & Pintura (Art. 18-B)",
    divisions: ["25", "43"],
    keywords: [
      "eletric",
      "hidraulic",
      "encanador",
      "pintura",
      "pintor",
      "alvenaria",
      "pedreiro",
      "carpint",
      "serralher",
      "gesso",
      "azulej",
      "impermeabiliz",
      "reforma",
      "manutencao predial",
      "instalacao",
      "obra",
      "construcao",
      "telhado",
      "esquadria",
      "ar condicionado",
      "refrigeracao",
    ],
  },
  {
    id: "manutencao_veiculos",
    label: "Oficina, Auto Elétrica, Funilaria & Borracharia",
    divisions: ["29", "45"],
    keywords: [
      "veicul",
      "automotiv",
      "mecanica",
      "funilaria",
      "borracharia",
      "pneu",
      "troca de oleo",
      "lavagem de veicul",
      "frota",
      "auto eletric",
      "pecas automotiv",
      "manutencao de veicul",
    ],
  },
  {
    id: "ti_telecom_grafica",
    label: "TI, Telecom, Gráfica, Foto & Publicidade",
    divisions: ["18", "58", "59", "61", "63", "73", "74"],
    keywords: [
      "informatica",
      "computador",
      "rede de dados",
      "rede logica",
      "telecom",
      "cftv",
      "camera",
      "impres",
      "grafic",
      "banner",
      "faixa",
      "sinalizacao",
      "fotograf",
      "filmagem",
      "audiovisual",
      "sonorizacao",
      "publicidade",
      "comunicacao visual",
      "suporte",
      "toner",
      "cartucho",
    ],
  },
  {
    id: "alimentos_eventos",
    label: "Alimentação, Marmitas, Buffet & Eventos",
    divisions: ["01", "03", "08", "10", "11", "12", "55", "56", "90", "93"],
    keywords: [
      "aliment",
      "refeic",
      "marmit",
      "coffee break",
      "lanche",
      "buffet",
      "hortifruti",
      "carne",
      "panific",
      "salgado",
      "bebida",
      "agua mineral",
      "evento",
      "palco",
      "hospedagem",
      "cultural",
      "musica",
    ],
  },
  {
    id: "comercio_suprimentos",
    label: "Comércio, Papelaria, Suprimentos & Materiais",
    divisions: ["47"],
    keywords: [
      "aquisicao",
      "fornecimento",
      "papelaria",
      "expediente",
      "material de limpeza",
      "higiene",
      "ferramenta",
      "material eletrico",
      "material hidraulico",
      "mobiliario",
      "uniforme",
      "epi",
      "equipamento",
      "insumo",
      "medicamento",
      "pecas",
    ],
  },
  {
    id: "vestuario_textil_moveis",
    label: "Confecção, Costura, Móveis & Marcenaria",
    divisions: ["13", "14", "15", "16", "17", "22", "23", "27", "31", "32"],
    keywords: [
      "uniforme",
      "confecc",
      "costura",
      "fardamento",
      "calcado",
      "bota",
      "textil",
      "cortina",
      "estofado",
      "colchao",
      "movel",
      "moveis",
      "marcenaria",
      "madeira",
      "embalagem",
      "artesanal",
      "ceramica",
      "luminaria",
    ],
  },
  {
    id: "maquinas_reparos",
    label: "Manutenção de Máquinas, Clima & Eletrônicos",
    divisions: ["33", "95"],
    keywords: [
      "manutencao de equip",
      "manutencao de maq",
      "reparo",
      "conserto",
      "calibracao",
      "ar condicionado",
      "refrigeracao",
      "eletrodomest",
      "eletronic",
      "impressora",
      "bomba",
      "gerador",
      "instalacao industrial",
    ],
  },
  {
    id: "transporte_logistica",
    label: "Transporte, Fretes, Entregas & Logística",
    divisions: ["36", "49", "50", "52", "53"],
    keywords: [
      "transporte",
      "frete",
      "mudanca",
      "carga",
      "entrega",
      "motoboy",
      "caminhao",
      "pipa",
      "agua potavel",
      "logistica",
      "passageiro",
      "escolar",
      "locacao de veiculo",
      "embarcacao",
    ],
  },
  {
    id: "limpeza_jardinagem_apoio",
    label: "Limpeza, Jardinagem, Resíduos & Apoio Adm.",
    divisions: ["37", "38", "77", "80", "81", "82", "97"],
    keywords: [
      "limpeza",
      "conservacao",
      "jardinagem",
      "poda",
      "rocagem",
      "paisagismo",
      "capina",
      "coleta",
      "residuo",
      "entulho",
      "fossa",
      "dedetizacao",
      "locacao",
      "andaime",
      "tenda",
      "cadeira",
      "apoio administrativo",
      "digitacao",
      "recepcao",
      "portaria",
    ],
  },
  {
    id: "educacao_servicos_pessoais",
    label: "Cursos, Oficinas, Viagens & Serviços Pessoais",
    divisions: ["79", "85", "87", "96"],
    keywords: [
      "curso",
      "oficina",
      "capacitacao",
      "treinamento",
      "instrutor",
      "palestra",
      "viagem",
      "passagem",
      "cuidador",
      "lavanderia",
      "estetica",
      "barbearia",
      "adestramento",
      "veterinar",
    ],
  },
];

const EXACT_SHORT_SECTOR_KWS = new Set(["epi", "obra", "poda", "pneu", "carne", "cftv", "frota"]);
const CNAE_GROUP_MAP = new Map(CNAE_SECTOR_GROUPS.map((g) => [g.id, g]));
const CNAE_DIVISION_TO_GROUP = new Map();
const CNAE_GROUP_REGEX = new Map();

function escapeRegexLiteral(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

for (const grp of CNAE_SECTOR_GROUPS) {
  for (const div of grp.divisions) {
    CNAE_DIVISION_TO_GROUP.set(div, grp.id);
  }
  const alts = grp.keywords.map((kw) => {
    const escKw = escapeRegexLiteral(kw);
    if (EXACT_SHORT_SECTOR_KWS.has(kw)) return `\\b${escKw}\\b`;
    return kw.includes(" ") ? `\\b${escKw}` : `\\b${escKw}\\w*`;
  });
  CNAE_GROUP_REGEX.set(grp.id, new RegExp(alts.join("|")));
}

const CNAE_STOPWORDS = new Set([
  "independente",
  "servicos",
  "servico",
  "comercio",
  "varejista",
  "atacadista",
  "fabricacao",
  "outras",
  "outros",
  "outra",
  "outro",
  "artigos",
  "produtos",
  "materiais",
  "especificados",
  "especificadas",
  "para",
  "sobre",
  "pecas",
  "geral",
  "comercializacao",
  "atividades",
]);

export function normalizeSearchText(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeKeywords(str) {
  return normalizeSearchText(str)
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((tok) => tok.length >= 4 && !CNAE_STOPWORDS.has(tok));
}

export function classifyNoticeCnaeGroups(notice) {
  if (Array.isArray(notice?.cnae_grupos) && notice.cnae_grupos.length > 0) {
    const valid = notice.cnae_grupos.filter((g) => CNAE_GROUP_MAP.has(g));
    if (valid.length > 0) return valid;
  }
  const normObj = normalizeSearchText(notice?.obj || "");
  if (!normObj) return [];
  const out = [];
  for (const grpId of [...CNAE_GROUP_REGEX.keys()].sort()) {
    if (CNAE_GROUP_REGEX.get(grpId).test(normObj)) {
      out.push(grpId);
    }
  }
  return out.slice(0, 4);
}

export function resolveCnaeProfile(cnaeQuery = "", anexoCatalog = null, cnaeGroup = "all") {
  const qNorm = normalizeSearchText(cnaeQuery);
  const qDigits = String(cnaeQuery ?? "").replace(/\D/g, "");
  const hasGroup = Boolean(cnaeGroup && cnaeGroup !== "all" && CNAE_GROUP_MAP.has(cnaeGroup));
  if (!qNorm && !qDigits && !hasGroup) {
    return null;
  }

  const targetGroups = new Set();
  const occTokens = new Set();
  const rawTokens = new Set(tokenizeKeywords(qNorm));
  const queryAllTokens = normalizeSearchText(cnaeQuery)
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((tok) => tok.length >= 3 && tok !== "independente");

  let hasArt18b = false;
  let hasIcms = false;
  let hasIss = false;
  let matchedCatalogCount = 0;

  if (hasGroup) {
    targetGroups.add(cnaeGroup);
  }
  if (qDigits.length >= 2 && CNAE_DIVISION_TO_GROUP.has(qDigits.slice(0, 2))) {
    targetGroups.add(CNAE_DIVISION_TO_GROUP.get(qDigits.slice(0, 2)));
  }

  const ocupacoes = Array.isArray(anexoCatalog?.ocupacoes) ? anexoCatalog.ocupacoes : [];
  if (ocupacoes.length > 0 && (qDigits.length >= 4 || queryAllTokens.length > 0)) {
    const hits = [];
    for (const item of ocupacoes) {
      const cnaeDigits = String(item?.cnae || "").replace(/\D/g, "");
      const occNorm = normalizeSearchText(`${item?.ocupacao || ""} ${item?.descricao_cnae || ""}`);
      let rank = 0;
      if (qDigits.length >= 4 && cnaeDigits === qDigits) {
        rank = 100;
      } else if (qDigits.length >= 4 && cnaeDigits.startsWith(qDigits)) {
        rank = 80;
      } else if (queryAllTokens.length > 0) {
        let count = 0;
        for (const tok of queryAllTokens) {
          if (occNorm.includes(tok)) count += 1;
        }
        if (count === queryAllTokens.length) rank = 60 + Math.min(20, count * 5);
        else if (count > 0 && queryAllTokens.length > 1) rank = 20 * count;
      }
      if (rank > 0) hits.push({ rank, item, cnaeDigits });
    }
    hits.sort((a, b) => b.rank - a.rank);
    for (const h of hits.slice(0, 12)) {
      matchedCatalogCount += 1;
      const div = h.cnaeDigits.slice(0, 2);
      if (CNAE_DIVISION_TO_GROUP.has(div)) {
        targetGroups.add(CNAE_DIVISION_TO_GROUP.get(div));
      }
      if (h.item?.art_18b_inss_20) hasArt18b = true;
      if (h.item?.icms) hasIcms = true;
      if (h.item?.iss) hasIss = true;
      for (const tok of tokenizeKeywords(`${h.item?.ocupacao || ""} ${h.item?.descricao_cnae || ""}`)) {
        occTokens.add(tok);
      }
    }
  }

  const sectorKeywords = new Set();
  for (const grpId of targetGroups) {
    const grp = CNAE_GROUP_MAP.get(grpId);
    if (grp) {
      for (const kw of grp.keywords) sectorKeywords.add(kw);
    }
  }

  return {
    active: true,
    query: String(cnaeQuery ?? "").trim(),
    group: hasGroup ? cnaeGroup : "all",
    targetGroups: [...targetGroups],
    occTokens: [...occTokens].slice(0, 18),
    rawTokens: [...rawTokens],
    sectorKeywords: [...sectorKeywords],
    matchedCatalogCount,
    hasArt18b,
    hasIcms,
    hasIss,
  };
}

export function scoreNoticeForCnae(notice, profile) {
  if (!profile || !profile.active) return null;
  const hay = normalizeSearchText(`${notice?.obj || ""} ${notice?.org || ""}`);
  const noticeGroups = classifyNoticeCnaeGroups(notice);
  const matchedGroups = profile.targetGroups.filter((g) => noticeGroups.includes(g));

  let score = 0;
  const matchedTerms = [];

  if (matchedGroups.length > 0) {
    score += 35;
  }

  const uniqueTokens = [...new Set([...profile.occTokens, ...profile.rawTokens])];
  let tokenPts = 0;
  for (const tok of uniqueTokens) {
    const stem = tok.length >= 6 ? tok.slice(0, 6) : tok;
    const pat = new RegExp(`\\b${escapeRegexLiteral(stem)}`);
    if (pat.test(hay)) {
      matchedTerms.push(tok);
      if (tokenPts < 45) tokenPts += 30;
    }
  }
  score += Math.min(45, tokenPts);

  let kwPts = 0;
  for (const kw of profile.sectorKeywords) {
    const escKw = escapeRegexLiteral(kw);
    const pat = EXACT_SHORT_SECTOR_KWS.has(kw)
      ? new RegExp(`\\b${escKw}\\b`)
      : new RegExp(`\\b${escKw}`);
    if (pat.test(hay)) {
      if (!matchedTerms.includes(kw)) matchedTerms.push(kw);
      if (kwPts < 30) kwPts += 15;
    }
  }
  score += Math.min(30, kwPts);

  if (matchedGroups.length === 0 && matchedTerms.length === 0) {
    return null;
  }

  const isArt18bNotice =
    notice?.obj_tipo === "servicos_art_18b" ||
    (Array.isArray(notice?.tags) && notice.tags.includes("art_18b"));
  if (profile.hasArt18b && isArt18bNotice) {
    score += 15;
  }
  const isGoods = notice?.obj_tipo === "bens_comuns";
  const isService =
    notice?.obj_tipo === "servicos_comuns" || notice?.obj_tipo === "servicos_art_18b";
  if ((profile.hasIcms && isGoods) || (profile.hasIss && isService)) {
    score += 10;
  }

  const capped = Math.min(100, score);
  if (capped <= 0) return null;
  const label =
    capped >= 60 ? "Alta aderência" : capped >= 30 ? "Boa aderência" : "Aderência parcial";
  return {
    score: capped,
    matchedTerms: matchedTerms.slice(0, 5),
    matchedGroups,
    label,
  };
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

  const profile =
    filters.cnaeProfile ||
    resolveCnaeProfile(
      filters.cnaeQuery || "",
      filters.anexoCatalog || null,
      filters.cnaeGroup || "all",
    );

  const filtered = [];
  for (const n of notices) {
    if (!isNoticeStillOpen(n, nowMs)) continue;
    if (modFilter !== "all" && n.mod !== modFilter) continue;
    const valNum = Number(n.val);
    if (hasMaxVal && (!Number.isFinite(valNum) || valNum > maxValNum)) continue;
    if (tagFilter !== "all" && !(Array.isArray(n.tags) && n.tags.includes(tagFilter))) {
      continue;
    }
    if (tokens.length > 0) {
      const hay = normalizeSearchText(
        `${n.mun || ""} ${n.org || ""} ${n.obj || ""} ${n.mod_label || ""}`,
      );
      let ok = true;
      for (const tok of tokens) {
        if (!hay.includes(tok)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    if (profile && profile.active) {
      const match = scoreNoticeForCnae(n, profile);
      if (!match && filters.onlyCnaeMatches !== false) continue;
      filtered.push(match ? { ...n, _cnaeMatch: match } : { ...n });
    } else {
      filtered.push(n);
    }
  }

  filtered.sort((a, b) => {
    if (sortBy === "cnae_match") {
      const diff = (b._cnaeMatch?.score ?? 0) - (a._cnaeMatch?.score ?? 0);
      if (diff !== 0) return diff;
    }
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
    valor_estimado_item_ou_contrato: String(
      notice?.val || currentInput?.valor_estimado_item_ou_contrato || "1",
    ),
    faturamento_acumulado_ano: String(currentInput?.faturamento_acumulado_ano ?? "0"),
    meses_atividade_no_ano: Number(currentInput?.meses_atividade_no_ano ?? 12),
    custo_execucao_estimado: String(currentInput?.custo_execucao_estimado ?? "0"),
    objeto_divisivel_bens: objTipo === "bens_comuns",
  };
}

export function mapNoticeToPrecoInput(notice, currentInput = {}) {
  const isBens = notice?.obj_tipo === "bens_comuns";
  let valC = 10000n;
  try {
    const parsed = toCents(String(notice?.val || "100.00"));
    if (parsed > 0n) valC = parsed;
  } catch {
    valC = 10000n;
  }
  const estCustoC = divHalfUpBigInt(valC * 60n, 100n);
  const custoUnitC = estCustoC >= 100n ? estCustoC : 100n;

  return {
    categoria_mei: isBens ? "comercio_industria" : "servicos",
    tipo_operacao: isBens ? "comercio_industria_icms" : "servicos_iss",
    tipo_cliente: "orgao_publico",
    custo_direto_unitario: centsToFixed(custoUnitC),
    custo_fixo_mensal_outros: String(currentInput?.custo_fixo_mensal_outros ?? "0.00"),
    volume_mensal_estimado: 1,
    taxa_meio_pagamento_pct: "0.00",
    taxa_marketplace_pct: "0.00",
    margem_lucro_desejada_pct: String(currentInput?.margem_lucro_desejada_pct ?? "25.00"),
    meses_atraso_dasn: 0,
    cliente_pf_solicitou_nf: false,
    cliente_pj_regime_regular_ibs_cbs: false,
  };
}

