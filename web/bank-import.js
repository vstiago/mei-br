/**
 * Importador client-side Zero-PII de extratos bancários (.ofx / .csv) para o Livro-Caixa v2.
 * Descarta nomes, CPFs, CNPJs, chaves Pix, contas e descrições originais em memória antes
 * de retornar qualquer estrutura agregada ou pré-visualização anônima.
 */

import { centsToFixed, toCents } from "./engine/core.js";
import { normalizeLivroCaixaState, parseDelimitedText } from "./livro-caixa.js";
import { containsPiiInInput } from "./share-state.js";

export const MAX_BANK_FILE_CHARS = 5 * 1024 * 1024;
export const MAX_BANK_TRANSACTIONS = 20_000;

export const BANK_CSV_PRESETS = [
  { id: "auto", label: "Detecção automática (Nubank, Inter, Itaú, BB, Cora, OFX)" },
  { id: "nubank", label: "Nubank (Data, Valor, Identificador, Descrição)" },
  { id: "inter", label: "Banco Inter (CSV c/ cabeçalho e saldo)" },
  { id: "itau", label: "Itaú (Extrato CSV / Crédito & Débito)" },
  { id: "bb", label: "Banco do Brasil (CSV)" },
  { id: "cora", label: "Banco Cora PJ (CSV)" },
  { id: "generico", label: "CSV Genérico (Data; Descrição; Valor)" },
];

export const BANK_BATCH_CATEGORIES = [
  { id: "receita_servicos", label: "Receita — Serviços" },
  { id: "receita_comercio", label: "Receita — Comércio / Indústria" },
  { id: "compras_mercadorias", label: "Compra de Mercadorias / Insumos" },
  { id: "despesas_comprovadas", label: "Despesa Operacional Comprovada" },
  { id: "ignorar", label: "Ignorar (Transf. própria / aplicação / saldo)" },
];

const VALID_BATCH_CATEGORY_SET = new Set(BANK_BATCH_CATEGORIES.map((c) => c.id));

const MOTIVOS_ANONIMOS = {
  propria: "Transferencia propria / aplicacao / resgate (ignorado)",
  receita_comercio: "Receita identificada de comercio / vendas",
  receita_servicos: "Receita identificada de prestacao de servicos",
  receita_revisar: "Credito em conta (confirmar se comercio ou servico)",
  compra_mercadoria: "Compra identificada de mercadorias / atacado / insumos",
  despesa_operacional: "Despesa operacional / tributo / tarifa identificada",
  saida_revisar: "Debito / saida (revisar se compra de mercadoria ou despesa)",
};

const PII_INLINE_PATTERNS = [
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,
  /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /(?<!\d)\d{11,14}(?!\d)/g,
];

const OWN_TRANSFER_RE =
  /\b(mesma titularidade|transferencia propria|entre contas|resgate\w*|aplicac\w*|aplicar|cdb|rdb|lci|lca|poupanca|tesouro direto|cofrinho|caixinha|investimento\w*|estorno\w*|devolucao pix)\b/;
const COMMERCE_RE =
  /\b(mercado ?livre|shopee|amazon|ifood|rappi|pdv|maquininha\w*|balcao|loja\w*|varej\w*|cielo|stone|rede|pagseguro|getnet|sumup|infinitepay)\b/;
const PURCHASES_RE =
  /\b(fornecedor\w*|atacad\w*|distribuidor\w*|embalag\w*|insumo\w*|materia ?prima|mercadoria\w*|revenda\w*|estoque\w*|ceasa|assai|makro|tenda atacado)\b/;
const EXPENSES_RE =
  /\b(energia|enel|cemig|copel|light|celesc|agua|sabesp|sanepar|internet|vivo|claro|tim|oi|aluguel|condominio|contad\w*|contabilidade|das|pgmei|simples|inss|fgts|software|saas|tarifa\w*|iof|frete|correios|uber|combustivel|posto|ipva|seguro|telefone|hospedagem|dominio)\b/;
const BALANCE_ROW_RE =
  /\b(saldo anterior|saldo atual|saldo do dia|saldo bloqueado|saldo final|s\s*a\s*l\s*d\s*o)\b/;
const CORP_INST_RE =
  /\b(ltda|eireli|s\/a|epp|prefeitura|municipio|condominio|associacao|fundacao|secretaria|governo|tribunal)\b|\bs\.a\.(?=$|[\s,);:\-])/;
