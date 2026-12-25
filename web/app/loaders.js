// @ts-check
/**
 * Carregadores dinâmicos memoizados sob demanda para reduzir payload inicial de rede/JS.
 */

/** @typedef {Record<string, unknown>} DynamicModule */

/** @type {Map<string, Promise<unknown>>} */
const cache = new Map();

/**
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} loaderFn
 * @returns {Promise<T>}
 */
function memoize(key, loaderFn) {
  const existing = cache.get(key);
  if (existing) {
    return /** @type {Promise<T>} */ (existing);
  }
  const p = Promise.resolve()
    .then(loaderFn)
    .catch((err) => {
      cache.delete(key);
      throw err;
    });
  cache.set(key, p);
  return p;
}

/** @type {Record<string, () => Promise<DynamicModule>>} */
const ENGINE_LOADERS = {
  core: () => import("../engine/core.js"),
  "mei-core": () => import("../engine/mei-core.js"),
  "tributario-base": () => import("../engine/tributario-base.js"),
  "conflitos-credito-guia": () => import("../engine/conflitos-credito-guia.js"),
  "me-estrategia": () => import("../engine/me-estrategia.js"),
  operacional: () => import("../engine/operacional.js"),
  "validador-xml": () => import("../engine/validador-xml.js"),
  "raio-x": () => import("../engine/raio-x.js"),
  "comercio-exterior": () => import("../engine/comercio-exterior.js"),
  "livro-caixa": () => import("./livro-caixa-ui.js"),
};

/** @type {Record<string, () => Promise<DynamicModule>>} */
const RENDER_LOADERS = {
  "mei-core": () => import("./render-mei-core.js"),
  tributario: () => import("./render-tributario.js"),
  operacional: () => import("./render-operacional.js"),
  auditoria: () => import("./render-auditoria.js"),
};

/** @type {Record<string, readonly [string, string]>} */
const TOOL_SPECS = {
  cnae: ["core", "mei-core"],
  desenquadramento: ["mei-core", "mei-core"],
  perdao: ["mei-core", "mei-core"],
  funcionario: ["mei-core", "mei-core"],
  "preco-nfse": ["mei-core", "mei-core"],
  "compras-publicas": ["mei-core", "mei-core"],
  "irpf-mei": ["tributario-base", "tributario"],
  "fator-r": ["tributario-base", "tributario"],
  "previdencia-mei": ["tributario-base", "tributario"],
  "reforma-tributaria": ["tributario-base", "tributario"],
  "exportacao-servicos": ["tributario-base", "tributario"],
  "segregacao-pgdas": ["me-estrategia", "tributario"],
  "simples-vs-presumido": ["me-estrategia", "tributario"],
  nanoempreendedor: ["me-estrategia", "tributario"],
  "retirada-socios-me": ["me-estrategia", "tributario"],
  "parcelamento-dividas": ["me-estrategia", "tributario"],
  "conflitos-mei": ["conflitos-credito-guia", "operacional"],
  "credito-mei": ["conflitos-credito-guia", "operacional"],
  "guia-mei": ["conflitos-credito-guia", "operacional"],
  "livro-caixa": ["livro-caixa", "operacional"],
  "unit-economics-difal": ["operacional", "operacional"],
  "rescisao-equipe": ["operacional", "operacional"],
  "calendario-obrigacoes": ["operacional", "operacional"],
  "capital-de-giro-split": ["operacional", "operacional"],
  "validador-xml": ["validador-xml", "auditoria"],
  "raio-x": ["raio-x", "auditoria"],
  "importacao-produtos": ["comercio-exterior", "operacional"],
  "exportacao-produtos": ["comercio-exterior", "operacional"],
};

/**
 * @param {string} toolId
 * @returns {boolean}
 */
export function needsAnexoCatalog(toolId) {
  return toolId === "cnae" || toolId === "exportacao-servicos" || toolId === "raio-x";
}

/**
 * @param {string} toolId
 * @returns {boolean}
 */
export function needsNcmCatalog(toolId) {
  return toolId === "importacao-produtos" || toolId === "exportacao-produtos";
}

/**
 * @param {string} [assetPrefix]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function loadAnexoCatalog(assetPrefix = "./") {
  return memoize(`anexo:${assetPrefix}`, async () => {
    const resp = await fetch(`${assetPrefix}data/anexo_xi.json`);
    if (!resp.ok) {
      throw new Error(`Falha ao carregar Anexo XI (${resp.status}).`);
    }
    return /** @type {Promise<Record<string, unknown>>} */ (resp.json());
  });
}

/**
 * @param {string} [assetPrefix]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function loadNcmCatalog(assetPrefix = "./") {
  return memoize(`ncm:${assetPrefix}`, async () => {
    const resp = await fetch(`${assetPrefix}data/ncm_comex.json`);
    if (!resp.ok) {
      throw new Error(`Falha ao carregar tabela NCM (${resp.status}).`);
    }
    return /** @type {Promise<Record<string, unknown>>} */ (resp.json());
  });
}

/**
 * @param {string} toolId
 * @returns {Promise<{ engine: DynamicModule, render: DynamicModule }>}
 */
export async function loadToolBundle(toolId) {
  const pair = TOOL_SPECS[toolId];
  if (!pair) {
    throw new Error(`Ferramenta desconhecida: '${toolId}'.`);
  }
  const [engineKey, renderKey] = pair;
  const [engine, render] = await Promise.all([
    memoize(`engine:${engineKey}`, ENGINE_LOADERS[engineKey]),
    memoize(`render:${renderKey}`, RENDER_LOADERS[renderKey]),
  ]);
  return { engine, render };
}

/** @returns {Promise<DynamicModule>} */
export function loadLivroCaixaUi() {
  return memoize("ui:livro-caixa", () => import("./livro-caixa-ui.js"));
}

/** @returns {Promise<DynamicModule>} */
export function loadPncpUi() {
  return memoize("ui:pncp", () => import("./pncp-ui.js"));
}

/** @returns {Promise<DynamicModule>} */
export function loadXmlSanitizer() {
  return memoize("mod:xml-sanitizer", () => import("../xml-sanitizer.js"));
}

/** @returns {Promise<DynamicModule>} */
export function loadReportTools() {
  return memoize("mod:report-tools", () => import("../report-tools.js"));
}

/** @returns {boolean} */
export function isReportToolsLoaded() {
  return cache.has("mod:report-tools");
}

/** @returns {Promise<DynamicModule>} */
export function loadWebMcp() {
  return memoize("mod:webmcp", () => import("../webmcp.js"));
}
