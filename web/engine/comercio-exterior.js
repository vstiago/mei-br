/**
 * Ferramenta 27: Importação de Produtos (RTS/Importa Fácil, DUIMP, NCM offline e 5 Regimes).
 * Espelha campo a campo e centavo a centavo `src/mei_br/rules/importacao_produtos.py`.
 */

import {
  AVISO_LEGAL_MEI,
  centsToFixed,
  clampInt,
  divHalfUpBigInt,
  formatBrlFromCents,
  mulScaledHalfUp,
  normalizeNonNegCents,
  normalizeSearchText,
  parseDecimalParts,
  selectParams,
  toCents,
} from "./core.js";

const SCALE_6 = 1000000n;
const REGIME_SPECS = [
  ["mei", "MEI (SIMEI)"],
  ["me_simples_unificado", "Simples Nacional (Unificado)"],
  ["me_simples_hibrido", "Simples Nacional (Híbrido LC 214)"],
  ["lucro_presumido", "Lucro Presumido"],
  ["lucro_real", "Lucro Real"],
];
const VALID_REGIMES = new Set(REGIME_SPECS.map((pair) => pair[0]));
const VALID_MODALIDADES = new Set(["auto", "rts_importa_facil", "formal_duimp"]);
const VALID_VIAS = new Set([
  "aereo",
  "maritimo",
  "courier_expresso",
  "postal_correios",
  "rodoviario",
]);
const VALID_MOEDAS = new Set(["USD", "EUR", "CNY", "GBP"]);
const VALID_DESTINACOES = new Set(["revenda", "insumo_industrializacao", "uso_consumo_ativo"]);
const VALID_FASES = new Set(["atual_vigente", "transicao_2027", "pleno_2033"]);

const DEFAULT_II_PCT_CENTS = 1440n;
const DEFAULT_IPI_PCT_CENTS = 0n;
const DEFAULT_USD_REF_CENTS = 580n;

function toScaledRate6(raw) {
  const { sign, intVal, scale } = parseDecimalParts(raw);
  if (scale <= 6) {
    return sign * intVal * 10n ** BigInt(6 - scale);
  }
  return sign * divHalfUpBigInt(intVal, 10n ** BigInt(scale - 6));
}

function pctCentsToScaled6(pctCents) {
  // 16.00% -> 1600n -> 0.160000 -> 160000n
  return pctCents * 100n;
}

function rateScaled6ToPctCents(rateS) {
  // 0.180000 -> 180000n -> 18.00% -> 1800n
  return divHalfUpBigInt(rateS * 10000n, SCALE_6);
}

function hasOverrideValue(val) {
  return val !== undefined && val !== null && val !== "";
}

function toMatchResumo(item) {
  return {
    ncm: String(item.ncm),
    ncm_formatado: String(item.ncm_formatado),
    capitulo: String(item.capitulo),
    categoria: String(item.categoria),
    descricao: String(item.descricao),
    ii_pct: centsToFixed(toCents(item.ii_pct)),
    ipi_pct: centsToFixed(toCents(item.ipi_pct)),
    pis_imp_pct: centsToFixed(toCents(item.pis_imp_pct)),
    cofins_imp_pct: centsToFixed(toCents(item.cofins_imp_pct)),
    cofins_adicional_pct: centsToFixed(toCents(item.cofins_adicional_pct)),
    imune_livros: Boolean(item.imune_livros),
    orgaos_anuentes: Array.isArray(item.orgaos_anuentes) ? [...item.orgaos_anuentes] : [],
    observacao: String(item.observacao ?? ""),
  };
}

export function computeTaxaSiscomexCents(adicoes, cfg) {
  const n = Math.max(1, Number.parseInt(String(adicoes ?? 1), 10) || 1);
  let totalC = toCents(cfg.taxa_siscomex_declaracao_brl);
  const t1 = Math.min(n, 2);
  const t2 = Math.min(Math.max(n - 2, 0), 3);
  const t3 = Math.min(Math.max(n - 5, 0), 5);
  const t4 = Math.min(Math.max(n - 10, 0), 10);
  const t5 = Math.min(Math.max(n - 20, 0), 30);
  const t6 = Math.max(n - 50, 0);
  totalC += toCents(cfg.taxa_siscomex_adicao_1_2_brl) * BigInt(t1);
  totalC += toCents(cfg.taxa_siscomex_adicao_3_5_brl) * BigInt(t2);
  totalC += toCents(cfg.taxa_siscomex_adicao_6_10_brl) * BigInt(t3);
  totalC += toCents(cfg.taxa_siscomex_adicao_11_20_brl) * BigInt(t4);
  totalC += toCents(cfg.taxa_siscomex_adicao_21_50_brl) * BigInt(t5);
  totalC += toCents(cfg.taxa_siscomex_adicao_51_plus_brl) * BigInt(t6);
  return totalC;
}

export function lookupNcmComex(consulta, catalog, limit = 5) {
  const rawQuery = String(consulta ?? "");
  const queryNorm = normalizeSearchText(rawQuery);
  if (!queryNorm) {
    return { match: null, suggestions: [] };
  }
  const queryDigits = rawQuery.replace(/\D+/g, "");
  const stopWords = new Set([
    "a",
    "o",
    "as",
    "os",
    "e",
    "de",
    "da",
    "do",
    "das",
    "dos",
    "em",
    "para",
    "com",
  ]);
  const queryTokens = queryNorm
    .split(" ")
    .filter((tok) => tok && !stopWords.has(tok) && tok.length >= 2);
  const items = Array.isArray(catalog?.itens) ? catalog.itens : [];

  const scored = [];
  for (const item of items) {
    let score = 0;
    const itemNcm = String(item.ncm ?? "");
    if (queryDigits && queryDigits === itemNcm) {
      score = 1000;
    } else if (queryDigits && queryDigits.length >= 2 && itemNcm.startsWith(queryDigits)) {
      score = 600 + queryDigits.length;
    } else {
      const aliasesNorm = (Array.isArray(item.aliases) ? item.aliases : []).map((a) =>
        normalizeSearchText(a),
      );
      const descNorm = normalizeSearchText(item.descricao);
      const catNorm = normalizeSearchText(item.categoria);
      const haystack = `${descNorm} ${catNorm} ${aliasesNorm.join(" ")}`;
      if (aliasesNorm.includes(queryNorm)) {
        score = 450;
      } else if (queryNorm.length >= 2 && aliasesNorm.some((a) => a.includes(queryNorm))) {
        score = 300;
      } else if (
        queryNorm.length >= 2 &&
        (descNorm.includes(queryNorm) || catNorm.includes(queryNorm))
      ) {
        score = 220;
      } else if (queryTokens.length > 0) {
        let hits = 0;
        for (const tok of queryTokens) {
          if (haystack.includes(tok)) hits += 1;
        }
        if (hits === queryTokens.length) {
          score = 120 + hits * 10;
        } else if (hits > 0) {
          score = 40 + hits * 10;
        }
      }
    }
    if (score > 0) {
      scored.push({ score, ncm: itemNcm, item });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.ncm < b.ncm ? -1 : a.ncm > b.ncm ? 1 : 0;
  });

  const matches = scored.slice(0, limit).map((row) => toMatchResumo(row.item));
  return { match: matches.length > 0 ? matches[0] : null, suggestions: matches };
}

function buildRegimeCreditSummary({
  regime,
  rotulo,
  destinacao,
  desembolsoTotalC,
  qtdBig,
  icmsC,
  ipiC,
  pisC,
  cofinsC,
  cbsC,
  ibsC,
  baselineCustoEfetivoC,
}) {
  const comercialOuInd = destinacao !== "uso_consumo_ativo";
  const credIcmsC =
    (regime === "lucro_presumido" || regime === "lucro_real") && comercialOuInd ? icmsC : 0n;
  const credIpiC =
    (regime === "lucro_presumido" || regime === "lucro_real") && comercialOuInd ? ipiC : 0n;
  const credPisCofinsC = regime === "lucro_real" && comercialOuInd ? pisC + cofinsC : 0n;
  const credIbsCbsC =
    regime === "me_simples_hibrido" || regime === "lucro_presumido" || regime === "lucro_real"
      ? cbsC + ibsC
      : 0n;
  const creditosTotaisC = credIcmsC + credIpiC + credPisCofinsC + credIbsCbsC;
  const rawEfetivoC = desembolsoTotalC - creditosTotaisC;
  const custoEfetivoC = rawEfetivoC > 0n ? rawEfetivoC : 0n;
  const custoUnitC = divHalfUpBigInt(custoEfetivoC, qtdBig);
  const economiaVsSuC = baselineCustoEfetivoC - custoEfetivoC;

  let obs;
  if (regime === "mei") {
    obs = "Sem créditos de entrada; atenção à trava anual de 80% de compras.";
  } else if (regime === "me_simples_unificado") {
    obs = "Tributos de entrada pagos fora do DAS sem crédito; base de comparação.";
  } else if (regime === "me_simples_hibrido") {
    obs =
      credIbsCbsC > 0n
        ? "Recupera crédito de IBS/CBS na apuração por fora (LC 214/2025)."
        : "Sem crédito de IBS/CBS na fase legada (2026); ganho surge em 2027+.";
  } else if (regime === "lucro_presumido") {
    obs =
      credIcmsC + credIpiC + credIbsCbsC > 0n
        ? "Credita ICMS, IPI (se revenda/insumo) e IBS/CBS; sem crédito de PIS/COFINS."
        : "Uso/consumo ou ativo imobilizado restringe crédito de ICMS/IPI.";
  } else {
    obs =
      credPisCofinsC + credIbsCbsC > 0n
        ? "Aproveita créditos de ICMS, IPI, PIS/COFINS (exclui adicional 1%) e IBS/CBS."
        : "Verifique aproveitamento de créditos conforme destinação do bem.";
  }

  return {
    regime,
    rotulo,
    desembolso_desembaraco_brl: centsToFixed(desembolsoTotalC),
    credito_icms_brl: centsToFixed(credIcmsC),
    credito_ipi_brl: centsToFixed(credIpiC),
    credito_pis_cofins_brl: centsToFixed(credPisCofinsC),
    credito_ibs_cbs_brl: centsToFixed(credIbsCbsC),
    creditos_totais_brl: centsToFixed(creditosTotaisC),
    custo_efetivo_total_brl: centsToFixed(custoEfetivoC),
    custo_efetivo_unitario_brl: centsToFixed(custoUnitC),
    economia_vs_simples_unificado_brl: centsToFixed(economiaVsSuC),
    observacao: obs,
    _custoEfetivoC: custoEfetivoC,
    _creditosTotaisC: creditosTotaisC,
    _custoUnitC: custoUnitC,
  };
}