const CORP_ME_SUFFIX_RE = /(?:-\s*|\s+)(?:me|mei)(?=\s*(?:$|[,.;:/()\-]|cnpj|cpf|\d))/;
const ACQUIRER_MARKETPLACE_RE =
  /\b(mercado ?livre|mercado ?pago|shopee|amazon|ifood|rappi|cielo|stone|rede|pagseguro|pagbank|getnet|sumup|infinitepay|maquininha\w*|pagar\.?me|asaas|hotmart|kiwify|eduzz|picpay|stripe|ton)\b/;
const DIRECT_PUBLIC_OR_ASSOC_RE =
  /\b(prefeitura|municipio|condominio|associacao|fundacao|secretaria|governo|tribunal)\b/;

/**
 * Valida exatamente 11 dígitos de CPF pelos dois dígitos verificadores mod-11.
 * Rejeita sequências repetidas (ex.: 00000000000), telefones e NSUs inválidos.
 * @param {string} digits
 * @returns {boolean}
 */
export function isValidCpfDigits(digits) {
  const s = String(digits ?? "");
  if (!/^\d{11}$/.test(s) || /^(\d)\1{10}$/.test(s)) return false;
  let sum1 = 0;
  for (let i = 0; i < 9; i += 1) sum1 += Number(s[i]) * (10 - i);
  let dv1 = (sum1 * 10) % 11;
  if (dv1 === 10) dv1 = 0;
  if (dv1 !== Number(s[9])) return false;
  let sum2 = 0;
  for (let i = 0; i < 10; i += 1) sum2 += Number(s[i]) * (11 - i);
  let dv2 = (sum2 * 10) % 11;
  if (dv2 === 10) dv2 = 0;
  return dv2 === Number(s[10]);
}

/**
 * Valida exatamente 14 dígitos de CNPJ pelos dois dígitos verificadores mod-11.
 * Rejeita sequências repetidas (ex.: 11111111111111).
 * @param {string} digits
 * @returns {boolean}
 */
export function isValidCnpjDigits(digits) {
  const s = String(digits ?? "");
  if (!/^\d{14}$/.test(s) || /^(\d)\1{13}$/.test(s)) return false;
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum1 = 0;
  for (let i = 0; i < 12; i += 1) sum1 += Number(s[i]) * w1[i];
  const r1 = sum1 % 11;
  const dv1 = r1 < 2 ? 0 : 11 - r1;
  if (dv1 !== Number(s[12])) return false;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum2 = 0;
  for (let i = 0; i < 13; i += 1) sum2 += Number(s[i]) * w2[i];
  const r2 = sum2 % 11;
  const dv2 = r2 < 2 ? 0 : 11 - r2;
  return dv2 === Number(s[13]);
}

function scanTextForValidDocProfile(text) {
  const s = String(text ?? "");
  if (!s) return null;
  const cnpjFmt = s.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g) || [];
  for (const tok of cnpjFmt) {
    if (isValidCnpjDigits(tok.replace(/\D/g, ""))) return "pj";
  }
  const cnpjRaw = s.match(/(?<!\d)\d{14}(?!\d)/g) || [];
  for (const tok of cnpjRaw) {
    if (isValidCnpjDigits(tok)) return "pj";
  }
  const cpfFmt = s.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) || [];
  for (const tok of cpfFmt) {
    if (isValidCpfDigits(tok.replace(/\D/g, ""))) return "pf";
  }
  const cpfRaw = s.match(/(?<!\d)\d{11}(?!\d)/g) || [];
  for (const tok of cpfRaw) {
    if (isValidCpfDigits(tok)) return "pf";
  }
  return null;
}

/**
 * Classificação efêmera em memória (Zero-PII): retorna apenas "pf" | "pj" | "indeterminado"
 * e descarta imediatamente qualquer documento ou texto bruto.
 * @param {string} ephemeralHint
 * @param {string | readonly string[]} [ephemeralDocs]
 * @returns {"pf" | "pj" | "indeterminado"}
 */
