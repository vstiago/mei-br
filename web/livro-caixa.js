import {
  AVISO_LEGAL_MEI,
  centsToFixed,
  divHalfUpBigInt,
  formatBrlFromCents,
  selectParams,
  toCents,
} from "./engine.js";
import { containsPiiInInput } from "./share-state.js";

export const LIVRO_CAIXA_SCHEMA = "mei-br-livro-caixa-v1";

export const MESES_LABELS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export const LIVRO_CAIXA_FIELDS = [
  "comercio_sem_nf",
  "comercio_com_nf",
  "industria_sem_nf",
  "industria_com_nf",
  "servicos_sem_nf",
  "servicos_com_nf",
  "compras_mercadorias",
  "despesas_comprovadas",
];

const FORBIDDEN_PII_KEYS = new Set([
  "cpf",
  "cnpj",
  "nome",
  "nome_completo",
  "razao_social",
  "nome_fantasia",
  "email",
  "telefone",
  "celular",
  "whatsapp",
  "pix",
  "chave_pix",
  "endereco",
  "logradouro",
]);

function normalizeMoneyInput(raw) {
  if (raw === null || raw === undefined || raw === "") {
    return 0n;
  }
  if (typeof raw === "bigint") {
    return raw < 0n ? 0n : raw;
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return 0n;
    return toCents(raw.toFixed(2));
  }
  let s = String(raw).trim();
  if (!s) return 0n;
  s = s.replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (s.includes(",")) {
    // Formato BR: 1.234,56 -> 1234.56
    s = s.replace(/\./g, "").replace(",", ".");
  }
  s = s.replace(/[^\d.]/g, "");
  if (!s || s === ".") return 0n;
  if (s.endsWith(".")) s = s.slice(0, -1);
  if (!/^\d+(\.\d+)?$/.test(s)) return 0n;
  const cents = toCents(s);
  return cents < 0n ? 0n : cents;
}

function emptyMonthRow(mes) {
  return {
    mes,
    comercio_sem_nf: "0.00",
    comercio_com_nf: "0.00",
    industria_sem_nf: "0.00",
    industria_com_nf: "0.00",
    servicos_sem_nf: "0.00",
    servicos_com_nf: "0.00",
    compras_mercadorias: "0.00",
    despesas_comprovadas: "0.00",
  };
}

export function createDefaultLivroCaixaState(ano = 2027, categoriaMei = "servicos") {
  const safeYear = Math.min(2035, Math.max(2020, Math.trunc(Number(ano) || 2027)));
  return {
    schema: LIVRO_CAIXA_SCHEMA,
    ano: safeYear,
    categoria_mei: categoriaMei || "servicos",
    meses: MESES_LABELS.map((_, idx) => emptyMonthRow(idx + 1)),
  };
}

export function createExampleLivroCaixaState(ano = 2027, categoriaMei = "misto") {
  const servicosComNf = [
    "3400.00",
    "3650.00",
    "3900.00",
    "4100.00",
    "4250.00",
    "4000.00",
    "4300.00",
    "4450.00",
    "4600.00",
    "4800.00",
    "5100.00",
    "5450.00",
  ];
  const servicosSemNf = [
    "450.00",
    "400.00",
    "520.00",
    "480.00",
    "600.00",
    "550.00",
    "500.00",
    "620.00",
    "580.00",
    "650.00",
    "700.00",
    "850.00",
  ];
  const comercioSemNf = [
    "800.00",
    "750.00",
    "900.00",
    "850.00",
    "950.00",
    "1100.00",
    "980.00",
    "1050.00",
    "1120.00",
    "1200.00",
    "1350.00",
    "1550.00",
  ];
  const comercioComNf = [
    "400.00",
    "450.00",
    "500.00",
    "450.00",
    "600.00",
    "550.00",
    "620.00",
    "680.00",
    "700.00",
    "750.00",
    "850.00",
    "950.00",
  ];
  const compras = [
    "620.00",
    "640.00",
    "710.00",
    "680.00",
    "790.00",
    "830.00",
    "810.00",
    "880.00",
    "920.00",
    "980.00",
    "1120.00",
    "1260.00",
  ];
  const despesas = [
    "550.00",
    "550.00",
    "580.00",
    "560.00",
    "610.00",
    "590.00",
    "620.00",
    "600.00",
    "640.00",
    "650.00",
    "680.00",
    "720.00",
  ];

  return {
    schema: LIVRO_CAIXA_SCHEMA,
    ano: Math.min(2035, Math.max(2020, Math.trunc(Number(ano) || 2027))),
    categoria_mei: categoriaMei || "misto",
    meses: MESES_LABELS.map((_, idx) => ({
      mes: idx + 1,
      comercio_sem_nf: comercioSemNf[idx],
      comercio_com_nf: comercioComNf[idx],
      industria_sem_nf: "0.00",
      industria_com_nf: "0.00",
      servicos_sem_nf: servicosSemNf[idx],
      servicos_com_nf: servicosComNf[idx],
      compras_mercadorias: compras[idx],
      despesas_comprovadas: despesas[idx],
    })),
  };
}

