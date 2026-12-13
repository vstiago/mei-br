/**
 * Motor determinístico, zero-PII e em aritmética exata de centavos (BigInt) do `mei-br`.
 * Espelha campo a campo e centavo a centavo o motor Python (`Decimal` + `ROUND_HALF_UP`).
 */

export const AVISO_LEGAL_MEI =
  "Resultado informativo baseado exclusivamente na legislação federal vigente aplicável ao MEI " +
  "e à Microempresa (LC nº 123/2006, LC nº 238/2026, Lei nº 14.133/2021, Resoluções CGSN nº " +
  "140/2018, 182/2025, 190/2026, 195/2026, 196/2026 e 198/2026 e Portaria Conjunta RFB/PGFN " +
  "nº 740/2026) e nos dados anônimos informados. Regras estaduais/municipais (alvará, " +
  "vigilância sanitária, ICMS/ST, ISS local), acordos/convenções coletivas (piso sindical) e " +
  "situações cadastrais concretas devem ser confirmadas nos portais oficiais (Portal do " +
  "Empreendedor, Receita Federal/PGMEI, PGFN Regularize, eSocial, Sebrae ou PNCP). Não " +
  "constitui parecer contábil nem jurídico.";

function parseDecimalParts(raw) {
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

export function mulScaledHalfUp(cents, rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  const denom = 10n ** BigInt(scale);
  return divHalfUpBigInt(cents * sign * intVal, denom);
}

export function centsToFixed(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const intPart = abs / 100n;
  const fracPart = abs % 100n;
  const fracStr = String(fracPart).padStart(2, "0");
  return `${negative ? "-" : ""}${intPart}.${fracStr}`;
}

export function formatBrlFromCents(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const intStr = String(abs / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fracStr = String(abs % 100n).padStart(2, "0");
  return `${negative ? "-" : ""}R$ ${intStr},${fracStr}`;
}

function clampInt(val, fallback, minVal, maxVal) {
  if (val === undefined || val === null || val === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(val), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(minVal, Math.min(maxVal, parsed));
}

function normalizeNonNegCents(val, fallbackStr = "0.00") {
  if (val === undefined || val === null || val === "") {
    return toCents(fallbackStr);
  }
  const c = toCents(val);
  return c < 0n ? 0n : c;
}

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function resolveRefIso(referenceDate) {
  if (!referenceDate) {
    return todayIso();
  }
  const s = String(referenceDate).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`Data de referência inválida: '${referenceDate}'.`);
  }
  return s;
}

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

export function normalizeSearchText(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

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

export function computeMeiMonthlyDas(categoria, params) {
  return centsToFixed(computeMeiMonthlyDasCents(categoria, params));
}

function selectSimplesBracket(rbt12Cents, anexo, params) {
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

function computeDasExcessoCents(excedenteCents, categoria, params) {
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

function firstExceedMonth(capCents, paceCents, maxMonths) {
  if (paceCents <= 0n) return null;
  const months = Number(capCents / paceCents) + 1;
  return months <= maxMonths ? months : null;
}

// ---------------------------------------------------------------------------
// Ferramenta 2: Termômetro de Desenquadramento & MEI -> ME
// ---------------------------------------------------------------------------
export function evaluateDesenquadramentoMei(input, paramsPayload, referenceDate = null) {
  const refIso = resolveRefIso(referenceDate);
  const refYear = Number.parseInt(refIso.slice(0, 4), 10);
  const params = selectParams(paramsPayload, refIso);
  const mei = params.mei;
  const sn = params.simples_nacional;
  const smCents = toCents(params.salario_minimo.valor);

  const categoria = input?.categoria ?? "servicos";
  const mesesAtividade = clampInt(input?.meses_atividade_no_ano, 12, 1, 12);
  const anoAbertura = Boolean(input?.ano_abertura ?? false);
  const fatCents = normalizeNonNegCents(input?.faturamento_acumulado_ano, "0.00");
  const mesesDecorridos = clampInt(input?.meses_decorridos, 12, 1, 12);
  const comprasCents = normalizeNonNegCents(input?.compras_mercadorias_ano, "0.00");
  const despesasCents = normalizeNonNegCents(input?.despesas_operacionais_anuais, "0.00");
  const anexoDestino = input?.anexo_me_destino ?? "anexo_3";
  const fatorRAtingivel = input?.fator_r_atingivel !== undefined ? Boolean(input.fator_r_atingivel) : true;
  const custoContabMensalCents = normalizeNonNegCents(input?.custo_contabilidade_mensal_me, "350.00");

  const isCam = String(categoria).startsWith("caminhoneiro_");
  let limiteIntegralCents;
  let limitePropCents;
  if (isCam) {
    limiteIntegralCents = toCents(mei.limite_anual_caminhoneiro);
    if (anoAbertura && mesesAtividade < 12) {
      limitePropCents = toCents(mei.limite_mensal_caminhoneiro) * BigInt(mesesAtividade);
    } else {
      limitePropCents = limiteIntegralCents;
    }
  } else {
    limiteIntegralCents = toCents(mei.limite_anual_geral);
    limitePropCents = divHalfUpBigInt(limiteIntegralCents * BigInt(mesesAtividade), 12n);
  }

  const tolFactorParts = parseDecimalParts(mei.tolerancia_excesso_pct);
  const onePlusTolNum = 10n ** BigInt(tolFactorParts.scale) + tolFactorParts.intVal;
  const limiteTol20Cents = divHalfUpBigInt(
    limitePropCents * onePlusTolNum,
    10n ** BigInt(tolFactorParts.scale),
  );

  const mesesDecorridosEfetivos = Math.min(mesesDecorridos, mesesAtividade);
  const ritmoMensalCents = divHalfUpBigInt(fatCents, BigInt(mesesDecorridosEfetivos));
  const fatProjCents = divHalfUpBigInt(
    fatCents * BigInt(mesesAtividade),
    BigInt(mesesDecorridosEfetivos),
  );
  const percLimiteCents =
    limitePropCents > 0n ? divHalfUpBigInt(fatCents * 10000n, limitePropCents) : 0n;
  const excedenteCents = fatCents > limitePropCents ? fatCents - limitePropCents : 0n;

  const mes100 = firstExceedMonth(limitePropCents, ritmoMensalCents, mesesAtividade);
  const mes120 = firstExceedMonth(limiteTol20Cents, ritmoMensalCents, mesesAtividade);

  const dasMensalCents = computeMeiMonthlyDasCents(categoria, params);
  const dasAnualCents = dasMensalCents * BigInt(mesesAtividade);

  let status;
  let dasExcessoCents;
  if (fatCents <= limitePropCents) {
    status = "regular";
    dasExcessoCents = 0n;
  } else if (fatCents <= limiteTol20Cents) {
    status = "excesso_ate_20_porcento";
    dasExcessoCents = computeDasExcessoCents(excedenteCents, categoria, params);
  } else {
    status = "desenquadramento_retroativo";
    dasExcessoCents = 0n;
  }

  const anexoEfetivo = anexoDestino === "anexo_5" && fatorRAtingivel ? "anexo_3" : anexoDestino;

  let estRetroCents = 0n;
  if (status === "desenquadramento_retroativo" && fatCents > 0n) {
    const fxRetro = selectSimplesBracket(fatCents, anexoEfetivo, params);
    const brutoRetro = mulScaledHalfUp(fatCents, fxRetro.aliquota);
    const difRetro = brutoRetro - toCents(fxRetro.deducao);
    estRetroCents = difRetro > 0n ? difRetro : 0n;
  }

  let transicaoCgsn198 = "nao_aplicavel";
  if (refYear === 2026 && !isCam) {
    const teto2027Cents = toCents(mei.transicao_cgsn_198_teto_2027);
    if (fatCents <= limitePropCents) {
      transicaoCgsn198 = "regular";
    } else if (fatCents <= limiteTol20Cents) {
      transicaoCgsn198 = "permanece_mei_2027_automatico";
    } else if (fatCents <= teto2027Cents) {
      transicaoCgsn198 = "desenquadra_2026_pode_reoptar_jan_2027";
    } else {
      transicaoCgsn198 = "desenquadra_2026_segue_me_2027";
    }
  }

  const limiteComprasCents = mulScaledHalfUp(fatCents, mei.limite_compras_pct);
  const percComprasCents = fatCents > 0n ? divHalfUpBigInt(comprasCents * 10000n, fatCents) : null;
  const trava80 =
    !anoAbertura &&
    ((fatCents > 0n && comprasCents > limiteComprasCents) || (fatCents === 0n && comprasCents > 0n));

  const baseCompCents = fatCents > fatProjCents ? fatCents : fatProjCents;
  const fxMe = selectSimplesBracket(baseCompCents, anexoEfetivo, params);
  let dasSimplesMeCents = 0n;
  if (baseCompCents > 0n) {
    const rawMe = mulScaledHalfUp(baseCompCents, fxMe.aliquota) - toCents(fxMe.deducao);
    dasSimplesMeCents = rawMe > 0n ? rawMe : 0n;
  }
  const aliqEfetivaPctCents =
    baseCompCents > 0n ? divHalfUpBigInt(dasSimplesMeCents * 10000n, baseCompCents) : 0n;

  let proLaboreMensalCents = smCents;
  if (anexoDestino === "anexo_5" && fatorRAtingivel && baseCompCents > 0n) {
    const baseMesCents = divHalfUpBigInt(baseCompCents, 12n);
    const fatorRMensalCents = mulScaledHalfUp(baseMesCents, sn.fator_r_minimo);
    if (fatorRMensalCents > proLaboreMensalCents) {
      proLaboreMensalCents = fatorRMensalCents;
    }
  }
  const proLaboreAnualCents = proLaboreMensalCents * 12n;
  const inssProLaboreAnualCents = mulScaledHalfUp(proLaboreAnualCents, sn.inss_pro_labore_aliquota);
  const contabAnualCents = custoContabMensalCents * 12n;

  const custoMeiTotalCents = dasAnualCents + dasExcessoCents;
  const custoMeTotalCents = dasSimplesMeCents + inssProLaboreAnualCents + contabAnualCents;

  const lucroMeiCents = baseCompCents - comprasCents - despesasCents - custoMeiTotalCents;
  const lucroMeCents = baseCompCents - comprasCents - despesasCents - custoMeTotalCents;
  const difMeMenosMeiCents = lucroMeCents - lucroMeiCents;

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): a ampliação para ${formatBrlFromCents(limiteIntegralCents)} prevista na LC nº 238/2026 depende de previsão na LOA federal (art. 3º da LC 238 / LRF).`,
    );
  }
  if (status === "excesso_ate_20_porcento") {
    alertas.push(
      `Excesso de até 20% (${formatBrlFromCents(excedenteCents)} acima de ${formatBrlFromCents(limitePropCents)}): DAS complementar estimado em ${formatBrlFromCents(dasExcessoCents)} (Manual DASN-SIMEI 4.7.1).`,
    );
  } else if (status === "desenquadramento_retroativo") {
    alertas.push(
      `ALERTA CRÍTICO: faturamento acima de 120% do teto (${formatBrlFromCents(limiteTol20Cents)}) gera desenquadramento retroativo ao início do ano (ou à data de abertura), recalculando todo o período no Simples Nacional (estimativa base de DAS Simples: ${formatBrlFromCents(estRetroCents)}, sem contar juros SELIC/INSS pró-labore).`,
    );
  }
  if (transicaoCgsn198 === "permanece_mei_2027_automatico") {
    alertas.push(
      "Regra de transição 2026->2027 (Res. CGSN nº 198/2026, art. 144-G, I): com o novo teto de R$ 110.000,00 em 2027, quem excedeu em até 20% em 2026 paga o DAS do excesso e PERMANECE automaticamente no MEI em 2027.",
    );
  } else if (transicaoCgsn198 === "desenquadra_2026_pode_reoptar_jan_2027") {
    alertas.push(
      "Regra de transição 2026->2027 (Res. CGSN nº 198/2026, art. 144-G, II): acima de R$ 97.200,00 em 2026 há desenquadramento retroativo em 2026, mas quem ficou até R$ 110.000,00 pode solicitar nova opção pelo SIMEI em janeiro de 2027.",
    );
  }
  if (trava80) {
    alertas.push(
      `ARMADILHA DOS 80% DE COMPRAS (Res. CGSN nº 140/2018, art. 105, III): as compras de mercadorias (${formatBrlFromCents(comprasCents)}) ultrapassaram 80% do faturamento no ano (exceção apenas no ano de abertura), gerando desenquadramento obrigatório do MEI!`,
    );
  }
  if (fatProjCents > limitePropCents && status === "regular") {
    alertas.push(
      `Ritmo mensal atual (${formatBrlFromCents(ritmoMensalCents)}/mês) projeta ${formatBrlFromCents(fatProjCents)} no ano e tende a atingir 100% do teto no mês ${mes100 ?? 12}.`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    categoria,
    limite_anual_integral: centsToFixed(limiteIntegralCents),
    limite_proporcional_ano: centsToFixed(limitePropCents),
    limite_tolerancia_20: centsToFixed(limiteTol20Cents),
    faturamento_acumulado_ano: centsToFixed(fatCents),
    ritmo_mensal_atual: centsToFixed(ritmoMensalCents),
    faturamento_projetado_ano: centsToFixed(fatProjCents),
    percentual_limite_atingido: centsToFixed(percLimiteCents),
    excedente_sobre_limite: centsToFixed(excedenteCents),
    mes_previsto_estouro_100: mes100,
    mes_previsto_estouro_120: mes120,
    das_mensal_mei: centsToFixed(dasMensalCents),
    das_anual_mei: centsToFixed(dasAnualCents),
    das_excesso_estimado: centsToFixed(dasExcessoCents),
    estimativa_simples_retroativo: centsToFixed(estRetroCents),
    status,
    transicao_cgsn_198: transicaoCgsn198,
    percentual_compras_sobre_receita: percComprasCents !== null ? centsToFixed(percComprasCents) : null,
    trava_80_compras_violada: trava80,
    comparativo_mei_vs_me: {
      base_faturamento_anual: centsToFixed(baseCompCents),
      anexo_simples_efetivo: anexoEfetivo,
      aliquota_efetiva_simples_pct: centsToFixed(aliqEfetivaPctCents),
      das_anual_mei: centsToFixed(dasAnualCents),
      das_simples_anual_me: centsToFixed(dasSimplesMeCents),
      pro_labore_anual_me: centsToFixed(proLaboreAnualCents),
      inss_pro_labore_anual_me: centsToFixed(inssProLaboreAnualCents),
      contabilidade_anual_me: centsToFixed(contabAnualCents),
      custo_tributario_total_mei: centsToFixed(custoMeiTotalCents),
      custo_tributario_burocratico_total_me: centsToFixed(custoMeTotalCents),
      lucro_liquido_estimado_mei: centsToFixed(lucroMeiCents),
      lucro_liquido_estimado_me: centsToFixed(lucroMeCents),
      diferenca_anual_me_menos_mei: centsToFixed(difMeMenosMeiCents),
    },
    alertas,
    prazos: [
      {
        descricao: "Comunicação obrigatória de desenquadramento do SIMEI (quando aplicável)",
        prazo_quantidade: 1,
        unidade: "meses",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 115, § 2º (último dia útil do mês seguinte)",
      },
      {
        descricao: "Entrega anual da DASN-SIMEI do exercício anterior (até 31 de maio)",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 109",
      },
      {
        descricao: "Janela de opção/reingresso anual no SIMEI (até o último dia útil de janeiro)",
        prazo_quantidade: 31,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "LC nº 123/2006, art. 18-A, § 1º; Res. CGSN nº 140/2018, arts. 102 e 144-G",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal do Simples Nacional — SIMEI",
        acao: "Acompanhar mensalmente o Relatório Mensal de Receitas Brutas, NF-es emitidas e entradas de mercadorias (para não infringir o teto de 80% de compras).",
        documentos_sugeridos: ["Relatório Mensal de Receitas Brutas", "Notas Fiscais emitidas e de entrada"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
      {
        ordem: 2,
        canal: "DASN-SIMEI / Comunicação SIMEI",
        acao: "Caso exceda até 20%, declarar na DASN-SIMEI e quitar o DAS de excesso no vencimento de janeiro; acima de 20%, providenciar apuração no PGDAS-D como ME.",
        documentos_sugeridos: ["Conta gov.br Prata/Ouro", "Apuração mensal PGDAS-D se desenquadrado"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/Servicos/Grupo.aspx?grp=t&area=2",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei Complementar nº 238/2026",
        dispositivo: "Arts. 1º, 2º, 3º e 10",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
        resumo: "Fixa teto do MEI em R$ 110 mil (2027) e R$ 140 mil (2028+), condicionado à LOA.",
      },
      {
        norma: "Resolução CGSN nº 140/2018 (redação Res. CGSN nº 198/2026)",
        dispositivo: "Arts. 100, 105 (III), 115 e 144-G",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo: "Regra dos 80% de compras, efeitos do excesso de até/acima de 20% e transição 2026->2027.",
      },
      {
        norma: "Manual da DASN-SIMEI (RFB, set/2024)",
        dispositivo: "Item 4.7.1",
        url_oficial: "https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/manual_dasn-simei.pdf",
        resumo: "Alíquotas exatas do DAS de excesso (1,66%, 3,02%, 4,61% e tabela Caminhoneiro).",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 3: Perdão de Dívidas MEI (LC 238/2026 art. 5º) & Anti-Golpe
// ---------------------------------------------------------------------------
function nextBusinessDayWeekendOnlyUtc(year, month1Based, day) {
  const dt = new Date(Date.UTC(year, month1Based - 1, day));
  const wd = dt.getUTCDay();
  if (wd === 6) {
    dt.setUTCDate(dt.getUTCDate() + 2);
  } else if (wd === 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function evaluatePerdaoDividasMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const pCfg = params.perdao_lc238;

  const situacao = input?.situacao_atual_cnpj ?? "mei_ativo";
  const eraMei = input?.era_mei_no_vencimento !== undefined ? Boolean(input.era_mei_no_vencimento) : true;
  const dividaInssCents = normalizeNonNegCents(input?.valor_divida_inss_ate_corte, "0.00");
  const mesesAtraso = clampInt(input?.meses_em_atraso_ate_corte, 0, 0, 240);
  const temIcms = Boolean(input?.possui_icms_no_das ?? false);
  const temIss = input?.possui_iss_no_das !== undefined ? Boolean(input.possui_iss_no_das) : true;
  const dividaAposCents = normalizeNonNegCents(input?.valor_divida_apos_corte, "0.00");
  const naoApurados = Boolean(input?.possui_meses_nao_apurados_pgmei ?? false);
  const dasnPendente = Boolean(input?.possui_dasn_pendente ?? false);
  const acaoJudicial = Boolean(input?.possui_acao_judicial_divida ?? false);
  const parcelamentoAtivo = Boolean(input?.possui_parcelamento_ativo ?? false);
  const cobrancaSuspeita = input?.cobranca_suspeita ?? "nenhum";

  const elegivel = eraMei && dividaInssCents > 0n;
  const perdoadoCents = elegivel ? dividaInssCents : 0n;
  const residualUnitCents =
    (temIcms ? toCents(params.mei.icms_fixo) : 0n) + (temIss ? toCents(params.mei.iss_fixo) : 0n);
  const residualCents = residualUnitCents * BigInt(mesesAtraso);
  const foraCents = dividaAposCents + residualCents;
  const pendenciasPre = naoApurados || dasnPendente;

  let modalidade;
  if (!elegivel) {
    modalidade = "inelegivel";
  } else if (acaoJudicial) {
    modalidade = "requer_desistencia_acao_judicial";
  } else if (pendenciasPre) {
    modalidade = "automatica_apos_apuracao_pgmei";
  } else {
    modalidade = "automatica";
  }

  const exige6 = elegivel && situacao === "mei_ativo";
  const cronograma = [];
  for (let mesComp = 1; mesComp <= pCfg.meses_adimplencia_obrigatoria; mesComp += 1) {
    const dueMonth = mesComp + 1;
    cronograma.push({
      competencia: `2027-${String(mesComp).padStart(2, "0")}`,
      data_vencimento: nextBusinessDayWeekendOnlyUtc(2027, dueMonth, 20),
      obrigatorio: exige6,
    });
  }

  let riscoGolpe = "nenhum";
  let alertaGolpe = null;
  if (cobrancaSuspeita === "taxa_associativa_sindical") {
    riscoGolpe = "golpe_provavel";
    alertaGolpe =
      "GOLPE/BOLETO FACULTATIVO: entidades privadas enviam boletos simulando guias oficiais (ex.: 'Taxa Associativa', 'Contribuição Sindical/Cadastral MEI'). O pagamento NÃO é obrigatório. O MEI paga apenas o DAS oficial no PGMEI (gov.br/mei).";
  } else if (cobrancaSuspeita === "renovacao_cnpj") {
    riscoGolpe = "golpe_provavel";
    alertaGolpe =
      "GOLPE PROVÁVEL: não existe taxa anual de 'Renovação ou Manutenção de CNPJ' do MEI. Nunca pague boletos ou Pix cobrando revalidação de cadastro.";
  } else if (cobrancaSuspeita === "site_pago_abertura_dasn") {
    riscoGolpe = "golpe_provavel";
    alertaGolpe =
      "COBRANÇA INDEVIDA / SITE PRIVADO: abertura de MEI, alteração cadastral, emissão de DAS e entrega da DASN-SIMEI são 100% GRATUITOS nos portais oficiais `.gov.br`.";
  } else if (cobrancaSuspeita === "divida_municipal_estadual") {
    riscoGolpe = "atencao_cobranca_devida";
    alertaGolpe =
      "ATENÇÃO (NÃO ENTRA NO PERDÃO FEDERAL): a LC nº 238/2026 perdoa apenas a parcela do INSS federal no DAS-MEI. Parcelas de ICMS (R$ 1,00/mês) e ISS (R$ 5,00/mês), bem como taxas municipais ou débitos estaduais legítimos na prefeitura/SEFAZ, continuam devidos — confira o boleto diretamente no portal oficial da prefeitura ou Fazenda estadual.";
  }

  const alertas = [];
  if (!eraMei) {
    alertas.push(
      "A remissão da LC nº 238/2026 (art. 5º) abrange somente débitos de competências em que o empreendedor estava regularmente enquadrado como MEI na data do vencimento (ME, EPP e demais empresas ficam fora).",
    );
  }
  if (elegivel) {
    if (pendenciasPre) {
      alertas.push(
        "URGENTE ANTES DE 31/12/2026: meses com 'Apurado = Não' no PGMEI ou anos sem DASN-SIMEI ainda NÃO viraram dívida lançada na Receita Federal! Entregue as DASN-SIMEI pendentes e clique em 'Apurar/Gerar DAS' no PGMEI para os meses até 13/10/2026 passarem a 'Apurado = Sim'.",
      );
    }
    if (acaoJudicial) {
      alertas.push(
        "Ação judicial em andamento: a baixa NÃO é automática — é obrigatório protocolar pedido com desistência da ação e renúncia ao direito sobre o débito remitido no Portal da RFB ou Regularize/PGFN (sem honorários advocatícios, art. 6º LC 238).",
      );
    }
    if (parcelamentoAtivo) {
      alertas.push(
        "Parcelamentos/acordos contendo apenas INSS MEI vencido até 13/10/2026 serão encerrados em 01/01/2027 (o já pago é abatido, sem restituição); acordos mistos serão revisados automaticamente pela RFB/PGFN.",
      );
    }
    if (exige6) {
      alertas.push(
        "ARMADILHA DOS 6 MESES (LC 238/2026 art. 5º, § 4º e Portaria 740/2026 art. 10): o MEI ativo deve pagar rigorosamente EM DIA todos os 6 DAS de janeiro a junho de 2027 (vencimentos de fevereiro a julho/2027). Atrasar qualquer guia cancela integralmente o perdão e restaura a dívida!",
      );
    } else {
      alertas.push(
        "CNPJ baixado ou desenquadrado após o vencimento: segundo o guia da PGFN/Sebrae, mantém direito ao perdão sobre competências MEI até 13/10/2026 (desde que não haja desenquadramento retroativo) e NÃO precisa cumprir a condição dos 6 DAS de 2027.",
      );
    }
    if (residualCents > 0n) {
      alertas.push(
        `Parcelas não perdoadas: o perdão NÃO alcança ICMS (R$ 1,00) e ISS (R$ 5,00) do DAS — saldo residual estimado de ${formatBrlFromCents(residualCents)} sobre os ${mesesAtraso} meses informados segue devido.`,
      );
    }
    alertas.push(
      "Impacto previdenciário (INSS): a PGFN/RFB informarão ao INSS as competências perdoadas; cabe ao INSS definir eventual reflexo na contagem de tempo de contribuição e carência antes da aposentadoria.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    data_corte_vencimento: pCfg.data_corte_vencimento,
    data_inicio_baixa_automatica: pCfg.data_inicio_baixa_automatica,
    elegivel_remissao: elegivel,
    modalidade_remissao: modalidade,
    pendencias_pre_31_12_2026: pendenciasPre,
    exige_6_meses_em_dia_2027: exige6,
    valor_estimado_perdoado: centsToFixed(perdoadoCents),
    valor_residual_icms_iss_nao_perdoado: centsToFixed(residualCents),
    valor_fora_do_perdao: centsToFixed(foraCents),
    cronograma_6_meses_2027: cronograma,
    risco_golpe: riscoGolpe,
    alerta_golpe: alertaGolpe,
    alertas,
    prazos: [
      {
        descricao: "Data de corte das dívidas federais do MEI abrangidas pela remissão",
        prazo_quantidade: 0,
        unidade: "dias_corridos",
        data_limite: pCfg.data_corte_vencimento,
        base_legal: "LC nº 238/2026, art. 5º; Portaria Conjunta RFB/PGFN nº 740/2026",
      },
      {
        descricao: "Prazo recomendado para entregar DASN-SIMEI atrasadas e apurar meses no PGMEI",
        prazo_quantidade: 0,
        unidade: "dias_corridos",
        data_limite: "2026-12-31",
        base_legal: "Orientação Sebrae/PGFN antes da baixa automática de 01/01/2027",
      },
      {
        descricao: "Início do cancelamento automático nos sistemas da RFB e da PGFN",
        prazo_quantidade: 0,
        unidade: "dias_corridos",
        data_limite: pCfg.data_inicio_baixa_automatica,
        base_legal: "Portaria Conjunta RFB/PGFN nº 740/2026",
      },
      {
        descricao: "Manutenção dos 6 DAS mensais em dia em 2027 (competências 01 a 06/2027)",
        prazo_quantidade: pCfg.meses_adimplencia_obrigatoria,
        unidade: "meses",
        data_limite: cronograma[cronograma.length - 1].data_vencimento,
        base_legal: "LC nº 238/2026, art. 5º, § 4º; Portaria Conjunta RFB/PGFN nº 740/2026, art. 10",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal do Empreendedor / PGMEI",
        acao: "Consultar todas as competências até 13/10/2026: entregar DASN-SIMEI de anos em aberto e marcar 'Apurar/Gerar DAS' em qualquer mês com 'Apurado = Não'.",
        documentos_sugeridos: ["Conta gov.br Prata ou Ouro"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao",
      },
      {
        ordem: 2,
        canal: "Portal Regularize — PGFN (se inscrito em Dívida Ativa)",
        acao: "Conferir débitos inscritos em Dívida Ativa da União e protocolar desistência de eventual ação judicial sobre os créditos remitidos.",
        documentos_sugeridos: ["Conta gov.br", "Número do processo judicial se houver"],
        url_oficial: "https://www.regularize.pgfn.gov.br/",
      },
      {
        ordem: 3,
        canal: "PGMEI / App MEI (Janeiro a Junho de 2027)",
        acao: "Ativar lembretes no calendário para pagar pontualmente os 6 DAS de 2027 (vencimentos em 22/02, 22/03, 20/04, 20/05, 21/06 e 20/07) e quitar eventuais saldos residuais de ICMS/ISS.",
        documentos_sugeridos: ["Guias DAS mensais emitidas exclusivamente em gov.br/mei"],
        url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei Complementar nº 238/2026",
        dispositivo: "Arts. 5º e 6º",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
        resumo: "Remissão integral dos créditos federais do MEI até 13/10/2026 e condição de 6 meses.",
      },
      {
        norma: "Portaria Conjunta RFB/PGFN nº 740/2026",
        dispositivo: "Regulamentação integral (22/10/2026)",
        url_oficial: "https://www.gov.br/pgfn/pt-br/servicos/perguntas-frequentes/perguntas-frequentes-perdao-do-mei",
        resumo: "Baixa automática a partir de 01/01/2027, exclusão de ICMS/ISS e regra dos 6 DAS.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 4: Custo Real de 1 ou 2 Funcionários no MEI (LC 238 art. 18-C)
// ---------------------------------------------------------------------------
export function evaluateFuncionarioMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const mei = params.mei;
  const smCents = toCents(params.salario_minimo.valor);

  const qtd = clampInt(input?.quantidade_empregados, 1, 1, 5);
  const salarioBaseCents = normalizeNonNegCents(input?.salario_base_por_empregado, "1744.00");
  const pisoCents =
    input?.piso_salarial_categoria !== undefined && input?.piso_salarial_categoria !== null
      ? normalizeNonNegCents(input.piso_salarial_categoria, "0.00")
      : 0n;
  const vtBrutoCents = normalizeNonNegCents(input?.vale_transporte_mensal_por_empregado, "0.00");
  const outrosBenCents = normalizeNonNegCents(input?.outros_beneficios_mensais_por_empregado, "0.00");
  const incluir40 =
    input?.incluir_provisao_rescisoria_40_fgts !== undefined
      ? Boolean(input.incluir_provisao_rescisoria_40_fgts)
      : true;
  const fatMensalCents = normalizeNonNegCents(input?.faturamento_mensal_estimado, "0.00");

  const limiteQtd = mei.max_empregados;
  const excedeQtd = qtd > limiteQtd;
  const tetoSalarialCents = pisoCents > smCents ? pisoCents : smCents;
  const abaixoSm = salarioBaseCents < smCents;
  const violacaoTeto = salarioBaseCents > tetoSalarialCents;

  const inssUnit = mulScaledHalfUp(salarioBaseCents, mei.empregado_inss_patronal);
  const fgtsUnit = mulScaledHalfUp(salarioBaseCents, mei.empregado_fgts);
  const vtDescUnit = mulScaledHalfUp(salarioBaseCents, mei.empregado_vt_desconto_max);
  const vtEmpUnit = vtBrutoCents > vtDescUnit ? vtBrutoCents - vtDescUnit : 0n;
  const caixaUnit = salarioBaseCents + inssUnit + fgtsUnit + vtEmpUnit + outrosBenCents;

  // Soma exata de empregado_inss_patronal + empregado_fgts em fração
  const pInss = parseDecimalParts(mei.empregado_inss_patronal);
  const pFgts = parseDecimalParts(mei.empregado_fgts);
  const maxScale = Math.max(pInss.scale, pFgts.scale);
  const sumInt =
    pInss.intVal * 10n ** BigInt(maxScale - pInss.scale) +
    pFgts.intVal * 10n ** BigInt(maxScale - pFgts.scale);
  const sumDenom = 10n ** BigInt(maxScale);

  const base13 = divHalfUpBigInt(salarioBaseCents, 12n);
  const encargos13 = divHalfUpBigInt(base13 * sumInt, sumDenom);
  const prov13Unit = base13 + encargos13;

  const baseTerco = divHalfUpBigInt(salarioBaseCents, 36n);
  const encargosTerco = divHalfUpBigInt(baseTerco * sumInt, sumDenom);
  const provTercoUnit = baseTerco + encargosTerco;

  let prov40Unit = 0n;
  if (incluir40) {
    const fgtsMensalComProv = mulScaledHalfUp(salarioBaseCents + base13 + baseTerco, mei.empregado_fgts);
    prov40Unit = mulScaledHalfUp(fgtsMensalComProv, mei.empregado_multa_fgts_rescisao);
  }

  const custoRealUnit = caixaUnit + prov13Unit + provTercoUnit + prov40Unit;
  const qtdBig = BigInt(qtd);
  const caixaTotal = caixaUnit * qtdBig;
  const custoRealMensalTotal = custoRealUnit * qtdBig;
  const custoRealAnualTotal = custoRealMensalTotal * 12n;

  const pctFolhaCents =
    fatMensalCents > 0n ? divHalfUpBigInt(custoRealMensalTotal * 10000n, fatMensalCents) : null;

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): salário mínimo estimado em ${formatBrlFromCents(smCents)} e permissão de até ${limiteQtd} empregados a partir de 01/01/2027 (LC nº 238/2026 e Res. CGSN nº 198/2026).`,
    );
  }
  if (excedeQtd) {
    alertas.push(
      `DESENQUADRAMENTO OBRIGATÓRIO: na vigência ${params.meta.version}, o MEI pode ter no máximo ${limiteQtd} empregado(s) (LC nº 123/2006 art. 18-C). Contratar ${qtd} empregados exige migração para Microempresa (ME).`,
    );
  }
  if (abaixoSm) {
    alertas.push(
      `Salário base (${formatBrlFromCents(salarioBaseCents)}) inferior ao salário mínimo vigente (${formatBrlFromCents(smCents)}): salvo jornada parcial proporcional permitida em convenção, verifique conformidade trabalhista.`,
    );
  }
  if (violacaoTeto) {
    alertas.push(
      `VIOLAÇÃO DO ART. 18-C (DESENQUADRAMENTO): o empregado do MEI só pode receber exclusivamente 1 salário mínimo (${formatBrlFromCents(smCents)}) ou o piso salarial da categoria (teto aplicável aqui: ${formatBrlFromCents(tetoSalarialCents)}). Pagar acima obriga sair do MEI (obs.: horas extras e adicionais legais sobre o piso são admitidos à parte).`,
    );
  }
  if (pctFolhaCents !== null && pctFolhaCents > 6000n) {
    alertas.push(
      `Peso elevado da folha: o custo real mensal provisionado (${formatBrlFromCents(custoRealMensalTotal)}) consome ${centsToFixed(pctFolhaCents)}% do faturamento mensal informado (${formatBrlFromCents(fatMensalCents)}).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    quantidade_empregados: qtd,
    limite_empregados_vigente: limiteQtd,
    excede_limite_empregados: excedeQtd,
    salario_minimo_vigente: centsToFixed(smCents),
    teto_salarial_permitido: centsToFixed(tetoSalarialCents),
    salario_base_por_empregado: centsToFixed(salarioBaseCents),
    abaixo_salario_minimo: abaixoSm,
    violacao_teto_salarial: violacaoTeto,
    inss_patronal_unitario: centsToFixed(inssUnit),
    fgts_unitario: centsToFixed(fgtsUnit),
    vt_desconto_empregado_unitario: centsToFixed(vtDescUnit),
    vt_custo_empregador_unitario: centsToFixed(vtEmpUnit),
    desembolso_mensal_caixa_unitario: centsToFixed(caixaUnit),
    provisao_13_mensal_unitario: centsToFixed(prov13Unit),
    provisao_terco_ferias_mensal_unitario: centsToFixed(provTercoUnit),
    provisao_multa_fgts_mensal_unitario: centsToFixed(prov40Unit),
    custo_real_mensal_unitario: centsToFixed(custoRealUnit),
    desembolso_mensal_caixa_total: centsToFixed(caixaTotal),
    custo_real_mensal_total: centsToFixed(custoRealMensalTotal),
    custo_real_anual_total: centsToFixed(custoRealAnualTotal),
    percentual_folha_sobre_faturamento: pctFolhaCents !== null ? centsToFixed(pctFolhaCents) : null,
    alertas,
    passos_praticos: [
      {
        ordem: 1,
        canal: "eSocial Simplificado — Módulo Empregador MEI",
        acao: "Realizar o registro prévio da admissão (até o dia anterior ao início do trabalho), exame admissional (ASO) e fechamento mensal da folha para emissão da guia DAE.",
        documentos_sugeridos: ["Conta gov.br Prata/Ouro", "ASO admissional", "Dados contratuais do empregado"],
        url_oficial: "https://www.gov.br/esocial/pt-br/empresas/microempreendedor-individual",
      },
      {
        ordem: 2,
        canal: "Convenção Coletiva do Sindicato (CCT) & Caixa FGTS Digital",
        acao: "Confirmar o piso salarial da categoria no sindicato local e conferir vencimento da guia DAE mensal (3% INSS patronal + 8% FGTS + INSS retido do empregado).",
        documentos_sugeridos: ["CCT vigente da categoria"],
        url_oficial: "https://fgtsdigital.sistema.gov.br/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 (redação LC nº 238/2026)",
        dispositivo: "Art. 18-C (caput e §§ 1º a 3º)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
        resumo: "1 empregado até 31/12/2026 e até 2 empregados a partir de 01/01/2027 com 3% INSS + 8% FGTS.",
      },
      {
        norma: "Resolução CGSN nº 140/2018 (redação Res. CGSN nº 198/2026)",
        dispositivo: "Art. 105",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo: "Regulamentação da contratação de até 2 empregados e substituição em afastamentos.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 5: Formação de Preço, Margem & Nota Fiscal
// ---------------------------------------------------------------------------
export function evaluatePrecoNfseMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const categoria = input?.categoria_mei ?? "servicos";
  const tipoOp = input?.tipo_operacao ?? "servicos_iss";
  const tipoCliente = input?.tipo_cliente ?? "pessoa_juridica";
  const pfSolicitou = Boolean(input?.cliente_pf_solicitou_nf ?? false);
  const pjRegimeRegular = Boolean(input?.cliente_pj_regime_regular_ibs_cbs ?? false);
  const custoDiretoCents = normalizeNonNegCents(input?.custo_direto_unitario, "50.00");
  const cfOutrosCents = normalizeNonNegCents(input?.custo_fixo_mensal_outros, "200.00");
  const volume = clampInt(input?.volume_mensal_estimado, 30, 1, 1000000);
  const taxaPgtoCents = normalizeNonNegCents(input?.taxa_meio_pagamento_pct, "3.50");
  const taxaMktCents = normalizeNonNegCents(input?.taxa_marketplace_pct, "0.00");
  const margemCents = normalizeNonNegCents(input?.margem_lucro_desejada_pct, "30.00");
  const mesesAtrasoDasn = clampInt(input?.meses_atraso_dasn, 0, 0, 60);

  const dasMensalCents = computeMeiMonthlyDasCents(categoria, params);
  const dasAnualCents = dasMensalCents * 12n;
  const cfTotalCents = cfOutrosCents + dasMensalCents;
  const cfUnitCents = divHalfUpBigInt(cfTotalCents, BigInt(volume));
  const somaPctCents = taxaPgtoCents + taxaMktCents + margemCents;
  const viavel = somaPctCents <= 9500n;
  const taxasVarPctCents = taxaPgtoCents + taxaMktCents;

  let precoSugeridoCents = 0n;
  let taxasUnitCents = 0n;
  let lucroUnitCents = 0n;
  let receitaMensalCents = 0n;
  let receitaAnualCents = 0n;
  let mcUnitCents = 0n;
  let pontoEq = null;

  if (viavel) {
    const divisorBps = 10000n - somaPctCents;
    precoSugeridoCents = divHalfUpBigInt((custoDiretoCents + cfUnitCents) * 10000n, divisorBps);
    taxasUnitCents = divHalfUpBigInt(precoSugeridoCents * taxasVarPctCents, 10000n);
    lucroUnitCents = precoSugeridoCents - custoDiretoCents - cfUnitCents - taxasUnitCents;
    receitaMensalCents = precoSugeridoCents * BigInt(volume);
    receitaAnualCents = receitaMensalCents * 12n;
    mcUnitCents = precoSugeridoCents - custoDiretoCents - taxasUnitCents;
    if (mcUnitCents > 0n) {
      pontoEq = Number((cfTotalCents + mcUnitCents - 1n) / mcUnitCents);
    }
  }

  const tetoMeiCents = String(categoria).startsWith("caminhoneiro_")
    ? toCents(params.mei.limite_anual_caminhoneiro)
    : toCents(params.mei.limite_anual_geral);
  const estouraTeto = receitaAnualCents > tetoMeiCents;

  let docBase;
  let portalUrl;
  if (tipoOp === "servicos_iss") {
    docBase = "NFS-e Padrão Nacional (Emissor Nacional do MEI)";
    portalUrl = "https://www.nfse.gov.br/EmissorNacional";
  } else if (tipoOp === "comercio_industria_icms") {
    docBase = "NF-e / NFA-e (Nota Fiscal Avulsa Eletrônica ou própria via SEFAZ estadual)";
    portalUrl = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/nota-fiscal";
  } else {
    docBase = "CT-e / MDF-e ou NFA-e de transporte intermunicipal/interestadual (SEFAZ)";
    portalUrl = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/mei-caminhoneiro";
  }

  let emissaoObr;
  let modalidadeNf;
  const opcoesPf2027 = [];
  if (tipoCliente === "pessoa_juridica" || tipoCliente === "orgao_publico") {
    emissaoObr = true;
    modalidadeNf = "obrigatoria_individual";
  } else if (params.nf_regras.obriga_nf_pf) {
    emissaoObr = true;
    modalidadeNf = "obrigatoria_com_opcoes_simplificadas_2027";
    opcoesPf2027.push(
      "Opção 1: emitir nota fiscal individual normalmente para cada operação PF.",
      "Opção 2: utilizar a própria DASN-SIMEI anual como documento fiscal nas vendas a PF sem CNPJ (art. 106-C, Res. CGSN nº 195/2026).",
      "Opção 3: emitir nota fiscal consolidada mensal até o último dia do mês sem identificar cada comprador PF (art. 106-C, parágrafo único, Res. CGSN nº 196/2026).",
    );
  } else if (pfSolicitou) {
    emissaoObr = true;
    modalidadeNf = "obrigatoria_por_solicitacao";
  } else {
    emissaoObr = false;
    modalidadeNf = "dispensada_pf_2026";
  }

  let multaCheiaCents = 0n;
  let multaEspontCents = 0n;
  if (mesesAtrasoDasn > 0) {
    const pMax = parseDecimalParts(params.mei.maed_max_pct);
    const pStep = parseDecimalParts(params.mei.maed_pct_mes);
    const maxBp = pMax.intVal * 10n ** BigInt(4 - pMax.scale);
    const stepBp = pStep.intVal * 10n ** BigInt(4 - pStep.scale);
    const rawBp = stepBp * BigInt(mesesAtrasoDasn);
    const pctBp = rawBp < maxBp ? rawBp : maxBp;
    const rawMulta = divHalfUpBigInt(dasAnualCents * pctBp, 10000n);
    const maedMinCents = toCents(params.mei.maed_minimo);
    multaCheiaCents = rawMulta > maedMinCents ? rawMulta : maedMinCents;
    multaEspontCents = mulScaledHalfUp(multaCheiaCents, params.mei.maed_reducao_espontanea);
  }

  const alertas = [];
  if (!viavel) {
    alertas.push(
      `SOMA DE TAXAS + MARGEM INVÁLIDA (${centsToFixed(somaPctCents)}%): a soma de meio de pagamento, marketplace e margem desejada ultrapassou o limite de 95,00% do preço de venda. Reduza taxas ou margem para viabilizar o cálculo.`,
    );
  }
  if (estouraTeto) {
    alertas.push(
      `Receita anual projetada (${formatBrlFromCents(receitaAnualCents)}) supera o teto da categoria MEI (${formatBrlFromCents(tetoMeiCents)}). Avalie transição planejada para ME antes de escalar o volume.`,
    );
  }
  if (modalidadeNf === "obrigatoria_com_opcoes_simplificadas_2027") {
    alertas.push(
      "Regra 2027 para Pessoa Física (Res. CGSN nº 190/195/196/2026, arts. 106 e 106-C): passa a ser exigido documento fiscal em todas as operações, porém o MEI pode optar por nota individual, nota mensal consolidada sem CPF do comprador ou uso da DASN-SIMEI.",
    );
  }
  if (pjRegimeRegular) {
    alertas.push(
      "Fricção B2B na Reforma Tributária (LC nº 214/2025): as notas emitidas pelo MEI não geram crédito padrão de IBS/CBS ao comprador do Lucro Presumido/Real (salvo previsão específica do adquirente não contribuinte/art. 169). Considere isso ao negociar margem B2B.",
    );
  }
  if (mesesAtrasoDasn > 0) {
    alertas.push(
      `Multa MAED por atraso de ${mesesAtrasoDasn} mês(es) na DASN-SIMEI: ${formatBrlFromCents(multaCheiaCents)} cheia (ou ${formatBrlFromCents(multaEspontCents)} à vista com redução de 50% até o vencimento da notificação; DARF código 1506).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    viavel,
    das_mensal: centsToFixed(dasMensalCents),
    das_anual: centsToFixed(dasAnualCents),
    custo_fixo_total_mensal: centsToFixed(cfTotalCents),
    custo_fixo_unitario: centsToFixed(cfUnitCents),
    soma_percentuais_pct: centsToFixed(somaPctCents),
    preco_venda_sugerido: centsToFixed(precoSugeridoCents),
    taxas_por_unidade: centsToFixed(taxasUnitCents),
    lucro_liquido_unitario: centsToFixed(lucroUnitCents),
    margem_contribuicao_unitaria: centsToFixed(mcUnitCents),
    ponto_equilibrio_unidades: pontoEq,
    receita_mensal_projetada: centsToFixed(receitaMensalCents),
    receita_anual_projetada: centsToFixed(receitaAnualCents),
    teto_mei_categoria: centsToFixed(tetoMeiCents),
    estoura_teto_mei: estouraTeto,
    emissao_nf_obrigatoria: emissaoObr,
    modalidade_nf: modalidadeNf,
    documento_fiscal_indicado: docBase,
    portal_emissao_url: portalUrl,
    opcoes_pf_2027: opcoesPf2027,
    multa_maed_cheia: centsToFixed(multaCheiaCents),
    multa_maed_espontanea: centsToFixed(multaEspontCents),
    alertas,
    passos_praticos: [
      {
        ordem: 1,
        canal: "Emissor Nacional / SEFAZ Estadual",
        acao: `Emitir ${docBase} sempre que vender/prestar serviço para PJ ou órgão público (e observar as simplificações de PF em 2027).`,
        documentos_sugeridos: ["Conta gov.br ou Certificado Digital A1"],
        url_oficial: portalUrl,
      },
      {
        ordem: 2,
        canal: "Controle Mensal (Res. CGSN nº 140/2018, art. 106)",
        acao: "Preencher até o dia 20 de cada mês o Relatório Mensal de Receitas Brutas separando comércio/indústria de serviços e arquivar as notas por 5 anos.",
        documentos_sugeridos: ["Relatório Mensal de Receitas Brutas", "Extratos e XML/PDF das notas"],
        url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei",
      },
    ],
    fundamento_legal: [
      {
        norma: "Resolução CGSN nº 140/2018 (redação CGSN nº 190, 195 e 196/2026)",
        dispositivo: "Arts. 106, 106-C e 118",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo: "Obrigações de nota fiscal para PJ/PF, nota mensal consolidada e MAED.",
      },
      {
        norma: "LC nº 214/2025",
        dispositivo: "Arts. 169, 516 e 517 (Reforma Tributária IBS/CBS)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo: "Preservação do SIMEI e efeitos na tomada de crédito IBS/CBS em operações B2B.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 6: Vender para o Governo (Compras Públicas MEI/ME)
// ---------------------------------------------------------------------------
export function evaluateComprasPublicasMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const cp = params.compras_publicas;
  const mei = params.mei;

  const porte = input?.porte_empresa ?? "mei";
  const objeto = input?.objeto ?? "servicos_comuns";
  const modalidade = input?.modalidade ?? "nao_sei";
  const valorCents = normalizeNonNegCents(input?.valor_estimado_item_ou_contrato, "25000.00");
  const fatAcumCents = normalizeNonNegCents(input?.faturamento_acumulado_ano, "0.00");
  const mesesAtividade = clampInt(input?.meses_atividade_no_ano, 12, 1, 12);
  const divisivel = Boolean(input?.objeto_divisivel_bens ?? false);
  const custoExecCents = normalizeNonNegCents(input?.custo_execucao_estimado, "0.00");

  const isMei = porte === "mei" || porte === "mei_caminhoneiro";

  const limContrataCents = toCents(cp.limite_contratamais_brasil);
  const limExclMeiCents = toCents(cp.limite_exclusivo_mei_art48_iv);
  const limExclMeEppCents = toCents(cp.limite_exclusivo_me_epp_art48_i);
  const limDispObrasCents = toCents(cp.limite_dispensa_obras_art75_i);
  const limDispBensCents = toCents(cp.limite_dispensa_bens_servicos_art75_ii);
  const limHabSimpCents = toCents(cp.limite_habilitacao_simplificada_art70_iii);

  const elegivelContrata = isMei && objeto !== "obras_engenharia" && valorCents <= limContrataCents;
  const enquadraExclMei = limExclMeiCents > 0n && valorCents <= limExclMeiCents;
  const enquadraExclMeEpp = valorCents <= limExclMeEppCents;
  const enquadraCota25 = !enquadraExclMeEpp && divisivel;

  const empateRaw =
    modalidade === "pregao_eletronico" || modalidade === "nao_sei"
      ? cp.empate_ficto_pregao_pct
      : cp.empate_ficto_outras_pct;
  const empatePctCents = mulScaledHalfUp(10000n, empateRaw);

  const limDispensaCents = objeto === "obras_engenharia" ? limDispObrasCents : limDispBensCents;
  const enquadraDispensa = valorCents <= limDispensaCents;
  const habSimp = valorCents < limHabSimpCents;

  let valorCompCents = valorCents;
  if (isMei && objeto === "servicos_art_18b") {
    const p18b = parseDecimalParts(mei.art_18b_inss_tomador);
    const num18b = 10n ** BigInt(p18b.scale) + p18b.intVal;
    valorCompCents = divHalfUpBigInt(valorCents * num18b, 10n ** BigInt(p18b.scale));
  }
  const acrescimo18bCents = valorCompCents - valorCents;

  let tetoPropCents = null;
  let fatPosCents = null;
  let impactoTeto = "nao_aplicavel_me_epp";
  if (isMei) {
    if (porte === "mei_caminhoneiro") {
      tetoPropCents =
        mesesAtividade < 12
          ? toCents(mei.limite_mensal_caminhoneiro) * BigInt(mesesAtividade)
          : toCents(mei.limite_anual_caminhoneiro);
    } else {
      tetoPropCents = divHalfUpBigInt(toCents(mei.limite_anual_geral) * BigInt(mesesAtividade), 12n);
    }
    const tolParts = parseDecimalParts(mei.tolerancia_excesso_pct);
    const tolNum = 10n ** BigInt(tolParts.scale) + tolParts.intVal;
    const tetoTol20 = divHalfUpBigInt(tetoPropCents * tolNum, 10n ** BigInt(tolParts.scale));
    fatPosCents = fatAcumCents + valorCents;
    if (fatPosCents <= tetoPropCents) {
      impactoTeto = "dentro_teto";
    } else if (fatPosCents <= tetoTol20) {
      impactoTeto = "excede_ate_20_porcento";
    } else {
      impactoTeto = "desenquadramento_retroativo";
    }
  }

  const margemBrutaCents = custoExecCents > 0n ? valorCents - custoExecCents : null;
  const exigeCgsn196 = !isMei && Boolean(cp.cgsn_196_segregacao_pgdas_vigente);

  let rota;
  if (elegivelContrata) {
    rota = `Contrata+Brasil + Dispensa/Simplificada: item de ${formatBrlFromCents(valorCents)} cabe no teto de ${formatBrlFromCents(limContrataCents)} (art. 95, § 2º, Lei 14.133) para contratação direta simplificada de MEI com alertas gratuitos no WhatsApp.`;
  } else if (enquadraExclMei) {
    rota = `Exclusividade facultativa para MEI (LC nº 123 art. 48, IV — LC nº 238/2026) + Dispensa/Exclusiva ME/EPP até ${formatBrlFromCents(limExclMeEppCents)}.`;
  } else if (enquadraExclMeEpp) {
    rota =
      `Licitação/item exclusivo para MEI, ME e EPP (LC nº 123 art. 48, I até ${formatBrlFromCents(limExclMeEppCents)})` +
      (enquadraDispensa ? " — também elegível à Dispensa por Valor (art. 75)." : ".");
  } else if (enquadraCota25) {
    rota = `Ampla concorrência com Cota Reservada de até 25% para MEI/ME/EPP (art. 48, III) e empate ficto de ${centsToFixed(empatePctCents)}%.`;
  } else {
    rota = `Ampla concorrência com benefício de empate ficto (${centsToFixed(empatePctCents)}% sobre o lance de média/grande empresa, LC nº 123 art. 44) e regularidade fiscal tardia (art. 43).`;
  }

  const obsArt70 = habSimp ? "dispensavel_ate_quarto_art75_ii" : "obrigatorio";
  const checklist = [
    {
      item: `Cadastro no Contrata+Brasil (prioritário para MEI até ${formatBrlFromCents(limContrataCents)})`,
      orgao_sistema: "MGI / Gov.br",
      obrigatoriedade: isMei ? "recomendado" : "obrigatorio",
      url_oficial: "https://www.gov.br/contratamaisbrasil",
    },
    {
      item: "Credenciamento no SICAF / Compras.gov.br (para dispensas e pregões)",
      orgao_sistema: "Compras.gov.br (MGI)",
      obrigatoriedade: "obrigatorio",
      url_oficial: "https://www.gov.br/compras/pt-br/sistemas/sicaf-1",
    },
    {
      item: "Certidão Negativa Federal (PGFN/RFB) + Regularidade FGTS (CRF/Caixa) + CNDT (TST)",
      orgao_sistema: "RFB / Caixa / TST",
      obrigatoriedade: obsArt70,
      url_oficial: "https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PJ/Emitir",
    },
    {
      item: "Certidão Estadual (SEFAZ) e Municipal (Prefeitura) do domicílio do CNPJ",
      orgao_sistema: "SEFAZ / Prefeitura",
      obrigatoriedade: obsArt70,
      url_oficial: null,
    },
    {
      item: "CCMEI (Certificado da Condição de MEI) ou Contrato Social + Declarações Lei 14.133",
      orgao_sistema: "Portal do Empreendedor / Junta Comercial",
      obrigatoriedade: "obrigatorio",
      url_oficial:
        "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/emissao-de-comprovante-ccmei",
    },
  ];

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): valores de art. 75 e art. 95 § 2º mantidos com base no Decreto nº 12.807/2025 aguardando atualização anual via Portaria MGI.`,
    );
  }
  if (impactoTeto === "excede_ate_20_porcento") {
    alertas.push(
      `IMPACTO NO TETO MEI: vencer este contrato eleva o faturamento anual para ${formatBrlFromCents(fatPosCents ?? 0n)}, excedendo o teto em até 20% — haverá DAS do excesso e transição conforme regra vigente.`,
    );
  } else if (impactoTeto === "desenquadramento_retroativo") {
    alertas.push(
      `RISCO DE DESENQUADRAMENTO RETROATIVO: somado ao acumulado, este contrato leva a ${formatBrlFromCents(fatPosCents ?? 0n)} (> 120% do teto de ${formatBrlFromCents(tetoPropCents ?? 0n)}), podendo desenquadrar o MEI desde janeiro! Considere migrar antes ou fracionar entregas.`,
    );
  }
  if (acrescimo18bCents > 0n) {
    alertas.push(
      `DESVANTAGEM COMPARATIVA ART. 18-B: em serviços de hidráulica, eletricidade, pintura, alvenaria, carpintaria ou manutenção de veículos, o órgão público adiciona 20% de INSS patronal à sua proposta para julgamento (lance de ${formatBrlFromCents(valorCents)} compete como ${formatBrlFromCents(valorCompCents)}).`,
    );
  }
  if (exigeCgsn196) {
    alertas.push(
      "Resolução CGSN nº 196/2026 (vigente em 2027+): ME/EPP optante pelo Simples Nacional deve segregar as receitas de vendas/serviços para a Administração Pública no PGDAS-D para destinação correta de IBS/CBS.",
    );
  } else if (isMei && cp.cgsn_196_segregacao_pgdas_vigente) {
    alertas.push(
      "Resolução CGSN nº 196/2026: enquanto enquadrado no SIMEI, o MEI mantém DAS mensal fixo e não faz apuração no PGDAS-D; caso desenquadre para ME, segregue receitas públicas.",
    );
  }
  if (margemBrutaCents !== null && margemBrutaCents <= 0n) {
    alertas.push(
      `Margem bruta zerada ou negativa (${formatBrlFromCents(margemBrutaCents)}): verifique custos de entrega, frete e capital de giro antes de enviar lance (o pagamento público pode levar 30 dias após o ateste da nota fiscal).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte_empresa: porte,
    valor_estimado_item_ou_contrato: centsToFixed(valorCents),
    elegivel_contratamais_brasil: elegivelContrata,
    enquadra_exclusivo_mei_art48_iv: enquadraExclMei,
    enquadra_exclusivo_me_epp_art48_i: enquadraExclMeEpp,
    enquadra_cota_reservada_25_art48_iii: enquadraCota25,
    margem_empate_ficto_pct: centsToFixed(empatePctCents),
    enquadra_dispensa_por_valor_art75: enquadraDispensa,
    habilitacao_simplificada_art70_iii: habSimp,
    valor_comparativo_orgao: centsToFixed(valorCompCents),
    acrescimo_art_18b_inss: centsToFixed(acrescimo18bCents),
    teto_mei_proporcional: tetoPropCents !== null ? centsToFixed(tetoPropCents) : null,
    faturamento_pos_contrato: fatPosCents !== null ? centsToFixed(fatPosCents) : null,
    impacto_teto_mei: impactoTeto,
    margem_bruta_estimada: margemBrutaCents !== null ? centsToFixed(margemBrutaCents) : null,
    exige_segregacao_pgdas_cgsn_196: exigeCgsn196,
    rota_recomendada: rota,
    checklist_habilitacao: checklist,
    alertas,
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal Nacional de Contratações Públicas (PNCP) & Contrata+Brasil",
        acao: `Monitorar oportunidades pelo CNAE/município no Contrata+Brasil (se MEI e item <= ${formatBrlFromCents(limContrataCents)}) ou nos avisos de dispensa/pregão do PNCP.`,
        documentos_sugeridos: ["Conta gov.br Prata/Ouro", "CCMEI / Cartão CNPJ"],
        url_oficial: "https://pncp.gov.br/app/editais",
      },
      {
        ordem: 2,
        canal: "Compras.gov.br / SICAF",
        acao: "Manter certidões (RFB/PGFN, FGTS, CNDT, Estadual e Municipal) válidas no SICAF — MEI/ME/EPP têm prazo adicional de 5 dias úteis se houver restrição fiscal apenas na adjudicação (LC nº 123, art. 43, § 1º).",
        documentos_sugeridos: ["CND Federal", "CRF FGTS", "CNDT", "Certidão Municipal/Estadual"],
        url_oficial: "https://www.gov.br/compras/pt-br/sistemas/sicaf-1",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 (redação LC nº 238/2026 art. 8º)",
        dispositivo: "Arts. 43, 44, 47 e 48 (I, III e IV)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
        resumo: "Licitações exclusivas ME/EPP (art. 75, I) e exclusividade facultativa MEI (1/2 art. 75, II).",
      },
      {
        norma: "Lei nº 14.133/2021 e Decreto nº 12.807/2025",
        dispositivo: "Arts. 70 (III), 75 (I e II) e 95 (§ 2º)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm",
        resumo: "Dispensa por valor, habilitação simplificada (<1/4 art. 75 II) e contrato verbal/Contrata+Brasil.",
      },
      {
        norma: "Resolução CGSN nº 196/2026",
        dispositivo: "Segregação de contratos públicos no PGDAS-D",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo: "Obrigação de segregar receitas com Administração Pública para IBS/CBS em ME/EPP a partir de 2027.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 7: MEI no IRPF (Lucro Isento vs. Tributável + Lei 15.270/2025)
// ---------------------------------------------------------------------------
export function computeAnnualIrpfCents(
  totalTributavelCents,
  inssDedutivelCents,
  dependentes,
  outrasDeducoesCents,
  irpfCfg,
) {
  const tribCents = totalTributavelCents > 0n ? totalTributavelCents : 0n;
  if (tribCents <= 0n) {
    return {
      modelo: "simplificado",
      deducaoAplicadaCents: 0n,
      baseCalculoCents: 0n,
      impostoTabelaCents: 0n,
      reducao15270Cents: 0n,
      impostoDevidoCents: 0n,
    };
  }

  const depUnitCents = toCents(irpfCfg.deducao_anual_dependente);
  const deducaoDepsCents = BigInt(dependentes) * depUnitCents;
  const deducaoLegalCents = inssDedutivelCents + deducaoDepsCents + outrasDeducoesCents;

  const simpPctCents = mulScaledHalfUp(tribCents, irpfCfg.desconto_simplificado_anual_pct);
  const simpMaxCents = toCents(irpfCfg.desconto_simplificado_anual_max);
  const deducaoSimpCents = simpPctCents < simpMaxCents ? simpPctCents : simpMaxCents;

  let modelo = "simplificado";
  let deducaoAplicadaCents = deducaoSimpCents;
  if (deducaoSimpCents < deducaoLegalCents) {
    modelo = "completo";
    deducaoAplicadaCents = deducaoLegalCents;
  }

  const baseCents = tribCents > deducaoAplicadaCents ? tribCents - deducaoAplicadaCents : 0n;

  const faixas = irpfCfg.faixas_anuais;
  let selectedFaixa = faixas[faixas.length - 1];
  for (const faixa of faixas) {
    if (baseCents <= toCents(faixa.limite)) {
      selectedFaixa = faixa;
      break;
    }
  }

  const brutoTabelaCents =
    mulScaledHalfUp(baseCents, selectedFaixa.aliquota) - toCents(selectedFaixa.deducao);
  const impostoTabelaCents = brutoTabelaCents > 0n ? brutoTabelaCents : 0n;

  const limIsencaoCents = toCents(irpfCfg.reducao_anual_isencao_limite);
  const limIsencaoMaxCents = toCents(irpfCfg.reducao_anual_isencao_max);
  const limTransCents = toCents(irpfCfg.reducao_anual_transicao_limite);
  const constTransCents = toCents(irpfCfg.reducao_anual_transicao_constante);

  let reducaoCents = 0n;
  if (tribCents <= limIsencaoCents) {
    reducaoCents = impostoTabelaCents < limIsencaoMaxCents ? impostoTabelaCents : limIsencaoMaxCents;
  } else if (tribCents <= limTransCents) {
    const fatorRedCents =
      constTransCents - mulScaledHalfUp(tribCents, irpfCfg.reducao_anual_transicao_fator);
    if (fatorRedCents > 0n) {
      reducaoCents = fatorRedCents < impostoTabelaCents ? fatorRedCents : impostoTabelaCents;
    }
  }

  const impostoDevidoCents =
    impostoTabelaCents > reducaoCents ? impostoTabelaCents - reducaoCents : 0n;

  return {
    modelo,
    deducaoAplicadaCents,
    baseCalculoCents: baseCents,
    impostoTabelaCents,
    reducao15270Cents: reducaoCents,
    impostoDevidoCents,
  };
}

export function evaluateIrpfMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const irpfCfg = params.irpf;

  const atividade = rawInput?.atividade ?? "servicos";
  const receitaCents = toCents(rawInput?.receita_bruta_anual ?? "80000.00");
  const despesasCents = toCents(rawInput?.despesas_comprovadas_anuais ?? "10000.00");
  const possuiEscrituracao = Boolean(rawInput?.possui_escrituracao_contabil ?? false);
  const outrosTribCents = toCents(rawInput?.outros_rendimentos_tributaveis_anuais ?? "0.00");
  const inssDedutivelCents = toCents(rawInput?.contribuicao_previdenciaria_anual ?? "0.00");
  const dependentes = clampInt(rawInput?.dependentes, 0, 0, 20);
  const outrasDeducoesCents = toCents(rawInput?.outras_deducoes_legais_anuais ?? "0.00");
  const custoContadorCents = toCents(rawInput?.custo_anual_contador_escrituracao ?? "2400.00");

  const lucroLiquidoCents = receitaCents > despesasCents ? receitaCents - despesasCents : 0n;
  let pctRaw = irpfCfg.presuncao_servicos;
  if (atividade === "comercio_industria_carga") {
    pctRaw = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "transporte_passageiros") {
    pctRaw = irpfCfg.presuncao_transporte_passageiros;
  }

  const pctDisplayCents = mulScaledHalfUp(10000n, pctRaw);
  const tetoPresuncaoCents = mulScaledHalfUp(receitaCents, pctRaw);

  const isentoSemEscritCents =
    lucroLiquidoCents < tetoPresuncaoCents ? lucroLiquidoCents : tetoPresuncaoCents;
  const tributavelSemEscritCents = lucroLiquidoCents - isentoSemEscritCents;

  const parcelaIsentaCents = possuiEscrituracao ? lucroLiquidoCents : isentoSemEscritCents;
  const parcelaTributavelCents = possuiEscrituracao ? 0n : tributavelSemEscritCents;

  const totalTributavelCents = outrosTribCents + parcelaTributavelCents;
  const totalTribSemEscritCents = outrosTribCents + tributavelSemEscritCents;

  const atual = computeAnnualIrpfCents(
    totalTributavelCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );
  const semEscrit = computeAnnualIrpfCents(
    totalTribSemEscritCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );
  const comEscrit = computeAnnualIrpfCents(
    outrosTribCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );

  const economiaEscritCents =
    semEscrit.impostoDevidoCents > comEscrit.impostoDevidoCents
      ? semEscrit.impostoDevidoCents - comEscrit.impostoDevidoCents
      : 0n;
  const escritCompensa = economiaEscritCents > custoContadorCents;

  const aliquotaEfetivaCents =
    totalTributavelCents > 0n
      ? divHalfUpBigInt(atual.impostoDevidoCents * 10000n, totalTributavelCents)
      : 0n;

  const limObrTribCents = toCents(irpfCfg.limite_obrigatoriedade_tributaveis);
  const limObrIsentosCents = toCents(irpfCfg.limite_obrigatoriedade_isentos);

  const motivos = [];
  if (totalTributavelCents > limObrTribCents) {
    motivos.push(
      `Rendimentos tributáveis totais (${formatBrlFromCents(totalTributavelCents)}) superam o ` +
        `limite anual de obrigatoriedade (${formatBrlFromCents(limObrTribCents)}).`,
    );
  }
  if (parcelaIsentaCents > limObrIsentosCents) {
    motivos.push(
      `Rendimentos isentos apurados (${formatBrlFromCents(parcelaIsentaCents)}) superam o teto de ` +
        `dispensa (${formatBrlFromCents(limObrIsentosCents)}) — comum no MEI Caminhoneiro.`,
    );
  }
  const obrigado = motivos.length > 0;

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): faixas do IRPF e limites de ` +
        "obrigatoriedade refletem a Lei nº 15.270/2025 e a IN RFB nº 2.312/2026 até " +
        "eventual atualização anual.",
    );
  }
  if (despesasCents > receitaCents) {
    alertas.push(
      "Despesas comprovadas excedem a receita bruta informada: lucro líquido do MEI foi " +
        "considerado zerado (R$ 0,00) para distribuição ao CPF.",
    );
  }
  if (obrigado && atual.impostoDevidoCents === 0n) {
    alertas.push(
      "ISENTO DE PAGAR, MAS OBRIGADO A ENTREGAR A DIRPF: com a redução da Lei nº " +
        "15.270/2025 (até R$ 60 mil anuais), o IR devido zerou, porém seus rendimentos " +
        "ultrapassam o piso de obrigatoriedade — não deixe de entregar a declaração anual.",
    );
  }
  if (atual.reducao15270Cents > 0n) {
    alertas.push(
      `Redução da Lei nº 15.270/2025 aplicada: abatimento de ` +
        `${formatBrlFromCents(atual.reducao15270Cents)} sobre o imposto da tabela progressiva.`,
    );
  }
  if (!possuiEscrituracao && escritCompensa) {
    alertas.push(
      `ESCRITURAÇÃO CONTÁBIL COMPENSA: contratar contador (${formatBrlFromCents(custoContadorCents)}/ano) ` +
        `torna 100% do lucro isento (LC 123 art. 14) e economiza ` +
        `${formatBrlFromCents(economiaEscritCents)} em IRPF no ano!`,
    );
  } else if (possuiEscrituracao) {
    alertas.push(
      `Escrituração contábil regular ativa: 100% do lucro do MEI (${formatBrlFromCents(lucroLiquidoCents)}) ` +
        `entra como rendimento isento no CPF (economia de ${formatBrlFromCents(economiaEscritCents)} no IRPF).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    atividade,
    receita_bruta_anual: centsToFixed(receitaCents),
    despesas_comprovadas_anuais: centsToFixed(despesasCents),
    lucro_liquido_mei: centsToFixed(lucroLiquidoCents),
    percentual_presuncao_isenta_pct: centsToFixed(pctDisplayCents),
    teto_presuncao_isenta: centsToFixed(tetoPresuncaoCents),
    parcela_isenta_mei: centsToFixed(parcelaIsentaCents),
    parcela_tributavel_mei: centsToFixed(parcelaTributavelCents),
    total_rendimentos_tributaveis: centsToFixed(totalTributavelCents),
    melhor_modelo_declaracao: atual.modelo,
    deducao_aplicada: centsToFixed(atual.deducaoAplicadaCents),
    base_calculo_irpf: centsToFixed(atual.baseCalculoCents),
    imposto_tabela_progressiva: centsToFixed(atual.impostoTabelaCents),
    reducao_lei_15270: centsToFixed(atual.reducao15270Cents),
    irpf_anual_devido: centsToFixed(atual.impostoDevidoCents),
    aliquota_efetiva_irpf_pct: centsToFixed(aliquotaEfetivaCents),
    irpf_sem_escrituracao_contabil: centsToFixed(semEscrit.impostoDevidoCents),
    irpf_com_escrituracao_contabil: centsToFixed(comEscrit.impostoDevidoCents),
    economia_escrituracao_contabil: centsToFixed(economiaEscritCents),
    escrituracao_contabil_compensa: escritCompensa,
    obrigado_declarar_irpf: obrigado,
    motivos_obrigatoriedade: motivos,
    alertas,
    prazos: [
      {
        descricao: "Entrega anual da DASN-SIMEI do CNPJ MEI (até 31 de maio)",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 109 (declaração do CNPJ, distinta do IRPF)",
      },
      {
        descricao: "Entrega anual da Declaração de IRPF (DIRPF) quando aplicável",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "IN RFB nº 2.312/2026 (regra geral até o último dia útil de maio)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Programa IRPF / Meu Imposto de Renda (gov.br)",
        acao:
          `Lançar ${formatBrlFromCents(parcelaIsentaCents)} na ficha 'Rendimentos Isentos e Não ` +
          `Tributáveis' (código 13 — Sócio/Titular ME ou EPP/MEI) e ` +
          `${formatBrlFromCents(parcelaTributavelCents)} na ficha 'Rendimentos Tributáveis Recebidos ` +
          "de Pessoa Jurídica' informando o CNPJ do próprio MEI.",
        documentos_sugeridos: [
          "DASN-SIMEI transmitida",
          "Comprovantes de despesas do MEI",
          "Balancete/DRE (se houver escrituração contábil)",
        ],
        url_oficial: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda",
      },
      {
        ordem: 2,
        canal: "Portal do Empreendedor / DASN-SIMEI",
        acao:
          "Separar claramente as duas obrigações anuais: entregar a DASN-SIMEI do CNPJ " +
          "(obrigatória a todo MEI) e a DIRPF do CPF apenas se enquadrado nos critérios.",
        documentos_sugeridos: ["Relatório Mensal de Receitas Brutas"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 9.249/1995 e LC nº 123/2006",
        dispositivo: "Art. 15 (presunção 8%/16%/32%) e art. 14 (escrituração contábil)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define a parcela isenta do lucro distribuído sem contabilidade formal e a " +
          "isenção integral com escrituração contábil.",
      },
      {
        norma: "Lei nº 15.270/2025 e Lei nº 15.191/2025",
        dispositivo: "Tabelas progressivas e redução anual (até R$ 60 mil / R$ 88,2 mil)",
        url_oficial:
          "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026",
        resumo:
          "Zera o IR para tributáveis anuais até R$ 60 mil e reduz progressivamente " +
          "até R$ 88,2 mil no ajuste.",
      },
      {
        norma: "IN RFB nº 2.312/2026",
        dispositivo: "Critérios anuais de obrigatoriedade da DIRPF",
        url_oficial: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/quem",
        resumo:
          "Estabelece obrigatoriedade de entrega quando tributáveis > R$ 35.584,00 ou " +
          "isentos > R$ 200.000,00.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 8: Otimizador Fator R & Pró-Labore para ME (Anexo V -> Anexo III)
// ---------------------------------------------------------------------------
function ceilMulRateCents(cents, rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  const denom = 10n ** BigInt(scale);
  const prod = cents * sign * intVal;
  return (prod + denom - 1n) / denom;
}

export function computeMonthlyIrrfCents(
  rendimentoBrutoCents,
  inssRetidoCents,
  dependentes,
  irpfCfg,
) {
  const brutoCents = rendimentoBrutoCents > 0n ? rendimentoBrutoCents : 0n;
  if (brutoCents <= 0n) {
    return {
      modelo: "simplificado",
      deducaoAplicadaCents: 0n,
      baseCalculoCents: 0n,
      impostoTabelaCents: 0n,
      reducao15270Cents: 0n,
      irrfDevidoCents: 0n,
    };
  }

  const depUnitCents = toCents(irpfCfg.deducao_mensal_dependente);
  const deducaoDepsCents = BigInt(dependentes) * depUnitCents;
  const deducaoLegalCents = inssRetidoCents + deducaoDepsCents;
  const deducaoSimpCents = toCents(irpfCfg.desconto_simplificado_mensal);

  let modelo = "simplificado";
  let deducaoAplicadaCents = deducaoSimpCents;
  if (deducaoSimpCents < deducaoLegalCents) {
    modelo = "legal";
    deducaoAplicadaCents = deducaoLegalCents;
  }

  const baseCents = brutoCents > deducaoAplicadaCents ? brutoCents - deducaoAplicadaCents : 0n;

  const faixas = irpfCfg.faixas_mensais;
  let selectedFaixa = faixas[faixas.length - 1];
  for (const faixa of faixas) {
    if (baseCents <= toCents(faixa.limite)) {
      selectedFaixa = faixa;
      break;
    }
  }

  const brutoTabelaCents =
    mulScaledHalfUp(baseCents, selectedFaixa.aliquota) - toCents(selectedFaixa.deducao);
  const impostoTabelaCents = brutoTabelaCents > 0n ? brutoTabelaCents : 0n;

  const limIsencaoCents = toCents(irpfCfg.reducao_mensal_isencao_limite);
  const limIsencaoMaxCents = toCents(irpfCfg.reducao_mensal_isencao_max);
  const limTransCents = toCents(irpfCfg.reducao_mensal_transicao_limite);
  const constTransCents = toCents(irpfCfg.reducao_mensal_transicao_constante);

  let reducaoCents = 0n;
  if (brutoCents <= limIsencaoCents) {
    reducaoCents = impostoTabelaCents < limIsencaoMaxCents ? impostoTabelaCents : limIsencaoMaxCents;
  } else if (brutoCents <= limTransCents) {
    const fatorRedCents =
      constTransCents - mulScaledHalfUp(brutoCents, irpfCfg.reducao_mensal_transicao_fator);
    if (fatorRedCents > 0n) {
      reducaoCents = fatorRedCents < impostoTabelaCents ? fatorRedCents : impostoTabelaCents;
    }
  }

  const irrfDevidoCents =
    impostoTabelaCents > reducaoCents ? impostoTabelaCents - reducaoCents : 0n;

  return {
    modelo,
    deducaoAplicadaCents,
    baseCalculoCents: baseCents,
    impostoTabelaCents,
    reducao15270Cents: reducaoCents,
    irrfDevidoCents,
  };
}

function buildCenarioFatorRCents(
  anexo,
  fatMCents,
  rbt12Cents,
  folhaEmpMCents,
  proLaboreMCents,
  dependentes,
  params,
) {
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;
  const tetoInssCents = toCents(params.inss.teto_mensal);

  const faixaSn = selectSimplesBracket(rbt12Cents, anexo, params);
  const rawDasAnualCents =
    mulScaledHalfUp(rbt12Cents, faixaSn.aliquota) - toCents(faixaSn.deducao);
  const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
  const aliqNominalPctCents = mulScaledHalfUp(10000n, faixaSn.aliquota);
  const aliqEfetivaSimplesCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
  const dasMensalCents = divHalfUpBigInt(fatMCents * dasAnualRbt12Cents, rbt12Cents);

  const folhaTotalMCents = folhaEmpMCents + proLaboreMCents;
  const baseInssCents = proLaboreMCents < tetoInssCents ? proLaboreMCents : tetoInssCents;
  const inssMCents = mulScaledHalfUp(baseInssCents, sn.inss_pro_labore_aliquota);

  const irrf = computeMonthlyIrrfCents(proLaboreMCents, inssMCents, dependentes, irpfCfg);
  const cargaMensalCents = dasMensalCents + inssMCents + irrf.irrfDevidoCents;
  const cargaAnualCents = cargaMensalCents * 12n;
  const aliqCargaTotalPctCents = divHalfUpBigInt(cargaMensalCents * 10000n, fatMCents);
  const liquidoSocioCents = fatMCents - folhaEmpMCents - cargaMensalCents;

  return {
    _cargaMensalCents: cargaMensalCents,
    _inssMCents: inssMCents,
    _proLaboreMCents: proLaboreMCents,
    _reducao15270Cents: irrf.reducao15270Cents,
    _irrfMCents: irrf.irrfDevidoCents,
    dto: {
      anexo,
      aliquota_nominal_pct: centsToFixed(aliqNominalPctCents),
      parcela_deduzir_simples: centsToFixed(toCents(faixaSn.deducao)),
      aliquota_efetiva_simples_pct: centsToFixed(aliqEfetivaSimplesCents),
      das_mensal: centsToFixed(dasMensalCents),
      pro_labore_mensal: centsToFixed(proLaboreMCents),
      folha_total_mensal: centsToFixed(folhaTotalMCents),
      inss_pro_labore_mensal: centsToFixed(inssMCents),
      modelo_irrf: irrf.modelo,
      imposto_irrf_tabela_mensal: centsToFixed(irrf.impostoTabelaCents),
      reducao_irrf_lei_15270: centsToFixed(irrf.reducao15270Cents),
      irrf_mensal: centsToFixed(irrf.irrfDevidoCents),
      carga_tributaria_total_mensal: centsToFixed(cargaMensalCents),
      carga_tributaria_total_anual: centsToFixed(cargaAnualCents),
      aliquota_carga_total_efetiva_pct: centsToFixed(aliqCargaTotalPctCents),
      liquido_disponivel_socio_mensal: centsToFixed(liquidoSocioCents),
    },
  };
}

export function evaluateFatorRMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const smCents = toCents(params.salario_minimo.valor);
  const tetoInssCents = toCents(params.inss.teto_mensal);

  const rawFatCents = toCents(rawInput?.faturamento_mensal ?? "15000.00");
  const fatMCents = rawFatCents > 0n ? rawFatCents : toCents("0.01");

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMCents * 12n;
  const rbt12Cents = rawRbt12Cents > 0n ? rawRbt12Cents : fatMCents * 12n;

  const folhaEmpMCents = normalizeNonNegCents(rawInput?.folha_empregados_mensal, "0.00");

  const hasProLabBase =
    rawInput?.pro_labore_atual_mensal !== undefined &&
    rawInput?.pro_labore_atual_mensal !== null &&
    String(rawInput.pro_labore_atual_mensal).trim() !== "";
  const proLaboreBaseMCents = hasProLabBase
    ? normalizeNonNegCents(rawInput.pro_labore_atual_mensal, "0.00")
    : smCents;

  const hasFs12 =
    rawInput?.folha_12m_atual !== undefined &&
    rawInput?.folha_12m_atual !== null &&
    String(rawInput.folha_12m_atual).trim() !== "";
  const fs12AtualCents = hasFs12
    ? normalizeNonNegCents(rawInput.folha_12m_atual, "0.00")
    : (folhaEmpMCents + proLaboreBaseMCents) * 12n;

  const dependentes = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const folha12mMinimaCents = ceilMulRateCents(rbt12Cents, sn.fator_r_minimo);
  const gapFolha12mCents =
    folha12mMinimaCents > fs12AtualCents ? folha12mMinimaCents - fs12AtualCents : 0n;
  const fatorRAtualPctCents = divHalfUpBigInt(fs12AtualCents * 10000n, rbt12Cents);
  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const jaAtingeFatorR =
    fs12AtualCents * 10n ** BigInt(frParts.scale) >= rbt12Cents * frParts.intVal;

  const folhaMensalAlvo28Cents = ceilMulRateCents(fatMCents, sn.fator_r_minimo);
  const neededOwnerCents =
    folhaMensalAlvo28Cents > folhaEmpMCents ? folhaMensalAlvo28Cents - folhaEmpMCents : 0n;
  const proLaboreOtimoMCents = neededOwnerCents > smCents ? neededOwnerCents : smCents;

  const cenV = buildCenarioFatorRCents(
    "anexo_5",
    fatMCents,
    rbt12Cents,
    folhaEmpMCents,
    proLaboreBaseMCents,
    dependentes,
    params,
  );
  const cenIII = buildCenarioFatorRCents(
    "anexo_3",
    fatMCents,
    rbt12Cents,
    folhaEmpMCents,
    proLaboreOtimoMCents,
    dependentes,
    params,
  );

  const difIiiMenosVCents = cenIII._cargaMensalCents - cenV._cargaMensalCents;
  const fatorRCompensa = cenIII._cargaMensalCents < cenV._cargaMensalCents;
  const anexoRecomendado = fatorRCompensa ? "anexo_3" : "anexo_5";
  const economiaMensalCents = difIiiMenosVCents < 0n ? -difIiiMenosVCents : 0n;
  const economiaAnualCents = economiaMensalCents * 12n;

  const tetoSimplesCents = toCents(sn.teto_anual_simples);
  const sublimiteCents = toCents(sn.sublimite_iss_icms);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo de referência em ` +
        `${formatBrlFromCents(smCents)}.`,
    );
  }
  if (rbt12Cents > tetoSimplesCents) {
    alertas.push(
      `ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada (${formatBrlFromCents(rbt12Cents)}) ` +
        `ultrapassa o teto legal de ${formatBrlFromCents(tetoSimplesCents)}, gerando ` +
        "exclusão do Simples Nacional.",
    );
  } else if (rbt12Cents > sublimiteCents) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL: a RBT12 (${formatBrlFromCents(rbt12Cents)}) supera o sublimite ` +
        `de ${formatBrlFromCents(sublimiteCents)}; o ISS passa a ser recolhido por fora ` +
        "do DAS diretamente na prefeitura.",
    );
  }
  if (gapFolha12mCents > 0n) {
    alertas.push(
      "Gap na janela móvel (FS12): sua folha dos últimos 12 meses " +
        `(${formatBrlFromCents(fs12AtualCents)}) está ${formatBrlFromCents(gapFolha12mCents)} abaixo do piso de ` +
        `28% (${formatBrlFromCents(folha12mMinimaCents)}). Ajuste o pró-labore nos próximos meses ` +
        "para garantir o Anexo III no PGDAS-D.",
    );
  }
  if (proLaboreOtimoMCents > tetoInssCents) {
    alertas.push(
      `Teto do INSS aplicado: o pró-labore ótimo (${formatBrlFromCents(proLaboreOtimoMCents)}) ` +
        `supera o teto previdenciário vigente (${formatBrlFromCents(tetoInssCents)}), limitando o ` +
        `INSS individual de 11% a ${formatBrlFromCents(cenIII._inssMCents)}/mês.`,
    );
  }
  if (cenIII._reducao15270Cents > 0n) {
    if (cenIII._irrfMCents === 0n) {
      alertas.push(
        "Benefício da Lei nº 15.270/2025 no pró-labore: com a redução mensal para " +
          "rendimentos até R$ 5.000,00, o IRRF sobre o pró-labore ótimo de " +
          `${formatBrlFromCents(proLaboreOtimoMCents)} ZEROU (economia adicional de ` +
          `${formatBrlFromCents(cenIII._reducao15270Cents)}/mês), turbinando a migração ` +
          "para o Anexo III.",
      );
    } else {
      alertas.push(
        "Redutor da Lei nº 15.270/2025 aplicado (faixa de transição): abatimento de " +
          `${formatBrlFromCents(cenIII._reducao15270Cents)}/mês no IRRF sobre o pró-labore ` +
          "ótimo.",
      );
    }
  }
  if (!fatorRCompensa) {
    alertas.push(
      "FATOR R NÃO REDUZ A CARGA NESTA FAIXA: elevar o pró-labore de " +
        `${formatBrlFromCents(cenV._proLaboreMCents)} para ` +
        `${formatBrlFromCents(cenIII._proLaboreMCents)} não gerou ganho líquido frente ao ` +
        `Anexo V (diferença de ${formatBrlFromCents(difIiiMenosVCents)}/mês em INSS/IRRF vs. DAS).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    faturamento_mensal: centsToFixed(fatMCents),
    rbt12_utilizada: centsToFixed(rbt12Cents),
    folha_12m_atual: centsToFixed(fs12AtualCents),
    folha_12m_minima_28: centsToFixed(folha12mMinimaCents),
    gap_folha_12m: centsToFixed(gapFolha12mCents),
    fator_r_atual_pct: centsToFixed(fatorRAtualPctCents),
    ja_atinge_fator_r_atual: jaAtingeFatorR,
    folha_mensal_alvo_28: centsToFixed(folhaMensalAlvo28Cents),
    folha_empregados_mensal: centsToFixed(folhaEmpMCents),
    pro_labore_otimo_mensal: centsToFixed(proLaboreOtimoMCents),
    cenario_anexo_v: cenV.dto,
    cenario_anexo_iii_otimo: cenIII.dto,
    anexo_recomendado: anexoRecomendado,
    fator_r_compensa: fatorRCompensa,
    economia_mensal_fator_r: centsToFixed(economiaMensalCents),
    economia_anual_fator_r: centsToFixed(economiaAnualCents),
    diferenca_carga_mensal_iii_menos_v: centsToFixed(difIiiMenosVCents),
    alertas,
    prazos: [
      {
        descricao:
          "Fechamento da folha/pró-labore no eSocial e vencimento do DARF DCTFWeb " +
          "(INSS 11% + IRRF)",
        prazo_quantidade: 15,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Lei nº 8.212/1991, art. 30 e Lei nº 11.196/2005 (até o dia 15/20)",
      },
      {
        descricao: "Transmissão mensal do PGDAS-D e vencimento do DAS do Simples Nacional",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 40 (até o dia 20 do mês seguinte)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "PGDAS-D / Portal do Simples Nacional",
        acao:
          "Informar a folha de salários + pró-labore acumulada dos últimos 12 meses " +
          `(FS12 >= ${formatBrlFromCents(folha12mMinimaCents)}) para que o sistema aplique a ` +
          "tributação pelo Anexo III na competência.",
        documentos_sugeridos: [
          "RBT12 dos 12 meses anteriores",
          "Recibos de pró-labore e extratos de folha/FGTS (últimos 12 meses)",
        ],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
      {
        ordem: 2,
        canal: "eSocial Web / DCTFWeb / Portal e-CAC",
        acao:
          "Emitir recibo de pró-labore no valor sugerido de " +
          `${formatBrlFromCents(proLaboreOtimoMCents)}, fechar a folha no eSocial e recolher o ` +
          "DARF previdenciário unificado (e eventual IRRF) via DCTFWeb.",
        documentos_sugeridos: [
          "Evento S-1200 / S-1210 no eSocial",
          "Guia DARF gerada na DCTFWeb",
        ],
        url_oficial: "https://www.gov.br/esocial/pt-br",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 e Resolução CGSN nº 140/2018",
        dispositivo: "Art. 13 (VI), art. 18 (§§ 1º-A, 5º-J e 24) e Anexos III e V",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define o Fator R >= 28% (FS12/RBT12) para migrar serviços do Anexo V para o " +
          "Anexo III com CPP inclusa no DAS.",
      },
      {
        norma: "Lei nº 15.270/2025 e Lei nº 15.191/2025",
        dispositivo: "Tabela progressiva mensal de IRRF e redução até R$ 5.000 / R$ 7.350",
        url_oficial:
          "https://www.gov.br/receitafederal/pt-br/assuntos/" +
          "meu-imposto-de-renda/tabelas/2026",
        resumo:
          "Zera o IRRF mensal para rendimentos até R$ 5.000,00 e reduz na faixa até " +
          "R$ 7.350,00, diminuindo o custo tributário do pró-labore.",
      },
      {
        norma: "Portaria Interministerial MPS/MF nº 13/2026 & Cosit nº 120/2016",
        dispositivo: "Teto previdenciário R$ 8.475,55 e incidência de 11% sobre pró-labore",
        url_oficial: "https://www.gov.br/inss/pt-br",
        resumo:
          "Limita o INSS retido (11%) do sócio-administrador no Simples Nacional ao teto " +
          "do RGPS e exige pró-labore ao sócio que trabalha na empresa.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 9: Previdência do MEI, Carências & Complementação GPS 1910
// ---------------------------------------------------------------------------
function evalCarenciaBenefitJs(statusQualidade, contrib, carenciaReq) {
  if (statusQualidade === "sem_contribuicoes_validas") {
    return ["sem_qualidade_segurado", carenciaReq];
  }
  if (statusQualidade === "perda_qualidade_segurado") {
    if (carenciaReq === 0) {
      return ["sem_qualidade_segurado", 0];
    }
    const half = Math.floor(carenciaReq / 2);
    return ["sem_qualidade_segurado", Math.max(1, half)];
  }
  const faltam = Math.max(0, carenciaReq - contrib);
  return [faltam === 0 ? "elegivel" : "em_carencia", faltam];
}

export function evaluatePrevidenciaMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const inssCfg = params.inss;

  const tipoMei = rawInput?.tipo_mei === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const sexo = rawInput?.sexo === "masculino" ? "masculino" : "feminino";
  const idadeAtual = clampInt(rawInput?.idade_atual, 35, 16, 100);
  const filiadoAntes =
    rawInput?.filiado_antes_ec103_2019 !== undefined
      ? Boolean(rawInput.filiado_antes_ec103_2019)
      : true;
  const contrib = clampInt(rawInput?.contribuicoes_em_dia_total, 24, 0, 600);
  const semContrib = clampInt(rawInput?.meses_sem_contribuir_recentes, 0, 0, 120);
  const mesesAtrasados = clampInt(rawInput?.meses_das_atrasados_ou_perdoados_lc238, 0, 0, 240);
  const mesesGps = clampInt(rawInput?.meses_a_complementar_gps_1910, 12, 0, 360);
  const possuiOutra = Boolean(rawInput?.possui_outra_contribuicao_inss ?? false);
  const salExtInputCents = normalizeNonNegCents(
    rawInput?.salario_contribuicao_externo_mensal,
    "0.00",
  );

  const isCam = tipoMei === "mei_caminhoneiro";
  const aliqDasStr = isCam ? mei.inss_aliquota_caminhoneiro : mei.inss_aliquota_geral;
  const aliqGpsStr = isCam
    ? inssCfg.complementacao_aliquota_caminhoneiro
    : inssCfg.complementacao_aliquota_geral;

  const aliqDasPctCents = mulScaledHalfUp(10000n, aliqDasStr);
  const aliqGpsPctCents = mulScaledHalfUp(10000n, aliqGpsStr);
  const inssDasMCents = mulScaledHalfUp(smCents, aliqDasStr);
  const gps1910MCents = mulScaledHalfUp(smCents, aliqGpsStr);
  const inssTotalMCents = inssDasMCents + gps1910MCents;
  const gpsTotalEstCents = gps1910MCents * BigInt(mesesGps);

  const periodoGracaMax = contrib >= 120 ? 24 : 12;
  let statusQualidade;
  if (contrib === 0) {
    statusQualidade = "sem_contribuicoes_validas";
  } else if (semContrib === 0) {
    statusQualidade = "ativo_em_dia";
  } else if (semContrib <= periodoGracaMax) {
    statusQualidade = "periodo_de_graca";
  } else {
    statusQualidade = "perda_qualidade_segurado";
  }

  const possuiQualidade =
    statusQualidade === "ativo_em_dia" || statusQualidade === "periodo_de_graca";
  const mesesRestantesGraca = contrib >= 1 ? Math.max(0, periodoGracaMax - semContrib) : 0;

  const idadeMin =
    sexo === "feminino"
      ? inssCfg.idade_minima_aposentadoria_mulher
      : inssCfg.idade_minima_aposentadoria_homem;
  const carenciaApos =
    sexo === "feminino" || filiadoAntes
      ? inssCfg.carencia_aposentadoria_idade_meses
      : inssCfg.carencia_aposentadoria_idade_homem_pos_ec103_meses;

  const anosFaltantes = Math.max(0, idadeMin - idadeAtual);
  const mesesFaltantesApos = Math.max(0, carenciaApos - contrib);

  const tetoInssCents = toCents(inssCfg.teto_mensal);
  const salExtCents = possuiOutra ? salExtInputCents : 0n;
  const salCombinadoCents = smCents + salExtCents;
  const excedeTeto = possuiOutra && salCombinadoCents > tetoInssCents;

  const [stMat, faltMat] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_salario_maternidade_meses,
  );
  const [stInc, faltInc] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_incapacidade_meses,
  );
  const [stPen, faltPen] = evalCarenciaBenefitJs(statusQualidade, contrib, 0);
  const [stRec, faltRec] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_auxilio_reclusao_meses,
  );
  const stApos =
    anosFaltantes === 0 && mesesFaltantesApos === 0 ? "elegivel" : "requer_idade_e_ou_carencia";
  const faltTempoCtc = Math.max(0, inssCfg.carencia_aposentadoria_idade_meses - contrib);

  const tetoBaixaRendaFmt = formatBrlFromCents(toCents(inssCfg.teto_baixa_renda_auxilio_reclusao));
  const beneficios = [
    {
      codigo: "salario_maternidade",
      nome: "Salário-Maternidade (120 dias)",
      carencia_exigida_meses: inssCfg.carencia_salario_maternidade_meses,
      meses_faltantes_carencia: faltMat,
      status: stMat,
      observacao:
        "ADIs 2.110/2.111 (STF) e IN PRES/INSS nº 188/2025: basta 1 contribuição " +
        "válida + qualidade de segurada. Internação pós-parto > 2 semanas prorroga " +
        "o início dos 120 dias após a alta (Lei nº 15.222/2025).",
    },
    {
      codigo: "incapacidade_temporaria",
      nome: "Auxílio por Incapacidade Temporária / Aposentadoria por Incapacidade",
      carencia_exigida_meses: inssCfg.carencia_incapacidade_meses,
      meses_faltantes_carencia: faltInc,
      status: stInc,
      observacao:
        "Exige 12 contribuições em dia + qualidade de segurado. Carência dispensada em " +
        "acidente de qualquer natureza ou doenças graves do art. 151 da Lei 8.213.",
    },
    {
      codigo: "pensao_por_morte",
      nome: "Pensão por Morte aos Dependentes",
      carencia_exigida_meses: 0,
      meses_faltantes_carencia: faltPen,
      status: stPen,
      observacao:
        "Sem carência (depende apenas de qualidade de segurado na data do óbito); " +
        "duração maior que 4 meses para cônjuge exige >= 18 contribuições e >= 2 anos " +
        "de união (Lei 8.213, art. 77, § 2º, V).",
    },
    {
      codigo: "auxilio_reclusao",
      nome: "Auxílio-Reclusão (Baixa Renda)",
      carencia_exigida_meses: inssCfg.carencia_auxilio_reclusao_meses,
      meses_faltantes_carencia: faltRec,
      status: stRec,
      observacao:
        "Exige 24 contribuições + regime fechado + média dos últimos 12 salários " +
        `<= ${tetoBaixaRendaFmt} (Portaria MPS/MF nº 13/2026).`,
    },
    {
      codigo: "aposentadoria_idade",
      nome: `Aposentadoria por Idade (${idadeMin} anos)`,
      carencia_exigida_meses: carenciaApos,
      meses_faltantes_carencia: mesesFaltantesApos,
      status: stApos,
      observacao:
        "Não exige qualidade de segurado na data do pedido (Lei nº 10.666/2003). " +
        "Inclusa no DAS-MEI normal (5% ou 12%), no piso de 1 salário mínimo.",
    },
    {
      codigo: "aposentadoria_tempo_ctc",
      nome: "Aposentadoria por Tempo de Contribuição / CTC (via GPS 1910)",
      carencia_exigida_meses: inssCfg.carencia_aposentadoria_idade_meses,
      meses_faltantes_carencia: faltTempoCtc,
      status: "requer_complementacao_gps_1910",
      observacao:
        `DAS-MEI sem GPS ${inssCfg.gps_codigo_complementacao} NÃO conta para regras ` +
        "de transição por tempo de contribuição nem gera CTC para concurso/RPPS.",
    },
  ];

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): piso de benefícios e base de ` +
        `cálculo em ${formatBrlFromCents(smCents)}.`,
    );
  }
  if (statusQualidade === "perda_qualidade_segurado") {
    alertas.push(
      `PERDA DA QUALIDADE DE SEGURADO: ${semContrib} meses sem contribuir superam o ` +
        `período de graça máximo de ${periodoGracaMax} meses (Lei 8.213 art. 15). Auxílios ` +
        "por incapacidade/maternidade e pensão ficam bloqueados até cumprir metade da " +
        "carência em novos DAS em dia (aposentadoria por idade segue preservada pela " +
        "Lei nº 10.666/2003).",
    );
  } else if (statusQualidade === "periodo_de_graca") {
    alertas.push(
      `Período de graça ativo: restam ${mesesRestantesGraca} mês(es) de cobertura ` +
        `(limite de ${periodoGracaMax} meses). Retome o DAS no vencimento para não perder ` +
        "a qualidade de segurado.",
    );
  } else if (statusQualidade === "sem_contribuicoes_validas") {
    alertas.push(
      "Nenhuma contribuição válida em dia informada: regularize o pagamento pontual no " +
        "PGMEI para ativar a cobertura previdenciária.",
    );
  }

  if (contrib <= 10) {
    alertas.push(
      "Atenção ao Salário-Maternidade (STF Tema 1.502 / dez-2026): embora a IN " +
        "PRES/INSS nº 188/2025 dispense carência de 10 meses, o STF analisa casos com " +
        "pouquíssimas contribuições próximas ao parto. Mantenha comprovação real da " +
        "atividade MEI (CCMEI, notas fiscais, recibos e extratos).",
    );
  }

  if (mesesAtrasados > 0) {
    alertas.push(
      `ARMADILHA DOS ${mesesAtrasados} MESES EM ATRASO / PERDÃO LC 238: DAS pago em atraso após perda de qualidade NÃO conta para carência ` +
        "(LC 123 art. 18-A § 15 e IN PRES/INSS 128 art. 191); competências remitidas pela " +
        "LC nº 238/2026 (Portaria 740/2026) são comunicadas ao INSS e não contam " +
        "automaticamente como tempo contribuído sem recolhimento.",
    );
  }

  const aliqGpsStrPct = centsToFixed(aliqGpsPctCents);
  if (mesesGps > 0) {
    alertas.push(
      `ANTI-MITO DA GPS ${inssCfg.gps_codigo_complementacao} (+${aliqGpsStrPct}% = ` +
        `${formatBrlFromCents(gps1910MCents)}/mês): complementar a alíquota para 20% NÃO aumenta o ` +
        `valor dos benefícios pagos pelo MEI acima de 1 salário mínimo (${formatBrlFromCents(smCents)}); ` +
        "serve apenas para somar tempo de contribuição (regras de transição EC 103) ou " +
        "averbar CTC no serviço público.",
    );
    if (!filiadoAntes) {
      alertas.push(
        "Filiado após 13/11/2019 (EC nº 103/2019): a Reforma da Previdência extinguiu a " +
          "aposentadoria pura por tempo de contribuição para novos filiados; pagar GPS " +
          `${inssCfg.gps_codigo_complementacao} só costuma compensar se você precisar de ` +
          "Certidão de Tempo de Contribuição (CTC) para RPPS.",
      );
    }
    alertas.push(
      `Principal acumulado estimado da GPS ${inssCfg.gps_codigo_complementacao}: ` +
        `${formatBrlFromCents(gpsTotalEstCents)} (${mesesGps} meses). Para ` +
        "competências passadas, calcule multa/SELIC atualizadas no Sistema de Acréscimos " +
        "Legais (SAL) da Receita Federal antes de emitir.",
    );
  }

  if (excedeTeto) {
    alertas.push(
      `SOBREPOSIÇÃO ACIMA DO TETO DO INSS (${formatBrlFromCents(tetoInssCents)}): a soma ` +
        `do salário-base MEI (${formatBrlFromCents(smCents)}) com a contribuição externa ` +
        `(${formatBrlFromCents(salExtCents)}) totaliza ${formatBrlFromCents(salCombinadoCents)}. Conforme a ` +
        "IN RFB nº 2.110/2022, informe os recolhimentos simultâneos para respeitar o teto " +
        "e evitar contribuição sem retorno no benefício.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    tipo_mei: tipoMei,
    sexo,
    salario_minimo_vigente: centsToFixed(smCents),
    teto_inss_vigente: centsToFixed(tetoInssCents),
    aliquota_das_inss_pct: centsToFixed(aliqDasPctCents),
    inss_das_mensal: centsToFixed(inssDasMCents),
    codigo_gps_complementacao: inssCfg.gps_codigo_complementacao,
    aliquota_gps_complementacao_pct: aliqGpsStrPct,
    gps_1910_mensal: centsToFixed(gps1910MCents),
    inss_total_mensal_com_complementacao: centsToFixed(inssTotalMCents),
    meses_a_complementar_gps_1910: mesesGps,
    gps_1910_total_principal_estimado: centsToFixed(gpsTotalEstCents),
    valor_beneficio_base_somente_mei: centsToFixed(smCents),
    status_qualidade_segurado: statusQualidade,
    possui_qualidade_segurado: possuiQualidade,
    periodo_graca_max_meses: periodoGracaMax,
    meses_restantes_periodo_graca: mesesRestantesGraca,
    idade_minima_aposentadoria: idadeMin,
    carencia_aposentadoria_idade_meses: carenciaApos,
    anos_faltantes_idade_aposentadoria: anosFaltantes,
    meses_faltantes_carencia_aposentadoria: mesesFaltantesApos,
    salario_contribuicao_combinado: centsToFixed(salCombinadoCents),
    excede_teto_inss_combinado: excedeTeto,
    beneficios,
    alertas,
    prazos: [
      {
        descricao: "Vencimento mensal do DAS-MEI e prazo normal da GPS 1910 da competência",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991, art. 21 § 3º",
      },
      {
        descricao: "Requerimento do Salário-Maternidade MEI (parto ou adoção)",
        prazo_quantidade: 60,
        unidade: "meses",
        data_limite: null,
        base_legal: "Decreto nº 3.048/1999, art. 93 / prazo prescricional de 5 anos no Meu INSS",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Meu INSS (Extrato CNIS)",
        acao:
          "Baixar o Extrato de Contribuições (CNIS) e conferir se todas as competências do " +
          "DAS-MEI aparecem com o indicador regular (sem marcação de pendência por atraso).",
        documentos_sugeridos: ["Conta gov.br", "CNIS completo (Meu INSS)"],
        url_oficial: "https://meu.inss.gov.br/",
      },
      {
        ordem: 2,
        canal: "Sistema SAL — Receita Federal (se for complementar GPS 1910)",
        acao:
          `Gerar guia no código ${inssCfg.gps_codigo_complementacao} (${aliqGpsStrPct}% sobre ` +
          `${formatBrlFromCents(smCents)} = ${formatBrlFromCents(gps1910MCents)}/mês + SELIC se retroativo) apenas ` +
          "após confirmar no simulador do Meu INSS se há regra de transição ou CTC vantajosa.",
        documentos_sugeridos: [
          "NIT/PIS e competências a complementar",
          "Simulação de aposentadoria no Meu INSS",
        ],
        url_oficial: "https://sal.rfb.gov.br/",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 8.212/1991 & IN PRES/INSS nº 128/2022 (redação IN 212/2026)",
        dispositivo: "Art. 21, §§ 2º e 3º (alíquota 5%/12% e complementação código 1910)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
        resumo:
          "Define o recolhimento simplificado do MEI sem tempo de contribuição e a " +
          "complementação para 20% via código 1910 mantendo 1 salário mínimo.",
      },
      {
        norma: "STF ADIs 2.110 e 2.111, IN PRES/INSS nº 188/2025 & Lei nº 15.222/2025",
        dispositivo: "Dispensa da carência de 10 meses no salário-maternidade e prazo pós-alta",
        url_oficial: "https://www.gov.br/inss/pt-br",
        resumo:
          "Exige 1 contribuição válida + qualidade de segurada para o salário-maternidade " +
          "do MEI, observando acompanhamento do Tema 1.502/STF.",
      },
      {
        norma: "EC nº 103/2019 & Portaria Interministerial MPS/MF nº 13/2026",
        dispositivo: "Arts. 18-19 (62/65 anos e 180/240 meses) e teto INSS R$ 8.475,55",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc103.htm",
        resumo: "Estabelece idades/carências da aposentadoria e piso/teto previdenciário 2026.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 10: Reforma Tributária ME - Simples Unificado (DAS) vs. Regime Híbrido
// ---------------------------------------------------------------------------
export function evaluateReformaTributariaMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const rt = params.reforma_tributaria;

  const validAnexos = new Set(["anexo_1", "anexo_2", "anexo_3", "anexo_5"]);
  const anexo = validAnexos.has(rawInput?.anexo) ? rawInput.anexo : "anexo_3";

  const rawFatCents = toCents(rawInput?.faturamento_mensal ?? "30000.00");
  const fatMCents = rawFatCents > 0n ? rawFatCents : toCents("0.01");

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMCents * 12n;
  const rbt12Cents = rawRbt12Cents > 0n ? rawRbt12Cents : fatMCents * 12n;

  const pctB2bCents = (() => {
    const c = normalizeNonNegCents(rawInput?.percentual_vendas_b2b, "80.00");
    return c > 10000n ? 10000n : c;
  })();
  const pctInsumosCents = (() => {
    const c = normalizeNonNegCents(rawInput?.percentual_insumos_com_credito, "25.00");
    return c > 10000n ? 10000n : c;
  })();
  const faseReforma =
    rawInput?.fase_reforma === "pleno_2033" ? "pleno_2033" : "vigente_2027_2028";

  const hasCustomIva =
    rawInput?.aliquota_iva_personalizada_pct !== undefined &&
    rawInput?.aliquota_iva_personalizada_pct !== null &&
    String(rawInput.aliquota_iva_personalizada_pct).trim() !== "";
  const contabExtraCents = normalizeNonNegCents(
    rawInput?.custo_contabilidade_extra_hibrido_mensal,
    "350.00",
  );

  const faixa = selectSimplesBracket(rbt12Cents, anexo, params);
  const rawDasAnualCents =
    mulScaledHalfUp(rbt12Cents, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
  const aliqEfetivaDasPctCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
  const dasUnificadoCents = divHalfUpBigInt(fatMCents * dasAnualRbt12Cents, rbt12Cents);

  let fracaoSubstPctCents;
  if (faseReforma === "vigente_2027_2028") {
    fracaoSubstPctCents = mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao);
  } else {
    const pisCofinsPct = mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao);
    const icmsIssPct = mulScaledHalfUp(10000n, faixa.icms_iss_reparticao);
    fracaoSubstPctCents = pisCofinsPct + icmsIssPct;
  }

  let aliqIvaPctCents;
  if (hasCustomIva) {
    aliqIvaPctCents = normalizeNonNegCents(rawInput.aliquota_iva_personalizada_pct, "0.00");
    if (aliqIvaPctCents > 4000n) aliqIvaPctCents = 4000n;
  } else if (faseReforma === "vigente_2027_2028") {
    aliqIvaPctCents =
      mulScaledHalfUp(10000n, rt.cbs_aliquota_referencia) +
      mulScaledHalfUp(10000n, rt.ibs_aliquota_referencia);
  } else {
    aliqIvaPctCents =
      mulScaledHalfUp(10000n, rt.cbs_aliquota_plena_2033) +
      mulScaledHalfUp(10000n, rt.ibs_aliquota_plena_2033);
  }

  const receitaB2bCents = divHalfUpBigInt(fatMCents * pctB2bCents, 10000n);
  const baseInsumosCents = divHalfUpBigInt(fatMCents * pctInsumosCents, 10000n);
  const parcelaIbsCbsDasCents = divHalfUpBigInt(dasUnificadoCents * fracaoSubstPctCents, 10000n);

  // Cenario 1: Simples Unificado (IBS/CBS dentro do DAS)
  const cargaUnifPctCents = divHalfUpBigInt(dasUnificadoCents * 10000n, fatMCents);
  const aliqCredUnifPctCents = divHalfUpBigInt(parcelaIbsCbsDasCents * 10000n, fatMCents);
  const credB2bUnifCents = divHalfUpBigInt(parcelaIbsCbsDasCents * pctB2bCents, 10000n);
  const custoLiqB2bUnifCents =
    receitaB2bCents > credB2bUnifCents ? receitaB2bCents - credB2bUnifCents : 0n;

  const cenUnificado = {
    regime: "unificado_das",
    das_mensal: centsToFixed(dasUnificadoCents),
    ibs_cbs_debito_mensal: "0.00",
    ibs_cbs_credito_insumos_mensal: "0.00",
    ibs_cbs_liquido_mensal: "0.00",
    custo_contabilidade_extra_mensal: "0.00",
    custo_total_empresa_mensal: centsToFixed(dasUnificadoCents),
    custo_total_empresa_anual: centsToFixed(dasUnificadoCents * 12n),
    carga_efetiva_empresa_pct: centsToFixed(cargaUnifPctCents),
    aliquota_credito_transferido_b2b_pct: centsToFixed(aliqCredUnifPctCents),
    credito_gerado_cliente_b2b_mensal: centsToFixed(credB2bUnifCents),
    custo_liquido_cliente_b2b_mensal: centsToFixed(custoLiqB2bUnifCents),
  };

  // Cenario 2: Simples Hibrido (IBS/CBS por fora no regime regular)
  const dasResidualCents =
    dasUnificadoCents > parcelaIbsCbsDasCents ? dasUnificadoCents - parcelaIbsCbsDasCents : 0n;
  const ibsCbsDebitoCents = divHalfUpBigInt(fatMCents * aliqIvaPctCents, 10000n);
  const ibsCbsCreditoCents = divHalfUpBigInt(baseInsumosCents * aliqIvaPctCents, 10000n);
  const ibsCbsLiquidoCents =
    ibsCbsDebitoCents > ibsCbsCreditoCents ? ibsCbsDebitoCents - ibsCbsCreditoCents : 0n;
  const custoTotalHibCents = dasResidualCents + ibsCbsLiquidoCents + contabExtraCents;
  const cargaHibPctCents = divHalfUpBigInt(custoTotalHibCents * 10000n, fatMCents);
  const credB2bHibCents = divHalfUpBigInt(ibsCbsDebitoCents * pctB2bCents, 10000n);
  const custoLiqB2bHibCents =
    receitaB2bCents > credB2bHibCents ? receitaB2bCents - credB2bHibCents : 0n;

  const cenHibrido = {
    regime: "hibrido_fora_das",
    das_mensal: centsToFixed(dasResidualCents),
    ibs_cbs_debito_mensal: centsToFixed(ibsCbsDebitoCents),
    ibs_cbs_credito_insumos_mensal: centsToFixed(ibsCbsCreditoCents),
    ibs_cbs_liquido_mensal: centsToFixed(ibsCbsLiquidoCents),
    custo_contabilidade_extra_mensal: centsToFixed(contabExtraCents),
    custo_total_empresa_mensal: centsToFixed(custoTotalHibCents),
    custo_total_empresa_anual: centsToFixed(custoTotalHibCents * 12n),
    carga_efetiva_empresa_pct: centsToFixed(cargaHibPctCents),
    aliquota_credito_transferido_b2b_pct: centsToFixed(aliqIvaPctCents),
    credito_gerado_cliente_b2b_mensal: centsToFixed(credB2bHibCents),
    custo_liquido_cliente_b2b_mensal: centsToFixed(custoLiqB2bHibCents),
  };

  const difCustoCents = custoTotalHibCents - dasUnificadoCents;
  const credExtraB2bCents =
    credB2bHibCents > credB2bUnifCents ? credB2bHibCents - credB2bUnifCents : 0n;
  const saldoCompMCents = credExtraB2bCents - difCustoCents;
  const saldoCompACents = saldoCompMCents * 12n;

  const tetoSimplesCents = toCents(sn.teto_anual_simples);
  const sublimiteCents = toCents(sn.sublimite_iss_icms);
  const acimaSublimite = rbt12Cents > sublimiteCents;

  let regimeRec;
  if (custoTotalHibCents <= dasUnificadoCents) {
    regimeRec = "simples_hibrido_fora_das";
  } else if (pctB2bCents >= 5000n && saldoCompMCents > 0n) {
    regimeRec = "avaliar_renegociacao_b2b";
  } else {
    regimeRec = "simples_unificado_das";
  }

  const alertas = [];
  if (!rt.hibrido_vigente) {
    alertas.push(
      "ANO DE TESTE EM 2026: optantes pelo Simples Nacional e MEI estão dispensados do " +
        "recolhimento teste de 0,9% CBS + 0,1% IBS em 2026 (LC nº 214/2025, art. 348). " +
        "A opção pelo regime híbrido passa a produzir efeitos a partir de 2027 (simulação " +
        "projeta a carga de 2027-2028 ou 2033+).",
    );
  }
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): alíquotas de referência ` +
        "(CBS 8,8% / IBS 0,1% em 2027-2028 ou 26,5% pleno em 2033) são estimativas oficiais " +
        "editáveis até resolução definitiva do Senado Federal / Comitê Gestor.",
    );
  }
  if (rbt12Cents > tetoSimplesCents) {
    alertas.push(
      `ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada (${formatBrlFromCents(rbt12Cents)}) ` +
        `ultrapassa o teto de ${formatBrlFromCents(tetoSimplesCents)}, gerando exclusão do ` +
        "Simples Nacional e migração obrigatória para Lucro Presumido ou Real.",
    );
  } else if (acimaSublimite) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteCents)}): com RBT12 de ` +
        `${formatBrlFromCents(rbt12Cents)}, ICMS/ISS/IBS já saem obrigatoriamente do DAS na 6ª faixa, ` +
        "reduzindo a fração unificada e aproximando os regimes.",
    );
  }
  if (pctB2bCents < 3000n) {
    alertas.push(
      `CARTEIRA PREDOMINANTEMENTE B2C (${centsToFixed(pctB2bCents)}% B2B): vendas ao consumidor final não ` +
        "exigem transferência de crédito de IBS/CBS. Permanecer no Simples Unificado (Dentro " +
        "do DAS) evita elevar a alíquota na ponta final.",
    );
  }
  alertas.push(
    "Regra crítica de créditos na Reforma: folha de pagamento e pró-labore NÃO geram " +
      "crédito de IBS/CBS. Empresas de serviços com poucos insumos tributados tendem a " +
      "pagar mais no Regime Híbrido se não houver repasse ou exigência de crédito B2B.",
  );
  if (regimeRec === "avaliar_renegociacao_b2b") {
    alertas.push(
      "VANTAGEM COMPETITIVA B2B NO HÍBRIDO: embora o custo direto da ME suba " +
        `${formatBrlFromCents(difCustoCents)}/mês no Híbrido, seus clientes PJ (regime regular) ` +
        `aproveitam ${formatBrlFromCents(credExtraB2bCents)}/mês de crédito extra (saldo competitivo ` +
        `positivo de ${formatBrlFromCents(saldoCompMCents)}/mês). Avalie renegociar preço/contrato ` +
        "B2B antes da janela semestral.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    hibrido_vigente_na_data: Boolean(rt.hibrido_vigente),
    fase_reforma: faseReforma,
    anexo,
    faturamento_mensal: centsToFixed(fatMCents),
    rbt12_utilizada: centsToFixed(rbt12Cents),
    receita_b2b_mensal: centsToFixed(receitaB2bCents),
    base_insumos_com_credito_mensal: centsToFixed(baseInsumosCents),
    aliquota_efetiva_das_cheio_pct: centsToFixed(aliqEfetivaDasPctCents),
    fracao_das_substituida_pct: centsToFixed(fracaoSubstPctCents),
    aliquota_iva_externa_utilizada_pct: centsToFixed(aliqIvaPctCents),
    acima_sublimite_icms_iss: acimaSublimite,
    cenario_unificado_das: cenUnificado,
    cenario_hibrido_fora_das: cenHibrido,
    diferenca_custo_empresa_mensal_hibrido_menos_unificado: centsToFixed(difCustoCents),
    credito_extra_b2b_hibrido_mensal: centsToFixed(credExtraB2bCents),
    saldo_competitivo_b2b_mensal: centsToFixed(saldoCompMCents),
    saldo_competitivo_b2b_anual: centsToFixed(saldoCompACents),
    regime_recomendado: regimeRec,
    janela_opcao_1_semestre: rt.janela_opcao_1_semestre,
    janela_opcao_2_semestre: rt.janela_opcao_2_semestre,
    alertas,
    prazos: [
      {
        descricao:
          "1ª janela semestral de opção/desistência do Regime Híbrido " +
          `(efeitos no 1º semestre seguinte): ${rt.janela_opcao_1_semestre}`,
        prazo_quantidade: 9,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 190/2026, art. 40-D e LC nº 214/2025, art. 41 § 3º",
      },
      {
        descricao:
          "2ª janela semestral de opção/desistência do Regime Híbrido " +
          `(efeitos a partir de julho): ${rt.janela_opcao_2_semestre}`,
        prazo_quantidade: 3,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 190/2026, art. 40-D (irretratável dentro do semestre)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal do Simples Nacional (Opção Híbrida IBS/CBS)",
        acao:
          "Registrar ou cancelar a opção pelo recolhimento de IBS/CBS por fora do DAS " +
          "exclusivamente dentro das janelas de março (para 2º semestre) ou setembro (para " +
          "o 1º semestre do ano seguinte).",
        documentos_sugeridos: [
          "Levantamento % vendas B2B (clientes no Lucro Real/Presumido) vs. B2C",
          "Extrato de despesas/insumos com NF-e ou NFS-e que geram crédito",
        ],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
      {
        ordem: 2,
        canal: "ERP / Emissor de NF-e e NFS-e Nacional",
        acao:
          "Caso opte pelo Regime Híbrido, parametrizar destaque em nota e apuração " +
          "assistida de IBS/CBS no sistema e revisar cláusulas de preço bruto/líquido " +
          "nos contratos B2B.",
        documentos_sugeridos: ["Leiaute NF-e / NFS-e com campos IBS e CBS"],
        url_oficial: "https://www.nfse.gov.br/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 214/2025 (Reforma Tributária do Consumo)",
        dispositivo: "Arts. 41 § 3º, 343-347, 516-519 e Anexos XVIII-XXII",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo:
          "Institui IBS e CBS, prevê a opção semestral pelo regime híbrido no Simples " +
          "Nacional e limita a transferência de crédito no Simples Unificado ao efetivo " +
          "embutido no DAS.",
      },
      {
        norma: "Resolução CGSN nº 190/2026 e nº 196/2026",
        dispositivo: "Art. 40-D (janelas semestrais) e segregação PGDAS-D",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo:
          "Regulamenta as janelas de março e setembro para exercer ou cancelar a apuração " +
          "regular de IBS/CBS por fora do DAS.",
      },
      {
        norma: "LC nº 123/2006 (Anexos I, II, III e V)",
        dispositivo: "Art. 13-A (sublimite R$ 3,6M) e percentuais de repartição",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define a partilha de PIS/COFINS e ICMS/ISS dentro de cada faixa do DAS para " +
          "abatimento no regime híbrido.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 11: Exportação de Serviços MEI & ME (USD/EUR/GBP & IOF 0%)
// ---------------------------------------------------------------------------
export function evaluateExportacaoServicos(
  rawInput,
  paramsPayload,
  catalog,
  referenceDate = null,
) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const sn = params.simples_nacional;
  const rt = params.reforma_tributaria;

  const validPortes = new Set(["mei", "me_anexo_3", "me_anexo_5"]);
  const porte = validPortes.has(rawInput?.porte) ? rawInput.porte : "me_anexo_3";
  const validMoedas = new Set(["USD", "EUR", "GBP"]);
  const moeda = validMoedas.has(rawInput?.moeda) ? rawInput.moeda : "USD";
  const ocupacaoConsulta = String(rawInput?.ocupacao_consulta ?? "").trim();

  const rawValFxCents = toCents(rawInput?.valor_mensal_moeda_estrangeira ?? "3000.00");
  const valFxCents = rawValFxCents > 0n ? rawValFxCents : toCents("0.01");

  const rawCotCents = toCents(rawInput?.cotacao_cambio ?? "5.80");
  const cotacaoCents =
    rawCotCents > 0n ? (rawCotCents > 10000n ? 10000n : rawCotCents) : toCents("0.01");

  const receitaBrutaMCents = divHalfUpBigInt(valFxCents * cotacaoCents, 100n);
  const receitaBrutaACents = receitaBrutaMCents * 12n;

  const spreadPctCents = (() => {
    const c = normalizeNonNegCents(rawInput?.spread_cambio_pct, "1.00");
    return c > 2000n ? 2000n : c;
  })();
  const iofPctCents = (() => {
    const c = normalizeNonNegCents(rawInput?.iof_cambio_pct, "0.00");
    return c > 1000n ? 1000n : c;
  })();
  const tarifaCents = normalizeNonNegCents(rawInput?.tarifa_fixa_remessa_brl, "0.00");

  const custoSpreadCents = divHalfUpBigInt(receitaBrutaMCents * spreadPctCents, 10000n);
  const custoIofCents = divHalfUpBigInt(receitaBrutaMCents * iofPctCents, 10000n);
  const custoCambialCents = custoSpreadCents + custoIofCents + tarifaCents;
  const valorCreditadoCents =
    receitaBrutaMCents > custoCambialCents ? receitaBrutaMCents - custoCambialCents : 0n;

  const resultadoExterior =
    rawInput?.resultado_verificado_no_exterior !== undefined
      ? Boolean(rawInput.resultado_verificado_no_exterior)
      : true;

  let ocupacaoVedadaMei = false;
  let ocupacaoVedadaMotivo = null;
  if (ocupacaoConsulta.length > 0 && catalog) {
    const cnaeRes = evaluateCnaeMei(
      { consulta: ocupacaoConsulta, limite_resultados: 1 },
      paramsPayload,
      catalog,
      referenceDate,
    );
    ocupacaoVedadaMei = Boolean(cnaeRes.provavel_vedado);
    if (ocupacaoVedadaMei && (cnaeRes.vedadas_relacionadas ?? []).length > 0) {
      ocupacaoVedadaMotivo = cnaeRes.vedadas_relacionadas[0].motivo_vedacao;
    }
  }

  let fracaoIsentaPctCents = 0n;
  let aliqDomPctCents = 0n;
  let aliqExpPctCents = 0n;
  let dasSemIsencaoCents = 0n;
  let dasComIsencaoCents = 0n;
  let economiaMensalCents = 0n;
  let proLaboreCents = 0n;
  let inssPlCents = 0n;
  let irrfPlCents = 0n;
  let contabAplicadoCents = 0n;
  let tetoAplicavelCents = 0n;

  if (porte === "mei") {
    const dasFixoCents = mulScaledHalfUp(smCents, mei.inss_aliquota_geral) + toCents(mei.iss_fixo);
    fracaoIsentaPctCents = 0n;
    dasSemIsencaoCents = dasFixoCents;
    dasComIsencaoCents = dasFixoCents;
    economiaMensalCents = 0n;
    aliqDomPctCents =
      receitaBrutaMCents > 0n ? divHalfUpBigInt(dasFixoCents * 10000n, receitaBrutaMCents) : 0n;
    aliqExpPctCents = aliqDomPctCents;
    tetoAplicavelCents = toCents(mei.limite_anual_geral);
  } else {
    const anexo = porte === "me_anexo_3" ? "anexo_3" : "anexo_5";
    const hasRbt12 =
      rawInput?.rbt12_atual !== undefined &&
      rawInput?.rbt12_atual !== null &&
      String(rawInput.rbt12_atual).trim() !== "";
    let rbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : receitaBrutaACents;
    if (rbt12Cents <= 0n) rbt12Cents = 1n;

    const faixa = selectSimplesBracket(rbt12Cents, anexo, params);
    const rawDasAnualCents =
      mulScaledHalfUp(rbt12Cents, faixa.aliquota) - toCents(faixa.deducao);
    const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
    aliqDomPctCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
    dasSemIsencaoCents = divHalfUpBigInt(receitaBrutaMCents * dasAnualRbt12Cents, rbt12Cents);

    fracaoIsentaPctCents =
      mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao) +
      mulScaledHalfUp(10000n, faixa.icms_iss_reparticao);

    if (resultadoExterior) {
      economiaMensalCents = divHalfUpBigInt(dasSemIsencaoCents * fracaoIsentaPctCents, 10000n);
      dasComIsencaoCents = dasSemIsencaoCents - economiaMensalCents;
    } else {
      economiaMensalCents = 0n;
      dasComIsencaoCents = dasSemIsencaoCents;
    }
    aliqExpPctCents =
      receitaBrutaMCents > 0n
        ? divHalfUpBigInt(dasComIsencaoCents * 10000n, receitaBrutaMCents)
        : 0n;

    const hasPl =
      rawInput?.pro_labore_mensal !== undefined &&
      rawInput?.pro_labore_mensal !== null &&
      String(rawInput.pro_labore_mensal).trim() !== "";
    proLaboreCents = hasPl ? normalizeNonNegCents(rawInput.pro_labore_mensal, "0.00") : smCents;
    const tetoInssCents = toCents(params.inss.teto_mensal);
    const baseInssCents = proLaboreCents < tetoInssCents ? proLaboreCents : tetoInssCents;
    inssPlCents = mulScaledHalfUp(baseInssCents, sn.inss_pro_labore_aliquota);
    irrfPlCents = computeMonthlyIrrfCents(proLaboreCents, inssPlCents, 0, params.irpf).irrfDevidoCents;
    contabAplicadoCents = normalizeNonNegCents(rawInput?.custo_contabilidade_mensal, "350.00");
    tetoAplicavelCents = toCents(sn.teto_exportacao_adicional_simples);
  }

  const excedeTeto = receitaBrutaACents > tetoAplicavelCents;
  const tributosTotaisCents = dasComIsencaoCents + inssPlCents + irrfPlCents;
  const economiaAnualCents = economiaMensalCents * 12n;
  const liquidoMensalCents = valorCreditadoCents - tributosTotaisCents - contabAplicadoCents;
  const liquidoAnualCents = liquidoMensalCents * 12n;
  const cargaCombinadaPctCents =
    receitaBrutaMCents > 0n
      ? divHalfUpBigInt(
          (custoCambialCents + tributosTotaisCents + contabAplicadoCents) * 10000n,
          receitaBrutaMCents,
        )
      : 0n;

  const tetoMeiFmt = formatBrlFromCents(toCents(mei.limite_anual_geral));
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo em ` +
        `${formatBrlFromCents(smCents)} e teto MEI em ${tetoMeiFmt}.`,
    );
  }
  if (porte === "mei" && ocupacaoVedadaMei) {
    alertas.push(
      `ATIVIDADE CRÍTICA VEDADA AO MEI ('${ocupacaoConsulta}'): profissões intelectuais e de TI ` +
        "não podem operar no MEI pelo Anexo XI. Abra como Microempresa (SLU/LTDA) com " +
        "Fator R >= 28% no Anexo III (~3,05% de DAS na 1ª faixa após isenção de exportação).",
    );
  } else if (porte !== "mei" && ocupacaoVedadaMei) {
    alertas.push(
      `Atividade confirmada fora do MEI ('${ocupacaoConsulta}'): enquadramento como Microempresa ` +
        "está juridicamente adequado para prestação regular de serviços ao exterior.",
    );
  }
  if (excedeTeto) {
    if (porte === "mei") {
      alertas.push(
        `ESTOURO DO TETO DO MEI: receita anual em reais (${formatBrlFromCents(receitaBrutaACents)}) ` +
          `ultrapassa o teto de ${formatBrlFromCents(tetoAplicavelCents)} — na exportação, o MEI não possui ` +
          "teto adicional separado como a ME; avalie migrar para Microempresa.",
      );
    } else {
      alertas.push(
        `ESTOURO DO LIMITE ADICIONAL DE EXPORTAÇÃO: receita externa (${formatBrlFromCents(receitaBrutaACents)}) ` +
          `ultrapassa o teto exclusivo de ${formatBrlFromCents(tetoAplicavelCents)} da LC 123 art. 3º § 14.`,
      );
    }
  }
  if (porte === "mei") {
    alertas.push(
      "Regra do DAS fixo no MEI: diferentemente da Microempresa (que reduz o DAS no PGDAS-D " +
        "ao exportar), o DAS mensal fixo do MEI (5% SM + R$ 5,00 ISS) NÃO sofre abatimento na " +
        "exportação de serviços.",
    );
  } else if (porte === "me_anexo_5") {
    alertas.push(
      "DICA DO FATOR R (>= 28%): nesta faixa de exportação, manter pró-labore >= 28% do " +
        "faturamento migra a ME do Anexo V para o Anexo III, reduzindo o DAS de exportação de " +
        "~10,67% para apenas ~3,05% na 1ª faixa (consulte a ferramenta 8).",
    );
  }
  if (!resultadoExterior) {
    alertas.push(
      "SEM ISENÇÃO (RESULTADO NO BRASIL): pela LC nº 116/2003 art. 2º parágrafo único, " +
        "quando o resultado do serviço se verifica no país, não se aplicam as imunidades/isenções " +
        "de ISS, PIS e COFINS sobre a receita cambial.",
    );
  }
  if (iofPctCents > 0n) {
    alertas.push(
      "ATENÇÃO AO IOF CÂMBIO (DECRETO 6.306 ART. 15-B, I): o ingresso de divisas decorrente " +
        "de exportação de serviços tem alíquota ZERO (0,00%) de IOF! Confira a classificação " +
        "da ordem de pagamento/invoice no banco ou plataforma para não pagar IOF indevido.",
    );
  }
  if (rt.hibrido_vigente) {
    alertas.push(
      "Imunidade garantida na Reforma Tributária (LC nº 214/2025, art. 79): em 2027+, a " +
        "exportação de serviços com resultado no exterior mantém imunidade integral também " +
        "quanto ao IBS e à CBS (inclusive no Regime Híbrido).",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    moeda,
    valor_mensal_moeda_estrangeira: centsToFixed(valFxCents),
    cotacao_cambio: centsToFixed(cotacaoCents),
    receita_bruta_mensal_brl: centsToFixed(receitaBrutaMCents),
    receita_bruta_anual_brl: centsToFixed(receitaBrutaACents),
    custo_spread_cambio_mensal: centsToFixed(custoSpreadCents),
    custo_iof_cambio_mensal: centsToFixed(custoIofCents),
    tarifa_fixa_remessa_brl: centsToFixed(tarifaCents),
    custo_cambial_total_mensal: centsToFixed(custoCambialCents),
    valor_creditado_conta_brl: centsToFixed(valorCreditadoCents),
    resultado_verificado_no_exterior: resultadoExterior,
    fracao_das_isenta_exportacao_pct: centsToFixed(fracaoIsentaPctCents),
    aliquota_efetiva_domestica_pct: centsToFixed(aliqDomPctCents),
    aliquota_efetiva_exportacao_pct: centsToFixed(aliqExpPctCents),
    das_sem_isencao_exportacao_mensal: centsToFixed(dasSemIsencaoCents),
    das_com_isencao_exportacao_mensal: centsToFixed(dasComIsencaoCents),
    economia_tributaria_exportacao_mensal: centsToFixed(economiaMensalCents),
    economia_tributaria_exportacao_anual: centsToFixed(economiaAnualCents),
    pro_labore_utilizado_mensal: centsToFixed(proLaboreCents),
    inss_pro_labore_mensal: centsToFixed(inssPlCents),
    irrf_pro_labore_mensal: centsToFixed(irrfPlCents),
    tributos_totais_mensais: centsToFixed(tributosTotaisCents),
    custo_contabilidade_aplicado: centsToFixed(contabAplicadoCents),
    valor_liquido_mensal_brl: centsToFixed(liquidoMensalCents),
    valor_liquido_anual_brl: centsToFixed(liquidoAnualCents),
    carga_total_combinada_pct: centsToFixed(cargaCombinadaPctCents),
    teto_anual_aplicavel: centsToFixed(tetoAplicavelCents),
    excede_teto_enquadramento: excedeTeto,
    ocupacao_vedada_mei: ocupacaoVedadaMei,
    ocupacao_vedada_motivo: ocupacaoVedadaMotivo,
    alertas,
    prazos: [
      {
        descricao: "Emissão da NFS-e Nacional de Exportação e fechamento da ordem de câmbio/invoice",
        prazo_quantidade: 30,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 106 / Padrão Portal Nacional NFS-e",
      },
      {
        descricao: "Segregação de receita de exportação no PGDAS-D (ME) até o dia 20 do mês seguinte",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 40 e LC nº 123/2006, art. 18 § 14",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal Nacional da NFS-e (Emitir NFS-e de Exportação)",
        acao:
          "Emitir a Nota Fiscal de Serviço Eletrônica indicando tomador domiciliado no " +
          "exterior, código do país, moeda estrangeira e vinculação ao resultado no exterior.",
        documentos_sugeridos: ["Contrato / Service Agreement ou Invoice comercial em USD/EUR/GBP"],
        url_oficial: "https://www.nfse.gov.br/",
      },
      {
        ordem: 2,
        canal: "PGDAS-D / Banco ou Corretora de Câmbio Autorizada BACEN",
        acao:
          "No fechamento do câmbio, exigir natureza de 'Exportação de Serviços' (IOF 0,00%) " +
          "e, se Microempresa, segregar a receita como 'Prestação de serviços para o " +
          "exterior' no PGDAS-D para abater ISS, PIS e COFINS do DAS.",
        documentos_sugeridos: ["Comprovante de Liquidação de Câmbio / SWIFT", "Recibo PGDAS-D"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 116/2003 & LC nº 123/2006",
        dispositivo: "Art. 2º, I / par. único (ISS) e art. 3º § 14 + art. 18 § 14 (Simples)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Estabelece isenção de ISS, PIS e COFINS na exportação de serviços com resultado " +
          "no exterior e concede teto adicional exclusivo de exportação para ME/EPP.",
      },
      {
        norma: "Decreto nº 6.306/2007 (Regulamento do IOF)",
        dispositivo: "Art. 15-B, inciso I (IOF Câmbio = 0%)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
        resumo:
          "Fixa alíquota zero de IOF nas operações de câmbio relativas ao ingresso de " +
          "receitas de exportação de bens e serviços.",
      },
      {
        norma: "LC nº 214/2025 (Reforma Tributária)",
        dispositivo: "Art. 79 (Imunidade de IBS e CBS nas exportações)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo: "Assegura imunidade de IBS e CBS na exportação de serviços para o exterior.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 12: Conflitos do MEI (CLT, Seguro-Desemprego, Bolsa Família & Cargos)
// ---------------------------------------------------------------------------
const LINKS_DIREITOS_BR = [
  "https://vstiago.github.io/direitos-br/seguro-desemprego/",
  "https://vstiago.github.io/direitos-br/bolsa-familia/",
  "https://vstiago.github.io/direitos-br/salario-liquido/",
  "https://vstiago.github.io/direitos-br/rescisao/",
  "https://vstiago.github.io/direitos-br/inss/",
];

export function evaluateConflitosMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const inssCfg = params.inss;
  const assist = params.assistencia;

  const possuiClt = Boolean(rawInput?.possui_emprego_clt);
  const tipoMei = rawInput?.tipo_mei === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const pediuSeguro = Boolean(rawInput?.demitido_sem_justa_causa_ou_pedindo_seguro);
  const meiFaturou = Boolean(rawInput?.mei_teve_faturamento_recente);
  const recebeBf = Boolean(rawInput?.recebe_bolsa_familia);
  const pessoasFamilia = clampInt(rawInput?.pessoas_na_familia, 3, 1, 20);
  const rendaOutrasCents = normalizeNonNegCents(
    rawInput?.renda_familiar_outras_fontes_mensal,
    "0.00",
  );
  const lucroMeiCents = normalizeNonNegCents(rawInput?.lucro_mensal_mei_estimado, "0.00");
  const socioOutra = Boolean(rawInput?.socio_titular_outra_empresa);
  const possuiFilial = Boolean(rawInput?.possui_filial);
  const servFederal = Boolean(rawInput?.servidor_publico_federal);
  const servLocal = Boolean(rawInput?.servidor_estadual_ou_municipal);
  const benIncapBpc = Boolean(rawInput?.recebe_beneficio_inss_incapacidade_ou_bpc);
  const pensApos = Boolean(rawInput?.pensionista_ou_aposentado_idade);

  const aliquotaDas =
    tipoMei === "mei_caminhoneiro" ? mei.inss_aliquota_caminhoneiro : mei.inss_aliquota_geral;
  const dasInssCents = mulScaledHalfUp(smCents, aliquotaDas);
  const salCltCents = possuiClt
    ? normalizeNonNegCents(rawInput?.salario_bruto_clt_mensal, "0.00")
    : 0n;
  const salCombCents = salCltCents + smCents;
  const tetoInssCents = toCents(inssCfg.teto_mensal);
  const excedeTeto = possuiClt && salCombCents > tetoInssCents;
  const excedenteTetoCents = excedeTeto ? salCombCents - tetoInssCents : 0n;

  const podeSerMei = !(socioOutra || possuiFilial || servFederal);

  let sdStatus;
  let checklistSd;
  if (!pediuSeguro) {
    sdStatus = "nao_aplicavel";
    checklistSd = [];
  } else if (!meiFaturou) {
    sdStatus = "provavel_bloqueio_com_recurso";
    checklistSd = [
      "1. Separar a última DASN-SIMEI entregue ZERADA (ou comprovante de baixa CCMEI) para comprovar ausência de renda própria no CNPJ.",
      "2. Reunir extratos bancários e demonstrar ausência de notas fiscais (NFS-e/NF-e) emitidas após a data de dispensa.",
      "3. Guardar o TRCT (Termo de Rescisão), o Requerimento de Seguro-Desemprego e a tela com o motivo de bloqueio (código 551).",
      `4. Protocolar Recurso Administrativo pela Carteira de Trabalho Digital ou Portal Gov.br em até ${assist.seguro_desemprego_prazo_recurso_dias} dias da notificação (Res. CODEFAT nº 957/2022).`,
      "5. Acompanhar o resultado no aplicativo Carteira de Trabalho Digital / Emprega Brasil até a liberação das parcelas.",
    ];
  } else {
    sdStatus = "inelegivel_renda_propria";
    checklistSd = [
      "1. A Lei nº 7.998/1990 (art. 3º, V) impede o Seguro-Desemprego a quem possui renda própria de qualquer natureza suficiente à manutenção.",
      "2. Com faturamento no MEI, o cruzamento automático bloqueia ou indefere o pedido por presunção de renda própria ativa.",
      "3. Se a receita foi eventual e comprovadamente insuficiente ao sustento, junte livro-caixa, extratos bancários e DASN-SIMEI em recurso administrativo.",
      `4. Prazo legal para recurso administrativo (Res. CODEFAT nº 957/2022): ${assist.seguro_desemprego_prazo_recurso_dias} dias contados da notificação.`,
      "5. Se encerrou as atividades como autônomo antes da demissão, avalie formalizar a baixa gratuita do CNPJ MEI no Portal do Empreendedor (.gov.br).",
    ];
  }

  const rendaTotalFamCents = rendaOutrasCents + lucroMeiCents + salCltCents;
  const rendaPerCapitaCents = divHalfUpBigInt(rendaTotalFamCents, BigInt(pessoasFamilia));
  const bfLimCents = toCents(assist.bolsa_familia_limite_per_capita);
  const bfProtCents = toCents(assist.bolsa_familia_regra_protecao_limite);

  let bfStatus;
  if (!recebeBf) {
    bfStatus = "nao_aplicavel";
  } else if (rendaPerCapitaCents <= bfLimCents) {
    bfStatus = "mantem_integral";
  } else if (rendaPerCapitaCents <= bfProtCents) {
    bfStatus = "regra_protecao_50_pct";
  } else {
    bfStatus = "acima_limite_desligamento";
  }

  const matriz = [];

  if (socioOutra || possuiFilial) {
    const partes = [];
    if (socioOutra) partes.push("sócio, titular ou administrador de outra empresa");
    if (possuiFilial) partes.push("possui filial");
    matriz.push({
      tema: "Impedimentos Societários & Filial (LC 123 art. 18-A § 4º)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        `IMPEDIMENTO LEGAL NO SIMEI (${partes.join(" e ")}): a LC nº 123/2006 (art. 18-A, § 4º) ` +
        "proíbe que o MEI tenha filial ou participe de outro CNPJ como titular, sócio ou adm.",
      acao_recomendada:
        "Regularize antes da opção ou migre para Microempresa (ME) no Simples Nacional para " +
        "evitar desenquadramento retroativo.",
      link_direitos_br: null,
    });
  } else {
    matriz.push({
      tema: "Impedimentos Societários & Filial (LC 123 art. 18-A § 4º)",
      status: "compativel",
      resumo:
        "Sem impedimento societário ou filial: titular atua em estabelecimento único sem " +
        "participação em outro CNPJ (LC nº 123/2006 art. 18-A, § 4º).",
      acao_recomendada: "Manter cadastro sem filiais e sem ingresso no quadro societário de outras EPs.",
      link_direitos_br: null,
    });
  }

  if (servFederal) {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "VEDAÇÃO PARA SERVIDOR FEDERAL: a Lei nº 8.112/1990 (art. 117, X) proíbe o servidor " +
        "público federal da ativa de exercer comércio ou atuar como empresário individual MEI.",
      acao_recomendada:
        "Não abra nem mantenha MEI enquanto estiver na ativa federal para não responder a " +
        "Processo Administrativo Disciplinar (PAD).",
      link_direitos_br: null,
    });
  } else if (servLocal) {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "atencao",
      resumo:
        "ATENÇÃO AO ESTATUTO LOCAL: servidores estaduais ou municipais seguem regime próprio " +
        "(muitos estatutos estaduais/municipais replicam a proibição do art. 117, X).",
      acao_recomendada:
        "Verifique o Estatuto dos Servidores do seu ente federativo e consulte o RH/Corregedoria " +
        "antes de abrir ou movimentar CNPJ MEI.",
      link_direitos_br: null,
    });
  } else {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "compativel",
      resumo:
        "Sem restrição funcional informada por vínculo estatutário federal, estadual ou " +
        "municipal.",
      acao_recomendada: "Nenhuma restrição de cargo público identificada para os parâmetros informados.",
      link_direitos_br: null,
    });
  }

  if (!possuiClt) {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "compativel",
      resumo:
        "A legislação permite acumular emprego com carteira assinada (CLT) e MEI sem perda " +
        "automática do emprego nem impedimento cadastral.",
      acao_recomendada:
        "Se vier a assinar carteira CLT, mantenha os DAS-MEI mensais em dia e verifique " +
        "eventual cláusula contratual de não concorrência.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  } else if (excedeTeto) {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "atencao",
      resumo:
        `CLT + MEI é permitido, porém a soma das bases (${formatBrlFromCents(salCltCents)} CLT + ` +
        `${formatBrlFromCents(smCents)} MEI = ${formatBrlFromCents(salCombCents)}) supera o teto do INSS ` +
        `(${formatBrlFromCents(tetoInssCents)}) em ${formatBrlFromCents(excedenteTetoCents)}/mês.`,
      acao_recomendada:
        "Como o INSS do MEI integra o DAS fixo, avalie pedido de restituição de excesso ao " +
        "INSS (PER/DCOMP) e confira seu salário líquido no direitos-br.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  } else {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "compativel",
      resumo:
        `CLT + MEI 100% compatíveis: soma das bases (${formatBrlFromCents(salCombCents)}) fica ` +
        `dentro do teto do INSS (${formatBrlFromCents(tetoInssCents)}), reforçando o histórico previdenciário.`,
      acao_recomendada:
        "Mantenha o DAS-MEI em dia mesmo nos meses de férias ou afastamentos e evite " +
        "prestar serviço concorrente ao empregador.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  }

  if (sdStatus === "nao_aplicavel") {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "compativel",
      resumo:
        "Pedido de Seguro-Desemprego não marcado. Importante: manter CNPJ MEI ativo costuma " +
        "gerar trava preventiva automática quando há dispensa sem justa causa.",
      acao_recomendada:
        "Mantenha a DASN-SIMEI rigorosamente em dia e guardada caso precise comprovar " +
        "inatividade em futuro recurso do Seguro-Desemprego.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  } else if (sdStatus === "provavel_bloqueio_com_recurso") {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "atencao",
      resumo:
        "BLOQUEIO PREVENTIVO PROVÁVEL COM DIREITO A RECURSO: o sistema bloqueia pelo CNPJ ativo " +
        "(motivo 551), mas o MEI SEM renda própria tem direito às parcelas provando inatividade.",
      acao_recomendada:
        `Protocole recurso em até ${assist.seguro_desemprego_prazo_recurso_dias} dias na CTPS ` +
        "Digital anexando DASN-SIMEI zerada, extratos bancários e TRCT.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  } else {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "RISCO ALTO DE INDEFERIMENTO: havendo faturamento recente no MEI, presume-se renda " +
        "própria ativa (Lei nº 7.998/1990 art. 3º, V), impedindo o Seguro-Desemprego.",
      acao_recomendada:
        "Recorra apenas se a receita eventual tiver sido insuficientemente baixa e comprovada; " +
        "não movimente o CNPJ nem receba parcelas sem documentação.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  }

  if (bfStatus === "nao_aplicavel") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.084/2025)",
      status: "compativel",
      resumo:
        "Ter CNPJ MEI não impede Bolsa Família nem CadÚnico: o critério único é a renda " +
        `per capita familiar (calculada em ${formatBrlFromCents(rendaPerCapitaCents)}/pessoa).`,
      acao_recomendada:
        "No CadÚnico, informe sempre o lucro líquido mensal real do negócio (não apenas o " +
        "faturamento bruto) junto ao CRAS.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else if (bfStatus === "mantem_integral") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.084/2025)",
      status: "compativel",
      resumo:
        `BOLSA FAMÍLIA MANTIDO A 100%: renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} ` +
        `permanece até o limite integral de ${formatBrlFromCents(bfLimCents)} por pessoa.`,
      acao_recomendada: "Manter CadÚnico atualizado no CRAS e condicionalidades escolares/vacinais.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else if (bfStatus === "regra_protecao_50_pct") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.084/2025)",
      status: "atencao",
      resumo:
        `REGRA DE PROTEÇÃO (50%): renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} está ` +
        `entre ${formatBrlFromCents(bfLimCents)} e ${formatBrlFromCents(bfProtCents)}; a família recebe metade do ` +
        `benefício por até ${assist.bolsa_familia_regra_protecao_meses} meses.`,
      acao_recomendada:
        "Atualize a renda no CadÚnico com transparência; se a renda cair depois, volta a 100%.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.084/2025)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        `ACIMA DO TETO DE PROTEÇÃO: renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} supera ` +
        `o limite de ${formatBrlFromCents(bfProtCents)} (Portaria MDS nº 1.084/2025), gerando desligamento.`,
      acao_recomendada:
        `Se a renda voltar a cair até ${formatBrlFromCents(bfLimCents)}, acione o Retorno Garantido no ` +
        "CRAS com prioridade por até 36 meses.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  }

  if (benIncapBpc) {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "RISCO CRÍTICO DE CESSAÇÃO/DEVOLUÇÃO: formalizar ou faturar no MEI durante auxílio-" +
        "doença, aposentadoria por invalidez ou BPC-LOAS leva ao corte do benefício.",
      acao_recomendada:
        "Suspenda a abertura ou dê baixa no MEI se não estiver apto ao trabalho; consulte o " +
        "INSS antes de qualquer recolhimento.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  } else if (pensApos) {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "compativel",
      resumo:
        "Aposentado por idade/tempo ou pensionista pode ser MEI sem perder o benefício, mas " +
        "continua obrigado a pagar o DAS-MEI normalmente.",
      acao_recomendada:
        "Acompanhe apenas a soma dos rendimentos para verificar obrigatoriedade de IRPF na " +
        "ferramenta 7.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  } else {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "compativel",
      resumo: "Sem conflito com benefícios ativos por incapacidade ou BPC-LOAS informado.",
      acao_recomendada: "Manter recolhimentos DAS em dia para preservar coberturas e carências.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  }

  let statusGeral = "liberado";
  if (!podeSerMei) {
    statusGeral = "impedido";
  } else if (matriz.some((item) => item.status !== "compativel")) {
    statusGeral = "atencao";
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo em ${formatBrlFromCents(smCents)} ` +
        `e teto INSS de referência em ${formatBrlFromCents(tetoInssCents)}.`,
    );
  }
  if (!podeSerMei) {
    alertas.push(
      "IMPEDIMENTO FORMAL AO MEI: há vedação expressa para ingresso/permanência no SIMEI " +
        "(outro CNPJ/filial na LC 123 art. 18-A § 4º ou cargo público federal na Lei 8.112).",
    );
  }
  if (benIncapBpc) {
    alertas.push(
      "ALERTA INSS / BPC-LOAS: não atue como MEI enquanto recebe benefício por " +
        "incapacidade ou BPC-LOAS, sob pena de cessação e cobrança de devolução.",
    );
  }
  if (excedeTeto) {
    alertas.push(
      `TETO DO INSS ULTRAPASSADO EM ${formatBrlFromCents(excedenteTetoCents)}/mês: soma CLT ` +
        `(${formatBrlFromCents(salCltCents)}) + SM do MEI (${formatBrlFromCents(smCents)}) excede ${formatBrlFromCents(tetoInssCents)}.`,
    );
  }
  if (sdStatus === "provavel_bloqueio_com_recurso") {
    alertas.push(
      "SEGURO-DESEMPREGO BLOQUEADO PELO CNPJ INATIVO: é possível reverter via recurso " +
        `administrativo em até ${assist.seguro_desemprego_prazo_recurso_dias} dias com ` +
        "DASN-SIMEI zerada.",
    );
  } else if (sdStatus === "inelegivel_renda_propria") {
    alertas.push(
      "SEGURO-DESEMPREGO COM RENDA PRÓPRIA MEI: faturamento no CNPJ descaracteriza o " +
        "requisito legal de hipossuficiência (Lei nº 7.998/1990 art. 3º, V).",
    );
  }
  if (bfStatus === "regra_protecao_50_pct") {
    alertas.push(
      `BOLSA FAMÍLIA NA REGRA DE PROTEÇÃO (50%): renda per capita de ` +
        `${formatBrlFromCents(rendaPerCapitaCents)} garante metade do benefício por até ` +
        `${assist.bolsa_familia_regra_protecao_meses} meses.`,
    );
  } else if (bfStatus === "acima_limite_desligamento") {
    alertas.push(
      `BOLSA FAMÍLIA ACIMA DE ${formatBrlFromCents(bfProtCents)}/PESSOA: haverá desligamento com ` +
        "direito ao Retorno Garantido prioritário por até 36 meses.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    pode_ser_mei: podeSerMei,
    status_geral: statusGeral,
    salario_contribuicao_mei_mensal: centsToFixed(smCents),
    salario_contribuicao_combinado_inss: centsToFixed(salCombCents),
    teto_inss_mensal: centsToFixed(tetoInssCents),
    excede_teto_inss: excedeTeto,
    excedente_teto_inss_mensal: centsToFixed(excedenteTetoCents),
    contribuicao_inss_das_mensal: centsToFixed(dasInssCents),
    seguro_desemprego_status: sdStatus,
    checklist_recurso_seguro_desemprego: checklistSd,
    bolsa_familia_status: bfStatus,
    renda_per_capita_familiar_mensal: centsToFixed(rendaPerCapitaCents),
    limite_bolsa_familia_per_capita: centsToFixed(bfLimCents),
    limite_regra_protecao_per_capita: centsToFixed(bfProtCents),
    matriz_conflitos: matriz,
    links_direitos_br: [...LINKS_DIREITOS_BR],
    alertas,
    prazos: [
      {
        descricao:
          "Prazo máximo para recurso administrativo de Seguro-Desemprego bloqueado " +
          "(motivo 551)",
        prazo_quantidade: assist.seguro_desemprego_prazo_recurso_dias,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CODEFAT nº 957/2022 e Lei nº 7.998/1990",
      },
      {
        descricao: "Permanência máxima na Regra de Proteção do Bolsa Família (50% do valor)",
        prazo_quantidade: assist.bolsa_familia_regra_protecao_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Portaria MDS nº 1.084/2025 e Lei nº 14.601/2023",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Carteira de Trabalho Digital / Emprega Brasil (Seguro-Desemprego)",
        acao:
          "Se bloqueado por motivo de CNPJ MEI sem movimento, protocolar recurso " +
          "administrativo anexando DASN-SIMEI zerada (ou CCMEI de baixa) e extratos.",
        documentos_sugeridos: [
          "DASN-SIMEI zerada ou CCMEI de baixa",
          "TRCT + Requerimento SD",
          "Extratos bancários recentes",
        ],
        url_oficial: "https://www.gov.br/pt-br/servicos/solicitar-o-seguro-desemprego",
      },
      {
        ordem: 2,
        canal: "CRAS / CadÚnico + Hub irmão direitos-br (Módulos CLT / Benefícios)",
        acao:
          "Atualizar renda líquida no CadÚnico sem confundir faturamento bruto com lucro, " +
          "e conferir cálculos trabalhistas/sociais complementares no direitos-br.",
        documentos_sugeridos: [
          "Relatório Mensal de Receitas Brutas",
          "Comprovantes de despesas do negócio",
        ],
        url_oficial: "https://vstiago.github.io/direitos-br/bolsa-familia/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 e Lei nº 8.112/1990",
        dispositivo: "Art. 18-A § 4º (vedações SIMEI) e art. 117, X (servidor público federal)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Impede outro CNPJ/filial no MEI e veda comércio/gerência empresarial por " +
          "servidor público federal civil da ativa.",
      },
      {
        norma: "Lei nº 7.998/1990 & Resolução CODEFAT nº 957/2022",
        dispositivo: "Art. 3º, inciso V e prazo de 120 dias para recurso administrativo",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l7998.htm",
        resumo:
          "Proíbe cumulação de Seguro-Desemprego apenas quando há renda própria " +
          "comprovada, assegurando recurso em 120 dias ao MEI inativo.",
      },
      {
        norma: "Lei nº 14.601/2023 & Portaria MDS nº 1.084/2025",
        dispositivo: "Bolsa Família e Regra de Proteção (R$ 218 / R$ 706 por 12 meses)",
        url_oficial: "https://www.gov.br/mds/pt-br/acoes-e-programas/bolsa-familia",
        resumo:
          "Permite ao MEI receber Bolsa Família pelo critério de renda per capita familiar " +
          "com transição de 50% por até 12 meses.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 13: Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Mercado)
// ---------------------------------------------------------------------------
const CRED_SCALE = 1000000000000n; // 10^12
const CRED_PPM_BASE = 1000000n; // 10^6

const CHECKLIST_ECAC = [
  "1. Acessar o Portal e-CAC oficial (cav.receita.fazenda.gov.br) com conta Gov.br Prata ou Ouro vinculada ao perfil do responsável legal.",
  "2. Abrir o menu 'Pronampe / ProCred 360' -> 'Autorizar Compartilhamento de Dados' e selecionar o banco público/privado ou cooperativa desejada.",
  "3. Conferir o valor do faturamento autorizado (DASN-SIMEI ou PGDAS-D) antes de solicitar a operação no aplicativo oficial do banco.",
  "4. Nunca pagar boleto ou Pix antecipado a 'consultores/correspondentes': os bancos habilitados debitam eventuais encargos apenas na própria operação contratada.",
];

function pow12BigInt(x) {
  const x2 = (x * x) / CRED_SCALE;
  const x4 = (x2 * x2) / CRED_SCALE;
  const x8 = (x4 * x4) / CRED_SCALE;
  return (x8 * x4) / CRED_SCALE;
}

function divHalfUpNonNegBig(num, den) {
  if (num <= 0n) return 0n;
  return (num * 2n + den) / (2n * den);
}

function annualPctCentsToMonthlyPpm(annualPctCents) {
  if (annualPctCents <= 0n) return 0n;
  const target = (10000n + annualPctCents) * 100000000n;
  let lo = CRED_SCALE;
  let hi = 2n * CRED_SCALE;
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (pow12BigInt(mid) <= target) {
      lo = mid;
    } else {
      hi = mid - 1n;
    }
  }
  return divHalfUpNonNegBig(lo - CRED_SCALE, CRED_PPM_BASE);
}

function monthlyPpmToAnnualPctCents(monthlyPpm) {
  if (monthlyPpm <= 0n) return 0n;
  const x = CRED_SCALE + monthlyPpm * CRED_PPM_BASE;
  const x12 = pow12BigInt(x);
  return divHalfUpNonNegBig(x12 - CRED_SCALE, 100000000n);
}

function computeIofCreditoCents(valorCents, prazoTotalMeses, isSimplesAte30k) {
  if (valorCents <= 0n) return 0n;
  const diasNum = prazoTotalMeses * 30 < 365 ? prazoTotalMeses * 30 : 365;
  const dias = BigInt(diasNum);
  const iofAdic = divHalfUpNonNegBig(valorCents * 38n, 10000n);
  const taxaDiariaNum = isSimplesAte30k && valorCents <= 3000000n ? 137n : 410n;
  const iofDiario = divHalfUpNonNegBig(valorCents * taxaDiariaNum * dias, 10000000n);
  return iofAdic + iofDiario;
}

function computeCetMonthlyPpm(valorCents, carenciaMeses, parcelas) {
  if (valorCents <= 0n || parcelas.length === 0) return 0n;
  let lo = 0n;
  let hi = 300000n;
  for (let iter = 0; iter < 20; iter += 1) {
    const mid = (lo + hi + 1n) / 2n;
    const factor = CRED_SCALE + mid * CRED_PPM_BASE;
    let disc = CRED_SCALE;
    for (let c = 0; c < carenciaMeses; c += 1) {
      disc = (disc * factor) / CRED_SCALE;
    }
    let pv = 0n;
    for (const p of parcelas) {
      disc = (disc * factor) / CRED_SCALE;
      if (disc <= 0n) break;
      pv += (p * CRED_SCALE) / disc;
    }
    if (pv >= valorCents) {
      lo = mid;
    } else {
      hi = mid - 1n;
    }
  }
  return lo;
}

function simulateAmortizationCents(
  valorCents,
  monthlyPpm,
  prazoMeses,
  carenciaMeses,
  sistema,
  isSimplesAte30k,
) {
  const iofCents = computeIofCreditoCents(
    valorCents,
    prazoMeses + carenciaMeses,
    isSimplesAte30k,
  );
  let saldo = valorCents + iofCents;
  for (let c = 0; c < carenciaMeses; c += 1) {
    saldo += divHalfUpNonNegBig(saldo * monthlyPpm, CRED_PPM_BASE);
  }
  const jurosCarenciaCents = saldo - (valorCents + iofCents);
  const saldoPosCarencia = saldo;

  const schedule = [];
  const parcelas = [];
  let totalJuros = jurosCarenciaCents;
  const nBig = BigInt(prazoMeses);

  let pmt = 0n;
  if (sistema === "price") {
    if (monthlyPpm === 0n) {
      pmt = divHalfUpNonNegBig(saldoPosCarencia, nBig);
    } else {
      const bPow = CRED_PPM_BASE ** nBig;
      const aPow = (CRED_PPM_BASE + monthlyPpm) ** nBig;
      pmt = divHalfUpNonNegBig(saldoPosCarencia * monthlyPpm * aPow, CRED_PPM_BASE * (aPow - bPow));
    }
  }
  const amortSacBase = divHalfUpNonNegBig(saldoPosCarencia, nBig);

  for (let k = 1; k <= prazoMeses; k += 1) {
    const saldoIni = saldo;
    const jurosK = divHalfUpNonNegBig(saldoIni * monthlyPpm, CRED_PPM_BASE);
    let amortK;
    let parcelaK;
    if (sistema === "sac") {
      amortK = k === prazoMeses ? saldoIni : saldoIni < amortSacBase ? saldoIni : amortSacBase;
      parcelaK = amortK + jurosK;
    } else if (k === prazoMeses) {
      amortK = saldoIni;
      parcelaK = amortK + jurosK;
    } else {
      parcelaK = pmt;
      const diff = parcelaK > jurosK ? parcelaK - jurosK : 0n;
      amortK = saldoIni < diff ? saldoIni : diff;
    }
    saldo = saldoIni - amortK;
    totalJuros += jurosK;
    parcelas.push(parcelaK);
    schedule.push([k, saldoIni, amortK, jurosK, parcelaK, saldo]);
  }

  let totalPago = 0n;
  for (const p of parcelas) totalPago += p;
  const cetMonthlyPpm = computeCetMonthlyPpm(valorCents, carenciaMeses, parcelas);
  const cetAnualCents = monthlyPpmToAnnualPctCents(cetMonthlyPpm);

  const rawCkpts = [
    1,
    Math.max(1, Math.floor(prazoMeses / 3)),
    Math.max(1, Math.floor((2 * prazoMeses) / 3)),
    prazoMeses,
  ];
  const uniqueCkpts = [];
  for (const c of rawCkpts) {
    if (!uniqueCkpts.includes(c)) uniqueCkpts.push(c);
  }

  const resumo = schedule
    .filter((row) => uniqueCkpts.includes(row[0]))
    .map((row) => ({
      mes: row[0],
      saldo_inicial: centsToFixed(row[1]),
      amortizacao: centsToFixed(row[2]),
      juros: centsToFixed(row[3]),
      valor_parcela: centsToFixed(row[4]),
      saldo_devedor_final: centsToFixed(row[5]),
    }));

  return {
    iofCents,
    jurosCarenciaCents,
    saldoPosCarenciaCents: saldoPosCarencia,
    primeiraParcelaCents: parcelas[0],
    ultimaParcelaCents: parcelas[parcelas.length - 1],
    totalJurosCents: totalJuros,
    totalPagoCents: totalPago,
    cetAnualCents,
    resumo,
  };
}

export function evaluateCreditoOficialMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const cred = params.credito_oficial;

  const porte = ["mei", "me_ate_360k", "me_geral"].includes(rawInput?.porte)
    ? rawInput.porte
    : "mei";
  const sistema = rawInput?.sistema === "sac" ? "sac" : "price";
  const liderancaFem = Boolean(rawInput?.lideranca_feminina_ou_selo_mulher);
  const pedidoTaxaAntecipada = Boolean(rawInput?.pedido_taxa_antecipada_intermediario);
  const prazoMeses = clampInt(rawInput?.prazo_meses, 36, 6, 60);
  const carenciaMeses = clampInt(rawInput?.carencia_meses, 3, 0, 12);

  const rawFatCents = normalizeNonNegCents(rawInput?.faturamento_anual_declarado, "80000.00");
  const fatCents = rawFatCents > 0n ? rawFatCents : 100n;
  const rawDesejCents = normalizeNonNegCents(rawInput?.valor_desejado, "20000.00");
  const desejadoCents = rawDesejCents > 0n ? rawDesejCents : 100n;
  const saldoPronampeCents = normalizeNonNegCents(rawInput?.saldo_devedor_pronampe_ativo, "0.00");

  const hasSelic =
    rawInput?.taxa_selic_anual_pct !== undefined &&
    rawInput?.taxa_selic_anual_pct !== null &&
    String(rawInput.taxa_selic_anual_pct).trim() !== "";
  const selicCents = hasSelic
    ? normalizeNonNegCents(rawInput.taxa_selic_anual_pct, cred.selic_anual_referencia_pct)
    : toCents(cred.selic_anual_referencia_pct);

  const hasMercado =
    rawInput?.taxa_mercado_mensal_pct !== undefined &&
    rawInput?.taxa_mercado_mensal_pct !== null &&
    String(rawInput.taxa_mercado_mensal_pct).trim() !== "";
  let mercadoAmCents = hasMercado
    ? normalizeNonNegCents(rawInput.taxa_mercado_mensal_pct, cred.mercado_taxa_mensal_referencia_pct)
    : toCents(cred.mercado_taxa_mensal_referencia_pct);
  if (mercadoAmCents <= 0n) mercadoAmCents = 1n;

  const mercadoMonthlyPpm = mercadoAmCents * 100n;
  const mercadoAnualCents = monthlyPpmToAnnualPctCents(mercadoMonthlyPpm);
  const isSimplesLine = true;

  function buildLine(
    codigo,
    nome,
    elegivel,
    motivoIneleg,
    limiteCents,
    anualNominalCents,
    monthlyPpm,
    prazoMax,
    carenciaMax,
    compareWithMarket,
  ) {
    const prazoAp = Math.min(prazoMeses, prazoMax);
    const carAp = Math.min(carenciaMeses, carenciaMax);
    const mensalEqCents = divHalfUpNonNegBig(monthlyPpm, 100n);

    if (!elegivel || limiteCents <= 0n) {
      return {
        codigo,
        nome,
        elegivel: false,
        motivo_inelegibilidade: motivoIneleg,
        limite_maximo_linha: centsToFixed(limiteCents > 0n ? limiteCents : 0n),
        valor_simulado_brl: "0.00",
        limitado_pelo_teto_linha: false,
        prazo_aplicado_meses: prazoAp,
        carencia_aplicada_meses: carAp,
        taxa_anual_nominal_pct: centsToFixed(anualNominalCents),
        taxa_mensal_equivalente_pct: centsToFixed(mensalEqCents),
        cet_anual_aproximado_pct: "0.00",
        juros_capitalizados_carencia: "0.00",
        saldo_apos_carencia: "0.00",
        primeira_parcela: "0.00",
        ultima_parcela: "0.00",
        total_juros: "0.00",
        total_iof_estimado: "0.00",
        total_pago: "0.00",
        economia_vs_mercado_brl: "0.00",
        resumo_amortizacao: [],
      };
    }

    const limitado = desejadoCents > limiteCents;
    const valorSimCents = desejadoCents < limiteCents ? desejadoCents : limiteCents;
    const sim = simulateAmortizationCents(
      valorSimCents,
      monthlyPpm,
      prazoAp,
      carAp,
      sistema,
      isSimplesLine,
    );

    let economiaCents = 0n;
    if (compareWithMarket) {
      const mktEquiv = simulateAmortizationCents(
        valorSimCents,
        mercadoMonthlyPpm,
        prazoAp,
        carAp,
        sistema,
        isSimplesLine,
      );
      economiaCents =
        mktEquiv.totalPagoCents > sim.totalPagoCents
          ? mktEquiv.totalPagoCents - sim.totalPagoCents
          : 0n;
    }

    return {
      codigo,
      nome,
      elegivel: true,
      motivo_inelegibilidade: null,
      limite_maximo_linha: centsToFixed(limiteCents),
      valor_simulado_brl: centsToFixed(valorSimCents),
      limitado_pelo_teto_linha: limitado,
      prazo_aplicado_meses: prazoAp,
      carencia_aplicada_meses: carAp,
      taxa_anual_nominal_pct: centsToFixed(anualNominalCents),
      taxa_mensal_equivalente_pct: centsToFixed(mensalEqCents),
      cet_anual_aproximado_pct: centsToFixed(sim.cetAnualCents),
      juros_capitalizados_carencia: centsToFixed(sim.jurosCarenciaCents),
      saldo_apos_carencia: centsToFixed(sim.saldoPosCarenciaCents),
      primeira_parcela: centsToFixed(sim.primeiraParcelaCents),
      ultima_parcela: centsToFixed(sim.ultimaParcelaCents),
      total_juros: centsToFixed(sim.totalJurosCents),
      total_iof_estimado: centsToFixed(sim.iofCents),
      total_pago: centsToFixed(sim.totalPagoCents),
      economia_vs_mercado_brl: centsToFixed(economiaCents),
      resumo_amortizacao: sim.resumo,
    };
  }

  // 1) ProCred 360
  const procredFatMaxCents = toCents(cred.procred_faturamento_max_anual);
  const procredTetoOpCents = toCents(cred.procred_teto_operacao);
  const procredPctNum = liderancaFem ? 50n : 30n;
  const procredAnualCents = selicCents + toCents(cred.procred_spread_anual_max_pct);
  const procredPpm = annualPctCentsToMonthlyPpm(procredAnualCents);

  const procredElegivel =
    (porte === "mei" || porte === "me_ate_360k") && fatCents <= procredFatMaxCents;
  let procredMotivo = null;
  let procredLimiteCents = 0n;
  if (!procredElegivel) {
    procredMotivo =
      "ProCred 360 restrito a MEI e Microempresas com faturamento anual de até " +
      `${formatBrlFromCents(procredFatMaxCents)} (Lei nº 14.995/2024).`;
  } else {
    const rawLim = divHalfUpNonNegBig(fatCents * procredPctNum, 100n);
    procredLimiteCents = procredTetoOpCents < rawLim ? procredTetoOpCents : rawLim;
  }

  const linhaProcred = buildLine(
    "procred_360",
    "ProCred 360 (Programa Acredita)",
    procredElegivel,
    procredMotivo,
    procredLimiteCents,
    procredAnualCents,
    procredPpm,
    cred.procred_prazo_max_meses,
    cred.procred_carencia_max_meses,
    true,
  );

  // 2) Pronampe / FGO
  const pronampeFatMaxCents = toCents(cred.pronampe_faturamento_max_anual);
  const pronampeAnualCents = selicCents + toCents(cred.pronampe_spread_anual_max_pct);
  const pronampePpm = annualPctCentsToMonthlyPpm(pronampeAnualCents);

  const rawPronampeLim = divHalfUpNonNegBig(fatCents * 30n, 100n);
  const pronampeLimiteCents =
    rawPronampeLim > saldoPronampeCents ? rawPronampeLim - saldoPronampeCents : 0n;
  const pronampeElegivel = fatCents <= pronampeFatMaxCents && pronampeLimiteCents > 0n;
  let pronampeMotivo = null;
  if (fatCents > pronampeFatMaxCents) {
    pronampeMotivo =
      `Faturamento supera o teto do Pronampe (${formatBrlFromCents(pronampeFatMaxCents)}).`;
  } else if (pronampeLimiteCents <= 0n) {
    pronampeMotivo =
      "Limite de 30% do faturamento anual já integralmente comprometido pelo saldo " +
      "devedor Pronampe informado.";
  }

  const linhaPronampe = buildLine(
    "pronampe",
    "Pronampe / FGO (Garantia União)",
    pronampeElegivel,
    pronampeMotivo,
    pronampeLimiteCents,
    pronampeAnualCents,
    pronampePpm,
    cred.pronampe_prazo_max_meses,
    cred.pronampe_carencia_max_meses,
    true,
  );

  // 3) Capital de Giro Bancário
  const linhaMercado = buildLine(
    "capital_giro_mercado",
    "Capital de Giro Bancário (Mercado)",
    true,
    null,
    desejadoCents,
    mercadoAnualCents,
    mercadoMonthlyPpm,
    60,
    12,
    false,
  );

  const linhas = [linhaProcred, linhaPronampe, linhaMercado];
  const rankTie = { procred_360: 0, pronampe: 1, capital_giro_mercado: 2 };
  const eligibleLines = linhas.filter((l) => l.elegivel);
  let bestLine = eligibleLines[0];
  for (const cand of eligibleLines) {
    const candCet = toCents(cand.cet_anual_aproximado_pct);
    const bestCet = toCents(bestLine.cet_anual_aproximado_pct);
    if (candCet < bestCet || (candCet === bestCet && rankTie[cand.codigo] < rankTie[bestLine.codigo])) {
      bestLine = cand;
    }
  }
  let econMaxCents = 0n;
  for (const line of eligibleLines) {
    const ec = toCents(line.economia_vs_mercado_brl);
    if (ec > econMaxCents) econMaxCents = ec;
  }

  const alertas = [];
  if (pedidoTaxaAntecipada) {
    alertas.push(
      "GOLPE DETECTADO (TAXA ANTECIPADA): nenhum banco oficial ou programa do Governo " +
        "(ProCred 360 / Pronampe) cobra depósito prévio, seguro fiança via Pix ou taxa de " +
        "liberação para aprovar empréstimo.",
    );
  }
  alertas.push(
    "Aviso anti-golpe: compartilhe seu faturamento apenas diretamente no Portal e-CAC " +
      "(.gov.br) e negocie exclusivamente nos canais oficiais do banco habilitado.",
  );
  if (liderancaFem && linhaProcred.elegivel) {
    alertas.push(
      "CONDIÇÃO ESPECIAL MULHERES EMPREENDEDORAS: teto do ProCred 360 ampliado de 30% " +
        "para 50% do faturamento anual (limite calculado de " +
        `${formatBrlFromCents(toCents(linhaProcred.limite_maximo_linha))}).`,
    );
  }
  if (carenciaMeses > 0) {
    alertas.push(
      `Efeito da carência (${carenciaMeses} meses): durante a carência sem pagamento ` +
        "de parcela, os juros são capitalizados mensalmente ao saldo devedor antes da 1ª " +
        "amortização.",
    );
  }
  if (!linhaProcred.elegivel && linhaPronampe.elegivel) {
    alertas.push(
      "ProCred 360 indisponível para este porte/faturamento: o Pronampe passa a ser a " +
        "melhor linha oficial subsidiada com garantia do FGO.",
    );
  }
  if (
    (linhaProcred.elegivel && linhaProcred.limitado_pelo_teto_linha) ||
    (linhaPronampe.elegivel && linhaPronampe.limitado_pelo_teto_linha)
  ) {
    alertas.push(
      "Valor solicitado superior ao teto de pelo menos uma linha oficial: a simulação " +
        "respeitou automaticamente o limite legal elegível pelo faturamento.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    sistema,
    taxa_selic_utilizada_pct: centsToFixed(selicCents),
    taxa_mercado_mensal_utilizada_pct: centsToFixed(mercadoAmCents),
    melhor_linha_codigo: bestLine.codigo,
    melhor_linha_nome: bestLine.nome,
    economia_maxima_vs_mercado_brl: centsToFixed(econMaxCents),
    linhas,
    checklist_ecac_compartilhamento: [...CHECKLIST_ECAC],
    alerta_golpe_taxa_antecipada: pedidoTaxaAntecipada,
    alertas,
    prazos: [
      {
        descricao: "Prazo máximo de amortização do ProCred 360 (até 12 meses de carência)",
        prazo_quantidade: cred.procred_prazo_max_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Lei nº 14.995/2024 e regulamentação operacional do FGO/Acredita",
      },
      {
        descricao: "Prazo máximo de amortização do Pronampe (até 11 meses de carência)",
        prazo_quantidade: cred.pronampe_prazo_max_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Lei nº 13.999/2020, art. 3º",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal e-CAC da Receita Federal (Compartilhamento Faturamento)",
        acao:
          "Autorizar o compartilhamento de dados da DASN-SIMEI ou PGDAS-D no módulo " +
          "'Pronampe / ProCred 360' do e-CAC antes de solicitar a proposta no banco.",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro", "Última DASN-SIMEI ou PGDAS-D"],
        url_oficial: "https://cav.receita.fazenda.gov.br/",
      },
      {
        ordem: 2,
        canal: "Programa Acredita / Bancos Públicos, Privados e Cooperativas Habilitadas",
        acao:
          "Solicitar proposta formal comparando o Custo Efetivo Total (CET) no contrato e " +
          "dispensando qualquer venda casada de seguros ou títulos de capitalização.",
        documentos_sugeridos: ["CCMEI ou Contrato Social", "Protocolo de autorização e-CAC"],
        url_oficial: "https://www.gov.br/memp/pt-br/programa-acredita",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 14.995/2024 (Programa Acredita / ProCred 360)",
        dispositivo: "Taxa máxima Selic + 5% a.a., 30% (ou 50% liderança feminina) até R$ 150k",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14995.htm",
        resumo:
          "Institui crédito com garantia do FGO para MEIs e microempresas com receita bruta " +
          "anual de até R$ 360 mil.",
      },
      {
        norma: "Lei nº 13.999/2020 (Pronampe / FGO)",
        dispositivo: "Art. 2º e art. 3º (até 30% do faturamento e Selic + 6% a.a.)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13999.htm",
        resumo:
          "Linha permanente garantida pelo FGO para capital de giro e investimento de MEs " +
          "e EPPs até R$ 4,8 milhões/ano.",
      },
      {
        norma: "Decreto nº 6.306/2007 (Regulamento do IOF)",
        dispositivo: "Art. 7º (IOF adicional 0,38% + alíquota diária reduzida Simples até 30k)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
        resumo:
          "Define a incidência de IOF em operações de crédito PJ e alíquota diária reduzida " +
          "para optantes do Simples Nacional em operações até R$ 30 mil.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const GUIA_URL_QUERO_SER_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/quero-ser-mei";
const GUIA_URL_ALTERAR_MEI =
  "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/atualizacao-cadastral-de-mei";
const GUIA_URL_BAIXAR_MEI =
  "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/baixa-de-mei";
const GUIA_URL_REDESIM = "https://www.gov.br/empresas-e-negocios/pt-br/redesim";
const GUIA_URL_PGMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao";
const GUIA_URL_DASN_SIMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao";
const GUIA_URL_DESENQ_SIMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Servicos/Grupo.aspx?grp=t&area=2";
const GUIA_URL_NFSE = "https://www.nfse.gov.br/EmissorNacional";
const GUIA_URL_REGULARIZE = "https://www.regularize.pgfn.gov.br/";
const GUIA_URL_GOVBR_CONTA = "https://www.gov.br/governodigital/pt-br/identidade/conta-gov-br";
const GUIA_URL_LC123 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm";
const GUIA_URL_CGSN140 = "https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278";
const GUIA_URL_CTN = "https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm";

const GUIA_SINAIS_DE_GOLPE = [
  "Anúncio patrocinado levando para site terminado em .com, .com.br, .net ou .org imitando cores e brasão do governo.",
  "Cobrança via Pix, boleto ou cartão de R$ 150,00 a R$ 500,00 para formalizar, alterar CNAE/endereço, desenquadrar ou emitir baixa do MEI.",
  "E-mail, SMS ou WhatsApp cobrando 'Taxa Associativa', 'Contribuição Sindical Obrigatória' ou 'Registro Empresarial' após abrir ou alterar o CNPJ.",
  "Solicitação de senha da conta Gov.br ou envio de código SMS para terceiros por chat ou telefone.",
  "Guia DAS fora do PGMEI oficial: confira sempre o endereço terminado em .gov.br antes de gerar ou pagar qualquer boleto.",
];

export function evaluateGuiaOperacaoMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const operacao = ["abrir_mei", "alterar_mei", "migrar_mei_para_me", "baixar_mei"].includes(input?.operacao)
    ? input.operacao
    : "abrir_mei";
  const possuiEmpregado = Boolean(input?.possui_empregado);
  const possuiDividasDas = Boolean(input?.possui_dividas_das);
  const possuiInscricao = Boolean(input?.possui_inscricao_municipal_ou_estadual);
  const recebeuCobranca = Boolean(input?.recebeu_cobranca_taxa_abertura_ou_baixa);
  const valorTaxaCents = toCents(input?.valor_taxa_cobrada_brl ?? "0.00");
  if (valorTaxaCents < 0n) {
    throw new Error("valor_taxa_cobrada_brl não pode ser negativo.");
  }

  const alertaGolpeAtivo = recebeuCobranca || valorTaxaCents > 0n;
  let mensagemAntigolpe;
  if (alertaGolpeAtivo && valorTaxaCents > 0n) {
    mensagemAntigolpe =
      `GOLPE CONFIRMADO: NÃO pague a cobrança de ${formatBrlFromCents(valorTaxaCents)}! Abrir, alterar ou baixar o MEI e solicitar o desenquadramento SIMEI tem custo oficial de R$ 0,00 no Portal do Empreendedor (.gov.br).`;
  } else if (alertaGolpeAtivo) {
    mensagemAntigolpe =
      "GOLPE DETECTADO: Desconsidere boletos, links patrocinados ou taxas privadas de intermediação/contribuição associativa. Todo o procedimento oficial do MEI no Portal .gov.br custa R$ 0,00.";
  } else {
    mensagemAntigolpe =
      "Navegação segura: utilize exclusivamente endereços terminados em .gov.br com sua conta Gov.br (Prata ou Ouro). Sites privados cobram R$ 200 a R$ 500 por algo gratuito.";
  }

  const retencaoDocumental = [
    {
      documento: "Guias DAS pagas e comprovantes de parcelamento PGMEI/PGFN",
      prazo_guarda_anos: 5,
      base_legal: "CTN art. 173 e 174; Res. CGSN nº 140/2018",
      observacao:
        "Guarde por 5 anos contados do primeiro dia do exercício seguinte para comprovar contribuição INSS e evitar cobrança em duplicidade.",
    },
    {
      documento: "DASN-SIMEI (anual e Extinção) + Relatórios Mensais (Anexo X)",
      prazo_guarda_anos: 5,
      base_legal: "Res. CGSN nº 140/2018, art. 106 e art. 109",
      observacao:
        "Mantenha recibos de entrega e relatórios mensais com notas de compras e vendas arquivados em PDF/nuvem.",
    },
    {
      documento: "Notas Fiscais de venda/serviço (NFS-e/NF-e) e compras",
      prazo_guarda_anos: 5,
      base_legal: "LC nº 123/2006, art. 26 par. 1º",
      observacao:
        "Necessário para comprovar receita dentro do teto e compras abaixo de 80% da receita bruta.",
    },
    {
      documento: "CCMEI, Certidão de Baixa ou Termo de Desenquadramento SIMEI",
      prazo_guarda_anos: 5,
      base_legal: "LC nº 123/2006, art. 4º; Res. CGSIM nº 48/2018",
      observacao:
        "Comprova abertura, alterações cadastrais ou data exata da baixa na RFB; recomenda-se guarda permanente.",
    },
  ];
  if (possuiEmpregado) {
    retencaoDocumental.push({
      documento: "eSocial, guias FGTS, recibos salariais, férias e rescisão",
      prazo_guarda_anos: 5,
      base_legal: "CF art. 7º XXIX; Lei nº 8.036/1990 (STF ARE 709.212)",
      observacao:
        "Prazo trabalhista de 5 anos após o desligamento (rescisão deve ocorrer no eSocial antes de baixar o CNPJ).",
    });
  }

  const alertas = [];
  if (alertaGolpeAtivo) {
    alertas.push(
      "GOLPE ATIVO: Feche sites não terminados em .gov.br, não pague boletos de intermediários e confira suas obrigações diretamente no Portal do Empreendedor.",
    );
  }

  let tituloFluxo;
  let requerContador;
  let portalPrincipal;
  let requisitos;
  let prazos;
  let passos;

  if (operacao === "abrir_mei") {
    tituloFluxo = "Abrir MEI (Formalização Gratuita 100% Online)";
    requerContador = false;
    portalPrincipal = GUIA_URL_QUERO_SER_MEI;
    requisitos = [
      "Conta Gov.br com selo Prata ou Ouro (validação facial ou banco credenciado).",
      "Título de eleitor ou número dos recibos de IRPF dos últimos 2 anos.",
      "Conferência prévia das ocupações permitidas no Anexo XI e da regra municipal de alvará.",
      "Não ser titular, sócio ou administrador de outra empresa, nem servidor federal.",
    ];
    prazos = [
      {
        descricao: "Vencimento do primeiro DAS mensal após a abertura",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 40 (dia 20 do mês seguinte)",
      },
      {
        descricao: "Entrega da primeira DASN-SIMEI anual (ano seguinte à abertura)",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 109 (até 31 de maio do ano seguinte)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal Gov.br - Conta Prata ou Ouro",
        acao: "Elevar o nível da conta Gov.br para Prata ou Ouro pelo app Gov.br ou internet banking antes de iniciar a inscrição.",
        documentos_sugeridos: ["CPF", "Biometria facial no app Gov.br ou banco"],
        url_oficial: GUIA_URL_GOVBR_CONTA,
      },
      {
        ordem: 2,
        canal: "Portal do Empreendedor (.gov.br) - Quero ser MEI",
        acao: "Preencher ocupações principal e secundárias (até 15 secundárias do Anexo XI), endereço e emitir na hora o CNPJ e o CCMEI com custo R$ 0,00.",
        documentos_sugeridos: ["CEP residencial/comercial", "Código da ocupação Anexo XI"],
        url_oficial: GUIA_URL_QUERO_SER_MEI,
      },
      {
        ordem: 3,
        canal: "Emissor Nacional NFS-e (.gov.br) / SEFAZ Estadual",
        acao: "Habilitar o Emissor Nacional de NFS-e (se serviços) ou credenciar NF-e na SEFAZ estadual (se comércio) e baixar os DAS apenas no PGMEI.",
        documentos_sugeridos: ["CCMEI em PDF"],
        url_oficial: GUIA_URL_NFSE,
      },
    ];
    alertas.push(
      "Abertura gratuita: a inscrição e o CCMEI saem imediatamente sem pagamento de nenhuma taxa; o único tributo oficial passa a ser o DAS mensal a partir do mês da abertura.",
    );
    if (possuiDividasDas) {
      alertas.push(
        "Histórico de dívidas de CNPJ anterior: regularize eventuais pendências no PGMEI ou PGFN Regularize em paralelo para manter CND negativa.",
      );
    }
  } else if (operacao === "alterar_mei") {
    tituloFluxo = "Alterar Dados do MEI (CNAE, Endereço, Telefone ou Nome Fantasia)";
    requerContador = false;
    portalPrincipal = GUIA_URL_ALTERAR_MEI;
    requisitos = [
      "Conta Gov.br Prata ou Ouro do titular do MEI.",
      "Código correto das novas ocupações do Anexo XI (até 1 principal + 15 secundárias).",
      "Verificação prévia na prefeitura se mudança de endereço ou atividade exige alvará.",
    ];
    prazos = [
      {
        descricao: "Atualização imediata do CCMEI e cadastro CNPJ/Redesim",
        prazo_quantidade: 1,
        unidade: "dias_uteis",
        data_limite: null,
        base_legal: "Res. CGSIM nº 48/2018 (alteração cadastral eletrônica integrada)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Empreendedor (.gov.br) - Atualização Cadastral",
        acao: "Acessar 'Já sou MEI' -> 'Atualização Cadastral' -> 'Alterar dados' com Gov.br e atualizar CNAEs, endereço, capital social ou nome fantasia.",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro", "CEP do novo endereço"],
        url_oficial: GUIA_URL_ALTERAR_MEI,
      },
      {
        ordem: 2,
        canal: "Redesim / Cadastro Municipal ou Estadual",
        acao: "Conferir na Redesim e na prefeitura/SEFAZ se a troca de CNAE ou endereço altera enquadramento de ISS/ICMS ou exige atualização do alvará.",
        documentos_sugeridos: ["Novo CCMEI atualizado"],
        url_oficial: GUIA_URL_REDESIM,
      },
      {
        ordem: 3,
        canal: "Emissor Nacional NFS-e (.gov.br)",
        acao: "Se houver inclusão de serviços, conferir os códigos de tributação nacional habilitados antes da próxima emissão de NFS-e.",
        documentos_sugeridos: ["CNAE/Anexo XI atualizado no CCMEI"],
        url_oficial: GUIA_URL_NFSE,
      },
    ];
    if (possuiInscricao) {
      alertas.push(
        "Inscrição Municipal/Estadual ativa: após salvar no Portal do Empreendedor, verifique a sincronização automática na Prefeitura e na SEFAZ antes de emitir notas.",
      );
    }
    if (possuiDividasDas) {
      alertas.push(
        "Débitos no DAS não bloqueiam alterações cadastrais no Portal do Empreendedor, mas devem ser regularizados no PGMEI.",
      );
    }
  } else if (operacao === "migrar_mei_para_me") {
    tituloFluxo = "Migrar de MEI para ME (Desenquadramento SIMEI + Simples Nacional)";
    requerContador = true;
    portalPrincipal = GUIA_URL_DESENQ_SIMEI;
    requisitos = [
      "Apuração do motivo (opção voluntária, excesso, ocupação vedada, filial ou sócio).",
      "Código de acesso do Simples Nacional ou conta Gov.br com nível Prata/Ouro.",
      "Contratação de contabilidade obrigatória após sair do MEI (LC 123 art. 27).",
    ];
    prazos = [
      {
        descricao: "Comunicação obrigatória de desenquadramento SIMEI por fato superveniente ou excesso de receita",
        prazo_quantidade: 1,
        unidade: "meses",
        data_limite: null,
        base_legal: "LC nº 123/2006 art. 18-A par. 7º (até o último dia útil do mês subsequente ao evento)",
      },
      {
        descricao: "Início da apuração mensal no PGDAS-D como Microempresa",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 (vencimento até o dia 20 do mês seguinte)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Simples Nacional (.gov.br) - Desenquadramento SIMEI",
        acao: "Acessar 'SIMEI - Serviços' -> 'Desenquadramento do SIMEI' e registrar o motivo oficial (por opção ou obrigatório). O protocolo no portal custa R$ 0,00.",
        documentos_sugeridos: ["Conta Gov.br ou Certificado Digital"],
        url_oficial: GUIA_URL_DESENQ_SIMEI,
      },
      {
        ordem: 2,
        canal: "Redesim / Junta Comercial (.gov.br)",
        acao: "Atualizar o porte para ME (Microempresa) e o requerimento de empresário ou contrato social (SLU) na Junta Comercial com apoio contábil.",
        documentos_sugeridos: ["Termo de Desenquadramento do SIMEI", "Documento societário"],
        url_oficial: GUIA_URL_REDESIM,
      },
      {
        ordem: 3,
        canal: "Receita Federal - PGDAS-D e Certificado Digital",
        acao: "Transmitir a DASN-SIMEI referente ao período ainda como MEI e iniciar a apuração mensal no PGDAS-D (Anexos I a V).",
        documentos_sugeridos: ["Livro-Caixa Anexo X do período MEI", "DASN-SIMEI"],
        url_oficial: GUIA_URL_DASN_SIMEI,
      },
    ];
    alertas.push(
      "O pedido no Portal do Simples Nacional custa R$ 0,00, porém a partir dos efeitos da migração para ME torna-se obrigatória a escrituração contábil/PGDAS-D com contador e eventual emissão de e-CNPJ.",
    );
    if (possuiEmpregado) {
      alertas.push(
        "Empregado ativo na migração: atualize o cadastro do trabalhador e alíquotas no eSocial do regime ME sem rescindir contratos vigentes.",
      );
    }
    if (possuiDividasDas) {
      alertas.push(
        "Pendências de DAS do período MEI permanecem exigíveis e podem impedir permanência no Simples Nacional se houver edital de exclusão.",
      );
    }
  } else {
    tituloFluxo = "Baixar / Encerrar MEI Definitivamente (Extinção + DASN Especial)";
    requerContador = false;
    portalPrincipal = GUIA_URL_BAIXAR_MEI;
    requisitos = [
      "Conta Gov.br Prata ou Ouro vinculada ao CPF do titular.",
      "Apuração do faturamento total do ano até a data da baixa para a DASN Especial.",
      possuiEmpregado
        ? "Quitação e rescisão no eSocial caso haja empregado registrado."
        : "Confirmação de ausência de vínculo empregatício ativo no eSocial.",
    ];
    prazos = [
      {
        descricao: "DASN-SIMEI Especial (Extinção) se baixado entre Maio e Dezembro",
        prazo_quantidade: 1,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 art. 109 par. 1º I (último dia do mês seguinte ao evento)",
      },
      {
        descricao: "DASN-SIMEI Especial (Extinção) se baixado entre Janeiro e Abril",
        prazo_quantidade: 6,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 art. 109 par. 1º II (até 30 de junho)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Empreendedor (.gov.br) - Baixa de MEI",
        acao: "Acessar 'Já sou MEI' -> 'Baixa da Empresa', autenticar com Gov.br Prata/Ouro, confirmar o encerramento definitivo e salvar a Certidão de Baixa (CCMEI).",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro"],
        url_oficial: GUIA_URL_BAIXAR_MEI,
      },
      {
        ordem: 2,
        canal: "Portal DASN-SIMEI (.gov.br) - Declaração de Situação Especial (Extinção)",
        acao: "Entregar obrigatoriamente a DASN-SIMEI marcando 'Situação Especial (Extinção)' com a receita até a data da baixa para evitar multa MAED.",
        documentos_sugeridos: ["Total de receitas até a baixa (Anexo X)", "Certidão de Baixa"],
        url_oficial: GUIA_URL_DASN_SIMEI,
      },
      {
        ordem: 3,
        canal: "PGMEI / PGFN Regularize (.gov.br)",
        acao: "Emitir ou parcelar guias DAS remanescentes dos meses anteriores à baixa; os débitos seguem vinculados ao CPF do titular após a extinção.",
        documentos_sugeridos: ["Certidão de Baixa", "Guias pendentes PGMEI"],
        url_oficial: possuiDividasDas ? GUIA_URL_REGULARIZE : GUIA_URL_PGMEI,
      },
    ];
    if (possuiDividasDas) {
      alertas.push(
        "ATENÇÃO DÍVIDAS DAS: Débitos em aberto NÃO impedem a baixa gratuita do CNPJ, porém NÃO são apagados pela extinção e passam a ser cobrados diretamente no CPF do titular (PGMEI / PGFN Regularize).",
      );
    }
    if (possuiEmpregado) {
      alertas.push(
        "ATENÇÃO EMPREGADO ATIVO: Formalize a rescisão trabalhista, pague guias de FGTS/INSS e encerre o vínculo no eSocial antes ou na data da baixa do MEI.",
      );
    }
    if (possuiInscricao) {
      alertas.push(
        "Inscrição Municipal/Estadual: confira com a Prefeitura e SEFAZ se a baixa integrada pela Redesim encerrou também a inscrição local sem pendências.",
      );
    }
  }

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Estatuto ME/EPP e SIMEI)",
      dispositivo: "Art. 4º par. 3º e 3º-A (isenção de taxas de abertura/alteração/baixa)",
      url_oficial: GUIA_URL_LC123,
      resumo: "Proíbe a cobrança de taxas, emolumentos e demais custos no registro, alteração e baixa do MEI.",
    },
    {
      norma: "Resolução CGSN nº 140/2018 (Regulamento Simples Nacional / SIMEI)",
      dispositivo: "Art. 106, art. 109 e art. 115 (DASN normal/extinção e saída)",
      url_oficial: GUIA_URL_CGSN140,
      resumo: "Define obrigações acessórias, prazos da DASN-SIMEI de situação especial e regras de guarda documental.",
    },
    {
      norma: "Código Tributário Nacional - Lei nº 5.172/1966",
      dispositivo: "Art. 173 e art. 174 (decadência e prescrição quinquenal)",
      url_oficial: GUIA_URL_CTN,
      resumo: "Fixa o prazo de 5 anos para constituição e cobrança de créditos tributários, justificando a guarda documental mínima.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    operacao,
    titulo_fluxo: tituloFluxo,
    custo_oficial_portal_brl: "0.00",
    requer_contador: requerContador,
    portal_principal_url: portalPrincipal,
    alerta_golpe_ativo: alertaGolpeAtivo,
    mensagem_antigolpe: mensagemAntigolpe,
    sinais_de_golpe: [...GUIA_SINAIS_DE_GOLPE],
    requisitos_previos: requisitos,
    retencao_documental: retencaoDocumental,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const SEGREGACAO_ANEXO_LABELS = {
  anexo_1: "Anexo I (Comércio)",
  anexo_2: "Anexo II (Indústria)",
  anexo_3: "Anexo III (Serviços)",
  anexo_4: "Anexo IV (Serviços c/ CPP fora do DAS)",
  anexo_5: "Anexo V (Serviços Fator R < 28%)",
};

function parseBp4(rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  if (scale <= 4) {
    return sign * intVal * 10n ** BigInt(4 - scale);
  }
  return sign * divHalfUpBigInt(intVal, 10n ** BigInt(scale - 4));
}

function selectSimplesBracketIndexed(rbt12Cents, anexo, params) {
  const sn = params.simples_nacional;
  const map = {
    anexo_1: sn.anexo_1_faixas,
    anexo_2: sn.anexo_2_faixas,
    anexo_3: sn.anexo_3_faixas,
    anexo_4: sn.anexo_4_faixas,
    anexo_5: sn.anexo_5_faixas,
  };
  const brackets = map[anexo] || sn.anexo_1_faixas;
  for (let i = 0; i < brackets.length; i += 1) {
    if (rbt12Cents <= toCents(brackets[i].limite)) {
      return { faixaNum: i + 1, faixa: brackets[i] };
    }
  }
  return { faixaNum: brackets.length, faixa: brackets[brackets.length - 1] };
}

export function evaluateSegregacaoPgdas(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;

  const anexoRaw = String(rawInput?.anexo ?? "anexo_1");
  const anexo = Object.hasOwn(SEGREGACAO_ANEXO_LABELS, anexoRaw) ? anexoRaw : "anexo_1";

  const recNormalC = normalizeNonNegCents(rawInput?.receita_tributacao_normal_mensal, "0.00");
  const recMonoC = normalizeNonNegCents(rawInput?.receita_monofasico_pis_cofins_mensal, "0.00");
  const recStC = normalizeNonNegCents(rawInput?.receita_icms_st_mensal, "0.00");
  const recAmbosC = normalizeNonNegCents(rawInput?.receita_monofasico_e_icms_st_mensal, "0.00");
  const recIssRetC = normalizeNonNegCents(rawInput?.receita_iss_retido_mensal, "0.00");

  const fatTotalC = recNormalC + recMonoC + recStC + recAmbosC + recIssRetC;
  if (fatTotalC <= 0n) {
    throw new Error("Informe ao menos uma parcela de receita mensal maior que zero.");
  }

  const hasCustomRbt12 =
    rawInput?.rbt12_atual !== null &&
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== "";
  const rbt12C = hasCustomRbt12 ? normalizeNonNegCents(rawInput.rbt12_atual) : fatTotalC * 12n;
  if (rbt12C <= 0n) {
    throw new Error("rbt12_atual deve ser maior que zero.");
  }

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexo, params);
  const sublimiteC = toCents(sn.sublimite_iss_icms);
  const acimaSublimite = rbt12C > sublimiteC;

  const dasAnualRawC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = dasAnualRawC > 0n ? dasAnualRawC : 0n;
  const aliqEfetivaSemC = divHalfUpBigInt(dasAnualRbt12C * 10000n, rbt12C);
  const dasSemTotalC = divHalfUpBigInt(fatTotalC * dasAnualRbt12C, rbt12C);

  const isComercioInd = anexo === "anexo_1" || anexo === "anexo_2";
  const isServicos = !isComercioInd;

  const repPisBp4 = parseBp4(faixa.pis_cofins_reparticao);
  const repIcmsIssBp4 = parseBp4(faixa.icms_iss_reparticao);
  const repAmbosBp4 = repPisBp4 + repIcmsIssBp4;

  const specs = [
    ["normal", "Tributação normal integral", recNormalC, true, 0n],
    [
      "monofasico_pis_cofins",
      "Monofásico PIS/COFINS",
      recMonoC,
      isComercioInd,
      isComercioInd ? repPisBp4 : 0n,
    ],
    [
      "icms_st",
      "Substituição Tributária (ICMS-ST)",
      recStC,
      isComercioInd,
      isComercioInd ? repIcmsIssBp4 : 0n,
    ],
    [
      "monofasico_e_icms_st",
      "Monofásico PIS/COFINS + ICMS-ST",
      recAmbosC,
      isComercioInd,
      isComercioInd ? repAmbosBp4 : 0n,
    ],
    [
      "iss_retido",
      "Serviços com ISS retido na fonte",
      recIssRetC,
      isServicos,
      isServicos ? repIcmsIssBp4 : 0n,
    ],
  ];

  const parcelas = [];
  let economiaMensalC = 0n;

  for (const [codigo, desc, recC, aplicavel, redBp4] of specs) {
    if (recC <= 0n) continue;
    const dasBrutoPC = divHalfUpBigInt(recC * dasAnualRbt12C, rbt12C);
    const econPC = divHalfUpBigInt(dasBrutoPC * redBp4, 10000n);
    const dasSegRawPC = dasBrutoPC - econPC;
    const dasSegPC = dasSegRawPC > 0n ? dasSegRawPC : 0n;
    const aliqPPctC = divHalfUpBigInt(dasSegPC * 10000n, recC);
    economiaMensalC += econPC;
    parcelas.push({
      codigo,
      descricao: desc,
      receita_mensal: centsToFixed(recC),
      aplicavel_ao_anexo: aplicavel,
      reducao_reparticao_pct: centsToFixed(redBp4),
      das_sem_segregacao_mensal: centsToFixed(dasBrutoPC),
      das_com_segregacao_mensal: centsToFixed(dasSegPC),
      economia_mensal: centsToFixed(econPC),
      aliquota_efetiva_parcela_pct: centsToFixed(aliqPPctC),
    });
  }

  const dasComRawC = dasSemTotalC - economiaMensalC;
  const dasComTotalC = dasComRawC > 0n ? dasComRawC : 0n;
  const aliqEfetivaComC = divHalfUpBigInt(dasComTotalC * 10000n, fatTotalC);
  const reducaoCargaC =
    dasSemTotalC > 0n ? divHalfUpBigInt(economiaMensalC * 10000n, dasSemTotalC) : 0n;
  const economiaAnualC = economiaMensalC * 12n;

  const mesesRet = clampInt(rawInput?.meses_retroativos_recuperacao, 60, 1, 60);
  const recupBrutaC = economiaMensalC * BigInt(mesesRet);
  let taxaHonC = normalizeNonNegCents(rawInput?.taxa_honorarios_recuperacao_pct, "0.00");
  if (taxaHonC > 5000n) taxaHonC = 5000n;
  const honorariosC = divHalfUpBigInt(recupBrutaC * taxaHonC, 10000n);
  const recupLiqRawC = recupBrutaC - honorariosC;
  const recupLiqC = recupLiqRawC > 0n ? recupLiqRawC : 0n;

  const alertas = [];
  if (!isComercioInd && (recMonoC > 0n || recStC > 0n || recAmbosC > 0n)) {
    alertas.push(
      "PARCELA INCOMPATÍVEL COM O ANEXO DE SERVIÇOS: receitas de PIS/COFINS monofásico e ICMS-ST aplicam-se apenas a revenda/indústria (Anexos I e II). Essas parcelas foram mantidas com tributação integral nesta simulação.",
    );
  }
  if (!isServicos && recIssRetC > 0n) {
    alertas.push(
      "ISS RETIDO EM ANEXO DE COMÉRCIO/INDÚSTRIA: segregação de ISS retido na fonte aplica-se apenas a serviços (Anexos III, IV e V). Para mercadorias sujeitas a ST, utilize o campo ICMS-ST.",
    );
  }
  if (anexo === "anexo_4") {
    alertas.push(
      "ANEXO IV (CPP FORA DO DAS): além do DAS apurado no PGDAS-D, o Anexo IV exige recolhimento à parte de 20% de INSS patronal + RAT sobre pró-labore e folha (LC nº 123/2006, art. 18 § 5º-C). A segregação de ISS retido reduz apenas a parcela de ISS dentro do DAS.",
    );
  }
  if (acimaSublimite) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteC)}): acima da 5ª faixa, ICMS e ISS já são apurados fora do DAS (repartição ICMS/ISS = 0% dentro do PGDAS-D), restando apenas a segregação de PIS/COFINS monofásico.`,
    );
  }
  if (economiaMensalC === 0n) {
    alertas.push(
      "NENHUMA REDUÇÃO APLICÁVEL NO CENÁRIO INFORMADO: verifique o Anexo selecionado e os campos de receita segregada (monofásico, ICMS-ST ou ISS retido).",
    );
  }
  if (isComercioInd) {
    alertas.push(
      "Auditoria de NCM e CSOSN: garanta que apenas mercadorias classificadas com NCM monofásico (ex.: bebidas frias, autopeças, farmácia/perfumaria, pet/ração) ou ICMS-ST (CSOSN 500 na NF-e/NFC-e) sejam segregadas no PGDAS-D.",
    );
  } else {
    alertas.push(
      "Comprovação de ISS Retido: a dedução do ISS no PGDAS-D exige que o tomador do serviço tenha retido o ISS na NFS-e/contrato conforme art. 6º da LC nº 116/2003.",
    );
  }
  alertas.push(
    `Estimativa retroativa (${mesesRet} meses): projeta a economia mensal atual para trás; na prática exige conferência NCM/NFS-e e retificação mensal no PGDAS-D competência a competência (CTN art. 168 — janela de 5 anos).`,
  );

  const fmtPctBr = (pctC) => `${centsToFixed(pctC).replace(".", ",")}%`;
  const anexoLabel = SEGREGACAO_ANEXO_LABELS[anexo];
  const minutaContador = [
    "ASSUNTO: Auditoria de Segregação PGDAS-D (Monofásicos / ICMS-ST / ISS Retido) e Recuperação de 5 Anos",
    "",
    "Ao(À) Contador(a) Responsável — [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
    "",
    `Solicito revisão do enquadramento no PGDAS-D para o ${anexoLabel} (faixa ${faixaNum}, RBT12 de ${formatBrlFromCents(rbt12C)}, alíquota efetiva cheia ${fmtPctBr(aliqEfetivaSemC)}):`,
    `- Faturamento mensal analisado: ${formatBrlFromCents(fatTotalC)}`,
    `- Receita normal tributada integralmente: ${formatBrlFromCents(recNormalC)}`,
    `- Monofásico PIS/COFINS: ${formatBrlFromCents(recMonoC)} | ICMS-ST: ${formatBrlFromCents(recStC)} | Ambos: ${formatBrlFromCents(recAmbosC)} | ISS retido: ${formatBrlFromCents(recIssRetC)}`,
    `- DAS mensal estimado sem segregação: ${formatBrlFromCents(dasSemTotalC)} -> com segregação: ${formatBrlFromCents(dasComTotalC)} (alíquota média ${fmtPctBr(aliqEfetivaComC)})`,
    `- Economia mensal estimada: ${formatBrlFromCents(economiaMensalC)} (${formatBrlFromCents(economiaAnualC)}/ano)`,
    `- Potencial retroativo em ${mesesRet} meses: bruto ${formatBrlFromCents(recupBrutaC)} / líquido estimado ${formatBrlFromCents(recupLiqC)}`,
    "",
    "Pedidos objetivos:",
    "1. Auditar cadastro de NCMs (revenda monofásica PIS/COFINS e ICMS-ST CSOSN 500) ou NFS-e com ISS retido na fonte;",
    "2. Parametrizar a segregação correta nas próximas apurações mensais do PGDAS-D;",
    "3. Verificar competências pagas a maior nos últimos 60 meses para retificação do PGDAS-D e Pedido Eletrônico de Restituição/Compensação no Portal do Simples Nacional.",
  ].join("\n");

  const prazos = [
    {
      descricao:
        "Prazo decadencial de 5 anos (60 meses) para retificar o PGDAS-D e pleitear restituição ou compensação de tributos pagos a maior no Simples Nacional.",
      prazo_quantidade: 60,
      unidade: "meses",
      data_limite: null,
      base_legal: "Código Tributário Nacional (Lei nº 5.172/1966), art. 168",
    },
    {
      descricao:
        "Apuração e vencimento mensal do DAS segregado no PGDAS-D até o dia 20 do mês subsequente à competência.",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018, art. 40",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Cadastro de Produtos / ERP e Notas Fiscais (NF-e / NFC-e / NFS-e)",
      acao: "Auditar tabela de NCMs monofásicos de PIS/COFINS, itens com CSOSN 500 (ICMS-ST) ou notas de serviço com retenção confirmada de ISS pelo tomador.",
      documentos_sugeridos: [
        "XMLs de entradas e saídas (NF-e / NFC-e / NFS-e)",
        "Relatório de faturamento mensal por NCM / CST / CSOSN",
      ],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 2,
      canal: "Portal do Simples Nacional — PGDAS-D",
      acao: "Informar separadamente no PGDAS-D as parcelas sujeitas à tributação concentrada (monofásica), substituição tributária de ICMS ou retenção de ISS nas apurações mensais correntes.",
      documentos_sugeridos: ["Memória de cálculo mensal segregada"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 3,
      canal: "Portal do Simples Nacional — Retificação PGDAS-D (60 meses)",
      acao: "Para períodos passados não prescritos (últimos 5 anos), transmitir PGDAS-D retificadores competência a competência antes de protocolar restituição.",
      documentos_sugeridos: ["Recibos PGDAS-D originais e extratos DAS quitados"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 4,
      canal: "Portal do Simples Nacional / e-CAC — Pedido Eletrônico de Restituição",
      acao: "Solicitar restituição ou compensação dos valores pagos a maior via módulo específico do Simples Nacional (não utilizar PER/DCOMP comum para tributos dentro do DAS).",
      documentos_sugeridos: ["Demonstrativo de créditos por competência e NCM"],
      url_oficial: "https://cav.receita.fazenda.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Estatuto do Simples Nacional)",
      dispositivo: "Art. 18, §§ 4º, 4º-A (inciso I) e 14",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Determina a segregação de receitas com incidência monofásica, substituição tributária de ICMS e ISS retido para exclusão da respectiva fração no DAS.",
    },
    {
      norma: "Resolução CGSN nº 140/2018",
      dispositivo: "Art. 25, art. 25-A e arts. 129-133 (segregação e restituição)",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo:
        "Regulamenta a segregação no PGDAS-D e o pedido eletrônico de restituição ou compensação de pagamentos indevidos ou a maior no Simples Nacional.",
    },
    {
      norma: "Código Tributário Nacional (Lei nº 5.172/1966)",
      dispositivo: "Art. 168 (prazo quinquenal de extinção do direito de pleitear restituição)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm",
      resumo: "Limita o pedido administrativo de restituição aos últimos 5 anos (60 meses).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    anexo,
    faixa_simples: faixaNum,
    acima_sublimite_iss_icms: acimaSublimite,
    faturamento_mensal_total: centsToFixed(fatTotalC),
    rbt12_utilizada: centsToFixed(rbt12C),
    aliquota_efetiva_sem_segregacao_pct: centsToFixed(aliqEfetivaSemC),
    aliquota_efetiva_com_segregacao_pct: centsToFixed(aliqEfetivaComC),
    reparticao_pis_cofins_pct: centsToFixed(repPisBp4),
    reparticao_icms_iss_pct: centsToFixed(repIcmsIssBp4),
    das_sem_segregacao_mensal: centsToFixed(dasSemTotalC),
    das_com_segregacao_mensal: centsToFixed(dasComTotalC),
    economia_mensal: centsToFixed(economiaMensalC),
    economia_anual: centsToFixed(economiaAnualC),
    reducao_carga_pct: centsToFixed(reducaoCargaC),
    meses_retroativos_recuperacao: mesesRet,
    recuperacao_bruta_retroativa: centsToFixed(recupBrutaC),
    honorarios_recuperacao_estimados: centsToFixed(honorariosC),
    recuperacao_liquida_estimada: centsToFixed(recupLiqC),
    parcelas,
    minuta_contador: minutaContador,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 17: Simples Nacional (incluindo Anexo IV) x Lucro Presumido
// ---------------------------------------------------------------------------
const SP_ATIVIDADE_LABELS = {
  comercio: "Comércio (Anexo I)",
  industria: "Indústria (Anexo II)",
  servicos_anexo_3: "Serviços Gerais (Anexo III)",
  servicos_anexo_4: "Serviços Anexo IV (construção, limpeza, vigilância, advocacia)",
  servicos_anexo_5_fator_r: "Serviços Intelectuais / TI / Saúde (Anexo V ou III via Fator R)",
  transporte_passageiros: "Transporte Municipal / Metropolitano de Passageiros",
};

const SP_ANEXO_NAMES = {
  anexo_1: "Anexo I",
  anexo_2: "Anexo II",
  anexo_3: "Anexo III",
  anexo_4: "Anexo IV",
  anexo_5: "Anexo V",
};

function clampPctCents(val, fallbackStr, minC, maxC) {
  const c =
    val === undefined || val === null || val === ""
      ? toCents(fallbackStr)
      : toCents(val);
  if (c < minC) return minC;
  if (c > maxC) return maxC;
  return c;
}

export function evaluateSimplesVsPresumido(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const lp = params.lucro_presumido;

  const atvRaw = String(rawInput?.atividade ?? "servicos_anexo_4");
  const atividade = Object.hasOwn(SP_ATIVIDADE_LABELS, atvRaw) ? atvRaw : "servicos_anexo_4";

  const fatMC = toCents(rawInput?.faturamento_mensal ?? "30000.00");
  if (fatMC <= 0n) {
    throw new Error("faturamento_mensal deve ser maior que zero.");
  }

  const hasCustomRbt12 =
    rawInput?.rbt12_atual !== null &&
    rawInput?.rbt12_atual !== undefined &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rbt12C = hasCustomRbt12 ? toCents(rawInput.rbt12_atual) : fatMC * 12n;
  if (rbt12C <= 0n) {
    throw new Error("rbt12_atual deve ser maior que zero.");
  }

  const folhaEmpC = normalizeNonNegCents(rawInput?.folha_mensal_empregados, "6000.00");
  const proLaboreC = normalizeNonNegCents(rawInput?.pro_labore_mensal, "3000.00");
  const folhaTotalC = folhaEmpC + proLaboreC;
  const razaoFolhaPctC = divHalfUpBigInt(folhaTotalC * 10000n, fatMC);

  const issPctC = clampPctCents(rawInput?.aliquota_iss_municipal_pct, "5.00", 200n, 500n);
  const icmsPctC = clampPctCents(rawInput?.aliquota_icms_efetiva_pct, "4.00", 0n, 2500n);
  const ratPctC = clampPctCents(rawInput?.aliquota_rat_pct, "2.00", 50n, 600n);
  const contabSnC = normalizeNonNegCents(rawInput?.custo_contabilidade_simples_mensal, "250.00");
  const contabLpC = normalizeNonNegCents(
    rawInput?.custo_contabilidade_presumido_mensal,
    "600.00",
  );

  const tetoSimplesC = toCents(sn.teto_anual_simples);
  const sublimiteC = toCents(sn.sublimite_iss_icms);
  const simplesElegivel = rbt12C <= tetoSimplesC;
  const acimaSublimite = rbt12C > sublimiteC;

  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const fatorRAtingido = folhaTotalC * 10n ** BigInt(frParts.scale) >= fatMC * frParts.intVal;

  let anexoAplicado;
  if (atividade === "comercio") {
    anexoAplicado = "anexo_1";
  } else if (atividade === "industria") {
    anexoAplicado = "anexo_2";
  } else if (atividade === "servicos_anexo_3" || atividade === "transporte_passageiros") {
    anexoAplicado = "anexo_3";
  } else if (atividade === "servicos_anexo_4") {
    anexoAplicado = "anexo_4";
  } else {
    anexoAplicado = fatorRAtingido ? "anexo_3" : "anexo_5";
  }

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexoAplicado, params);
  const dasAnualRawC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = dasAnualRawC > 0n ? dasAnualRawC : 0n;
  const aliqNominalPctC = mulScaledHalfUp(10000n, faixa.aliquota);
  const aliqEfetivaDasPctC = divHalfUpBigInt(dasAnualRbt12C * 10000n, rbt12C);
  const dasMensalC = divHalfUpBigInt(fatMC * dasAnualRbt12C, rbt12C);

  const isMercadoria = atividade === "comercio" || atividade === "industria";
  const tributoIndiretoTipo = isMercadoria ? "ICMS" : "ISS";
  const taxaIndiretaPctC = isMercadoria ? icmsPctC : issPctC;
  const tributoIndiretoForaDasC = acimaSublimite
    ? divHalfUpBigInt(fatMC * taxaIndiretaPctC, 10000n)
    : 0n;

  const cppSnC =
    anexoAplicado === "anexo_4"
      ? mulScaledHalfUp(folhaTotalC, sn.anexo_4_cpp_patronal_fora_das)
      : 0n;
  const ratSnC = anexoAplicado === "anexo_4" ? divHalfUpBigInt(folhaEmpC * ratPctC, 10000n) : 0n;

  const encargosSnC = cppSnC + ratSnC;
  const cargaSnMC = dasMensalC + tributoIndiretoForaDasC + encargosSnC;
  const cargaSnAC = cargaSnMC * 12n;
  const aliqCargaSnPctC = divHalfUpBigInt(cargaSnMC * 10000n, fatMC);
  const custoTotalSnMC = cargaSnMC + contabSnC;
  const custoTotalSnAC = custoTotalSnMC * 12n;

  const resumoSn = {
    elegivel: simplesElegivel,
    anexo_aplicado: anexoAplicado,
    faixa_simples: faixaNum,
    acima_sublimite_iss_icms: acimaSublimite,
    aliquota_nominal_pct: centsToFixed(aliqNominalPctC),
    aliquota_efetiva_das_pct: centsToFixed(aliqEfetivaDasPctC),
    das_mensal: centsToFixed(dasMensalC),
    tributo_indireto_fora_das_mensal: centsToFixed(tributoIndiretoForaDasC),
    cpp_patronal_fora_das_mensal: centsToFixed(cppSnC),
    rat_fora_das_mensal: centsToFixed(ratSnC),
    encargos_folha_mensal: centsToFixed(encargosSnC),
    carga_tributaria_mensal: centsToFixed(cargaSnMC),
    carga_tributaria_anual: centsToFixed(cargaSnAC),
    aliquota_carga_tributaria_efetiva_pct: centsToFixed(aliqCargaSnPctC),
    custo_contabilidade_mensal: centsToFixed(contabSnC),
    custo_total_mensal: centsToFixed(custoTotalSnMC),
    custo_total_anual: centsToFixed(custoTotalSnAC),
  };

  // Lucro Presumido
  let presIrpjStr;
  let presCsllStr;
  if (isMercadoria) {
    presIrpjStr = lp.presuncao_irpj_comercio;
    presCsllStr = lp.presuncao_csll_comercio;
  } else if (atividade === "transporte_passageiros") {
    presIrpjStr = lp.presuncao_irpj_transporte_passageiros;
    presCsllStr = lp.presuncao_csll_comercio;
  } else {
    presIrpjStr = lp.presuncao_irpj_servicos;
    presCsllStr = lp.presuncao_csll_servicos;
  }

  const presIrpjPctC = mulScaledHalfUp(10000n, presIrpjStr);
  const presCsllPctC = mulScaledHalfUp(10000n, presCsllStr);
  const baseIrpjC = mulScaledHalfUp(fatMC, presIrpjStr);
  const irpjBaseC = mulScaledHalfUp(baseIrpjC, lp.aliquota_irpj);
  const adicLimC = toCents(lp.adicional_irpj_limite_mensal);
  const excessoAdicC = baseIrpjC > adicLimC ? baseIrpjC - adicLimC : 0n;
  const irpjAdicC = mulScaledHalfUp(excessoAdicC, lp.adicional_irpj_aliquota);
  const baseCsllC = mulScaledHalfUp(fatMC, presCsllStr);
  const csllC = mulScaledHalfUp(baseCsllC, lp.aliquota_csll);
  const pisC = mulScaledHalfUp(fatMC, lp.aliquota_pis);
  const cofinsC = mulScaledHalfUp(fatMC, lp.aliquota_cofins);
  const tributoIndiretoLpC = divHalfUpBigInt(fatMC * taxaIndiretaPctC, 10000n);
  const tributosReceitaLpC = irpjBaseC + irpjAdicC + csllC + pisC + cofinsC + tributoIndiretoLpC;

  const cppLpC = mulScaledHalfUp(folhaTotalC, lp.cpp_patronal_folha);
  const ratLpC = divHalfUpBigInt(folhaEmpC * ratPctC, 10000n);
  const terceirosLpC = mulScaledHalfUp(folhaEmpC, lp.terceiros_sistema_s_padrao);
  const encargosLpC = cppLpC + ratLpC + terceirosLpC;
  const cargaLpMC = tributosReceitaLpC + encargosLpC;
  const cargaLpAC = cargaLpMC * 12n;
  const aliqCargaLpPctC = divHalfUpBigInt(cargaLpMC * 10000n, fatMC);
  const custoTotalLpMC = cargaLpMC + contabLpC;
  const custoTotalLpAC = custoTotalLpMC * 12n;

  const resumoLp = {
    presuncao_irpj_pct: centsToFixed(presIrpjPctC),
    presuncao_csll_pct: centsToFixed(presCsllPctC),
    base_presumida_irpj_mensal: centsToFixed(baseIrpjC),
    irpj_base_mensal: centsToFixed(irpjBaseC),
    irpj_adicional_mensal: centsToFixed(irpjAdicC),
    csll_mensal: centsToFixed(csllC),
    pis_mensal: centsToFixed(pisC),
    cofins_mensal: centsToFixed(cofinsC),
    tributo_indireto_tipo: tributoIndiretoTipo,
    tributo_indireto_mensal: centsToFixed(tributoIndiretoLpC),
    tributos_sobre_receita_mensal: centsToFixed(tributosReceitaLpC),
    cpp_patronal_mensal: centsToFixed(cppLpC),
    rat_mensal: centsToFixed(ratLpC),
    terceiros_sistema_s_mensal: centsToFixed(terceirosLpC),
    encargos_folha_mensal: centsToFixed(encargosLpC),
    carga_tributaria_mensal: centsToFixed(cargaLpMC),
    carga_tributaria_anual: centsToFixed(cargaLpAC),
    aliquota_carga_tributaria_efetiva_pct: centsToFixed(aliqCargaLpPctC),
    custo_contabilidade_mensal: centsToFixed(contabLpC),
    custo_total_mensal: centsToFixed(custoTotalLpMC),
    custo_total_anual: centsToFixed(custoTotalLpAC),
  };

  let regimeRec;
  let econMC = 0n;
  let econAC = 0n;
  let pontoEq = null;

  if (!simplesElegivel) {
    regimeRec = "lucro_presumido";
  } else {
    if (custoTotalSnMC < custoTotalLpMC) {
      regimeRec = "simples_nacional";
      econMC = custoTotalLpMC - custoTotalSnMC;
    } else if (custoTotalLpMC < custoTotalSnMC) {
      regimeRec = "lucro_presumido";
      econMC = custoTotalSnMC - custoTotalLpMC;
    } else {
      regimeRec = "empate_tecnico";
    }
    econAC = econMC * 12n;

    const baseSnC = dasMensalC + tributoIndiretoForaDasC + contabSnC;
    const baseLpC = tributosReceitaLpC + contabLpC;
    const diffBaseC = baseSnC - baseLpC;
    if (diffBaseC <= 0n) {
      pontoEq = "0.00";
    } else {
      const deltaBp4 =
        anexoAplicado === "anexo_4"
          ? parseBp4(lp.terceiros_sistema_s_padrao)
          : parseBp4(lp.cpp_patronal_folha) + parseBp4(lp.terceiros_sistema_s_padrao) + ratPctC;
      pontoEq = centsToFixed(divHalfUpBigInt(diffBaseC * 100000000n, fatMC * deltaBp4));
    }
  }

  const fmtPctBr = (pctC) => `${centsToFixed(pctC).replace(".", ",")}%`;
  const tetoLpC = toCents(lp.teto_anual_faturamento);
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): alíquotas do Simples Nacional e do Lucro Presumido refletem a legislação vigente até consolidação da transição IBS/CBS.`,
    );
  }
  if (!simplesElegivel) {
    alertas.push(
      `FORA DO TETO DO SIMPLES NACIONAL (${formatBrlFromCents(tetoSimplesC)}): a RBT12 de ${formatBrlFromCents(rbt12C)} impede a opção pelo Simples Nacional, restando o Lucro Presumido (teto de ${formatBrlFromCents(tetoLpC)}/ano) ou Lucro Real.`,
    );
  } else if (acimaSublimite) {
    alertas.push(
      `ACIMA DO SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteC)}): no Simples Nacional, o ${tributoIndiretoTipo} deixa de integrar o DAS e passa a ser recolhido por fora conforme a alíquota municipal/estadual.`,
    );
  }
  if (atividade === "servicos_anexo_4") {
    alertas.push(
      "ANEXO IV (EX-MEI EM CONSTRUÇÃO, LIMPEZA, VIGILÂNCIA OU ADVOCACIA): diferente dos demais anexos do Simples, a empresa no Anexo IV recolhe 20% de CPP patronal + RAT por fora do DAS (LC 123 art. 18 § 5º-C), mas permanece ISENTA dos 5,8% de Terceiros / Sistema S (LC 123 art. 13 § 3º), vantagem mantida frente ao Lucro Presumido.",
    );
  }
  if (atividade === "servicos_anexo_5_fator_r") {
    if (fatorRAtingido) {
      alertas.push(
        `FATOR R ATINGIDO (${fmtPctBr(razaoFolhaPctC)} >= 28,00%): a atividade foi enquadrada no Anexo III no Simples Nacional. Use a Ferramenta 8 (Fator R) para calibrar o pró-labore mínimo com isenção de IRRF da Lei nº 15.270/2025.`,
      );
    } else {
      alertas.push(
        `FATOR R ABAIXO DE 28% (${fmtPctBr(razaoFolhaPctC)}): sem atingir 28% de folha + pró-labore sobre o faturamento, o Simples aplica o Anexo V (mais caro). Simule o ajuste de pró-labore na Ferramenta 8 (Fator R) antes de migrar para o Lucro Presumido.`,
      );
    }
  }
  if (irpjAdicC > 0n) {
    alertas.push(
      `ADICIONAL DE 10% DE IRPJ NO PRESUMIDO: a base presumida mensal (${formatBrlFromCents(baseIrpjC)}) ultrapassou ${formatBrlFromCents(adicLimC)}, gerando adicional de ${formatBrlFromCents(irpjAdicC)}/mês (Lei nº 9.430/1996).`,
    );
  }
  if (atividade === "industria") {
    alertas.push(
      "INDÚSTRIA NO LUCRO PRESUMIDO: considere separadamente eventual IPI sobre produtos industrializados e o efeito de créditos não cumulativos se o porte exigir Lucro Real.",
    );
  }
  alertas.push(
    "JANELA ANUAL DE OPÇÃO EM JANEIRO: a mudança de regime entre Simples Nacional e Lucro Presumido deve ser formalizada até o último dia útil de janeiro e vale de forma irretratável para todo o ano-calendário (LC nº 123/2006, art. 16 § 2º).",
  );
  alertas.push(
    "REFORMA TRIBUTÁRIA 2027+ (LC 214/2025): se seus clientes forem majoritariamente PJ (B2B), avalie na Ferramenta 10 (/reforma-tributaria-me/) o impacto do crédito de IBS/CBS no Simples Híbrido vs. Lucro Presumido.",
  );

  const ativLabel = SP_ATIVIDADE_LABELS[atividade];
  const anexoStr = SP_ANEXO_NAMES[anexoAplicado];
  const recLabel =
    regimeRec === "simples_nacional"
      ? "Simples Nacional"
      : regimeRec === "lucro_presumido"
        ? "Lucro Presumido"
        : "Empate Técnico";
  const eqStr =
    pontoEq !== null
      ? `${fmtPctBr(toCents(pontoEq))} da folha sobre o faturamento`
      : "N/A (RBT12 acima do teto de R$ 4,8 milhões)";

  const minutaContador = [
    "ASSUNTO: Planejamento Tributário Anual - Simples Nacional vs. Lucro Presumido",
    "",
    "Ao(À) Contador(a) Responsável - [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
    "",
    `Solicito validação do regime tributário para ${ativLabel}:`,
    `- Faturamento mensal analisado: ${formatBrlFromCents(fatMC)} (RBT12: ${formatBrlFromCents(rbt12C)})`,
    `- Folha empregados: ${formatBrlFromCents(folhaEmpC)} | Pró-labore: ${formatBrlFromCents(proLaboreC)} (Razão folha/receita: ${fmtPctBr(razaoFolhaPctC)})`,
    `- Simples Nacional (${anexoStr}, faixa ${faixaNum}): DAS ${formatBrlFromCents(dasMensalC)} + CPP/RAT fora DAS ${formatBrlFromCents(encargosSnC)} + contabilidade ${formatBrlFromCents(contabSnC)} = ${formatBrlFromCents(custoTotalSnMC)}/mês (${formatBrlFromCents(custoTotalSnAC)}/ano, carga ${fmtPctBr(aliqCargaSnPctC)})`,
    `- Lucro Presumido (${tributoIndiretoTipo} ${fmtPctBr(taxaIndiretaPctC)}): tributos s/ receita ${formatBrlFromCents(tributosReceitaLpC)} + folha c/ Terceiros ${formatBrlFromCents(encargosLpC)} + contabilidade ${formatBrlFromCents(contabLpC)} = ${formatBrlFromCents(custoTotalLpMC)}/mês (${formatBrlFromCents(custoTotalLpAC)}/ano, carga ${fmtPctBr(aliqCargaLpPctC)})`,
    `- Regime indicado na simulação: ${recLabel} (economia de ${formatBrlFromCents(econMC)}/mês | ${formatBrlFromCents(econAC)}/ano)`,
    `- Ponto de equilíbrio estimado: ${eqStr}`,
    "",
    "Pedidos objetivos:",
    "1. Conferir eventual variação na alíquota de ISS municipal ou crédito real de ICMS;",
    "2. Confirmar se haverá transferência de crédito B2B ou retenções na fonte relevantes;",
    "3. Formalizar a opção definitiva até o último dia útil de janeiro, se vantajosa.",
  ].join("\n");

  const prazos = [
    {
      descricao:
        "Prazo anual para opção ou exclusão voluntária do Simples Nacional (efeitos irretratáveis no ano-calendário)",
      prazo_quantidade: 1,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006, art. 16 § 2º e Res. CGSN nº 140/2018 (até 31 de janeiro)",
    },
    {
      descricao: "Vencimento mensal do DAS (PGDAS-D) e das contribuições de folha (DCTFWeb)",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Portal do Simples Nacional / e-CAC",
      acao: "Levantar RBT12 efetiva, folhas dos últimos 12 meses e margem real antes do fim de janeiro para decidir entre Simples Nacional e Lucro Presumido.",
      documentos_sugeridos: [
        "Extrato PGDAS-D / RBT12",
        "Folha eSocial + guias DCTFWeb",
        "Alíquota exata de ISS ou regime estadual de ICMS",
      ],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 2,
      canal: "Simulador de Fator R & Reforma Tributária (Ferramentas 8 e 10)",
      acao: "Caso esteja no Anexo V ou atenda clientes PJ (B2B), simular pró-labore ótimo de 28% e transferência de crédito IBS/CBS em 2027+ antes de alterar o regime.",
      documentos_sugeridos: [
        "Projeção de faturamento B2B vs. B2C",
        "Contrato social e CNAEs cadastrados no CNPJ",
      ],
      url_oficial: "https://vstiago.github.io/mei-br/reforma-tributaria-me/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Simples Nacional)",
      dispositivo: "Art. 13 § 3º (isenção Sistema S), art. 16 § 2º e art. 18 §§ 5º-C e 5º-J",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Fixa CPP patronal fora do DAS no Anexo IV com isenção de 5,8% de Terceiros, regra do Fator R (28%) e prazo de opção anual em janeiro.",
    },
    {
      norma: "Leis nº 9.249/1995 (arts. 15 e 20), 9.430/1996 e 9.718/1998",
      dispositivo: "Presunção 8%/12%/16%/32%, IRPJ 15% + adicional 10%, CSLL 9% e PIS/COFINS",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l9249.htm",
      resumo:
        "Define bases presumidas e alíquotas do Lucro Presumido, além do adicional de 10% de IRPJ sobre parcela mensal acima de R$ 20.000,00.",
    },
    {
      norma: "Lei nº 8.212/1991 (art. 22) e LC nº 116/2003",
      dispositivo: "CPP 20%, RAT, Terceiros (5,8%) e ISS municipal (2% a 5%)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
      resumo:
        "Estabelece encargos previdenciários patronais sobre folha no Lucro Presumido e faixa legal do ISS municipal.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    atividade,
    faturamento_mensal: centsToFixed(fatMC),
    rbt12_utilizada: centsToFixed(rbt12C),
    folha_total_mensal: centsToFixed(folhaTotalC),
    razao_folha_receita_pct: centsToFixed(razaoFolhaPctC),
    simples_nacional: resumoSn,
    lucro_presumido: resumoLp,
    regime_recomendado: regimeRec,
    economia_mensal_melhor_regime: centsToFixed(econMC),
    economia_anual_melhor_regime: centsToFixed(econAC),
    ponto_equilibrio_folha_receita_pct: pontoEq,
    minuta_contador: minutaContador,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 18: Nanoempreendedor (LC 214/2025) x MEI x ME (Virada 2027)
// ---------------------------------------------------------------------------
const NANO_ATIVIDADES = new Set(["servicos", "comercio", "motorista_entregador_app"]);
const NANO_PLANOS_INSS = new Set(["simplificado_11", "normal_20", "nenhum"]);
const NANO_ANEXOS_ME = new Set(["anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"]);
const NANO_PRIORITY = { mei: 0, nanoempreendedor_cpf: 1, me_simples: 2 };

export function evaluateNanoempreendedor(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smC = toCents(params.salario_minimo.valor);
  const tetoInssC = toCents(params.inss.teto_mensal);
  const nano = params.nanoempreendedor;
  const mei = params.mei;
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;

  const atvRaw = String(rawInput?.atividade ?? "servicos");
  const atividade = NANO_ATIVIDADES.has(atvRaw) ? atvRaw : "servicos";

  const receitaC = toCents(rawInput?.receita_bruta_anual ?? "42000.00");
  if (receitaC <= 0n) {
    throw new Error("receita_bruta_anual deve ser maior que zero.");
  }
  const despesasC = normalizeNonNegCents(rawInput?.despesas_comprovadas_anuais, "6000.00");
  const lucroOpC = receitaC > despesasC ? receitaC - despesasC : 0n;

  const precisaNfB2b = Boolean(rawInput?.precisa_emitir_nf_pj_b2b ?? false);
  const profRegOuSocio = Boolean(rawInput?.profissao_regulamentada_ou_socio_pj ?? false);

  const planoRaw = String(rawInput?.plano_inss_autonomo ?? "simplificado_11");
  const planoInss = NANO_PLANOS_INSS.has(planoRaw) ? planoRaw : "simplificado_11";

  const anexoRaw = String(rawInput?.anexo_me ?? "anexo_3");
  const anexoMe = NANO_ANEXOS_ME.has(anexoRaw) ? anexoRaw : "anexo_3";

  const contabMeMC = normalizeNonNegCents(rawInput?.custo_contabilidade_me_mensal, "250.00");
  const dependentes = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const limiteNanoC = toCents(nano.limite_anual_referencia);
  const limiteMeiC = toCents(mei.limite_anual_geral);

  let recConsideradaNanoC;
  let tetoBrutoEfetivoNanoC;
  if (atividade === "motorista_entregador_app") {
    recConsideradaNanoC = mulScaledHalfUp(receitaC, nano.fator_receita_app);
    const fParts = parseDecimalParts(nano.fator_receita_app);
    tetoBrutoEfetivoNanoC = divHalfUpBigInt(limiteNanoC * 10n ** BigInt(fParts.scale), fParts.intVal);
  } else {
    recConsideradaNanoC = receitaC;
    tetoBrutoEfetivoNanoC = limiteNanoC;
  }

  // 1. Nanoempreendedor / CPF Autonomo
  const motivosNano = [];
  if (recConsideradaNanoC >= limiteNanoC) {
    if (atividade === "motorista_entregador_app") {
      motivosNano.push(
        `Receita considerada de 25% (${formatBrlFromCents(recConsideradaNanoC)}) não é estritamente inferior ao teto do Nanoempreendedor (${formatBrlFromCents(limiteNanoC)}, bruto efetivo ${formatBrlFromCents(tetoBrutoEfetivoNanoC)}): exige inscrição no CNPJ Técnico IBS/CBS.`,
      );
    } else {
      motivosNano.push(
        `Receita bruta anual (${formatBrlFromCents(receitaC)}) não é estritamente inferior a ${formatBrlFromCents(limiteNanoC)} (50% do teto MEI): exige inscrição no CNPJ Técnico IBS/CBS ou abertura de MEI.`,
      );
    }
  }
  if (profRegOuSocio) {
    motivosNano.push(
      "Atividade intelectual regulamentada ou participação societária veda o enquadramento como Nanoempreendedor (LC nº 214/2025 art. 26 c/c LC 123 art. 18-A §§ 4º e 4º-B).",
    );
  }
  if (precisaNfB2b) {
    motivosNano.push(
      "Necessidade de CNPJ/NF PJ para clientes B2B incompatível com dispensa de CNPJ do Nanoempreendedor (Ato Conjunto RFB/CGIBS nº 6/2026).",
    );
  }

  let inssNanoC = 0n;
  if (planoInss === "simplificado_11") {
    inssNanoC = mulScaledHalfUp(smC, nano.inss_autonomo_aliquota_simplificada) * 12n;
  } else if (planoInss === "normal_20") {
    const lucroMC = divHalfUpBigInt(lucroOpC, 12n);
    const minSmOrLucroC = lucroMC > smC ? lucroMC : smC;
    const baseInssMC = minSmOrLucroC < tetoInssC ? minSmOrLucroC : tetoInssC;
    inssNanoC = mulScaledHalfUp(baseInssMC, nano.inss_autonomo_aliquota_normal) * 12n;
  }

  const irpfNanoC = computeAnnualIrpfCents(lucroOpC, inssNanoC, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const custoTotalNanoC = inssNanoC + irpfNanoC;
  const rendaLiqNanoC = lucroOpC - custoTotalNanoC;
  const cargaNanoPctC = divHalfUpBigInt(custoTotalNanoC * 10000n, receitaC);

  const cenNano = {
    enquadramento: "nanoempreendedor_cpf",
    titulo: "CPF Autônomo / Nanoempreendedor (LC 214/2025)",
    elegivel: motivosNano.length === 0,
    motivos_inelegibilidade: motivosNano,
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: "0.00",
    inss_anual: centsToFixed(inssNanoC),
    irpf_anual: centsToFixed(irpfNanoC),
    custo_contabilidade_anual: "0.00",
    custo_total_anual: centsToFixed(custoTotalNanoC),
    renda_liquida_anual: centsToFixed(rendaLiqNanoC),
    carga_total_pct: centsToFixed(cargaNanoPctC),
    cobertura_inss_inclusa: planoInss !== "nenhum",
    _rendaLiqC: rendaLiqNanoC,
  };

  // 2. MEI (SIMEI)
  const motivosMei = [];
  if (profRegOuSocio) {
    motivosMei.push(
      "Ocupação intelectual regulamentada ou condição de sócio/administrador em outra empresa é vedada no SIMEI (LC nº 123/2006 art. 18-A § 4º).",
    );
  }
  if (receitaC > limiteMeiC) {
    motivosMei.push(
      `Receita bruta anual (${formatBrlFromCents(receitaC)}) excede o teto do MEI na vigência (${formatBrlFromCents(limiteMeiC)}).`,
    );
  }

  const inssMeiC = mulScaledHalfUp(smC, mei.inss_aliquota_geral) * 12n;
  const tributoFixoMC = toCents(atividade === "comercio" ? mei.icms_fixo : mei.iss_fixo);
  const tributosPjMeiC = tributoFixoMC * 12n;

  let presRateStr;
  if (atividade === "comercio") {
    presRateStr = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "motorista_entregador_app") {
    presRateStr = irpfCfg.presuncao_transporte_passageiros;
  } else {
    presRateStr = irpfCfg.presuncao_servicos;
  }

  const tetoPresMeiC = mulScaledHalfUp(receitaC, presRateStr);
  const isentoMeiC = lucroOpC < tetoPresMeiC ? lucroOpC : tetoPresMeiC;
  const tribMeiC = lucroOpC > isentoMeiC ? lucroOpC - isentoMeiC : 0n;
  const irpfMeiC = computeAnnualIrpfCents(tribMeiC, 0n, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const custoTotalMeiC = tributosPjMeiC + inssMeiC + irpfMeiC;
  const rendaLiqMeiC = lucroOpC - custoTotalMeiC;
  const cargaMeiPctC = divHalfUpBigInt(custoTotalMeiC * 10000n, receitaC);

  const cenMei = {
    enquadramento: "mei",
    titulo: "MEI (Simples SIMEI)",
    elegivel: motivosMei.length === 0,
    motivos_inelegibilidade: motivosMei,
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: centsToFixed(tributosPjMeiC),
    inss_anual: centsToFixed(inssMeiC),
    irpf_anual: centsToFixed(irpfMeiC),
    custo_contabilidade_anual: "0.00",
    custo_total_anual: centsToFixed(custoTotalMeiC),
    renda_liquida_anual: centsToFixed(rendaLiqMeiC),
    carga_total_pct: centsToFixed(cargaMeiPctC),
    cobertura_inss_inclusa: true,
    _rendaLiqC: rendaLiqMeiC,
  };

  // 3. ME (Simples Nacional)
  const { faixa: faixaMe } = selectSimplesBracketIndexed(receitaC, anexoMe, params);
  const rawDasMeC = mulScaledHalfUp(receitaC, faixaMe.aliquota) - toCents(faixaMe.deducao);
  const dasAnualMeC = rawDasMeC > 0n ? rawDasMeC : 0n;
  const proLaboreMC = smC;
  const proLaboreAC = proLaboreMC * 12n;
  const inssMeC = mulScaledHalfUp(proLaboreMC, sn.inss_pro_labore_aliquota) * 12n;
  const cppMeC =
    anexoMe === "anexo_4"
      ? mulScaledHalfUp(proLaboreMC, sn.anexo_4_cpp_patronal_fora_das) * 12n
      : 0n;
  const tributosPjMeC = dasAnualMeC + cppMeC;
  const irpfMeC = computeAnnualIrpfCents(proLaboreAC, inssMeC, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const contabMeC = contabMeMC * 12n;
  const custoTotalMeC = tributosPjMeC + inssMeC + irpfMeC + contabMeC;
  const rendaLiqMeC = lucroOpC - custoTotalMeC;
  const cargaMePctC = divHalfUpBigInt(custoTotalMeC * 10000n, receitaC);

  const cenMe = {
    enquadramento: "me_simples",
    titulo: "ME (Simples Nacional)",
    elegivel: true,
    motivos_inelegibilidade: [],
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: centsToFixed(tributosPjMeC),
    inss_anual: centsToFixed(inssMeC),
    irpf_anual: centsToFixed(irpfMeC),
    custo_contabilidade_anual: centsToFixed(contabMeC),
    custo_total_anual: centsToFixed(custoTotalMeC),
    renda_liquida_anual: centsToFixed(rendaLiqMeC),
    carga_total_pct: centsToFixed(cargaMePctC),
    cobertura_inss_inclusa: true,
    _rendaLiqC: rendaLiqMeC,
  };

  const cenariosInternos = [cenNano, cenMei, cenMe];
  const elegiveis = cenariosInternos.filter((c) => c.elegivel);
  const orderedElig = [...elegiveis].sort(
    (a, b) => NANO_PRIORITY[a.enquadramento] - NANO_PRIORITY[b.enquadramento],
  );
  let best = orderedElig[0];
  for (let i = 1; i < orderedElig.length; i += 1) {
    if (orderedElig[i]._rendaLiqC > best._rendaLiqC) {
      best = orderedElig[i];
    }
  }

  let hasOther = false;
  let maxOtherC = 0n;
  for (const c of elegiveis) {
    if (c.enquadramento === best.enquadramento) continue;
    if (!hasOther || c._rendaLiqC > maxOtherC) {
      hasOther = true;
      maxOtherC = c._rendaLiqC;
    }
  }
  const economiaVsAltC = hasOther && best._rendaLiqC > maxOtherC ? best._rendaLiqC - maxOtherC : 0n;

  const cenariosDto = cenariosInternos.map(({ _rendaLiqC: _, ...dto }) => dto);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): projeta teto MEI de ${formatBrlFromCents(limiteMeiC)}/ano (LC nº 238/2026) e limite do Nanoempreendedor em 50% (${formatBrlFromCents(limiteNanoC)}/ano) frente à base vigente de R$ 40.500,00 sobre R$ 81 mil.`,
    );
  }
  if (!nano.vigente) {
    alertas.push(
      "TRANSICÃO IBS/CBS INICIA EM 2027: em 2026 ainda não há cobrança efetiva de IBS/CBS para PF, mas o Ato Conjunto RFB/CGIBS nº 6/2026 já dispensa o Nanoempreendedor do CNPJ Técnico IBS/CBS até 31/12/2028.",
    );
  }
  if (atividade === "motorista_entregador_app") {
    alertas.push(
      `REGRA DOS 25% PARA MOTORISTA/ENTREGADOR DE APP (LC 214 art. 26 § 10): para o teto do Nanoempreendedor conta apenas 25% do valor bruto (elevando o teto bruto efetivo para ${formatBrlFromCents(tetoBrutoEfetivoNanoC)}/ano). ATENÇÃO: esse fator de 25% NÃO se aplica ao IRPF/Carnê-Leão, onde transporte de passageiros/carga possui presunção própria (Lei nº 7.713/1988 art. 9º) ou livro-caixa de despesas.`,
    );
  }
  if (planoInss === "nenhum") {
    alertas.push(
      "NANOEMPREENDEDOR SEM COBERTURA DO INSS: ao contrário do MEI (que recolhe 5% no DAS e garante aposentadoria por idade, incapacidade e salário-maternidade), atuar apenas como Nanoempreendedor no CPF sem guia GPS própria deixa você descoberto no INSS.",
    );
  }
  if (recConsideradaNanoC === limiteNanoC) {
    alertas.push(
      `REGRA ESTRITA (< 50%): a receita considerada (${formatBrlFromCents(recConsideradaNanoC)}) é exatamente igual ao limite (${formatBrlFromCents(limiteNanoC)}). A lei exige receita ESTRITAMENTE INFERIOR ao teto - atingindo o valor exato, perde-se o enquadramento como Nanoempreendedor.`,
    );
  }
  if (precisaNfB2b) {
    alertas.push(
      "EXIGÊNCIA B2B DE CNPJ / NOTA FISCAL: clientes Pessoa Jurídica geralmente exigem NFS-e ou NF-e vinculada a CNPJ ativo; nesse caso o MEI ou a ME supera a atuação no CPF.",
    );
  }
  alertas.push(
    "OBRIGAÇÕES DE PESSOA FÍSICA NO CPF: a isenção de IBS/CBS do Nanoempreendedor não afasta o Carnê-Leão/DIRPF (Lei nº 15.270/2025 isenta até R$ 5.000/mês), eventual Receita Saúde para profissionais liberais e a verificação de ISS autônomo na prefeitura.",
  );

  const prazos = [
    {
      descricao:
        "Dispensa temporária de inscrição no CNPJ Técnico e emissão de documentos fiscais do IBS/CBS para o Nanoempreendedor",
      prazo_quantidade: 2028,
      unidade: "anos",
      data_limite: null,
      base_legal: "Ato Conjunto RFB/CGIBS nº 6/2026 (efeitos até 31/12/2028)",
    },
    {
      descricao: "Entrega anual da DASN-SIMEI (MEI) e DIRPF (CPF) quando obrigado",
      prazo_quantidade: 5,
      unidade: "meses",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018 art. 109 e IN RFB nº 2.312/2026 (até 31/05)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Calculadora / Meu Imposto de Renda & Portal do Empreendedor (.gov.br)",
      acao: "Monitorar receita bruta mensal no CPF (incluindo todas as plataformas digitais) para verificar se permanece estritamente abaixo de 50% do teto MEI ou se compensa formalizar MEI gratuito com INSS de 5% e CNPJ.",
      documentos_sugeridos: [
        "Informes anuais ou extratos de plataformas digitais",
        "Comprovantes de despesas dedutíveis no livro-caixa PF",
        "Recibos de clientes PJ / PF",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
    },
    {
      ordem: 2,
      canal: "Meu INSS / Guia da Previdência Social (GPS 1163 ou 1007)",
      acao: "Se optar por atuar como autônomo/Nanoempreendedor sem MEI, manter recolhimento mensal via GPS (código 1163 de 11% ou 1007 de 20%) para não perder qualidade de segurado.",
      documentos_sugeridos: ["Comprovantes mensais de pagamento da GPS ou DAS-MEI"],
      url_oficial: "https://meu.inss.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 214/2025 e Ato Conjunto RFB/CGIBS nº 6/2026",
      dispositivo: "Art. 26, IV, §§ 1º e 10 e dispensa de CNPJ Técnico até 31/12/2028",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
      resumo:
        "Define o Nanoempreendedor (receita bruta inferior a 50% do teto MEI, sem adesão ao SIMEI e considerando 25% em apps de transporte/entrega) como não contribuinte de IBS e CBS.",
    },
    {
      norma: "Lei Complementar nº 123/2006 (art. 18-A) e Lei nº 15.270/2025",
      dispositivo: "Enquadramento SIMEI (5% INSS) e tabela anual IRPF (isenção R$ 60 mil)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Regula limites/impedimentos do MEI e aplica redução de IRPF até R$ 60 mil anuais (transição até R$ 88,2 mil) na comparação CPF vs. PJ.",
    },
    {
      norma: "Lei nº 8.212/1991 (art. 21)",
      dispositivo: "Contribuinte individual (20% padrão / 11% plano simplificado s/ 1 SM)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
      resumo:
        "Estabelece alíquotas previdenciárias do autônomo no CPF em contraste com a alíquota reduzida de 5% do MEI no DAS.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    atividade,
    nanoempreendedor_vigente_na_data: Boolean(nano.vigente),
    limite_nanoempreendedor_anual: centsToFixed(limiteNanoC),
    teto_bruto_efetivo_nano_anual: centsToFixed(tetoBrutoEfetivoNanoC),
    receita_considerada_nano_anual: centsToFixed(recConsideradaNanoC),
    limite_mei_anual: centsToFixed(limiteMeiC),
    cenarios: cenariosDto,
    enquadramento_recomendado: best.enquadramento,
    renda_liquida_recomendada_anual: best.renda_liquida_anual,
    economia_anual_vs_melhor_alternativa_elegivel: centsToFixed(economiaVsAltC),
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 19: Planejador de Retirada de Socios ME & Decisor EI vs. SLU vs. LTDA
// ---------------------------------------------------------------------------
function computeQuotasBp(n, principalPctRaw) {
  if (n === 1) return [10000n];
  const hasP1 =
    principalPctRaw !== undefined &&
    principalPctRaw !== null &&
    String(principalPctRaw).trim() !== "";
  if (hasP1) {
    const rawBp = toCents(principalPctRaw);
    if (rawBp > 0n && rawBp < 10000n) {
      const maxP1 = BigInt(10000 - (n - 1));
      const clampedRaw = rawBp < 1n ? 1n : rawBp;
      const p1Bp = clampedRaw < maxP1 ? clampedRaw : maxP1;
      const rest = 10000n - p1Bp;
      const nRest = BigInt(n - 1);
      const q = rest / nRest;
      const rem = rest - q * nRest;
      const res = [p1Bp, q + rem];
      for (let i = 0; i < n - 2; i += 1) {
        res.push(q);
      }
      return res;
    }
  }
  const nBig = BigInt(n);
  const q = 10000n / nBig;
  const rem = 10000n - q * nBig;
  const res = [q + rem];
  for (let i = 0; i < n - 1; i += 1) {
    res.push(q);
  }
  return res;
}

function selectAnexoRetirada(atividade, fatorRAtingido) {
  if (atividade === "comercio") return "anexo_1";
  if (atividade === "industria") return "anexo_2";
  if (atividade === "servicos_anexo_3" || atividade === "transporte_passageiros") return "anexo_3";
  if (atividade === "servicos_anexo_4") return "anexo_4";
  return fatorRAtingido ? "anexo_3" : "anexo_5";
}

export function evaluateRetiradaSociosMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;
  const divCfg = params.dividendos_me;
  const smC = toCents(params.salario_minimo.valor);
  const tetoInssC = toCents(params.inss.teto_mensal);

  const atividade = String(rawInput?.atividade ?? "servicos_anexo_3");
  const rawFatC = toCents(rawInput?.faturamento_mensal ?? "35000.00");
  const fatMC = rawFatC > 0n ? rawFatC : 1n;

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12C = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMC * 12n;
  const rbt12C = rawRbt12C > 0n ? rawRbt12C : fatMC * 12n;

  const despMC = normalizeNonNegCents(rawInput?.despesas_operacionais_mensais, "5000.00");
  const folhaEmpMC = normalizeNonNegCents(rawInput?.folha_mensal_empregados, "0.00");
  const nSocios = clampInt(rawInput?.quantidade_socios, 1, 1, 10);

  const minPlSmC = smC * BigInt(nSocios);
  const fatorRAplicavel = atividade === "servicos_anexo_5_fator_r";
  let proLaboreRecC;
  if (fatorRAplicavel) {
    const folhaAlvo28C = ceilMulRateCents(fatMC, sn.fator_r_minimo);
    const gapFolhaC = folhaAlvo28C > folhaEmpMC ? folhaAlvo28C - folhaEmpMC : 0n;
    proLaboreRecC = minPlSmC > gapFolhaC ? minPlSmC : gapFolhaC;
  } else {
    proLaboreRecC = minPlSmC;
  }

  const hasPlManual =
    rawInput?.pro_labore_total_mensal !== undefined &&
    rawInput?.pro_labore_total_mensal !== null &&
    String(rawInput.pro_labore_total_mensal).trim() !== "";
  const proLaboreTotalC = hasPlManual
    ? normalizeNonNegCents(rawInput.pro_labore_total_mensal, "0.00")
    : proLaboreRecC;

  const folhaTotalC = folhaEmpMC + proLaboreTotalC;
  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const fatorRAtingido =
    folhaTotalC * 10n ** BigInt(frParts.scale) >= fatMC * frParts.intVal;
  const anexoAplicado = selectAnexoRetirada(atividade, fatorRAtingido);

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexoAplicado, params);
  const rawDasAnualC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = rawDasAnualC > 0n ? rawDasAnualC : 0n;
  const dasMensalC = divHalfUpBigInt(fatMC * dasAnualRbt12C, rbt12C);

  const cppAnexo4MC =
    anexoAplicado === "anexo_4"
      ? mulScaledHalfUp(folhaTotalC, sn.anexo_4_cpp_patronal_fora_das)
      : 0n;

  const rawLucroContabC =
    fatMC - despMC - folhaEmpMC - proLaboreTotalC - dasMensalC - cppAnexo4MC;
  const lucroContabilMC = rawLucroContabC > 0n ? rawLucroContabC : 0n;

  let presRateStr;
  if (atividade === "comercio" || atividade === "industria") {
    presRateStr = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "transporte_passageiros") {
    presRateStr = irpfCfg.presuncao_transporte_passageiros;
  } else {
    presRateStr = irpfCfg.presuncao_servicos;
  }

  const tetoSemContabC = mulScaledHalfUp(fatMC, presRateStr);
  const isentoSemContabTotalC =
    lucroContabilMC < tetoSemContabC ? lucroContabilMC : tetoSemContabC;
  const tribSemContabTotalC =
    lucroContabilMC > isentoSemContabTotalC ? lucroContabilMC - isentoSemContabTotalC : 0n;

  const possuiEscrit =
    rawInput?.possui_escrituracao_contabil !== undefined
      ? Boolean(rawInput.possui_escrituracao_contabil)
      : true;
  const isentoTotalC = possuiEscrit ? lucroContabilMC : isentoSemContabTotalC;
  const tribTotalC = possuiEscrit ? 0n : tribSemContabTotalC;

  const periodicidade = String(rawInput?.periodicidade_distribuicao ?? "mensal");
  const cadenceMap = {
    mensal: [1n, 12n, "Mensal (12x/ano)"],
    trimestral: [3n, 4n, "Trimestral (4x/ano)"],
    semestral: [6n, 2n, "Semestral (2x/ano)"],
    anual_unica: [12n, 1n, "Parcela unica anual (1x/ano)"],
  };
  const [mesesEvento, eventosAno, labelCadence] =
    cadenceMap[periodicidade] || cadenceMap.mensal;

  const quotasBp = computeQuotasBp(nSocios, rawInput?.participacao_socio_principal_pct);
  const dependentesPrincipal = clampInt(rawInput?.dependentes_socio_principal, 0, 0, 20);
  const outrasPfPrincipalC = normalizeNonNegCents(
    rawInput?.outras_rendas_pf_anuais_socio_principal,
    "0.00",
  );
  const lim50kC = toCents(divCfg.limite_mensal_isento_por_pj);
  const lim600kC = toCents(divCfg.irpfm_limite_anual_renda_total);
  const degrauTotal = Boolean(divCfg.incide_sobre_total_efeito_degrau);

  const socios = [];
  let econEscritAnualC = 0n;
  let irrfDivTotalEscC = 0n;
  let irrfDivTotalOtimoC = 0n;
  let econCalTotalC = 0n;
  let qualquerTrava50k = false;
  let qualquerIrpfm600k = false;

  for (let i = 0; i < quotasBp.length; i += 1) {
    const idx = i + 1;
    const bp = quotasBp[i];
    const plMC = divHalfUpBigInt(proLaboreTotalC * bp, 10000n);
    const baseInssC = plMC < tetoInssC ? plMC : tetoInssC;
    const inssMC = mulScaledHalfUp(baseInssC, sn.inss_pro_labore_aliquota);
    const lucroIsentoMC = divHalfUpBigInt(isentoTotalC * bp, 10000n);
    const lucroTribMC = divHalfUpBigInt(tribTotalC * bp, 10000n);

    const deps = idx === 1 ? dependentesPrincipal : 0;
    const irrfPlMC = computeMonthlyIrrfCents(
      plMC + lucroTribMC,
      inssMC,
      deps,
      irpfCfg,
    ).irrfDevidoCents;

    const irrfComCC = computeMonthlyIrrfCents(plMC, inssMC, deps, irpfCfg).irrfDevidoCents;
    const tribSemCMC = divHalfUpBigInt(tribSemContabTotalC * bp, 10000n);
    const irrfSemCC = computeMonthlyIrrfCents(
      plMC + tribSemCMC,
      inssMC,
      deps,
      irpfCfg,
    ).irrfDevidoCents;
    const diffEscritMC = irrfSemCC > irrfComCC ? irrfSemCC - irrfComCC : 0n;
    econEscritAnualC += diffEscritMC * 12n;

    const parcelaEventoC = lucroIsentoMC * mesesEvento;
    const aciona50k = parcelaEventoC > lim50kC;
    let irrfDivEscAnualC = 0n;
    if (aciona50k) {
      const baseDegrauC = degrauTotal ? parcelaEventoC : parcelaEventoC - lim50kC;
      irrfDivEscAnualC =
        mulScaledHalfUp(baseDegrauC, divCfg.irrf_aliquota_excesso) * eventosAno;
    }

    const aciona50kMensal = lucroIsentoMC > lim50kC;
    let irrfDivOtimoAnualC = 0n;
    if (aciona50kMensal) {
      const baseMensalDegrauC = degrauTotal ? lucroIsentoMC : lucroIsentoMC - lim50kC;
      irrfDivOtimoAnualC =
        mulScaledHalfUp(baseMensalDegrauC, divCfg.irrf_aliquota_excesso) * 12n;
    }

    const econCalC =
      irrfDivEscAnualC > irrfDivOtimoAnualC ? irrfDivEscAnualC - irrfDivOtimoAnualC : 0n;
    const outrasPfC = idx === 1 ? outrasPfPrincipalC : 0n;
    const rendaTotalAC = (plMC + lucroIsentoMC + lucroTribMC) * 12n + outrasPfC;
    const acionaIrpfm = rendaTotalAC > lim600kC;
    const liquidoAC =
      (plMC + lucroIsentoMC + lucroTribMC - inssMC - irrfPlMC) * 12n - irrfDivEscAnualC;

    irrfDivTotalEscC += irrfDivEscAnualC;
    irrfDivTotalOtimoC += irrfDivOtimoAnualC;
    econCalTotalC += econCalC;
    if (aciona50k) qualquerTrava50k = true;
    if (acionaIrpfm) qualquerIrpfm600k = true;

    socios.push({
      indice_socio: idx,
      participacao_pct: centsToFixed(bp),
      pro_labore_mensal: centsToFixed(plMC),
      inss_mensal: centsToFixed(inssMC),
      irrf_pro_labore_mensal: centsToFixed(irrfPlMC),
      lucro_isento_mensal: centsToFixed(lucroIsentoMC),
      lucro_tributavel_sem_contab_mensal: centsToFixed(lucroTribMC),
      parcela_distribuicao_evento: centsToFixed(parcelaEventoC),
      irrf_dividendos_anual_escolhida: centsToFixed(irrfDivEscAnualC),
      irrf_dividendos_anual_otimo_mensal: centsToFixed(irrfDivOtimoAnualC),
      economia_anual_calendario: centsToFixed(econCalC),
      renda_total_anual_irpfm: centsToFixed(rendaTotalAC),
      aciona_trava_50k_mes: aciona50k,
      aciona_alerta_irpfm_600k: acionaIrpfm,
      liquido_anual_socio: centsToFixed(liquidoAC),
    });
  }

  const natRec = nSocios === 1 ? "slu" : "ltda";
  const matriz = [
    {
      codigo: "ei",
      nome: "Empresario Individual (EI)",
      elegivel: nSocios === 1,
      recomendada: false,
      protecao_patrimonial:
        "Nenhuma (responsabilidade ilimitada: patrimonio pessoal responde por dividas)",
      capital_minimo_legal: "Sem minimo legal",
      exige_socio: false,
      observacao_migracao_mei:
        "Evite permanecer em EI por padrao ao desenquadrar do MEI: ha confusao patrimonial " +
        "sem protecao ao patrimônio privado.",
    },
    {
      codigo: "slu",
      nome: "Sociedade Limitada Unipessoal (SLU)",
      elegivel: nSocios === 1,
      recomendada: nSocios === 1,
      protecao_patrimonial:
        "Limitada ao capital social integralizado (Codigo Civil art. 1.052 paragrafos 1 e 2)",
      capital_minimo_legal: "Sem minimo legal (dispensa 100 SM da extinta EIRELI)",
      exige_socio: false,
      observacao_migracao_mei:
        "Opcao ideal para titular individual migrando do MEI via Redesim/Junta Comercial " +
        "sem precisar de socio figurante.",
    },
    {
      codigo: "ltda",
      nome: "Sociedade Empresaria Limitada (LTDA)",
      elegivel: nSocios >= 2,
      recomendada: nSocios >= 2,
      protecao_patrimonial:
        "Limitada ao capital social integralizado entre os socios (CC art. 1.052)",
      capital_minimo_legal: "Sem minimo legal (cotas conforme contrato social)",
      exige_socio: true,
      observacao_migracao_mei:
        "Obrigatoria quando houver 2 ou mais socios dividindo capital e retiradas.",
    },
  ];

  const migrandoDoMei = Boolean(rawInput?.migrando_do_mei ?? false);
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): faixas de IRPF, teto INSS e trava de ` +
        "dividendos (Lei 15.270/2025) seguem os parametros normativos provisorios.",
    );
  }
  if (proLaboreTotalC < minPlSmC) {
    alertas.push(
      `PRO-LABORE ABAIXO DE 1 SALARIO MINIMO/SOCIO (${formatBrlFromCents(minPlSmC)}): para socio ` +
        "administrador com retirada remunerada, a RFB (COSIT 120/2016) exige pro-labore " +
        "minimo tributado ao INSS (11%) sob risco de descaracterizacao da isencao dos lucros.",
    );
  }
  if (qualquerTrava50k) {
    alertas.push(
      `ARMADILHA DA TRAVA R$ 50 MIL/MES (LEI 15.270/2025): com periodicidade ` +
        `'${labelCadence}', ao menos um socio recebe mais de ` +
        `${formatBrlFromCents(lim50kC)} em um unico mes pela mesma PJ, ` +
        `acionando IRRF de 10% sobre O TOTAL da parcela no mes ` +
        `(${formatBrlFromCents(irrfDivTotalEscC)}/ano). Distribuir mensalmente economiza ` +
        `${formatBrlFromCents(econCalTotalC)}/ano em IRRF na fonte!`,
    );
  }
  if (qualquerIrpfm600k) {
    alertas.push(
      `ALERTA IRPFM (> ${formatBrlFromCents(lim600kC)}/ano): a soma de ` +
        "pro-labore, lucros e outras rendas de ao menos um socio ultrapassa o piso anual do " +
        "imposto minimo da Lei 15.270/2025 (apuracao na DIRPF, respeitado o limite global " +
        "conjugado PJ+PF).",
    );
  }
  if (!possuiEscrit && tribTotalC > 0n) {
    alertas.push(
      `SEM CONTABILIDADE FORMAL (LC 123 art. 14): apenas ${formatBrlFromCents(tetoSemContabC)}/mes ` +
        `sai isento por presuncao; ${formatBrlFromCents(tribTotalC)}/mes torna-se tributavel no IRPF. ` +
        `Manter DRE/Balanco economizaria ${formatBrlFromCents(econEscritAnualC)}/ano em IRRF.`,
    );
  }
  if (migrandoDoMei || nSocios === 1) {
    alertas.push(
      "ARMADILHA NA MIGRACAO MEI -> ME: o portal muitas vezes transforma o CNPJ em EI " +
        "(Empresario Individual) automaticamente. Para proteger bens pessoais, formalize a " +
        "transformacao para SLU (Sociedade Limitada Unipessoal) na Junta Comercial/Redesim.",
    );
  }

  const anexoLabels = {
    anexo_1: "Anexo I",
    anexo_2: "Anexo II",
    anexo_3: "Anexo III",
    anexo_4: "Anexo IV",
    anexo_5: "Anexo V",
  };
  const anexoLbl = anexoLabels[anexoAplicado];
  const minutaLines = [
    "MINUTA PARA O CONTADOR - PLANEJAMENTO DE RETIRADAS ME & NATUREZA JURIDICA (ZERO-PII)",
    `- Enquadramento Simples: ${anexoLbl} (Faixa ${faixaNum}) | Fator R aplicavel: ` +
      `${fatorRAplicavel ? "Sim" : "Nao"} | Fator R >= 28%: ${fatorRAtingido ? "Sim" : "Nao"}`,
    `- Pro-labore total sugerido/aplicado: ${formatBrlFromCents(proLaboreTotalC)}/mes ` +
      `(recomendado minimo: ${formatBrlFromCents(proLaboreRecC)}/mes) | Socios: ${nSocios}`,
    `- DAS estimado: ${formatBrlFromCents(dasMensalC)}/mes | Lucro contabil disponivel: ` +
      `${formatBrlFromCents(lucroContabilMC)}/mes`,
    `- Escrituracao contabil (DRE/Balanco): ${possuiEscrit ? "Sim" : "Nao"} ` +
      `| Isento distribuido: ${formatBrlFromCents(isentoTotalC)}/mes | Excedente tributavel: ` +
      `${formatBrlFromCents(tribTotalC)}/mes`,
    `- Calendario simulado: ${labelCadence} | IRRF dividendos (> R$ 50k/mes): ` +
      `${formatBrlFromCents(irrfDivTotalEscC)}/ano (mensal otimizado: ` +
      `${formatBrlFromCents(irrfDivTotalOtimoC)}/ano)`,
    `- Tipo societario recomendado: ${natRec.toUpperCase()} (evitar EI por protecao patrimonial).`,
  ];
  const minuta = minutaLines.join("\n");

  const prazos = [
    {
      descricao: "Recolhimento DARF IRRF 10% se ultrapassar R$ 50 mil/mes em lucros",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Lei nº 15.270/2025 (vencimento padrao ate o dia 20 do mes subsequente)",
    },
    {
      descricao: "Fechamento de Balanco Patrimonial / DRE para isencao integral de lucros",
      prazo_quantidade: 12,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 14 par. 2 e Codigo Civil art. 1.078",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Contabilidade / eSocial / DCTFWeb",
      acao:
        "Transmitir pro-labore mensal via eSocial ate o dia 15 do mes seguinte para gerar " +
        "INSS (11%) e compor a folha dos ultimos 12 meses (Fator R) sem falhas.",
      documentos_sugeridos: [
        "Definicao mensal do pro-labore por socio conforme contrato social",
        "Extratos bancarios conciliados para escrituracao contabil mensal",
      ],
      url_oficial: "https://www.gov.br/esocial/pt-br",
    },
    {
      ordem: 2,
      canal: "Redesim / Junta Comercial Estadual (.gov.br)",
      acao:
        "Na migracao de MEI ou abertura de ME, selecionar Natureza Juridica SLU (1 socio) " +
        "ou LTDA (2+ socios) para garantir separacao entre patrimonio pessoal e da PJ.",
      documentos_sugeridos: [
        "Ato constitutivo de SLU ou Contrato Social LTDA via DBE Redesim",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/redesim",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006",
      dispositivo: "Art. 14 (distribuicao de lucros isenta ate presuncao ou total com contabilidade)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Limita isencao de lucros na ME ao percentual de presuncao menos impostos devidos, " +
        "liberando 100% do lucro real apurado quando houver escrituracao contabil regular.",
    },
    {
      norma: "Lei nº 15.270/2025",
      dispositivo: "Reducao IRRF R$ 5 mil/mes e retencao de 10% em dividendos > R$ 50 mil/mes",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15270.htm",
      resumo:
        "Tributa na fonte em 10% o total de lucros e dividendos pagos acima de R$ 50.000,00 " +
        "no mesmo mes pela mesma PJ ao mesmo socio PF, alem do piso anual de IRPFM.",
    },
    {
      norma: "Codigo Civil (Lei nº 10.406/2002) alterada pela Lei nº 13.874/2019",
      dispositivo: "Art. 1.052 paragrafos 1 e 2 (Sociedade Limitada Unipessoal - SLU)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm",
      resumo:
        "Permite constituir sociedade limitada com apenas 1 socio sem capital minimo, " +
        "protegendo o patrimonio particular frente ao Empresario Individual (EI).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    anexo_aplicado: anexoAplicado,
    faixa_simples: faixaNum,
    fator_r_aplicavel: fatorRAplicavel,
    fator_r_atingido: fatorRAtingido,
    pro_labore_minimo_recomendado_total_mensal: centsToFixed(proLaboreRecC),
    pro_labore_aplicado_total_mensal: centsToFixed(proLaboreTotalC),
    das_mensal: centsToFixed(dasMensalC),
    cpp_anexo4_fora_das_mensal: centsToFixed(cppAnexo4MC),
    lucro_contabil_mensal: centsToFixed(lucroContabilMC),
    teto_lucro_isento_sem_contab_mensal: centsToFixed(tetoSemContabC),
    lucro_isento_total_mensal: centsToFixed(isentoTotalC),
    lucro_excedente_tributavel_mensal: centsToFixed(tribTotalC),
    economia_anual_escrituracao_contabil: centsToFixed(econEscritAnualC),
    irrf_dividendos_anual_total_escolhida: centsToFixed(irrfDivTotalEscC),
    irrf_dividendos_anual_total_otimo_mensal: centsToFixed(irrfDivTotalOtimoC),
    economia_anual_calendario_total: centsToFixed(econCalTotalC),
    qualquer_socio_aciona_trava_50k: qualquerTrava50k,
    qualquer_socio_aciona_irpfm_600k: qualquerIrpfm600k,
    socios,
    natureza_juridica_recomendada: natRec,
    matriz_natureza_juridica: matriz,
    minuta_contador: minuta,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 20: Parcelamento de Dividas MEI/ME (PGFN vs. Ordinario 60x) & Exclusao
// ---------------------------------------------------------------------------
export function evaluateParcelamentoDividas(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const pcfg = params.parcelamento;
  const smC = toCents(params.salario_minimo.valor);

  const porteRaw = String(rawInput?.porte ?? "me");
  const porte = porteRaw === "mei" ? "mei" : "me";
  const rawPrincipalC = toCents(rawInput?.valor_principal_das ?? "18000.00");
  const principalC = rawPrincipalC > 0n ? rawPrincipalC : 1n;
  const diasAtraso = clampInt(rawInput?.dias_atraso, 180, 1, 1825);

  const diariaParts = parseDecimalParts(pcfg.multa_mora_diaria_pct);
  const maxParts = parseDecimalParts(pcfg.multa_mora_max_pct);
  const maxScale = diariaParts.scale > maxParts.scale ? diariaParts.scale : maxParts.scale;
  const diariaScaled =
    diariaParts.intVal * 10n ** BigInt(maxScale - diariaParts.scale) * BigInt(diasAtraso);
  const maxScaled = maxParts.intVal * 10n ** BigInt(maxScale - maxParts.scale);
  const multaRateScaled = diariaScaled < maxScaled ? diariaScaled : maxScaled;
  const multaDenom = 10n ** BigInt(maxScale);
  const multaMoraPctC = divHalfUpBigInt(multaRateScaled * 10000n, multaDenom);
  const multaMoraValorC = divHalfUpBigInt(principalC * multaRateScaled, multaDenom);

  const hasCustomSelic =
    rawInput?.selic_anual_pct !== undefined &&
    rawInput?.selic_anual_pct !== null &&
    String(rawInput.selic_anual_pct).trim() !== "";
  const selicAnualC = hasCustomSelic
    ? normalizeNonNegCents(rawInput.selic_anual_pct, pcfg.selic_anual_mora_pct)
    : toCents(pcfg.selic_anual_mora_pct);
  const jurosSelicPctC = divHalfUpBigInt(selicAnualC * BigInt(diasAtraso), 360n) + 100n;
  const jurosSelicValorC = divHalfUpBigInt(principalC * jurosSelicPctC, 10000n);

  const subtotalRfbC = principalC + multaMoraValorC + jurosSelicValorC;
  const encargoLegalPgfnSimC = divHalfUpBigInt(subtotalRfbC * 20n, 100n);
  const inscritoPgfn = Boolean(rawInput?.inscrito_divida_ativa_pgfn ?? false);
  const encargoLegalPgfnC = inscritoPgfn ? encargoLegalPgfnSimC : 0n;
  const dividaConsolidadaC = subtotalRfbC + encargoLegalPgfnC;
  const dividaPgfnBaseC = subtotalRfbC + encargoLegalPgfnSimC;
  const acrescimosPgfnC = dividaPgfnBaseC > principalC ? dividaPgfnBaseC - principalC : 0n;

  const parcelaMinC = toCents(porte === "mei" ? pcfg.parcela_minima_mei : pcfg.parcela_minima_me);
  const limitePvC = BigInt(pcfg.pgfn_pequeno_valor_limite_sm) * smC;

  // 1. A Vista
  const modAVista = {
    codigo: "a_vista",
    nome: "Quitacao Integral A Vista (DARF/DAS)",
    elegivel: true,
    disponivel_imediatamente: true,
    observacao_elegibilidade: "Disponivel na hora no PGMEI/PGDAS-D ou portal Regularize.",
    divida_base_calculo: centsToFixed(dividaConsolidadaC),
    desconto_estimado: "0.00",
    valor_final_estimado: centsToFixed(dividaConsolidadaC),
    entrada_valor: centsToFixed(dividaConsolidadaC),
    numero_parcelas: 1,
    valor_parcela_inicial: centsToFixed(dividaConsolidadaC),
    economia_vs_consolidado: "0.00",
  };

  // 2. Ordinario Simples
  const ordElegivel = !inscritoPgfn;
  const ordRawQ = Number(dividaConsolidadaC / parcelaMinC);
  const ordParcelas = Math.min(pcfg.ordinario_max_parcelas, Math.max(1, ordRawQ));
  const ordParcelaC = divHalfUpBigInt(dividaConsolidadaC, BigInt(ordParcelas));
  const modOrdinario = {
    codigo: "ordinario_simples",
    nome: `Parcelamento Ordinario Simples (ate ${pcfg.ordinario_max_parcelas}x RFB)`,
    elegivel: ordElegivel,
    disponivel_imediatamente: ordElegivel,
    observacao_elegibilidade: ordElegivel
      ? "Ativo no e-CAC/PGMEI enquanto o debito ainda estiver na Receita Federal."
      : "Indisponivel: debito ja inscrito em Divida Ativa (migrou para a PGFN).",
    divida_base_calculo: centsToFixed(dividaConsolidadaC),
    desconto_estimado: "0.00",
    valor_final_estimado: centsToFixed(dividaConsolidadaC),
    entrada_valor: "0.00",
    numero_parcelas: ordParcelas,
    valor_parcela_inicial: centsToFixed(ordParcelaC),
    economia_vs_consolidado: "0.00",
  };

  // 3. PGFN Pequeno Valor
  const pvElegivel = dividaPgfnBaseC <= limitePvC;
  const pvDisp = inscritoPgfn && pvElegivel;
  const pvDescontoC = pvElegivel
    ? mulScaledHalfUp(dividaPgfnBaseC, pcfg.pgfn_pequeno_valor_desconto_max_pct)
    : 0n;
  const pvFinalC = dividaPgfnBaseC - pvDescontoC;
  const pvEntradaC = pvElegivel
    ? mulScaledHalfUp(dividaPgfnBaseC, pcfg.pgfn_pequeno_valor_entrada_pct)
    : 0n;
  const pvSaldoC = pvFinalC > pvEntradaC ? pvFinalC - pvEntradaC : 0n;
  const pvParcelas =
    pvSaldoC > 0n
      ? Math.min(pcfg.pgfn_pequeno_valor_max_parcelas, Math.max(1, Number(pvSaldoC / parcelaMinC)))
      : 1;
  const pvParcelaC = divHalfUpBigInt(pvSaldoC, BigInt(pvParcelas));
  const pvEconC =
    pvElegivel && dividaConsolidadaC > pvFinalC ? dividaConsolidadaC - pvFinalC : 0n;
  const modPv = {
    codigo: "pgfn_pequeno_valor",
    nome: "Transacao PGFN Pequeno Valor (ate 60 SM / ate 50% desc.)",
    elegivel: pvElegivel,
    disponivel_imediatamente: pvDisp,
    observacao_elegibilidade: pvDisp
      ? "Elegivel no Regularize PGFN (teto <= 60 SM)."
      : pvElegivel
        ? "Requer inscricao do debito em Divida Ativa da Uniao (PGFN) e respeitar teto <= 60 SM."
        : `Inelegivel: saldo com encargo PGFN excede teto de ${formatBrlFromCents(limitePvC)}.`,
    divida_base_calculo: centsToFixed(dividaPgfnBaseC),
    desconto_estimado: centsToFixed(pvDescontoC),
    valor_final_estimado: centsToFixed(pvFinalC),
    entrada_valor: centsToFixed(pvEntradaC),
    numero_parcelas: pvParcelas,
    valor_parcela_inicial: centsToFixed(pvParcelaC),
    economia_vs_consolidado: centsToFixed(pvEconC),
  };

  // 4. PGFN CAPAG
  const capagRaw = String(rawInput?.capacidade_pagamento_pgfn ?? "c_baixa");
  const capagLabels = {
    a_alta: "CAPAG A (Alta - sem desconto)",
    b_media: "CAPAG B (Media - sem desconto)",
    c_baixa: "CAPAG C (Baixa - ate 70% sobre juros/multa/encargos)",
    d_irrecuperavel: "CAPAG D (Irrecuperavel - ate 70% sobre juros/multa/encargos)",
  };
  const capag = Object.hasOwn(capagLabels, capagRaw) ? capagRaw : "c_baixa";
  const hasCapagDisc = capag === "c_baixa" || capag === "d_irrecuperavel";
  const capagDescC = hasCapagDisc
    ? mulScaledHalfUp(acrescimosPgfnC, pcfg.pgfn_capag_desconto_max_encargos_pct)
    : 0n;
  const capagFinalC = dividaPgfnBaseC - capagDescC;
  const capagParcelas = Math.min(
    pcfg.pgfn_capag_max_parcelas_me_epp,
    Math.max(1, Number(capagFinalC / parcelaMinC)),
  );
  const capagParcelaC = divHalfUpBigInt(capagFinalC, BigInt(capagParcelas));
  const capagEconC = dividaConsolidadaC > capagFinalC ? dividaConsolidadaC - capagFinalC : 0n;
  const modCapag = {
    codigo: "pgfn_capag",
    nome: `Transacao PGFN CAPAG ME/MEI (ate ${pcfg.pgfn_capag_max_parcelas_me_epp}x)`,
    elegivel: true,
    disponivel_imediatamente: inscritoPgfn,
    observacao_elegibilidade: inscritoPgfn
      ? `Disponivel no portal Regularize PGFN (${capagLabels[capag]}).`
      : "Aguardando inscricao em Divida Ativa da Uniao (PGFN) para adesao por edital.",
    divida_base_calculo: centsToFixed(dividaPgfnBaseC),
    desconto_estimado: centsToFixed(capagDescC),
    valor_final_estimado: centsToFixed(capagFinalC),
    entrada_valor: "0.00",
    numero_parcelas: capagParcelas,
    valor_parcela_inicial: centsToFixed(capagParcelaC),
    economia_vs_consolidado: centsToFixed(capagEconC),
  };

  const modalidades = [modAVista, modOrdinario, modPv, modCapag];
  const byCode = {
    a_vista: { dto: modAVista, finalC: dividaConsolidadaC, econC: 0n },
    ordinario_simples: { dto: modOrdinario, finalC: dividaConsolidadaC, econC: 0n },
    pgfn_pequeno_valor: { dto: modPv, finalC: pvFinalC, econC: pvEconC },
    pgfn_capag: { dto: modCapag, finalC: capagFinalC, econC: capagEconC },
  };
  const priorityOrder = ["pgfn_pequeno_valor", "pgfn_capag", "ordinario_simples", "a_vista"];
  let bestMod = modAVista;
  let bestCostC = null;
  for (const code of priorityOrder) {
    const entry = byCode[code];
    if (!entry.dto.disponivel_imediatamente) continue;
    if (bestCostC === null || entry.finalC < bestCostC) {
      bestCostC = entry.finalC;
      bestMod = entry.dto;
    }
  }

  let econMaxC = 0n;
  for (const code of priorityOrder) {
    if (byCode[code].econC > econMaxC) econMaxC = byCode[code].econC;
  }

  // Salto tributario exclusao Simples -> Lucro Presumido
  const fatMC = normalizeNonNegCents(rawInput?.faturamento_mensal_atual, "25000.00");
  const atividadeEmpresa = String(rawInput?.atividade_empresa ?? "servicos_anexo_3");
  const folhaTotalMC = normalizeNonNegCents(rawInput?.folha_mensal_total, "3000.00");
  const aliqLocalC = normalizeNonNegCents(rawInput?.aliquota_iss_ou_icms_pct, "5.00");

  let custoSnAC = 0n;
  let custoLpAC = 0n;
  let saltoAC = 0n;
  if (fatMC > 0n) {
    const issClampedC = aliqLocalC < 200n ? 200n : aliqLocalC > 500n ? 500n : aliqLocalC;
    const sp = evaluateSimplesVsPresumido(
      {
        atividade: atividadeEmpresa,
        faturamento_mensal: centsToFixed(fatMC),
        rbt12_atual: null,
        folha_mensal_empregados: "0.00",
        pro_labore_mensal: centsToFixed(folhaTotalMC),
        aliquota_iss_municipal_pct: centsToFixed(issClampedC),
        aliquota_icms_efetiva_pct: centsToFixed(aliqLocalC),
        aliquota_rat_pct: "2.00",
        custo_contabilidade_simples_mensal: "0.00",
        custo_contabilidade_presumido_mensal: "0.00",
      },
      paramsPayload,
      referenceDate,
    );
    custoLpAC = toCents(sp.lucro_presumido.carga_tributaria_anual);
    if (porte === "me") {
      custoSnAC = toCents(sp.simples_nacional.carga_tributaria_anual);
    } else {
      const inssMeiC = mulScaledHalfUp(smC, params.mei.inss_aliquota_geral);
      const localMeiC = toCents(
        atividadeEmpresa === "comercio" || atividadeEmpresa === "industria"
          ? params.mei.icms_fixo
          : params.mei.iss_fixo,
      );
      custoSnAC = (inssMeiC + localMeiC) * 12n;
    }
    saltoAC = custoLpAC > custoSnAC ? custoLpAC - custoSnAC : 0n;
  }

  const prazoRegDias = pcfg.prazo_regularizacao_exclusao_dias;
  const recebeuTermo = Boolean(rawInput?.recebeu_termo_exclusao ?? false);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): Selic referencial de mora ` +
        `(${pcfg.selic_anual_mora_pct}% a.a.) e teto de 60 SM (${formatBrlFromCents(limitePvC)}) ` +
        "seguem parametros vigentes/PLOA ate edital PGFN vigente na data.",
    );
  }
  if (recebeuTermo) {
    alertas.push(
      `URGENTE - TERMO DE EXCLUSAO RECEBIDO: voce tem ${prazoRegDias} dias corridos ` +
        "apos a ciencia no DTE-SN para pagar ou parcelar todas as dividas impeditivas; " +
        "caso contrario o CNPJ e excluido em 1o de janeiro.",
    );
  }
  if (porte === "mei") {
    alertas.push(
      "DEBITOS INSS MEI ATE 13/10/2026: verifique primeiro na Ferramenta 3 (Perdao LC 238) " +
        "se suas guias antigas foram alcançadas pela remissao automatica antes de parcelar.",
    );
  }
  if (!inscritoPgfn) {
    alertas.push(
      "DEBITO AINDA NA RECEITA FEDERAL (RFB): hoje estao disponiveis apenas Quitacao A Vista " +
        "ou Parcelamento Ordinario 60x sem descontos; apos inscricao em Divida Ativa incide " +
        "encargo legal PGFN de 20% (DL 1.025/1969), mas liberam editais PGFN com desconto.",
    );
  }
  if (capag === "a_alta" || capag === "b_media") {
    alertas.push(
      "CAPAG A ou B NA PGFN: contribuintes com capacidade alta/media nao recebem descontos " +
        "de juros/multa na modalidade CAPAG tradicional (use Transacao Pequeno Valor se " +
        `debito <= ${formatBrlFromCents(limitePvC)}).`,
    );
  }
  if (saltoAC > 0n) {
    alertas.push(
      `RISCO FINANCEIRO DA EXCLUSAO DO SIMPLES: sair para o Lucro Presumido eleva sua carga ` +
        `tributaria estimada em +${formatBrlFromCents(saltoAC)}/ano (de ${formatBrlFromCents(custoSnAC)} para ` +
        `${formatBrlFromCents(custoLpAC)}/ano), fora obrigacoes acessorias adicionais.`,
    );
  }

  const minutaLines = [
    "MINUTA PARA O CONTADOR / PORTAL REGULARIZE - REGULARIZACAO DE DIVIDAS (ZERO-PII)",
    `- Porte: ${porte.toUpperCase()} | Principal: ${formatBrlFromCents(principalC)} | ` +
      `Atraso: ${diasAtraso} dias`,
    `- Multa de mora (${centsToFixed(multaMoraPctC)}%): ${formatBrlFromCents(multaMoraValorC)} | ` +
      `Juros Selic (${centsToFixed(jurosSelicPctC)}%): ${formatBrlFromCents(jurosSelicValorC)}`,
    `- Divida consolidada atual (${inscritoPgfn ? "PGFN +20%" : "RFB"}): ` +
      `${formatBrlFromCents(dividaConsolidadaC)}`,
    `- Modalidade indicada hoje: ${bestMod.nome} -> Total estimado ` +
      `${formatBrlFromCents(toCents(bestMod.valor_final_estimado))} (${bestMod.numero_parcelas}x de ` +
      `${formatBrlFromCents(toCents(bestMod.valor_parcela_inicial))})`,
    `- Termo de Exclusao ativo: ${recebeuTermo ? "SIM (prazo 30 dias)" : "Nao"}` +
      ` | Salto se excluido para Presumido: +${formatBrlFromCents(saltoAC)}/ano`,
  ];
  const minuta = minutaLines.join("\n");

  const prazos = [
    {
      descricao: "Prazo legal para regularizar debitos apos ciencia do Termo de Exclusao",
      prazo_quantidade: prazoRegDias,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 31 par. 2 (evita exclusao no dia 1o de janeiro)",
    },
    {
      descricao: "Janela anual de reopcao pelo Simples Nacional (caso seja excluido em jan)",
      prazo_quantidade: 1,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 16 par. 2 (ate ultimo dia util de janeiro)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Portal e-CAC / Simples Nacional (.gov.br)",
      acao:
        "Emitir diagnostico completo de pendencias (PGDAS-D, DEFIS/DASN e debitos em " +
        "cobranca RFB vs. ja inscritos em PGFN) e conferir se ha Termo de Exclusao no DTE.",
      documentos_sugeridos: [
        "Relatorio de Situacao Fiscal (e-CAC)",
        "Caixa Postal DTE-SN (ciencia de eventuais Termos de Exclusao)",
      ],
      url_oficial: "https://cav.receita.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Portal Regularize PGFN (.gov.br)",
      acao:
        "Para debitos ja inscritos em Divida Ativa, consultar CAPAG oficial e editais " +
        "abertos (Pequeno Valor <= 60 SM ou Transacao por Capacidade de Pagamento).",
      documentos_sugeridos: [
        "Inscricoes em Divida Ativa da Uniao e demonstrativo CAPAG no Regularize",
      ],
      url_oficial: "https://www.regularize.pgfn.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006",
      dispositivo: "Arts. 17 V, 21 pars. 15-24 e 29-31 (exclusao por debitos e parcelamento)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Impede permanencia no Simples com debitos exigiveis, concede 30 dias para " +
        "regularizacao apos Termo de Exclusao e disciplina o parcelamento ordinario 60x.",
    },
    {
      norma: "Lei nº 9.430/1996",
      dispositivo: "Art. 61 (multa moratoria de 0,33%/dia limitada a 20% + juros Selic)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l9430.htm",
      resumo:
        "Define a atualizacao padrao dos tributos federais e DAS em atraso (1% no mes " +
        "do pagamento + Selic acumulada + multa diaria ate 20%).",
    },
    {
      norma: "Lei nº 13.988/2020 e Decreto-Lei nº 1.025/1969",
      dispositivo: "Transacao Tributaria PGFN (Pequeno Valor / CAPAG) e encargo legal 20%",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13988.htm",
      resumo:
        "Autoriza descontos em creditos inscritos em Divida Ativa da Uniao (ate 50% no " +
        "pequeno valor <= 60 SM ou ate 70% sobre juros/multas/encargos conforme CAPAG).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    porte,
    valor_principal: centsToFixed(principalC),
    dias_atraso: diasAtraso,
    multa_mora_pct: centsToFixed(multaMoraPctC),
    multa_mora_valor: centsToFixed(multaMoraValorC),
    juros_selic_pct: centsToFixed(jurosSelicPctC),
    juros_selic_valor: centsToFixed(jurosSelicValorC),
    encargo_legal_pgfn_valor: centsToFixed(encargoLegalPgfnC),
    divida_consolidada_total: centsToFixed(dividaConsolidadaC),
    limite_pgfn_pequeno_valor: centsToFixed(limitePvC),
    parcela_minima_legal: centsToFixed(parcelaMinC),
    modalidades,
    modalidade_recomendada: bestMod.codigo,
    economia_maxima_estimada: centsToFixed(econMaxC),
    custo_anual_simples_atual: centsToFixed(custoSnAC),
    custo_anual_lucro_presumido_se_excluido: centsToFixed(custoLpAC),
    salto_tributario_anual_exclusao: centsToFixed(saltoAC),
    prazo_regularizacao_exclusao_dias: prazoRegDias,
    minuta_contador: minuta,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const CANAL_DEFAULT_NAMES = {
  pix_balcao: "Pix / Dinheiro (Balcao)",
  maquininha_debito: "Maquininha (Debito)",
  maquininha_credito_antecipado: "Maquininha (Credito c/ Antecip.)",
  ifood: "iFood (Entrega + Pagto Online)",
  shopee: "Shopee (Frete Gratis Extra)",
  mercado_livre: "Mercado Livre (Classico + Tarifa)",
  amazon: "Amazon Brasil (Profissional + Env.)",
  personalizado: "Canal Personalizado",
};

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

function toScaledRate6(raw) {
  const { sign, intVal, scale } = parseDecimalParts(raw);
  if (scale <= 6) {
    return sign * intVal * 10n ** BigInt(6 - scale);
  }
  return sign * divHalfUpBigInt(intVal, 10n ** BigInt(scale - 6));
}

export function evaluateUnitEconomicsDifal(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const dcfg = params.difal_icms;

  const porte = rawInput?.porte === "me" ? "me" : "mei";
  let precoC = normalizeNonNegCents(rawInput?.preco_venda_unitario, "100.00");
  if (precoC <= 0n) precoC = 10000n;
  const custoNfC = normalizeNonNegCents(rawInput?.custo_mercadoria_nf_unitario, "50.00");
  const freteCompraC = normalizeNonNegCents(rawInput?.frete_compra_unitario, "0.00");
  const embalagemC = normalizeNonNegCents(rawInput?.custo_embalagem_envio_unitario, "2.00");
  const volume = clampInt(rawInput?.volume_mensal_estimado, 100, 1, 1000000);
  const margemAlvoC = normalizeNonNegCents(rawInput?.margem_alvo_pct, "20.00");
  const aliqDasMeC = normalizeNonNegCents(rawInput?.aliquota_das_me_pct, "6.00");
  const baseEntradaC = custoNfC + freteCompraC;

  const ufOrigRaw = String(rawInput?.uf_origem ?? "SP").toUpperCase();
  const ufDestRaw = String(rawInput?.uf_destino ?? "BA").toUpperCase();
  const ufOrigem = Object.hasOwn(dcfg.aliquotas_internas_uf, ufOrigRaw) ? ufOrigRaw : "SP";
  const ufDestino = Object.hasOwn(dcfg.aliquotas_internas_uf, ufDestRaw) ? ufDestRaw : "BA";

  const importada4 = Boolean(rawInput?.mercadoria_importada_4pct ?? false);
  const baseDifalTipo = rawInput?.base_difal_tipo === "base_dupla" ? "base_dupla" : "base_simples";
  const incluirFecp = rawInput?.incluir_fecp_destino === undefined ? true : Boolean(rawInput.incluir_fecp_destino);
  const aplicarDifal = rawInput?.aplicar_difal_no_cmv === undefined ? true : Boolean(rawInput.aplicar_difal_no_cmv);

  const scaleFactor = 1000000n;
  const aliqIntBaseS = toScaledRate6(dcfg.aliquotas_internas_uf[ufDestino]);
  const fecpRaw = incluirFecp && Object.hasOwn(dcfg.fecp_padrao_uf || {}, ufDestino) ? dcfg.fecp_padrao_uf[ufDestino] : "0.000";
  const fecpS = toScaledRate6(fecpRaw);
  const aliqIntTotalS = aliqIntBaseS + fecpS;
  const operacaoInterestadual = ufOrigem !== ufDestino;

  let aliqInterS = 0n;
  let difalSimplesC = 0n;
  let difalDuplaC = 0n;
  if (operacaoInterestadual) {
    const origensRed = Array.isArray(dcfg.origens_aliquota_reduzida) ? dcfg.origens_aliquota_reduzida : [];
    if (importada4) {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_importados);
    } else if (origensRed.includes(ufOrigem) && !origensRed.includes(ufDestino)) {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_reduzida);
    } else {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_padrao);
    }

    if (baseEntradaC > 0n && aliqIntTotalS > aliqInterS) {
      difalSimplesC = divHalfUpBigInt(baseEntradaC * (aliqIntTotalS - aliqInterS), scaleFactor);
      const icmsOrigemC = divHalfUpBigInt(baseEntradaC * aliqInterS, scaleFactor);
      const valorSemIcmsC = baseEntradaC - icmsOrigemC;
      const baseDuplaC = divHalfUpBigInt(valorSemIcmsC * scaleFactor, scaleFactor - aliqIntTotalS);
      const icmsDestC = divHalfUpBigInt(baseDuplaC * aliqIntTotalS, scaleFactor);
      difalDuplaC = icmsDestC > icmsOrigemC ? icmsDestC - icmsOrigemC : 0n;
    }
  }

  const difalAplicadoC = aplicarDifal
    ? baseDifalTipo === "base_dupla"
      ? difalDuplaC
      : difalSimplesC
    : 0n;
  const cmvEfetivoC = baseEntradaC + difalAplicadoC;

  const volumeBig = BigInt(volume);
  const faturamentoAnualC = precoC * volumeBig * 12n;
  const comprasAnuaisC = cmvEfetivoC * volumeBig * 12n;
  const razaoComprasPctC = divHalfUpBigInt(cmvEfetivoC * 10000n, precoC);
  const limiteComprasPctC = mulScaledHalfUp(10000n, params.mei.limite_compras_pct);
  const trava80 = porte === "mei" && razaoComprasPctC > limiteComprasPctC;
  const tetoMeiC = toCents(params.mei.limite_anual_geral);
  const estouraTeto = porte === "mei" && faturamentoAnualC > tetoMeiC;

  const dasPctC = porte === "mei" ? 0n : aliqDasMeC;
  const canaisInp =
    Array.isArray(rawInput?.canais) && rawInput.canais.length > 0
      ? rawInput.canais.slice(0, 12)
      : DEFAULT_CANAIS_VENDA;

  const canaisRes = [];
  for (const c of canaisInp) {
    const codRaw = String(c?.codigo ?? "personalizado");
    const codigo = Object.hasOwn(CANAL_DEFAULT_NAMES, codRaw) ? codRaw : "personalizado";
    const rotuloLimpo = String(c?.rotulo ?? "").trim();
    const nomeCanal = rotuloLimpo ? rotuloLimpo : CANAL_DEFAULT_NAMES[codigo];

    const comPctC = normalizeNonNegCents(c?.comissao_pct, "0.00");
    const fixaC = normalizeNonNegCents(c?.taxa_fixa_por_item, "0.00");
    const freteSubC = normalizeNonNegCents(c?.frete_subsidiado_unitario, "0.00");
    const cupomPctC = normalizeNonNegCents(c?.cupom_desconto_pct, "0.00");
    const antecPctC = normalizeNonNegCents(c?.taxa_antecipacao_pct, "0.00");

    const comValC = divHalfUpBigInt(precoC * comPctC, 10000n);
    const cupValC = divHalfUpBigInt(precoC * cupomPctC, 10000n);
    const antValC = divHalfUpBigInt(precoC * antecPctC, 10000n);
    const dasValC = divHalfUpBigInt(precoC * dasPctC, 10000n);

    const taxasVarC = comValC + cupValC + antValC + fixaC + freteSubC;
    const custoTotalC = cmvEfetivoC + embalagemC + dasValC + taxasVarC;
    const margemUC = precoC - custoTotalC;
    const margemPctC = divHalfUpBigInt(margemUC * 10000n, precoC);
    const lucroMC = margemUC * volumeBig;

    const cargaEmpateC = comPctC + cupomPctC + antecPctC + dasPctC;
    const custoFixoCanalC = cmvEfetivoC + embalagemC + fixaC + freteSubC;
    const precoEmpateC = cargaEmpateC < 9900n ? divHalfUpBigInt(custoFixoCanalC * 10000n, 10000n - cargaEmpateC) : 0n;
    const cargaAlvoC = cargaEmpateC + margemAlvoC;
    const metaViavel = cargaAlvoC <= 9500n;
    const precoAlvoC = metaViavel ? divHalfUpBigInt(custoFixoCanalC * 10000n, 10000n - cargaAlvoC) : 0n;

    canaisRes.push({
      codigo,
      nome: nomeCanal,
      comissao_pct: centsToFixed(comPctC),
      comissao_valor: centsToFixed(comValC),
      taxa_fixa_por_item: centsToFixed(fixaC),
      frete_subsidiado_unitario: centsToFixed(freteSubC),
      cupom_desconto_pct: centsToFixed(cupomPctC),
      cupom_valor: centsToFixed(cupValC),
      taxa_antecipacao_pct: centsToFixed(antecPctC),
      antecipacao_valor: centsToFixed(antValC),
      imposto_das_valor: centsToFixed(dasValC),
      taxas_variaveis_totais: centsToFixed(taxasVarC),
      custo_total_unitario: centsToFixed(custoTotalC),
      margem_liquida_unitaria: centsToFixed(margemUC),
      margem_liquida_pct: centsToFixed(margemPctC),
      lucro_mensal_estimado: centsToFixed(lucroMC),
      venda_no_prejuizo: margemUC < 0n,
      abaixo_margem_alvo: margemPctC < margemAlvoC,
      preco_minimo_empate: centsToFixed(precoEmpateC),
      preco_sugerido_margem_alvo: centsToFixed(precoAlvoC),
      meta_viavel: metaViavel,
      _margemUC: margemUC,
      _precoAlvoC: precoAlvoC,
    });
  }

  let melhor = canaisRes[0];
  let pior = canaisRes[0];
  let qtdPrejuizo = 0;
  for (let i = 0; i < canaisRes.length; i += 1) {
    const ch = canaisRes[i];
    if (ch._margemUC < 0n) qtdPrejuizo += 1;
    if (i > 0) {
      if (ch._margemUC > melhor._margemUC) melhor = ch;
      if (ch._margemUC < pior._margemUC) pior = ch;
    }
  }

  const aliqInterPctC = divHalfUpBigInt(aliqInterS, 100n);
  const aliqIntBasePctC = divHalfUpBigInt(aliqIntBaseS, 100n);
  const fecpPctC = divHalfUpBigInt(fecpS, 100n);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): aliquotas modais estaduais ` +
        `de ICMS e teto MEI (${formatBrlFromCents(tetoMeiC)}) seguem ` +
        "base vigente/LC 238 ate eventuais alteracoes nas leis estaduais de destino.",
    );
  }
  if (qtdPrejuizo > 0) {
    alertas.push(
      `ALERTA DE VENDA NO PREJUIZO: ${qtdPrejuizo} canal(is) operam com margem ` +
        `negativa ao preco de ${formatBrlFromCents(precoC)} (pior canal: ${pior.nome} com ` +
        `${formatBrlFromCents(pior._margemUC)}/un.). Ajuste o preco para ` +
        `${formatBrlFromCents(pior._precoAlvoC)} ou revise as taxas do canal.`,
    );
  }
  if (operacaoInterestadual && difalSimplesC > 0n) {
    let msgDifal =
      `DIFAL INTERESTADUAL (${ufOrigem} -> ${ufDestino}): STF Tema 517 ` +
      `autoriza cobranca na entrada do Simples Nacional. Base simples = ` +
      `${formatBrlFromCents(difalSimplesC)}/un. vs. base dupla (por dentro) = ` +
      `${formatBrlFromCents(difalDuplaC)}/un.`;
    if (porte === "mei") {
      msgDifal +=
        " Para MEI, confira na SEFAZ de destino se ha dispensa estadual " +
        "especifica de antecipacao/DIFAL antes de recompor o preco.";
    }
    alertas.push(msgDifal);
  }
  if (trava80) {
    alertas.push(
      `RISCO TRAVA 80% DE COMPRAS MEI (Res. CGSN 140 art. 105 III): seu CMV ` +
        `efetivo (${formatBrlFromCents(cmvEfetivoC)}) representa ` +
        `${centsToFixed(razaoComprasPctC).replace(".", ",")}% do preco de venda (compras anuais de ` +
        `${formatBrlFromCents(comprasAnuaisC)} vs. receita de ${formatBrlFromCents(faturamentoAnualC)}), ` +
        "acima do limite de 80% para compras sobre receita bruta no ano.",
    );
  }
  if (estouraTeto) {
    alertas.push(
      `ESTOURO DE TETO ANUAL MEI: faturamento anual estimado de ` +
        `${formatBrlFromCents(faturamentoAnualC)} ultrapassa o teto de ` +
        `${formatBrlFromCents(tetoMeiC)} da LC 238/2026 — simule ` +
        "migracao para ME na Ferramenta 2 (Desenquadramento).",
    );
  }

  const passos = [
    {
      ordem: 1,
      canal: "SEFAZ Estadual de Destino / Contabilidade",
      acao:
        `Conferir na legislacao do ICMS de ${ufDestino} se a entrada ` +
        "interestadual adota base simples ou base dupla, eventual MVA/ICMS-ST " +
        "e guia GNRE/DAE de recolhimento.",
      documentos_sugeridos: [
        "DANFE de compra interestadual (CFOP/CST/NCM e UF de origem)",
        "Tabela estadual vigente de aliquota interna e FECP",
      ],
      url_oficial: "https://www.confaz.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Painel Financeiro dos Marketplaces / Maquininhas",
      acao:
        "Ajustar tabelas de preco por canal ou separar SKU com frete/comissao " +
        "maior para evitar prejuizo liquido ou bloqueio na trava de 80% do MEI.",
      documentos_sugeridos: [
        "Extrato de repasses e taxas efetivas (comissao, tarifa fixa e antecipacao)",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
    },
  ];

  const fundamento = [
    {
      norma: "LC nº 123/2006 e STF Tema 517 (RE 970.821)",
      dispositivo: "Art. 13 par. 1 XIII 'h' (DIFAL na entrada de optantes pelo Simples)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Reconhece a constitucionalidade da cobranca de diferenca de aliquota de " +
        "ICMS nas aquisicoes interestaduais para revenda por empresas do Simples.",
    },
    {
      norma: "Resolucoes Senado Federal nº 22/1989 e nº 13/2012",
      dispositivo: "Aliquotas interestaduais de ICMS (7%, 12% e 4% importados)",
      url_oficial: "https://www25.senado.leg.br/",
      resumo:
        "Fixa 7% nas saidas de Sul/Sudeste (exceto ES) para Norte/Nordeste/" +
        "Centro-Oeste/ES, 12% nos demais casos e 4% para importados.",
    },
    {
      norma: "Resolucao CGSN nº 140/2018",
      dispositivo: "Art. 105 III (desenquadramento por compras superiores a 80% da receita)",
      url_oficial: "https://normasinternet2.receita.fazenda.gov.br/",
      resumo:
        "Determina exclusao de oficio do SIMEI quando as aquisicoes de mercadorias " +
        "para revenda superarem 80% da receita bruta no ano-calendario.",
    },
  ];

  const cleanCanais = canaisRes.map(({ _margemUC, _precoAlvoC, ...rest }) => rest);

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    uf_origem: ufOrigem,
    uf_destino: ufDestino,
    operacao_interestadual: operacaoInterestadual,
    aliquota_interestadual_pct: centsToFixed(aliqInterPctC),
    aliquota_interna_destino_pct: centsToFixed(aliqIntBasePctC),
    fecp_destino_pct: centsToFixed(fecpPctC),
    base_difal_tipo: baseDifalTipo,
    aplicar_difal_no_cmv: aplicarDifal,
    difal_base_simples_unitario: centsToFixed(difalSimplesC),
    difal_base_dupla_unitario: centsToFixed(difalDuplaC),
    difal_aplicado_unitario: centsToFixed(difalAplicadoC),
    cmv_efetivo_unitario: centsToFixed(cmvEfetivoC),
    preco_venda_unitario: centsToFixed(precoC),
    volume_mensal_estimado: volume,
    faturamento_anual_estimado: centsToFixed(faturamentoAnualC),
    compras_anuais_estimadas: centsToFixed(comprasAnuaisC),
    razao_compras_faturamento_pct: centsToFixed(razaoComprasPctC),
    trava_80_compras_violada: trava80,
    estoura_teto_mei: estouraTeto,
    canais: cleanCanais,
    melhor_canal_codigo: melhor.codigo,
    melhor_canal_nome: melhor.nome,
    melhor_margem_unitaria: melhor.margem_liquida_unitaria,
    pior_canal_codigo: pior.codigo,
    pior_canal_nome: pior.nome,
    pior_margem_unitaria: pior.margem_liquida_unitaria,
    quantidade_canais_prejuizo: qtdPrejuizo,
    alertas,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

function inssPatronalPctForRegime(regime, ratPctC, params) {
  if (regime === "mei") {
    return mulScaledHalfUp(10000n, params.mei.empregado_inss_patronal);
  }
  if (regime === "me_anexo_4") {
    const cppPctC = mulScaledHalfUp(10000n, params.simples_nacional.anexo_4_cpp_patronal_fora_das);
    return cppPctC + ratPctC;
  }
  return 0n;
}

export function evaluateRescisaoEquipe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);

  const validRegimes = new Set(["mei", "me_anexo_1_2_3_5", "me_anexo_4"]);
  const regimeRaw = String(rawInput?.regime_empregador ?? "me_anexo_1_2_3_5");
  const regime = validRegimes.has(regimeRaw) ? regimeRaw : "me_anexo_1_2_3_5";

  let salC = normalizeNonNegCents(rawInput?.salario_mensal_empregado, "2200.00");
  if (salC <= 0n) salC = 220000n;
  const qtd = clampInt(rawInput?.quantidade_empregados_equipe, 2, 1, 10);
  let ratPctC = normalizeNonNegCents(rawInput?.aliquota_rat_anexo4_pct, "2.00");
  if (ratPctC < 100n) ratPctC = 100n;
  if (ratPctC > 300n) ratPctC = 300n;

  const fatMC = normalizeNonNegCents(rawInput?.faturamento_mensal_empresa, "25000.00");
  const proLabC = normalizeNonNegCents(rawInput?.pro_labore_mensal_socios, "3000.00");
  const ativFatorR = Boolean(rawInput?.atividade_sujeita_fator_r ?? false);

  const validTipos = new Set([
    "sem_justa_causa",
    "pedido_demissao",
    "acordo_484a",
    "termino_experiencia",
    "rescisao_antecipada_experiencia_empregador",
  ]);
  const tipoRaw = String(rawInput?.tipo_desligamento ?? "sem_justa_causa");
  const tipoDeslig = validTipos.has(tipoRaw) ? tipoRaw : "sem_justa_causa";

  const mesesTotal = clampInt(rawInput?.meses_trabalhados_total, 14, 1, 360);
  const diasMes = clampInt(rawInput?.dias_trabalhados_no_mes_rescisao, 15, 0, 30);
  const meses13Prop = clampInt(rawInput?.meses_13_proporcional_ano, 6, 0, 12);
  const mesesFerProp = clampInt(rawInput?.meses_ferias_proporcionais, 6, 0, 11);
  const possuiFerVenc = Boolean(rawInput?.possui_ferias_vencidas ?? false);
  const avisoIndenizado =
    rawInput?.aviso_previo_indenizado === undefined ? true : Boolean(rawInput.aviso_previo_indenizado);
  const diasRestExp = clampInt(rawInput?.dias_restantes_experiencia, 30, 0, 89);
  const hasSaldoFgts =
    rawInput?.saldo_fgts_informado !== undefined &&
    rawInput?.saldo_fgts_informado !== null &&
    String(rawInput.saldo_fgts_informado).trim() !== "";
  const diasAbono = clampInt(rawInput?.dias_abono_pecuniario_ferias, 0, 0, 10);
  const fracionamentoPeriodos = clampInt(rawInput?.fracionamento_ferias_periodos, 1, 1, 3);

  const fgtsRateRaw = params.mei.empregado_fgts;
  const fgtsPctC = mulScaledHalfUp(10000n, fgtsRateRaw);
  const inssPctAtivoC = inssPatronalPctForRegime(regime, ratPctC, params);

  // Pilar A: TRCT
  const anosCompletos = Math.floor(mesesTotal / 12);
  const diasAviso = Math.min(90, 30 + 3 * anosCompletos);

  let avisoValC = 0n;
  if (tipoDeslig === "sem_justa_causa" && avisoIndenizado) {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasAviso), 30n);
  } else if (tipoDeslig === "acordo_484a" && avisoIndenizado) {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasAviso), 60n);
  } else if (tipoDeslig === "rescisao_antecipada_experiencia_empregador") {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasRestExp), 60n);
  }

  const projetaAviso =
    (tipoDeslig === "sem_justa_causa" || tipoDeslig === "acordo_484a") && avisoIndenizado;
  const avosProj = projetaAviso ? Math.floor((diasAviso + 15) / 30) : 0;

  const saldoSalC = divHalfUpBigInt(salC * BigInt(diasMes), 30n);
  const avos13 = Math.min(12, meses13Prop + avosProj);
  const dec13PropC = divHalfUpBigInt(salC * BigInt(avos13), 12n);

  const ferVencC = possuiFerVenc ? salC : 0n;
  const tercoVencC = possuiFerVenc ? divHalfUpBigInt(ferVencC, 3n) : 0n;
  const ferVencTotalC = ferVencC + tercoVencC;

  const avosFer = Math.min(12, mesesFerProp + avosProj);
  const ferPropC = divHalfUpBigInt(salC * BigInt(avosFer), 12n);
  const tercoPropC = divHalfUpBigInt(ferPropC, 3n);
  const ferPropTotalC = ferPropC + tercoPropC;

  const totalBrutoTrctC = saldoSalC + avisoValC + dec13PropC + ferVencTotalC + ferPropTotalC;

  const avisoFgtsC = tipoDeslig === "sem_justa_causa" || tipoDeslig === "acordo_484a" ? avisoValC : 0n;
  const baseFgtsRescC = saldoSalC + dec13PropC + avisoFgtsC;
  const fgtsRescC = mulScaledHalfUp(baseFgtsRescC, fgtsRateRaw);

  let saldoFgtsBaseC = 0n;
  if (hasSaldoFgts) {
    saldoFgtsBaseC = normalizeNonNegCents(rawInput.saldo_fgts_informado, "0.00");
  } else {
    const fgtsMC = mulScaledHalfUp(salC, fgtsRateRaw);
    const dep13C = divHalfUpBigInt(fgtsMC * BigInt(mesesTotal), 12n);
    saldoFgtsBaseC = fgtsMC * BigInt(mesesTotal) + dep13C;
  }

  let multaPctC = 0n;
  if (tipoDeslig === "sem_justa_causa" || tipoDeslig === "rescisao_antecipada_experiencia_empregador") {
    multaPctC = 4000n;
  } else if (tipoDeslig === "acordo_484a") {
    multaPctC = 2000n;
  }

  const multaFgtsValC = divHalfUpBigInt((saldoFgtsBaseC + fgtsRescC) * multaPctC, 10000n);
  const inssPatRescC = divHalfUpBigInt((saldoSalC + dec13PropC) * inssPctAtivoC, 10000n);
  const desembolsoTrctC = totalBrutoTrctC + fgtsRescC + multaFgtsValC + inssPatRescC;

  const prov13AcumC = divHalfUpBigInt(salC * BigInt(meses13Prop), 12n);
  const mesesFerAcum = mesesFerProp + (possuiFerVenc ? 12 : 0);
  const ferAcumBaseC = divHalfUpBigInt(salC * BigInt(mesesFerAcum), 12n);
  const tercoAcumBaseC = divHalfUpBigInt(ferAcumBaseC, 3n);
  const provMultaAcumC = mulScaledHalfUp(saldoFgtsBaseC, params.mei.empregado_multa_fgts_rescisao);
  const valorProvC = prov13AcumC + ferAcumBaseC + tercoAcumBaseC + provMultaAcumC;
  const impactoAlemProvC = desembolsoTrctC - valorProvC;

  const trct = {
    tipo_desligamento: tipoDeslig,
    dias_aviso_previo_legal: diasAviso,
    avos_projecao_aviso: avosProj,
    saldo_salario: centsToFixed(saldoSalC),
    aviso_previo_valor: centsToFixed(avisoValC),
    decimo_terceiro_proporcional: centsToFixed(dec13PropC),
    ferias_vencidas_com_terco: centsToFixed(ferVencTotalC),
    ferias_proporcionais_com_terco: centsToFixed(ferPropTotalC),
    total_bruto_verbas_trct: centsToFixed(totalBrutoTrctC),
    saldo_fgts_base_utilizado: centsToFixed(saldoFgtsBaseC),
    fgts_sobre_verbas_rescisao: centsToFixed(fgtsRescC),
    multa_fgts_pct: centsToFixed(multaPctC),
    multa_fgts_valor: centsToFixed(multaFgtsValC),
    inss_patronal_rescisao: centsToFixed(inssPatRescC),
    desembolso_imediato_caixa_total: centsToFixed(desembolsoTrctC),
    valor_provisionado_estimado: centsToFixed(valorProvC),
    impacto_liquido_alem_provisao: centsToFixed(impactoAlemProvC),
    prazo_pagamento_dias_corridos: 10,
  };

  // Pilar B: Ferias & 13o
  const diasGozo = 30 - diasAbono;
  const ferGozoC = divHalfUpBigInt(salC * BigInt(diasGozo), 30n);
  const tercoGozoC = divHalfUpBigInt(ferGozoC, 3n);
  const ferGozoTotalC = ferGozoC + tercoGozoC;

  const abonoVC = divHalfUpBigInt(salC * BigInt(diasAbono), 30n);
  const tercoAbonoC = divHalfUpBigInt(abonoVC, 3n);
  const abonoTotalC = abonoVC + tercoAbonoC;

  const encFerPctC = inssPctAtivoC + fgtsPctC;
  const encFerUnitC = divHalfUpBigInt(ferGozoTotalC * encFerPctC, 10000n);
  const desembFerUnitC = ferGozoTotalC + abonoTotalC + encFerUnitC;
  const desembFerEquipeC = desembFerUnitC * BigInt(qtd);

  let regraFrac = "";
  if (fracionamentoPeriodos === 1) {
    regraFrac = "Periodo unico de gozo integral (pagamento ate 2 dias antes do inicio - CLT art. 145).";
  } else if (fracionamentoPeriodos === 2) {
    regraFrac = "Fracionamento em 2 periodos (CLT art. 134 par. 1: um periodo >= 14 dias e o outro >= 5 dias).";
  } else {
    regraFrac = "Fracionamento em 3 periodos (CLT art. 134 par. 1: um periodo >= 14 dias e demais >= 5 dias).";
  }

  const p113C = divHalfUpBigInt(salC, 2n);
  const fgtsP1C = mulScaledHalfUp(p113C, fgtsRateRaw);
  const picoNovEqC = (p113C + fgtsP1C) * BigInt(qtd);

  const p213C = salC - p113C;
  const fgtsP2C = mulScaledHalfUp(p213C, fgtsRateRaw);
  const inss13C = divHalfUpBigInt(salC * inssPctAtivoC, 10000n);
  const picoDezEqC = (p213C + fgtsP2C + inss13C) * BigInt(qtd);

  const reservaMEqC = divHalfUpBigInt(desembFerEquipeC + picoNovEqC + picoDezEqC, 12n);

  const calendario = {
    dias_gozo_ferias: diasGozo,
    dias_abono_pecuniario: diasAbono,
    fracionamento_periodos: fracionamentoPeriodos,
    regra_fracionamento_resumo: regraFrac,
    ferias_gozo_com_terco_unitario: centsToFixed(ferGozoTotalC),
    abono_pecuniario_com_terco_unitario: centsToFixed(abonoTotalC),
    encargos_ferias_unitario: centsToFixed(encFerUnitC),
    desembolso_ferias_unitario: centsToFixed(desembFerUnitC),
    desembolso_ferias_equipe: centsToFixed(desembFerEquipeC),
    pico_caixa_13_novembro_equipe: centsToFixed(picoNovEqC),
    pico_caixa_13_dezembro_equipe: centsToFixed(picoDezEqC),
    reserva_mensal_recomendada_equipe: centsToFixed(reservaMEqC),
  };

  // Pilar C: 3 Regimes Comparativos
  const smC = toCents(params.salario_minimo.valor);
  const ratStr = `${centsToFixed(ratPctC).replace(".", ",")}%`;
  const regimesSpec = [
    ["mei", "MEI (Art. 18-C: 3% INSS + 8% FGTS)"],
    ["me_anexo_1_2_3_5", "ME Simples Anexos I/II/III/V (0% CPP fora + 8% FGTS)"],
    ["me_anexo_4", `ME Simples Anexo IV (20% CPP + RAT ${ratStr} + 8% FGTS)`],
  ];

  const compRegimes = [];
  for (const [rCode, rNome] of regimesSpec) {
    const rInssPctC = inssPatronalPctForRegime(rCode, ratPctC, params);
    let eleg = true;
    let motivo = "";
    if (rCode === "mei") {
      const maxEmp = params.mei.max_empregados;
      eleg = qtd <= maxEmp;
      if (!eleg) {
        motivo =
          `Inelegivel na vigencia ${params.meta.version}: teto art. 18-C e de ` +
          `${maxEmp} empregado(s) (equipe informada: ${qtd}).`;
      } else if (salC > smC) {
        motivo =
          `Permitido ate ${maxEmp} empregado(s) SOMENTE se ${formatBrlFromCents(salC)} ` +
          `corresponder ao piso sindical/CCT (caso contrario teto MEI e ` +
          `${formatBrlFromCents(smC)}).`;
      } else {
        motivo =
          `Elegivel no MEI (ate ${maxEmp} empregado(s) em ` +
          `${params.meta.version}; 3% INSS + 8% FGTS).`;
      }
    } else if (rCode === "me_anexo_1_2_3_5") {
      motivo = "CPP patronal substituida dentro do DAS; folha ajuda a bater Fator R >= 28%.";
    } else {
      motivo =
        "Anexo IV (obras, limpeza, vigilancia, advocacia): recolhe 20% CPP + RAT " +
        "em DARF previdenciario fora do DAS.";
    }

    const inssUC = divHalfUpBigInt(salC * rInssPctC, 10000n);
    const fgtsUC = mulScaledHalfUp(salC, fgtsRateRaw);
    const caixaUC = salC + inssUC + fgtsUC;

    const encSomaPctC = rInssPctC + fgtsPctC;
    const base13C = divHalfUpBigInt(salC, 12n);
    const prov13C = base13C + divHalfUpBigInt(base13C * encSomaPctC, 10000n);
    const baseTercoC = divHalfUpBigInt(salC, 36n);
    const provTercoC = baseTercoC + divHalfUpBigInt(baseTercoC * encSomaPctC, 10000n);
    const fgtsComProvC = mulScaledHalfUp(salC + base13C + baseTercoC, fgtsRateRaw);
    const prov40C = mulScaledHalfUp(fgtsComProvC, params.mei.empregado_multa_fgts_rescisao);
    const provisoesUC = prov13C + provTercoC + prov40C;

    const realUC = caixaUC + provisoesUC;
    const realMEqC = realUC * BigInt(qtd);
    const realAEqC = realMEqC * 12n;
    const multC = divHalfUpBigInt(realUC * 100n, salC);

    compRegimes.push({
      regime: rCode,
      nome: rNome,
      elegivel: eleg,
      motivo_elegibilidade: motivo,
      inss_patronal_pct: centsToFixed(rInssPctC),
      fgts_pct: centsToFixed(fgtsPctC),
      desembolso_mensal_caixa_unitario: centsToFixed(caixaUC),
      provisoes_mensais_unitario: centsToFixed(provisoesUC),
      custo_real_mensal_unitario: centsToFixed(realUC),
      custo_real_mensal_equipe: centsToFixed(realMEqC),
      custo_real_anual_equipe: centsToFixed(realAEqC),
      fator_multiplicador_salario: centsToFixed(multC),
    });
  }

  // Fator R gain
  const salEqC = salC * BigInt(qtd);
  const fgtsEqC = mulScaledHalfUp(salEqC, fgtsRateRaw);
  const folhaFrComEqC = salEqC + fgtsEqC + proLabC;

  let frSemC = 0n;
  let frComC = 0n;
  let destravaFr = false;
  let econDasFrC = 0n;
  if (fatMC > 0n) {
    frSemC = divHalfUpBigInt(proLabC * 10000n, fatMC);
    frComC = divHalfUpBigInt(folhaFrComEqC * 10000n, fatMC);
    destravaFr = ativFatorR && frSemC < 2800n && frComC >= 2800n;
    if (destravaFr) {
      const rbt12C = fatMC * 12n;
      const f5 = selectSimplesBracketIndexed(rbt12C, "anexo_5", params).faixa;
      const f3 = selectSimplesBracketIndexed(rbt12C, "anexo_3", params).faixa;
      const dasAnual5RawC = mulScaledHalfUp(rbt12C, f5.aliquota) - toCents(f5.deducao);
      const dasAnual5C = dasAnual5RawC > 0n ? dasAnual5RawC : 0n;
      const das5C = divHalfUpBigInt(fatMC * dasAnual5C, rbt12C);
      const dasAnual3RawC = mulScaledHalfUp(rbt12C, f3.aliquota) - toCents(f3.deducao);
      const dasAnual3C = dasAnual3RawC > 0n ? dasAnual3RawC : 0n;
      const das3C = divHalfUpBigInt(fatMC * dasAnual3C, rbt12C);
      econDasFrC = das5C > das3C ? das5C - das3C : 0n;
    }
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): limite MEI de ` +
        `${params.mei.max_empregados} empregado(s) e piso de ` +
        `${formatBrlFromCents(smC)} seguem LC 238/2026 e PLOA 2027.`,
    );
  }
  if (regime === "mei" && qtd > params.mei.max_empregados) {
    alertas.push(
      `EXCEDE LIMITE DE EMPREGADOS MEI: a equipe (${qtd}) ultrapassa o teto de ` +
        `${params.mei.max_empregados} empregado(s) do art. 18-C na vigencia ` +
        `${params.meta.version}, exigindo migracao para ME.`,
    );
  }
  if (regime === "mei" && salC > smC) {
    alertas.push(
      `ATENCÃO ART. 18-C MEI: salario acima de ${formatBrlFromCents(smC)} ` +
        `(${formatBrlFromCents(salC)}) so e valido no MEI se previsto como piso salarial em CCT/sindicato.`,
    );
  }
  if (tipoDeslig === "acordo_484a") {
    alertas.push(
      "ACORDO TRABALHISTA (CLT art. 484-A): exige mutuo consentimento formal, " +
        "paga 50% do aviso indenizado + 20% da multa do FGTS e permite saque de 80% do FGTS " +
        "pelo empregado (sem seguro-desemprego).",
    );
  }
  if (destravaFr && econDasFrC > 0n) {
    alertas.push(
      `DESTRAVAMENTO DE FATOR R (Anexo V -> Anexo III): a folha da equipe eleva o ` +
        `Fator R de ${centsToFixed(frSemC).replace(".", ",")}% para ` +
        `${centsToFixed(frComC).replace(".", ",")}% (>= 28%), gerando ` +
        `economia estimada de ${formatBrlFromCents(econDasFrC)}/mes no DAS do Simples.`,
    );
  }
  if (diasAbono > 0) {
    alertas.push(
      `ABONO PECUNIARIO (${diasAbono} dias): venda de ate 1/3 das ferias e direito do ` +
        "empregado se requerida ate 15 dias antes do periodo aquisitivo e nao sofre " +
        "incidencia de INSS ou FGTS (CLT art. 143 e Lei 8.212 art. 28 par. 9 'e').",
    );
  }

  const prazos = [
    {
      descricao: "Prazo legal para quitacao integral do TRCT e entrega das guias rescisorias",
      prazo_quantidade: 10,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "CLT art. 477 par. 6 (contados a partir do termino do contrato)",
    },
    {
      descricao: "Pagamento da 1a parcela do 13o salario (50% sem descontos) ate 30 de nov",
      prazo_quantidade: 11,
      unidade: "meses",
      data_limite: null,
      base_legal: "Lei nº 4.090/1962 e Lei nº 4.749/1965 art. 2 (ate dia 30/11)",
    },
    {
      descricao: "Pagamento da 2a parcela do 13o salario e encargos patronais ate 20 de dez",
      prazo_quantidade: 12,
      unidade: "meses",
      data_limite: null,
      base_legal: "Lei nº 4.749/1965 art. 1 (ate dia 20/12 de cada ano)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "eSocial & FGTS Digital (.gov.br)",
      acao:
        "Lancar evento S-2299 (Desligamento), exame demissional (ASO), calcular guia " +
        "rescisoria no FGTS Digital e transmitir DAE/DCTFWeb dentro dos 10 dias.",
      documentos_sugeridos: [
        "ASO demissional (NR-7)",
        "TRCT assinado + Termo de Quitacao",
        "Guia FGTS Digital (GRF) e comprovante de deposito",
      ],
      url_oficial: "https://fgtsdigital.sistema.gov.br/",
    },
    {
      ordem: 2,
      canal: "Sindicato / Contabilidade & Provisionamento",
      acao:
        `Provisionar ${formatBrlFromCents(reservaMEqC)}/mes em conta separada para absorver ` +
        "ferias e 13o da equipe e conferir piso/estabilidade em CCT.",
      documentos_sugeridos: [
        "Convencao Coletiva de Trabalho (CCT)",
        "Controle de periodos aquisitivos de ferias",
      ],
      url_oficial: "https://www.gov.br/esocial/",
    },
  ];

  const fundamento = [
    {
      norma: "CLT arts. 129-149, 477, 479 e 484-A; Lei nº 12.506/2011",
      dispositivo: "Ferias (+1/3 e abono), TRCT em 10 dias, acordo 50%/20% e aviso proporcional",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
      resumo:
        "Define verbas rescisorias por modalidade de desligamento, 3 dias extras por ano " +
        "no aviso previo (max. 90 dias) e fracionamento de ferias em ate 3 periodos.",
    },
    {
      norma: "Lei nº 4.090/1962 e Lei nº 8.036/1990",
      dispositivo: "13o salario (nov/dez) e FGTS 8% + multa rescisoria 40%/20%",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8036consol.htm",
      resumo:
        "Obriga deposito mensal de 8% sobre remuneracoes + 13o e multa rescisoria na " +
        "dispensa sem justa causa ou acordo trabalhista.",
    },
    {
      norma: "LC nº 123/2006 arts. 13 par. 3, 18 par. 5-C/5-J e 18-C",
      dispositivo: "Encargos MEI (3% INSS), Anexos I/II/III/V (CPP no DAS) e Anexo IV",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Dispoe que empresas do Simples nos Anexos I, II, III e V nao pagam 20% CPP " +
        "na folha (diferente do Anexo IV) e a folha compoe o Fator R >= 28%.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_empregador: regime,
    salario_mensal_empregado: centsToFixed(salC),
    quantidade_empregados_equipe: qtd,
    trct,
    calendario_picos: calendario,
    comparativo_regimes: compRegimes,
    fator_r_sem_equipe_pct: centsToFixed(frSemC),
    fator_r_com_equipe_pct: centsToFixed(frComC),
    destrava_fator_r_anexo_iii: destravaFr,
    economia_mensal_das_fator_r_estimada: centsToFixed(econDasFrC),
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 23: Calendario Fiscal & Trabalhista Personalizado (.ics)
// ---------------------------------------------------------------------------
const CAL_DTSTAMP_FIXO = "20261212T120000Z";
const CAL_URL_PGMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao";
const CAL_URL_DASN =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao";
const CAL_URL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/";
const CAL_URL_DET = "https://det.sit.trabalho.gov.br/";
const CAL_URL_NFSE = "https://www.nfse.gov.br/EmissorNacional";
const CAL_URL_FGTS_DIGITAL = "https://fgtsdigital.sistema.gov.br/";
const CAL_URL_ESOCIAL = "https://www.gov.br/esocial/";
const CAL_URL_RECEITA_IRPF = "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda";
const CAL_URL_CONTRATA = "https://www.gov.br/compras/pt-br/contratamaisbrasil";
const CAL_URL_PORTAL_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor";

function prevBusinessDayWeekendOnlyUtc(year, month1Based, day) {
  const dt = new Date(Date.UTC(year, month1Based - 1, day));
  const wd = dt.getUTCDay();
  if (wd === 6) {
    dt.setUTCDate(dt.getUTCDate() - 1);
  } else if (wd === 0) {
    dt.setUTCDate(dt.getUTCDate() - 2);
  }
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function lastBusinessDayOfMonthUtc(year, month1Based) {
  const lastDay = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  return prevBusinessDayWeekendOnlyUtc(year, month1Based, lastDay);
}

function formatUtcIsoDate(year, month1Based, day) {
  const m = String(month1Based).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function addOneDayCompactUtc(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function escapeIcsTextEngine(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function buildCalendarioIcsContent(porteLabel, ano, eventos, diasAntecedencia, incluirVespera) {
  const alarmDays = [];
  if (diasAntecedencia > 0) {
    alarmDays.push(diasAntecedencia);
  }
  if (incluirVespera && !alarmDays.includes(1)) {
    alarmDays.push(1);
  }

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario Fiscal e Trabalhista Zero-PII//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsTextEngine(`mei-br ${porteLabel} ${ano} (Zero-PII)`)}`,
  ];

  for (const ev of eventos) {
    const startCompact = ev.data_limite.replace(/-/g, "");
    const endCompact = addOneDayCompactUtc(ev.data_limite);
    const descFull =
      `${ev.descricao} | Competencia: ${ev.competencia} | ` +
      `Multa/Risco: ${ev.multa_atraso_resumo} | Base legal: ${ev.base_legal} | ` +
      `Canal oficial: ${ev.url_oficial}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:mei-br-${ev.codigo}@vstiago.github.io`,
      `DTSTAMP:${CAL_DTSTAMP_FIXO}`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsTextEngine(ev.titulo)}`,
      `DESCRIPTION:${escapeIcsTextEngine(descFull)}`,
      `CATEGORIES:${ev.categoria.toUpperCase()}`,
      `URL:${ev.url_oficial}`,
    );
    for (const d of alarmDays) {
      lines.push(
        "BEGIN:VALARM",
        `TRIGGER:-P${d}D`,
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsTextEngine(ev.titulo)}`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

export function evaluateCalendarioObrigacoes(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const inp = rawInput || {};
  const porte = inp.porte_perfil ?? "mei_geral";
  if (!["mei_geral", "mei_caminhoneiro", "me_simples"].includes(porte)) {
    throw new Error(`Porte de calendario invalido: '${porte}'`);
  }
  const ano = clampInt(inp.ano_calendario, 2027, 2026, 2030);
  const possuiEmpregado = Boolean(inp.possui_empregado ?? false);
  const comercio = Boolean(inp.atividade_comercio_icms ?? false);
  const servicos = inp.atividade_servicos_iss !== undefined ? Boolean(inp.atividade_servicos_iss) : true;
  const optHibrido = Boolean(inp.optante_hibrido_ibs_cbs ?? false);
  const vendeGoverno = Boolean(inp.vende_para_governo ?? false);
  const sujeitoFatorR = Boolean(inp.sujeito_fator_r ?? false);
  const possuiPerdao = Boolean(inp.possui_perdao_lc238 ?? false);
  const diasAntec = clampInt(inp.dias_antecedencia_alerta, 3, 0, 30);
  const incluirVespera = inp.incluir_alerta_vespera !== undefined ? Boolean(inp.incluir_alerta_vespera) : true;

  const isMei = porte === "mei_geral" || porte === "mei_caminhoneiro";
  let dasMeiC = 0n;
  if (isMei) {
    const smC = toCents(params.salario_minimo.valor);
    const inssAliq =
      porte === "mei_caminhoneiro" ? params.mei.inss_aliquota_caminhoneiro : params.mei.inss_aliquota_geral;
    const dasInssC = mulScaledHalfUp(smC, inssAliq);
    dasMeiC =
      dasInssC +
      (comercio ? toCents(params.mei.icms_fixo) : 0n) +
      (servicos ? toCents(params.mei.iss_fixo) : 0n);
  }

  const maedMinC = toCents(params.mei.maed_minimo);
  const maedEspC = mulScaledHalfUp(maedMinC, params.mei.maed_reducao_espontanea);
  const dasStr = formatBrlFromCents(dasMeiC);
  const maedMinStr = formatBrlFromCents(maedMinC);
  const maedEspStr = formatBrlFromCents(maedEspC);

  const eventos = [];
  let mensaisCount = 0;

  // A. 12 vencimentos mensais (DAS-MEI ou PGDAS-D/DAS ME)
  for (let m = 1; m <= 12; m += 1) {
    const dueDt = nextBusinessDayWeekendOnlyUtc(ano, m, 20);
    const compM = m === 1 ? 12 : m - 1;
    const compY = m === 1 ? ano - 1 : ano;
    const compMPad = String(compM).padStart(2, "0");
    const mPad = String(m).padStart(2, "0");
    const compStr = `${compY}-${compMPad}`;
    const isPerdaoMonth =
      isMei && possuiPerdao && compY === 2027 && compM >= 1 && compM <= params.perdao_lc238.meses_adimplencia_obrigatoria;

    if (isMei && isPerdaoMonth) {
      eventos.push({
        codigo: `das-perdao-lc238-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `DAS-MEI ${compMPad}/${compY} (PERDAO LC 238 ${compM}/6) + Relatorio Mensal`,
        categoria: "perdao_lc238",
        criticidade: "critica",
        descricao:
          `Pagamento IMPRESCINDIVEL em dia (${dasStr} estimado) no PGMEI oficial ` +
          "e atualizacao do Relatorio Mensal Anexo X ate dia 20 do mes seguinte.",
        multa_atraso_resumo:
          "PERDA INTEGRAL DO PERDAO LC 238/2026 + multa 0,33%/dia (max. 20%) + Selic",
        base_legal: "LC no 238/2026 art. 5 par. 4; Portaria Conjunta RFB/PGFN no 740/2026",
        url_oficial: CAL_URL_PGMEI,
      });
    } else if (isMei) {
      eventos.push({
        codigo: `das-mei-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `Vencimento DAS-MEI (${compMPad}/${compY}) + Relatorio Mensal`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          `Emitir guia oficial no PGMEI (${dasStr} estimado; sem taxas extras) e ` +
          "preencher Relatorio Mensal de Receitas Brutas (Anexo X).",
        multa_atraso_resumo: "Multa de 0,33%/dia (teto 20%) + Selic e risco de exclusao do SIMEI",
        base_legal: "Res. CGSN no 140/2018 arts. 40 e 106 par. 1",
        url_oficial: CAL_URL_PGMEI,
      });
    } else {
      eventos.push({
        codigo: `pgdas-das-me-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `PGDAS-D e Vencimento DAS Simples (${compMPad}/${compY})`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          "Transmitir apuracao mensal no PGDAS-D (segregando monofasicos/ST/ISS " +
          "retido) e quitar DAS dentro do prazo legal.",
        multa_atraso_resumo: "Multa mora 0,33%/dia (teto 20%) + Selic; MAED na omissao do PGDAS-D",
        base_legal: "LC no 123/2006 art. 21 III; Res. CGSN no 140/2018 arts. 38 e 40",
        url_oficial: CAL_URL_SIMPLES,
      });
    }
    mensaisCount += 1;
  }

  // B. Declaracoes anuais e janela de opcao
  eventos.push({
    codigo: `janela-opcao-simples-simei-${ano}`,
    data_limite: lastBusinessDayOfMonthUtc(ano, 1),
    competencia: `Exercicio ${ano}`,
    titulo: `Fim da janela de opcao/reingresso Simples & SIMEI (${ano})`,
    categoria: "declaracao",
    criticidade: "critica",
    descricao:
      "Ultimo dia util de janeiro para solicitar opcao ou regularizar pendencias " +
      "fiscais e evitar permanencia no Lucro Presumido durante todo o ano.",
    multa_atraso_resumo: "Exclusao durante todo o ano-calendario e salto tributario ao Presumido",
    base_legal: "LC no 123/2006 art. 16 par. 2; Res. CGSN no 140/2018 arts. 6 e 102",
    url_oficial: CAL_URL_SIMPLES,
  });

  if (isMei) {
    eventos.push({
      codigo: `dasn-simei-${ano}`,
      data_limite: formatUtcIsoDate(ano, 5, 31),
      competencia: `Ano-base ${ano - 1}`,
      titulo: `Entrega da DASN-SIMEI anual (ano-calendario ${ano - 1})`,
      categoria: "declaracao",
      criticidade: "critica",
      descricao:
        "Declarar gratuitamente o faturamento bruto total (comercio e servicos) " +
        "em gov.br/mei e informar se houve empregado no ano anterior.",
      multa_atraso_resumo:
        `MAED 2%/mes (teto 20%), minimo ${maedMinStr} ` +
        `(${maedEspStr} se entrega espontanea) + inaptidao do CNPJ`,
      base_legal: "Res. CGSN no 140/2018 arts. 107 e 109 (MAED)",
      url_oficial: CAL_URL_DASN,
    });
  } else {
    eventos.push({
      codigo: `informes-rendimentos-me-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 2),
      competencia: `Ano-base ${ano - 1}`,
      titulo: "Fechamento eSocial/EFD-Reinf e Informes de Rendimentos (Socios/Empregados)",
      categoria: "declaracao",
      criticidade: "alta",
      descricao:
        "Disponibilizar comprovantes anuais de pro-labore, lucros distribuidos " +
        "(atencao a trava de R$ 50 mil/mes da Lei 15.270/2025) e salarios.",
      multa_atraso_resumo: "Multa por falta de entrega do informe e divergencia na malha IRPF",
      base_legal: "IN RFB no 2.060/2021; Lei no 15.270/2025",
      url_oficial: CAL_URL_ESOCIAL,
    });
    eventos.push({
      codigo: `defis-me-${ano}`,
      data_limite: formatUtcIsoDate(ano, 3, 31),
      competencia: `Ano-base ${ano - 1}`,
      titulo: `Entrega da DEFIS — Simples Nacional (ano-base ${ano - 1})`,
      categoria: "declaracao",
      criticidade: "critica",
      descricao:
        "Transmitir no Portal do Simples Nacional os dados economicos, estoque, " +
        "despesas e lucros distribuidos isentos aos socios no ano anterior.",
      multa_atraso_resumo: "Bloqueio da apuracao PGDAS-D a partir de marco ate transmissao da DEFIS",
      base_legal: "LC no 123/2006 art. 25; Res. CGSN no 140/2018 art. 72",
      url_oficial: CAL_URL_SIMPLES,
    });
  }

  eventos.push({
    codigo: `dirpf-titular-${ano}`,
    data_limite: lastBusinessDayOfMonthUtc(ano, 5),
    competencia: `Ano-base ${ano - 1}`,
    titulo: `Prazo DIRPF Pessoa Fisica (Titular MEI/Socios ME - ${ano})`,
    categoria: "declaracao",
    criticidade: "alta",
    descricao:
      "Verificar obrigatoriedade pelos rendimentos tributaveis e isentos " +
      "(regra 8%/16%/32% no MEI ou lucro contabil/DRE) do ano anterior.",
    multa_atraso_resumo: "Multa 1%/mes sobre imposto devido (minimo R$ 165,74, teto 20%)",
    base_legal: "Lei no 9.249/1995 art. 15; Lei no 15.270/2025",
    url_oficial: CAL_URL_RECEITA_IRPF,
  });

  // C. DET
  eventos.push({
    codigo: `det-verificacao-sem1-${ano}`,
    data_limite: prevBusinessDayWeekendOnlyUtc(ano, 2, 10),
    competencia: `1o Semestre ${ano}`,
    titulo: "Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 1",
    categoria: "trabalhista",
    criticidade: "critica",
    descricao:
      "Acessar caixa postal no DET com Gov.br prata/ouro e checar e-mail de alerta " +
      "(obrigatorio inclusive para MEI sem empregados).",
    multa_atraso_resumo: "Ciencia tacita automatica em 15 dias + risco de auto de infracao MTE",
    base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    url_oficial: CAL_URL_DET,
  });
  eventos.push({
    codigo: `det-verificacao-sem2-${ano}`,
    data_limite: prevBusinessDayWeekendOnlyUtc(ano, 8, 10),
    competencia: `2o Semestre ${ano}`,
    titulo: "Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 2",
    categoria: "trabalhista",
    criticidade: "alta",
    descricao:
      "Validar contatos atualizados, procuracoes e eventuais notificacoes da " +
      "Inspecao do Trabalho na plataforma DET.",
    multa_atraso_resumo: "Ciencia tacita automatica apos 15 dias corridos do envio no portal DET",
    base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    url_oficial: CAL_URL_DET,
  });

  // D. NFS-e Padrao Nacional & NF PF 2027
  if (servicos || isMei) {
    const pfVigente = ano >= 2027 || Boolean(params.nf_regras.obriga_nf_pf);
    const tituloNfse = pfVigente
      ? `Revisao NFS-e Padrao Nacional & Regra NF Pessoa Fisica (${ano})`
      : `Adequacao Emissor Nacional NFS-e (${ano} -> pre-2027)`;
    const descNfse = pfVigente
      ? "Conferir cadastro gov.br no Emissor Nacional NFS-e, codigos NBS/tributacao " +
        "IBS/CBS e politica para vendas a Pessoa Fisica (CGSN 190/195/196)."
      : "Testar cadastro no Emissor Nacional NFS-e e preparar rotinas antes de 2027.";
    eventos.push({
      codigo: `nfse-padrao-nacional-check-${ano}`,
      data_limite: nextBusinessDayWeekendOnlyUtc(ano, 1, 15),
      competencia: `Exercicio ${ano}`,
      titulo: tituloNfse,
      categoria: "reforma_nfse",
      criticidade: "alta",
      descricao: descNfse,
      multa_atraso_resumo: "Bloqueio de faturamento PJ/prefeitura e perda de competitividade em licitacoes",
      base_legal: "Res. CGSN no 140/2018 arts. 106 e 106-C (CGSN 190/195/196/2026)",
      url_oficial: CAL_URL_NFSE,
    });
  }

  // E. Janelas semestrais IBS/CBS
  if (optHibrido) {
    eventos.push({
      codigo: `janela-ibs-cbs-marco-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 3),
      competencia: `1a Janela ${ano}`,
      titulo: "Janela Semestral IBS/CBS Fora do DAS - Marco (efeitos Julho)",
      categoria: "reforma_nfse",
      criticidade: "critica",
      descricao:
        "Ultimo dia util de marco para optar ou desistir da apuracao hibrida de " +
        "IBS/CBS fora do DAS com efeito a partir de 01/07.",
      multa_atraso_resumo: "Perda da janela vincula a empresa ao regime atual por todo o 2o semestre",
      base_legal: "LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
      url_oficial: CAL_URL_SIMPLES,
    });
    eventos.push({
      codigo: `janela-ibs-cbs-setembro-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 9),
      competencia: `2a Janela ${ano}`,
      titulo: `Janela Semestral IBS/CBS Fora do DAS - Setembro (efeitos Jan/${ano + 1})`,
      categoria: "reforma_nfse",
      criticidade: "critica",
      descricao:
        `Ultimo dia util de setembro para definir apuracao hibrida de IBS/CBS ` +
        `para o inicio do ano-calendario de ${ano + 1}.`,
      multa_atraso_resumo: "Perda da janela vincula a empresa ao regime atual no semestre seguinte",
      base_legal: "LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
      url_oficial: CAL_URL_SIMPLES,
    });
  }

  // F. Pre-check 2026 Perdao LC 238
  if (isMei && possuiPerdao && ano === 2026) {
    eventos.push({
      codigo: "perdao-lc238-precheck-2026",
      data_limite: prevBusinessDayWeekendOnlyUtc(2026, 12, 18),
      competencia: "2026-12",
      titulo: "Pre-check Perdao LC 238: Apurar PGMEI/DASN antes de 01/01/2027",
      categoria: "perdao_lc238",
      criticidade: "critica",
      descricao:
        "Conferir e apurar meses nao apurados no PGMEI e DASN-SIMEI pendentes para " +
        "habilitar a baixa automatica dos debitos ate 13/10/2026 em 01/01/2027.",
      multa_atraso_resumo: "Sem apuracao previa no PGMEI, a baixa automatica fica pendente na Receita",
      base_legal: "LC no 238/2026 arts. 5 e 6; Portaria Conjunta RFB/PGFN no 740/2026",
      url_oficial: CAL_URL_PGMEI,
    });
  }

  // G. Empregado CLT
  if (possuiEmpregado) {
    for (let m = 1; m <= 12; m += 1) {
      const dueFgts = prevBusinessDayWeekendOnlyUtc(ano, m, 20);
      const compM = m === 1 ? 12 : m - 1;
      const compY = m === 1 ? ano - 1 : ano;
      const compMPad = String(compM).padStart(2, "0");
      const mPad = String(m).padStart(2, "0");
      const compStr = `${compY}-${compMPad}`;
      if (isMei) {
        eventos.push({
          codigo: `esocial-dae-mei-${ano}-${mPad}`,
          data_limite: dueFgts,
          competencia: compStr,
          titulo: `eSocial + FGTS Digital + DAE MEI (${compMPad}/${compY})`,
          categoria: "trabalhista",
          criticidade: "critica",
          descricao:
            "Fechar folha no eSocial Simplificado, emitir DAE (8% FGTS + 3% INSS " +
            "patronal + INSS retido) e pagar ate dia 20 (antecipa se fds).",
          multa_atraso_resumo: "Encargos FGTS Digital + multa administrativa CLT / art. 47 eSocial",
          base_legal: "Lei no 14.438/2022; LC no 123/2006 art. 18-C; Manual eSocial",
          url_oficial: CAL_URL_FGTS_DIGITAL,
        });
      } else {
        eventos.push({
          codigo: `esocial-fgts-dctfweb-me-${ano}-${mPad}`,
          data_limite: dueFgts,
          competencia: compStr,
          titulo: `eSocial, FGTS Digital & DCTFWeb (${compMPad}/${compY})`,
          categoria: "trabalhista",
          criticidade: "critica",
          descricao:
            "Transmitir eventos de folha no eSocial/EFD-Reinf, pagar guia GFD " +
            "(FGTS Digital, antecipa para sexta se fds) e quitar DCTFWeb.",
          multa_atraso_resumo: "Multa DCTFWeb minima R$ 200/R$ 500 + juros Selic no FGTS Digital",
          base_legal: "Lei no 8.036/1990 art. 15 (Lei 14.438/2022); IN RFB 2.005/2021",
          url_oficial: CAL_URL_FGTS_DIGITAL,
        });
      }
      mensaisCount += 1;
    }

    eventos.push({
      codigo: `decimo-terceiro-1p-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 11, 30),
      competencia: `${ano}-11`,
      titulo: `Pagamento 1a Parcela do 13o Salario da Equipe (${ano})`,
      categoria: "trabalhista",
      criticidade: "critica",
      descricao:
        "Pagar 50% do salario bruto ao(s) empregado(s) sem descontos de INSS/IRRF " +
        "ate 30 de novembro (antecipado para ultimo dia util se fim de semana).",
      multa_atraso_resumo: "Multa administrativa MTE por empregado prejudicado",
      base_legal: "Lei no 4.090/1962; Lei no 4.749/1965 art. 2",
      url_oficial: CAL_URL_ESOCIAL,
    });
    eventos.push({
      codigo: `decimo-terceiro-2p-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 12, 20),
      competencia: `${ano}-12`,
      titulo: `Pagamento 2a Parcela do 13o Salario & eSocial 13o (${ano})`,
      categoria: "trabalhista",
      criticidade: "critica",
      descricao:
        "Pagar 2a parcela do 13o salario com descontos de INSS/IRRF ate 20/12 " +
        "e fechar folha anual S-1299 de 13o no eSocial + FGTS Digital.",
      multa_atraso_resumo: "Multa MTE + juros FGTS/INSS por atraso na guia do 13o",
      base_legal: "Lei no 4.749/1965 art. 1; Portaria MTP no 671/2021",
      url_oficial: CAL_URL_FGTS_DIGITAL,
    });
  }

  // H. Comercio / ICMS
  if (comercio) {
    const descCom = isMei
      ? "Conferir razao compras/faturamento (trava 80% do art. 18-A) e recolhimento de DIFAL / antecipacao ICMS interestadual."
      : "Conferir inventario de estoque, segregacao PGDAS-D (monofasicos/ICMS-ST) e guias de DIFAL interestadual.";
    eventos.push({
      codigo: `comercio-icms-sem1-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 6),
      competencia: `1o Semestre ${ano}`,
      titulo: "Auditoria Semestral Comercio: Trava 80% MEI, ST/Monofasico & DIFAL",
      categoria: "tributaria",
      criticidade: "media",
      descricao: descCom,
      multa_atraso_resumo: "Desenquadramento retroativo MEI ou pagamento a maior no Simples",
      base_legal: "LC no 123/2006 art. 18-A par. 4 III e art. 13 par. 1 XIII",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    });
    eventos.push({
      codigo: `comercio-icms-sem2-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 12, 15),
      competencia: `Fechamento ${ano}`,
      titulo: "Fechamento Anual Comercio: Estoque, Notas Entrada & DIFAL",
      categoria: "tributaria",
      criticidade: "media",
      descricao: descCom,
      multa_atraso_resumo: "Risco de desenquadramento na trava 80% ou omissao no inventario da DEFIS",
      base_legal: "Res. CGSN no 140/2018 arts. 72 e 115",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    });
  }

  // I. Fator R (ME)
  if (sujeitoFatorR && !isMei) {
    for (const [q, month] of [
      [1, 3],
      [2, 6],
      [3, 9],
      [4, 11],
    ]) {
      eventos.push({
        codigo: `fator-r-revisao-q${q}-${ano}`,
        data_limite: lastBusinessDayOfMonthUtc(ano, month),
        competencia: `T${q}/${ano}`,
        titulo: `Revisao Trimestral Fator R >= 28% (Q${q}/${ano})`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          "Conferir folha + pro-labore dos ultimos 12 meses (FS12/RBT12 >= 28%) " +
          "antes do fechamento do PGDAS-D para tributar no Anexo III (6%) em vez do Anexo V (15,5%).",
        multa_atraso_resumo: "Cair no Anexo V eleva a aliquota inicial de 6% para 15,5% (+9,5 p.p.)",
        base_legal: "LC no 123/2006 art. 18 par. 5-J e par. 5-M",
        url_oficial: CAL_URL_SIMPLES,
      });
    }
  }

  // J. Vendas ao Governo
  if (vendeGoverno) {
    for (const [q, month] of [
      [1, 3],
      [2, 6],
      [3, 9],
      [4, 12],
    ]) {
      eventos.push({
        codigo: `governo-cnd-sicaf-q${q}-${ano}`,
        data_limite: prevBusinessDayWeekendOnlyUtc(ano, month, 15),
        competencia: `T${q}/${ano}`,
        titulo: `Renovacao CNDs, FGTS & SICAF / Contrata+Brasil (T${q}/${ano})`,
        categoria: "governo",
        criticidade: "media",
        descricao:
          "Verificar regularidade de CND Federal/PGFN, CRF-FGTS, CNDT e baliza " +
          "do art. 48 LC 123 para manter habilitacao no Contrata+Brasil e PNCP.",
        multa_atraso_resumo: "Inabilitacao em dispensas eletronicas e retencao de pagamento publico",
        base_legal: "Lei no 14.133/2021 art. 68; LC no 238/2026 art. 8",
        url_oficial: CAL_URL_CONTRATA,
      });
    }
  }

  eventos.sort((a, b) => {
    if (a.data_limite !== b.data_limite) {
      return a.data_limite < b.data_limite ? -1 : 1;
    }
    if (a.codigo !== b.codigo) {
      return a.codigo < b.codigo ? -1 : 1;
    }
    return 0;
  });

  const totalEventos = eventos.length;
  const eventosCriticos = eventos.filter((e) => e.criticidade === "critica").length;
  const anuaisCount = totalEventos - mensaisCount;

  const checklistDet = [
    {
      codigo: "det-acesso-govbr",
      titulo: "Primeiro acesso e atualizacao cadastral no DET (.gov.br)",
      obrigatorio_para_perfil: true,
      prazo_referencia: "Obrigatorio para 100% dos CNPJs (inclusive MEI sem empregado)",
      acao_pratica:
        "Entrar em det.sit.trabalho.gov.br com conta Gov.br nivel Prata ou Ouro, " +
        "cadastrar palavra-chave e ate 3 e-mails de notificacao ativos.",
      risco_ou_multa: "Sem e-mail valido, intimacoes correm sem aviso em sua caixa postal",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-procuracao-spe",
      titulo: "Procuracao eletronica no SPE para contador ou responsavel",
      obrigatorio_para_perfil: !isMei || possuiEmpregado,
      prazo_referencia: "Imediato ao contratar ou constituir ME",
      acao_pratica:
        "Cadastrar procuracao especifica no Sistema de Procuracoes Eletronicas (SPE) " +
        "para monitoramento continuo de alertas trabalhistas.",
      risco_ou_multa: "Perda de prazo de defesa administrativa perante a Auditoria Fiscal",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-rotina-15d",
      titulo: "Rotina quinzenal/semestral da caixa postal DET",
      obrigatorio_para_perfil: true,
      prazo_referencia: "Ciencia tacita ocorre em 15 dias corridos apos postagem",
      acao_pratica:
        "Checar a caixa postal no DET sempre que houver disparo de e-mail ou nas datas semestrais do calendario.",
      risco_ou_multa: "Decisao definitiva por revelia e multa trabalhista (CLT art. 630 par. 6)",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-esocial-fgts",
      titulo: "Integracao DET + FGTS Digital + eSocial (empregador)",
      obrigatorio_para_perfil: possuiEmpregado,
      prazo_referencia: "Mensal ate dia 20 (antecipado se sabado/domingo)",
      acao_pratica:
        "Manter cadastro de empregados e eventos S-2200/S-1200 consistentes com guias do FGTS Digital e DAE.",
      risco_ou_multa: "Bloqueio de CRF-FGTS e notificacao direta via caixa postal DET",
      url_oficial: CAL_URL_FGTS_DIGITAL,
    },
  ];

  const checklistNfse = [
    {
      codigo: "nfse-credenciamento",
      titulo: "Habilitacao no Emissor Nacional NFS-e (.gov.br)",
      obrigatorio_para_perfil: servicos || isMei,
      prazo_referencia: "Continuo (obrigatorio nacionalmente para prestadores MEI/ME)",
      acao_pratica:
        "Acessar nfse.gov.br/EmissorNacional com Gov.br ou certificado, configurar servico favorito e serie padrao (zero taxa).",
      risco_ou_multa: "Impossibilidade de faturar tomadores PJ ou orgaos publicos",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-regra-pf-2027",
      titulo: "Regra de emissao para Pessoa Fisica (Res. CGSN 190/195/196)",
      obrigatorio_para_perfil: isMei,
      prazo_referencia: "Obrigatorio a partir de 2027 (aceita nota consolidada/DASN PF)",
      acao_pratica:
        "Para clientes PF a partir de 2027, emitir NFS-e por operacao, nota " +
        "consolidada mensal ou utilizar a DASN-SIMEI conforme regra da atividade.",
      risco_ou_multa: "Autuacao por falta de documento fiscal em fiscalizacao 2027+",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-padrao-nbs-ibs",
      titulo: "Adequacao do layout NFS-e ao NBS e tags IBS/CBS (LC 214/2025)",
      obrigatorio_para_perfil: !isMei && servicos,
      prazo_referencia: "Transicao 2026-2027 (obrigatorio para MEs em servicos)",
      acao_pratica:
        "Conferir com o ERP/contador o mapeamento do codigo NBS e campos informativos " +
        "de IBS/CBS na NFS-e padrao nacional ou padrao convenio.",
      risco_ou_multa: "Rejeicao de notas por prefeituras integradas ao ADN em 2027+",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-comercio-nfe-nfce",
      titulo: "NF-e / NFC-e estadual para vendas de mercadorias (Comercio)",
      obrigatorio_para_perfil: comercio,
      prazo_referencia: "Por operacao para PJ, interestadual ou quando exigido pela UF",
      acao_pratica:
        "Validar credenciamento na SEFAZ estadual (NF-e / NFC-e / NFA-e) e uso " +
        "correto de CSOSN 102/500 para nao destacar ICMS indevido.",
      risco_ou_multa: "Apreensao de mercadoria em transito e perda de enquadramento",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    },
  ];

  const porteSlug = porte.replace(/_/g, "-");
  const porteTituloMap = {
    mei_geral: "MEI Geral",
    mei_caminhoneiro: "MEI Caminhoneiro",
    me_simples: "ME Simples Nacional",
  };
  const porteTitulo = porteTituloMap[porte];
  const icsNome = `calendario-${porteSlug}-${ano}.ics`;
  const icsConteudo = buildCalendarioIcsContent(
    porteTitulo,
    ano,
    eventos,
    diasAntec,
    incluirVespera,
  );

  const alertas = [
    "DET OBRIGATORIO INCLUSIVE PARA MEI SEM EMPREGADO (Decreto 11.905/2024): " +
      "todos os CNPJs devem manter e-mail ativo em det.sit.trabalho.gov.br; " +
      "intimacoes tem ciencia tacita em 15 dias corridos mesmo sem abertura.",
  ];
  if (isMei && possuiPerdao && ano === 2027) {
    alertas.push(
      "PERDAO LC 238/2026 (ALERTA MAXIMO 01-06/2027): atraso de 1 unico dia em qualquer " +
        "dos 6 DAS de janeiro a junho de 2027 cancela integralmente a remissao federal.",
    );
  }
  if (!isMei && possuiPerdao) {
    alertas.push(
      "OBSERVACAO LC 238/2026: o perdao de 6 meses aplica-se a debitos do SIMEI (MEI) " +
        "vencidos ate 13/10/2026; empresas no Simples Nacional (ME) seguem PGFN/60x.",
    );
  }
  if (isMei && sujeitoFatorR) {
    alertas.push(
      "OBSERVACAO FATOR R: o Fator R (28%) aplica-se a ME no Simples Nacional; enquanto " +
        "enquadrado no MEI o valor do DAS mensal permanece fixo.",
    );
  }
  if (possuiEmpregado) {
    alertas.push(
      "REGRA DE FIM DE SEMANA OPOSTA (Lei 14.438/2022 vs. CGSN 140): quando dia 20 cai " +
        "no sabado/domingo, o FGTS Digital / DAE ANTECIPA para sexta-feira, enquanto o " +
        "DAS-MEI / DAS Simples PRORROGA para segunda-feira.",
    );
  }
  if (optHibrido) {
    alertas.push(
      "JANELAS IBS/CBS (Res. CGSN 190/2026): a escolha pelo regime hibrido fora do DAS " +
        "e irretratavel para o semestre seguinte, com prazo rigoroso em marco e setembro.",
    );
  }
  if (params.meta.provisional) {
    alertas.push(
      `Tabela ${params.meta.version} [PROVISORIO]: confira confirmacao de decreto do ` +
        "Salario Minimo e feriados locais (datas acima ajustam apenas sabados e domingos).",
    );
  }

  const prazos = [
    {
      descricao: "Vencimento mensal DAS-MEI e PGDAS-D (dia 20, prorroga se fds)",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Res. CGSN no 140/2018 art. 40 par. 3",
    },
    {
      descricao: "Prazo anual DEFIS (ME em 31/03) e DASN-SIMEI (MEI em 31/05)",
      prazo_quantidade: !isMei ? 3 : 5,
      unidade: "meses",
      data_limite: !isMei ? formatUtcIsoDate(ano, 3, 31) : formatUtcIsoDate(ano, 5, 31),
      base_legal: "Res. CGSN no 140/2018 arts. 72 e 107",
    },
    {
      descricao: "Ciencia tacita de notificacoes no DET (Domicilio Eletronico Trabalhista)",
      prazo_quantidade: 15,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Agenda Google / Apple / Outlook (.ics)",
      acao:
        `Baixar o arquivo \`${icsNome}\` com ${totalEventos} eventos personalizados e ` +
        "importar em sua agenda principal com lembretes automaticos.",
      documentos_sugeridos: [`Arquivo \`${icsNome}\` gerado localmente (100% Zero-PII)`],
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    },
    {
      ordem: 2,
      canal: "DET & Emissor Nacional NFS-e (.gov.br)",
      acao:
        "Validar e-mail de alerta ativo no DET e credenciamento gratuito no Emissor " +
        "Nacional NFS-e antes de iniciar faturamento ou contratacao.",
      documentos_sugeridos: [
        "Conta Gov.br nivel Prata ou Ouro",
        "E-mails ativos de notificacao para caixa postal DET",
      ],
      url_oficial: CAL_URL_DET,
    },
  ];

  const fundamento = [
    {
      norma: "Resolucao CGSN no 140/2018 (arts. 38, 40, 72, 102, 106-109)",
      dispositivo: "Vencimento DAS dia 20, janela janeiro, DEFIS 31/03 e DASN 31/05",
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
      resumo:
        "Estabelece prazos mensais do PGMEI/PGDAS-D com prorrogacao no fim de semana " +
        "e penalidades MAED de 2%/mes (minimo R$ 50,00) na DASN-SIMEI em atraso.",
    },
    {
      norma: "Decreto no 11.905/2024 e Portaria MTE no 3.869/2023",
      dispositivo: "Domicilio Eletronico Trabalhista (DET) e ciencia tacita em 15 dias",
      url_oficial: "https://det.sit.trabalho.gov.br/",
      resumo:
        "Obriga MEI (com ou sem empregado) e demais empresas a acompanhar notificacoes " +
        "eletronicas da Inspecao do Trabalho, com ciencia presumida em 15 dias corridos.",
    },
    {
      norma: "Res. CGSN no 190/195/196/2026; LC no 238/2026; Lei no 14.438/2022",
      dispositivo: "Janelas IBS/CBS mar/set, NFS-e PF 2027, Perdao LC 238 e FGTS dia 20",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/lei/lcp238.htm",
      resumo:
        "Regula a transicao da NFS-e 2027, opcoes semestrais do regime hibrido, os 6 " +
        "meses em dia do perdao federal e a antecipacao do FGTS no fim de semana.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte_perfil: porte,
    ano_calendario: ano,
    total_eventos: totalEventos,
    eventos_criticos: eventosCriticos,
    total_eventos_mensais: mensaisCount,
    total_eventos_anuais_periodicos: anuaisCount,
    dias_antecedencia_alerta: diasAntec,
    incluir_alerta_vespera: incluirVespera,
    das_mensal_estimado_mei: centsToFixed(dasMeiC),
    multa_minima_declaracao_atraso: centsToFixed(maedMinC),
    eventos,
    checklist_det: checklistDet,
    checklist_nfse_nacional: checklistNfse,
    ics_nome_arquivo: icsNome,
    ics_conteudo: icsConteudo,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const CG_FLOAT_MEDIO_TRADICIONAL_DIAS = 35;
const CG_URL_PORTAL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/";
const CG_URL_REFORMA_RFB =
  "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/" +
  "acoes-e-programas/reforma-tributaria";
const CG_URL_LC214 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm";

function computeSplitComponentsCents({
  fatMC,
  cmvMC,
  pctPixC,
  pctEletronicoC,
  pmrDias,
  pctInsumosCredC,
  prazoCompDias,
  aliqIvaPctC,
}) {
  if (aliqIvaPctC <= 0n || pctEletronicoC <= 0n) {
    return {
      ibsBrutoC: 0n,
      ibsCredC: 0n,
      ibsLiqC: 0n,
      perdaFloatC: 0n,
      travaCredC: 0n,
      impactoNcgC: 0n,
    };
  }
  const fatEletronicoC = divHalfUpBigInt(fatMC * pctEletronicoC, 10000n);
  const ibsBrutoC = divHalfUpBigInt(fatEletronicoC * aliqIvaPctC, 10000n);
  const baseInsumosC = divHalfUpBigInt(cmvMC * pctInsumosCredC, 10000n);
  const ibsCredRawC = divHalfUpBigInt(baseInsumosC * aliqIvaPctC, 10000n);
  const ibsCredC = ibsCredRawC < ibsBrutoC ? ibsCredRawC : ibsBrutoC;
  const ibsLiqC = ibsBrutoC > ibsCredC ? ibsBrutoC - ibsCredC : 0n;

  const ibsLiqPixC = divHalfUpBigInt(ibsLiqC * pctPixC, pctEletronicoC);
  const ibsLiqPrazoC = ibsLiqC - ibsLiqPixC;
  const diasFloatPrazo = Math.max(0, CG_FLOAT_MEDIO_TRADICIONAL_DIAS - pmrDias);
  const perdaNum = ibsLiqPixC * 35n + ibsLiqPrazoC * BigInt(diasFloatPrazo);
  const perdaFloatC = divHalfUpBigInt(perdaNum, 30n);
  const travaCredC = divHalfUpBigInt(ibsCredC * BigInt(prazoCompDias), 30n);
  const impactoNcgC = perdaFloatC + travaCredC;
  return {
    ibsBrutoC,
    ibsCredC,
    ibsLiqC,
    perdaFloatC,
    travaCredC,
    impactoNcgC,
  };
}

export function evaluateCapitalGiroSplit(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const rt = params.reforma_tributaria;

  const validRegimes = ["mei_das_fixo", "me_simples_unificado", "me_simples_hibrido"];
  const regime = validRegimes.includes(rawInput?.regime_tributario)
    ? rawInput.regime_tributario
    : "me_simples_hibrido";
  const validFases = ["vigente_2027_2028", "pleno_2033"];
  const fase = validFases.includes(rawInput?.fase_reforma)
    ? rawInput.fase_reforma
    : "vigente_2027_2028";

  const fatRaw =
    rawInput?.faturamento_mensal !== undefined &&
    rawInput?.faturamento_mensal !== null &&
    String(rawInput.faturamento_mensal).trim() !== ""
      ? rawInput.faturamento_mensal
      : "40000.00";
  const fatMC = toCents(fatRaw);
  if (fatMC <= 0n) {
    throw new Error("Faturamento mensal deve ser maior que zero.");
  }

  const margemPctC = toCents(
    rawInput?.margem_bruta_pct !== undefined &&
      rawInput?.margem_bruta_pct !== null &&
      String(rawInput.margem_bruta_pct).trim() !== ""
      ? rawInput.margem_bruta_pct
      : "45.00",
  );
  const despFixasC = normalizeNonNegCents(rawInput?.despesas_fixas_mensais, "8000.00");
  const dasPctC = normalizeNonNegCents(rawInput?.aliquota_das_atual_pct, "6.00");

  const pctPixC = normalizeNonNegCents(rawInput?.pct_vendas_pix_avista, "40.00");
  const pctCartaoC = normalizeNonNegCents(rawInput?.pct_vendas_cartao_parcelado, "35.00");
  const pctBoletoC = normalizeNonNegCents(rawInput?.pct_vendas_boleto_prazo, "25.00");
  const pctEletronicoC = pctPixC + pctCartaoC + pctBoletoC;
  if (pctEletronicoC > 10000n) {
    throw new Error("A soma de Pix + Cartao + Boleto nao pode ultrapassar 100%.");
  }
  const pctDinheiroC = 10000n - pctEletronicoC;

  const pmeDias = clampInt(rawInput?.pme_dias, 30, 0, 360);
  const pmrDias = clampInt(rawInput?.pmr_dias, 35, 0, 360);
  const pmpDias = clampInt(rawInput?.pmp_dias, 25, 0, 360);
  const pctInsumosCredC = normalizeNonNegCents(rawInput?.pct_insumos_com_credito, "70.00");
  const prazoCompDias = clampInt(rawInput?.prazo_compensacao_credito_dias, 15, 0, 60);
  const caixaInitC = normalizeNonNegCents(rawInput?.caixa_atual_disponivel, "15000.00");

  const cmvMC = divHalfUpBigInt(fatMC * (10000n - margemPctC), 10000n);
  const cicloOperacional = pmeDias + pmrDias;
  const cicloFinanceiro = pmeDias + pmrDias - pmpDias;

  const contasReceberC = divHalfUpBigInt(fatMC * BigInt(pmrDias), 30n);
  const estoquesC = divHalfUpBigInt(cmvMC * BigInt(pmeDias), 30n);
  const fornecedoresC = divHalfUpBigInt(cmvMC * BigInt(pmpDias), 30n);
  const ncgAntesC = contasReceberC + estoquesC - fornecedoresC;

  let aliqIvaFasePctC;
  const ivaCustomRaw = rawInput?.aliquota_iva_personalizada_pct;
  if (ivaCustomRaw !== undefined && ivaCustomRaw !== null && String(ivaCustomRaw).trim() !== "") {
    aliqIvaFasePctC = toCents(ivaCustomRaw);
  } else if (fase === "vigente_2027_2028") {
    const somaScaled =
      mulScaledHalfUp(100000000n, rt.cbs_aliquota_referencia) +
      mulScaledHalfUp(100000000n, rt.ibs_aliquota_referencia);
    aliqIvaFasePctC = divHalfUpBigInt(somaScaled, 10000n);
  } else {
    const somaScaled =
      mulScaledHalfUp(100000000n, rt.cbs_aliquota_plena_2033) +
      mulScaledHalfUp(100000000n, rt.ibs_aliquota_plena_2033);
    aliqIvaFasePctC = divHalfUpBigInt(somaScaled, 10000n);
  }

  const refHibrido = computeSplitComponentsCents({
    fatMC,
    cmvMC,
    pctPixC,
    pctEletronicoC,
    pmrDias,
    pctInsumosCredC,
    prazoCompDias,
    aliqIvaPctC: aliqIvaFasePctC,
  });
  const impactoHibridoRefC = refHibrido.impactoNcgC;

  let aliqAplicadaC = 0n;
  let ibsBrutoC = 0n;
  let ibsCredC = 0n;
  let ibsLiqC = 0n;
  let perdaFloatC = 0n;
  let travaCredC = 0n;
  let impactoNcgC = 0n;
  let tributoTotalC = 0n;

  if (regime === "me_simples_hibrido") {
    aliqAplicadaC = aliqIvaFasePctC;
    const comp = computeSplitComponentsCents({
      fatMC,
      cmvMC,
      pctPixC,
      pctEletronicoC,
      pmrDias,
      pctInsumosCredC,
      prazoCompDias,
      aliqIvaPctC: aliqAplicadaC,
    });
    ibsBrutoC = comp.ibsBrutoC;
    ibsCredC = comp.ibsCredC;
    ibsLiqC = comp.ibsLiqC;
    perdaFloatC = comp.perdaFloatC;
    travaCredC = comp.travaCredC;
    impactoNcgC = comp.impactoNcgC;
    const dasCheioC = divHalfUpBigInt(fatMC * dasPctC, 10000n);
    const dasResidualC = mulScaledHalfUp(
      dasCheioC,
      fase === "vigente_2027_2028" ? "0.84" : "0.50",
    );
    tributoTotalC = dasResidualC + ibsLiqC;
  } else if (regime === "me_simples_unificado") {
    tributoTotalC = divHalfUpBigInt(fatMC * dasPctC, 10000n);
  } else {
    const smC = toCents(params.salario_minimo.valor);
    const dasInssMeiC = mulScaledHalfUp(smC, params.mei.inss_aliquota_geral);
    const tributoAdicMeiC =
      pmeDias > 0 ? toCents(params.mei.icms_fixo) : toCents(params.mei.iss_fixo);
    tributoTotalC = dasInssMeiC + tributoAdicMeiC;
  }

  const ncgAposC = ncgAntesC + impactoNcgC;
  const geracaoLiqMesC = fatMC - cmvMC - despFixasC - tributoTotalC;

  const credM1C = ibsCredC > travaCredC ? ibsCredC - travaCredC : 0n;
  const pressaoM1C = impactoNcgC;
  const saldo1C = caixaInitC + geracaoLiqMesC - pressaoM1C;
  const saldo2C = saldo1C + geracaoLiqMesC;
  const saldo3C = saldo2C + geracaoLiqMesC;

  const projecao = [
    {
      mes_numero: 1,
      rotulo: "Mes 1 (Virada Split)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(credM1C),
      pressao_caixa_transicao_mes: centsToFixed(pressaoM1C),
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo1C),
    },
    {
      mes_numero: 2,
      rotulo: "Mes 2 (Estabilizacao)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(ibsCredC),
      pressao_caixa_transicao_mes: "0.00",
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo2C),
    },
    {
      mes_numero: 3,
      rotulo: "Mes 3 (Regime Continuo)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(ibsCredC),
      pressao_caixa_transicao_mes: "0.00",
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo3C),
    },
  ];

  let menorSaldoC = saldo1C;
  if (saldo2C < menorSaldoC) menorSaldoC = saldo2C;
  if (saldo3C < menorSaldoC) menorSaldoC = saldo3C;

  const reservaMinC = (ncgAposC > 0n ? ncgAposC : 0n) + despFixasC;
  const deficitGiroC = reservaMinC > caixaInitC ? reservaMinC - caixaInitC : 0n;
  const possuiDeficit = deficitGiroC > 0n || menorSaldoC < 0n;
  const sugerirCredito = possuiDeficit;
  const negMenorC = menorSaldoC < 0n ? -menorSaldoC : 0n;
  const valorCreditoSugC = possuiDeficit
    ? deficitGiroC > negMenorC
      ? deficitGiroC
      : negMenorC
    : 0n;

  const alertas = [];
  if (cicloFinanceiro > 0) {
    alertas.push(
      `CICLO FINANCEIRO DE ${cicloFinanceiro} DIAS: sua empresa financia clientes e ` +
        `estoques por ${cicloFinanceiro} dias antes de receber, exigindo NCG classica de ` +
        `${formatBrlFromCents(ncgAntesC)}.`,
    );
  } else {
    alertas.push(
      `CICLO FINANCEIRO NEGATIVO (${cicloFinanceiro} dias): fornecedores financiam a ` +
        `operacao antes do vencimento, gerando folga classica de ${formatBrlFromCents(ncgAntesC)}.`,
    );
  }

  if (regime === "me_simples_hibrido") {
    alertas.push(
      `IMPACTO SPLIT PAYMENT (LC 214/2025 arts. 31-35): a retencao automatica de ` +
        `IBS/CBS na liquidacao eletronica (${centsToFixed(pctEletronicoC)}%) reduz o float tributario ` +
        `(${formatBrlFromCents(perdaFloatC)}) e trava creditos por ${prazoCompDias}d ` +
        `(${formatBrlFromCents(travaCredC)}), elevando a NCG em ${formatBrlFromCents(impactoNcgC)}.`,
    );
  } else {
    alertas.push(
      `SEM RETENCAO DIRETA DE SPLIT NO REGIME ATUAL: no MEI e no Simples Unificado, a ` +
        `guia continua no DAS mensal; caso migre para o regime hibrido nesta fase, o aperto ` +
        `adicional de capital de giro estimado seria de ${formatBrlFromCents(impactoHibridoRefC)}.`,
    );
  }

  if (geracaoLiqMesC < 0n) {
    alertas.push(
      `QUEIMA OPERACIONAL MENSAL: receita menos CMV, despesas fixas e tributos resulta ` +
        `em ${formatBrlFromCents(geracaoLiqMesC)}/mes. Revise precos e margem bruta na Ferramenta 5 ` +
        "ou Ferramenta 21.",
    );
  }

  if (possuiDeficit) {
    alertas.push(
      `DEFICIT / APERTO DE CAPITAL DE GIRO: falta ${formatBrlFromCents(valorCreditoSugC)} entre ` +
        "caixa disponivel, transicao do Split e reserva recomendada. Avalie linhas oficiais " +
        "(ProCred 360 / Pronampe) na Ferramenta 13.",
    );
  }

  if (params.meta.provisional) {
    alertas.push(
      `Tabela ${params.meta.version} [PROVISORIO]: aliquota de referencia IBS/CBS e ` +
        "cronograma de transicao seguem LC 214/2025 e aguardam regulamentacao operacional.",
    );
  }

  const prazos = [
    {
      descricao: "Prazo medio de recebimento das vendas (PMR)",
      prazo_quantidade: Math.max(1, pmrDias),
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Fluxo comercial (Pix, cartao parcelado e boleto)",
    },
    {
      descricao: "Janela de compensacao / ressarcimento de creditos no Split Payment",
      prazo_quantidade: Math.max(1, prazoCompDias),
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "LC no 214/2025 arts. 31-35 e 39 (Split Payment e ressarcimento)",
    },
    {
      descricao: "Transicao integral do Split Payment e extincao gradual de ICMS/ISS",
      prazo_quantidade: 6,
      unidade: "anos",
      data_limite: null,
      base_legal: "EC no 132/2023 e LC no 214/2025 (cronograma 2027-2033)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Gestao Financeira & Conciliacao Bancaria",
      acao:
        `Manter reserva minima de ${formatBrlFromCents(reservaMinC)} em liquidez diaria e ` +
        "renegociar PMP com fornecedores ou antecipacao apenas abaixo do custo da " +
        "Ferramenta 13.",
      documentos_sugeridos: [
        "Demonstrativo de ciclo financeiro (PME, PMR e PMP)",
        "Relatorio de taxas de maquininha, Pix e boletos",
      ],
      url_oficial: CG_URL_REFORMA_RFB,
    },
    {
      ordem: 2,
      canal: "PGDAS-D / Emissor Fiscal & Credito Oficial",
      acao:
        "Exigir NFS-e/NF-e com destaque correto dos creditos de insumos de " +
        "fornecedores e comparar ProCred 360 vs. Pronampe se houver deficit.",
      documentos_sugeridos: [
        "XMLs de compras de fornecedores com direito a credito IBS/CBS",
        "Extrato de faturamento PGDAS-D (12 meses) para e-CAC / ProCred 360",
      ],
      url_oficial: CG_URL_PORTAL_SIMPLES,
    },
  ];

  const fundamento = [
    {
      norma: "LC no 214/2025 arts. 31 a 35 e art. 47",
      dispositivo: "Split Payment na liquidacao financeira de IBS e CBS",
      url_oficial: CG_URL_LC214,
      resumo:
        "Determina a segregacao e retencao automatica da parcela de IBS/CBS " +
        "pelas instituicoes de pagamento (Pix, cartoes e boletos) no ato da liquidacao.",
    },
    {
      norma: "EC no 132/2023 e Resolucao CGSN no 190/2026",
      dispositivo: "Opcao hibrida semestral fora do DAS vs. Simples Unificado",
      url_oficial: CG_URL_REFORMA_RFB,
      resumo:
        "Regula a convivencia entre recolhimento unificado no DAS e apuracao " +
        "regular de IBS/CBS sujeita a Split Payment e aproveitamento de creditos.",
    },
    {
      norma: "Lei no 14.995/2024 e Lei no 13.999/2020",
      dispositivo: "ProCred 360 (MEI/ME ate R$ 360 mil) e Pronampe",
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
      resumo:
        "Linhas oficiais de credito com garantia publica e juros limitados para " +
        "recomposicao de capital de giro quando o ciclo ou Split gera deficit.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_tributario: regime,
    fase_reforma: fase,
    faturamento_mensal: centsToFixed(fatMC),
    cmv_mensal: centsToFixed(cmvMC),
    despesas_fixas_mensais: centsToFixed(despFixasC),
    pct_meios_eletronicos_split: centsToFixed(pctEletronicoC),
    pct_vendas_dinheiro_fora_split: centsToFixed(pctDinheiroC),
    ciclo_operacional_dias: cicloOperacional,
    ciclo_financeiro_dias: cicloFinanceiro,
    contas_a_receber_estimadas: centsToFixed(contasReceberC),
    estoques_estimados: centsToFixed(estoquesC),
    fornecedores_a_pagar_estimados: centsToFixed(fornecedoresC),
    ncg_antes_split: centsToFixed(ncgAntesC),
    aliquota_ibs_cbs_aplicada_pct: centsToFixed(aliqAplicadaC),
    ibs_cbs_bruto_retido_mensal: centsToFixed(ibsBrutoC),
    ibs_cbs_credito_fornecedores_mensal: centsToFixed(ibsCredC),
    ibs_cbs_liquido_mensal: centsToFixed(ibsLiqC),
    tributo_mensal_total_estimado: centsToFixed(tributoTotalC),
    perda_float_tributario_ncg: centsToFixed(perdaFloatC),
    trava_credito_fornecedores_ncg: centsToFixed(travaCredC),
    impacto_split_na_ncg: centsToFixed(impactoNcgC),
    ncg_apos_split: centsToFixed(ncgAposC),
    impacto_split_se_hibrido_referencia: centsToFixed(impactoHibridoRefC),
    reserva_minima_recomendada: centsToFixed(reservaMinC),
    caixa_atual_disponivel: centsToFixed(caixaInitC),
    deficit_capital_giro: centsToFixed(deficitGiroC),
    menor_saldo_caixa_transicao: centsToFixed(menorSaldoC),
    possui_deficit_caixa: possuiDeficit,
    sugerir_credito_oficial_tool13: sugerirCredito,
    valor_credito_sugerido_tool13: centsToFixed(valorCreditoSugC),
    projecao_transicao_3m: projecao,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const XML_MONO_NCM_PREFIXES = new Set([
  "2201",
  "2202",
  "2203",
  "2710",
  "3003",
  "3004",
  "3005",
  "3006",
  "3303",
  "3304",
  "3305",
  "3307",
  "3401",
  "4011",
  "4013",
  "8407",
  "8408",
  "8409",
  "8507",
  "8511",
  "8708",
]);
const XML_ST_CFOPS = new Set(["5401", "5403", "5404", "5405", "6401", "6403", "6404"]);
const XML_NORMAL_CFOPS = new Set(["5101", "5102", "5103", "6101", "6102"]);
const XML_MEI_VEDADO_CSOSNS = new Set(["101", "201", "202", "203"]);
const XML_ST_CSOSNS = new Set(["201", "202", "203", "500"]);
const XML_ST_CSTS = new Set(["10", "30", "60", "70"]);

const XML_REGIME_LABELS = {
  mei_das_fixo: "MEI (SIMEI - DAS Fixo)",
  me_simples_unificado: "ME Simples Nacional (DAS Unificado)",
  me_simples_hibrido: "ME Simples Hibrido (IBS/CBS por fora)",
  regime_normal: "Regime Normal (Lucro Presumido / Real)",
};

function cleanOptionalCode(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s !== "" ? s : null;
}

export function evaluateValidadorXml(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);

  const validTipos = ["nfe", "nfce", "nfse_nacional"];
  const tipoDoc = validTipos.includes(rawInput?.tipo_documento) ? rawInput.tipo_documento : "nfe";
  const validRegimes = [
    "mei_das_fixo",
    "me_simples_unificado",
    "me_simples_hibrido",
    "regime_normal",
  ];
  const regimeEmitente = validRegimes.includes(rawInput?.regime_emitente)
    ? rawInput.regime_emitente
    : "mei_das_fixo";
  const validDest = ["pf_consumidor", "pj_b2b", "orgao_publico", "exterior"];
  const tipoDestinatario = validDest.includes(rawInput?.tipo_destinatario)
    ? rawInput.tipo_destinatario
    : "pj_b2b";

  const anoComp = clampInt(rawInput?.ano_competencia, 2027, 2025, 2033);
  const hasCrtKey =
    rawInput !== null &&
    rawInput !== undefined &&
    Object.prototype.hasOwnProperty.call(rawInput, "crt_informado");
  let crtInformado = 4;
  if (hasCrtKey) {
    crtInformado =
      rawInput.crt_informado === null ||
      rawInput.crt_informado === undefined ||
      rawInput.crt_informado === ""
        ? null
        : clampInt(rawInput.crt_informado, 4, 1, 4);
  }

  const opSimpNac =
    rawInput?.op_simp_nac === null ||
    rawInput?.op_simp_nac === undefined ||
    rawInput?.op_simp_nac === ""
      ? null
      : clampInt(rawInput.op_simp_nac, 2, 1, 3);

  const cTribNac = cleanOptionalCode(rawInput?.c_trib_nac);
  const nbs = cleanOptionalCode(rawInput?.nbs);
  const issRetido = Boolean(rawInput?.iss_retido);
  const exportacao = Boolean(rawInput?.exportacao_servico);
  const possuiBlocoIbs = Boolean(rawInput?.possui_bloco_ibs_cbs);
  const cstIbs = cleanOptionalCode(rawInput?.cst_ibs_cbs);
  const cclassTrib = cleanOptionalCode(rawInput?.cclass_trib);

  let itensList;
  if (rawInput && Array.isArray(rawInput.itens)) {
    itensList = rawInput.itens.slice(0, 50).map((it) => {
      const hasCsosn = it && Object.prototype.hasOwnProperty.call(it, "csosn");
      const hasCstIcms = it && Object.prototype.hasOwnProperty.call(it, "cst_icms");
      const hasCstPis = it && Object.prototype.hasOwnProperty.call(it, "cst_pis_cofins");
      return {
        numero_item: it?.numero_item === undefined ? 1 : clampInt(it.numero_item, 1, 1, 990),
        ncm: it?.ncm === undefined ? "61091000" : String(it.ncm ?? "").trim(),
        cfop: it?.cfop === undefined ? "5102" : String(it.cfop ?? "5102").trim(),
        csosn: hasCsosn ? cleanOptionalCode(it.csosn) : "102",
        cst_icms: hasCstIcms ? cleanOptionalCode(it.cst_icms) : null,
        cst_pis_cofins: hasCstPis ? cleanOptionalCode(it.cst_pis_cofins) : "49",
        valor_item_c:
          it?.valor_item === undefined
            ? toCents("1000.00")
            : normalizeNonNegCents(it.valor_item, "0.00"),
        possui_icms_st: Boolean(it?.possui_icms_st),
        possui_grupo_ibs_cbs: Boolean(it?.possui_grupo_ibs_cbs),
      };
    });
  } else {
    itensList = [
      {
        numero_item: 1,
        ncm: "61091000",
        cfop: "5102",
        csosn: "102",
        cst_icms: null,
        cst_pis_cofins: "49",
        valor_item_c: toCents("1000.00"),
        possui_icms_st: false,
        possui_grupo_ibs_cbs: false,
      },
    ];
  }

  const itensAtivos = tipoDoc === "nfe" || tipoDoc === "nfce" ? itensList : [];
  const somaItensC = itensAtivos.reduce((acc, it) => acc + it.valor_item_c, 0n);
  const hasExplicitValor =
    rawInput?.valor_total_documento !== undefined &&
    rawInput?.valor_total_documento !== null &&
    rawInput?.valor_total_documento !== "";
  const valorDocC = hasExplicitValor
    ? normalizeNonNegCents(rawInput.valor_total_documento, "0.00")
    : somaItensC;

  const diags = [];
  const pushDiag = ({
    codigo,
    categoria,
    severidade,
    item_referencia = null,
    titulo,
    detalhe,
    recomendacao,
    base_legal,
  }) => {
    diags.push({
      codigo,
      categoria,
      severidade,
      item_referencia,
      titulo,
      detalhe,
      recomendacao,
      base_legal,
    });
  };

  // 1) Consistencia de regime / CRT / opSimpNac
  if (tipoDoc === "nfe" || tipoDoc === "nfce") {
    if (regimeEmitente === "mei_das_fixo") {
      if (crtInformado === null) {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> ausente no XML NF-e/NFC-e",
          detalhe:
            "Nao foi encontrado <CRT> no bloco <emit>. Desde a NT 2024.001, " +
            "emitente MEI deve informar CRT = 4.",
          recomendacao: "Preencher <CRT>4</CRT> no cadastro fiscal do emissor.",
          base_legal: "Ajuste SINIEF 03/2024 e NT NF-e 2024.001",
        });
      } else if (crtInformado !== 4) {
        pushDiag({
          codigo: "CRT_MEI_DEVE_SER_4",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `MEI informou CRT = ${crtInformado} (esperado CRT = 4)`,
          detalhe:
            `Documento de emitente MEI com CRT=${crtInformado}. ` +
            "A SEFAZ exige CRT=4 especifico para MEI (SIMEI), evitando " +
            "rejeicoes e classificacao incorreta como Simples Nacional ME.",
          recomendacao: "Alterar o Codigo de Regime Tributario no emissor para CRT = 4 (MEI).",
          base_legal: "NT NF-e 2024.001 e Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_MEI_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 4 compativel com emitente MEI",
          detalhe: "Emitente identificado corretamente como MEI (CRT = 4).",
          recomendacao: "Manter CRT = 4 enquanto enquadrado no SIMEI.",
          base_legal: "NT NF-e 2024.001",
        });
      }
    } else if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
      if (crtInformado === 4) {
        pushDiag({
          codigo: "CRT_4_EXCLUSIVO_MEI",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "ME do Simples Nacional usou CRT = 4 (exclusivo MEI)",
          detalhe:
            "CRT = 4 e exclusivo para MEI. Microempresa optante pelo Simples " +
            "Nacional deve emitir com CRT = 1 (ou CRT = 2 se acima do sublimite).",
          recomendacao: "Corrigir para CRT = 1 no emissor apos desenquadramento do MEI.",
          base_legal: "NT NF-e 2024.001 e LC 123/2006",
        });
      } else if (crtInformado === 3) {
        pushDiag({
          codigo: "CRT_3_INCOMPATIVEL_SIMPLES",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "CRT = 3 (Regime Normal) em emitente do Simples Nacional",
          detalhe:
            "Emitente informado como ME do Simples Nacional esta com CRT = 3 " +
            "(Lucro Presumido/Real), gerando destaque/CST incompativel.",
          recomendacao: "Ajustar para CRT = 1 (Simples Nacional) antes da transmissao.",
          base_legal: "Ajuste SINIEF 07/2005 e Res. CGSN 140/2018",
        });
      } else if (crtInformado === 2) {
        pushDiag({
          codigo: "CRT_2_EXCEDE_SUBLIMITE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "CRT = 2 (Simples com excesso de sublimite R$ 3,6M)",
          detalhe:
            "CRT = 2 indica recolhimento de ICMS fora do DAS por estouro do " +
            "sublimite estadual (R$ 3,6 milhoes).",
          recomendacao: "Confirmar RBT12 para validar se nao houve retorno ao CRT = 1.",
          base_legal: "LC 123/2006 art. 19 e art. 20",
        });
      } else if (crtInformado === 1) {
        pushDiag({
          codigo: "CRT_SIMPLES_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 1 coerente com ME optante pelo Simples Nacional",
          detalhe: "Codigo de Regime Tributario 1 valido para Simples Nacional.",
          recomendacao: "Manter CRT = 1 abaixo do sublimite estadual de R$ 3,6M.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> nao localizada no XML",
          detalhe: "Esperado CRT = 1 para ME optante pelo Simples Nacional.",
          recomendacao: "Informar <CRT>1</CRT> no grupo <emit>.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }
    } else {
      if (crtInformado === 1 || crtInformado === 4) {
        pushDiag({
          codigo: "CRT_SIMPLES_EM_REGIME_NORMAL",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `CRT = ${crtInformado} incompativel com Regime Normal`,
          detalhe:
            "Empresas fora do Simples Nacional (Presumido/Real) devem informar CRT = 3.",
          recomendacao: "Alterar <CRT> para 3 no cadastro fiscal.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (crtInformado === 3) {
        pushDiag({
          codigo: "CRT_NORMAL_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 3 coerente com Regime Normal",
          detalhe: "Emitente identificado corretamente em Regime Normal (CRT = 3).",
          recomendacao: "Manter CST de ICMS/PIS/COFINS do Regime Normal.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> ausente ou divergente para Regime Normal",
          detalhe: "Esperado <CRT>3</CRT> para Lucro Presumido ou Real.",
          recomendacao: "Confirmar <CRT>3</CRT> no arquivo XML.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }
    }
  } else {
    if (regimeEmitente === "mei_das_fixo") {
      if (opSimpNac !== null && opSimpNac !== 2) {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_MEI",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `NFS-e MEI informou opSimpNac = ${opSimpNac} (esperado 2 = SIMEI)`,
          detalhe:
            "No layout do Padrao Nacional da NFS-e/DPS, opSimpNac = 2 " +
            "identifica o optante pelo SIMEI (MEI), enquanto 3 e ME/EPP.",
          recomendacao: "Ajustar <opSimpNac>2</opSimpNac> no grupo <regTrib> da DPS.",
          base_legal: "Layout Padrao Nacional NFS-e (CGNFS-e / LC 214/2025)",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento NFS-e compativel com MEI (opSimpNac = 2)",
          detalhe: "Indicador de optante SIMEI consistente na NFS-e Nacional.",
          recomendacao: "Confirmar parametrizacao SIMEI no Emissor Nacional gov.br.",
          base_legal: "Res. CGSN 140/2018 e CGSN 195/2026",
        });
      }
    } else if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
      if (opSimpNac === 2) {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_ME",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "ME informou opSimpNac = 2 (exclusivo MEI)",
          detalhe:
            "Microempresa fora do SIMEI deve declarar opSimpNac = 3 " +
            "(Optante ME/EPP) na NFS-e Padrao Nacional.",
          recomendacao: "Atualizar cadastro da DPS para opSimpNac = 3.",
          base_legal: "Layout Padrao Nacional NFS-e (CGNFS-e)",
        });
      } else if (opSimpNac === 1) {
        pushDiag({
          codigo: "NFSE_NAO_OPTANTE_SIMPLES",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "opSimpNac = 1 (Nao Optante) em NFS-e do Simples Nacional",
          detalhe: "Microempresa optante pelo Simples deve preencher opSimpNac = 3.",
          recomendacao: "Corrigir <opSimpNac>3</opSimpNac> antes de transmitir a DPS.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento opSimpNac compativel com ME Simples Nacional",
          detalhe: "Grupo <regTrib> alinhado a Microempresa no Simples Nacional.",
          recomendacao: "Manter opSimpNac = 3 nas emissoes municipais/nacionais.",
          base_legal: "Res. CGSN 140/2018 e 190/2026",
        });
      }
    } else {
      if (opSimpNac === 2 || opSimpNac === 3) {
        pushDiag({
          codigo: "NFSE_REGIME_NORMAL_OP_ERRADO",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `Empresa Regime Normal informou opSimpNac = ${opSimpNac}`,
          detalhe: "Emitente fora do Simples deve usar opSimpNac = 1 (Nao Optante).",
          recomendacao: "Alterar <opSimpNac>1</opSimpNac> na DPS.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento NFS-e compativel com Regime Normal",
          detalhe: "Indicador nao optante alinhado ao Regime Normal.",
          recomendacao: "Verificar retencoes de PIS/COFINS/CSLL/ISS conforme tomador.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      }
    }
  }

  let recMonoPuroC = 0n;
  let recStPuroC = 0n;
  let recAmbosC = 0n;
  let recIssRetidoC = 0n;
  let alertaBitributacao = false;

  // 2) NF-e / NFC-e item-level rules: CSOSN x CFOP + Monofasicos / ICMS-ST
  if (tipoDoc === "nfe" || tipoDoc === "nfce") {
    if (itensAtivos.length === 0) {
      pushDiag({
        codigo: "NFE_SEM_ITENS",
        categoria: "csosn_cfop",
        severidade: "alerta",
        titulo: "Nenhum item <det> informado para auditoria CFOP/CSOSN",
        detalhe:
          "Adicione ao menos 1 item (NCM, CFOP, CSOSN e CST PIS/COFINS) " +
          "ou carregue o XML NF-e/NFC-e completo localmente.",
        recomendacao: "Informar itens <det> para auditar bitributacao e rejeicoes.",
        base_legal: "Ajuste SINIEF 07/2005",
      });
    }
    for (const item of itensAtivos) {
      const itemValC = item.valor_item_c;
      const itemValBrl = formatBrlFromCents(itemValC);
      let itemHasCsosnIssue = false;

      if (regimeEmitente === "mei_das_fixo" && item.csosn && XML_MEI_VEDADO_CSOSNS.has(item.csosn)) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_CREDITO_VEDADO_MEI",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN ${item.csosn} vedado ao MEI (CRT=4)`,
          detalhe:
            `MEI (CRT=4) nao transfere credito de ICMS nem usa CSOSN ` +
            `${item.csosn} (permissao de credito/ST substituto).`,
          recomendacao: "Substituir por CSOSN 102 (tributado sem credito) ou 500 (ST).",
          base_legal: "NT NF-e 2024.001 e Res. CGSN 140/2018",
        });
      } else if (
        (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") &&
        item.csosn === null &&
        item.cst_icms !== null
      ) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CST_EM_VEZ_DE_CSOSN",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CST ${item.cst_icms} usado no Simples`,
          detalhe:
            "Empresas do Simples Nacional devem utilizar CSOSN (3 digitos) " +
            "e nao CST (2 digitos) de Regime Normal.",
          recomendacao: "Converter CST de ICMS para o CSOSN equivalente (101/102/500).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (
        regimeEmitente === "regime_normal" &&
        item.csosn !== null &&
        item.cst_icms === null
      ) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_EM_REGIME_NORMAL",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN ${item.csosn} em Regime Normal (CRT=3)`,
          detalhe: "Regime Normal (Presumido/Real) exige CST de 2 digitos.",
          recomendacao: "Substituir CSOSN por CST de ICMS (00, 10, 20, 40, 60 etc.).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (item.csosn === "900") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_900_GENERICO",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "alerta",
          titulo: `Item ${item.numero_item}: CSOSN 900 (Outros) em uso`,
          detalhe:
            "CSOSN 900 e generico e frequentemente bloqueia identificacao " +
            "automatica de ICMS-ST ou gera alertas em malhas estaduais.",
          recomendacao: "Prefira 102 (venda normal) ou 500 (mercadoria ja com ST).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      if (XML_ST_CFOPS.has(item.cfop) && (item.csosn === "101" || item.csosn === "102")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_ST_COM_CSOSN_TRIBUTADO",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo:
            `Item ${item.numero_item}: CFOP ${item.cfop} (ST) com ` +
            `CSOSN ${item.csosn} (tributado normal)`,
          detalhe:
            `Conflito critico: CFOP ${item.cfop} indica Substituicao Tributaria, ` +
            `mas CSOSN ${item.csosn} marca tributacao integral de ICMS no DAS.`,
          recomendacao:
            "Se ja houve retencao anterior de ST, corrigir CSOSN para 500. " +
            "Se nao ha ST, corrigir CFOP para 5102.",
          base_legal: "Ajuste SINIEF 07/2005 e LC 123/2006 art. 18 § 4o-A",
        });
      } else if (XML_NORMAL_CFOPS.has(item.cfop) && item.csosn === "500") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_NORMAL_COM_CSOSN_500",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CFOP ${item.cfop} (sem ST) com CSOSN 500 (ST)`,
          detalhe:
            "CSOSN 500 exige operacao de contribuinte substituido " +
            "(CFOP 5405 na revenda interna com ST).",
          recomendacao:
            "Corrigir CFOP para 5405 se a mercadoria possui ICMS-ST anterior, " +
            "ou alterar CSOSN para 102 se nao houver ST.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      if (tipoDoc === "nfce" && item.cfop.startsWith("6")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "NFCE_CFOP_INTERESTADUAL",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: NFC-e (mod=65) com CFOP interestadual ${item.cfop}`,
          detalhe: "NFC-e e restrita a operacao presencial/interna no estado (CFOP 5xxx).",
          recomendacao: "Emitir NF-e modelo 55 para operacoes interestaduais (6xxx).",
          base_legal: "Ajuste SINIEF 19/2016 (NFC-e)",
        });
      }

      if (item.cfop.startsWith("6") && item.csosn === "101" && tipoDestinatario === "pf_consumidor") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_101_INTERESTADUAL_NAO_CONTRIB",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN 101 para consumidor PF nao contribuinte`,
          detalhe:
            "CSOSN 101 permite aproveitamento de credito por destinatario PJ " +
            "contribuinte do ICMS; consumidor PF nao aproveita credito.",
          recomendacao: "Alterar CSOSN 101 para CSOSN 102 em vendas a PF.",
          base_legal: "Ajuste SINIEF 07/2005 e EC 87/2015",
        });
      }

      if (item.cfop.startsWith("7") && (item.csosn === "101" || item.csosn === "102")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_EXPORTACAO_CSOSN",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "alerta",
          titulo: `Item ${item.numero_item}: CFOP de exportacao ${item.cfop} com CSOSN ${item.csosn}`,
          detalhe:
            "Operacoes de exportacao tem imunidade constitucional; normalmente " +
            "utilizam CSOSN 300 (imune) ou 400 (nao tributada).",
          recomendacao: "Verificar uso de CSOSN 300 e segregar receita no PGDAS-D.",
          base_legal: "CF art. 155 § 2o X 'a' e LC 123 art. 18 § 14",
        });
      }

      if (!itemHasCsosnIssue) {
        const codTrib = item.csosn !== null ? item.csosn : item.cst_icms || "--";
        pushDiag({
          codigo: "CSOSN_CFOP_ITEM_OK",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "ok",
          titulo: `Item ${item.numero_item}: CFOP ${item.cfop} e codigo ${codTrib} OK`,
          detalhe: "Combinacao CFOP x CSOSN/CST consistente com o regime.",
          recomendacao: "Sem ajustes de CFOP/CSOSN necessarios para este item.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      const isMono = item.ncm.length >= 4 && XML_MONO_NCM_PREFIXES.has(item.ncm.slice(0, 4));
      const isSt = Boolean(
        item.possui_icms_st ||
          (item.csosn && XML_ST_CSOSNS.has(item.csosn)) ||
          (item.cst_icms && XML_ST_CSTS.has(item.cst_icms)) ||
          XML_ST_CFOPS.has(item.cfop),
      );

      if (isMono && isSt) {
        recAmbosC += itemValC;
      } else if (isMono) {
        recMonoPuroC += itemValC;
      } else if (isSt) {
        recStPuroC += itemValC;
      }

      if (isMono && item.cst_pis_cofins !== "04" && item.cst_pis_cofins !== "06") {
        const cstTxt = item.cst_pis_cofins || "ausente";
        const isMeOrNorm = regimeEmitente !== "mei_das_fixo";
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
        }
        pushDiag({
          codigo: isMeOrNorm ? "MONO_CST_TRIBUTADO_INTEGRAL" : "MONO_CST_ATUALIZAR_REVENDA",
          categoria: "bitributacao_st_mono",
          item_referencia: item.numero_item,
          severidade: isMeOrNorm ? "erro" : "alerta",
          titulo: `Item ${item.numero_item}: NCM monofasico ${item.ncm} com CST PIS/COFINS '${cstTxt}'`,
          detalhe:
            `NCM ${item.ncm} pertence a grupo de tributacao monofasica de ` +
            `PIS/COFINS (CST esperado 04 ou 06 na revenda). Valor ${itemValBrl} ` +
            "em risco de bitributacao caso nao seja segregado no PGDAS-D.",
          recomendacao:
            "Ajustar CST PIS/COFINS para 04 na revenda e segregar na Ferramenta 16 " +
            "(PGDAS-D / recuperacao 5 anos).",
          base_legal: "LC 123/2006 art. 18 § 4o-A I e Lei 10.147/2000",
        });
      } else if (isMono) {
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
          pushDiag({
            codigo: "MONO_SEGREGAR_PGDAS",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "alerta",
            titulo: `Item ${item.numero_item}: Receita monofasica (${itemValBrl}) — segregar no PGDAS-D`,
            detalhe:
              `NCM ${item.ncm} com CST PIS/COFINS ${item.cst_pis_cofins} OK no ` +
              "XML. Na apuracao mensal do Simples, segregue esta receita para " +
              "nao pagar PIS/COFINS em duplicidade no DAS.",
            recomendacao: "Simular economia e 60 meses retroativos na Ferramenta 16.",
            base_legal: "LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25-A",
          });
        } else {
          pushDiag({
            codigo: "MONO_CST_OK",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "ok",
            titulo: `Item ${item.numero_item}: Monofasico com CST ${item.cst_pis_cofins}`,
            detalhe: `NCM monofasico ${item.ncm} marcado com CST aliquota zero.`,
            recomendacao: "Guardar XML caso migre futuramente para ME (PGDAS-D).",
            base_legal: "Lei 10.147/2000 e Lei 10.485/2002",
          });
        }
      }

      if (isSt) {
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
          pushDiag({
            codigo: "ICMS_ST_SEGREGAR_PGDAS",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "alerta",
            titulo: `Item ${item.numero_item}: ICMS-ST detectado (${itemValBrl}) — segregar ICMS no PGDAS-D`,
            detalhe:
              `CSOSN ${item.csosn || "--"} / CFOP ${item.cfop} indica ICMS-ST ` +
              "retido anteriormente. Exclua a fracao de ICMS no PGDAS-D.",
            recomendacao: "Lancar valor na coluna ICMS-ST da Ferramenta 16.",
            base_legal: "LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25",
          });
        } else {
          pushDiag({
            codigo: "ICMS_ST_IDENTIFICADO_OK",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "ok",
            titulo: `Item ${item.numero_item}: Indicador ICMS-ST coerente`,
            detalhe: `Operacao identificada com ICMS-ST (${itemValBrl}).`,
            recomendacao: "Manter XMLs de compra com ST para conferencia fiscal.",
            base_legal: "LC 123/2006 art. 13 § 1o XIII 'a'",
          });
        }
      }
    }
  }

  // 3) NFS-e Padrao Nacional
  if (tipoDoc === "nfse_nacional") {
    if (!cTribNac) {
      pushDiag({
        codigo: "NFSE_CTRIBNAC_AUSENTE",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "Codigo cTribNac (6 digitos) ausente na NFS-e Nacional",
        detalhe:
          "O Padrao Nacional da NFS-e exige codigo cTribNac de 6 digitos " +
          "(correspondente a Lista de Servicos da LC 116/2003).",
        recomendacao: "Preencher <cTribNac> conforme atividade no Emissor Nacional.",
        base_legal: "LC 116/2003 e Res. CGSN 195/2026 / Padrao Nacional NFS-e",
      });
    } else {
      pushDiag({
        codigo: "NFSE_CTRIBNAC_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `Codigo cTribNac ${cTribNac} presente`,
        detalhe: "Codigo nacional de tributacao preenchido com 6 digitos.",
        recomendacao: "Confirmar correspondencia com o CNAE autorizado.",
        base_legal: "Layout Padrao Nacional NFS-e",
      });
    }

    if (!nbs) {
      pushDiag({
        codigo: "NFSE_NBS_AUSENTE",
        categoria: "iss_nfse",
        severidade: "alerta",
        titulo: "Codigo cNBS (9 digitos) ausente na NFS-e",
        detalhe:
          "A Nomenclatura Brasileira de Servicos (cNBS) integra a correlacao " +
          "do Padrao Nacional com IBS/CBS (NT SE/CGNFS-e) e exportacoes.",
        recomendacao: "Informar <cNBS> compativel com o <cTribNac> informado.",
        base_legal: "LC 214/2025 e Nota Tecnica SE/CGNFS-e",
      });
    } else {
      pushDiag({
        codigo: "NFSE_NBS_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `Codigo cNBS ${nbs} preenchido`,
        detalhe: "Correlacao NBS de 9 digitos presente na DPS/NFS-e.",
        recomendacao: "Manter cNBS alinhado ao cTribNac.",
        base_legal: "Nota Tecnica SE/CGNFS-e",
      });
    }

    if (issRetido && exportacao) {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_EXPORTACAO",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "ISS retido indevido em exportacao de servicos",
        detalhe:
          "Exportacao de servicos com resultado no exterior goza de nao " +
          "incidencia de ISS, vedando retencao na fonte.",
        recomendacao: "Alterar tpRetISSQN para 1 (nao retido) e tribISSQN = 3.",
        base_legal: "LC 116/2003 art. 2o I e LC 214/2025 art. 79",
      });
    } else if (issRetido && regimeEmitente === "mei_das_fixo") {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_INDEVIDO_MEI",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "MEI com ISS retido pelo tomador (vedado pela Res. CGSN 140)",
        detalhe:
          "A NFS-e marca retencao de ISS (tpRetISSQN=2/3), porem o MEI recolhe " +
          "ISS em valor fixo no DAS-MEI. Retencao gera desconto indevido na fatura.",
        recomendacao: "Substituir/cancelar a NFS-e corrigindo tpRetISSQN = 1 (nao retido).",
        base_legal: "Res. CGSN 140/2018 art. 103 § 4o II e art. 94",
      });
    } else if (
      issRetido &&
      (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido")
    ) {
      recIssRetidoC = valorDocC;
      alertaBitributacao = true;
      pushDiag({
        codigo: "ISS_RETIDO_SEGREGACAO_PGDAS",
        categoria: "iss_nfse",
        severidade: "alerta",
        titulo: `ISS retido na fonte (${formatBrlFromCents(valorDocC)}) — segregar no PGDAS-D`,
        detalhe:
          "Confirmar se o servico se enquadra nas excecoes do art. 3o da LC 116 " +
          "e segregar a receita com ISS retido no PGDAS-D (Ferramenta 16).",
        recomendacao: "Evite pagar ISS duas vezes informando retencao na Ferramenta 16.",
        base_legal: "LC 123/2006 art. 18 § 4o IV e LC 116/2003 art. 3o",
      });
    } else if (issRetido) {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_NORMAL_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `ISS retido sinalizado (${formatBrlFromCents(valorDocC)})`,
        detalhe: "Retencao marcada para tomador em Regime Normal.",
        recomendacao: "Conciliar recolhimento de ISS retido na escrituracao municipal.",
        base_legal: "LC 116/2003 art. 6o",
      });
    }

    if (anoComp >= 2027 && regimeEmitente === "mei_das_fixo" && tipoDestinatario === "pf_consumidor") {
      pushDiag({
        codigo: "NFSE_MEI_PF_2027_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: "Emissao para Pessoa Fisica alinhada ao ciclo 2027 (CGSN 195)",
        detalhe:
          "NFS-e emitida para CPF/consumidor final no Padrao Nacional; conferir " +
          "na Ferramenta 5 eventuais dispensas/consolidacao mensal.",
        recomendacao: "Manter emissao no Portal Nacional quando exigivel.",
        base_legal: "Res. CGSN 195/2026 e CGSN 196/2026",
      });
    }
  }

  // 4) IBS / CBS 2026-2027 structural check
  const hasIbsCbs = Boolean(possuiBlocoIbs || itensAtivos.some((it) => it.possui_grupo_ibs_cbs));
  if (regimeEmitente === "regime_normal" || regimeEmitente === "me_simples_hibrido") {
    if (!hasIbsCbs) {
      const isErr = anoComp >= 2027 || regimeEmitente === "regime_normal";
      pushDiag({
        codigo: "IBS_CBS_BLOCO_AUSENTE",
        categoria: "ibs_cbs_2027",
        severidade: isErr ? "erro" : "alerta",
        titulo: `Grupo <IBSCBS> ausente no layout ${anoComp}`,
        detalhe:
          `Emitente (${XML_REGIME_LABELS[regimeEmitente]}) sem bloco ` +
          "<IBSCBS>/<IBSCBSTot> no XML. Emissor deve informar CST e cClassTrib " +
          "conforme NT da Reforma Tributaria.",
        recomendacao: "Atualizar versao/layout do emissor para preencher grupo IBSCBS.",
        base_legal: "NT NF-e 2025.002, NT CGNFS-e e LC 214/2025",
      });
    } else if (!cstIbs || !cclassTrib) {
      pushDiag({
        codigo: "IBS_CBS_CODIGOS_INCOMPLETOS",
        categoria: "ibs_cbs_2027",
        severidade: "erro",
        titulo: "Grupo <IBSCBS> presente com CST ou cClassTrib incompleto",
        detalhe:
          `CST=${cstIbs || "ausente"} / cClassTrib=${cclassTrib || "ausente"}. Ambos sao obrigatorios ` +
          "dentro do grupo <IBSCBS>.",
        recomendacao: "Preencher CST (3 digitos) e cClassTrib (6 digitos) no XML.",
        base_legal: "NT NF-e 2025.002 e LC 214/2025",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_ESTRUTURA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `Grupo <IBSCBS> completo (CST ${cstIbs} / cClassTrib ${cclassTrib})`,
        detalhe: "Tags estruturais de IBS/CBS presentes e padronizadas.",
        recomendacao: "Validar aliquotas aplicaveis ao cClassTrib na competencia.",
        base_legal: "NT NF-e 2025.002 e LC 214/2025",
      });
    }
  } else if (regimeEmitente === "me_simples_unificado") {
    if (!hasIbsCbs) {
      const isB2b = tipoDestinatario === "pj_b2b";
      pushDiag({
        codigo: isB2b ? "IBS_CBS_UNIFICADO_B2B" : "IBS_CBS_SIMPLES_DISPENSADO",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: isB2b
          ? "Simples Unificado sem grupo <IBSCBS> (avaliar impacto B2B)"
          : "Sem grupo <IBSCBS> (dispensa padrao Simples Unificado)",
        detalhe: isB2b
          ? "ME no Simples Unificado recolhe dentro do DAS, mas tomador PJ B2B " +
            "pode perder credito cheio; verifique se compensa Regime Hibrido na " +
            "Ferramenta 10 e exigencia tecnica da UF/municipio."
          : "ME no Simples Unificado permanece no DAS; confirmar se o layout " +
            "estadual/municipal exige tags informativas de nao tributacao IBS/CBS.",
        recomendacao: "Comparar DAS Unificado vs. Hibrido na Ferramenta 10.",
        base_legal: "LC 214/2025 art. 41 e Res. CGSN 190/2026",
      });
    } else if (!cstIbs || !cclassTrib) {
      pushDiag({
        codigo: "IBS_CBS_CODIGOS_INCOMPLETOS",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: "Grupo <IBSCBS> parcial (falta CST ou cClassTrib completo)",
        detalhe: `CST=${cstIbs || "ausente"} / cClassTrib=${cclassTrib || "ausente"}.`,
        recomendacao: "Completar CST (3 digitos) e cClassTrib (6 digitos).",
        base_legal: "NT NF-e 2025.002",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_ESTRUTURA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `Grupo <IBSCBS> presente (CST ${cstIbs} / cClassTrib ${cclassTrib})`,
        detalhe: "Bloco IBS/CBS informado no layout.",
        recomendacao: "Conferir enquadramento de credito B2B conforme Simples/Hibrido.",
        base_legal: "LC 214/2025 e Res. CGSN 190/2026",
      });
    }
  } else {
    if (hasIbsCbs) {
      pushDiag({
        codigo: "IBS_CBS_PRESENTE_EM_MEI",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: "Grupo <IBSCBS> detectado em documento de emitente MEI",
        detalhe:
          "O MEI nao recolhe IBS/CBS por fora do DAS fixo (LC 214 art. 26 § 1o). " +
          "Confirme que os codigos usados indicam nao incidencia/MEI sem destaque " +
          "indevido a pagar.",
        recomendacao: "Validar que nao ha valor de IBS/CBS somado/retido na fatura.",
        base_legal: "LC 214/2025 art. 26 § 1o e Res. CGSN 195/2026",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_MEI_DISPENSA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `MEI dispensado de destaque IBS/CBS em ${anoComp}`,
        detalhe:
          "Ausencia de tributacao IBS/CBS coerente com a isencao legal do MEI " +
          "prevista na Reforma Tributaria.",
        recomendacao: "Manter CRT = 4 (NF-e) ou opSimpNac = 2 (NFS-e).",
        base_legal: "LC 214/2025 art. 26 § 1o",
      });
    }
  }

  let totalErros = 0;
  let totalAlertas = 0;
  let totalOk = 0;
  for (const d of diags) {
    if (d.severidade === "erro") totalErros += 1;
    else if (d.severidade === "alerta") totalAlertas += 1;
    else totalOk += 1;
  }

  let statusGeral = "aprovado_sem_erros";
  if (totalErros > 0) statusGeral = "inconsistente_risco_rejeicao";
  else if (totalAlertas > 0) statusGeral = "atencao_pendencias";

  const somaSegC = recMonoPuroC + recStPuroC + recAmbosC + recIssRetidoC;
  const recNormalC = valorDocC > somaSegC ? valorDocC - somaSegC : 0n;

  const alertas = [];
  if (totalErros > 0) {
    alertas.push(
      `CRÍTICO: Detectado(s) ${totalErros} erro(s) estrutural(is) com risco de rejeicao ` +
        "SEFAZ/CGNFS-e ou glosa/desconto indevido.",
    );
  }
  if (alertaBitributacao) {
    alertas.push(
      `Atenção: ${formatBrlFromCents(somaSegC)} em receitas monofasicas, ICMS-ST ou ISS ` +
        "retido devem ser segregadas no PGDAS-D (Ferramenta 16) para evitar bitributacao.",
    );
  }
  alertas.push(
    "Auditoria 100% local e zero-PII: CNPJ/CPF, nomes, enderecos, chaves NF-e/NFS-e e " +
      "descricoes livres nao sao analisados nem armazenados.",
  );

  const prazos = [
    {
      descricao: "Prazo padrao para cancelamento de NF-e autorizada sem evento extemporaneo.",
      prazo_quantidade: 1,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Ajuste SINIEF nº 07/2005 (clausula 12a)",
    },
    {
      descricao:
        "Guarda obrigatoria dos arquivos XML originais autorizados (emissor e tomador).",
      prazo_quantidade: 5,
      unidade: "anos",
      data_limite: null,
      base_legal: "CTN art. 173 e Ajuste SINIEF nº 07/2005",
    },
    {
      descricao:
        "Janela para retificar PGDAS-D e pedir restituicao de monofasicos/ICMS-ST/ISS.",
      prazo_quantidade: 60,
      unidade: "meses",
      data_limite: null,
      base_legal: "CTN art. 168 e Res. CGSN nº 140/2018",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Emissor Fiscal / Sistema ERP Local",
      acao:
        "Corrigir eventuais inconsistencias de CRT (4 para MEI), CSOSN x CFOP, " +
        "CST PIS/COFINS 04 para monofasicos e bloco IBSCBS antes da transmissao.",
      documentos_sugeridos: ["XML retificado ou Carta de Correcao Eletronica (CC-e)"],
      url_oficial: "https://www.nfe.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Emissor Nacional NFS-e (.gov.br)",
      acao:
        "Para prestadores de servico, conferir opSimpNac, cTribNac, cNBS e garantir " +
        "tpRetISSQN = 1 (nao retido) quando o emitente for MEI.",
      documentos_sugeridos: ["DPS / NFS-e Padrao Nacional autorizada"],
      url_oficial: "https://www.nfse.gov.br/",
    },
    {
      ordem: 3,
      canal: "Portal do Simples Nacional — PGDAS-D (Ferramenta 16)",
      acao:
        "Apurar as parcelas monofasicas, ICMS-ST e ISS retido identificadas nos XMLs " +
        "para calcular a economia mensal e eventual recuperacao de 60 meses.",
      documentos_sugeridos: ["Resumo mensal por NCM/CSOSN/CFOP dos XMLs"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
  ];

  const fundamento = [
    {
      norma: "Ajuste SINIEF nº 07/2005 e Notas Tecnicas NF-e 2024.001 / 2025.002",
      dispositivo: "CRT = 4 exclusivo MEI, CSOSN, CFOP e leiaute IBSCBS",
      url_oficial: "https://www.nfe.fazenda.gov.br/",
      resumo:
        "Define o uso obrigatorio do CRT = 4 pelo MEI e o layout de campos IBS/CBS " +
        "para documentos fiscais eletronicos 2026-2027.",
    },
    {
      norma: "Resolucao CGSN nº 140/2018 e Resolucoes CGSN nº 190/195/196/2026",
      dispositivo: "Arts. 25, 25-A, 103 § 4o II (vedacao retencao ISS MEI) e NFS-e PF",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo:
        "Proibe retencao de ISS de MEI, exige segregacao no PGDAS-D e disciplina " +
        "a emissao fiscal de MEI e Simples na transicao tributaria.",
    },
    {
      norma: "Lei Complementar nº 214/2025 (Reforma Tributaria)",
      dispositivo: "Art. 26 § 1o (MEI) e arts. 41 / 79 (Simples Hibrido e NFS-e Nacional)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
      resumo:
        "Estabelece a dispensa de IBS/CBS para MEI, o modelo hibrido opcional de " +
        "Simples Nacional e o padrao nacional de NFS-e.",
    },
    {
      norma: "LC nº 123/2006 art. 18 § 4o-A e Lei nº 10.147/2000",
      dispositivo: "Segregacao de monofasicos PIS/COFINS e ICMS-ST no PGDAS-D",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Assegura a reducao das parcelas ja tributadas na fonte ao segregar receitas " +
        "monofasicas e com substituicao tributaria.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    tipo_documento: tipoDoc,
    regime_emitente: regimeEmitente,
    tipo_destinatario: tipoDestinatario,
    ano_competencia: anoComp,
    valor_total_documento: centsToFixed(valorDocC),
    total_itens_analisados: itensAtivos.length,
    total_erros: totalErros,
    total_alertas: totalAlertas,
    total_ok: totalOk,
    status_geral: statusGeral,
    possui_bloco_ibs_cbs: hasIbsCbs,
    alerta_bitributacao_pgdas_tool16: alertaBitributacao,
    receita_monofasica_identificada: centsToFixed(recMonoPuroC),
    receita_icms_st_identificada: centsToFixed(recStPuroC),
    receita_monofasico_e_st_identificada: centsToFixed(recAmbosC),
    receita_iss_retido_identificada: centsToFixed(recIssRetidoC),
    receita_tributacao_normal_estimada: centsToFixed(recNormalC),
    diagnosticos: diags,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 26: Raio-X Completo MEI/ME (Orquestrador Unificado)
// ---------------------------------------------------------------------------
const RAIO_X_VERSION_DEFAULT_DATE_ISO = {
  "2026-10": "2026-10-25",
  "2027-01": "2027-01-15",
  "2028-01": "2028-01-15",
};

const RAIO_X_SEV_RANK = {
  critico: 4,
  alto: 3,
  moderado: 2,
  baixo: 1,
};

const RAIO_X_SEV_DEDUCTION = {
  critico: 25,
  alto: 15,
  moderado: 7,
  baixo: 3,
};

const RAIO_X_ENQUADRAMENTO_LABELS = {
  mei_geral: "MEI Geral",
  mei_caminhoneiro: "MEI Caminhoneiro",
  me_simples: "Microempresa (Simples Nacional)",
};

const RAIO_X_ATIVIDADE_LABELS = {
  comercio: "Comércio (Anexo I)",
  industria: "Indústria (Anexo II)",
  servicos_anexo_3: "Serviços Gerais (Anexo III)",
  servicos_anexo_4: "Serviços c/ CPP fora DAS (Anexo IV)",
  servicos_anexo_5_fator_r: "Serviços Intelectuais (Anexo V / Fator R)",
  transporte_passageiros: "Transporte de Passageiros (16% IRPF)",
  transporte_cargas: "Transporte de Cargas",
};

function encodeBase64UrlUtf8Local(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeShareFragmentLocal(toolId, refDateIso, formState) {
  const payload = JSON.stringify({ t: toolId, d: refDateIso, f: formState });
  return `#s=${encodeBase64UrlUtf8Local(payload)}`;
}

function resolveRaioXRefDate(referenceDate, params) {
  if (referenceDate) {
    return resolveRefIso(referenceDate);
  }
  const mapped = RAIO_X_VERSION_DEFAULT_DATE_ISO[params.meta.version];
  if (mapped) {
    return mapped;
  }
  return String(params.meta.effective_from);
}

function raioXEconomySeverity(impactCents) {
  if (impactCents >= 300000n) return "alto";
  if (impactCents >= 80000n) return "moderado";
  return "baixo";
}

function formatPctBrFromCents(cents) {
  return `${centsToFixed(cents).replace(".", ",")}%`;
}

function mapRaioXProfiles(enquadramento, atividade) {
  let catMei;
  if (enquadramento === "mei_caminhoneiro") {
    if (atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas") {
      catMei = "caminhoneiro_icms";
    } else if (atividade === "transporte_passageiros") {
      catMei = "caminhoneiro_iss";
    } else {
      catMei = "caminhoneiro_ambos";
    }
  } else if (
    atividade === "comercio" ||
    atividade === "industria" ||
    atividade === "transporte_cargas"
  ) {
    catMei = "comercio_industria";
  } else {
    catMei = "servicos";
  }

  let anexoMeDest;
  let anexoAll;
  let atvIrpf;
  let atvNano;
  if (atividade === "comercio" || atividade === "transporte_cargas") {
    anexoMeDest = "anexo_1";
    anexoAll = "anexo_1";
    atvIrpf = "comercio_industria_carga";
    atvNano = "comercio";
  } else if (atividade === "industria") {
    anexoMeDest = "anexo_2";
    anexoAll = "anexo_2";
    atvIrpf = "comercio_industria_carga";
    atvNano = "comercio";
  } else if (atividade === "servicos_anexo_4") {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_4";
    atvIrpf = "servicos";
    atvNano = "servicos";
  } else if (atividade === "servicos_anexo_5_fator_r") {
    anexoMeDest = "anexo_5";
    anexoAll = "anexo_5";
    atvIrpf = "servicos";
    atvNano = "servicos";
  } else if (atividade === "transporte_passageiros") {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_3";
    atvIrpf = "transporte_passageiros";
    atvNano = "servicos";
  } else {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_3";
    atvIrpf = "servicos";
    atvNano = "servicos";
  }

  const atvSvp = atividade === "transporte_cargas" ? "comercio" : atividade;
  return { catMei, anexoMeDest, anexoAll, atvIrpf, atvSvp, atvNano };
}

export function evaluateRaioX(
  rawInput,
  paramsPayload,
  catalog,
  referenceDate = null,
) {
  const params = selectParams(paramsPayload, referenceDate);
  const refDateIso = resolveRaioXRefDate(referenceDate, params);

  const enqRaw = String(rawInput?.enquadramento ?? "mei_geral");
  const enquadramento = Object.hasOwn(RAIO_X_ENQUADRAMENTO_LABELS, enqRaw) ? enqRaw : "mei_geral";

  const atvRaw = String(rawInput?.atividade_principal ?? "servicos_anexo_3");
  const atividade = Object.hasOwn(RAIO_X_ATIVIDADE_LABELS, atvRaw) ? atvRaw : "servicos_anexo_3";

  const cnaeQuery = String(rawInput?.consulta_cnae_ou_ocupacao ?? "").trim();

  const fat12mC = normalizeNonNegCents(rawInput?.faturamento_12m, "90000.00");
  const maxFatC = 480000000n;
  const fat12mClampedC = fat12mC > maxFatC ? maxFatC : fat12mC;
  const fatMensalC = divHalfUpBigInt(fat12mClampedC, 12n);

  const mesesAtividade = clampInt(rawInput?.meses_atividade_no_ano, 12, 1, 12);
  const mesesDecRaw = clampInt(rawInput?.meses_decorridos, 12, 1, 12);
  const mesesDec = Math.min(mesesDecRaw, mesesAtividade);
  const anoAbertura = Boolean(rawInput?.ano_abertura ?? false);

  const comprasC = normalizeNonNegCents(rawInput?.compras_mercadorias_ano, "0.00");
  const despesasC = normalizeNonNegCents(rawInput?.despesas_operacionais_anuais, "12000.00");
  const qtdEmp = clampInt(rawInput?.quantidade_empregados, 0, 0, 50);
  const folhaEmpC = normalizeNonNegCents(rawInput?.folha_empregados_mensal, "0.00");
  const proLaboreC = normalizeNonNegCents(rawInput?.pro_labore_mensal, "0.00");
  const possuiEscr = Boolean(rawInput?.possui_escrituracao_contabil ?? false);

  const rawB2bC = normalizeNonNegCents(rawInput?.pct_vendas_b2b, "50.00");
  const pctB2bC = rawB2bC > 10000n ? 10000n : rawB2bC;

  const rawStMonoC = normalizeNonNegCents(
    rawInput?.pct_receita_st_monofasico_ou_iss_retido,
    "0.00",
  );
  const pctStMonoC = rawStMonoC > 10000n ? 10000n : rawStMonoC;

  const possuiClt = Boolean(rawInput?.possui_emprego_clt ?? false);
  const salCltC = normalizeNonNegCents(rawInput?.salario_bruto_clt_mensal, "0.00");
  const pedindoSd = Boolean(rawInput?.demitido_sem_justa_causa_ou_pedindo_seguro ?? false);
  const recebeBf = Boolean(rawInput?.recebe_bolsa_familia ?? false);
  const impSocietario = Boolean(rawInput?.socio_outra_empresa_ou_servidor_federal ?? false);
  const mesesPerdoados = clampInt(rawInput?.meses_das_atrasados_ou_perdoados_lc238, 0, 0, 120);
  const dividaDasC = normalizeNonNegCents(rawInput?.valor_divida_das_atraso, "0.00");
  const recebeuTermo = Boolean(rawInput?.recebeu_termo_exclusao ?? false);
  const exporta = Boolean(rawInput?.exporta_servicos ?? false);
  const vendeGov = Boolean(rawInput?.vende_para_governo ?? false);
  const contribInss = clampInt(rawInput?.contribuicoes_inss_em_dia_total, 24, 0, 600);
  const mesesSemInss = clampInt(rawInput?.meses_sem_contribuir_recentes, 0, 0, 120);
  const depsIrpf = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const isMei = enquadramento === "mei_geral" || enquadramento === "mei_caminhoneiro";
  const tipoMeiPrev = enquadramento === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const smC = toCents(params.salario_minimo.valor);
  const anoCal = Math.max(2026, Math.min(2028, Number.parseInt(refDateIso.slice(0, 4), 10) || 2027));

  const { catMei, anexoMeDest, anexoAll, atvIrpf, atvSvp, atvNano } = mapRaioXProfiles(
    enquadramento,
    atividade,
  );

  const modulos = [];
  const riscos = [];
  const economias = [];
  const subPrazos = [];
  const subCitations = [];
  const subSteps = [];

  const collectMeta = (res) => {
    for (const p of res?.prazos ?? []) subPrazos.push(p);
    for (const c of res?.fundamento_legal ?? []) subCitations.push(c);
    for (const s of res?.passos_praticos ?? []) subSteps.push(s);
  };

  const addRisk = ({
    codigo,
    severidade,
    titulo,
    resumo,
    impactoCents,
    modulo_origem,
    deep_link_fragment,
    base_legal,
  }) => {
    const safeC = impactoCents < 0n ? 0n : impactoCents;
    riscos.push({
      codigo,
      tipo: "risco",
      severidade,
      titulo,
      resumo,
      impacto_financeiro_anual_brl: centsToFixed(safeC),
      modulo_origem,
      deep_link_fragment,
      base_legal,
      _impactCents: safeC,
    });
  };

  const addEconomy = ({
    codigo,
    titulo,
    resumo,
    impactoCents,
    modulo_origem,
    deep_link_fragment,
    base_legal,
  }) => {
    const safeC = impactoCents < 0n ? 0n : impactoCents;
    economias.push({
      codigo,
      tipo: "economia",
      severidade: raioXEconomySeverity(safeC),
      titulo,
      resumo,
      impacto_financeiro_anual_brl: centsToFixed(safeC),
      modulo_origem,
      deep_link_fragment,
      base_legal,
      _impactCents: safeC,
    });
  };

  // M1: CNAE Anexo XI
  if (cnaeQuery) {
    const cnaePayload = {
      consulta: cnaeQuery,
      limite_resultados: 5,
    };
    const cnaeFrag = encodeShareFragmentLocal("cnae", refDateIso, cnaePayload);
    const cnaeRes = evaluateCnaeMei(cnaePayload, paramsPayload, catalog, refDateIso);
    collectMeta(cnaeRes);
    const topMatch = cnaeRes.resultados?.[0] ?? null;
    const topPermScore = topMatch ? Number(topMatch.relevancia_score || 0) : 0;
    const topVedScore = cnaeRes.vedadas_relacionadas?.[0]
      ? Number(cnaeRes.vedadas_relacionadas[0].relevancia_score || 0)
      : 0;
    const isVedada =
      (cnaeRes.total_encontrados === 0 && (cnaeRes.vedadas_relacionadas?.length ?? 0) > 0) ||
      (Boolean(cnaeRes.provavel_vedado) && (topPermScore < 600 || topVedScore >= 800));
    let cnaeStatus = "ok";
    if (isMei && isVedada) {
      cnaeStatus = "critico";
      addRisk({
        codigo: "RISCO_CNAE_VEDADO_MEI",
        severidade: "critico",
        titulo: "Ocupação consultada pode ser vedada ao MEI",
        resumo:
          `A busca '${cnaeQuery}' aponta vedação no Anexo XI; atuar como MEI em ` +
          "atividade impeditiva gera desenquadramento retroativo para Simples/Presumido.",
        impactoCents: mulScaledHalfUp(fat12mClampedC, "0.06"),
        modulo_origem: "cnae",
        deep_link_fragment: cnaeFrag,
        base_legal: "Resolução CGSN nº 140/2018 Anexo XI e LC nº 123/2006 art. 18-A § 4º",
      });
    } else if (isMei && topMatch !== null && topMatch.art_18b_inss_20) {
      cnaeStatus = "atencao";
      addRisk({
        codigo: "RISCO_ART_18B_INSS_20",
        severidade: "moderado",
        titulo: "Atividade sujeita ao art. 18-B (20% INSS ao tomador PJ)",
        resumo:
          `A ocupação '${topMatch.ocupacao}' exige recolhimento de 20% INSS patronal ` +
          "pelo contratante PJ quando prestada a empresas " +
          "(impacto no preço B2B/licitação).",
        impactoCents: mulScaledHalfUp(fat12mClampedC, params.mei.art_18b_inss_tomador),
        modulo_origem: "cnae",
        deep_link_fragment: cnaeFrag,
        base_legal: "LC nº 123/2006 art. 18-B e Resolução CGSN nº 140/2018 art. 113",
      });
    } else if (topMatch === null) {
      cnaeStatus = "atencao";
    }
    const indCnae =
      topMatch !== null
        ? `${topMatch.cnae} · DAS ${formatBrlFromCents(toCents(topMatch.das_mensal_estimado))}`
        : isVedada
          ? "Vedação identificada"
          : "Sem correspondência exata";
    const resumoCnae =
      topMatch !== null
        ? `Top match: ${topMatch.ocupacao} (${topMatch.cnae})`
        : "Nenhuma ocupação permitida encontrada no Anexo XI para a busca.";
    modulos.push({
      tool_id: "cnae",
      titulo: "1. CNAE & Anexo XI",
      aplicavel: true,
      status: cnaeStatus,
      indicador_chave: indCnae,
      resumo: resumoCnae,
      deep_link_fragment: cnaeFrag,
    });
  }

  // M2: Desenquadramento & MEI -> ME
  let desenqRes = null;
  if (isMei) {
    const fatorRAlc = atividade !== "servicos_anexo_5_fator_r";
    const desenqPayload = {
      categoria: catMei,
      faturamento_acumulado_ano: centsToFixed(fat12mClampedC),
      compras_mercadorias_ano: centsToFixed(comprasC),
      meses_atividade_no_ano: mesesAtividade,
      meses_decorridos: mesesDec,
      despesas_operacionais_anuais: centsToFixed(despesasC),
      anexo_me_destino: anexoMeDest,
      custo_contabilidade_mensal_me: "350.00",
      ano_abertura: anoAbertura,
      fator_r_atingivel: fatorRAlc,
    };
    const desenqFrag = encodeShareFragmentLocal("desenquadramento", refDateIso, desenqPayload);
    desenqRes = evaluateDesenquadramentoMei(desenqPayload, paramsPayload, refDateIso);
    collectMeta(desenqRes);

    let desenqStatus = "ok";
    const estRetroC = toCents(desenqRes.estimativa_simples_retroativo);
    const tol20C = toCents(desenqRes.limite_tolerancia_20);
    const limPropC = toCents(desenqRes.limite_proporcional_ano);
    const dasExcC = toCents(desenqRes.das_excesso_estimado);
    const percLimC = toCents(desenqRes.percentual_limite_atingido);
    const compMei = desenqRes.comparativo_mei_vs_me;
    const custoMeiTotC = toCents(compMei.custo_tributario_total_mei);
    const custoMeTotC = toCents(compMei.custo_tributario_burocratico_total_me);
    const difMeMenosMeiC = toCents(compMei.diferenca_anual_me_menos_mei);

    if (desenqRes.status === "desenquadramento_retroativo") {
      desenqStatus = "critico";
      addRisk({
        codigo: "RISCO_DESENQUADRAMENTO_RETROATIVO",
        severidade: "critico",
        titulo: "Desenquadramento retroativo do MEI (> 120% do teto)",
        resumo:
          `Receita de ${formatBrlFromCents(fat12mClampedC)} ultrapassa o limite com tolerância de 20% ` +
          `(${formatBrlFromCents(tol20C)}), gerando cobrança retroativa ` +
          `estimada de ${formatBrlFromCents(estRetroC)} no Simples.`,
        impactoCents: estRetroC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A §§ 16-18 e Res. CGSN nº 140/2018 art. 115",
      });
    } else if (desenqRes.status === "excesso_ate_20_porcento") {
      desenqStatus = "atencao";
      addRisk({
        codigo: "RISCO_EXCESSO_TETO_MEI_20",
        severidade: "alto",
        titulo: "Excesso do teto MEI na faixa de até 20%",
        resumo:
          `Faturamento em ${formatPctBrFromCents(percLimC)} do teto ` +
          `(${formatBrlFromCents(limPropC)}): exige DAS complementar ` +
          `estimado de ${formatBrlFromCents(dasExcC)} e migração em jan.`,
        impactoCents: dasExcC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A § 16 e Res. CGSN nº 198/2026",
      });
    } else if (percLimC >= 8000n) {
      desenqStatus = "atencao";
      const custoSaltoC = custoMeTotC > custoMeiTotC ? custoMeTotC - custoMeiTotC : 0n;
      addRisk({
        codigo: "RISCO_PROXIMIDADE_TETO_MEI",
        severidade: "moderado",
        titulo: "Faturamento acima de 80% do teto anual do MEI",
        resumo:
          `Consumo atual em ${formatPctBrFromCents(percLimC)} do ` +
          `teto (${formatBrlFromCents(limPropC)}). Planeje notas e ` +
          "eventual transição para evitar estouro abrupto.",
        impactoCents: custoSaltoC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A e LC nº 238/2026",
      });
    }

    if (desenqRes.trava_80_compras_violada) {
      desenqStatus = "critico";
      const pctCompStr =
        desenqRes.percentual_compras_sobre_receita !== null &&
        desenqRes.percentual_compras_sobre_receita !== undefined
          ? formatPctBrFromCents(toCents(desenqRes.percentual_compras_sobre_receita))
          : "> 80%";
      addRisk({
        codigo: "RISCO_TRAVA_80_COMPRAS",
        severidade: "critico",
        titulo: "Violação da trava de 80% de compras de mercadorias",
        resumo:
          `Compras representam ${pctCompStr} da receita bruta, acima do limite ` +
          "legal de 80%, sujeitando o CNPJ a exclusão de ofício do SIMEI.",
        impactoCents: estRetroC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "Resolução CGSN nº 140/2018 art. 105 III e LC nº 123/2006 art. 29 X",
      });
    }

    if (desenqRes.status === "regular" && difMeMenosMeiC < 0n) {
      const econManterMeiC = -difMeMenosMeiC;
      addEconomy({
        codigo: "ECON_MANTER_ENQUADRAMENTO_MEI",
        titulo: "Economia ao preservar o enquadramento no MEI",
        resumo:
          `Permanecer como MEI economiza ${formatBrlFromCents(econManterMeiC)}/ano em DAS ` +
          "e contabilidade frente à migração antecipada para ME do Simples.",
        impactoCents: econManterMeiC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A vs. art. 18",
      });
    }

    modulos.push({
      tool_id: "desenquadramento",
      titulo: "2. Teto, 80% Compras & MEI → ME",
      aplicavel: true,
      status: desenqStatus,
      indicador_chave: `${formatPctBrFromCents(percLimC)} do teto (${formatBrlFromCents(limPropC)})`,
      resumo: `Status: ${desenqRes.status} · DAS excesso ${formatBrlFromCents(dasExcC)}`,
      deep_link_fragment: desenqFrag,
    });
  }

  // M_FUNC: Checagem de limite de empregados no MEI (art. 18-C)
  const maxEmpregadosMei = Number(params.mei.max_empregados);
  if (isMei && qtdEmp > maxEmpregadosMei) {
    const funcPayload = {
      quantidade_empregados: Math.min(qtdEmp, 5),
      salario_base_por_empregado: centsToFixed(smC),
      piso_salarial_categoria: null,
      vale_transporte_mensal_por_empregado: "0.00",
      outros_beneficios_mensais_por_empregado: "0.00",
      faturamento_mensal_estimado: centsToFixed(fatMensalC),
      incluir_provisao_rescisoria_40_fgts: true,
    };
    const funcFrag = encodeShareFragmentLocal("funcionario", refDateIso, funcPayload);
    let impactEmpC = mulScaledHalfUp(fat12mClampedC, "0.06");
    if (desenqRes !== null) {
      const cMei = toCents(desenqRes.comparativo_mei_vs_me.custo_tributario_total_mei);
      const cMe = toCents(desenqRes.comparativo_mei_vs_me.custo_tributario_burocratico_total_me);
      impactEmpC = cMe > cMei ? cMe - cMei : 0n;
    }
    addRisk({
      codigo: "RISCO_MEI_LIMITE_EMPREGADOS",
      severidade: "critico",
      titulo: `Excesso de empregados para MEI (${qtdEmp} > ${maxEmpregadosMei} permitido em ${params.meta.version})`,
      resumo:
        `Na tabela ${params.meta.version}, o MEI suporta no máximo ` +
        `${maxEmpregadosMei} empregado(s). Manter ${qtdEmp} exige migração para ME.`,
      impactoCents: impactEmpC,
      modulo_origem: "funcionario",
      deep_link_fragment: funcFrag,
      base_legal: "LC nº 123/2006 art. 18-C e LC nº 238/2026",
    });
  }

  // M3: IRPF do MEI no CPF (Lei 15.270/2025)
  if (isMei) {
    const outrosTribC = possuiClt ? salCltC * 12n : 0n;
    const irpfPayload = {
      atividade: atvIrpf,
      receita_bruta_anual: centsToFixed(fat12mClampedC),
      despesas_comprovadas_anuais: centsToFixed(despesasC),
      possui_escrituracao_contabil: possuiEscr,
      outros_rendimentos_tributaveis_anuais: centsToFixed(outrosTribC),
      contribuicao_previdenciaria_anual: "0.00",
      dependentes: depsIrpf,
      outras_deducoes_legais_anuais: "0.00",
      custo_anual_contador_escrituracao: "2400.00",
    };
    const irpfFrag = encodeShareFragmentLocal("irpf-mei", refDateIso, irpfPayload);
    const irpfRes = evaluateIrpfMei(irpfPayload, paramsPayload, refDateIso);
    collectMeta(irpfRes);

    let irpfStatus = "ok";
    const irpfDevidoC = toCents(irpfRes.irpf_anual_devido);
    const parcIsentaC = toCents(irpfRes.parcela_isenta_mei);
    const parcTribC = toCents(irpfRes.parcela_tributavel_mei);
    const econEscrC = toCents(irpfRes.economia_escrituracao_contabil);

    if (irpfDevidoC > 0n) {
      const sevIrpf = irpfDevidoC >= 300000n ? "alto" : "moderado";
      irpfStatus = "atencao";
      addRisk({
        codigo: "RISCO_IRPF_MEI_TRIBUTAVEL",
        severidade: sevIrpf,
        titulo: "IRPF anual devido sobre lucro tributável no CPF",
        resumo:
          `Parcela tributável do MEI em ${formatBrlFromCents(parcTribC)} ` +
          `gera imposto estimado de ${formatBrlFromCents(irpfDevidoC)}/ano.`,
        impactoCents: irpfDevidoC,
        modulo_origem: "irpf-mei",
        deep_link_fragment: irpfFrag,
        base_legal: "Lei nº 9.249/1995 art. 15, LC nº 123/2006 art. 14 e Lei nº 15.270/2025",
      });
    }
    if (irpfRes.escrituracao_contabil_compensa && econEscrC > 0n) {
      addEconomy({
        codigo: "ECON_IRPF_ESCRITURACAO_CONTABIL",
        titulo: "Economia no IRPF com escrituração contábil (DRE)",
        resumo:
          "Com escrituração contábil regular, todo o lucro líquido contábil fica isento, " +
          `gerando economia líquida de ${formatBrlFromCents(econEscrC)}/ano.`,
        impactoCents: econEscrC,
        modulo_origem: "irpf-mei",
        deep_link_fragment: irpfFrag,
        base_legal: "Resolução CGSN nº 140/2018 art. 145 § 1º e LC nº 123/2006 art. 14",
      });
    }
    modulos.push({
      tool_id: "irpf-mei",
      titulo: "7. MEI no IRPF (CPF)",
      aplicavel: true,
      status: irpfStatus,
      indicador_chave: `IRPF ${formatBrlFromCents(irpfDevidoC)}`,
      resumo:
        `Lucro isento: ${formatBrlFromCents(parcIsentaC)} · ` +
        `Tributável: ${formatBrlFromCents(parcTribC)}`,
      deep_link_fragment: irpfFrag,
    });
  }

  // M4: Conflitos CLT, Seguro-Desemprego & Bolsa Família
  if (isMei) {
    const netAnualC = fat12mClampedC - comprasC - despesasC;
    const netMensalRawC = netAnualC > 0n ? divHalfUpBigInt(netAnualC, 12n) : 0n;
    const lucroMensalCapC = netMensalRawC > 5000000n ? 5000000n : netMensalRawC;
    const rendaOutrasFam = centsToFixed(possuiClt ? salCltC : 0n);
    const confPayload = {
      possui_emprego_clt: possuiClt,
      salario_bruto_clt_mensal: centsToFixed(salCltC),
      tipo_mei: tipoMeiPrev,
      demitido_sem_justa_causa_ou_pedindo_seguro: pedindoSd,
      mei_teve_faturamento_recente: fat12mClampedC > 0n,
      recebe_bolsa_familia: recebeBf,
      pessoas_na_familia: 3,
      renda_familiar_outras_fontes_mensal: rendaOutrasFam,
      lucro_mensal_mei_estimado: centsToFixed(lucroMensalCapC),
      socio_titular_outra_empresa: impSocietario,
      possui_filial: false,
      servidor_publico_federal: false,
      servidor_estadual_ou_municipal: false,
      recebe_beneficio_inss_incapacidade_ou_bpc: false,
      pensionista_ou_aposentado_idade: false,
    };
    const confFrag = encodeShareFragmentLocal("conflitos-mei", refDateIso, confPayload);
    const conflitosRes = evaluateConflitosMei(confPayload, paramsPayload, refDateIso);
    collectMeta(conflitosRes);

    let confStatus = "ok";
    if (!conflitosRes.pode_ser_mei) {
      confStatus = "critico";
      let impactImpC = mulScaledHalfUp(fat12mClampedC, "0.06");
      if (desenqRes !== null && toCents(desenqRes.estimativa_simples_retroativo) > 0n) {
        impactImpC = toCents(desenqRes.estimativa_simples_retroativo);
      }
      addRisk({
        codigo: "RISCO_CONFLITO_IMPEDIMENTO_MEI",
        severidade: "critico",
        titulo: "Impedimento legal para permanência como MEI",
        resumo:
          "Participação societária em outra empresa ou cargo vedado impede opção pelo " +
          "SIMEI, exigindo desenquadramento e apuração no Simples/Presumido.",
        impactoCents: impactImpC,
        modulo_origem: "conflitos-mei",
        deep_link_fragment: confFrag,
        base_legal: "LC nº 123/2006 art. 18-A § 4º e Lei nº 8.112/1990 art. 117",
      });
    }
    if (
      conflitosRes.seguro_desemprego_status !== "nao_aplicavel" ||
      conflitosRes.bolsa_familia_status === "regra_protecao_50_pct" ||
      conflitosRes.bolsa_familia_status === "acima_limite_desligamento"
    ) {
      if (confStatus === "ok") confStatus = "atencao";
      addRisk({
        codigo: "RISCO_SEGURO_DESEMPREGO_BOLSA",
        severidade: "alto",
        titulo: "Risco em benefício assistencial ou Seguro-Desemprego",
        resumo:
          "CNPJ MEI ativo pode bloquear Seguro-Desemprego " +
          "(exigindo recurso administrativo com comprovante de inatividade/renda) " +
          "ou reduzir o Bolsa Família.",
        impactoCents: smC * 5n,
        modulo_origem: "conflitos-mei",
        deep_link_fragment: confFrag,
        base_legal: "Lei nº 7.998/1990 art. 3º e Res. CODEFAT / Lei nº 14.601/2023",
      });
    } else if (conflitosRes.status_geral === "atencao" && confStatus === "ok") {
      confStatus = "atencao";
    }

    modulos.push({
      tool_id: "conflitos-mei",
      titulo: "12. Conflitos CLT & Benefícios",
      aplicavel: true,
      status: confStatus,
      indicador_chave: `Status: ${conflitosRes.status_geral}`,
      resumo:
        `Pode ser MEI: ${conflitosRes.pode_ser_mei ? "Sim" : "Não"} · ` +
        `SD: ${conflitosRes.seguro_desemprego_status}`,
      deep_link_fragment: confFrag,
    });
  }

  // M5: Previdência MEI & GPS 1910
  if (isMei) {
    const prevPayload = {
      tipo_mei: tipoMeiPrev,
      sexo: "feminino",
      idade_atual: 35,
      filiado_antes_ec103_2019: true,
      contribuicoes_em_dia_total: contribInss,
      meses_sem_contribuir_recentes: mesesSemInss,
      meses_das_atrasados_ou_perdoados_lc238: mesesPerdoados,
      meses_a_complementar_gps_1910: 12,
      possui_outra_contribuicao_inss: possuiClt,
      salario_contribuicao_externo_mensal: centsToFixed(salCltC),
    };
    const prevFrag = encodeShareFragmentLocal("previdencia-mei", refDateIso, prevPayload);
    const prevRes = evaluatePrevidenciaMei(prevPayload, paramsPayload, refDateIso);
    collectMeta(prevRes);

    let prevStatus = "ok";
    if (
      prevRes.status_qualidade_segurado === "perda_qualidade_segurado" ||
      prevRes.status_qualidade_segurado === "sem_contribuicoes_validas"
    ) {
      prevStatus = "atencao";
      addRisk({
        codigo: "RISCO_PERDA_QUALIDADE_SEGURADO_INSS",
        severidade: "alto",
        titulo: "Risco de perda da qualidade de segurado no INSS",
        resumo:
          `Status '${prevRes.status_qualidade_segurado}' compromete auxílio-doença, ` +
          "salário-maternidade e pensão até recomposição da carência em dia.",
        impactoCents: smC * 12n,
        modulo_origem: "previdencia-mei",
        deep_link_fragment: prevFrag,
        base_legal: "Lei nº 8.213/1991 arts. 15 e 25 e IN PRES/INSS nº 188/2025",
      });
    }
    if (mesesPerdoados > 0) {
      if (prevStatus === "ok") prevStatus = "atencao";
      addRisk({
        codigo: "RISCO_MESES_PERDOADOS_NAO_CONTAM_INSS",
        severidade: "moderado",
        titulo: "Meses atrasados ou perdoados na LC 238 não contam para INSS",
        resumo:
          `${mesesPerdoados} mês(es) em atraso/remidos exigem regularização de ` +
          "contribuição previdenciária para compor carência.",
        impactoCents: mulScaledHalfUp(BigInt(mesesPerdoados) * smC, "0.20"),
        modulo_origem: "previdencia-mei",
        deep_link_fragment: prevFrag,
        base_legal: "LC nº 238/2026 art. 5º e Lei nº 8.212/1991 art. 21 §§ 2º-3º",
      });
    }

    modulos.push({
      tool_id: "previdencia-mei",
      titulo: "9. Previdência & INSS MEI",
      aplicavel: true,
      status: prevStatus,
      indicador_chave: `Qualidade: ${prevRes.status_qualidade_segurado}`,
      resumo:
        `INSS no DAS: ${formatBrlFromCents(toCents(prevRes.inss_das_mensal))}/mês · ` +
        `GPS 1910: ${formatBrlFromCents(toCents(prevRes.gps_1910_mensal))}/mês`,
      deep_link_fragment: prevFrag,
    });
  }

  // M6: Nanoempreendedor (LC 214/2025) x MEI x ME
  if (enquadramento === "mei_geral" && fat12mClampedC > 0n && fat12mClampedC <= 8100000n) {
    const nanoPayload = {
      atividade: atvNano,
      receita_bruta_anual: centsToFixed(fat12mClampedC),
      despesas_comprovadas_anuais: centsToFixed(despesasC),
      precisa_emitir_nf_pj_b2b: pctB2bC >= 5000n,
      profissao_regulamentada_ou_socio_pj: impSocietario,
      plano_inss_autonomo: "simplificado_11",
      anexo_me: anexoAll,
      custo_contabilidade_me_mensal: "250.00",
      dependentes_irpf: depsIrpf,
    };
    const nanoFrag = encodeShareFragmentLocal("nanoempreendedor", refDateIso, nanoPayload);
    const nanoRes = evaluateNanoempreendedor(nanoPayload, paramsPayload, refDateIso);
    collectMeta(nanoRes);

    const econNanoC = toCents(nanoRes.economia_anual_vs_melhor_alternativa_elegivel);
    if (nanoRes.enquadramento_recomendado === "nanoempreendedor_cpf" && econNanoC > 0n) {
      addEconomy({
        codigo: "ECON_NANOEMPREENDEDOR_2027",
        titulo: "Nanoempreendedor (CPF — LC 214/2025) supera MEI na faixa atual",
        resumo:
          "Pela receita anual <= 50% do teto MEI e perfil sem exigência B2B, o regime " +
          "Nanoempreendedor gera ganho líquido estimado de " +
          `${formatBrlFromCents(econNanoC)}/ano.`,
        impactoCents: econNanoC,
        modulo_origem: "nanoempreendedor",
        deep_link_fragment: nanoFrag,
        base_legal: "LC nº 214/2025 art. 9º § 1º",
      });
    }
    modulos.push({
      tool_id: "nanoempreendedor",
      titulo: "18. Nanoempreendedor x MEI x ME",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Recomendado: ${nanoRes.enquadramento_recomendado}`,
      resumo: `Renda líquida anual: ${formatBrlFromCents(toCents(nanoRes.renda_liquida_recomendada_anual))}`,
      deep_link_fragment: nanoFrag,
    });
  }

  // M7: Otimizador Fator R (>= 28%)
  if (atividade === "servicos_anexo_5_fator_r" && fatMensalC > 0n) {
    const folha12mEstC = (folhaEmpC + proLaboreC) * 12n;
    const frPayload = {
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      folha_12m_atual: centsToFixed(folha12mEstC),
      folha_empregados_mensal: centsToFixed(folhaEmpC),
      pro_labore_atual_mensal: proLaboreC > 0n ? centsToFixed(proLaboreC) : null,
      dependentes_irpf: depsIrpf,
    };
    const frFrag = encodeShareFragmentLocal("fator-r", refDateIso, frPayload);
    const frRes = evaluateFatorRMe(frPayload, paramsPayload, refDateIso);
    collectMeta(frRes);

    let frStatus = "ok";
    const econFrC = toCents(frRes.economia_anual_fator_r);
    const plOtimoC = toCents(frRes.pro_labore_otimo_mensal);
    const frAtualPctC = toCents(frRes.fator_r_atual_pct);
    if (!frRes.ja_atinge_fator_r_atual && frRes.fator_r_compensa) {
      frStatus = "atencao";
      addRisk({
        codigo: "RISCO_FATOR_R_ABAIXO_28",
        severidade: "alto",
        titulo: "Fator R abaixo de 28% mantém tributação no Anexo V (15,5%+)",
        resumo:
          `Folha atual em ${formatPctBrFromCents(frAtualPctC)} da receita ` +
          "mantém o DAS no Anexo V; ajustar pró-labore ótimo de " +
          `${formatBrlFromCents(plOtimoC)}/mês destrava Anexo III.`,
        impactoCents: econFrC,
        modulo_origem: "fator-r",
        deep_link_fragment: frFrag,
        base_legal: "LC nº 123/2006 art. 18 § 5º-J e Lei nº 15.270/2025",
      });
      addEconomy({
        codigo: "ECON_FATOR_R_ANEXO_III",
        titulo: "Economia anual com Fator R (Anexo V → Anexo III)",
        resumo:
          `Elevar pró-labore para ${formatBrlFromCents(plOtimoC)}/mês ` +
          `reduz a carga combinada em ${formatBrlFromCents(econFrC)}/ano.`,
        impactoCents: econFrC,
        modulo_origem: "fator-r",
        deep_link_fragment: frFrag,
        base_legal: "LC nº 123/2006 art. 18 § 5º-J e Resolução CGSN nº 140/2018",
      });
    }
    modulos.push({
      tool_id: "fator-r",
      titulo: "8. Fator R (Anexo V → III)",
      aplicavel: true,
      status: frStatus,
      indicador_chave: `Fator R: ${formatPctBrFromCents(frAtualPctC)}`,
      resumo:
        `Anexo recomendado: ${frRes.anexo_recomendado} · ` +
        `Economia ${formatBrlFromCents(econFrC)}/ano`,
      deep_link_fragment: frFrag,
    });
  }

  const meOuEstouro = !isMei || (desenqRes !== null && desenqRes.status !== "regular");

  // M8: Segregação PGDAS-D (Monofásico / ICMS-ST / ISS Retido)
  if (meOuEstouro && pctStMonoC > 0n && fatMensalC > 0n) {
    const recSegC = divHalfUpBigInt(fatMensalC * pctStMonoC, 10000n);
    const recNormC = fatMensalC > recSegC ? fatMensalC - recSegC : 0n;
    const isComInd = anexoAll === "anexo_1" || anexoAll === "anexo_2";
    const segPayload = {
      anexo: anexoAll,
      rbt12_atual: centsToFixed(fat12mClampedC),
      receita_tributacao_normal_mensal: centsToFixed(recNormC),
      receita_monofasico_pis_cofins_mensal: "0.00",
      receita_icms_st_mensal: isComInd ? centsToFixed(recSegC) : "0.00",
      receita_monofasico_e_icms_st_mensal: "0.00",
      receita_iss_retido_mensal: isComInd ? "0.00" : centsToFixed(recSegC),
      meses_retroativos_recuperacao: 60,
      taxa_honorarios_recuperacao_pct: "0.00",
    };
    const segFrag = encodeShareFragmentLocal("segregacao-pgdas", refDateIso, segPayload);
    const segRes = evaluateSegregacaoPgdas(segPayload, paramsPayload, refDateIso);
    collectMeta(segRes);

    const segEconAnualC = toCents(segRes.economia_anual);
    const segEconMensalC = toCents(segRes.economia_mensal);
    const segRecupC = toCents(segRes.recuperacao_liquida_estimada);
    if (segEconAnualC > 0n) {
      addEconomy({
        codigo: "ECON_SEGREGACAO_PGDAS",
        titulo: "Segregação PGDAS-D (ST/Monofásico/ISS Retido) + 5 anos",
        resumo:
          `Reduz o DAS em ${formatBrlFromCents(segEconAnualC)}/ano e permite pedir ` +
          `restituição retroativa de até ${formatBrlFromCents(segRecupC)} (60 meses).`,
        impactoCents: segEconAnualC,
        modulo_origem: "segregacao-pgdas",
        deep_link_fragment: segFrag,
        base_legal: "LC nº 123/2006 art. 18 § 4º-A I, Res. CGSN 140 art. 25-A e CTN art. 168",
      });
    }
    modulos.push({
      tool_id: "segregacao-pgdas",
      titulo: "16. Segregação PGDAS-D",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Economia ${formatBrlFromCents(segEconMensalC)}/mês`,
      resumo: `Recuperação 60m: ${formatBrlFromCents(segRecupC)}`,
      deep_link_fragment: segFrag,
    });
  }

  // M9: Simples Nacional vs Lucro Presumido
  if (meOuEstouro && fatMensalC > 0n) {
    const plSvpC = proLaboreC > 0n ? proLaboreC : smC;
    const svpPayload = {
      atividade: atvSvp,
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      folha_mensal_empregados: centsToFixed(folhaEmpC),
      pro_labore_mensal: centsToFixed(plSvpC),
      aliquota_iss_municipal_pct: "5.00",
      aliquota_icms_efetiva_pct: "4.00",
      aliquota_rat_pct: "2.00",
      custo_contabilidade_simples_mensal: "250.00",
      custo_contabilidade_presumido_mensal: "600.00",
    };
    const svpFrag = encodeShareFragmentLocal("simples-vs-presumido", refDateIso, svpPayload);
    const svpRes = evaluateSimplesVsPresumido(svpPayload, paramsPayload, refDateIso);
    collectMeta(svpRes);

    const econSvpAnualC = toCents(svpRes.economia_anual_melhor_regime);
    if (svpRes.regime_recomendado === "lucro_presumido" && econSvpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_MIGRAR_LUCRO_PRESUMIDO",
        titulo: "Lucro Presumido supera Simples Nacional no perfil atual",
        resumo:
          "Considerando folha/CPP e alíquotas efetivas, o Lucro Presumido economiza " +
          `${formatBrlFromCents(econSvpAnualC)}/ano frente ao Simples.`,
        impactoCents: econSvpAnualC,
        modulo_origem: "simples-vs-presumido",
        deep_link_fragment: svpFrag,
        base_legal: "Leis nº 9.249/1995, 9.430/1996 e 9.718/1998 vs. LC nº 123/2006",
      });
    } else if (svpRes.regime_recomendado === "simples_nacional" && econSvpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_REGIME_ME_DESTINO_OTIMO",
        titulo: "Permanecer no Simples Nacional é mais econômico que Presumido",
        resumo:
          `O ${svpRes.simples_nacional.anexo_aplicado} economiza ` +
          `${formatBrlFromCents(econSvpAnualC)}/ano comparado ao Lucro Presumido.`,
        impactoCents: econSvpAnualC,
        modulo_origem: "simples-vs-presumido",
        deep_link_fragment: svpFrag,
        base_legal: "LC nº 123/2006 art. 18 e Anexo aplicável",
      });
    }
    modulos.push({
      tool_id: "simples-vs-presumido",
      titulo: "17. Simples x Lucro Presumido",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Melhor: ${svpRes.regime_recomendado}`,
      resumo:
        `Simples ${formatBrlFromCents(toCents(svpRes.simples_nacional.custo_total_mensal))}/mês ` +
        `x Presumido ${formatBrlFromCents(toCents(svpRes.lucro_presumido.custo_total_mensal))}/mês`,
      deep_link_fragment: svpFrag,
    });
  }

  // M10: Reforma Tributária ME (DAS vs Híbrido IBS/CBS)
  if (meOuEstouro && fatMensalC > 0n) {
    const refPayload = {
      anexo: anexoMeDest,
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      percentual_vendas_b2b: centsToFixed(pctB2bC),
      percentual_insumos_com_credito: "25.00",
      fase_reforma: "vigente_2027_2028",
      aliquota_iva_personalizada_pct: null,
      custo_contabilidade_extra_hibrido_mensal: "350.00",
    };
    const refFrag = encodeShareFragmentLocal("reforma-tributaria", refDateIso, refPayload);
    const refRes = evaluateReformaTributariaMe(refPayload, paramsPayload, refDateIso);
    collectMeta(refRes);

    const saldoB2bAnualC = toCents(refRes.saldo_competitivo_b2b_anual);
    if (refRes.regime_recomendado === "simples_hibrido_fora_das" && saldoB2bAnualC > 0n) {
      addEconomy({
        codigo: "ECON_REFORMA_HIBRIDO_B2B",
        titulo: "Opção Híbrida IBS/CBS melhora competitividade B2B",
        resumo:
          `Com ${formatPctBrFromCents(pctB2bC)} B2B, recolher IBS/CBS por fora gera ` +
          `saldo competitivo de ${formatBrlFromCents(saldoB2bAnualC)}/ano.`,
        impactoCents: saldoB2bAnualC,
        modulo_origem: "reforma-tributaria",
        deep_link_fragment: refFrag,
        base_legal: "EC nº 132/2023, LC nº 214/2025 e Res. CGSN nº 190/2026",
      });
    }
    modulos.push({
      tool_id: "reforma-tributaria",
      titulo: "10. Reforma 2027 (IBS/CBS)",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Recomendado: ${refRes.regime_recomendado}`,
      resumo: `Saldo competitivo B2B: ${formatBrlFromCents(saldoB2bAnualC)}/ano`,
      deep_link_fragment: refFrag,
    });
  }

  // M11: Exportação de Serviços MEI & ME
  if (exporta && fatMensalC >= 100n) {
    const porteExp = isMei
      ? "mei"
      : atividade === "servicos_anexo_5_fator_r"
        ? "me_anexo_5"
        : "me_anexo_3";
    const valorUsdC = divHalfUpBigInt(fatMensalC * 100n, 580n);
    const expPayload = {
      porte: porteExp,
      ocupacao_consulta: cnaeQuery,
      moeda: "USD",
      valor_mensal_moeda_estrangeira: centsToFixed(valorUsdC),
      cotacao_cambio: "5.80",
      spread_cambio_pct: "1.00",
      tarifa_fixa_remessa_brl: "0.00",
      iof_cambio_pct: "0.00",
      resultado_verificado_no_exterior: true,
      rbt12_atual: centsToFixed(fat12mClampedC),
      pro_labore_mensal: proLaboreC > 0n ? centsToFixed(proLaboreC) : null,
      custo_contabilidade_mensal: isMei ? "0.00" : "350.00",
    };
    const expFrag = encodeShareFragmentLocal("exportacao-servicos", refDateIso, expPayload);
    const expRes = evaluateExportacaoServicos(expPayload, paramsPayload, catalog, refDateIso);
    collectMeta(expRes);

    const econExpAnualC = toCents(expRes.economia_tributaria_exportacao_anual);
    if (econExpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_EXPORTACAO_ISENCAO_DAS",
        titulo: "Segregação de exportação de serviços (ISENTO ISS/PIS/COFINS)",
        resumo:
          "Aplicando imunidade/isenção para resultado no exterior, a economia no DAS é " +
          `de ${formatBrlFromCents(econExpAnualC)}/ano.`,
        impactoCents: econExpAnualC,
        modulo_origem: "exportacao-servicos",
        deep_link_fragment: expFrag,
        base_legal: "LC nº 116/2003 art. 2º e LC nº 123/2006 art. 18 § 14",
      });
    }
    modulos.push({
      tool_id: "exportacao-servicos",
      titulo: "11. Exportação de Serviços",
      aplicavel: true,
      status: expRes.ocupacao_vedada_mei ? "atencao" : "ok",
      indicador_chave: `Economia ${formatBrlFromCents(econExpAnualC)}/ano`,
      resumo: `Alíquota exportação: ${formatPctBrFromCents(toCents(expRes.aliquota_efetiva_exportacao_pct))}`,
      deep_link_fragment: expFrag,
    });
  }

  // M12: Vender para o Governo (Compras Públicas / Contrata+Brasil)
  if (vendeGov) {
    const porteGov =
      enquadramento === "mei_caminhoneiro"
        ? "mei_caminhoneiro"
        : isMei
          ? "mei"
          : "me";
    const objGov =
      atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas"
        ? "bens_comuns"
        : "servicos_comuns";
    const govPayload = {
      porte_empresa: porteGov,
      categoria_mei: catMei,
      objeto: objGov,
      modalidade: "nao_sei",
      valor_estimado_item_ou_contrato: "30000.00",
      faturamento_acumulado_ano: centsToFixed(fat12mClampedC),
      meses_atividade_no_ano: mesesAtividade,
      custo_execucao_estimado: "0.00",
      objeto_divisivel_bens: false,
    };
    const govFrag = encodeShareFragmentLocal("compras-publicas", refDateIso, govPayload);
    const govRes = evaluateComprasPublicasMei(govPayload, paramsPayload, refDateIso);
    collectMeta(govRes);

    if (govRes.enquadra_exclusivo_mei_art48_iv || govRes.enquadra_exclusivo_me_epp_art48_i) {
      addEconomy({
        codigo: "ECON_COMPRAS_PUBLICAS_EXCLUSIVO",
        titulo: "Elegibilidade a editais exclusivos e Contrata+Brasil",
        resumo:
          "Perfil habilitado às faixas exclusivas do art. 48 LC 123/2006 e " +
          "Contrata+Brasil (referência R$ 4.500,00 de margem sobre contrato de R$ 30k).",
        impactoCents: 450000n,
        modulo_origem: "compras-publicas",
        deep_link_fragment: govFrag,
        base_legal: "Lei nº 14.133/2021 e LC nº 123/2006 art. 48 I/IV (LC 238/2026)",
      });
    }
    const govStatus =
      govRes.impacto_teto_mei === "excede_ate_20_porcento" ||
      govRes.impacto_teto_mei === "desenquadramento_retroativo"
        ? "atencao"
        : "ok";
    modulos.push({
      tool_id: "compras-publicas",
      titulo: "6. Compras Públicas & PNCP",
      aplicavel: true,
      status: govStatus,
      indicador_chave: `Contrata+Brasil: ${govRes.elegivel_contratamais_brasil ? "Sim" : "Não"}`,
      resumo: govRes.rota_recomendada,
      deep_link_fragment: govFrag,
    });
  }

  // M13: Parcelamento de Dívidas & Exclusão
  if (dividaDasC > 0n) {
    const folhaParcSumC = folhaEmpC + proLaboreC;
    const folhaParcCapC = folhaParcSumC > 20000000n ? 20000000n : folhaParcSumC;
    const fatParcEstC = fatMensalC > 0n ? fatMensalC : 1000000n;
    const parcPayload = {
      porte: isMei ? "mei" : "me",
      valor_principal_das: centsToFixed(dividaDasC),
      dias_atraso: 180,
      selic_anual_pct: null,
      inscrito_divida_ativa_pgfn: false,
      capacidade_pagamento_pgfn: "c_baixa",
      recebeu_termo_exclusao: recebeuTermo,
      faturamento_mensal_atual: centsToFixed(fatParcEstC),
      atividade_empresa: atvSvp,
      folha_mensal_total: centsToFixed(folhaParcCapC),
      aliquota_iss_ou_icms_pct: "5.00",
    };
    const parcFrag = encodeShareFragmentLocal("parcelamento-dividas", refDateIso, parcPayload);
    const parcRes = evaluateParcelamentoDividas(parcPayload, paramsPayload, refDateIso);
    collectMeta(parcRes);

    const saltoC = toCents(parcRes.salto_tributario_anual_exclusao);
    const divConsC = toCents(parcRes.divida_consolidada_total);
    const econParcC = toCents(parcRes.economia_maxima_estimada);
    let parcStatus;
    if (recebeuTermo) {
      addRisk({
        codigo: "RISCO_TERMO_EXCLUSAO_SIMPLES",
        severidade: "critico",
        titulo: "Termo de Exclusão do Simples Nacional (prazo de 30 dias)",
        resumo:
          "A não regularização no prazo legal provoca exclusão de ofício com salto " +
          `tributário anual estimado de ${formatBrlFromCents(saltoC)}.`,
        impactoCents: saltoC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "LC nº 123/2006 arts. 17 V e 29-31",
      });
      parcStatus = "critico";
    } else {
      addRisk({
        codigo: "RISCO_DIVIDA_DAS_ATRASO",
        severidade: "alto",
        titulo: "Débitos de DAS em atraso expõem CNPJ a exclusão futura",
        resumo:
          `Dívida consolidada estimada em ${formatBrlFromCents(divConsC)}; ` +
          "inadimplência recorrente bloqueia CND e motiva Termo de Exclusão.",
        impactoCents: saltoC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "LC nº 123/2006 art. 21 §§ 15-24 e Lei nº 9.430/1996 art. 61",
      });
      parcStatus = "atencao";
    }

    if (econParcC > 0n) {
      addEconomy({
        codigo: "ECON_PARCELAMENTO_TRANSACAO_PGFN",
        titulo: "Desconto em transação/parcelamento PGFN frente à cobrança cheia",
        resumo:
          `Modalidade recomendada (${parcRes.modalidade_recomendada}) pode abater até ` +
          `${formatBrlFromCents(econParcC)} em multas/juros.`,
        impactoCents: econParcC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "Lei nº 13.988/2020 (Transação Tributária PGFN)",
      });
    }

    modulos.push({
      tool_id: "parcelamento-dividas",
      titulo: "20. Dívidas DAS & Exclusão",
      aplicavel: true,
      status: parcStatus,
      indicador_chave: `Consolidado: ${formatBrlFromCents(divConsC)}`,
      resumo: `Recomendado: ${parcRes.modalidade_recomendada}`,
      deep_link_fragment: parcFrag,
    });
  }

  // M14: Calendário de Obrigações (sempre executado)
  const isComIndCal =
    atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas";
  const calPayload = {
    porte_perfil: enquadramento,
    ano_calendario: anoCal,
    possui_empregado: qtdEmp > 0,
    atividade_comercio_icms: isComIndCal,
    atividade_servicos_iss: !isComIndCal,
    optante_hibrido_ibs_cbs: false,
    vende_para_governo: vendeGov,
    sujeito_fator_r: atividade === "servicos_anexo_5_fator_r",
    possui_perdao_lc238: isMei && mesesPerdoados > 0,
    dias_antecedencia_alerta: 3,
    incluir_alerta_vespera: true,
  };
  const calFrag = encodeShareFragmentLocal("calendario-obrigacoes", refDateIso, calPayload);
  const calRes = evaluateCalendarioObrigacoes(calPayload, paramsPayload, refDateIso);
  collectMeta(calRes);

  const maedMinC = toCents(calRes.multa_minima_declaracao_atraso);
  if (calRes.eventos_criticos > 0) {
    addRisk({
      codigo: "RISCO_OBRIGACOES_DET_NFSE_2027",
      severidade: "baixo",
      titulo: "Agenda de obrigações críticas (DAS, DASN/DEFIS, DET & NFS-e)",
      resumo:
        `${calRes.eventos_criticos} marco(s) crítico(s) em ${calRes.ano_calendario} ` +
        `(multa mínima por atraso na declaração: ${formatBrlFromCents(maedMinC)}).`,
      impactoCents: maedMinC,
      modulo_origem: "calendario-obrigacoes",
      deep_link_fragment: calFrag,
      base_legal: "Res. CGSN nº 140/2018 e Decreto nº 11.905/2024 (DET)",
    });
  }
  modulos.push({
    tool_id: "calendario-obrigacoes",
    titulo: "23. Calendário .ics, DET & NFS-e",
    aplicavel: true,
    status: "ok",
    indicador_chave: `${calRes.total_eventos} eventos (${calRes.eventos_criticos} críticos)`,
    resumo: `DAS-MEI ref.: ${formatBrlFromCents(toCents(calRes.das_mensal_estimado_mei))}/mês`,
    deep_link_fragment: calFrag,
  });

  // Ranqueamento determinístico
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const todosRiscosSorted = [...riscos].sort((a, b) => {
    const dr = RAIO_X_SEV_RANK[b.severidade] - RAIO_X_SEV_RANK[a.severidade];
    if (dr !== 0) return dr;
    if (b._impactCents !== a._impactCents) return b._impactCents > a._impactCents ? 1 : -1;
    return cmpStr(a.codigo, b.codigo);
  });
  const todasEconomiasSorted = [...economias].sort((a, b) => {
    if (b._impactCents !== a._impactCents) return b._impactCents > a._impactCents ? 1 : -1;
    const dr = RAIO_X_SEV_RANK[b.severidade] - RAIO_X_SEV_RANK[a.severidade];
    if (dr !== 0) return dr;
    return cmpStr(a.codigo, b.codigo);
  });

  const stripPrivate = (arr) =>
    arr.map(({ _impactCents, ...publicFields }) => publicFields);

  const todosRiscos = stripPrivate(todosRiscosSorted);
  const todasEconomias = stripPrivate(todasEconomiasSorted);
  const top3RiscosSorted = todosRiscosSorted.slice(0, 3);
  const top3EconomiasSorted = todasEconomiasSorted.slice(0, 3);
  const top3Riscos = stripPrivate(top3RiscosSorted);
  const top3Economias = stripPrivate(top3EconomiasSorted);

  let riscoTop3C = 0n;
  for (const r of top3RiscosSorted) riscoTop3C += r._impactCents;
  let econTop3C = 0n;
  for (const e of top3EconomiasSorted) econTop3C += e._impactCents;

  let score = 100;
  for (const r of todosRiscosSorted) {
    score -= RAIO_X_SEV_DEDUCTION[r.severidade];
  }
  score = Math.max(0, Math.min(100, score));

  const hasCrit = todosRiscosSorted.some((r) => r.severidade === "critico");
  const hasAlto = todosRiscosSorted.some((r) => r.severidade === "alto");
  const saudeGeral =
    hasCrit || score < 50 ? "critico" : hasAlto || score < 80 ? "atencao" : "saudavel";

  const seenPrazos = new Set();
  const prazosUnicos = [];
  for (const p of subPrazos) {
    const key = `${p.descricao}::${p.data_limite || ""}`;
    if (!seenPrazos.has(key)) {
      seenPrazos.add(key);
      prazosUnicos.push(p);
    }
  }
  const proximosPrazos = prazosUnicos.slice(0, 6);

  const baseCits = [
    {
      norma: "LC nº 123/2006",
      dispositivo: "arts. 18, 18-A, 18-B, 18-C, 29-31 e 48",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo: "Estatuto Nacional da Microempresa, EPP e Microempreendedor Individual.",
    },
    {
      norma: "LC nº 238/2026 e Res. CGSN nº 190/195/196/198/2026",
      dispositivo: "Transição 2026-2028 e reforma tributária do Simples/MEI",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo: "Parâmetros versionados de teto, 2 empregados, perdão federal e opções híbridas.",
    },
  ];
  const seenCits = new Set();
  const fundamentoLegal = [];
  for (const cit of [...baseCits, ...subCitations]) {
    const ck = `${cit.norma}::${cit.dispositivo}`;
    if (!seenCits.has(ck)) {
      seenCits.add(ck);
      fundamentoLegal.push(cit);
    }
    if (fundamentoLegal.length >= 12) break;
  }

  const seenAcoes = new Set();
  const passosPraticos = [];
  for (const r of top3Riscos) {
    passosPraticos.push({
      ordem: passosPraticos.length + 1,
      canal: `Módulo mei-br (${r.modulo_origem})`,
      acao: `Tratar risco [${r.severidade.toUpperCase()}]: ${r.titulo}`,
      documentos_sugeridos: [r.base_legal],
      url_oficial: `https://vstiago.github.io/mei-br/${r.deep_link_fragment}`,
    });
  }
  for (const e of top3Economias) {
    const valC = toCents(e.impacto_financeiro_anual_brl);
    passosPraticos.push({
      ordem: passosPraticos.length + 1,
      canal: `Módulo mei-br (${e.modulo_origem})`,
      acao: `Capturar economia de ${formatBrlFromCents(valC)}/ano: ${e.titulo}`,
      documentos_sugeridos: [e.base_legal],
      url_oficial: `https://vstiago.github.io/mei-br/${e.deep_link_fragment}`,
    });
  }
  for (const st of subSteps) {
    if (passosPraticos.length >= 10) break;
    if (!seenAcoes.has(st.acao)) {
      seenAcoes.add(st.acao);
      passosPraticos.push({
        ordem: passosPraticos.length + 1,
        canal: st.canal,
        acao: st.acao,
        documentos_sugeridos: st.documentos_sugeridos,
        url_oficial: st.url_oficial,
      });
    }
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Diagnóstico calculado com parâmetros provisórios (${params.meta.version}, vigência ` +
        `${refDateIso}). Confirme sanção/vigência final antes de alterar enquadramento.`,
    );
  }
  if (saudeGeral === "critico") {
    alertas.push(
      `ATENÇÃO CRÍTICA: Score ${score}/100 com ${todosRiscos.length} risco(s) apontado(s). ` +
        "Priorize os Top 3 Riscos Urgentes para evitar exclusão retroativa ou multas.",
    );
  } else if (saudeGeral === "atencao") {
    alertas.push(
      `Estado de atenção (Score ${score}/100): acompanhe prazos fiscais e avalie as ` +
        "economias identificadas antes do próximo fechamento de competência.",
    );
  } else {
    alertas.push(
      `Saúde fiscal regular (Score ${score}/100): mantenha DAS, DET e Relatório Mensal ` +
        "em dia e monitore periodicamente os limites anuais.",
    );
  }
  if (pctStMonoC > 0n && isMei && desenqRes !== null && desenqRes.status === "regular") {
    alertas.push(
      "No MEI regular o DAS é fixo, portanto a segregação PGDAS-D passa a gerar " +
        "economia direta apenas em caso de migração ou desenquadramento para ME.",
    );
  }

  const linhasMinuta = [
    "DOSSIE UNIFICADO RAIO-X MEI/ME (ZERO-PII) — ENCAMINHAMENTO AO CONTADOR",
    "Identificacao: [PREENCHER NOME/RAZAO SOCIAL E CNPJ APENAS FORA DA FERRAMENTA]",
    `Tabela normativa: ${params.meta.version} (ref. ${refDateIso}) | ` +
      `Perfil: ${RAIO_X_ENQUADRAMENTO_LABELS[enquadramento]} | ` +
      `Atividade: ${RAIO_X_ATIVIDADE_LABELS[atividade]}`,
    `Receita bruta 12m: ${formatBrlFromCents(fat12mClampedC)} (${formatBrlFromCents(fatMensalC)}/mes) | ` +
      `Compras/ano: ${formatBrlFromCents(comprasC)} | Despesas/ano: ${formatBrlFromCents(despesasC)}`,
    `Score Saude Fiscal: ${score}/100 (${saudeGeral.toUpperCase()}) | ` +
      `Modulos executados: ${modulos.length} | Riscos: ${todosRiscos.length} | ` +
      `Economias: ${todasEconomias.length}`,
    "",
    "TOP 3 RISCOS URGENTES:",
  ];
  if (top3Riscos.length > 0) {
    top3Riscos.forEach((r, idx) => {
      const impStr = formatBrlFromCents(toCents(r.impacto_financeiro_anual_brl));
      linhasMinuta.push(
        `${idx + 1}. [${r.severidade.toUpperCase()}] ${r.titulo} — Impacto est.: ${impStr} (${r.base_legal})`,
      );
    });
  } else {
    linhasMinuta.push("1. Nenhum risco critico ou alto identificado nos dados informados.");
  }

  linhasMinuta.push("");
  linhasMinuta.push("TOP 3 ECONOMIAS IMEDIATAS EM R$:");
  if (top3Economias.length > 0) {
    top3Economias.forEach((e, idx) => {
      const impStr = formatBrlFromCents(toCents(e.impacto_financeiro_anual_brl));
      linhasMinuta.push(
        `${idx + 1}. ${e.titulo} — Ganho est.: ${impStr}/ano (${e.base_legal})`,
      );
    });
  } else {
    linhasMinuta.push(
      "1. Nenhuma economia tributaria adicional identificada para os parametros atuais.",
    );
  }
  linhasMinuta.push("");
  linhasMinuta.push(
    "AVISO: Dossie sintetico gerado offline sem envio ou coleta de PII. Conferir no e-CAC/PGMEI.",
  );

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    data_referencia_utilizada: refDateIso,
    enquadramento,
    atividade_principal: atividade,
    faturamento_12m: centsToFixed(fat12mClampedC),
    faturamento_mensal_medio: centsToFixed(fatMensalC),
    score_saude_fiscal: score,
    saude_geral: saudeGeral,
    total_modulos_executados: modulos.length,
    total_riscos_identificados: todosRiscos.length,
    total_economias_identificadas: todasEconomias.length,
    risco_financeiro_anual_top3: centsToFixed(riscoTop3C),
    economia_potencial_anual_top3: centsToFixed(econTop3C),
    top_3_riscos: top3Riscos,
    top_3_economias: top3Economias,
    todos_riscos: todosRiscos,
    todas_economias: todasEconomias,
    modulos,
    proximos_prazos_criticos: proximosPrazos,
    minuta_dossie_contador: linhasMinuta.join("\n"),
    alertas,
    prazos: prazosUnicos.slice(0, 12),
    passos_praticos: passosPraticos,
    fundamento_legal: fundamentoLegal,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}