export function inferCounterpartyProfileEphemeral(ephemeralHint, ephemeralDocs = "") {
  const hintStr = String(ephemeralHint ?? "");
  const norm = normalizeTextLocal(hintStr);
  // Adquirentes/marketplaces intermedeiam vendas PF e PJ: mesmo com CNPJ válido do
  // intermediador, o comprador final é desconhecido e deve ir para revisão manual.
  if (norm && ACQUIRER_MARKETPLACE_RE.test(norm) && !DIRECT_PUBLIC_OR_ASSOC_RE.test(norm)) {
    return "indeterminado";
  }

  const docList = Array.isArray(ephemeralDocs) ? ephemeralDocs : [ephemeralDocs];
  let sawCpfInDocs = false;
  for (const docItem of docList) {
    const res = scanTextForValidDocProfile(docItem);
    if (res === "pj") return "pj";
    if (res === "pf") sawCpfInDocs = true;
  }
  if (sawCpfInDocs) return "pf";

  const hintDoc = scanTextForValidDocProfile(hintStr);
  if (hintDoc) return hintDoc;

  if (!norm) return "indeterminado";
  if (CORP_INST_RE.test(norm) || CORP_ME_SUFFIX_RE.test(norm)) {
    return "pj";
  }
  return "indeterminado";
}

function resolveDefaultIndeterminadoNf(options) {
  if (
    options?.defaultIndeterminadoNf === "pf_sem_nf_individual" ||
    options?.defaultIndeterminadoNf === "com_nf_individual"
  ) {
    return options.defaultIndeterminadoNf;
  }
  return options?.useComNf === false ? "pf_sem_nf_individual" : "com_nf_individual";
}

function resolveCreditRouting(categoria, perfilCliente, baseConfianca, defaultIndeterminadoNf) {
  const isRevenue = categoria === "receita_servicos" || categoria === "receita_comercio";
  if (!isRevenue) {
    return { perfil_cliente: null, destino_nf: null, confianca: baseConfianca };
  }
  if (perfilCliente === "pj") {
    return {
      perfil_cliente: "pj",
      destino_nf: "com_nf_individual",
      confianca: baseConfianca,
    };
  }
  if (perfilCliente === "pf") {
    return {
      perfil_cliente: "pf",
      destino_nf: "pf_sem_nf_individual",
      confianca: baseConfianca,
    };
  }
  return {
    perfil_cliente: "indeterminado",
    destino_nf: defaultIndeterminadoNf,
    confianca: "revisar",
  };
}

function normalizeTextLocal(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function countPiiMatches(text) {
  let count = 0;
  const s = String(text ?? "");
  for (const pat of PII_INLINE_PATTERNS) {
    pat.lastIndex = 0;
    const m = s.match(pat);
    if (m) count += m.length;
  }
  return count;
}

export function decodeBankBuffer(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("iso-8859-1").decode(bytes);
  }
}

function parseSignedMoneyCents(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (/\b[d]\b$/i.test(s) || /-$/i.test(s)) {
    negative = true;
  }
  if (s.startsWith("-")) {
    negative = true;
  }
  s = s.replace(/R\$/gi, "").replace(/[CD+\-()\s]/gi, "");
  if (!s) return null;

  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const commas = (s.match(/,/g) || []).length;
    s = commas > 1 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot >= 0) {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) s = s.replace(/\./g, "");
  }
  s = s.replace(/[^\d.]/g, "");
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return null;
  const absC = toCents(s);
  return negative ? -absC : absC;
}

function parseDateYearMonth(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const iso = s.match(/^(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const ano = Number(iso[1]);
    const mes = Number(iso[2]);
    if (mes >= 1 && mes <= 12) return { ano, mes };
  }
  const br4 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](20\d{2})/);
  if (br4) {
    const mes = Number(br4[2]);
    const ano = Number(br4[3]);
    if (mes >= 1 && mes <= 12) return { ano, mes };
  }
  const br2 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})(?!\d)/);
  if (br2) {
    const mes = Number(br2[2]);
    const ano = 2000 + Number(br2[3]);
    if (mes >= 1 && mes <= 12) return { ano, mes };
  }
  const compact = s.match(/^(20\d{2})(0[1-9]|1[0-2])([0-3]\d)/);
  if (compact) {
    return { ano: Number(compact[1]), mes: Number(compact[2]) };
  }
  return null;
}

function defaultCreditCategory(defaultCat) {
  return defaultCat === "receita_comercio" ? "receita_comercio" : "receita_servicos";
}