export function normalizeLivroCaixaState(input) {
  const base = createDefaultLivroCaixaState(input?.ano, input?.categoria_mei);
  const incoming = Array.isArray(input?.meses) ? input.meses : [];
  const byMes = new Map();
  for (let i = 0; i < incoming.length && i < 12; i++) {
    const row = incoming[i] || {};
    const mesNum = Number.isInteger(Number(row.mes)) && Number(row.mes) >= 1 && Number(row.mes) <= 12
      ? Number(row.mes)
      : i + 1;
    byMes.set(mesNum, row);
  }
  base.meses = base.meses.map((defRow) => {
    const src = byMes.get(defRow.mes) || {};
    const out = { mes: defRow.mes };
    for (const f of LIVRO_CAIXA_FIELDS) {
      out[f] = centsToFixed(normalizeMoneyInput(src[f]));
    }
    return out;
  });
  return base;
}

export function compactLivroCaixaForShare(state) {
  const normalized = normalizeLivroCaixaState(state);
  const compactMonths = {};
  for (const row of normalized.meses) {
    const vals = LIVRO_CAIXA_FIELDS.map((f) => {
      const c = normalizeMoneyInput(row[f]);
      if (c === 0n) return "0";
      return centsToFixed(c).replace(/\.00$/, "");
    });
    if (vals.some((v) => v !== "0")) {
      while (vals.length > 0 && vals[vals.length - 1] === "0") {
        vals.pop();
      }
      compactMonths[String(row.mes)] = vals;
    }
  }
  return {
    ano: normalized.ano,
    categoria_mei: normalized.categoria_mei,
    m: compactMonths,
  };
}

export function expandLivroCaixaFromShare(payload) {
  if (!payload || typeof payload !== "object") {
    return createDefaultLivroCaixaState();
  }
  if (Array.isArray(payload.meses)) {
    return normalizeLivroCaixaState(payload);
  }
  const base = createDefaultLivroCaixaState(payload.ano ?? payload.y, payload.categoria_mei ?? payload.c);
  const compactMap = payload.m && typeof payload.m === "object" ? payload.m : {};
  for (const row of base.meses) {
    const arr = compactMap[String(row.mes)];
    if (Array.isArray(arr)) {
      LIVRO_CAIXA_FIELDS.forEach((f, idx) => {
        row[f] = centsToFixed(normalizeMoneyInput(arr[idx] ?? "0"));
      });
    }
  }
  return base;
}

