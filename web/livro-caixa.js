import {
  AVISO_LEGAL_MEI,
  centsToFixed,
  divHalfUpBigInt,
  formatBrlFromCents,
  selectParams,
  toCents,
} from "./engine/core.js";
import { containsPiiInInput } from "./share-state.js";
import { buildXlsxBytes, colIndexToLetter, readXlsxFirstSheetRows } from "./xlsx-mini.js";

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

export const CATEGORIA_LABELS = {
  servicos: "Prestação de Serviços em geral",
  comercio: "Comércio / Indústria",
  misto: "Comércio + Serviços (misto)",
  transporte_passageiros: "Transporte de Passageiros",
  caminhoneiro: "MEI Caminhoneiro (teto especial)",
};

export const ESTRATEGIA_NF_PF_OPTIONS = [
  "nao_informada",
  "dasn_anual",
  "consolidada_mensal",
  "individual_por_operacao",
];

const ESTRATEGIA_NF_PF_SET = new Set(ESTRATEGIA_NF_PF_OPTIONS);

export const ESTRATEGIA_NF_PF_LABELS = {
  nao_informada: "Não informada",
  dasn_anual: "DASN-SIMEI anual (CGSN 195 — ano-base 2027+)",
  consolidada_mensal: "Nota consolidada mensal (CGSN 196)",
  individual_por_operacao: "Nota individual por operação",
};

function normalizeEstrategiaNfPf(raw) {
  const s = String(raw ?? "").trim();
  return ESTRATEGIA_NF_PF_SET.has(s) ? s : "nao_informada";
}

export function getFechamentoPfCategoryMeta(categoriaMei) {
  if (categoriaMei === "caminhoneiro") {
    return {
      servLabel: "Serviços municipais (Emissor Nacional NFS-e)",
      comIndLabel: "Frete / Transporte de Cargas (SEFAZ: CT-e / MDF-e / NFA-e)",
      transitNote:
        "Transporte intermunicipal/interestadual de cargas exige documento fiscal de trânsito na SEFAZ estadual (CT-e/MDF-e/NFA-e) — a DASN anual não substitui o documento de transporte; frete estritamente municipal (ISS) segue o Emissor Nacional NFS-e.",
    };
  }
  if (categoriaMei === "transporte_passageiros") {
    return {
      servLabel: "Transporte de Passageiros (NFS-e municipal ou SEFAZ: CT-e OS / BP-e)",
      comIndLabel: "Comércio / Indústria (SEFAZ estadual)",
      transitNote:
        "Transporte municipal de passageiros (ISS) usa o Emissor Nacional NFS-e; trajetos intermunicipais/interestaduais (ICMS) seguem documento estadual da SEFAZ (CT-e OS, BP-e ou NFA-e conforme a UF).",
    };
  }
  return {
    servLabel: "Serviços (Emissor Nacional NFS-e)",
    comIndLabel: "Comércio / Indústria (SEFAZ estadual)",
    transitNote:
      "Remessas de comércio/indústria com trânsito físico (Correios/transportadora) exigem documento fiscal em trânsito na SEFAZ estadual (NF-e/NFA-e) — nem a consolidada mensal nem a DASN anual substituem a nota em trânsito.",
  };
}

const FIELD_META = {
  comercio_sem_nf: {
    label: "Comércio Sem NF",
    shortLabel: "Com. s/ NF",
    csvHeader: "Revenda Sem NF",
    role: "revenue",
  },
  comercio_com_nf: {
    label: "Comércio Com NF",
    shortLabel: "Com. c/ NF",
    csvHeader: "Revenda Com NF",
    role: "revenue",
  },
  industria_sem_nf: {
    label: "Indústria Sem NF",
    shortLabel: "Ind. s/ NF",
    csvHeader: "Industria Sem NF",
    role: "revenue",
  },
  industria_com_nf: {
    label: "Indústria Com NF",
    shortLabel: "Ind. c/ NF",
    csvHeader: "Industria Com NF",
    role: "revenue",
  },
  servicos_sem_nf: {
    label: "Serviços Sem NF",
    shortLabel: "Serv. s/ NF",
    csvHeader: "Servicos Sem NF",
    role: "revenue",
  },
  servicos_com_nf: {
    label: "Serviços Com NF",
    shortLabel: "Serv. c/ NF",
    csvHeader: "Servicos Com NF",
    role: "revenue",
  },
  compras_mercadorias: {
    label: "Compras de Mercadorias",
    shortLabel: "Compras",
    csvHeader: "Compras Mercadorias",
    role: "purchases",
  },
  despesas_comprovadas: {
    label: "Despesas Comprovadas",
    shortLabel: "Despesas",
    csvHeader: "Despesas Comprovadas",
    role: "expenses",
  },
};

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
  if (/^-/.test(s)) return 0n;
  s = s.replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastComma > lastDot) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (lastComma >= 0) {
    const commaCount = (s.match(/,/g) || []).length;
    s = commaCount > 1 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot >= 0) {
    const dotCount = (s.match(/\./g) || []).length;
    if (dotCount > 1) s = s.replace(/\./g, "");
  }
  s = s.replace(/[^\d.]/g, "");
  if (!s || s === ".") return 0n;
  if (s.endsWith(".")) s = s.slice(0, -1);
  if (!/^\d+(\.\d+)?$/.test(s)) return 0n;
  const cents = toCents(s);
  return cents < 0n ? 0n : cents;
}