function classifyBankMovement(signedCents, ephemeralHint, defaultRevCat) {
  const norm = normalizeTextLocal(ephemeralHint);
  if (OWN_TRANSFER_RE.test(norm)) {
    return {
      categoria: "ignorar",
      motivo_anonimo: MOTIVOS_ANONIMOS.propria,
      confianca: "alta",
    };
  }
  if (signedCents > 0n) {
    if (COMMERCE_RE.test(norm)) {
      return {
        categoria: "receita_comercio",
        motivo_anonimo: MOTIVOS_ANONIMOS.receita_comercio,
        confianca: "alta",
      };
    }
    if (/\b(honorario|consultoria|servico|servicos|freela|desenvolvimento|manutencao|nfse|projeto)\b/.test(norm)) {
      return {
        categoria: "receita_servicos",
        motivo_anonimo: MOTIVOS_ANONIMOS.receita_servicos,
        confianca: "alta",
      };
    }
    const defCat = defaultCreditCategory(defaultRevCat);
    const hasHint = /\b(pix|ted|doc|recebido|venda|pagamento recebido|cliente)\b/.test(norm);
    return {
      categoria: defCat,
      motivo_anonimo: hasHint
        ? defCat === "receita_comercio"
          ? MOTIVOS_ANONIMOS.receita_comercio
          : MOTIVOS_ANONIMOS.receita_servicos
        : MOTIVOS_ANONIMOS.receita_revisar,
      confianca: hasHint ? "media" : "revisar",
    };
  }
  if (PURCHASES_RE.test(norm)) {
    return {
      categoria: "compras_mercadorias",
      motivo_anonimo: MOTIVOS_ANONIMOS.compra_mercadoria,
      confianca: "alta",
    };
  }
  if (EXPENSES_RE.test(norm)) {
    return {
      categoria: "despesas_comprovadas",
      motivo_anonimo: MOTIVOS_ANONIMOS.despesa_operacional,
      confianca: "alta",
    };
  }
  return {
    categoria: "despesas_comprovadas",
    motivo_anonimo: MOTIVOS_ANONIMOS.saida_revisar,
    confianca: "revisar",
  };
}

function extractOfxTag(block, tagName) {
  const xmlPat = new RegExp(`<${tagName}>\\s*([^<]*?)\\s*</${tagName}>`, "i");
  const xmlM = xmlPat.exec(block);
  if (xmlM) return xmlM[1].trim();
  const sgmlPat = new RegExp(`<${tagName}>\\s*([^\\r\\n<]*)`, "i");
  const sgmlM = sgmlPat.exec(block);
  return sgmlM ? sgmlM[1].trim() : "";
}

function finalizeBatchResult(items, meta) {
  let totalReceitasC = 0n;
  let totalComprasC = 0n;
  let totalDespesasC = 0n;
  let totalComNfIndivC = 0n;
  let totalPfSemNfIndivC = 0n;
  let qtdPj = 0;
  let qtdPf = 0;
  let qtdIndeterminado = 0;
  let ignoradosCount = 0;
  const anosSet = new Set();
  const mesesSet = new Set();

  for (const it of items) {
    anosSet.add(it.ano);
    mesesSet.add(it.mes);
    const valC = BigInt(it.valor_cents);
    if (it.categoria === "ignorar") ignoradosCount += 1;
    else if (it.categoria === "receita_servicos" || it.categoria === "receita_comercio") {
      totalReceitasC += valC;
      if (it.perfil_cliente === "pj") qtdPj += 1;
      else if (it.perfil_cliente === "pf") qtdPf += 1;
      else qtdIndeterminado += 1;
      if (it.destino_nf === "pf_sem_nf_individual") totalPfSemNfIndivC += valC;
      else totalComNfIndivC += valC;
    } else if (it.categoria === "compras_mercadorias") {
      totalComprasC += valC;
    } else if (it.categoria === "despesas_comprovadas") {
      totalDespesasC += valC;
    }
  }

  const out = {
    schema: "mei-br-bank-batch-v1",
    formato_origem: meta.formato_origem,
    preset_detectado: meta.preset_detectado,
    total_itens: items.length,
    itens_validos: items.length - ignoradosCount,
    itens_ignorados: ignoradosCount,
    linhas_saldo_descartadas: meta.linhas_saldo_descartadas || 0,
    total_receitas_brl: centsToFixed(totalReceitasC),
    total_com_nf_individual_brl: centsToFixed(totalComNfIndivC),
    total_pf_sem_nf_individual_brl: centsToFixed(totalPfSemNfIndivC),
    total_compras_brl: centsToFixed(totalComprasC),
    total_despesas_brl: centsToFixed(totalDespesasC),
    qtd_pj: qtdPj,
    qtd_pf: qtdPf,
    qtd_indeterminado: qtdIndeterminado,
    anos_encontrados: [...anosSet].sort((a, b) => a - b),
    meses_encontrados: [...mesesSet].sort((a, b) => a - b),
    pii_descartados_resumo: meta.pii_descartados_resumo,
    itens: items,
  };

  const piiReason = containsPiiInInput(out);
  if (piiReason) {
    throw new Error(`Falha na sanitização zero-PII do extrato: ${piiReason}`);
  }
  return out;
}