export function computeLivroCaixaSummary(state, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const normalized = normalizeLivroCaixaState(state);
  const isCaminhoneiro = normalized.categoria_mei === "caminhoneiro";
  const limiteAnualCents = isCaminhoneiro
    ? toCents(params.mei.limite_anual_caminhoneiro)
    : toCents(params.mei.limite_anual_geral);
  const toleranciaPctCents = toCents(params.mei.tolerancia_excesso_pct || "0.20");
  const limiteToleranciaCents =
    limiteAnualCents + divHalfUpBigInt(limiteAnualCents * toleranciaPctCents, 100n);

  let acumuladoCents = 0n;
  let totalComSemNfCents = 0n;
  let totalComComNfCents = 0n;
  let totalIndSemNfCents = 0n;
  let totalIndComNfCents = 0n;
  let totalServSemNfCents = 0n;
  let totalServComNfCents = 0n;
  let totalComprasCents = 0n;
  let totalDespesasCents = 0n;
  let mesesComMovimento = 0;
  let mesCruzou100 = null;
  let mesCruzou120 = null;

  const mesesResumo = normalized.meses.map((row) => {
    const comSem = normalizeMoneyInput(row.comercio_sem_nf);
    const comCom = normalizeMoneyInput(row.comercio_com_nf);
    const indSem = normalizeMoneyInput(row.industria_sem_nf);
    const indCom = normalizeMoneyInput(row.industria_com_nf);
    const servSem = normalizeMoneyInput(row.servicos_sem_nf);
    const servCom = normalizeMoneyInput(row.servicos_com_nf);
    const compras = normalizeMoneyInput(row.compras_mercadorias);
    const despesas = normalizeMoneyInput(row.despesas_comprovadas);

    const comTot = comSem + comCom;
    const indTot = indSem + indCom;
    const servTot = servSem + servCom;
    const totalMes = comTot + indTot + servTot;
    const saldoMes = totalMes - compras - despesas;

    acumuladoCents += totalMes;
    totalComSemNfCents += comSem;
    totalComComNfCents += comCom;
    totalIndSemNfCents += indSem;
    totalIndComNfCents += indCom;
    totalServSemNfCents += servSem;
    totalServComNfCents += servCom;
    totalComprasCents += compras;
    totalDespesasCents += despesas;

    if (totalMes > 0n || compras > 0n || despesas > 0n) {
      mesesComMovimento += 1;
    }
    if (mesCruzou100 === null && acumuladoCents > limiteAnualCents) {
      mesCruzou100 = row.mes;
    }
    if (mesCruzou120 === null && acumuladoCents > limiteToleranciaCents) {
      mesCruzou120 = row.mes;
    }

    return {
      mes: row.mes,
      label: MESES_LABELS[row.mes - 1],
      comercio_sem_nf: centsToFixed(comSem),
      comercio_com_nf: centsToFixed(comCom),
      comercio_total: centsToFixed(comTot),
      industria_sem_nf: centsToFixed(indSem),
      industria_com_nf: centsToFixed(indCom),
      industria_total: centsToFixed(indTot),
      servicos_sem_nf: centsToFixed(servSem),
      servicos_com_nf: centsToFixed(servCom),
      servicos_total: centsToFixed(servTot),
      total_mes: centsToFixed(totalMes),
      compras_mercadorias: centsToFixed(compras),
      despesas_comprovadas: centsToFixed(despesas),
      saldo_caixa_mes: centsToFixed(saldoMes),
      acumulado_ano: centsToFixed(acumuladoCents),
    };
  });

  const totalComercioCents = totalComSemNfCents + totalComComNfCents;
  const totalIndustriaCents = totalIndSemNfCents + totalIndComNfCents;
  const totalServicosCents = totalServSemNfCents + totalServComNfCents;
  const totalSemNfCents = totalComSemNfCents + totalIndSemNfCents + totalServSemNfCents;
  const totalComNfCents = totalComComNfCents + totalIndComNfCents + totalServComNfCents;
  const receitaBrutaTotalCents = totalComercioCents + totalIndustriaCents + totalServicosCents;
  const dasnComercioIndustriaCents = totalComercioCents + totalIndustriaCents;
  const lucroLiquidoAnualCents = receitaBrutaTotalCents - totalComprasCents - totalDespesasCents;

  // Parcela isenta IRPF sem contabilidade formal (art. 15 Lei 9.249/95):
  // 8% (0.08) comércio/indústria, 16% (0.16) transporte de passageiros, 32% (0.32) serviços.
  const presComIndPctInt = toCents(params.irpf?.presuncao_comercio_industria_carga || "0.08");
  const presServPctInt = toCents(params.irpf?.presuncao_servicos || "0.32");
  const presTranspPctInt = toCents(params.irpf?.presuncao_transporte_passageiros || "0.16");
  const baseIsentaServPctInt =
    normalized.categoria_mei === "transporte_passageiros" ? presTranspPctInt : presServPctInt;
  const isentaComIndCents = divHalfUpBigInt(dasnComercioIndustriaCents * presComIndPctInt, 100n);
  const isentaServCents = divHalfUpBigInt(totalServicosCents * baseIsentaServPctInt, 100n);
  const parcelaIsentaEstimadaCents = isentaComIndCents + isentaServCents;
  const lucroPositivoCents = lucroLiquidoAnualCents > 0n ? lucroLiquidoAnualCents : 0n;
  const parcelaIsentaLimitadaCents =
    parcelaIsentaEstimadaCents > lucroPositivoCents ? lucroPositivoCents : parcelaIsentaEstimadaCents;
  const parcelaTributavelCents =
    lucroPositivoCents > parcelaIsentaLimitadaCents
      ? lucroPositivoCents - parcelaIsentaLimitadaCents
      : 0n;

  const pctTetoCents =
    limiteAnualCents > 0n
      ? divHalfUpBigInt(receitaBrutaTotalCents * 10000n, limiteAnualCents)
      : 0n;
  const pctComprasCents =
    receitaBrutaTotalCents > 0n
      ? divHalfUpBigInt(totalComprasCents * 10000n, receitaBrutaTotalCents)
      : null;
  const pctSemNfCents =
    receitaBrutaTotalCents > 0n
      ? divHalfUpBigInt(totalSemNfCents * 10000n, receitaBrutaTotalCents)
      : 0n;
  const limiteComprasPctInt = toCents(params.mei.limite_compras_pct || "0.80");
  const alertaRegra80 =
    receitaBrutaTotalCents > 0n &&
    totalComprasCents > divHalfUpBigInt(receitaBrutaTotalCents * limiteComprasPctInt, 100n);

  let statusTeto = "dentro_teto";
  if (receitaBrutaTotalCents > limiteToleranciaCents) {
    statusTeto = "desenquadrado_retroativo";
  } else if (receitaBrutaTotalCents > limiteAnualCents) {
    statusTeto = "tolerancia_20";
  }

  const alertas = [];
  if (statusTeto === "desenquadrado_retroativo") {
    alertas.push(
      `DESENQUADRAMENTO CRÍTICO: Receita acumulada de ${formatBrlFromCents(receitaBrutaTotalCents)} ultrapassou 120% do teto (${formatBrlFromCents(limiteToleranciaCents)}) no mês ${mesCruzou120}. Risco de retroatividade a janeiro — simule na Ferramenta 2.`,
    );
  } else if (statusTeto === "tolerancia_20") {
    alertas.push(
      `Atenção (Tolerância até 20%): Receita de ${formatBrlFromCents(receitaBrutaTotalCents)} superou o teto anual (${formatBrlFromCents(limiteAnualCents)}) no mês ${mesCruzou100}. Haverá DAS do excesso e transição obrigatória para ME no ano seguinte.`,
    );
  }
  if (alertaRegra80) {
    alertas.push(
      `ALERTA REGRA DOS 80% (Res. CGSN 140 art. 105, III): Compras de mercadorias (${formatBrlFromCents(totalComprasCents)}) equivalem a ${centsToFixed(pctComprasCents)}% da receita — acima de 80%, o que pode causar desenquadramento de ofício.`,
    );
  }
  if (parcelaTributavelCents > 0n) {
    alertas.push(
      `Atenção IRPF no CPF: Sem escrituração contábil formal, cerca de ${formatBrlFromCents(parcelaTributavelCents)} do lucro líquido excede a presunção isenta e pode ser tributável no IRPF. Confira a Ferramenta 7.`,
    );
  }
  alertas.push(
    "Zero-PII ativo: nenhum dado sai deste navegador. Ao imprimir ou exportar, preencha CNPJ, Razão Social e assinatura apenas no documento físico.",
  );

  return {
    versao_tabela: params.meta.version,
    ano: normalized.ano,
    categoria_mei: normalized.categoria_mei,
    meses: mesesResumo,
    meses_com_movimento: mesesComMovimento,
    mes_cruzou_100: mesCruzou100,
    mes_cruzou_120: mesCruzou120,
    status_teto: statusTeto,
    limite_anual: centsToFixed(limiteAnualCents),
    limite_tolerancia_20: centsToFixed(limiteToleranciaCents),
    percentual_teto_atingido_pct: centsToFixed(pctTetoCents),
    comercio_sem_nf_total: centsToFixed(totalComSemNfCents),
    comercio_com_nf_total: centsToFixed(totalComComNfCents),
    total_comercio: centsToFixed(totalComercioCents),
    industria_sem_nf_total: centsToFixed(totalIndSemNfCents),
    industria_com_nf_total: centsToFixed(totalIndComNfCents),
    total_industria: centsToFixed(totalIndustriaCents),
    servicos_sem_nf_total: centsToFixed(totalServSemNfCents),
    servicos_com_nf_total: centsToFixed(totalServComNfCents),
    total_servicos: centsToFixed(totalServicosCents),
    dasn_comercio_industria_transporte: centsToFixed(dasnComercioIndustriaCents),
    dasn_servicos_geral: centsToFixed(totalServicosCents),
    receita_sem_nf_total: centsToFixed(totalSemNfCents),
    receita_com_nf_total: centsToFixed(totalComNfCents),
    percentual_sem_nf_pct: centsToFixed(pctSemNfCents),
    receita_bruta_total_anual: centsToFixed(receitaBrutaTotalCents),
    compras_mercadorias_total: centsToFixed(totalComprasCents),
    despesas_comprovadas_total: centsToFixed(totalDespesasCents),
    lucro_liquido_anual: centsToFixed(lucroLiquidoAnualCents),
    parcela_isenta_estimada: centsToFixed(parcelaIsentaLimitadaCents),
    parcela_tributavel_sem_contabilidade: centsToFixed(parcelaTributavelCents),
    percentual_compras_sobre_receita_pct:
      pctComprasCents === null ? null : centsToFixed(pctComprasCents),
    alerta_regra_80_compras: alertaRegra80,
    alertas,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

function assertNoPiiInObject(node, path = "root") {
  if (node === null || node === undefined) return;
  if (typeof node === "string") {
    if (containsPiiInInput(node)) {
      throw new Error(
        `Conteúdo rejeitado pela política Zero-PII em '${path}': remova CPF, CNPJ, e-mail, telefone ou Pix.`,
      );
    }
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, idx) => assertNoPiiInObject(item, `${path}[${idx}]`));
    return;
  }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      const lower = k.toLowerCase();
      if (FORBIDDEN_PII_KEYS.has(lower)) {
        throw new Error(
          `Campo proibido pela política Zero-PII ('${k}'): este arquivo não deve conter identificação pessoal.`,
        );
      }
      assertNoPiiInObject(v, `${path}.${k}`);
    }
  }
}