export function evaluateImportacaoProdutos(
  rawInput,
  paramsPayload,
  ncmCatalog,
  referenceDate = null,
) {
  const params = selectParams(paramsPayload, referenceDate);
  const cfg = params.comercio_exterior;
  const dcfg = params.difal_icms;
  const rt = params.reforma_tributaria;
  const mei = params.mei;

  const regimeRaw = String(rawInput?.regime_tributario ?? "me_simples_unificado");
  const regime = VALID_REGIMES.has(regimeRaw) ? regimeRaw : "me_simples_unificado";
  const modRaw = String(rawInput?.modalidade ?? "auto");
  const modalidade = VALID_MODALIDADES.has(modRaw) ? modRaw : "auto";
  const viaRaw = String(rawInput?.via_transporte ?? "aereo");
  const via = VALID_VIAS.has(viaRaw) ? viaRaw : "aereo";
  const moedaRaw = String(rawInput?.moeda ?? "USD").toUpperCase();
  const moeda = VALID_MOEDAS.has(moedaRaw) ? moedaRaw : "USD";
  const ufRaw = String(rawInput?.uf_destino ?? "SP").toUpperCase();
  const ufDestino = Object.hasOwn(dcfg.aliquotas_internas_uf, ufRaw) ? ufRaw : "SP";
  const incluirFecp =
    rawInput?.incluir_fecp_destino === undefined ? true : Boolean(rawInput.incluir_fecp_destino);
  const destRaw = String(rawInput?.destinacao ?? "revenda");
  const destinacao = VALID_DESTINACOES.has(destRaw) ? destRaw : "revenda";
  const faseRaw = String(rawInput?.fase_reforma ?? "atual_vigente");
  const faseReforma = VALID_FASES.has(faseRaw) ? faseRaw : "atual_vigente";

  const clampCents = (valC, minC, maxC) => (valC < minC ? minC : valC > maxC ? maxC : valC);

  const cotacaoRawC =
    rawInput?.cotacao_cambio === undefined || rawInput?.cotacao_cambio === null || rawInput?.cotacao_cambio === ""
      ? 580n
      : toCents(rawInput.cotacao_cambio);
  if (cotacaoRawC < 1n || cotacaoRawC > 5000n) {
    throw new Error("A cotação de câmbio deve estar entre R$ 0,01 e R$ 50,00.");
  }
  const cotacaoC = cotacaoRawC;
  let cotacaoUsdEfetivaC = cotacaoC;
  if (moeda !== "USD") {
    if (hasOverrideValue(rawInput?.cotacao_usd_referencia)) {
      const refC = toCents(rawInput.cotacao_usd_referencia);
      if (refC < 1n || refC > 5000n) {
        throw new Error("A cotação USD de referência deve estar entre R$ 0,01 e R$ 50,00.");
      }
      cotacaoUsdEfetivaC = refC;
    } else {
      cotacaoUsdEfetivaC = DEFAULT_USD_REF_CENTS;
    }
  }

  const fobRawC =
    rawInput?.valor_fob_moeda === undefined || rawInput?.valor_fob_moeda === null || rawInput?.valor_fob_moeda === ""
      ? 200000n
      : toCents(rawInput.valor_fob_moeda);
  if (fobRawC < 1n) {
    throw new Error("O valor FOB deve ser de pelo menos 0,01 na moeda informada.");
  }
  const fobMoedaC = fobRawC;
  const freteMoedaC = normalizeNonNegCents(rawInput?.frete_internacional_moeda, "300.00");
  const seguroMoedaC = normalizeNonNegCents(rawInput?.seguro_internacional_moeda, "20.00");
  const qtd = clampInt(rawInput?.quantidade_unidades, 100, 1, 10000000);
  const qtdBig = BigInt(qtd);

  const fobBrlC = divHalfUpBigInt(fobMoedaC * cotacaoC, 100n);
  if (fobBrlC < 1n) {
    throw new Error(
      "Valor FOB convertido em reais (valor_fob_moeda * cotacao_cambio) deve ser pelo menos R$ 0,01.",
    );
  }
  const freteBrlC = divHalfUpBigInt(freteMoedaC * cotacaoC, 100n);
  const seguroBrlC = divHalfUpBigInt(seguroMoedaC * cotacaoC, 100n);
  const cifBrlC = fobBrlC + freteBrlC + seguroBrlC;
  const cifUsdC =
    moeda === "USD"
      ? fobMoedaC + freteMoedaC + seguroMoedaC
      : cotacaoUsdEfetivaC > 0n
        ? divHalfUpBigInt(cifBrlC * 100n, cotacaoUsdEfetivaC)
        : 0n;

  const spreadPctC = clampCents(normalizeNonNegCents(rawInput?.spread_cambio_pct, "1.50"), 0n, 2000n);
  const iofPctC = clampCents(normalizeNonNegCents(rawInput?.iof_cambio_pct, "0.38"), 0n, 1000n);
  const custoSpreadC = divHalfUpBigInt(cifBrlC * spreadPctC, 10000n);
  const custoIofC = divHalfUpBigInt(cifBrlC * iofPctC, 10000n);
  const custoCambioC = custoSpreadC + custoIofC;

  const { match: ncmMatch, suggestions: ncmSugestoes } = lookupNcmComex(
    rawInput?.ncm_consulta ?? "",
    ncmCatalog,
    5,
  );

  const faseEfetiva =
    faseReforma === "atual_vigente"
      ? cfg.ibs_cbs_importacao_vigente
        ? "transicao_2027"
        : "legado_2026"
      : faseReforma;

  const limiteImportaFacilUsdC = toCents(cfg.limite_importa_facil_usd);
  const modalidadeEfetiva =
    modalidade === "auto"
      ? (via === "postal_correios" || via === "courier_expresso") &&
        cifUsdC <= limiteImportaFacilUsdC
        ? "rts_importa_facil"
        : "formal_duimp"
      : modalidade;

  const baseIiPctC = ncmMatch ? toCents(ncmMatch.ii_pct) : DEFAULT_II_PCT_CENTS;
  const baseIpiPctC = ncmMatch ? toCents(ncmMatch.ipi_pct) : DEFAULT_IPI_PCT_CENTS;
  const basePisPctC = ncmMatch
    ? toCents(ncmMatch.pis_imp_pct)
    : rateScaled6ToPctCents(toScaledRate6(cfg.aliquota_pis_importacao_padrao));
  const baseCofinsPctC = ncmMatch
    ? toCents(ncmMatch.cofins_imp_pct)
    : rateScaled6ToPctCents(toScaledRate6(cfg.aliquota_cofins_importacao_padrao));
  const baseCofinsAdicPctC = ncmMatch ? toCents(ncmMatch.cofins_adicional_pct) : 0n;

  const hasIiOverride = hasOverrideValue(rawInput?.aliquota_ii_pct);
  const hasIpiOverride = hasOverrideValue(rawInput?.aliquota_ipi_pct);
  const hasPisOverride = hasOverrideValue(rawInput?.aliquota_pis_importacao_pct);
  const hasCofinsOverride = hasOverrideValue(rawInput?.aliquota_cofins_importacao_pct);
  const hasCofinsAdicOverride = hasOverrideValue(rawInput?.aliquota_cofins_adicional_pct);
  const aliqIiPctC = hasIiOverride
    ? clampCents(toCents(rawInput.aliquota_ii_pct), 0n, 10000n)
    : baseIiPctC;
  const ipiZeradoEc132 =
    modalidadeEfetiva === "formal_duimp" &&
    (faseEfetiva === "transicao_2027" || faseEfetiva === "pleno_2033") &&
    !hasIpiOverride;
  const aliqIpiPctC = hasIpiOverride
    ? clampCents(toCents(rawInput.aliquota_ipi_pct), 0n, 10000n)
    : ipiZeradoEc132
      ? 0n
      : baseIpiPctC;
  const aliqPisPctC = hasPisOverride
    ? clampCents(toCents(rawInput.aliquota_pis_importacao_pct), 0n, 5000n)
    : basePisPctC;
  const aliqCofinsPctC = hasCofinsOverride
    ? clampCents(toCents(rawInput.aliquota_cofins_importacao_pct), 0n, 5000n)
    : baseCofinsPctC;
  const aliqCofinsAdicPctC = hasCofinsAdicOverride
    ? clampCents(toCents(rawInput.aliquota_cofins_adicional_pct), 0n, 2000n)
    : baseCofinsAdicPctC;

  const imuneLivros = Boolean(
    ncmMatch &&
      ncmMatch.imune_livros &&
      !(modalidadeEfetiva !== "rts_importa_facil" && hasIiOverride && aliqIiPctC > 0n),
  );
  const orgaosAnuentes = ncmMatch ? [...ncmMatch.orgaos_anuentes] : [];

  const icmsInternaS = toScaledRate6(dcfg.aliquotas_internas_uf[ufDestino]);
  const fecpRaw =
    incluirFecp && Object.hasOwn(dcfg.fecp_padrao_uf || {}, ufDestino)
      ? dcfg.fecp_padrao_uf[ufDestino]
      : "0.000";
  const fecpS = toScaledRate6(fecpRaw);
  const icmsTotalS = icmsInternaS + fecpS;
  if (icmsTotalS >= SCALE_6) {
    throw new Error("Alíquota total de ICMS + FECP deve ser inferior a 100%.");
  }

  const aliqIcmsInternaPctC = rateScaled6ToPctCents(icmsInternaS);
  const aliqFecpPctC = rateScaled6ToPctCents(fecpS);
  const aliqIcmsTotalPctC = rateScaled6ToPctCents(icmsTotalS);

  let cbsS = 0n;
  let ibsS = 0n;
  if (faseEfetiva === "transicao_2027") {
    cbsS = toScaledRate6(rt.cbs_aliquota_referencia);
    ibsS = toScaledRate6(rt.ibs_aliquota_referencia);
  } else if (faseEfetiva === "pleno_2033") {
    cbsS = toScaledRate6(rt.cbs_aliquota_plena_2033);
    ibsS = toScaledRate6(rt.ibs_aliquota_plena_2033);
  }
  const aliqCbsPctC = rateScaled6ToPctCents(cbsS);
  const aliqIbsPctC = rateScaled6ToPctCents(ibsS);

  const adicoes = clampInt(rawInput?.quantidade_adicoes_duimp, 1, 1, 200);
  const despesasC = normalizeNonNegCents(rawInput?.despesas_aduaneiras_brl, "0.00");
  const honorariosC = normalizeNonNegCents(
    rawInput?.honorarios_despachante_frete_interno_brl,
    "0.00",
  );

  let iiAplicadoPctC = 0n;
  let ipiAplicadoPctC = 0n;
  let pisAplicadoPctC = 0n;
  let cofinsAplicadoPctC = 0n;
  let cofinsAdicAplicadoPctC = 0n;

  let valorIiC = 0n;
  let valorIpiC = 0n;
  let valorPisC = 0n;
  let valorCofinsC = 0n;
  let valorCofinsAdicC = 0n;
  let valorAfrmmC = 0n;
  let valorTumC = 0n;
  let valorSiscomexC = 0n;
  let baseIcmsC = 0n;
  let valorIcmsC = 0n;
  let baseIbsCbsC = 0n;
  let valorCbsC = 0n;
  let valorIbsC = 0n;

  if (modalidadeEfetiva === "rts_importa_facil") {
    iiAplicadoPctC = imuneLivros ? 0n : rateScaled6ToPctCents(toScaledRate6(cfg.aliquota_ii_rts_pj));
    valorIiC = imuneLivros ? 0n : mulScaledHalfUp(cifBrlC, cfg.aliquota_ii_rts_pj);

    if (faseEfetiva !== "pleno_2033" && !imuneLivros) {
      const somaIcmsC = cifBrlC + valorIiC + despesasC;
      baseIcmsC = divHalfUpBigInt(somaIcmsC * SCALE_6, SCALE_6 - icmsTotalS);
      valorIcmsC = divHalfUpBigInt(baseIcmsC * icmsTotalS, SCALE_6);
    }
    if (faseEfetiva !== "legado_2026" && !imuneLivros) {
      baseIbsCbsC = cifBrlC + valorIiC + despesasC;
      valorCbsC = divHalfUpBigInt(baseIbsCbsC * cbsS, SCALE_6);
      valorIbsC = divHalfUpBigInt(baseIbsCbsC * ibsS, SCALE_6);
    }
  } else {
    iiAplicadoPctC = imuneLivros ? 0n : aliqIiPctC;
    ipiAplicadoPctC = imuneLivros ? 0n : aliqIpiPctC;
    valorIiC = imuneLivros ? 0n : divHalfUpBigInt(cifBrlC * pctCentsToScaled6(aliqIiPctC), SCALE_6);
    valorIpiC = imuneLivros
      ? 0n
      : divHalfUpBigInt((cifBrlC + valorIiC) * pctCentsToScaled6(aliqIpiPctC), SCALE_6);
    valorSiscomexC = computeTaxaSiscomexCents(adicoes, cfg);
    if (via === "maritimo") {
      valorAfrmmC = mulScaledHalfUp(freteBrlC, cfg.aliquota_afrmm_longo_curso);
      valorTumC = toCents(cfg.tum_mercante_brl);
    }

    if (faseEfetiva === "legado_2026") {
      pisAplicadoPctC = imuneLivros ? 0n : aliqPisPctC;
      cofinsAplicadoPctC = imuneLivros ? 0n : aliqCofinsPctC;
      cofinsAdicAplicadoPctC = imuneLivros ? 0n : aliqCofinsAdicPctC;
      valorPisC = imuneLivros
        ? 0n
        : divHalfUpBigInt(cifBrlC * pctCentsToScaled6(aliqPisPctC), SCALE_6);
      valorCofinsC = imuneLivros
        ? 0n
        : divHalfUpBigInt(cifBrlC * pctCentsToScaled6(aliqCofinsPctC), SCALE_6);
      valorCofinsAdicC = imuneLivros
        ? 0n
        : divHalfUpBigInt(cifBrlC * pctCentsToScaled6(aliqCofinsAdicPctC), SCALE_6);
    } else if (imuneLivros) {
      baseIbsCbsC = 0n;
      valorCbsC = 0n;
      valorIbsC = 0n;
    } else {
      baseIbsCbsC = cifBrlC + valorIiC + valorSiscomexC + valorAfrmmC + valorTumC + despesasC;
      valorCbsC = divHalfUpBigInt(baseIbsCbsC * cbsS, SCALE_6);
      valorIbsC = divHalfUpBigInt(baseIbsCbsC * ibsS, SCALE_6);
    }

    if (faseEfetiva !== "pleno_2033" && !imuneLivros) {
      const somaIcmsC =
        cifBrlC +
        valorIiC +
        valorIpiC +
        valorPisC +
        valorCofinsC +
        valorCofinsAdicC +
        valorSiscomexC +
        valorAfrmmC +
        valorTumC +
        despesasC;
      baseIcmsC = divHalfUpBigInt(somaIcmsC * SCALE_6, SCALE_6 - icmsTotalS);
      valorIcmsC = divHalfUpBigInt(baseIcmsC * icmsTotalS, SCALE_6);
    }
  }

  const totalTributosC =
    valorIiC +
    valorIpiC +
    valorPisC +
    valorCofinsC +
    valorCofinsAdicC +
    valorAfrmmC +
    valorTumC +
    valorSiscomexC +
    valorIcmsC +
    valorCbsC +
    valorIbsC;
  const desembolsoTotalC = cifBrlC + custoCambioC + totalTributosC + despesasC + honorariosC;
  const desembolsoUnitC = divHalfUpBigInt(desembolsoTotalC, qtdBig);

  const compWithInternals = REGIME_SPECS.map(([regKey, regLabel]) =>
    buildRegimeCreditSummary({
      regime: regKey,
      rotulo: regLabel,
      destinacao,
      desembolsoTotalC,
      qtdBig,
      icmsC: valorIcmsC,
      ipiC: valorIpiC,
      pisC: valorPisC,
      cofinsC: valorCofinsC,
      cbsC: valorCbsC,
      ibsC: valorIbsC,
      baselineCustoEfetivoC: desembolsoTotalC,
    }),
  );

  const selectedComp = compWithInternals.find((c) => c.regime === regime) ?? compWithInternals[1];
  let bestComp = compWithInternals[0];
  for (const cand of compWithInternals) {
    if (cand._custoEfetivoC < bestComp._custoEfetivoC) {
      bestComp = cand;
    }
  }

  const comparativoRegimes = compWithInternals.map(
    ({ _custoEfetivoC, _creditosTotaisC, _custoUnitC, ...pub }) => pub,
  );

  const creditosRegimeC = selectedComp._creditosTotaisC;
  const custoEfetivoTotalC = selectedComp._custoEfetivoC;
  const custoEfetivoUnitC = selectedComp._custoUnitC;
  const multiplicadorC = fobBrlC > 0n ? divHalfUpBigInt(custoEfetivoTotalC * 100n, fobBrlC) : 0n;
  const cargaSobreCifPctC = cifBrlC > 0n ? divHalfUpBigInt(totalTributosC * 10000n, cifBrlC) : 0n;

  const opsSemestre = clampInt(rawInput?.operacoes_semestre_estimadas, 1, 1, 100);
  const volumeSemestralUsdC = cifUsdC * BigInt(opsSemestre);
  const radar1UsdC = toCents(cfg.radar_limitada_1_usd);
  const radar2UsdC = toCents(cfg.radar_limitada_2_usd);

  const rtsAcimaTeto =
    modalidadeEfetiva === "rts_importa_facil" && cifUsdC > limiteImportaFacilUsdC;
  const rtsModalIncompativel =
    modalidadeEfetiva === "rts_importa_facil" &&
    via !== "postal_correios" &&
    via !== "courier_expresso";

  let radarModalidade;
  let exigeRadar;
  if (modalidadeEfetiva === "rts_importa_facil" && !rtsAcimaTeto && !rtsModalIncompativel) {
    radarModalidade = "dispensado_importa_facil";
    exigeRadar = false;
  } else if (volumeSemestralUsdC <= radar1UsdC) {
    radarModalidade = "limitada_50k";
    exigeRadar = true;
  } else if (volumeSemestralUsdC <= radar2UsdC) {
    radarModalidade = "limitada_150k";
    exigeRadar = true;
  } else {
    radarModalidade = "ilimitada";
    exigeRadar = true;
  }

  const fatMeiC = hasOverrideValue(rawInput?.faturamento_anual_mei_estimado)
    ? normalizeNonNegCents(rawInput.faturamento_anual_mei_estimado, mei.limite_anual_geral)
    : toCents(mei.limite_anual_geral);
  const comprasJaC = normalizeNonNegCents(rawInput?.compras_ano_ja_realizadas_brl, "0.00");
  const comprasProjetadasC = comprasJaC + desembolsoTotalC;
  const teto80C = mulScaledHalfUp(fatMeiC, mei.limite_compras_pct);
  const pctComprasC = fatMeiC > 0n ? divHalfUpBigInt(comprasProjetadasC * 10000n, fatMeiC) : 0n;
  const excede80 = comprasProjetadasC > teto80C;

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): confira o salário mínimo ` +
        `(${formatBrlFromCents(toCents(params.salario_minimo.valor))}), teto MEI ` +
        `(${formatBrlFromCents(toCents(mei.limite_anual_geral))}) e alíquotas de IBS/CBS antes da operação.`,
    );
  }
  if (imuneLivros) {
    alertas.push(
      "IMUNIDADE CONSTITUCIONAL (CF art. 150, VI, 'd'): livros, jornais e periódicos " +
        "são imunes a II, IPI, ICMS e IBS/CBS (e alíquota zero de PIS/COFINS-Imp., " +
        "Lei nº 10.865/2004 art. 8º § 12, XII).",
    );
  }
  if (modalidadeEfetiva === "rts_importa_facil") {
    if (rtsModalIncompativel) {
      alertas.push(
        "MODAL INCOMPATÍVEL COM IMPORTA FÁCIL / RTS: remessa simplificada (DL 1.804/1980, " +
          "IN RFB 1.737/2017) vale apenas para Correios ou courier expresso. Carga " +
          "marítima, aérea ou rodoviária exige DUIMP formal e Radar Siscomex.",
      );
    }
    if (rtsAcimaTeto) {
      alertas.push(
        `ACIMA DO TETO DO IMPORTA FÁCIL (US$ ${centsToFixed(limiteImportaFacilUsdC)}): ` +
          `valor aduaneiro estimado em US$ ${centsToFixed(cifUsdC)} exige migrar para importação formal ` +
          "(DUIMP no Portal Único Siscomex com Radar).",
      );
    } else if (!rtsModalIncompativel) {
      alertas.push(
        "IMPORTA FÁCIL / RTS (ISENTO DE RADAR): até US$ 3.000,00 CIF via Correios/courier, " +
          "o CNPJ dispensa habilitação no Radar Siscomex, mas paga II fixo de 60% sem a " +
          "faixa de US$ 50 de sites certificados.",
      );
    }
    if (
      hasIiOverride ||
      hasIpiOverride ||
      hasPisOverride ||
      hasCofinsOverride ||
      hasCofinsAdicOverride
    ) {
      alertas.push(
        "ALÍQUOTAS PERSONALIZADAS IGNORADAS NO RTS: a tributação simplificada aplica " +
          "II fixo de 60% (ou 0% para livros imunes) sem IPI/PIS/COFINS.",
      );
    }
  } else {
    alertas.push(
      `RADAR SISCOMEX OBRIGATÓRIO (${radarModalidade}): volume semestral estimado de ` +
        `US$ ${centsToFixed(volumeSemestralUsdC)}. Habilitação GRATUITA no Portal Único Siscomex (.gov.br).`,
    );
    if (ipiZeradoEc132) {
      alertas.push(
        "IPI ZERADO NA REFORMA (EC nº 132/2023, ADCT art. 126, III, 'a'): a partir de " +
          "2027, o IPI cai a zero exceto para produtos com industrialização na Zona Franca " +
          "de Manaus (informe uma alíquota de IPI personalizada caso aplicável).",
      );
    }
    if (
      faseEfetiva !== "legado_2026" &&
      (hasPisOverride || hasCofinsOverride || hasCofinsAdicOverride)
    ) {
      alertas.push(
        "PIS/COFINS-IMPORTAÇÃO IGNORADOS EM 2027+: nesta fase da reforma, PIS e COFINS " +
          "foram substituídos pela CBS/IBS-Importação.",
      );
    }
  }
  if (faseEfetiva === "transicao_2027" && !cfg.ibs_cbs_importacao_vigente) {
    alertas.push(
      `TABELA ${params.meta.version} PARA CENÁRIO 2027: simulação usou CBS de ` +
        `${centsToFixed(aliqCbsPctC)}%; altere a data de referência para 2027-01-15 para aplicar a ` +
        "alíquota de 10,40% (Res. Senado nº 61/2026).",
    );
  }
  if (regime === "mei") {
    alertas.push(
      "RISCO PF x PJ (DESCAMINHO): nunca importe no CPF para revender no MEI. Sem DI/DUIMP " +
        "ou RTS no CNPJ não há nota fiscal de entrada regular, gerando risco de apreensão.",
    );
    if (excede80) {
      alertas.push(
        `ALERTA TRAVA DE 80% DO MEI (Res. CGSN 140 art. 105, III): compras projetadas ` +
          `(${formatBrlFromCents(comprasProjetadasC)}) superam 80% da receita ` +
          `(${formatBrlFromCents(teto80C)}), causando desenquadramento do SIMEI.`,
      );
    }
  }
  if (orgaosAnuentes.length > 0) {
    const orgaosStr = orgaosAnuentes.join(", ");
    alertas.push(
      `ANUÊNCIA PRÉVIA OBRIGATÓRIA (${orgaosStr}): esta NCM exige licença/homologação ` +
        "(LPCO) antes do embarque ou desembaraço comercial.",
    );
    if (modalidadeEfetiva === "rts_importa_facil") {
      alertas.push(
        `RESTRIÇÃO NO IMPORTA FÁCIL: mercadorias sujeitas a ${orgaosStr} para revenda ` +
          "costumam ser vedadas na remessa simplificada pelos Correios.",
      );
    }
  }
  if (valorCofinsAdicC > 0n) {
    alertas.push(
      "ADICIONAL DE 1% DA COFINS-IMPORTAÇÃO (Lei 10.865 art. 8º § 21): essa parcela entra " +
        "no custo da mercadoria e NÃO gera crédito no Lucro Real.",
    );
  }
  if (faseEfetiva === "transicao_2027") {
    alertas.push(
      "REFORMA TRIBUTÁRIA 2027 (LC 214/2025 arts. 63-78): CBS e IBS incidem sobre a " +
        "importação (base com II, Siscomex e AFRMM) — início operacional proposto em " +
        "01/03/2027 (decisão STF pendente de confirmação definitiva).",
    );
  }
  if (regime === "mei" || regime === "me_simples_unificado") {
    alertas.push(
      "REVENDA INTERESTADUAL (4% IMPORTADOS): após o desembaraço, a venda interestadual " +
        "de bem importado sem similar nacional segue 4% de ICMS (Res. Senado 13/2012) " +
        "— use o atalho abaixo para simular o DIFAL e a margem nos marketplaces.",
    );
  }
  if (bestComp.regime !== regime) {
    const diffBestC = custoEfetivoTotalC - bestComp._custoEfetivoC;
    if (diffBestC > 0n) {
      alertas.push(
        `COMPARATIVO DE REGIMES: no cenário simulado, ${bestComp.rotulo} reduz o custo ` +
          `efetivo líquido em ${formatBrlFromCents(diffBestC)} graças ao aproveitamento de créditos ` +
          "tributários na entrada.",
      );
    }
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_tributario: regime,
    modalidade_efetiva: modalidadeEfetiva,
    via_transporte: via,
    moeda,
    uf_destino: ufDestino,
    destinacao,
    fase_reforma_efetiva: faseEfetiva,
    ncm_encontrado: ncmMatch,
    ncm_sugestoes: ncmSugestoes,
    imune_livros: imuneLivros,
    orgaos_anuentes: orgaosAnuentes,
    valor_fob_brl: centsToFixed(fobBrlC),
    frete_internacional_brl: centsToFixed(freteBrlC),
    seguro_internacional_brl: centsToFixed(seguroBrlC),
    valor_aduaneiro_brl: centsToFixed(cifBrlC),
    valor_aduaneiro_usd: centsToFixed(cifUsdC),
    custo_spread_cambio_brl: centsToFixed(custoSpreadC),
    custo_iof_cambio_brl: centsToFixed(custoIofC),
    custo_cambio_total_brl: centsToFixed(custoCambioC),
    aliquota_ii_aplicada_pct: centsToFixed(iiAplicadoPctC),
    aliquota_ipi_aplicada_pct: centsToFixed(ipiAplicadoPctC),
    aliquota_pis_aplicada_pct: centsToFixed(pisAplicadoPctC),
    aliquota_cofins_aplicada_pct: centsToFixed(cofinsAplicadoPctC),
    aliquota_cofins_adicional_aplicada_pct: centsToFixed(cofinsAdicAplicadoPctC),
    aliquota_icms_interna_uf_pct: centsToFixed(aliqIcmsInternaPctC),
    aliquota_fecp_uf_pct: centsToFixed(aliqFecpPctC),
    aliquota_icms_total_uf_pct: centsToFixed(aliqIcmsTotalPctC),
    aliquota_cbs_aplicada_pct: centsToFixed(aliqCbsPctC),
    aliquota_ibs_aplicada_pct: centsToFixed(aliqIbsPctC),
    valor_ii_brl: centsToFixed(valorIiC),
    valor_ipi_brl: centsToFixed(valorIpiC),
    valor_pis_importacao_brl: centsToFixed(valorPisC),
    valor_cofins_importacao_brl: centsToFixed(valorCofinsC),
    valor_cofins_adicional_brl: centsToFixed(valorCofinsAdicC),
    valor_afrmm_brl: centsToFixed(valorAfrmmC),
    valor_tum_mercante_brl: centsToFixed(valorTumC),
    valor_taxa_siscomex_brl: centsToFixed(valorSiscomexC),
    base_calculo_icms_brl: centsToFixed(baseIcmsC),
    valor_icms_importacao_brl: centsToFixed(valorIcmsC),
    base_calculo_ibs_cbs_brl: centsToFixed(baseIbsCbsC),
    valor_cbs_importacao_brl: centsToFixed(valorCbsC),
    valor_ibs_importacao_brl: centsToFixed(valorIbsC),
    total_tributos_aduaneiros_brl: centsToFixed(totalTributosC),
    despesas_aduaneiras_brl: centsToFixed(despesasC),
    honorarios_despachante_frete_interno_brl: centsToFixed(honorariosC),
    desembolso_total_brl: centsToFixed(desembolsoTotalC),
    desembolso_unitario_brl: centsToFixed(desembolsoUnitC),
    creditos_recuperaveis_regime_brl: centsToFixed(creditosRegimeC),
    custo_efetivo_total_brl: centsToFixed(custoEfetivoTotalC),
    custo_efetivo_unitario_brl: centsToFixed(custoEfetivoUnitC),
    multiplicador_sobre_fob: centsToFixed(multiplicadorC),
    carga_tributaria_sobre_cif_pct: centsToFixed(cargaSobreCifPctC),
    volume_semestral_usd: centsToFixed(volumeSemestralUsdC),
    radar_modalidade: radarModalidade,
    exige_radar_siscomex: exigeRadar,
    compras_projetadas_ano_mei_brl: centsToFixed(comprasProjetadasC),
    teto_compras_80_mei_brl: centsToFixed(teto80C),
    percentual_compras_sobre_receita_mei_pct: centsToFixed(pctComprasC),
    excede_trava_80_mei: excede80,
    comparativo_regimes: comparativoRegimes,
    regime_menor_custo_efetivo: bestComp.regime,
    alertas,
    prazos: [
      {
        descricao: "Habilitação gratuita no Radar Siscomex (importação formal DUIMP)",
        prazo_quantidade: 15,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "IN RFB nº 1.984/2020 (Limitada/Ilimitada)",
      },
      {
        descricao: "Guarda obrigatória da DI/DUIMP, Commercial Invoice, BL/AWB e comprovantes",
        prazo_quantidade: 5,
        unidade: "anos",
        data_limite: null,
        base_legal: "Decreto nº 6.759/2009 (Regulamento Aduaneiro) e CTN art. 195",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal Único Siscomex (.gov.br) — Habilitação Radar & Classif",
        acao:
          "Se a operação for formal (> US$ 3.000 ou carga aérea/marítima), habilite o CNPJ " +
          "gratuitamente no Radar e confirme a NCM exata, Ex-Tarifários e LPCO.",
        documentos_sugeridos: [
          "Contrato social/CCMEI e procuração e-CAC",
          "Catálogo técnico do produto e Proforma Invoice",
        ],
        url_oficial: "https://portalunico.siscomex.gov.br/",
      },
      {
        ordem: 2,
        canal: "Banco/Corretora de Câmbio Autorizada BACEN + Despacho",
        acao:
          "Feche câmbio comercial no CNPJ vinculado à Invoice, registre a DUIMP ou " +
          "Importa Fácil e emita a NF-e de entrada de importação (CFOP 3101/3102).",
        documentos_sugeridos: [
          "Commercial Invoice e Packing List",
          "BL/AWB e extrato da DUIMP ou DSI/DIR",
        ],
        url_oficial:
          "https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior",
      },
    ],
    fundamento_legal: [
      {
        norma: "Decreto-Lei nº 1.804/1980 & Portaria MF nº 156/1999",
        dispositivo: "RTS — II de 60% até US$ 3.000,00 CIF (PJ sem faixa de US$ 50)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del1804.htm",
        resumo:
          "Regula a tributação simplificada de remessas postais e expressas internacionais " +
          "até US$ 3.000,00, sem exigência de Radar Siscomex.",
      },
      {
        norma: "Lei nº 10.865/2004 & Portaria ME nº 4.131/2021",
        dispositivo: "PIS/COFINS-Importação (art. 8º) e Taxa Siscomex por adição",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.865.htm",
        resumo:
          "Define alíquotas de PIS/COFINS-Importação (incluindo adicional de 1% sem crédito) " +
          "e os valores escalonados da Taxa de Utilização do Siscomex.",
      },
      {
        norma: "Lei nº 10.893/2004 (red. Lei nº 14.301/2022)",
        dispositivo: "Art. 6º, I (AFRMM 8% longo curso) e TUM R$ 20,00",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.893.htm",
        resumo: "Fixa o AFRMM em 8% sobre o frete marítimo internacional e TUM por CE-Mercante.",
      },
      {
        norma: "LC nº 214/2025 (Reforma Tributária)",
        dispositivo: "Arts. 63 a 78 (Base e créditos de IBS e CBS na importação)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo:
          "Estabelece a base de cálculo de IBS/CBS na importação de bens materiais e o " +
          "direito a crédito no Simples Híbrido, Lucro Presumido e Lucro Real.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 28: Exportação de Produtos (Exporta Fácil / DU-E, NCM & 5 Regimes)
// ---------------------------------------------------------------------------
const EXP_VALID_REGIMES = new Set([
  "mei",
  "me_simples_unificado",
  "me_simples_hibrido",
  "lucro_presumido",
  "lucro_real",
]);
const EXP_VALID_ATIVIDADES = new Set(["comercio_anexo_1", "industria_anexo_2"]);
const EXP_VALID_MODALIDADES = new Set(["auto", "exporta_facil", "formal_due"]);
const EXP_VALID_VIAS = new Set([
  "aereo",
  "maritimo",
  "courier_expresso",
  "postal_correios",
  "rodoviario",
]);
const EXP_VALID_MOEDAS = new Set(["USD", "EUR", "GBP", "CNY"]);
const EXP_VALID_FASES = new Set(["atual_vigente", "transicao_2027", "pleno_2033"]);

const EXP_REGIME_LABELS = {
  mei: "MEI (SIMEI)",
  me_simples_unificado: "Simples Nacional Unificado",
  me_simples_hibrido: "Simples Nacional Híbrido (2027+)",
  lucro_presumido: "Lucro Presumido",
  lucro_real: "Lucro Real",
};

const EXP_REGIME_ORDER = [
  "mei",
  "me_simples_unificado",
  "me_simples_hibrido",
  "lucro_presumido",
  "lucro_real",
];

function selectBracketWithIndex(rbt12C, brackets) {
  for (let i = 0; i < brackets.length; i += 1) {
    if (rbt12C <= toCents(brackets[i].limite)) {
      return { idx: i, faixa: brackets[i] };
    }
  }
  return { idx: brackets.length - 1, faixa: brackets[brackets.length - 1] };
}

function formatUsdFromCents(cents) {
  return formatBrlFromCents(cents).replace("R$ ", "US$ ");
}

function parseStrictNonNegCents(raw, fallback, fieldLabel) {
  if (raw === undefined || raw === null || raw === "") {
    return toCents(fallback);
  }
  const c = toCents(raw);
  if (c < 0n) {
    throw new Error(`O campo '${fieldLabel}' não pode ser negativo.`);
  }
  return c;
}

function parseStrictInt(raw, fallback, minVal, maxVal, fieldLabel) {
  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < minVal || num > maxVal) {
    throw new Error(
      `O campo '${fieldLabel}' deve ser um número inteiro entre ${minVal} e ${maxVal}.`,
    );
  }
  return num;
}

function parseStrictEnum(raw, validSet, fallback, fieldLabel, { upper = false } = {}) {
  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }
  const val = upper ? String(raw).trim().toUpperCase() : String(raw).trim();
  if (!validSet.has(val)) {
    throw new Error(`Valor inválido para '${fieldLabel}': ${val}.`);
  }
  return val;
}

function computeEmbeddedIvaCents(baseC, ivaS, icmsUfS, faseEfetiva) {
  if (ivaS <= 0n || baseC <= 0n) return 0n;
  let ivaBaseC = baseC;
  if (faseEfetiva === "transicao_2027") {
    const icmsC = divHalfUpBigInt(baseC * icmsUfS, SCALE_6);
    ivaBaseC = baseC > icmsC ? baseC - icmsC : 0n;
  }
  return divHalfUpBigInt(ivaBaseC * ivaS, SCALE_6 + ivaS);
}

function computeNonSimplesIndirectTaxCents(
  baseC,
  faseEfetiva,
  icmsUfS,
  cbsS,
  ibsS,
  pisCofinsS,
) {
  if (baseC <= 0n) return 0n;
  if (faseEfetiva === "legado_2026") {
    const icmsC = divHalfUpBigInt(baseC * icmsUfS, SCALE_6);
    const pisCofinsBaseC = baseC > icmsC ? baseC - icmsC : 0n;
    const pisCofinsC = divHalfUpBigInt(pisCofinsBaseC * pisCofinsS, SCALE_6);
    return icmsC + pisCofinsC;
  }
  const ivaS = cbsS + ibsS;
  const ivaC = computeEmbeddedIvaCents(baseC, ivaS, icmsUfS, faseEfetiva);
  if (faseEfetiva === "transicao_2027") {
    const icmsC = divHalfUpBigInt(baseC * icmsUfS, SCALE_6);
    return icmsC + ivaC;
  }
  return ivaC;
}

function defaultExportCreditCents(regime, custoInsumosC, faseEfetiva, icmsUfS, cbsS, ibsS) {
  if (regime === "mei" || regime === "me_simples_unificado") return 0n;
  if (regime === "me_simples_hibrido") {
    if (faseEfetiva === "legado_2026") return 0n;
    return computeEmbeddedIvaCents(custoInsumosC, cbsS + ibsS, icmsUfS, faseEfetiva);
  }
  if (regime === "lucro_presumido") {
    if (faseEfetiva === "legado_2026") {
      return divHalfUpBigInt(custoInsumosC * icmsUfS, SCALE_6);
    }
    return computeNonSimplesIndirectTaxCents(
      custoInsumosC,
      faseEfetiva,
      icmsUfS,
      cbsS,
      ibsS,
      0n,
    );
  }
  // lucro_real
  return computeNonSimplesIndirectTaxCents(
    custoInsumosC,
    faseEfetiva,
    icmsUfS,
    cbsS,
    ibsS,
    92500n,
  );
}

export function evaluateExportacaoProdutos(rawInput, paramsPayload, ncmCatalog, referenceDate) {
  const params = selectParams(paramsPayload, referenceDate);
  const cfg = params.comercio_exterior;
  const dcfg = params.difal_icms;
  const rt = params.reforma_tributaria;
  const sn = params.simples_nacional;
  const mei = params.mei;
  const lp = params.lucro_presumido;
  const smC = toCents(params.salario_minimo.valor);

  const regime = parseStrictEnum(
    rawInput?.regime_tributario,
    EXP_VALID_REGIMES,
    "me_simples_unificado",
    "regime_tributario",
  );
  const atividade = parseStrictEnum(
    rawInput?.atividade,
    EXP_VALID_ATIVIDADES,
    "comercio_anexo_1",
    "atividade",
  );
  const modalidade = parseStrictEnum(
    rawInput?.modalidade,
    EXP_VALID_MODALIDADES,
    "auto",
    "modalidade",
  );
  const via = parseStrictEnum(
    rawInput?.via_transporte,
    EXP_VALID_VIAS,
    "courier_expresso",
    "via_transporte",
  );
  const moeda = parseStrictEnum(rawInput?.moeda, EXP_VALID_MOEDAS, "USD", "moeda", {
    upper: true,
  });
  const ufOrigem = parseStrictEnum(
    rawInput?.uf_origem,
    new Set(Object.keys(dcfg.aliquotas_internas_uf)),
    "SP",
    "uf_origem",
    { upper: true },
  );
  const faseReforma = parseStrictEnum(
    rawInput?.fase_reforma,
    EXP_VALID_FASES,
    "atual_vigente",
    "fase_reforma",
  );

  const cotacaoRawC =
    rawInput?.cotacao_cambio === undefined ||
    rawInput?.cotacao_cambio === null ||
    rawInput?.cotacao_cambio === ""
      ? 580n
      : toCents(rawInput.cotacao_cambio);
  if (cotacaoRawC < 1n || cotacaoRawC > 5000n) {
    throw new Error("A cotação de câmbio deve estar entre R$ 0,01 e R$ 50,00.");
  }
  const cotacaoC = cotacaoRawC;
  let cotacaoUsdEfetivaC = cotacaoC;
  if (moeda !== "USD") {
    if (hasOverrideValue(rawInput?.cotacao_usd_referencia)) {
      const refC = toCents(rawInput.cotacao_usd_referencia);
      if (refC < 1n || refC > 5000n) {
        throw new Error("A cotação USD de referência deve estar entre R$ 0,01 e R$ 50,00.");
      }
      cotacaoUsdEfetivaC = refC;
    } else {
      cotacaoUsdEfetivaC = DEFAULT_USD_REF_CENTS;
    }
  }

  const fobRawC =
    rawInput?.valor_fob_moeda === undefined ||
    rawInput?.valor_fob_moeda === null ||
    rawInput?.valor_fob_moeda === ""
      ? 500000n
      : toCents(rawInput.valor_fob_moeda);
  if (fobRawC < 1n) {
    throw new Error("O valor FOB deve ser de pelo menos 0,01 na moeda informada.");
  }
  const fobMoedaC = fobRawC;
  const fobBrlC = divHalfUpBigInt(fobMoedaC * cotacaoC, 100n);
  if (fobBrlC < 1n) {
    throw new Error(
      "Valor FOB convertido em reais (valor_fob_moeda * cotacao_cambio) deve ser pelo menos R$ 0,01.",
    );
  }
  const fobUsdC =
    moeda === "USD"
      ? fobMoedaC
      : cotacaoUsdEfetivaC > 0n
        ? divHalfUpBigInt(fobBrlC * 100n, cotacaoUsdEfetivaC)
        : 0n;

  const qtd = parseStrictInt(
    rawInput?.quantidade_unidades,
    100,
    1,
    10000000,
    "quantidade_unidades",
  );
  const qtdBig = BigInt(qtd);
  const spreadPctC = parseStrictNonNegCents(
    rawInput?.spread_cambio_pct,
    "1.00",
    "spread_cambio_pct",
  );
  if (spreadPctC > 2000n) {
    throw new Error("O spread de câmbio deve estar entre 0,00% e 20,00%.");
  }
  const tarifaFxC = parseStrictNonNegCents(
    rawInput?.tarifa_fechamento_cambio_brl,
    "0.00",
    "tarifa_fechamento_cambio_brl",
  );
  const custoSpreadC = divHalfUpBigInt(fobBrlC * spreadPctC, 10000n);
  const custoIofC = 0n;
  const custoCambioC = custoSpreadC + tarifaFxC;
  const valorLiquidoCambioC = fobBrlC > custoCambioC ? fobBrlC - custoCambioC : 0n;

  const custoInsumosC = parseStrictNonNegCents(
    rawInput?.custo_mercadoria_insumos_brl,
    "12000.00",
    "custo_mercadoria_insumos_brl",
  );
  const despesasLogC = parseStrictNonNegCents(
    rawInput?.despesas_exportacao_logistica_brl,
    "1200.00",
    "despesas_exportacao_logistica_brl",
  );
  const custoInsumosImpC = parseStrictNonNegCents(
    rawInput?.custo_insumos_importados_brl,
    "0.00",
    "custo_insumos_importados_brl",
  );
  const possuiInsumosImp = Boolean(rawInput?.possui_insumos_importados);

  const { match: ncmMatch, suggestions: ncmSugestoes } = lookupNcmComex(
    rawInput?.ncm_consulta ?? "",
    ncmCatalog,
    5,
  );
  const orgaosAnuentes = ncmMatch ? [...ncmMatch.orgaos_anuentes] : [];

  const faseEfetiva =
    faseReforma === "atual_vigente"
      ? cfg.ibs_cbs_importacao_vigente
        ? "transicao_2027"
        : "legado_2026"
      : faseReforma;

  const limiteExportaFacilUsdC = toCents(cfg.limite_exporta_facil_usd);
  const modalidadeEfetiva =
    modalidade === "auto"
      ? (via === "postal_correios" || via === "courier_expresso") &&
        fobUsdC <= limiteExportaFacilUsdC
        ? "exporta_facil"
        : "formal_due"
      : modalidade;

  const efAcimaTeto = modalidadeEfetiva === "exporta_facil" && fobUsdC > limiteExportaFacilUsdC;
  const efModalIncompativel =
    modalidadeEfetiva === "exporta_facil" &&
    via !== "postal_correios" &&
    via !== "courier_expresso";

  const exigeRadar =
    !(modalidadeEfetiva === "exporta_facil" && !efAcimaTeto && !efModalIncompativel);
  const radarStatus = exigeRadar ? "radar_sem_limite_exportacao" : "dispensado_exporta_facil";

  const opsAno = parseStrictInt(
    rawInput?.operacoes_ano_estimadas,
    6,
    1,
    365,
    "operacoes_ano_estimadas",
  );
  const receitaExpAnualC = fobBrlC * BigInt(opsAno);
  const fatInternoC = parseStrictNonNegCents(
    rawInput?.faturamento_mercado_interno_12m,
    "120000.00",
    "faturamento_mercado_interno_12m",
  );
  const fatGlobalC = fatInternoC + receitaExpAnualC;
  const tetoMeiC = toCents(mei.limite_anual_geral);
  const tetoInternoSimplesC = toCents(sn.teto_anual_simples);
  const tetoExpSimplesC = toCents(sn.teto_exportacao_adicional_simples);
  const sublimiteC = toCents(sn.sublimite_iss_icms);
  const excedeTetoMei = fatGlobalC > tetoMeiC;
  const excedeTetoInternoSimples = fatInternoC > tetoInternoSimplesC;
  const excedeTetoExpSimples = receitaExpAnualC > tetoExpSimplesC;
  const comprasAnuaisMeiC = custoInsumosC * BigInt(opsAno);
  const tetoCompras80MeiC = mulScaledHalfUp(fatGlobalC, mei.limite_compras_pct);
  const excedeTrava80Mei = fatGlobalC > 0n && comprasAnuaisMeiC > tetoCompras80MeiC;

  let cbsS = 0n;
  let ibsS = 0n;
  if (faseEfetiva === "transicao_2027") {
    cbsS = toScaledRate6(rt.cbs_aliquota_referencia);
    ibsS = toScaledRate6(rt.ibs_aliquota_referencia);
  } else if (faseEfetiva === "pleno_2033") {
    cbsS = toScaledRate6(rt.cbs_aliquota_plena_2033);
    ibsS = toScaledRate6(rt.ibs_aliquota_plena_2033);
  }
  const icmsUfS = toScaledRate6(dcfg.aliquotas_internas_uf[ufOrigem]);

  const rbt12ExpC = hasOverrideValue(rawInput?.rbt12_exportacao_atual)
    ? parseStrictNonNegCents(
        rawInput.rbt12_exportacao_atual,
        "0.00",
        "rbt12_exportacao_atual",
      )
    : fatGlobalC;

  const brackets = atividade === "comercio_anexo_1" ? sn.anexo_1_faixas : sn.anexo_2_faixas;
  const { idx: faixaIdx, faixa } = selectBracketWithIndex(rbt12ExpC, brackets);
  let dasInternoEqC = 0n;
  if (rbt12ExpC <= 0n) {
    dasInternoEqC = mulScaledHalfUp(fobBrlC, faixa.aliquota);
  } else {
    const dasAnualBrutoC = mulScaledHalfUp(rbt12ExpC, faixa.aliquota);
    const deducaoC = toCents(faixa.deducao);
    const dasAnualC = dasAnualBrutoC > deducaoC ? dasAnualBrutoC - deducaoC : 0n;
    dasInternoEqC = divHalfUpBigInt(fobBrlC * dasAnualC, rbt12ExpC);
  }

  // As tabelas anexo_2_faixas vigentes (2026-2028) ainda trazem alíquotas nominais
  // inclusivas de IPI; manter a repartição estatutária de IPI evita salto artificial em 2027+.
  const ipiRepartS =
    atividade === "industria_anexo_2" ? (faixaIdx < 5 ? 75000n : 350000n) : 0n;
  const fracaoSegregadaS =
    toScaledRate6(faixa.pis_cofins_reparticao) +
    toScaledRate6(faixa.icms_iss_reparticao) +
    ipiRepartS;
  const fracaoSegregadaPctC = rateScaled6ToPctCents(fracaoSegregadaS);
  const dasExportacaoC = divHalfUpBigInt(dasInternoEqC * (SCALE_6 - fracaoSegregadaS), SCALE_6);
  const icmsForaDasIntEqC =
    rbt12ExpC > sublimiteC && faseEfetiva !== "pleno_2033"
      ? divHalfUpBigInt(fobBrlC * icmsUfS, SCALE_6)
      : 0n;
  const dasInternoEqCompC = dasInternoEqC + icmsForaDasIntEqC;

  const dasMeiC = mulScaledHalfUp(smC, mei.inss_aliquota_geral) + toCents(mei.icms_fixo);

  const hasUserCredit = hasOverrideValue(rawInput?.aliquota_credito_insumos_pct);
  let userCreditS = null;
  if (hasUserCredit) {
    const userCreditPctC = toCents(rawInput.aliquota_credito_insumos_pct);
    if (userCreditPctC < 0n || userCreditPctC > 4000n) {
      throw new Error("A alíquota de crédito sobre insumos deve estar entre 0,00% e 40,00%.");
    }
    userCreditS = pctCentsToScaled6(userCreditPctC);
  }

  const lpPresIrpjS = toScaledRate6(lp.presuncao_irpj_comercio);
  const lpPresCsllS = toScaledRate6(lp.presuncao_csll_comercio);
  const lpAliqIrpjS = toScaledRate6(lp.aliquota_irpj);
  const lpAliqAdicS = toScaledRate6(lp.adicional_irpj_aliquota);
  const lpLimAdicC = toCents(lp.adicional_irpj_limite_mensal);
  const lpAliqCsllS = toScaledRate6(lp.aliquota_csll);
  const lpPisCofinsS = toScaledRate6(lp.aliquota_pis) + toScaledRate6(lp.aliquota_cofins);

  const compWithInternals = EXP_REGIME_ORDER.map((reg) => {
    const eligibleCredit =
      reg === "lucro_presumido" ||
      reg === "lucro_real" ||
      (reg === "me_simples_hibrido" && faseEfetiva !== "legado_2026");
    const creditosC =
      userCreditS !== null && eligibleCredit
        ? divHalfUpBigInt(custoInsumosC * userCreditS, SCALE_6)
        : defaultExportCreditCents(reg, custoInsumosC, faseEfetiva, icmsUfS, cbsS, ibsS);

    let tributosExpC = 0n;
    let tributosIntEqC = 0n;
    let obs = "";

    if (reg === "mei") {
      tributosExpC = dasMeiC;
      tributosIntEqC = dasMeiC;
      obs =
        "DAS fixo mensal integral (referência da operação); sem crédito de insumos e sem " +
        "teto adicional de R$ 4,8 mi (exportação soma no teto global do MEI).";
    } else if (reg === "me_simples_unificado") {
      tributosExpC = dasExportacaoC;
      tributosIntEqC = dasInternoEqCompC;
      const sublimiteTxt =
        icmsForaDasIntEqC > 0n ? " + ICMS por fora no comparativo interno" : "";
      obs =
        `Segregação PGDAS-D (${centsToFixed(fracaoSegregadaPctC)}% isento: PIS/COFINS/ICMS` +
        `${ipiRepartS > 0n ? "/IPI" : ""})${sublimiteTxt}; teto adicional de R$ 4,8 mi.`;
    } else if (reg === "me_simples_hibrido") {
      tributosExpC = dasExportacaoC;
      tributosIntEqC = dasInternoEqCompC;
      obs =
        faseEfetiva !== "legado_2026"
          ? "Mantém segregação do DAS e recupera IBS/CBS em 2027+ (extraído 'por fora' dos " +
            "insumos, sem ICMS na base)."
          : "Opção híbrida IBS/CBS indisponível na tabela 2026 (entra em vigor em 2027+).";
    } else if (reg === "lucro_presumido") {
      const baseIrpjC = divHalfUpBigInt(fobBrlC * lpPresIrpjS, SCALE_6);
      const adicIrpjC =
        baseIrpjC > lpLimAdicC ? divHalfUpBigInt((baseIrpjC - lpLimAdicC) * lpAliqAdicS, SCALE_6) : 0n;
      const irpjC = divHalfUpBigInt(baseIrpjC * lpAliqIrpjS, SCALE_6) + adicIrpjC;
      const baseCsllC = divHalfUpBigInt(fobBrlC * lpPresCsllS, SCALE_6);
      const csllC = divHalfUpBigInt(baseCsllC * lpAliqCsllS, SCALE_6);
      tributosExpC = irpjC + csllC;
      const domIndirectC = computeNonSimplesIndirectTaxCents(
        fobBrlC,
        faseEfetiva,
        icmsUfS,
        cbsS,
        ibsS,
        lpPisCofinsS,
      );
      tributosIntEqC = tributosExpC + domIndirectC;
      obs =
        "Imunidade de ICMS/IPI/PIS/COFINS/IBS/CBS na saída; IRPJ/CSLL (adicional sobre " +
        "a operação isolada vs. R$ 20k/mês). Interno exclui ICMS da base PIS/COFINS (Tema 69).";
    } else {
      const lairRawC = valorLiquidoCambioC - custoInsumosC - despesasLogC + creditosC;
      const lairC = lairRawC > 0n ? lairRawC : 0n;
      const adicIrpjC =
        lairC > lpLimAdicC ? divHalfUpBigInt((lairC - lpLimAdicC) * lpAliqAdicS, SCALE_6) : 0n;
      const irpjC = divHalfUpBigInt(lairC * lpAliqIrpjS, SCALE_6) + adicIrpjC;
      const csllC = divHalfUpBigInt(lairC * lpAliqCsllS, SCALE_6);
      tributosExpC = irpjC + csllC;
      const domIndirectC = computeNonSimplesIndirectTaxCents(
        fobBrlC,
        faseEfetiva,
        icmsUfS,
        cbsS,
        ibsS,
        92500n,
      );
      tributosIntEqC = tributosExpC + domIndirectC;
      obs =
        "Crédito amplo na cadeia (ICMS + PIS/COFINS Tema 69 ou IBS/CBS 'por fora'); " +
        "IRPJ/CSLL sobre lucro efetivo da operação isolada.";
    }

    const receitaLiqC = valorLiquidoCambioC - custoInsumosC - despesasLogC - tributosExpC + creditosC;
    const margemPctC = fobBrlC > 0n ? divHalfUpBigInt(receitaLiqC * 10000n, fobBrlC) : 0n;
    const cargaPctC = fobBrlC > 0n ? divHalfUpBigInt(tributosExpC * 10000n, fobBrlC) : 0n;
    const econVsIntC = tributosIntEqC - tributosExpC;

    return {
      regime: reg,
      rotulo: EXP_REGIME_LABELS[reg],
      tributos_exportacao_brl: centsToFixed(tributosExpC),
      creditos_insumos_recuperaveis_brl: centsToFixed(creditosC),
      receita_liquida_operacao_brl: centsToFixed(receitaLiqC),
      margem_liquida_operacao_pct: centsToFixed(margemPctC),
      carga_tributaria_efetiva_pct: centsToFixed(cargaPctC),
      economia_vs_venda_interna_brl: centsToFixed(econVsIntC),
      observacao: obs,
      _receitaLiqC: receitaLiqC,
      _tributosExpC: tributosExpC,
      _tributosIntEqC: tributosIntEqC,
      _creditosC: creditosC,
      _margemPctC: margemPctC,
      _cargaPctC: cargaPctC,
      _econVsIntC: econVsIntC,
    };
  });

  const selectedComp = compWithInternals.find((c) => c.regime === regime) || compWithInternals[0];
  let bestComp = compWithInternals[0];
  for (const item of compWithInternals) {
    if (item._receitaLiqC > bestComp._receitaLiqC) {
      bestComp = item;
    }
  }
  const comparativoRegimes = compWithInternals.map(
    ({ _receitaLiqC, _tributosExpC, _tributosIntEqC, _creditosC, _margemPctC, _cargaPctC, _econVsIntC, ...pub }) => pub,
  );

  const selectedInternoEqC = regime === "mei" ? dasMeiC : selectedComp._tributosExpC + selectedComp._econVsIntC;
  const estimativaReintegraC = atividade === "industria_anexo_2" ? divHalfUpBigInt(fobBrlC * 1000n, SCALE_6) : 0n;
  const estimativaDrawbackC =
    possuiInsumosImp && custoInsumosImpC > 0n ? divHalfUpBigInt(custoInsumosImpC * 350000n, SCALE_6) : 0n;
  const lucroUnitC = divHalfUpBigInt(selectedComp._receitaLiqC, qtdBig);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): confira o salário mínimo ` +
        `(${formatBrlFromCents(smC)}), teto MEI (${formatBrlFromCents(tetoMeiC)}) e alíquotas ` +
        "de IBS/CBS antes do embarque.",
    );
  }
  if (faseEfetiva === "transicao_2027" && !cfg.ibs_cbs_importacao_vigente) {
    const aliqCbsPctC = rateScaled6ToPctCents(cbsS);
    alertas.push(
      `TABELA ${params.meta.version} PARA CENÁRIO 2027: simulação usou CBS de ` +
        `${centsToFixed(aliqCbsPctC)}%; altere a data de referência para 2027-01-15 para aplicar a ` +
        "alíquota de 10,40% (Res. Senado nº 61/2026).",
    );
  }
  if (atividade === "industria_anexo_2" && faseEfetiva !== "legado_2026") {
    alertas.push(
      "NOTA ANEXO II (2027+): a tabela de faixas vigente mantém alíquotas nominais " +
        "inclusivas de IPI; a repartição estatutária de IPI foi preservada para evitar " +
        "distorção na segregação de exportação.",
    );
  }
  if (modalidadeEfetiva === "exporta_facil") {
    if (efModalIncompativel) {
      alertas.push(
        "MODAL INCOMPATÍVEL COM EXPORTA FÁCIL: remessa simplificada (IN RFB nº 1.737/2017) " +
          "vale apenas para Correios ou courier expresso. Carga marítima, aérea ou " +
          "rodoviária exige DU-E formal (IN RFB nº 1.702/2017) e Radar Siscomex.",
      );
    }
    if (efAcimaTeto) {
      alertas.push(
        `ACIMA DO TETO DO EXPORTA FÁCIL (${formatUsdFromCents(limiteExportaFacilUsdC)}): ` +
          `valor FOB estimado em ${formatUsdFromCents(fobUsdC)} exige migrar para DU-E formal no ` +
          "Portal Único Siscomex com Radar.",
      );
    } else if (!efModalIncompativel) {
      alertas.push(
        `EXPORTA FÁCIL / REMESSA EXPRESSA (DISPENSA RADAR): até ` +
          `${formatUsdFromCents(limiteExportaFacilUsdC)} FOB via Correios ou courier ` +
          "expresso (IN RFB nº 1.737/2017), com registro simplificado de exportação.",
      );
    }
  } else {
    alertas.push(
      "RADAR EXPORTAÇÃO SEM LIMITE DE VALOR (IN RFB nº 1.984/2020 art. 17): para DU-E " +
        "formal (IN RFB nº 1.702/2017), a habilitação é GRATUITA no Portal Único Siscomex " +
        "(.gov.br) e dispensa teto semestral para exportar mercadorias.",
    );
  }
  alertas.push(
    "IOF DE CÂMBIO COM ALÍQUOTA ZERO (Decreto nº 6.306/2007 art. 15-B, I): o recebimento " +
      "de receitas de exportação de mercadorias no CNPJ tem IOF 0,00% — incide apenas o " +
      "spread/tarifa da instituição de câmbio.",
  );
  if (
    userCreditS !== null &&
    (regime === "mei" ||
      regime === "me_simples_unificado" ||
      (regime === "me_simples_hibrido" && faseEfetiva === "legado_2026"))
  ) {
    alertas.push(
      "CRÉDITO PERSONALIZADO IGNORADO: MEI, Simples Unificado e Simples Híbrido (na " +
        "tabela 2026) não aproveitam créditos de insumos na entrada.",
    );
  }
  if (regime === "mei") {
    if (excedeTetoMei) {
      alertas.push(
        `ALERTA TETO GLOBAL DO MEI: soma interno + exportação (${formatBrlFromCents(fatGlobalC)}) ` +
          `supera o limite de ${formatBrlFromCents(tetoMeiC)}. O MEI NÃO tem teto ` +
          "adicional de R$ 4,8 milhões para exportação — planeje migração para ME.",
      );
    } else {
      alertas.push(
        "ATENÇÃO AO TETO DO MEI: diferentemente da ME no Simples Nacional, a exportação " +
          "de mercadorias soma no limite anual global do MEI.",
      );
    }
    if (excedeTrava80Mei) {
      alertas.push(
        `ALERTA TRAVA DE 80% DO MEI (Res. CGSN 140 art. 105, III): compras anuais ` +
          `projetadas (${formatBrlFromCents(comprasAnuaisMeiC)}) superam 80% da receita global ` +
          `(${formatBrlFromCents(tetoCompras80MeiC)}), com risco de desenquadramento do SIMEI.`,
      );
    }
  }
  if (regime === "me_simples_unificado" || regime === "me_simples_hibrido") {
    if (excedeTetoInternoSimples) {
      alertas.push(
        `ACIMA DO TETO INTERNO DO SIMPLES (R$ 4,8 mi): receita no mercado interno ` +
          `(${formatBrlFromCents(fatInternoC)}) excede o limite de ` +
          `${formatBrlFromCents(tetoInternoSimplesC)}.`,
      );
    }
    if (excedeTetoExpSimples) {
      alertas.push(
        `ACIMA DO TETO ADICIONAL DE EXPORTAÇÃO DO SIMPLES (LC 123 art. 3º § 14): receita ` +
          `de exportação projetada (${formatBrlFromCents(receitaExpAnualC)}) supera ` +
          `${formatBrlFromCents(tetoExpSimplesC)}.`,
      );
    }
  }
  if (orgaosAnuentes.length > 0) {
    alertas.push(
      `ANUÊNCIA / CERTIFICAÇÃO (LPCO — ${orgaosAnuentes.join(", ")}): verifique exigências fitossanitárias, ` +
        "técnicas ou sanitárias antes do embarque (e requisitos do país importador).",
    );
  }
  if (atividade === "industria_anexo_2") {
    const meiReintNote =
      regime === "mei"
        ? " (MEI/SIMEI exige conferir elegibilidade prática junto à Receita Federal)"
        : "";
    alertas.push(
      `REINTEGRA (Decreto nº 9.393/2018): estimativa de ${formatBrlFromCents(estimativaReintegraC)} ` +
        "(0,1% vigente sobre FOB industrial). Verifique também o programa federal Acredita " +
        `Exportação para ME/EPP industriais elegíveis${meiReintNote}.`,
    );
  }
  if (possuiInsumosImp && estimativaDrawbackC > 0n) {
    alertas.push(
      `DRAWBACK (Lei nº 11.945/2009): potencial estimado de economia de ` +
        `${formatBrlFromCents(estimativaDrawbackC)} (~35% sobre ${formatBrlFromCents(custoInsumosImpC)} em ` +
        "insumos importados) via suspensão ou isenção de tributos na entrada.",
    );
  }
  if (bestComp.regime !== regime) {
    const diffBestC = bestComp._receitaLiqC - selectedComp._receitaLiqC;
    if (diffBestC > 0n) {
      alertas.push(
        `COMPARATIVO DE REGIMES: no cenário simulado, ${bestComp.rotulo} amplia o ` +
          `resultado líquido em ${formatBrlFromCents(diffBestC)} graças ao aproveitamento de ` +
          "créditos de insumos e menor tributação efetiva.",
      );
    }
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_tributario: regime,
    atividade,
    modalidade_efetiva: modalidadeEfetiva,
    via_transporte: via,
    moeda,
    uf_origem: ufOrigem,
    fase_reforma_efetiva: faseEfetiva,
    ncm_encontrado: ncmMatch,
    ncm_sugestoes: ncmSugestoes,
    orgaos_anuentes: orgaosAnuentes,
    valor_fob_brl: centsToFixed(fobBrlC),
    valor_fob_usd: centsToFixed(fobUsdC),
    custo_spread_cambio_brl: centsToFixed(custoSpreadC),
    custo_iof_cambio_brl: centsToFixed(custoIofC),
    tarifa_fechamento_cambio_brl: centsToFixed(tarifaFxC),
    custo_cambio_total_brl: centsToFixed(custoCambioC),
    valor_liquido_cambio_brl: centsToFixed(valorLiquidoCambioC),
    tributos_venda_interna_equivalente_brl: centsToFixed(selectedInternoEqC),
    tributos_exportacao_brl: centsToFixed(selectedComp._tributosExpC),
    economia_imunidades_operacao_brl: centsToFixed(selectedComp._econVsIntC),
    fracao_segregada_pgdas_pct: centsToFixed(fracaoSegregadaPctC),
    creditos_insumos_recuperaveis_brl: centsToFixed(selectedComp._creditosC),
    estimativa_reintegra_brl: centsToFixed(estimativaReintegraC),
    estimativa_economia_drawback_brl: centsToFixed(estimativaDrawbackC),
    custo_mercadoria_insumos_brl: centsToFixed(custoInsumosC),
    despesas_exportacao_logistica_brl: centsToFixed(despesasLogC),
    lucro_operacional_liquido_brl: centsToFixed(selectedComp._receitaLiqC),
    lucro_unitario_brl: centsToFixed(lucroUnitC),
    margem_liquida_pct: centsToFixed(selectedComp._margemPctC),
    carga_tributaria_efetiva_pct: centsToFixed(selectedComp._cargaPctC),
    radar_status: radarStatus,
    exige_radar_siscomex: exigeRadar,
    receita_exportacao_anual_projetada_brl: centsToFixed(receitaExpAnualC),
    faturamento_mercado_interno_12m_brl: centsToFixed(fatInternoC),
    faturamento_global_anual_projetado_brl: centsToFixed(fatGlobalC),
    teto_adicional_exportacao_simples_brl: centsToFixed(tetoExpSimplesC),
    excede_teto_mei: excedeTetoMei,
    excede_teto_interno_simples: excedeTetoInternoSimples,
    excede_teto_exportacao_simples: excedeTetoExpSimples,
    comparativo_regimes: comparativoRegimes,
    regime_maior_margem: bestComp.regime,
    alertas,
    prazos: [
      {
        descricao: "Habilitação gratuita no Radar Siscomex (exportação formal DU-E)",
        prazo_quantidade: 15,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "IN RFB nº 1.984/2020 art. 17 (dispensa teto semestral na exportação)",
      },
      {
        descricao: "Guarda obrigatória da DU-E, NF-e de exportação (CFOP 7101/7102) e câmbio",
        prazo_quantidade: 5,
        unidade: "anos",
        data_limite: null,
        base_legal: "Decreto nº 6.759/2009 (Regulamento Aduaneiro) e CTN art. 195",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "SEFAZ / NF-e",
        acao:
          "Confirmar a NCM de 8 dígitos e emitir a NF-e de exportação com CFOP 7101 " +
          "(produção própria) ou 7102 (revenda) e imunidade de ICMS/IPI/PIS/COFINS.",
        documentos_sugeridos: [],
        url_oficial: "https://www.gov.br/siscomex/pt-br",
      },
      {
        ordem: 2,
        canal: "Correios / Portal Único Siscomex (.gov.br)",
        acao:
          "Até US$ 50.000 via Correios/courier, utilize Exporta Fácil/remessa expressa; " +
          "nos demais casos, habilite-se gratuitamente no Radar e registre a DU-E.",
        documentos_sugeridos: [],
        url_oficial: "https://portalunico.siscomex.gov.br/",
      },
      {
        ordem: 3,
        canal: "Banco / PGDAS-D",
        acao:
          "Receba o pagamento em conta PJ com contrato de câmbio (IOF 0,00%) e separe a " +
          "receita de exportação no PGDAS-D (ou apure créditos no regime normal).",
        documentos_sugeridos: [],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
    ],
    fundamento_legal: [
      {
        norma: "Constituição Federal de 1988",
        dispositivo: "arts. 149 § 2º I, 153 § 3º III e 155 § 2º X 'a'",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm",
        resumo: "Imunidades constitucionais de PIS/COFINS, IPI e ICMS na exportação de bens.",
      },
      {
        norma: "LC nº 123/2006",
        dispositivo: "art. 3º § 14 e art. 18 §§ 1º-A e 4º-A",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo: "Teto adicional de R$ 4,8 mi e segregação de exportação no Simples Nacional.",
      },
      {
        norma: "IN RFB nº 1.737/2017, IN RFB nº 1.702/2017 e IN RFB nº 1.984/2020",
        dispositivo: "Remessa expressa, DU-E e art. 17 (Radar Exportação)",
        url_oficial: "https://www.gov.br/receitafederal/pt-br",
        resumo: "Remessa simplificada postal/courier, DU-E e Radar sem teto para exportar.",
      },
      {
        norma: "LC nº 214/2025, Lei nº 11.945/2009 e Decreto nº 9.393/2018",
        dispositivo: "IBS/CBS alíquota zero, Drawback e Reintegra",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo: "Alíquota zero e créditos de IBS/CBS, Drawback e Reintegra (0,1%).",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