export function parseOfxZeroPii(rawText, options = {}) {
  const defaultRevCat = options.defaultRevenueCategory || "receita_servicos";
  const defaultIndeterminadoNf = resolveDefaultIndeterminadoNf(options);
  const text = String(rawText ?? "");
  if (text.length > MAX_BANK_FILE_CHARS) {
    throw new Error(
      `Extrato OFX excede o limite máximo de segurança (${MAX_BANK_FILE_CHARS} caracteres).`,
    );
  }
  let headersPiiDescartados = 0;
  for (const headerTag of ["ACCTID", "BANKID", "BRANCHID", "ORG", "FID", "USERID", "ACCTKEY"]) {
    const matches = text.match(new RegExp(`<${headerTag}>`, "gi"));
    if (matches) headersPiiDescartados += matches.length;
  }

  const trnRe = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi;
  const items = [];
  let inlinePiiDescartados = 0;
  let idsTransacaoDescartados = 0;
  let idx = 0;

  let m;
  while ((m = trnRe.exec(text)) !== null) {
    const block = m[1];
    const dtStr = extractOfxTag(block, "DTPOSTED") || extractOfxTag(block, "DTUSER");
    const amtStr = extractOfxTag(block, "TRNAMT");
    const ym = parseDateYearMonth(dtStr);
    const signedC = parseSignedMoneyCents(amtStr);
    if (!ym || signedC === null || signedC === 0n) continue;

    if (idx >= MAX_BANK_TRANSACTIONS) {
      throw new Error(
        `Extrato OFX excede o limite de segurança de ${MAX_BANK_TRANSACTIONS} lançamentos.`,
      );
    }

    if (/<FITID>/i.test(block)) idsTransacaoDescartados += 1;
    if (/<CHECKNUM>/i.test(block)) idsTransacaoDescartados += 1;
    if (/<REFNUM>/i.test(block)) idsTransacaoDescartados += 1;

    const memo = extractOfxTag(block, "MEMO");
    const payee = extractOfxTag(block, "NAME");
    const trnType = extractOfxTag(block, "TRNTYPE");
    const combinedHint = `${trnType} ${payee} ${memo}`;
    inlinePiiDescartados += countPiiMatches(combinedHint);

    const cls = classifyBankMovement(signedC, combinedHint, defaultRevCat);
    const perfilRaw = inferCounterpartyProfileEphemeral(combinedHint, "");
    const routing = resolveCreditRouting(
      cls.categoria,
      perfilRaw,
      cls.confianca,
      defaultIndeterminadoNf,
    );
    const absC = signedC < 0n ? -signedC : signedC;
    idx += 1;
    items.push({
      id: idx,
      ano: ym.ano,
      mes: ym.mes,
      direcao: signedC >= 0n ? "credito" : "debito",
      valor: centsToFixed(absC),
      valor_cents: Number(absC),
      categoria: cls.categoria,
      perfil_cliente: routing.perfil_cliente,
      destino_nf: routing.destino_nf,
      motivo_anonimo: cls.motivo_anonimo,
      confianca: routing.confianca,
    });
  }

  return finalizeBatchResult(items, {
    formato_origem: "ofx",
    preset_detectado: "ofx_zero_pii",
    linhas_saldo_descartadas: 0,
    pii_descartados_resumo: {
      campos_conta_cabecalho: headersPiiDescartados,
      ids_bancarios_descartados: idsTransacaoDescartados,
      padroes_cpf_cnpj_email_removidos: inlinePiiDescartados,
      descricoes_originais_descartadas: items.length,
    },
  });
}

function findCsvHeaderRow(rows) {
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const rowNorm = rows[r].map((c) => normalizeTextLocal(c));
    const hasDate = rowNorm.some((c) => c === "data" || c.startsWith("data ") || c.includes("dt "));
    const hasAmount = rowNorm.some(
      (c) =>
        c === "valor" ||
        c.startsWith("valor ") ||
        c.includes("credito") ||
        c.includes("debito") ||
        c.includes("entrada") ||
        c.includes("saida"),
    );
    if (hasDate && hasAmount && rows[r].length >= 2) {
      return r;
    }
  }
  return -1;
}

