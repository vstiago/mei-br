// @ts-check
/**
 * Motor determinístico, zero-PII e em aritmética exata de centavos (BigInt) do `mei-br`.
 * Espelha campo a campo e centavo a centavo o motor Python (`Decimal` + `ROUND_HALF_UP`).
 */

/** @typedef {string | number | bigint | null | undefined} DecimalInput */
/** @typedef {{ sign: bigint, intVal: bigint, scale: number }} DecimalParts */
/** @typedef {{ version: string, effective_from: string, provisional?: boolean }} MeiParamMeta */
/** @typedef {{ limite: DecimalInput, aliquota?: DecimalInput, deducao?: DecimalInput, [key: string]: unknown }} SimplesBracket */
/**
 * @typedef {object} MeiParamsVersion
 * @property {MeiParamMeta} meta
 * @property {{ valor: DecimalInput }} salario_minimo
 * @property {{
 *   inss_aliquota_geral: DecimalInput,
 *   inss_aliquota_caminhoneiro: DecimalInput,
 *   icms_fixo: DecimalInput,
 *   iss_fixo: DecimalInput,
 *   limite_anual_geral: DecimalInput,
 *   limite_anual_caminhoneiro: DecimalInput,
 *   das_excesso_geral_sem_icms_iss: DecimalInput,
 *   das_excesso_geral_icms: DecimalInput,
 *   das_excesso_geral_iss: DecimalInput,
 *   das_excesso_caminhoneiro_icms: DecimalInput,
 *   das_excesso_caminhoneiro_iss: DecimalInput,
 * }} mei
 * @property {{
 *   anexo_1_faixas: SimplesBracket[],
 *   anexo_2_faixas: SimplesBracket[],
 *   anexo_3_faixas: SimplesBracket[],
 *   anexo_4_faixas: SimplesBracket[],
 *   anexo_5_faixas: SimplesBracket[],
 * }} simples_nacional
 */
/** @typedef {{ versions: MeiParamsVersion[] }} MeiParamsPayload */
/**
 * @typedef {object} CnaeOcupacao
 * @property {string} ocupacao
 * @property {string} cnae
 * @property {string} descricao_cnae
 * @property {string} tabela
 * @property {boolean} [iss]
 * @property {boolean} [icms]
 * @property {boolean} [art_18b_inss_20]
 * @property {string} [simples_anexo_referencia]
 * @property {string} [alvara_atencao]
 */
/**
 * @typedef {object} CnaeVedada
 * @property {string} termo
 * @property {string} motivo_vedacao
 * @property {string} alternativa_legal
 * @property {readonly string[]} [aliases]
 */
/**
 * @typedef {object} AnexoCatalog
 * @property {number} total_ocupacoes
 * @property {readonly CnaeOcupacao[]} ocupacoes
 * @property {readonly CnaeVedada[]} [ocupacoes_vedadas]
 */
/**
 * @typedef {object} CnaeSearchInput
 * @property {string} [consulta]
 * @property {number | string} [limite_resultados]
 */
/**
 * @typedef {object} CnaeResultItem
 * @property {string} ocupacao
 * @property {string} cnae
 * @property {string} descricao_cnae
 * @property {string} tabela
 * @property {boolean} iss
 * @property {boolean} icms
 * @property {boolean} art_18b_inss_20
 * @property {string | undefined} simples_anexo_referencia
 * @property {string | undefined} alvara_atencao
 * @property {string} das_mensal_estimado
 * @property {string} das_inss
 * @property {string} das_icms
 * @property {string} das_iss
 * @property {string} teto_anual_aplicavel
 * @property {number} relevancia_score
 */
/**
 * @typedef {object} CnaeVedadaResultItem
 * @property {string} termo
 * @property {string} motivo_vedacao
 * @property {string} alternativa_legal
 * @property {number} relevancia_score
 */
/**
 * @typedef {object} LegalCitation
 * @property {string} norma
 * @property {string} dispositivo
 * @property {string} url_oficial
 * @property {string} resumo
 */
/**
 * @typedef {object} CnaeEvaluationResult
 * @property {string} versao_tabela
 * @property {boolean} provisorio
 * @property {string} consulta
 * @property {number} total_catalogo_oficial
 * @property {number} total_encontrados
 * @property {CnaeResultItem[]} resultados
 * @property {CnaeVedadaResultItem[]} vedadas_relacionadas
 * @property {boolean} provavel_vedado
 * @property {string[]} alertas
 * @property {LegalCitation[]} fundamento_legal
 * @property {string} aviso_legal
 */