function centsToNumber(cents) {
  const fixed = centsToFixed(cents);
  return Number(fixed);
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

const FIELD_META_2027 = {
  comercio_sem_nf: {
    label: "Comércio PF s/ NF indiv. (Consolidada/DASN)",
    shortLabel: "Com. PF s/ NF",
    csvHeader: "Revenda PF s/ NF indiv.",
  },
  comercio_com_nf: {
    label: "Comércio Com NF indiv. (PJ + PF c/ pedido)",
    shortLabel: "Com. c/ NF indiv.",
    csvHeader: "Revenda Com NF indiv.",
  },
  industria_sem_nf: {
    label: "Indústria PF s/ NF indiv. (Consolidada/DASN)",
    shortLabel: "Ind. PF s/ NF",
    csvHeader: "Industria PF s/ NF indiv.",
  },
  industria_com_nf: {
    label: "Indústria Com NF indiv. (PJ + PF c/ pedido)",
    shortLabel: "Ind. c/ NF indiv.",
    csvHeader: "Industria Com NF indiv.",
  },
  servicos_sem_nf: {
    label: "Serviços PF s/ NF indiv. (Consolidada/DASN)",
    shortLabel: "Serv. PF s/ NF",
    csvHeader: "Servicos PF s/ NF indiv.",
  },
  servicos_com_nf: {
    label: "Serviços Com NF indiv. (PJ + PF c/ pedido)",
    shortLabel: "Serv. c/ NF indiv.",
    csvHeader: "Servicos Com NF indiv.",
  },
};

function makeFieldColumn(field, custom = {}, is2027Plus = false) {
  const meta = FIELD_META[field];
  const meta27 = is2027Plus ? FIELD_META_2027[field] : null;
  return {
    id: custom.id || field,
    fields: [field],
    primaryField: field,
    label: custom.label || meta27?.label || meta.label,
    shortLabel: custom.shortLabel || meta27?.shortLabel || meta.shortLabel,
    csvHeader: custom.csvHeader || meta27?.csvHeader || meta.csvHeader,
    role: meta.role,
  };
}

export function getActiveLivroCaixaColumns(categoriaMei = "servicos", state = null, options = {}) {
  const cat = CATEGORIA_LABELS[categoriaMei] ? categoriaMei : "servicos";
  const showAll = Boolean(options.showAll);
  const simplified = Boolean(options.simplified);
  const includeNonZeroHidden = Boolean(options.includeNonZeroHidden);
  const is2027Plus = state !== null && state !== undefined && Number(state.ano) >= 2027;
  const colOf = (field, custom = {}) => makeFieldColumn(field, custom, is2027Plus);

  let cols;
  if (showAll) {
    if (simplified) {
      cols = [
        {
          id: "rec_comercio",
          fields: ["comercio_sem_nf", "comercio_com_nf"],
          primaryField: "comercio_com_nf",
          label: "Receita Comércio",
          shortLabel: "Rec. Comércio",
          csvHeader: "Receita Comercio",
          role: "revenue",
        },
        {
          id: "rec_industria",
          fields: ["industria_sem_nf", "industria_com_nf"],
          primaryField: "industria_com_nf",
          label: "Receita Indústria",
          shortLabel: "Rec. Indústria",
          csvHeader: "Receita Industria",
          role: "revenue",
        },
        {
          id: "rec_servicos",
          fields: ["servicos_sem_nf", "servicos_com_nf"],
          primaryField: "servicos_com_nf",
          label: "Receita Serviços",
          shortLabel: "Rec. Serviços",
          csvHeader: "Receita Servicos",
          role: "revenue",
        },
        makeFieldColumn("compras_mercadorias"),
        makeFieldColumn("despesas_comprovadas"),
      ];
    } else {
      cols = LIVRO_CAIXA_FIELDS.map((f) => colOf(f));
    }
  } else if (cat === "servicos") {
    cols = simplified
      ? [
          {
            id: "rec_servicos",
            fields: ["servicos_sem_nf", "servicos_com_nf"],
            primaryField: "servicos_com_nf",
            label: "Receita Serviços",
            shortLabel: "Receita Serviços",
            csvHeader: "Receita Servicos",
            role: "revenue",
          },
          colOf("despesas_comprovadas"),
        ]
      : [
          colOf("servicos_sem_nf"),
          colOf("servicos_com_nf"),
          colOf("despesas_comprovadas"),
        ];
  } else if (cat === "comercio") {
    cols = simplified
      ? [
          {
            id: "rec_comercio",
            fields: ["comercio_sem_nf", "comercio_com_nf"],
            primaryField: "comercio_com_nf",
            label: "Receita Comércio",
            shortLabel: "Receita Comércio",
            csvHeader: "Receita Comercio",
            role: "revenue",
          },
          colOf("compras_mercadorias"),
          colOf("despesas_comprovadas"),
        ]
      : [
          colOf("comercio_sem_nf"),
          colOf("comercio_com_nf"),
          colOf("compras_mercadorias"),
          colOf("despesas_comprovadas"),
        ];
  } else if (cat === "transporte_passageiros") {
    cols = simplified
      ? [
          {
            id: "rec_transporte",
            fields: ["servicos_sem_nf", "servicos_com_nf"],
            primaryField: "servicos_com_nf",
            label: "Receita Transporte",
            shortLabel: "Receita Transp.",
            csvHeader: "Receita Transporte",
            role: "revenue",
          },
          colOf("despesas_comprovadas"),
        ]
      : [
          colOf("servicos_sem_nf", {
            shortLabel: is2027Plus ? "Transp. PF s/ NF" : "Transp. s/ NF",
            label: is2027Plus
              ? "Transporte PF s/ NF indiv. (Consolidada/DASN)"
              : "Transporte Sem NF",
            csvHeader: is2027Plus ? "Transporte PF s/ NF indiv." : "Transporte Sem NF",
          }),
          colOf("servicos_com_nf", {
            shortLabel: is2027Plus ? "Transp. c/ NF indiv." : "Transp. c/ NF",
            label: is2027Plus
              ? "Transporte Com NF indiv. (PJ + PF c/ pedido)"
              : "Transporte Com NF",
            csvHeader: is2027Plus ? "Transporte Com NF indiv." : "Transporte Com NF",
          }),
          colOf("despesas_comprovadas"),
        ];
  } else if (cat === "caminhoneiro") {
    cols = simplified
      ? [
          {
            id: "rec_frete",
            fields: ["comercio_sem_nf", "comercio_com_nf"],
            primaryField: "comercio_com_nf",
            label: "Receita Frete",
            shortLabel: "Receita Frete",
            csvHeader: "Receita Frete",
            role: "revenue",
          },
          colOf("despesas_comprovadas"),
        ]
      : [
          colOf("comercio_sem_nf", {
            shortLabel: is2027Plus ? "Frete PF s/ NF" : "Frete s/ NF",
            label: is2027Plus ? "Frete PF s/ NF indiv. (Consolidada/DASN)" : "Frete Sem CT-e/NF",
            csvHeader: is2027Plus ? "Frete PF s/ NF indiv." : "Frete Sem NF",
          }),
          colOf("comercio_com_nf", {
            shortLabel: is2027Plus ? "Frete c/ CT-e/NF indiv." : "Frete c/ CT-e/NF",
            label: is2027Plus
              ? "Frete Com CT-e/NF indiv. (PJ + PF c/ pedido)"
              : "Frete Com CT-e/NF",
            csvHeader: is2027Plus ? "Frete Com CTe/NF indiv." : "Frete Com CTe/NF",
          }),
          colOf("despesas_comprovadas"),
        ];
  } else {
    // misto
    cols = simplified
      ? [
          {
            id: "rec_comercio",
            fields: ["comercio_sem_nf", "comercio_com_nf"],
            primaryField: "comercio_com_nf",
            label: "Receita Comércio",
            shortLabel: "Rec. Comércio",
            csvHeader: "Receita Comercio",
            role: "revenue",
          },
          {
            id: "rec_servicos",
            fields: ["servicos_sem_nf", "servicos_com_nf"],
            primaryField: "servicos_com_nf",
            label: "Receita Serviços",
            shortLabel: "Rec. Serviços",
            csvHeader: "Receita Servicos",
            role: "revenue",
          },
          colOf("compras_mercadorias"),
          colOf("despesas_comprovadas"),
        ]
      : [
          colOf("comercio_sem_nf"),
          colOf("comercio_com_nf"),
          colOf("servicos_sem_nf"),
          colOf("servicos_com_nf"),
          colOf("compras_mercadorias"),
          colOf("despesas_comprovadas"),
        ];
  }

  if (includeNonZeroHidden && state && Array.isArray(state.meses)) {
    const hiddenItems = getHiddenNonZeroFields(state, cols);
    if (hiddenItems.length > 0) {
      const extraCols = hiddenItems.map((h) => colOf(h.field));
      const merged = [...cols, ...extraCols];
      const rev = merged.filter((c) => c.role === "revenue");
      const pur = merged.filter((c) => c.role === "purchases");
      const exp = merged.filter((c) => c.role === "expenses");
      cols = [...rev, ...pur, ...exp];
    }
  }

  return cols;
}

export function getHiddenNonZeroFields(state, visibleColumns) {
  const covered = new Set();
  for (const col of visibleColumns || []) {
    for (const f of col.fields || []) covered.add(f);
  }
  const hiddenTotals = new Map();
  for (const f of LIVRO_CAIXA_FIELDS) {
    if (!covered.has(f)) hiddenTotals.set(f, 0n);
  }
  if (hiddenTotals.size === 0 || !Array.isArray(state?.meses)) return [];

  for (const row of state.meses) {
    for (const [f, acc] of hiddenTotals.entries()) {
      hiddenTotals.set(f, acc + normalizeMoneyInput(row?.[f]));
    }
  }

  const is2027Plus = state !== null && state !== undefined && Number(state.ano) >= 2027;
  const out = [];
  for (const [field, totalCents] of hiddenTotals.entries()) {
    if (totalCents > 0n) {
      const meta = FIELD_META[field];
      const meta27 = is2027Plus ? FIELD_META_2027[field] : null;
      out.push({
        field,
        label: meta27?.shortLabel || meta.shortLabel,
        fullLabel: meta27?.label || meta.label,
        totalFixed: centsToFixed(totalCents),
      });
    }
  }
  return out;
}

export function clearHiddenLivroCaixaFields(state, visibleColumns) {
  const normalized = normalizeLivroCaixaState(state);
  const covered = new Set();
  for (const col of visibleColumns || []) {
    for (const f of col.fields || []) covered.add(f);
  }
  normalized.meses = normalized.meses.map((row) => {
    const next = { ...row };
    for (const f of LIVRO_CAIXA_FIELDS) {
      if (!covered.has(f)) next[f] = "0.00";
    }
    return next;
  });
  return normalized;
}

export function getColumnCellCents(row, col) {
  let sum = 0n;
  for (const f of col?.fields || []) {
    sum += normalizeMoneyInput(row?.[f]);
  }
  return sum;
}

export function setColumnCellValue(row, col, rawValue) {
  const cents = normalizeMoneyInput(rawValue);
  const fixed = centsToFixed(cents);
  for (const f of col?.fields || []) {
    row[f] = f === col.primaryField ? fixed : "0.00";
  }
  return row;
}

export function createDefaultLivroCaixaState(
  ano = 2027,
  categoriaMei = "servicos",
  estrategiaNfPf2027 = "nao_informada",
) {
  const safeYear = Math.min(2035, Math.max(2020, Math.trunc(Number(ano) || 2027)));
  return {
    schema: LIVRO_CAIXA_SCHEMA,
    ano: safeYear,
    categoria_mei: CATEGORIA_LABELS[categoriaMei] ? categoriaMei : "servicos",
    estrategia_nf_pf_2027: normalizeEstrategiaNfPf(estrategiaNfPf2027),
    meses: MESES_LABELS.map((_, idx) => emptyMonthRow(idx + 1)),
  };
}

export function createExampleLivroCaixaState(
  ano = 2027,
  categoriaMei = "misto",
  estrategiaNfPf2027 = "nao_informada",
) {
  const safeYear = Math.min(2035, Math.max(2020, Math.trunc(Number(ano) || 2027)));
  const cat = CATEGORIA_LABELS[categoriaMei] ? categoriaMei : "misto";
  const estrategia = normalizeEstrategiaNfPf(estrategiaNfPf2027);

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

  if (cat === "servicos" || cat === "transporte_passageiros") {
    return {
      schema: LIVRO_CAIXA_SCHEMA,
      ano: safeYear,
      categoria_mei: cat,
      estrategia_nf_pf_2027: estrategia,
      meses: MESES_LABELS.map((_, idx) => ({
        ...emptyMonthRow(idx + 1),
        servicos_sem_nf: servicosSemNf[idx],
        servicos_com_nf: servicosComNf[idx],
        despesas_comprovadas: despesas[idx],
      })),
    };
  }

  if (cat === "comercio") {
    const comVendasSemNf = [
      "2100.00",
      "1950.00",
      "2250.00",
      "2300.00",
      "2500.00",
      "2600.00",
      "2450.00",
      "2700.00",
      "2850.00",
      "3000.00",
      "3300.00",
      "3800.00",
    ];
    const comVendasComNf = [
      "3100.00",
      "3200.00",
      "3400.00",
      "3500.00",
      "3700.00",
      "3650.00",
      "3800.00",
      "3950.00",
      "4100.00",
      "4250.00",
      "4600.00",
      "5200.00",
    ];
    const comCompras = [
      "2400.00",
      "2350.00",
      "2600.00",
      "2550.00",
      "2800.00",
      "2750.00",
      "2850.00",
      "2950.00",
      "3100.00",
      "3200.00",
      "3500.00",
      "4100.00",
    ];
    return {
      schema: LIVRO_CAIXA_SCHEMA,
      ano: safeYear,
      categoria_mei: cat,
      estrategia_nf_pf_2027: estrategia,
      meses: MESES_LABELS.map((_, idx) => ({
        ...emptyMonthRow(idx + 1),
        comercio_sem_nf: comVendasSemNf[idx],
        comercio_com_nf: comVendasComNf[idx],
        compras_mercadorias: comCompras[idx],
        despesas_comprovadas: despesas[idx],
      })),
    };
  }

  if (cat === "caminhoneiro") {
    const freteSemNf = [
      "1800.00",
      "1950.00",
      "2100.00",
      "2000.00",
      "2250.00",
      "2400.00",
      "2300.00",
      "2500.00",
      "2450.00",
      "2600.00",
      "2750.00",
      "2900.00",
    ];
    const freteComCte = [
      "12800.00",
      "13200.00",
      "13900.00",
      "14100.00",
      "14600.00",
      "15100.00",
      "14800.00",
      "15400.00",
      "15800.00",
      "16200.00",
      "16900.00",
      "17800.00",
    ];
    const dieselManutencao = [
      "4600.00",
      "4750.00",
      "4900.00",
      "4850.00",
      "5100.00",
      "5250.00",
      "5050.00",
      "5300.00",
      "5400.00",
      "5500.00",
      "5750.00",
      "5950.00",
    ];
    return {
      schema: LIVRO_CAIXA_SCHEMA,
      ano: safeYear,
      categoria_mei: cat,
      estrategia_nf_pf_2027: estrategia,
      meses: MESES_LABELS.map((_, idx) => ({
        ...emptyMonthRow(idx + 1),
        comercio_sem_nf: freteSemNf[idx],
        comercio_com_nf: freteComCte[idx],
        despesas_comprovadas: dieselManutencao[idx],
      })),
    };
  }

  // misto: preservado exatamente como na referência original para compatibilidade com testes
  return {
    schema: LIVRO_CAIXA_SCHEMA,
    ano: safeYear,
    categoria_mei: cat,
    estrategia_nf_pf_2027: estrategia,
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
  const base = createDefaultLivroCaixaState(
    input?.ano,
    input?.categoria_mei,
    input?.estrategia_nf_pf_2027,
  );
  const incoming = Array.isArray(input?.meses) ? input.meses : [];
  const byMes = new Map();
  for (let i = 0; i < incoming.length && i < 12; i++) {
    const row = incoming[i] || {};
    const mesNum =
      Number.isInteger(Number(row.mes)) && Number(row.mes) >= 1 && Number(row.mes) <= 12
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
  const out = {
    ano: normalized.ano,
    categoria_mei: normalized.categoria_mei,
    m: compactMonths,
  };
  if (normalized.estrategia_nf_pf_2027 !== "nao_informada") {
    out.e = normalized.estrategia_nf_pf_2027;
  }
  return out;
}

export function expandLivroCaixaFromShare(payload) {
  if (!payload || typeof payload !== "object") {
    return createDefaultLivroCaixaState();
  }
  if (Array.isArray(payload.meses)) {
    return normalizeLivroCaixaState(payload);
  }
  const base = createDefaultLivroCaixaState(
    payload.ano ?? payload.y,
    payload.categoria_mei ?? payload.c,
    payload.estrategia_nf_pf_2027 ?? payload.e,
  );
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
      `DESENQUADRAMENTO CRÍTICO: Receita acumulada de ${formatBrlFromCents(receitaBrutaTotalCents)} ultrapassou 120% do teto (${formatBrlFromCents(limiteToleranciaCents)}) no mês ${mesCruzou120}. Risco de retroatividade a janeiro — simule no Termômetro de Desenquadramento.`,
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
      `Atenção IRPF no CPF: Sem escrituração contábil formal, cerca de ${formatBrlFromCents(parcelaTributavelCents)} do lucro líquido excede a presunção isenta e pode ser tributável no IRPF. Confira na calculadora MEI no IRPF.`,
    );
  }
  const fechamentoMeses = mesesResumo.map((m) => {
    const servPfC = normalizeMoneyInput(m.servicos_sem_nf);
    const comIndPfC = normalizeMoneyInput(m.comercio_sem_nf) + normalizeMoneyInput(m.industria_sem_nf);
    return {
      mes: m.mes,
      label: m.label,
      servicos_base_pf: centsToFixed(servPfC),
      comercio_industria_base_pf: centsToFixed(comIndPfC),
      total_base_pf: centsToFixed(servPfC + comIndPfC),
    };
  });
  const fechamentoPfVigente = normalized.ano >= 2027;
  const fechamentoComIndC = totalComSemNfCents + totalIndSemNfCents;
  const fechamentoNfPf2027 = {
    vigente: fechamentoPfVigente,
    estrategia_nf_pf_2027: normalized.estrategia_nf_pf_2027,
    total_servicos_base_pf: centsToFixed(totalServSemNfCents),
    total_comercio_industria_base_pf: centsToFixed(fechamentoComIndC),
    total_base_pf: centsToFixed(totalSemNfCents),
    meses: fechamentoMeses,
  };

  const pfMeta = getFechamentoPfCategoryMeta(normalized.categoria_mei);
  const showTransitAlert =
    fechamentoComIndC > 0n ||
    ["comercio", "misto", "caminhoneiro", "transporte_passageiros"].includes(
      normalized.categoria_mei,
    );
  if (fechamentoPfVigente && totalSemNfCents > 0n) {
    if (normalized.estrategia_nf_pf_2027 === "individual_por_operacao") {
      alertas.push(
        `Atenção NF PF 2027 (individual por operação): há ${formatBrlFromCents(totalSemNfCents)} em "PF s/ NF indiv." pendente de emissão individual.`,
      );
    } else if (normalized.estrategia_nf_pf_2027 === "consolidada_mensal") {
      alertas.push(
        `Atenção NF Consolidada Mensal PF 2027 (anti-duplicidade, Res. CGSN 196/2026): emita até o último dia do próprio mês da operação (não dia 20). Após emitir a consolidada, NÃO mova o valor de "PF s/ NF indiv." para "Com NF indiv." nem misture PJ ou PF que pediu nota.`,
      );
    } else if (normalized.estrategia_nf_pf_2027 === "dasn_anual") {
      alertas.push(
        "Estratégia DASN anual PF (Res. CGSN 195/2026): as vendas PF de 2027+ serão declaradas como DF-e na DASN entregue a partir de 2028 (a DASN de maio/2027 refere-se ao ano-base 2026).",
      );
    }
    if (showTransitAlert) {
      alertas.push(`Atenção trânsito físico (SEFAZ): ${pfMeta.transitNote}`);
    }
    alertas.push(
      "Ressalva operacional pendente: manuais e notas técnicas operacionais da DASN-SIMEI como DF-e e da nota consolidada mensal dependem de publicação oficial da RFB, do CGSN e das SEFAZs estaduais.",
    );
  }
  alertas.push(
    "Privacidade ativa: nenhum dado sai deste navegador. Ao imprimir ou exportar, preencha CNPJ, Razão Social e assinatura apenas no documento físico.",
  );

  return {
    versao_tabela: params.meta.version,
    ano: normalized.ano,
    categoria_mei: normalized.categoria_mei,
    estrategia_nf_pf_2027: normalized.estrategia_nf_pf_2027,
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
    fechamento_nf_pf_2027: fechamentoNfPf2027,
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

function tsvNumericValue(cents) {
  const fixed = centsToFixed(cents);
  if (fixed.endsWith(".00")) {
    return fixed.slice(0, -3);
  }
  return fixed.replace(".", ",");
}

export function buildLivroCaixaCsv(summary, state, viewOptions = {}) {
  const normalized = normalizeLivroCaixaState(state);
  const cols = getActiveLivroCaixaColumns(normalized.categoria_mei, normalized, {
    ...viewOptions,
    includeNonZeroHidden: true,
  });

  const lines = [
    `# Relatorio Mensal das Receitas Brutas MEI (Anexo X Res. CGSN 140/2018) - Zero-PII`,
    `# Ano-calendario;${normalized.ano};Categoria;${normalized.categoria_mei};Tabela;${summary.versao_tabela}`,
    [
      "Mes",
      ...cols.map((c) => c.csvHeader || c.label),
      "Total Receita Bruta",
      "Saldo Caixa Mensal",
      "Acumulado Ano",
    ].join(";"),
  ];

  for (let i = 0; i < 12; i++) {
    const srcRow = normalized.meses[i];
    const sumRow = summary.meses[i];
    const colCells = cols.map((c) => ptBrDecimal(centsToFixed(getColumnCellCents(srcRow, c))));
    lines.push(
      [
        `${sumRow.mes} - ${sumRow.label}`,
        ...colCells,
        ptBrDecimal(sumRow.total_mes),
        ptBrDecimal(sumRow.saldo_caixa_mes),
        ptBrDecimal(sumRow.acumulado_ano),
      ].join(";"),
    );
  }

  const totalColCells = cols.map((c) => {
    let acc = 0n;
    for (const row of normalized.meses) acc += getColumnCellCents(row, c);
    return ptBrDecimal(centsToFixed(acc));
  });

  lines.push(
    [
      "TOTAL ANUAL",
      ...totalColCells,
      ptBrDecimal(summary.receita_bruta_total_anual),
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

  const output = `\uFEFF${lines.join("\r\n")}\r\n`;
  if (containsPiiInInput(output)) {
    throw new Error("CSV bloqueado pela política Zero-PII antes da exportação.");
  }
  return output;
}

function buildRowFormulas(cols, dataStartRow, rowNum) {
  const revLetters = [];
  let purLetter = null;
  let expLetter = null;
  cols.forEach((c, idx) => {
    const letter = colIndexToLetter(1 + idx);
    if (c.role === "revenue") revLetters.push(letter);
    else if (c.role === "purchases") purLetter = letter;
    else if (c.role === "expenses") expLetter = letter;
  });

  const totalLetter = colIndexToLetter(1 + cols.length);
  let totalFormula = "0";
  if (revLetters.length === 1) {
    totalFormula = `${revLetters[0]}${rowNum}`;
  } else if (revLetters.length > 1) {
    totalFormula = `SUM(${revLetters[0]}${rowNum}:${revLetters[revLetters.length - 1]}${rowNum})`;
  }

  let saldoFormula = `${totalLetter}${rowNum}`;
  if (purLetter) saldoFormula += `-${purLetter}${rowNum}`;
  if (expLetter) saldoFormula += `-${expLetter}${rowNum}`;

  const acumFormula = `SUM($${totalLetter}$${dataStartRow}:${totalLetter}${rowNum})`;
  return { totalFormula, saldoFormula, acumFormula, totalLetter };
}

export function buildLivroCaixaSheetsTsv(summary, state, viewOptions = {}) {
  const normalized = normalizeLivroCaixaState(state);
  const cols = getActiveLivroCaixaColumns(normalized.categoria_mei, normalized, {
    ...viewOptions,
    includeNonZeroHidden: true,
  });

  const headers = [
    "Mes",
    ...cols.map((c) => c.csvHeader || c.label),
    "Total Receita Mes",
    "Saldo Caixa Mes",
    "Acumulado Ano",
  ];
  const lines = [headers.join("\t")];

  const dataStartRow = 2;
  for (let i = 0; i < 12; i++) {
    const rowNum = dataStartRow + i;
    const srcRow = normalized.meses[i];
    const sumRow = summary.meses[i];
    const valCells = cols.map((c) => tsvNumericValue(getColumnCellCents(srcRow, c)));
    const { totalFormula, saldoFormula, acumFormula } = buildRowFormulas(cols, dataStartRow, rowNum);
    lines.push(
      [
        `${sumRow.mes} - ${sumRow.label}`,
        ...valCells,
        `=${totalFormula}`,
        `=${saldoFormula}`,
        `=${acumFormula}`,
      ].join("\t"),
    );
  }

  const totalRowNum = 14;
  const totalLetter = colIndexToLetter(1 + cols.length);
  const colSums = [];
  for (let i = 0; i < cols.length + 2; i++) {
    const letter = colIndexToLetter(1 + i);
    colSums.push(`=SUM(${letter}${dataStartRow}:${letter}${dataStartRow + 11})`);
  }
  lines.push(["TOTAL ANUAL", ...colSums, `=${totalLetter}${totalRowNum}`].join("\t"));

  const tsv = `${lines.join("\n")}\n`;
  if (containsPiiInInput(tsv)) {
    throw new Error("Conteúdo TSV bloqueado pela política Zero-PII.");
  }
  return tsv;
}

export function buildLivroCaixaXlsx(summary, state, viewOptions = {}) {
  const normalized = normalizeLivroCaixaState(state);
  const checkStr = JSON.stringify(normalized);
  if (containsPiiInInput(checkStr)) {
    throw new Error("Dados bloqueados pela política Zero-PII antes da exportação .xlsx.");
  }

  const cols = getActiveLivroCaixaColumns(normalized.categoria_mei, normalized, {
    ...viewOptions,
    includeNonZeroHidden: true,
  });
  const catLabel = CATEGORIA_LABELS[normalized.categoria_mei] || normalized.categoria_mei;
  const sheet1Name = `Livro-Caixa ${normalized.ano}`;

  const dataStartRow = 5;
  const totalRowNum = 17;

  const headerRow = [
    { v: "Mês", type: "s", style: 2 },
    ...cols.map((c) => ({ v: c.csvHeader || c.label, type: "s", style: 2 })),
    { v: "Total Receita Mês", type: "s", style: 2 },
    { v: "Saldo Caixa Mês", type: "s", style: 2 },
    { v: "Acumulado Ano", type: "s", style: 2 },
  ];

  const monthRows = [];
  for (let i = 0; i < 12; i++) {
    const rowNum = dataStartRow + i;
    const srcRow = normalized.meses[i];
    const sumRow = summary.meses[i];
    const { totalFormula, saldoFormula, acumFormula } = buildRowFormulas(cols, dataStartRow, rowNum);

    monthRows.push([
      { v: `${sumRow.mes} - ${sumRow.label}`, type: "s" },
      ...cols.map((c) => ({
        v: centsToNumber(getColumnCellCents(srcRow, c)),
        type: "n",
        style: 3,
      })),
      { type: "f", formula: totalFormula, v: Number(sumRow.total_mes), style: 3 },
      { type: "f", formula: saldoFormula, v: Number(sumRow.saldo_caixa_mes), style: 3 },
      { type: "f", formula: acumFormula, v: Number(sumRow.acumulado_ano), style: 3 },
    ]);
  }

  const totalColIdx = 1 + cols.length;
  const totalColLetter = colIndexToLetter(totalColIdx);
  const totalRow = [
    { v: "TOTAL ANUAL", type: "s", style: 6 },
    ...cols.map((c, idx) => {
      const letter = colIndexToLetter(1 + idx);
      let acc = 0n;
      for (const r of normalized.meses) acc += getColumnCellCents(r, c);
      return {
        type: "f",
        formula: `SUM(${letter}${dataStartRow}:${letter}${totalRowNum - 1})`,
        v: centsToNumber(acc),
        style: 4,
      };
    }),
    {
      type: "f",
      formula: `SUM(${totalColLetter}${dataStartRow}:${totalColLetter}${totalRowNum - 1})`,
      v: Number(summary.receita_bruta_total_anual),
      style: 4,
    },
    {
      type: "f",
      formula: `SUM(${colIndexToLetter(totalColIdx + 1)}${dataStartRow}:${colIndexToLetter(totalColIdx + 1)}${totalRowNum - 1})`,
      v: Number(summary.lucro_liquido_anual),
      style: 4,
    },
    {
      type: "f",
      formula: `${totalColLetter}${totalRowNum}`,
      v: Number(summary.receita_bruta_total_anual),
      style: 4,
    },
  ];

  const sheet1Rows = [
    [{ v: `Livro-Caixa & Relatório Mensal MEI (Anexo X Res. CGSN 140/2018) — ${normalized.ano}`, type: "s", style: 1 }],
    [
      { v: "Enquadramento", type: "s" },
      { v: catLabel, type: "s" },
      { v: "Categoria (ID)", type: "s" },
      { v: normalized.categoria_mei, type: "s" },
      { v: "Ano", type: "s" },
      { v: String(normalized.ano), type: "s" },
      { v: "Tabela", type: "s" },
      { v: summary.versao_tabela, type: "s" },
    ],
    [],
    headerRow,
    ...monthRows,
    totalRow,
  ];

  const sheet1Ref = `'${sheet1Name}'!`;
  const comIndRefs = [];
  const servRefs = [];
  let purRef = null;
  let expRef = null;
  cols.forEach((c, idx) => {
    const cellRef = `${sheet1Ref}${colIndexToLetter(1 + idx)}${totalRowNum}`;
    if (c.role === "purchases") {
      purRef = cellRef;
      return;
    }
    if (c.role === "expenses") {
      expRef = cellRef;
      return;
    }
    const isServ = c.fields.some((f) => f.startsWith("servicos_"));
    if (isServ) servRefs.push(cellRef);
    else comIndRefs.push(cellRef);
  });

  const dasnCampo1Cell = comIndRefs.length
    ? { type: "f", formula: comIndRefs.join("+"), v: Number(summary.dasn_comercio_industria_transporte), style: 3 }
    : { v: 0, type: "n", style: 3 };
  const dasnCampo2Cell = servRefs.length
    ? { type: "f", formula: servRefs.join("+"), v: Number(summary.dasn_servicos_geral), style: 3 }
    : { v: 0, type: "n", style: 3 };
  const comprasCell = purRef
    ? { type: "f", formula: purRef, v: Number(summary.compras_mercadorias_total), style: 3 }
    : { v: 0, type: "n", style: 3 };
  const despesasCell = expRef
    ? { type: "f", formula: expRef, v: Number(summary.despesas_comprovadas_total), style: 3 }
    : { v: 0, type: "n", style: 3 };

  const sheet2Rows = [
    [{ v: `Espelho DASN-SIMEI & Termômetro Fiscal — ${normalized.ano} (Sem CPF/CNPJ)`, type: "s", style: 1 }],
    [
      { v: "Indicador Oficial (DASN-SIMEI / IRPF CPF)", type: "s", style: 2 },
      { v: "Valor / Referência", type: "s", style: 2 },
    ],
    [{ v: "1. Receita Bruta Comércio / Indústria / Transporte Interm.", type: "s" }, dasnCampo1Cell],
    [{ v: "2. Receita Bruta Prestação de Serviços em Geral", type: "s" }, dasnCampo2Cell],
    [
      { v: "3. Receita Bruta Total Anual", type: "s", style: 6 },
      { type: "f", formula: "SUM(B3:B4)", v: Number(summary.receita_bruta_total_anual), style: 4 },
    ],
    [
      { v: `4. Teto Anual MEI (${catLabel})`, type: "s" },
      { v: Number(summary.limite_anual), type: "n", style: 3 },
    ],
    [
      { v: "5. Uso do Teto Anual MEI (%)", type: "s" },
      {
        type: "f",
        formula: "IF(B6>0,B5/B6,0)",
        v: Number(summary.percentual_teto_atingido_pct) / 100,
        style: 5,
      },
    ],
    [{ v: "6. Compras de Mercadorias (Trava 80%)", type: "s" }, comprasCell],
    [
      { v: "7. % Compras sobre Receita Bruta", type: "s" },
      {
        type: "f",
        formula: "IF(B5>0,B8/B5,0)",
        v: summary.percentual_compras_sobre_receita_pct
          ? Number(summary.percentual_compras_sobre_receita_pct) / 100
          : 0,
        style: 5,
      },
    ],
    [{ v: "8. Despesas Comprovadas", type: "s" }, despesasCell],
    [
      { v: "9. Lucro Líquido Anual Estimado", type: "s", style: 6 },
      { type: "f", formula: "B5-B8-B10", v: Number(summary.lucro_liquido_anual), style: 4 },
    ],
    [
      { v: "10. Parcela Isenta Estimada no IRPF (CPF)", type: "s" },
      { v: Number(summary.parcela_isenta_estimada), type: "n", style: 3 },
    ],
    [
      { v: "11. Parcela Tributável Estimada sem Contabilidade", type: "s" },
      { v: Number(summary.parcela_tributavel_sem_contabilidade), type: "n", style: 3 },
    ],
    [
      {
        v: "Privacidade ativa: preencha CNPJ, Razão Social e assinatura apenas no portal .gov.br ou documento impresso.",
        type: "s",
      },
    ],
  ];

  // Linhas 1–13 da aba "Espelho DASN-SIMEI" permanecem intactas; bloco informativo 2027+ inicia na linha 15.
  if (summary.fechamento_nf_pf_2027?.vigente) {
    const f27 = summary.fechamento_nf_pf_2027;
    const estLabel =
      ESTRATEGIA_NF_PF_LABELS[f27.estrategia_nf_pf_2027] || f27.estrategia_nf_pf_2027;
    const catMeta27 = getFechamentoPfCategoryMeta(normalized.categoria_mei);
    sheet2Rows.push(
      [{ v: "Fechamento NF PF 2027 (Base s/ NF Indiv.)", type: "s", style: 2 }, { v: "Valor / Regra", type: "s", style: 2 }],
      [{ v: "Estratégia PF 2027+ selecionada", type: "s" }, { v: estLabel, type: "s" }],
      [{ v: `${catMeta27.servLabel} — Base PF s/ NF indiv.`, type: "s" }, { v: Number(f27.total_servicos_base_pf), type: "n", style: 3 }],
      [{ v: `${catMeta27.comIndLabel} — Base PF s/ NF indiv.`, type: "s" }, { v: Number(f27.total_comercio_industria_base_pf), type: "n", style: 3 }],
      [{ v: "Total Base PF s/ NF indiv.", type: "s", style: 6 }, { v: Number(f27.total_base_pf), type: "n", style: 4 }],
      [
        {
          v: "Anti-duplicidade: NÃO mova após emitir a consolidada; prazo legal: último dia do próprio mês da operação (ano-base 2027 entregue em 2028+ se DASN).",
          type: "s",
        },
      ],
    );
    if (
      Number(f27.total_comercio_industria_base_pf) > 0 ||
      ["comercio", "misto", "caminhoneiro", "transporte_passageiros"].includes(
        normalized.categoria_mei,
      )
    ) {
      sheet2Rows.push([{ v: `Trânsito físico: ${catMeta27.transitNote}`, type: "s" }]);
    }
  }

  const colWidths1 = [18, ...cols.map(() => 18), 18, 18, 18];
  const colWidths2 = [56, 30];

  return buildXlsxBytes([
    { name: sheet1Name, colWidths: colWidths1, freezeRow: 4, rows: sheet1Rows },
    { name: "Espelho DASN-SIMEI", colWidths: colWidths2, freezeRow: 2, rows: sheet2Rows },
  ]);
}

function normalizeToken(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function splitDelimitedLine(line, delim) {
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function countUnquoted(line, ch) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && c === ch) {
      count += 1;
    }
  }
  return count;
}

export function parseDelimitedText(rawText) {
  const clean = String(rawText ?? "").replace(/^\uFEFF/, "");
  const rawLines = clean.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (rawLines.length === 0) return [];

  let tabScore = 0;
  let semiScore = 0;
  let commaScore = 0;
  for (const line of rawLines.slice(0, 12)) {
    tabScore += countUnquoted(line, "\t");
    semiScore += countUnquoted(line, ";");
    commaScore += countUnquoted(line, ",");
  }
  if (tabScore === 0 && semiScore === 0 && commaScore > 0) {
    const commaLines = rawLines.filter((l) => l.includes(","));
    const allBrDecimals = commaLines.every((l) =>
      /^\s*(?:R\$\s*)?-?\d[\d.]*,\d{1,2}\s*$/i.test(l),
    );
    if (allBrDecimals) {
      return rawLines.map((line) => [line.trim()]);
    }
  }
  const delim =
    tabScore > 0 && tabScore >= semiScore && tabScore >= commaScore
      ? "\t"
      : semiScore >= commaScore && semiScore > 0
        ? ";"
        : commaScore > 0
          ? ","
          : ";";

  return rawLines.map((line) => splitDelimitedLine(line, delim));
}

const MONTH_NAME_MAP = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  feb: 2,
  marco: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  apr: 4,
  maio: 5,
  mai: 5,
  may: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  aug: 8,
  setembro: 9,
  set: 9,
  sep: 9,
  outubro: 10,
  out: 10,
  oct: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
  dec: 12,
};

function parseMonthIndex(cell) {
  const raw = String(cell ?? "").trim();
  if (!raw) return null;

  const isoYm = raw.match(/^(20\d{2})[-/](0?[1-9]|1[0-2])$/);
  if (isoYm) return Number(isoYm[2]);

  const brYm = raw.match(/^(0?[1-9]|1[0-2])\/(20\d{2}|\d{2})$/);
  if (brYm) return Number(brYm[1]);

  const numPrefix = raw.match(/^(0?[1-9]|1[0-2])(?:\s*[-–.]\s*[A-Za-zÀ-ÿ].*)?$/);
  if (numPrefix) return Number(numPrefix[1]);

  const norm = normalizeToken(raw);
  if (!norm) return null;
  const firstWord = norm.split(" ")[0];
  if (MONTH_NAME_MAP[firstWord]) return MONTH_NAME_MAP[firstWord];
  return null;
}

function mapHeaderToField(headerText, categoriaMei) {
  const tok = normalizeToken(headerText);
  if (!tok) return null;
  if (
    tok === "mes" ||
    tok === "month" ||
    tok.includes("total") ||
    tok.includes("saldo") ||
    tok.includes("acumulado") ||
    tok.includes("teto") ||
    tok.includes("percentual") ||
    tok.includes("irpf")
  ) {
    return "IGNORE";
  }

  const hasSem = /\b(sem nf|s nf|sem nota|s nota|pf s nf|pf sem nf|s nf indiv|sem nf indiv)\b/.test(tok);

  if (/\b(industria|ind)\b/.test(tok)) {
    if (hasSem) return "industria_sem_nf";
    return "industria_com_nf";
  }
  if (/\b(servicos|servico|serv|transporte|transp)\b/.test(tok)) {
    if (hasSem) return "servicos_sem_nf";
    return "servicos_com_nf";
  }
  if (/\b(frete)\b/.test(tok)) {
    if (hasSem) return "comercio_sem_nf";
    return "comercio_com_nf";
  }
  if (/\b(comercio|revenda)\b/.test(tok) || /^com\s+(s|c|sem|com|pf)\b/.test(tok)) {
    if (hasSem) return "comercio_sem_nf";
    return "comercio_com_nf";
  }
  if (/\b(compra|compras|mercadoria|mercadorias)\b/.test(tok)) {
    return "compras_mercadorias";
  }
  if (/\b(despesa|despesas|custo|custos|gastos)\b/.test(tok)) {
    return "despesas_comprovadas";
  }
  if (/\b(receita|faturamento|entrada|entradas|vendas|venda|bruto|valor)\b/.test(tok)) {
    if (hasSem) {
      return categoriaMei === "comercio" || categoriaMei === "caminhoneiro"
        ? "comercio_sem_nf"
        : "servicos_sem_nf";
    }
    return categoriaMei === "comercio" || categoriaMei === "caminhoneiro"
      ? "comercio_com_nf"
      : "servicos_com_nf";
  }
  return null;
}

function isStopFooterRow(firstCell) {
  const tok = normalizeToken(firstCell);
  if (!tok) return false;
  return (
    tok.startsWith("total") ||
    tok.startsWith("espelho") ||
    tok.startsWith("dasn") ||
    tok.startsWith("parcela") ||
    tok.startsWith("observ") ||
    tok.startsWith("aviso") ||
    tok.startsWith("receita bruta")
  );
}

export function parseLivroCaixaTableRows(rows, fallbackState = null, visibleColumns = null) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("Planilha vazia ou sem linhas legíveis.");
  }

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (const cell of row) {
      if (cell !== null && cell !== undefined) {
        const s = String(cell);
        if (s && containsPiiInInput(s)) {
          throw new Error(
            "Planilha rejeitada pela política Zero-PII: remova CPF, CNPJ, e-mail, telefone ou chaves Pix.",
          );
        }
      }
    }
  }

  let detectedAno = Number(fallbackState?.ano) || 2027;
  let detectedCat = CATEGORIA_LABELS[fallbackState?.categoria_mei]
    ? fallbackState.categoria_mei
    : "servicos";

  const metaRowIndices = new Set();
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const cells = rows[r] || [];
    const firstTok = normalizeToken(cells[0]);
    if (
      firstTok === "enquadramento" ||
      firstTok === "categoria" ||
      firstTok === "ano" ||
      firstTok === "ano calendario" ||
      firstTok.startsWith("livro caixa") ||
      firstTok.startsWith("relatorio mensal")
    ) {
      metaRowIndices.add(r);
    }
    for (let c = 0; c < cells.length; c++) {
      const tok = normalizeToken(cells[c]);
      const nextRaw = String(cells[c + 1] ?? "").trim();
      if (tok.includes("ano") && /^\d{4}$/.test(nextRaw)) {
        const y = Number(nextRaw);
        if (y >= 2020 && y <= 2035) {
          detectedAno = y;
          metaRowIndices.add(r);
        }
      } else if (tok === "categoria" || tok === "categoria id" || tok === "enquadramento") {
        const candidate = nextRaw.toLowerCase();
        if (CATEGORIA_LABELS[candidate]) {
          detectedCat = candidate;
          metaRowIndices.add(r);
        }
      }
    }
  }

  let headerRowIdx = -1;
  let colMap = null;
  let fallbackHeaderRowIdx = -1;
  let fallbackColMap = null;
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = rows[r] || [];
    const firstRaw = String(cells[0] ?? "").trim();
    if (firstRaw.startsWith("#") || metaRowIndices.has(r)) continue;

    const candidateMap = new Map();
    let recognizedInputs = 0;
    let hasMesHeader = false;
    for (let c = 0; c < cells.length; c++) {
      const tok = normalizeToken(cells[c]);
      if (c === 0 && (tok === "mes" || tok === "month")) hasMesHeader = true;
      const mapped = mapHeaderToField(cells[c], detectedCat);
      if (mapped && mapped !== "IGNORE") {
        candidateMap.set(c, mapped);
        recognizedInputs += 1;
      }
    }
    const distinctFields = new Set(candidateMap.values()).size;
    if (hasMesHeader && recognizedInputs >= 1) {
      headerRowIdx = r;
      colMap = candidateMap;
      break;
    }
    if (fallbackHeaderRowIdx < 0 && distinctFields >= 2) {
      fallbackHeaderRowIdx = r;
      fallbackColMap = candidateMap;
    }
  }
  if (headerRowIdx < 0 && fallbackHeaderRowIdx >= 0) {
    headerRowIdx = fallbackHeaderRowIdx;
    colMap = fallbackColMap;
  }

  const nextState = createDefaultLivroCaixaState(
    detectedAno,
    detectedCat,
    fallbackState?.estrategia_nf_pf_2027,
  );
  let importedMonths = 0;

  if (headerRowIdx >= 0 && colMap) {
    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const cells = rows[r] || [];
      const firstCell = String(cells[0] ?? "").trim();
      if (!firstCell || firstCell.startsWith("#")) continue;
      if (isStopFooterRow(firstCell)) break;

      const mesIdx = parseMonthIndex(firstCell);
      if (!mesIdx) continue;

      const targetRow = nextState.meses[mesIdx - 1];
      for (const [colIdx, field] of colMap.entries()) {
        const prevCents = normalizeMoneyInput(targetRow[field]);
        const addCents = normalizeMoneyInput(cells[colIdx]);
        targetRow[field] = centsToFixed(prevCents + addCents);
      }
      importedMonths += 1;
    }
  } else {
    const fallbackCols =
      Array.isArray(visibleColumns) && visibleColumns.length > 0
        ? visibleColumns
        : getActiveLivroCaixaColumns(detectedCat, nextState);
    let sequentialMes = 1;
    for (let r = 0; r < rows.length && sequentialMes <= 12; r++) {
      const cells = rows[r] || [];
      const firstCell = String(cells[0] ?? "").trim();
      if (!firstCell && cells.every((x) => !String(x ?? "").trim())) continue;
      if (firstCell.startsWith("#")) continue;
      if (isStopFooterRow(firstCell)) break;

      const parsedMes = parseMonthIndex(firstCell);
      const hasMonthCol = parsedMes !== null;
      const mesIdx = hasMonthCol ? parsedMes : sequentialMes;
      const valueOffset = hasMonthCol ? 1 : 0;

      if (mesIdx < 1 || mesIdx > 12) continue;
      const numericSlices = cells.slice(valueOffset);
      if (numericSlices.length === 0) continue;

      const targetRow = nextState.meses[mesIdx - 1];
      let anyInRow = false;
      for (let cIdx = 0; cIdx < fallbackCols.length && cIdx < numericSlices.length; cIdx++) {
        const rawCell = numericSlices[cIdx];
        if (String(rawCell ?? "").trim() !== "") anyInRow = true;
        setColumnCellValue(targetRow, fallbackCols[cIdx], rawCell);
      }
      if (anyInRow || hasMonthCol) {
        importedMonths += 1;
        sequentialMes = mesIdx + 1;
      }
    }
  }

  if (importedMonths === 0) {
    throw new Error(
      "Não foi possível reconhecer meses (Janeiro..Dezembro ou 1..12) ou colunas compatíveis na planilha.",
    );
  }

  return {
    state: normalizeLivroCaixaState(nextState),
    importedMonths,
    detectedFormat: headerRowIdx >= 0 ? "headers" : "positional",
  };
}