function detectBankCsvPreset(headerNorm, requestedPreset) {
  if (requestedPreset && requestedPreset !== "auto") return requestedPreset;
  const joined = headerNorm.join("|");
  if (joined.includes("identificador") && joined.includes("descricao") && joined.includes("valor")) {
    return "nubank";
  }
  if (joined.includes("data lancamento") && joined.includes("historico") && joined.includes("saldo")) {
    return "inter";
  }
  if (joined.includes("tipo transacao") || (joined.includes("tipo") && joined.includes("descricao"))) {
    return "cora";
  }
  if (joined.includes("dependencia") || joined.includes("balancete")) {
    return "bb";
  }
  if (joined.includes("ag.") || (joined.includes("credito") && joined.includes("debito"))) {
    return "itau";
  }
  return "generico";
}

function findColIdx(headerNorm, candidates) {
  for (const cand of candidates) {
    const exact = headerNorm.findIndex((h) => h === cand);
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const partial = headerNorm.findIndex((h) => h.includes(cand));
    if (partial >= 0) return partial;
  }
  return -1;
}

export function parseBankCsvZeroPii(rawText, options = {}) {
  const text = String(rawText ?? "");
  if (text.length > MAX_BANK_FILE_CHARS) {
    throw new Error(
      `Extrato CSV excede o limite máximo de segurança (${MAX_BANK_FILE_CHARS} caracteres).`,
    );
  }
  const defaultRevCat = options.defaultRevenueCategory || "receita_servicos";
  const defaultIndeterminadoNf = resolveDefaultIndeterminadoNf(options);
  const rows = parseDelimitedText(text);
  if (rows.length === 0) {
    throw new Error("Arquivo CSV vazio ou sem linhas válidas.");
  }
  if (rows.length > MAX_BANK_TRANSACTIONS + 25) {
    throw new Error(
      `Extrato CSV excede o limite de segurança de ${MAX_BANK_TRANSACTIONS} lançamentos.`,
    );
  }

  const headerIdx = findCsvHeaderRow(rows);
  if (headerIdx < 0) {
    throw new Error(
      "Não foi possível localizar o cabeçalho do extrato CSV (colunas Data e Valor/Crédito/Débito).",
    );
  }

  const headerNorm = rows[headerIdx].map((c) => normalizeTextLocal(c));
  const preset = detectBankCsvPreset(headerNorm, options.preset || "auto");

  const colDate = findColIdx(headerNorm, ["data lancamento", "data movimentacao", "data", "dt"]);
  const colValor = findColIdx(headerNorm, ["valor", "valor r$", "quantia", "amount"]);
  const colCredit = findColIdx(headerNorm, ["credito", "entrada", "valor credito"]);
  const colDebit = findColIdx(headerNorm, ["debito", "saida", "valor debito"]);
  const colTipo = findColIdx(headerNorm, ["tipo transacao", "tipo", "natureza", "d c", "dc"]);

  const descCols = [];
  const docCols = [];
  let piiColsCount = 0;
  headerNorm.forEach((h, i) => {
    const isDocCol =
      h.includes("documento") ||
      h.includes("cpf") ||
      h.includes("cnpj") ||
      h === "doc" ||
      h === "cpf/cnpj";
    if (isDocCol) {
      docCols.push(i);
      piiColsCount += 1;
      return;
    }
    if (
      h.includes("identificador") ||
      h.includes("conta") ||
      h.includes("agencia") ||
      h.includes("ag.") ||
      h.includes("dependencia") ||
      h === "id"
    ) {
      piiColsCount += 1;
      return;
    }
    if (
      h.includes("descricao") ||
      h.includes("historico") ||
      h.includes("lancamento") ||
      h.includes("titulo") ||
      h.includes("detalhe") ||
      h.includes("categoria")
    ) {
      descCols.push(i);
    }
  });

  const items = [];
  let saldoLinhasDescartadas = 0;
  let inlinePiiDescartados = 0;
  let idx = 0;

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 2) continue;

    const rawDesc = descCols.map((ci) => row[ci] || "").join(" ").trim();
    const normRowAll = normalizeTextLocal(row.join(" "));
    if (BALANCE_ROW_RE.test(normRowAll)) {
      saldoLinhasDescartadas += 1;
      continue;
    }

    const ym = colDate >= 0 ? parseDateYearMonth(row[colDate]) : null;
    if (!ym) continue;

    let signedC = null;
    if (colValor >= 0 && row[colValor] !== undefined && String(row[colValor]).trim() !== "") {
      signedC = parseSignedMoneyCents(row[colValor]);
      if (signedC !== null && colTipo >= 0) {
        const tipoNorm = normalizeTextLocal(row[colTipo]);
        if (
          /^(debito|saida|d|pagamento|saque)$/.test(tipoNorm) ||
          tipoNorm.includes("saida") ||
          tipoNorm.includes("debito")
        ) {
          signedC = signedC > 0n ? -signedC : signedC;
        } else if (
          /^(credito|entrada|c|recebimento)$/.test(tipoNorm) ||
          tipoNorm.includes("entrada") ||
          tipoNorm.includes("credito")
        ) {
          signedC = signedC < 0n ? -signedC : signedC;
        }
      }
    } else if (colCredit >= 0 || colDebit >= 0) {
      const credC = colCredit >= 0 ? parseSignedMoneyCents(row[colCredit]) : null;
      const debC = colDebit >= 0 ? parseSignedMoneyCents(row[colDebit]) : null;
      if (credC !== null && credC !== 0n) {
        signedC = credC < 0n ? -credC : credC;
      } else if (debC !== null && debC !== 0n) {
        signedC = debC > 0n ? -debC : debC;
      }
    }

    if (signedC === null || signedC === 0n) continue;

    if (idx >= MAX_BANK_TRANSACTIONS) {
      throw new Error(
        `Extrato CSV excede o limite de segurança de ${MAX_BANK_TRANSACTIONS} lançamentos.`,
      );
    }

    const tipoHint = colTipo >= 0 ? String(row[colTipo] || "") : "";
    const docValues = docCols.map((ci) => String(row[ci] ?? "").trim()).filter(Boolean);
    inlinePiiDescartados += countPiiMatches(`${rawDesc} ${tipoHint} ${docValues.join(" ")}`);
    const cls = classifyBankMovement(signedC, `${tipoHint} ${rawDesc}`, defaultRevCat);
    const perfilRaw = inferCounterpartyProfileEphemeral(`${tipoHint} ${rawDesc}`, docValues);
    const routing = resolveCreditRouting(
      cls.categoria,
      perfilRaw,
      cls.confianca,
      defaultIndeterminadoNf,
    );
    const absC = signedC < 0n ? -signedC : signedC;
    idx += 1;
    items.push({
      id: idx,
      ano: ym.ano,
      mes: ym.mes,
      direcao: signedC >= 0n ? "credito" : "debito",
      valor: centsToFixed(absC),
      valor_cents: Number(absC),
      categoria: cls.categoria,
      perfil_cliente: routing.perfil_cliente,
      destino_nf: routing.destino_nf,
      motivo_anonimo: cls.motivo_anonimo,
      confianca: routing.confianca,
    });
  }

  return finalizeBatchResult(items, {
    formato_origem: "csv",
    preset_detectado: preset,
    linhas_saldo_descartadas: saldoLinhasDescartadas,
    pii_descartados_resumo: {
      campos_conta_cabecalho: headerIdx + piiColsCount,
      ids_bancarios_descartados: piiColsCount * items.length,
      padroes_cpf_cnpj_email_removidos: inlinePiiDescartados,
      descricoes_originais_descartadas: items.length,
    },
  });
}