/**
 * @typedef {object} CanalVendaSpec
 * @property {string} codigo
 * @property {string | null} rotulo
 * @property {string} comissao_pct
 * @property {string} taxa_fixa_por_item
 * @property {string} frete_subsidiado_unitario
 * @property {string} cupom_desconto_pct
 * @property {string} taxa_antecipacao_pct
 */
/** @typedef {"sem_icms_iss" | "comercio_industria" | "servicos" | "comercio_e_servicos" | "caminhoneiro_icms" | "caminhoneiro_iss" | "caminhoneiro_ambos"} MeiCategoria */
/** @typedef {"anexo_1" | "anexo_2" | "anexo_3" | "anexo_4" | "anexo_5"} SimplesAnexoKey */

export const AVISO_LEGAL_MEI =
  "Resultado informativo baseado exclusivamente na legislação federal vigente aplicável ao MEI " +
  "e à Microempresa (LC nº 123/2006, LC nº 238/2026, Lei nº 14.133/2021, Resoluções CGSN nº " +
  "140/2018, 182/2025, 190/2026, 195/2026, 196/2026 e 198/2026 e Portaria Conjunta RFB/PGFN " +
  "nº 740/2026) e nos dados anônimos informados. Regras estaduais/municipais (alvará, " +
  "vigilância sanitária, ICMS/ST, ISS local), acordos/convenções coletivas (piso sindical) e " +
  "situações cadastrais concretas devem ser confirmadas nos portais oficiais (Portal do " +
  "Empreendedor, Receita Federal/PGMEI, PGFN Regularize, eSocial, Sebrae ou PNCP). Não " +
  "constitui parecer contábil nem jurídico.";

/**
 * @param {DecimalInput} raw
 * @returns {DecimalParts}
 */
export function parseDecimalParts(raw) {
  const str = String(raw ?? "0").trim().replace(",", ".");
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(str);
  if (!m) {
    throw new Error(`Número decimal inválido: '${raw}'`);
  }
  const sign = m[1] === "-" ? -1n : 1n;
  const intPart = m[2];
  const fracPart = m[3] ?? "";
  return {
    sign,
    intVal: BigInt(intPart + fracPart),
    scale: fracPart.length,
  };
}

/**
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {bigint}
 */
