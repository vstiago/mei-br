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