export function parseBankStatementZeroPii(rawText, options = {}) {
  const raw = String(rawText ?? "");
  if (raw.length > MAX_BANK_FILE_CHARS) {
    throw new Error(
      `Extrato excede o limite máximo de segurança (${MAX_BANK_FILE_CHARS} caracteres).`,
    );
  }
  const clean = raw.replace(/^\uFEFF/, "").trim();
  if (!clean) {
    throw new Error("Arquivo de extrato vazio.");
  }
  if (/<OFX>|OFXHEADER:|<STMTTRN>/i.test(clean)) {
    return parseOfxZeroPii(clean, options);
  }
  return parseBankCsvZeroPii(clean, options);
}

export function summarizeBankBatch(items) {
  let recServC = 0n;
  let recComC = 0n;
  let totalComNfIndivC = 0n;
  let totalPfSemNfIndivC = 0n;
  let qtdPj = 0;
  let qtdPf = 0;
  let qtdIndeterminado = 0;
  let comprasC = 0n;
  let despesasC = 0n;
  let ignorados = 0;

  for (const it of items || []) {
    const valC = BigInt(it.valor_cents ?? toCents(it.valor || "0"));
    if (it.categoria === "receita_servicos" || it.categoria === "receita_comercio") {
      if (it.categoria === "receita_servicos") recServC += valC;
      else recComC += valC;
      if (it.perfil_cliente === "pj") qtdPj += 1;
      else if (it.perfil_cliente === "pf") qtdPf += 1;
      else qtdIndeterminado += 1;
      if (it.destino_nf === "pf_sem_nf_individual") totalPfSemNfIndivC += valC;
      else totalComNfIndivC += valC;
    } else if (it.categoria === "compras_mercadorias") comprasC += valC;
    else if (it.categoria === "despesas_comprovadas") despesasC += valC;
    else ignorados += 1;
  }

  return {
    total_receitas_brl: centsToFixed(recServC + recComC),
    receita_servicos_brl: centsToFixed(recServC),
    receita_comercio_brl: centsToFixed(recComC),
    total_com_nf_individual_brl: centsToFixed(totalComNfIndivC),
    total_pf_sem_nf_individual_brl: centsToFixed(totalPfSemNfIndivC),
    qtd_pj: qtdPj,
    qtd_pf: qtdPf,
    qtd_indeterminado: qtdIndeterminado,
    total_compras_brl: centsToFixed(comprasC),
    total_despesas_brl: centsToFixed(despesasC),
    itens_validos: (items || []).length - ignorados,
    itens_ignorados: ignorados,
  };
}