export function serializeLivroCaixaJson(state) {
  const normalized = normalizeLivroCaixaState(state);
  const serialized = JSON.stringify(normalized, null, 2);
  if (containsPiiInInput(serialized)) {
    throw new Error("Dados bloqueados pela política Zero-PII antes da exportação.");
  }
  return serialized;
}

export function parseLivroCaixaJson(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Arquivo JSON vazio.");
  }
  if (containsPiiInInput(rawText)) {
    throw new Error(
      "Arquivo JSON rejeitado pela política Zero-PII: remova CPF, CNPJ, e-mail, telefone ou chaves Pix.",
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Arquivo JSON inválido: verifique a sintaxe do backup.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Estrutura JSON inválida para o Livro-Caixa MEI.");
  }
  assertNoPiiInObject(parsed);
  if (!Array.isArray(parsed.meses)) {
    throw new Error("Arquivo JSON deve conter a lista 'meses' (1 a 12).");
  }
  return normalizeLivroCaixaState(parsed);
}

function ptBrDecimal(fixedStr) {
  return String(fixedStr || "0.00").replace(".", ",");
}

export function buildLivroCaixaCsv(summary, state) {
  const normalized = normalizeLivroCaixaState(state);
  const lines = [
    `# Relatorio Mensal das Receitas Brutas MEI (Anexo X Res. CGSN 140/2018) - Zero-PII`,
    `# Ano-calendario;${normalized.ano};Categoria;${normalized.categoria_mei};Tabela;${summary.versao_tabela}`,
    [
      "Mes",
      "Revenda Sem NF",
      "Revenda Com NF",
      "Industria Sem NF",
      "Industria Com NF",
      "Servicos Sem NF",
      "Servicos Com NF",
      "Total Receita Bruta",
      "Compras Mercadorias",
      "Despesas Comprovadas",
      "Saldo Caixa Mensal",
      "Acumulado Ano",
    ].join(";"),
  ];

  for (const m of summary.meses) {
    lines.push(
      [
        `${m.mes} - ${m.label}`,
        ptBrDecimal(m.comercio_sem_nf),
        ptBrDecimal(m.comercio_com_nf),
        ptBrDecimal(m.industria_sem_nf),
        ptBrDecimal(m.industria_com_nf),
        ptBrDecimal(m.servicos_sem_nf),
        ptBrDecimal(m.servicos_com_nf),
        ptBrDecimal(m.total_mes),
        ptBrDecimal(m.compras_mercadorias),
        ptBrDecimal(m.despesas_comprovadas),
        ptBrDecimal(m.saldo_caixa_mes),
        ptBrDecimal(m.acumulado_ano),
      ].join(";"),
    );
  }

  lines.push(
    [
      "TOTAL ANUAL",
      ptBrDecimal(summary.comercio_sem_nf_total),
      ptBrDecimal(summary.comercio_com_nf_total),
      ptBrDecimal(summary.industria_sem_nf_total),
      ptBrDecimal(summary.industria_com_nf_total),
      ptBrDecimal(summary.servicos_sem_nf_total),
      ptBrDecimal(summary.servicos_com_nf_total),
      ptBrDecimal(summary.receita_bruta_total_anual),
      ptBrDecimal(summary.compras_mercadorias_total),
      ptBrDecimal(summary.despesas_comprovadas_total),
      ptBrDecimal(summary.lucro_liquido_anual),
      ptBrDecimal(summary.receita_bruta_total_anual),
    ].join(";"),
  );
  lines.push("");
  lines.push("Espelho DASN-SIMEI;Valor (R$)");
  lines.push(
    `Receita Bruta Comercio/Industria/Transporte;${ptBrDecimal(summary.dasn_comercio_industria_transporte)}`,
  );
  lines.push(`Receita Bruta Prestacao de Servicos;${ptBrDecimal(summary.dasn_servicos_geral)}`);
  lines.push(`Receita Bruta Total Anual;${ptBrDecimal(summary.receita_bruta_total_anual)}`);
  lines.push(`Parcela Isenta Estimada (IRPF CPF);${ptBrDecimal(summary.parcela_isenta_estimada)}`);
  lines.push(
    `Parcela Tributavel Estimada s/ Contabilidade;${ptBrDecimal(summary.parcela_tributavel_sem_contabilidade)}`,
  );

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