export function parseLivroCaixaCsvOrTsv(rawText, fallbackState = null, visibleColumns = null) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Arquivo CSV/TSV vazio.");
  }
  if (containsPiiInInput(rawText)) {
    throw new Error(
      "Planilha CSV/TSV rejeitada pela política Zero-PII: remova CPF, CNPJ, e-mail, telefone ou chaves Pix.",
    );
  }
  const rows = parseDelimitedText(rawText);
  return parseLivroCaixaTableRows(rows, fallbackState, visibleColumns);
}

export async function parseLivroCaixaXlsx(
  arrayBuffer,
  fallbackState = null,
  visibleColumns = null,
) {
  const { rows } = await readXlsxFirstSheetRows(arrayBuffer);
  return parseLivroCaixaTableRows(rows, fallbackState, visibleColumns);
}

export function applyPastedGridToLivroCaixa(
  currentState,
  rawText,
  startMes = 1,
  startColIdx = 0,
  visibleColumns = null,
) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Área de transferência vazia.");
  }
  if (containsPiiInInput(rawText)) {
    throw new Error(
      "Dados colados rejeitados pela política Zero-PII: remova CPF, CNPJ, e-mail, telefone ou Pix.",
    );
  }

  const rows = parseDelimitedText(rawText);
  if (rows.length === 0) {
    throw new Error("Nenhuma célula reconhecida ao colar.");
  }

  const normalized = normalizeLivroCaixaState(currentState);
  const cols =
    Array.isArray(visibleColumns) && visibleColumns.length > 0
      ? visibleColumns
      : getActiveLivroCaixaColumns(normalized.categoria_mei, normalized);

  const firstRow = rows[0] || [];
  let headerHits = 0;
  for (const cell of firstRow) {
    const mapped = mapHeaderToField(cell, normalized.categoria_mei);
    if (mapped && mapped !== "IGNORE") headerHits += 1;
  }
  const firstColHasMonths = rows.filter((r) => parseMonthIndex(r?.[0]) !== null).length >= 2;
  if (headerHits >= 1 || firstColHasMonths) {
    const tableRes = parseLivroCaixaTableRows(rows, normalized, cols);
    return {
      state: tableRes.state,
      cellsUpdated: tableRes.importedMonths * cols.length,
      mode: "table",
      importedMonths: tableRes.importedMonths,
    };
  }

  const safeStartMes = Math.min(12, Math.max(1, Math.trunc(Number(startMes) || 1)));
  const safeStartCol = Math.max(0, Math.trunc(Number(startColIdx) || 0));
  let cellsUpdated = 0;

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const mes = safeStartMes + rIdx;
    if (mes > 12) break;
    const rowValues = rows[rIdx] || [];
    const targetRow = normalized.meses[mes - 1];
    for (let cOffset = 0; cOffset < rowValues.length; cOffset++) {
      const col = cols[safeStartCol + cOffset];
      if (!col) break;
      setColumnCellValue(targetRow, col, rowValues[cOffset]);
      cellsUpdated += 1;
    }
  }

  if (cellsUpdated === 0) {
    throw new Error("Nenhuma célula válida pôde ser aplicada na grade atual.");
  }

  return {
    state: normalizeLivroCaixaState(normalized),
    cellsUpdated,
    mode: "cells",
    importedMonths: Math.min(12 - safeStartMes + 1, rows.length),
  };
}
