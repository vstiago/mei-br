// @ts-check

/**
 * @typedef {object} MeiAppState
 * @property {Record<string, unknown> | null} paramsPayload
 * @property {Record<string, unknown> | null} anexoCatalog
 * @property {Record<string, unknown> | null} ncmCatalog
 * @property {string} viewMode
 * @property {string} activeTool
 * @property {string} activeProfile
 * @property {string} activeGroup
 * @property {Record<string, unknown> | null} lastResult
 * @property {ReturnType<typeof setTimeout> | null} searchTimer
 * @property {Map<string, unknown>} pinnedScenarios
 * @property {Record<string, unknown> | null} livroCaixaState
 * @property {Record<string, unknown> | null} pendingLivroCaixaShare
 * @property {unknown[] | null} xmlLoadedItems
 * @property {Map<string, unknown>} pncpUfCache
 * @property {Record<string, unknown> | null} pncpMeta
 * @property {boolean} pncpBootstrapped
 * @property {ReturnType<typeof setTimeout> | null} pncpQueryTimer
 * @property {number} pncpVisibleLimit
 * @property {string} pncpActiveNoticeId
 * @property {boolean} pncpWired
 * @property {boolean} lcWired
 * @property {number} runSeq
 */

export const TOOL_IDS = [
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
  "importacao-produtos",
  "exportacao-produtos",
];

/** @type {Record<string, string>} */
export const TOOL_TITLES = {
  cnae: "Buscador CNAE & Anexo XI (Art. 18-B)",
  desenquadramento: "Termômetro de Desenquadramento & MEI → ME",
  perdao: "Perdão de Dívidas MEI (LC 238/2026) & Anti-Golpe",
  funcionario: "Custo Real de 1 ou 2 Funcionários (Art. 18-C)",
  "preco-nfse": "Formação de Preço, NFS-e (CGSN 195/196) & MAED",
  "compras-publicas": "Vender para o Governo (Contrata+Brasil & PNCP)",
  "irpf-mei": "MEI no IRPF (Lucro Isento vs. Tributável & Lei 15.270)",
  "fator-r": "Otimizador Fator R (28%) & Pró-Labore para ME",
  "previdencia-mei": "Previdência do MEI, Carências & GPS 1910",
  "reforma-tributaria": "Reforma Tributária ME (IBS/CBS: DAS vs. Híbrido)",
  "exportacao-servicos": "Exportação de Serviços MEI & ME (USD/EUR & IOF 0%)",
  "conflitos-mei": "Conflitos do MEI (CLT, Seguro-Desemprego & Bolsa Família)",
  "credito-mei": "Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe)",
  "livro-caixa": "Livro-Caixa MEI & Relatório Mensal (Anexo X)",
  "guia-mei": "Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar & Baixar)",
  "segregacao-pgdas": "Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido)",
  "simples-vs-presumido": "Simples Nacional (Anexo IV) × Lucro Presumido",
  nanoempreendedor: "Nanoempreendedor (LC 214/2025) × MEI × ME (Virada 2027)",
  "retirada-socios-me": "Retirada Sócios ME (Pró-Labore × Lucros × Trava R$ 50k) & EI/SLU/LTDA",
  "parcelamento-dividas": "Parcelamento de Dívidas MEI/ME (PGFN vs. 60x) & Exclusão Simples",
  "unit-economics-difal": "Unit Economics por Canal (iFood, ML, Shopee, Maquininha) + DIFAL ICMS",
  "rescisao-equipe": "Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME",
  "calendario-obrigacoes": "Calendário Fiscal & Trabalhista Personalizado (.ics) — DET & NFS-e",
  "capital-de-giro-split": "Simulador de Capital de Giro (NCG) & Split Payment (LC 214/2025)",
  "validador-xml": "Validador Offline de XML (NFS-e Padrão Nacional & NF-e 2027)",
  "raio-x": "Raio-X Completo MEI/ME em 1 Tela (Top 3 Riscos + Top 3 Economias)",
  "importacao-produtos": "Importação de Produtos (RTS/DUIMP, NCM & 5 Regimes)",
  "exportacao-produtos": "Exportação de Produtos (Exporta Fácil / DU-E & 5 Regimes)",
};

