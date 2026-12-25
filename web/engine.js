/**
 * Motor determinístico, zero-PII e em aritmética exata de centavos (BigInt) do `mei-br`.
 * Espelha campo a campo e centavo a centavo o motor Python (`Decimal` + `ROUND_HALF_UP`).
 *
 * Barrel re-export dos submódulos modulares sob `./engine/`.
 */

export {
  AVISO_LEGAL_MEI,
  DEFAULT_CANAIS_VENDA,
  centsToFixed,
  computeMeiMonthlyDas,
  computeMeiMonthlyDasCents,
  divHalfUpBigInt,
  evaluateCnaeMei,
  formatBrlFromCents,
  mulScaledHalfUp,
  normalizeSearchText,
  selectParams,
  toCents,
} from "./engine/core.js";

export {
  evaluateComprasPublicasMei,
  evaluateDesenquadramentoMei,
  evaluateFuncionarioMei,
  evaluatePerdaoDividasMei,
  evaluatePrecoNfseMei,
} from "./engine/mei-core.js";

export {
  computeAnnualIrpfCents,
  computeMonthlyIrrfCents,
  evaluateExportacaoServicos,
  evaluateFatorRMe,
  evaluateIrpfMei,
  evaluatePrevidenciaMei,
  evaluateReformaTributariaMe,
} from "./engine/tributario-base.js";

export {
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateGuiaOperacaoMei,
} from "./engine/conflitos-credito-guia.js";

export {
  evaluateNanoempreendedor,
  evaluateParcelamentoDividas,
  evaluateRetiradaSociosMe,
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
} from "./engine/me-estrategia.js";

export {
  evaluateCalendarioObrigacoes,
  evaluateCapitalGiroSplit,
  evaluateRescisaoEquipe,
  evaluateUnitEconomicsDifal,
} from "./engine/operacional.js";

export { evaluateValidadorXml } from "./engine/validador-xml.js";
export { evaluateRaioX } from "./engine/raio-x.js";
export {
  computeTaxaSiscomexCents,
  evaluateExportacaoProdutos,
  evaluateImportacaoProdutos,
  lookupNcmComex,
} from "./engine/comercio-exterior.js";