export function divHalfUpBigInt(numerator, denominator) {
  if (denominator <= 0n) {
    throw new Error("Divisor deve ser positivo.");
  }
  if (numerator === 0n) {
    return 0n;
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const q = absNum / denominator;
  const r = absNum % denominator;
  const rounded = r * 2n >= denominator ? q + 1n : q;
  return negative ? -rounded : rounded;
}

/**
 * @param {DecimalInput} raw
 * @returns {bigint}
 */
export function toCents(raw) {
  if (typeof raw === "bigint") {
    return raw;
  }
  const { sign, intVal, scale } = parseDecimalParts(raw);
  if (scale === 2) {
    return sign * intVal;
  }
  if (scale < 2) {
    return sign * intVal * 10n ** BigInt(2 - scale);
  }
  const denom = 10n ** BigInt(scale - 2);
  return sign * divHalfUpBigInt(intVal, denom);
}

/**
 * @param {bigint} cents
 * @param {DecimalInput} rawDecimal
 * @returns {bigint}
 */
export function mulScaledHalfUp(cents, rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  const denom = 10n ** BigInt(scale);
  return divHalfUpBigInt(cents * sign * intVal, denom);
}

/**
 * @param {bigint} cents
 * @returns {string}
 */
export function centsToFixed(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const intPart = abs / 100n;
  const fracPart = abs % 100n;
  const fracStr = String(fracPart).padStart(2, "0");
  return `${negative ? "-" : ""}${intPart}.${fracStr}`;
}

/**
 * @param {bigint} cents
 * @returns {string}
 */
export function formatBrlFromCents(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const intStr = String(abs / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fracStr = String(abs % 100n).padStart(2, "0");
  return `${negative ? "-" : ""}R$ ${intStr},${fracStr}`;
}

/**
 * @param {unknown} val
 * @param {number} fallback
 * @param {number} minVal
 * @param {number} maxVal
 * @returns {number}
 */
export function clampInt(val, fallback, minVal, maxVal) {
  if (val === undefined || val === null || val === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(val), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(minVal, Math.min(maxVal, parsed));
}

/**
 * @param {DecimalInput} val
 * @param {string} [fallbackStr]
 * @returns {bigint}
 */
export function normalizeNonNegCents(val, fallbackStr = "0.00") {
  if (val === undefined || val === null || val === "") {
    return toCents(fallbackStr);
  }
  const c = toCents(val);
  return c < 0n ? 0n : c;
}

/** @returns {string} */
function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * @param {string | null | undefined} referenceDate
 * @returns {string}
 */
export function resolveRefIso(referenceDate) {
  if (!referenceDate) {
    return todayIso();
  }
  const s = String(referenceDate).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`Data de referência inválida: '${referenceDate}'.`);
  }
  return s;
}

/**
 * @param {MeiParamsPayload} paramsPayload
 * @param {string | null} [referenceDate]
 * @returns {MeiParamsVersion}
 */
export function selectParams(paramsPayload, referenceDate = null) {
  const refIso = resolveRefIso(referenceDate);
  const versions = [...(paramsPayload?.versions ?? [])].sort((a, b) =>
    a.meta.effective_from < b.meta.effective_from ? -1 : a.meta.effective_from > b.meta.effective_from ? 1 : 0,
  );
  if (versions.length === 0) {
    throw new Error("Nenhuma versão de parâmetros carregada.");
  }
  let selected = versions[0];
  for (const cand of versions) {
    if (cand.meta.effective_from <= refIso) {
      selected = cand;
    }
  }
  return selected;
}

/**
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeSearchText(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * @param {string} qNorm
 * @param {string} qCompact
 * @param {readonly string[]} qTokens
 * @param {string} ocupacao
 * @param {string} cnae
 * @param {string} descricaoCnae
 * @returns {number}
 */
function scorePermitted(qNorm, qCompact, qTokens, ocupacao, cnae, descricaoCnae) {
  const cnaeCompact = normalizeSearchText(cnae).replace(/\s+/g, "");
  if (qCompact.length >= 4 && qCompact === cnaeCompact) {
    return 1000;
  }
  if (qCompact.length >= 4 && cnaeCompact.startsWith(qCompact)) {
    return 850;
  }
  const occNorm = normalizeSearchText(ocupacao);
  const descNorm = normalizeSearchText(descricaoCnae);
  const combinedNorm = `${occNorm} ${descNorm}`;

  if (qNorm === occNorm) return 800;
  if (occNorm.startsWith(qNorm)) return 600;
  if (occNorm.includes(qNorm)) return 450;
  if (descNorm.includes(qNorm)) return 350;
  if (qTokens.length === 0) return 0;

  let matched = 0;
  for (const tok of qTokens) {
    if (combinedNorm.includes(tok)) {
      matched += 1;
    }
  }
  if (matched === qTokens.length) {
    return 300 + Math.min(50, matched * 10);
  }
  if (matched >= 1) {
    return 100 * matched;
  }
  return 0;
}

/**
 * @param {string} qNorm
 * @param {readonly string[]} qTokens
 * @param {string} termo
 * @param {readonly string[]} aliases
 * @returns {number}
 */
function scoreVedada(qNorm, qTokens, termo, aliases) {
  const termNorm = normalizeSearchText(termo);
  const aliasNorms = aliases.map((a) => normalizeSearchText(a));
  if (qNorm === termNorm || aliasNorms.includes(qNorm)) {
    return 900;
  }
  for (const cand of [termNorm, ...aliasNorms]) {
    if (cand && (cand.includes(qNorm) || qNorm.includes(cand))) {
      return 650;
    }
  }
  const combined = `${termNorm} ${aliasNorms.join(" ")}`;
  let matched = 0;
  for (const tok of qTokens) {
    if (combined.includes(tok)) {
      matched += 1;
    }
  }
  if (qTokens.length > 0 && matched === qTokens.length) {
    return 300 * matched;
  }
  if (matched >= 1) {
    return 100 * matched;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Ferramenta 1: Buscador CNAE & Anexo XI
// ---------------------------------------------------------------------------
/**
 * @param {CnaeSearchInput | null | undefined} input
 * @param {MeiParamsPayload} paramsPayload
 * @param {AnexoCatalog} catalog
 * @param {string | null} [referenceDate]
 * @returns {CnaeEvaluationResult}
 */
export function evaluateCnaeMei(input, paramsPayload, catalog, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const consulta = String(input?.consulta ?? "").trim();
  const limiteResultados = clampInt(input?.limite_resultados, 10, 1, 50);

  const qNorm = normalizeSearchText(consulta);
  const qCompact = qNorm.replace(/\s+/g, "");
  const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

  const smCents = toCents(params.salario_minimo.valor);
  const inssGeralCents = mulScaledHalfUp(smCents, params.mei.inss_aliquota_geral);
  const inssCamCents = mulScaledHalfUp(smCents, params.mei.inss_aliquota_caminhoneiro);
  const icmsFixoCents = toCents(params.mei.icms_fixo);
  const issFixoCents = toCents(params.mei.iss_fixo);
  const tetoGeral = centsToFixed(toCents(params.mei.limite_anual_geral));
  const tetoCam = centsToFixed(toCents(params.mei.limite_anual_caminhoneiro));

  /** @type {Array<{ score: number, item: CnaeResultItem }>} */
  const scoredRows = [];
  if (qNorm) {
    for (const row of catalog.ocupacoes) {
      const score = scorePermitted(
        qNorm,
        qCompact,
        qTokens,
        row.ocupacao,
        row.cnae,
        row.descricao_cnae,
      );
      if (score <= 0) continue;
      const isCam = row.tabela === "tabela_b";
      const dasInss = isCam ? inssCamCents : inssGeralCents;
      const dasIcms = row.icms ? icmsFixoCents : 0n;
      const dasIss = row.iss ? issFixoCents : 0n;
      const dasTotal = dasInss + dasIcms + dasIss;
      scoredRows.push({
        score,
        item: {
          ocupacao: row.ocupacao,
          cnae: row.cnae,
          descricao_cnae: row.descricao_cnae,
          tabela: row.tabela,
          iss: Boolean(row.iss),
          icms: Boolean(row.icms),
          art_18b_inss_20: Boolean(row.art_18b_inss_20),
          simples_anexo_referencia: row.simples_anexo_referencia,
          alvara_atencao: row.alvara_atencao,
          das_mensal_estimado: centsToFixed(dasTotal),
          das_inss: centsToFixed(dasInss),
          das_icms: centsToFixed(dasIcms),
          das_iss: centsToFixed(dasIss),
          teto_anual_aplicavel: isCam ? tetoCam : tetoGeral,
          relevancia_score: score,
        },
      });
    }
  }

  scoredRows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.item.tabela !== b.item.tabela) return a.item.tabela < b.item.tabela ? -1 : 1;
    if (a.item.ocupacao !== b.item.ocupacao) return a.item.ocupacao < b.item.ocupacao ? -1 : 1;
    return a.item.cnae < b.item.cnae ? -1 : a.item.cnae > b.item.cnae ? 1 : 0;
  });

  const topResultados = scoredRows.slice(0, limiteResultados).map((pair) => pair.item);

  /** @type {Array<{ score: number, item: CnaeVedadaResultItem }>} */
  const scoredVedadas = [];
  if (qNorm) {
    for (const v of catalog.ocupacoes_vedadas ?? []) {
      const sv = scoreVedada(qNorm, qTokens, v.termo, v.aliases ?? []);
      if (sv >= 100) {
        scoredVedadas.push({
          score: sv,
          item: {
            termo: v.termo,
            motivo_vedacao: v.motivo_vedacao,
            alternativa_legal: v.alternativa_legal,
            relevancia_score: sv,
          },
        });
      }
    }
  }
  scoredVedadas.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.termo < b.item.termo ? -1 : a.item.termo > b.item.termo ? 1 : 0;
  });
  const topVedadas = scoredVedadas.slice(0, 3).map((pair) => pair.item);

  const topPermScore = scoredRows.length > 0 ? scoredRows[0].score : 0;
  const topVedScore = scoredVedadas.length > 0 ? scoredVedadas[0].score : 0;
  const provavelVedado = topVedadas.length > 0 && (topResultados.length === 0 || topVedScore > topPermScore);

  /** @type {string[]} */
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela normativa provisória (${params.meta.version}): salário mínimo e teto projetados aguardam confirmação oficial anual/orçamentária.`,
    );
  }
  if (provavelVedado) {
    alertas.push(
      `Atenção: '${topVedadas[0].termo}' é atividade vedada ao MEI. Avalie abertura como Microempresa (SLU/LTDA) no Simples Nacional antes de emitir notas com CNAE incompatível.`,
    );
  }
  if (topResultados.length > 0) {
    const dest = topResultados[0];
    if (dest.tabela === "tabela_b") {
      alertas.push(
        `MEI Caminhoneiro (Tabela B): teto de ${formatBrlFromCents(toCents(dest.teto_anual_aplicavel))} e INSS de 12% sobre o salário mínimo exigem exercício exclusivo de ocupações da Tabela B (Res. CGSN nº 140/2018, art. 100, § 1º-A).`,
      );
    }
    if (dest.art_18b_inss_20) {
      alertas.push(
        "Alerta art. 18-B da LC nº 123/2006: na contratação por pessoa jurídica ou órgão público para hidráulica, eletricidade, pintura, alvenaria, carpintaria ou manutenção de veículos, o contratante deve recolher 20% de INSS patronal sobre o serviço prestado (e compara o preço acrescido de 20% em licitações).",
      );
    }
    if (dest.alvara_atencao === "verificar_vigilancia_bombeiros") {
      alertas.push(
        "Atenção a licenciamento local: atividade com possível exigência de Vigilância Sanitária, Corpo de Bombeiros ou zoneamento municipal (verifique a consulta de viabilidade da prefeitura mesmo havendo dispensa de alvará de baixo risco).",
      );
    }
  } else if (topVedadas.length === 0) {
    alertas.push(
      "Nenhuma ocupação oficial correspondente encontrada para a busca informada. Tente termos genéricos (ex.: 'eletricista', 'cabeleireiro', 'artesão', 'comércio') ou o código CNAE no formato 4321-5/00.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    consulta,
    total_catalogo_oficial: catalog.total_ocupacoes,
    total_encontrados: scoredRows.length,
    resultados: topResultados,
    vedadas_relacionadas: topVedadas,
    provavel_vedado: provavelVedado,
    alertas,
    fundamento_legal: [
      {
        norma: "Resolução CGSN nº 140/2018 (redação Res. CGSN nº 182/2025)",
        dispositivo: "Arts. 100, 101 e Anexo XI (Tabelas A e B)",
        url_oficial: "https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/anexo_xi.pdf",
        resumo: "Rol taxativo das 471 ocupações permitidas ao MEI e alíquotas ISS/ICMS.",
      },
      {
        norma: "Lei Complementar nº 123/2006",
        dispositivo: "Art. 18-A, Art. 18-B e Art. 18-F",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo: "Regime SIMEI, contribuição patronal do contratante (20%) e MEI Caminhoneiro.",
      },
      {
        norma: "Resolução CGSIM nº 51/2019 (redação CGSIM nº 59/2020)",
        dispositivo: "Art. 2º e Anexo I",
        url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
        resumo: "Dispensa de alvará e licença de funcionamento para atividades de baixo risco.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Auxiliares compartilhados: DAS mensal MEI
// ---------------------------------------------------------------------------
/**
 * @param {MeiCategoria | string} categoria
 * @param {MeiParamsVersion} params
 * @returns {bigint}
 */
export function computeMeiMonthlyDasCents(categoria, params) {
  const isCam = String(categoria).startsWith("caminhoneiro_");
  const smCents = toCents(params.salario_minimo.valor);
  const inssRate = isCam ? params.mei.inss_aliquota_caminhoneiro : params.mei.inss_aliquota_geral;
  const inssCents = mulScaledHalfUp(smCents, inssRate);
  const hasIcms = new Set([
    "comercio_industria",
    "comercio_e_servicos",
    "caminhoneiro_icms",
    "caminhoneiro_ambos",
  ]).has(categoria);
  const hasIss = new Set([
    "servicos",
    "comercio_e_servicos",
    "caminhoneiro_iss",
    "caminhoneiro_ambos",
  ]).has(categoria);
  const icms = hasIcms ? toCents(params.mei.icms_fixo) : 0n;
  const iss = hasIss ? toCents(params.mei.iss_fixo) : 0n;
  return inssCents + icms + iss;
}

/**
 * @param {MeiCategoria | string} categoria
 * @param {MeiParamsVersion} params
 * @returns {string}
 */
export function computeMeiMonthlyDas(categoria, params) {
  return centsToFixed(computeMeiMonthlyDasCents(categoria, params));
}

/**
 * @param {bigint} rbt12Cents
 * @param {SimplesAnexoKey} anexo
 * @param {MeiParamsVersion} params
 * @returns {SimplesBracket}
 */
export function selectSimplesBracket(rbt12Cents, anexo, params) {
  const sn = params.simples_nacional;
  const map = {
    anexo_1: sn.anexo_1_faixas,
    anexo_2: sn.anexo_2_faixas,
    anexo_3: sn.anexo_3_faixas,
    anexo_4: sn.anexo_4_faixas,
    anexo_5: sn.anexo_5_faixas,
  };
  const brackets = map[anexo];
  for (const fx of brackets) {
    if (rbt12Cents <= toCents(fx.limite)) {
      return fx;
    }
  }
  return brackets[brackets.length - 1];
}

/**
 * @param {bigint} excedenteCents
 * @param {MeiCategoria | string} categoria
 * @param {MeiParamsVersion} params
 * @returns {bigint}
 */
export function computeDasExcessoCents(excedenteCents, categoria, params) {
  if (excedenteCents <= 0n) return 0n;
  const mei = params.mei;
  if (categoria === "sem_icms_iss") {
    return mulScaledHalfUp(excedenteCents, mei.das_excesso_geral_sem_icms_iss);
  }
  if (categoria === "comercio_industria") {
    return mulScaledHalfUp(excedenteCents, mei.das_excesso_geral_icms);
  }
  if (categoria === "servicos") {
    return mulScaledHalfUp(excedenteCents, mei.das_excesso_geral_iss);
  }
  if (categoria === "comercio_e_servicos") {
    const half = divHalfUpBigInt(excedenteCents, 2n);
    const rem = excedenteCents - half;
    const pIcms = mulScaledHalfUp(half, mei.das_excesso_geral_icms);
    const pIss = mulScaledHalfUp(rem, mei.das_excesso_geral_iss);
    return pIcms + pIss;
  }
  if (categoria === "caminhoneiro_icms") {
    return mulScaledHalfUp(excedenteCents, mei.das_excesso_caminhoneiro_icms);
  }
  if (categoria === "caminhoneiro_iss") {
    return mulScaledHalfUp(excedenteCents, mei.das_excesso_caminhoneiro_iss);
  }
  const half = divHalfUpBigInt(excedenteCents, 2n);
  const rem = excedenteCents - half;
  const pIcms = mulScaledHalfUp(half, mei.das_excesso_caminhoneiro_icms);
  const pIss = mulScaledHalfUp(rem, mei.das_excesso_caminhoneiro_iss);
  return pIcms + pIss;
}

/**
 * @param {bigint} capCents
 * @param {bigint} paceCents
 * @param {number} maxMonths
 * @returns {number | null}
 */
export function firstExceedMonth(capCents, paceCents, maxMonths) {
  if (paceCents <= 0n) return null;
  const months = Number(capCents / paceCents) + 1;
  return months <= maxMonths ? months : null;
}


/** @type {CanalVendaSpec[]} */
export const DEFAULT_CANAIS_VENDA = [
  {
    codigo: "pix_balcao",
    rotulo: null,
    comissao_pct: "0.00",
    taxa_fixa_por_item: "0.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "0.00",
  },
  {
    codigo: "maquininha_debito",
    rotulo: null,
    comissao_pct: "1.49",
    taxa_fixa_por_item: "0.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "0.00",
  },
  {
    codigo: "maquininha_credito_antecipado",
    rotulo: null,
    comissao_pct: "3.49",
    taxa_fixa_por_item: "0.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "4.50",
  },
  {
    codigo: "ifood",
    rotulo: null,
    comissao_pct: "26.20",
    taxa_fixa_por_item: "0.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "1.59",
  },
  {
    codigo: "shopee",
    rotulo: null,
    comissao_pct: "20.00",
    taxa_fixa_por_item: "4.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "0.00",
  },
  {
    codigo: "mercado_livre",
    rotulo: null,
    comissao_pct: "14.00",
    taxa_fixa_por_item: "6.00",
    frete_subsidiado_unitario: "0.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "0.00",
  },
  {
    codigo: "amazon",
    rotulo: null,
    comissao_pct: "15.00",
    taxa_fixa_por_item: "0.00",
    frete_subsidiado_unitario: "12.00",
    cupom_desconto_pct: "0.00",
    taxa_antecipacao_pct: "0.00",
  },
];