/** @type {Record<string, string>} */
export const TOOL_SLUGS = {
  cnae: "cnae-mei",
  desenquadramento: "desenquadramento",
  perdao: "perdao-dividas",
  funcionario: "funcionario-mei",
  "preco-nfse": "preco-nota-fiscal",
  "compras-publicas": "vender-governo",
  "irpf-mei": "mei-irpf",
  "fator-r": "fator-r",
  "previdencia-mei": "previdencia-mei",
  "reforma-tributaria": "reforma-tributaria-me",
  "exportacao-servicos": "exportacao-servicos",
  "conflitos-mei": "conflitos-mei",
  "credito-mei": "credito-mei",
  "livro-caixa": "livro-caixa",
  "guia-mei": "guia-mei",
  "segregacao-pgdas": "segregacao-pgdas",
  "simples-vs-presumido": "simples-vs-presumido",
  nanoempreendedor: "nanoempreendedor-mei-me",
  "retirada-socios-me": "retirada-socios-me",
  "parcelamento-dividas": "parcelamento-dividas",
  "unit-economics-difal": "unit-economics-difal",
  "rescisao-equipe": "rescisao-equipe-mei-me",
  "calendario-obrigacoes": "calendario-obrigacoes",
  "capital-de-giro-split": "capital-de-giro-split",
  "validador-xml": "validador-xml",
  "raio-x": "raio-x",
  "importacao-produtos": "importacao-produtos",
  "exportacao-produtos": "exportacao-produtos",
};

/** @type {Record<string, string>} */
const SLUG_TO_TOOL_ID = Object.fromEntries(
  Object.entries(TOOL_SLUGS).map(([toolId, slug]) => [slug, toolId]),
);

/** @type {Record<string, string>} */
export const PNCP_TAG_LABELS = {
  contratamais: "Contrata+Brasil",
  excl_mei_2027: "Excl. MEI 2027",
  excl_me_epp: "Excl. ME/EPP",
  art_18b: "Art. 18-B (+20% INSS)",
  srp: "SRP",
};

/** @type {MeiAppState} */
export const appState = {
  paramsPayload: null,
  anexoCatalog: null,
  ncmCatalog: null,
  viewMode: "hub",
  activeTool: "cnae",
  activeProfile: "mei",
  activeGroup: "all",
  lastResult: null,
  searchTimer: null,
  pinnedScenarios: new Map(),
  livroCaixaState: null,
  pendingLivroCaixaShare: null,
  xmlLoadedItems: null,
  pncpUfCache: new Map(),
  pncpMeta: null,
  pncpBootstrapped: false,
  pncpQueryTimer: null,
  pncpVisibleLimit: 20,
  pncpActiveNoticeId: "",
  pncpWired: false,
  lcWired: false,
  runSeq: 0,
};

/**
 * @param {string | null | undefined} rawValue
 * @returns {string}
 */
export function getToolIdFromSlugOrId(rawValue) {
  const cleaned = String(rawValue || "")
    .trim()
    .replace(/^#/, "");
  if (!cleaned) return "";
  if (TOOL_IDS.includes(cleaned)) return cleaned;
  return SLUG_TO_TOOL_ID[cleaned] || "";
}

/** @returns {string} */
export function getInitialToolId() {
  return (
    document.body?.dataset?.initialTool ||
    (typeof window !== "undefined"
      ? /** @type {Window & { __MEI_BR_INITIAL_TOOL__?: string }} */ (window).__MEI_BR_INITIAL_TOOL__
      : "") ||
    ""
  );
}

/** @returns {string} */
export function getAssetPrefix() {
  return getInitialToolId() ? "../" : "./";
}

/** @returns {string} */
export function getRefDate() {
  const select = /** @type {HTMLSelectElement | null} */ (document.getElementById("ref-date-select"));
  return select?.value || "2027-01-15";
}
