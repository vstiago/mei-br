export const TOOL_IDS = [
  "cnae",
  "desenquadramento",
  "perdao",
  "funcionario",
  "preco-nfse",
  "compras-publicas",
  "irpf-mei",
  "fator-r",
  "previdencia-mei",
  "reforma-tributaria",
  "exportacao-servicos",
  "conflitos-mei",
  "credito-mei",
  "livro-caixa",
  "guia-mei",
  "segregacao-pgdas",
  "simples-vs-presumido",
  "nanoempreendedor",
  "retirada-socios-me",
  "parcelamento-dividas",
  "unit-economics-difal",
  "rescisao-equipe",
  "calendario-obrigacoes",
  "capital-de-giro-split",
  "validador-xml",
  "raio-x",
];

export const TOOL_TITLES = {
  cnae: "1. Buscador CNAE & Anexo XI (Art. 18-B)",
  desenquadramento: "2. Termômetro de Desenquadramento & MEI → ME",
  perdao: "3. Perdão de Dívidas MEI (LC 238/2026) & Anti-Golpe",
  funcionario: "4. Custo Real de 1 ou 2 Funcionários (Art. 18-C)",
  "preco-nfse": "5. Formação de Preço, NFS-e (CGSN 195/196) & MAED",
  "compras-publicas": "6. Vender para o Governo (Contrata+Brasil & PNCP)",
  "irpf-mei": "7. MEI no IRPF (Lucro Isento vs. Tributável & Lei 15.270)",
  "fator-r": "8. Otimizador Fator R (28%) & Pró-Labore para ME",
  "previdencia-mei": "9. Previdência do MEI, Carências & GPS 1910",
  "reforma-tributaria": "10. Reforma Tributária ME (IBS/CBS: DAS vs. Híbrido)",
  "exportacao-servicos": "11. Exportação de Serviços MEI & ME (USD/EUR & IOF 0%)",
  "conflitos-mei": "12. Conflitos do MEI (CLT, Seguro-Desemprego & Bolsa Família)",
  "credito-mei": "13. Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe)",
  "livro-caixa": "14. Livro-Caixa Zero-PII & Relatório Mensal (Anexo X)",
  "guia-mei": "15. Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar & Baixar)",
  "segregacao-pgdas": "16. Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido)",
  "simples-vs-presumido": "17. Simples Nacional (Anexo IV) × Lucro Presumido",
  nanoempreendedor: "18. Nanoempreendedor (LC 214/2025) × MEI × ME (Virada 2027)",
  "retirada-socios-me": "19. Retirada Sócios ME (Pró-Labore × Lucros × Trava R$ 50k) & EI/SLU/LTDA",
  "parcelamento-dividas": "20. Parcelamento de Dívidas MEI/ME (PGFN vs. 60x) & Exclusão Simples",
  "unit-economics-difal": "21. Unit Economics por Canal (iFood, ML, Shopee, Maquininha) + DIFAL ICMS",
  "rescisao-equipe": "22. Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME",
  "calendario-obrigacoes": "23. Calendário Fiscal & Trabalhista Personalizado (.ics) — DET & NFS-e",
  "capital-de-giro-split": "24. Simulador de Capital de Giro (NCG) & Split Payment (LC 214/2025)",
  "validador-xml": "25. Validador Offline de XML (NFS-e Padrão Nacional & NF-e 2027)",
  "raio-x": "26. Raio-X Completo MEI/ME em 1 Tela (Top 3 Riscos + Top 3 Economias)",
};

export const TOOL_SLUGS = {
  cnae: "cnae-mei",
  desenquadramento: "desenquadramento",
  perdao: "perdao-dividas",
  funcionario: "funcionario-mei",
  "preco-nfse": "preco-nota-fiscal",
  "compras-publicas": "vender-governo",
  "irpf-mei": "mei-irpf",
  "fator-r": "fator-r",
  "previdencia-mei": "previdencia-mei",
  "reforma-tributaria": "reforma-tributaria-me",
  "exportacao-servicos": "exportacao-servicos",
  "conflitos-mei": "conflitos-mei",
  "credito-mei": "credito-mei",
  "livro-caixa": "livro-caixa",
  "guia-mei": "guia-mei",
  "segregacao-pgdas": "segregacao-pgdas",
  "simples-vs-presumido": "simples-vs-presumido",
  nanoempreendedor: "nanoempreendedor-mei-me",
  "retirada-socios-me": "retirada-socios-me",
  "parcelamento-dividas": "parcelamento-dividas",
  "unit-economics-difal": "unit-economics-difal",
  "rescisao-equipe": "rescisao-equipe-mei-me",
  "calendario-obrigacoes": "calendario-obrigacoes",
  "capital-de-giro-split": "capital-de-giro-split",
  "validador-xml": "validador-xml",
  "raio-x": "raio-x",
};

const SLUG_TO_TOOL_ID = Object.fromEntries(
  Object.entries(TOOL_SLUGS).map(([toolId, slug]) => [slug, toolId]),
);

export const PNCP_TAG_LABELS = {
  contratamais: "Contrata+Brasil",
  excl_mei_2027: "Excl. MEI 2027",
  excl_me_epp: "Excl. ME/EPP",
  art_18b: "Art. 18-B (+20% INSS)",
  srp: "SRP",
};

export const appState = {
  paramsPayload: null,
  anexoCatalog: null,
  viewMode: "hub",
  activeTool: "cnae",
  activeGroup: "all",
  lastResult: null,
  searchTimer: null,
  pinnedScenarios: new Map(),
  livroCaixaState: null,
  pendingLivroCaixaShare: null,
  xmlLoadedItems: null,
  pncpUfCache: new Map(),
  pncpMeta: null,
  pncpBootstrapped: false,
  pncpQueryTimer: null,
  pncpVisibleLimit: 20,
  pncpActiveNoticeId: "",
  pncpWired: false,
  lcWired: false,
  runSeq: 0,
};

export function getToolIdFromSlugOrId(rawValue) {
  const cleaned = String(rawValue || "")
    .trim()
    .replace(/^#/, "");
  if (!cleaned) return "";
  if (TOOL_IDS.includes(cleaned)) return cleaned;
  return SLUG_TO_TOOL_ID[cleaned] || "";
}

export function getInitialToolId() {
  return (
    document.body?.dataset?.initialTool ||
    (typeof window !== "undefined" ? window.__MEI_BR_INITIAL_TOOL__ : "") ||
    ""
  );
}

export function getAssetPrefix() {
  return getInitialToolId() ? "../" : "./";
}

export function getRefDate() {
  return document.getElementById("ref-date-select")?.value || "2027-01-15";
}
