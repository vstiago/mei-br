// @ts-check
/**
 * Estado compartilhado de sessão entre calculadoras do `mei-br` (apenas em memória/sessionStorage, sem envio a servidores).
 */

import { createSharedStateStore } from "./vendor/ecobr/shared-state-core.js";

/**
 * @typedef {object} MeiSharedFieldLink
 * @property {"money" | "int" | "bool" | "uf" | "text"} type
 * @property {string} label
 * @property {readonly string[]} controls
 */

/**
 * @typedef {object} MeiSharedControlLike
 * @property {string} [id]
 * @property {string} [type]
 * @property {boolean} [checked]
 * @property {string} [value]
 */

/**
 * @typedef {object} MeiApplyOptions
 * @property {string} [sourceControlId]
 */

/** @type {Readonly<Record<string, MeiSharedFieldLink>>} */
export const MEI_SHARED_FIELD_LINKS = Object.freeze({
  faturamento_anual: {
    type: "money",
    label: "Faturamento anual",
    controls: [
      "desenq-faturamento",
      "irpf-receita",
      "cred-faturamento",
      "nano-receita",
      "rx-fat-12m",
    ],
  },
  faturamento_mensal: {
    type: "money",
    label: "Faturamento mensal",
    controls: [
      "func-fat",
      "fatorr-fat",
      "reforma-fat",
      "sp-fat",
      "ret-fat",
      "parc-faturamento",
      "re-faturamento",
      "cg-faturamento",
    ],
  },
  rbt12: {
    type: "money",
    label: "RBT12 (12 meses)",
    controls: [
      "fatorr-rbt12",
      "reforma-rbt12",
      "exp-rbt12",
      "seg-rbt12",
      "sp-rbt12",
      "ret-rbt12",
    ],
  },
  folha_mensal_emp: {
    type: "money",
    label: "Folha mensal CLT",
    controls: ["fatorr-emp", "sp-folha-emp", "ret-folha-emp", "rx-folha-emp"],
  },
  pro_labore_mensal: {
    type: "money",
    label: "Pró-labore mensal",
    controls: [
      "sp-pro-labore",
      "ret-pro-labore",
      "re-pro-labore",
      "rx-pro-labore",
      "exp-prolabore",
      "fatorr-prolabore-base",
    ],
  },
  dependentes: {
    type: "int",
    label: "Dependentes IRPF",
    controls: ["irpf-deps", "fatorr-deps", "nano-deps", "ret-deps", "rx-dependentes"],
  },
  salario_clt_mensal: {
    type: "money",
    label: "Salário CLT mensal",
    controls: ["conf-salario-clt", "prev-sal-ext", "rx-salario-clt"],
  },
  contribuicoes_inss_meses: {
    type: "int",
    label: "Contribuições INSS",
    controls: ["prev-contrib", "rx-contrib-inss"],
  },
  meses_sem_inss: {
    type: "int",
    label: "Meses sem INSS",
    controls: ["prev-sem-contrib", "rx-meses-sem-inss"],
  },
  compras_anuais: {
    type: "money",
    label: "Compras anuais",
    controls: ["desenq-compras", "rx-compras"],
  },
  despesas_anuais: {
    type: "money",
    label: "Despesas anuais",
    controls: ["desenq-despesas", "irpf-despesas", "nano-despesas", "rx-despesas"],
  },
});

export const sharedStateStore = createSharedStateStore({
  storageKey: "mei_br_shared_v1",
  fieldLinks: MEI_SHARED_FIELD_LINKS,
});

/**
 * @param {Document | null | undefined} doc
 * @param {MeiApplyOptions} [options]
 * @returns {string[]}
 */
export function applySharedMeiProfile(doc, options = {}) {
  return sharedStateStore.applyToDocument(doc, options);
}

/**
 * @param {MeiSharedControlLike | null | undefined} control
 * @param {Document | null} [doc]
 * @returns {string[]}
 */
export function syncMeiControlToShared(control, doc = null) {
  if (!control || !control.id) return [];
  if (!sharedStateStore.findKeyForControl(control.id)) return [];
  sharedStateStore.markEdited(control.id);
  const raw =
    String(control.type || "").toLowerCase() === "checkbox" ? Boolean(control.checked) : control.value;
  const captured = sharedStateStore.capture(control.id, raw);
  if (!captured || !doc) return [];
  return sharedStateStore.applyToDocument(doc, { sourceControlId: control.id });
}

/** @returns {void} */
export function clearSharedMeiProfile() {
  sharedStateStore.clear();
}