export function applyBankBatchToLivroCaixa(currentState, items, options = {}) {
  const base = normalizeLivroCaixaState(currentState);
  const targetYear =
    Number.isInteger(Number(options.targetYear)) && Number(options.targetYear) >= 2020
      ? Number(options.targetYear)
      : base.ano;
  base.ano = targetYear;

  const mergeMode = options.mergeMode === "substituir_meses" ? "substituir_meses" : "somar";
  const fallbackComNf = options.useComNf !== false;
  const allBatchFields = [
    "servicos_com_nf",
    "servicos_sem_nf",
    "comercio_com_nf",
    "comercio_sem_nf",
    "compras_mercadorias",
    "despesas_comprovadas",
  ];

  const deltasByMonth = new Map();
  let appliedCount = 0;
  let ignoredOtherYear = 0;

  for (const item of items || []) {
    if (!item || !VALID_BATCH_CATEGORY_SET.has(item.categoria) || item.categoria === "ignorar") {
      continue;
    }
    if (options.filterByTargetYear && Number(item.ano) !== targetYear) {
      ignoredOtherYear += 1;
      continue;
    }
    const mes = Number(item.mes);
    if (!Number.isInteger(mes) || mes < 1 || mes > 12) continue;
    const valC = BigInt(item.valor_cents ?? toCents(item.valor || "0"));
    if (valC <= 0n) continue;

    if (!deltasByMonth.has(mes)) {
      deltasByMonth.set(mes, {
        servicos_com_nf: 0n,
        servicos_sem_nf: 0n,
        comercio_com_nf: 0n,
        comercio_sem_nf: 0n,
        compras_mercadorias: 0n,
        despesas_comprovadas: 0n,
      });
    }
    const bucket = deltasByMonth.get(mes);
    const itemUseComNf =
      item.destino_nf === "com_nf_individual"
        ? true
        : item.destino_nf === "pf_sem_nf_individual"
          ? false
          : fallbackComNf;
    if (item.categoria === "receita_servicos") {
      bucket[itemUseComNf ? "servicos_com_nf" : "servicos_sem_nf"] += valC;
    } else if (item.categoria === "receita_comercio") {
      bucket[itemUseComNf ? "comercio_com_nf" : "comercio_sem_nf"] += valC;
    } else if (item.categoria === "compras_mercadorias") {
      bucket.compras_mercadorias += valC;
    } else if (item.categoria === "despesas_comprovadas") {
      bucket.despesas_comprovadas += valC;
    }
    appliedCount += 1;
  }

  for (const row of base.meses) {
    const bucket = deltasByMonth.get(row.mes);
    if (!bucket) continue;
    for (const field of allBatchFields) {
      const prevC = mergeMode === "substituir_meses" ? 0n : toCents(row[field] || "0");
      row[field] = centsToFixed(prevC + bucket[field]);
    }
  }

  const normalized = normalizeLivroCaixaState(base);
  const piiReason = containsPiiInInput(normalized);
  if (piiReason) {
    throw new Error(`Estado resultante violou política zero-PII: ${piiReason}`);
  }

  return {
    state: normalized,
    appliedCount,
    monthsAffected: deltasByMonth.size,
    ignoredOtherYear,
    mergeMode,
  };
}
