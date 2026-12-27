/**
 * Camada de Experiência do Hub (`mei-br`):
 * - Triagem guiada de 2 cliques ("Qual ferramenta usar?")
 * - Agrupamento MEI / Transição / Estratégia ME preservando rotas e #fragments
 * - Comparador lado a lado ("Cenário A vs. Cenário B") em memória local (sem cadastro)
 * - Deep-links seguros para módulos complementares do `vstiago/direitos-br`
 */

import { centsToFixed, formatBrlFromCents, toCents } from "./engine/core.js";
import { compareScenarios } from "./vendor/ecobr/compare-core.js";

export const HUB_GROUP_LABELS = {
  rotina_mei: "Abertura, CNAE & Rotina MEI",
  vendas_notas: "Preços, Notas, Canais & Governo",
  equipe_dividas: "Equipe, IRPF, Dívidas & Conflitos",
  transicao_me: "Diagnóstico & Transição MEI → ME",
  estrategia_me: "Estratégia Tributária & Caixa ME",
};

export const HUB_GROUPS = [
  {
    id: "all",
    label: "Todas (28)",
    description: "Visão completa das 28 ferramentas MEI & ME",
    tools: [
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
      "importacao-produtos",
      "exportacao-produtos",
    ],
  },
  {
    id: "rotina_mei",
    label: "Abertura, CNAE & Rotina MEI (5)",
    description:
      "CNAE permitido no Anexo XI, guia gratuito .gov.br, calendário .ics (DAS/DET), Livro-Caixa Anexo X e previdência INSS",
    tools: ["cnae", "guia-mei", "calendario-obrigacoes", "livro-caixa", "previdencia-mei"],
  },
  {
    id: "vendas_notas",
    label: "Preços, Notas, Canais & Governo (7)",
    description:
      "Formação de preço/NFS-e 2027, auditor XML offline de notas fiscais, margem por canal + DIFAL, Radar PNCP, importação e exportação de produtos/NCM e serviços em USD/EUR",
    tools: [
      "preco-nfse",
      "validador-xml",
      "unit-economics-difal",
      "compras-publicas",
      "exportacao-servicos",
      "importacao-produtos",
      "exportacao-produtos",
    ],
  },
  {
    id: "equipe_dividas",
    label: "Equipe, IRPF, Dívidas & Conflitos (6)",
    description:
      "1 ou 2 empregados, rescisão TRCT/férias/13º, MEI no IRPF (Lei 15.270), conflitos CLT/Benefícios, perdão LC 238 e parcelamento PGFN/60x",
    tools: [
      "funcionario",
      "rescisao-equipe",
      "irpf-mei",
      "conflitos-mei",
      "perdao",
      "parcelamento-dividas",
    ],
  },
  {
    id: "transicao_me",
    label: "Diagnóstico & Transição MEI → ME (4)",
    description:
      "Raio-X Completo em 60s, estouro de teto e trava de 80%, Nanoempreendedor LC 214 vs. MEI/ME e crédito oficial ProCred/Pronampe",
    tools: ["raio-x", "desenquadramento", "nanoempreendedor", "credito-mei"],
  },
  {
    id: "estrategia_me",
    label: "Estratégia Tributária & Caixa ME (6)",
    description:
      "Otimizador Fator R (28%), segregação PGDAS-D, Simples × Presumido, retirada de sócios (trava 50k), Reforma IBS/CBS e Capital de Giro + Split",
    tools: [
      "fator-r",
      "segregacao-pgdas",
      "simples-vs-presumido",
      "retirada-socios-me",
      "reforma-tributaria",
      "capital-de-giro-split",
    ],
  },
];

export const TOOL_PROFILES = {
  mei: [
    "cnae",
    "guia-mei",
    "calendario-obrigacoes",
    "livro-caixa",
    "previdencia-mei",
    "desenquadramento",
    "perdao",
    "funcionario",
    "preco-nfse",
    "compras-publicas",
    "irpf-mei",
    "conflitos-mei",
    "nanoempreendedor",
    "raio-x",
  ],
  me: [
    "fator-r",
    "reforma-tributaria",
    "exportacao-servicos",
    "credito-mei",
    "segregacao-pgdas",
    "simples-vs-presumido",
    "retirada-socios-me",
    "parcelamento-dividas",
    "unit-economics-difal",
    "rescisao-equipe",
    "capital-de-giro-split",
    "validador-xml",
    "importacao-produtos",
    "exportacao-produtos",
  ],
};

export function getProfileForTool(toolId) {
  if (TOOL_PROFILES.me.includes(toolId)) return "me";
  return "mei";
}

export function getGroupForTool(toolId) {
  for (const grp of HUB_GROUPS) {
    if (grp.id !== "all" && grp.tools.includes(toolId)) {
      return grp.id;
    }
  }
  return "rotina_mei";
}

export const TRIAGE_MOMENTS = [
  {
    id: "abrindo",
    label: "Vou abrir ou regularizar MEI",
    subtitle: "Formalização gratuita, CNAE permitido, conflitos CLT e dívidas antigas",
    needs: [
      {
        id: "abrindo-cnae",
        label: "Minha profissão pode ser MEI?",
        toolId: "cnae",
        refDate: "2027-01-15",
        hint: "Consulta às 471 ocupações do Anexo XI e alerta do art. 18-B.",
      },
      {
        id: "abrindo-portal",
        label: "Passo a passo gratuito (.gov.br)",
        toolId: "guia-mei",
        refDate: "2027-01-15",
        formState: { operacao: "abrir_mei" },
        hint: "Portal do Empreendedor sem pagar taxas de R$ 200-R$ 500 a sites privados.",
      },
      {
        id: "abrindo-clt",
        label: "Tenho CLT, Seguro-Desemprego ou Bolsa Família",
        toolId: "conflitos-mei",
        refDate: "2027-01-15",
        hint: "Verifica risco de corte no Seguro-Desemprego, teto INSS e Cadastro Único.",
      },
      {
        id: "abrindo-dividas",
        label: "Tenho DAS atrasados / Perdão LC 238",
        toolId: "perdao",
        refDate: "2026-10-25",
        hint: "Elegibilidade à remissão federal de 2026 e calendário 2027.",
      },
      {
        id: "abrindo-parcelamento",
        label: "Recebi Termo de Exclusão / Parcelar PGFN ou 60x",
        toolId: "parcelamento-dividas",
        refDate: "2027-01-15",
        hint: "Compara PGFN (Pequeno Valor/CAPAG) vs. Ordinário 60x e salto tributário do Simples.",
      },
    ],
  },
  {
    id: "operando",
    label: "Já sou MEI no dia a dia",
    subtitle: "Relatório mensal, notas fiscais, funcionários, INSS, licitações e IRPF",
    needs: [
      {
        id: "operando-livro-caixa",
        label: "Controlar 12 meses / Espelho DASN",
        toolId: "livro-caixa",
        refDate: "2027-01-15",
        hint: "Relatório Mensal Anexo X com alerta de 80% de compras e export JSON/CSV.",
      },
      {
        id: "operando-preco-nf",
        label: "Formar preço e saber quando emitir NF",
        toolId: "preco-nfse",
        refDate: "2027-01-15",
        hint: "Regras PF vs. PJ em 2026/2027 (CGSN 195/196) e multa MAED.",
      },
      {
        id: "operando-unit-economics",
        label: "Margem iFood/Shopee/ML/Maquininha + DIFAL",
        toolId: "unit-economics-difal",
        refDate: "2027-01-15",
        hint: "Compara lucro líquido por canal, calcula DIFAL na compra e checa trava 80% MEI.",
      },
      {
        id: "operando-equipe",
        label: "Contratar 1 ou 2 empregados",
        toolId: "funcionario",
        refDate: "2027-01-15",
        hint: "Custo real com 3% INSS, 8% FGTS, 13º, férias e teto art. 18-C.",
      },
      {
        id: "operando-inss",
        label: "Checar carência INSS, maternidade ou GPS 1910",
        toolId: "previdencia-mei",
        refDate: "2026-10-25",
        hint: "Qualidade de segurado e complementação de 15%/8% para tempo de contribuição.",
      },
      {
        id: "operando-governo",
        label: "Vender para órgãos públicos (Contrata+Brasil)",
        toolId: "compras-publicas",
        refDate: "2027-01-15",
        hint: "Enquadramento MEI exclusivo e impacto de contratos governamentais no teto.",
      },
      {
        id: "operando-irpf",
        label: "Declarar lucro do MEI no meu IRPF",
        toolId: "irpf-mei",
        refDate: "2027-01-15",
        hint: "Lucro isento (8%/16%/32%), isenção de R$ 5 mil/mês e ponto de equilíbrio contábil.",
      },
      {
        id: "operando-calendario-ics",
        label: "Baixar Calendário Anual (.ics), DET & NFS-e 2027",
        toolId: "calendario-obrigacoes",
        refDate: "2027-01-15",
        hint: "Agenda anual personalizada (DAS, DASN/DEFIS, DET obrigatório, NFS-e e FGTS) para Google/Apple/Outlook.",
      },
    ],
  },
  {
    id: "crescendo",
    label: "Estou crescendo / virando ME",
    subtitle: "Estouro de teto, desenquadramento e linhas de crédito oficiais",
    needs: [
      {
        id: "crescendo-raio-x",
        label: "Raio-X Completo MEI/ME em 1 tela (60s)",
        toolId: "raio-x",
        refDate: "2027-01-15",
        hint: "Roda até 14 módulos juntos e ranqueia Top 3 Riscos Urgentes + Top 3 Economias em R$.",
      },
      {
        id: "crescendo-estouro",
        label: "Estourei ou vou estourar o limite anual",
        toolId: "desenquadramento",
        refDate: "2027-01-15",
        hint: "Cálculo exato do DAS do excesso, trava de 80% e comparativo MEI × ME.",
      },
      {
        id: "crescendo-migrar",
        label: "Como migrar MEI → ME sem golpes",
        toolId: "guia-mei",
        refDate: "2027-01-15",
        formState: { operacao: "migrar_mei_para_me" },
        hint: "Roteiro oficial SIMEI + Redesim + Junta Comercial e obrigações iniciais.",
      },
      {
        id: "crescendo-credito",
        label: "Simular ProCred 360 ou Pronampe",
        toolId: "credito-mei",
        refDate: "2027-01-15",
        hint: "Compare taxas Acredita (Selic + 5%) vs. mercado com Price/SAC e CET.",
      },
      {
        id: "crescendo-exportar",
        label: "Faturar em dólar/euro do Brasil",
        toolId: "exportacao-servicos",
        refDate: "2027-01-15",
        hint: "Isenção ISS/PIS/COFINS/IBS/CBS e teto extra de R$ 4,8M na exportação.",
      },
      {
        id: "crescendo-nano",
        label: "Comparar Nanoempreendedor (LC 214) × MEI × ME",
        toolId: "nanoempreendedor",
        refDate: "2027-01-15",
        hint: "Elegibilidade ao Nanoempreendedor (50% teto MEI / 25% em apps) vs. MEI e ME com INSS e IRPF.",
      },
    ],
  },
  {
    id: "ja_me",
    label: "Já sou Microempresa (ME)",
    subtitle: "Otimização tributária de Simples Nacional, Reforma 2027+ e crédito",
    needs: [
      {
        id: "jame-fator-r",
        label: "Reduzir imposto com Fator R (Anexo V → III)",
        toolId: "fator-r",
        refDate: "2027-01-15",
        hint: "Pró-labore ótimo para bater 28% combinando DAS, 11% INSS e IRRF Lei 15.270.",
      },
      {
        id: "jame-reforma",
        label: "Reforma Tributária (DAS Unificado vs. Híbrido)",
        toolId: "reforma-tributaria",
        refDate: "2027-01-15",
        hint: "Simula créditos IBS/CBS transferidos para clientes PJ vs. custo acessório.",
      },
      {
        id: "jame-exportacao",
        label: "Otimizar exportação de serviços (USD/EUR)",
        toolId: "exportacao-servicos",
        refDate: "2027-01-15",
        hint: "Anexo III com 3,05% inicial no PGDAS-D e câmbio líquido com IOF 0%.",
      },
      {
        id: "jame-credito",
        label: "Comparar ProCred 360 vs. Pronampe para ME",
        toolId: "credito-mei",
        refDate: "2027-01-15",
        hint: "Limites por faturamento até R$ 360k ou ME geral e abatimento de saldo ativo.",
      },
      {
        id: "jame-segregacao",
        label: "Reduzir DAS com Monofásicos, ICMS-ST ou ISS Retido",
        toolId: "segregacao-pgdas",
        refDate: "2027-01-15",
        hint: "Segregação exata no PGDAS-D e potencial de recuperação retroativa dos últimos 5 anos.",
      },
      {
        id: "jame-simples-presumido",
        label: "Comparar Simples (Anexo IV) × Lucro Presumido",
        toolId: "simples-vs-presumido",
        refDate: "2027-01-15",
        hint: "Compara DAS + 20% CPP/RAT fora do DAS contra IRPJ/CSLL/PIS/COFINS/Terceiros no Presumido.",
      },
      {
        id: "jame-retirada",
        label: "Planejar Pró-Labore, Lucros (Trava R$ 50k) & SLU/LTDA",
        toolId: "retirada-socios-me",
        refDate: "2027-01-15",
        hint: "Evita IRRF de 10% em distribuições > R$ 50 mil/mês, compara DRE vs. presunção e EI × SLU × LTDA.",
      },
      {
        id: "jame-equipe-rescisao",
        label: "Simular Rescisão (TRCT), Picos 13º/Férias & Custo de Equipe ME",
        toolId: "rescisao-equipe",
        refDate: "2027-01-15",
        hint: "Calcula TRCT (demissão ou acordo 484-A), reserva mensal anti-sufoco, INSS 20% Anexo IV e destrave do Fator R.",
      },
      {
        id: "jame-capital-giro-split",
        label: "Simular Capital de Giro (NCG) & Split Payment (LC 214)",
        toolId: "capital-de-giro-split",
        refDate: "2027-01-15",
        hint: "Calcula PME/PMR/PMP, NCG antes e após retenção de IBS/CBS na maquininha/Pix e alerta se precisar de ProCred 360.",
      },
      {
        id: "jame-validador-xml",
        label: "Auditar XML NF-e / NFS-e 2027 (CRT, CSOSN & IBS/CBS)",
        toolId: "validador-xml",
        refDate: "2027-01-15",
        hint: "Remove dados pessoais automaticamente no aparelho e verifica CRT=4 MEI, CSOSN x CFOP, NBS, monofásicos/ST e grupo IBS/CBS.",
      },
      {
        id: "jame-importacao-produtos",
        label: "Simular Importação de Produtos (RTS/DUIMP, NCM & 5 Regimes)",
        toolId: "importacao-produtos",
        refDate: "2027-01-15",
        hint: "Calcula II, IPI, PIS/COFINS, CBS/IBS, AFRMM, Taxa Siscomex, ICMS por dentro, Radar gratuito e créditos em 5 regimes.",
      },
      {
        id: "jame-exportacao-produtos",
        label: "Simular Exportação de Produtos (Exporta Fácil / DU-E & 5 Regimes)",
        toolId: "exportacao-produtos",
        refDate: "2027-01-15",
        hint: "Calcula imunidades constitucionais, IOF 0%, segregação PGDAS-D, teto adicional de R$ 4,8 mi, Reintegra, Drawback e 5 regimes.",
      },
    ],
  },
];

export function resolveTriageRecommendation(momentId, needId) {
  const moment = TRIAGE_MOMENTS.find((m) => m.id === momentId);
  if (!moment) return null;
  return moment.needs.find((n) => n.id === needId) || null;
}

function safeCents(val) {
  if (val === null || val === undefined || val === "") return 0n;
  try {
    return toCents(String(val));
  } catch {
    return 0n;
  }
}

function makeMetric(key, label, value, kind = "money", better = "neutral") {
  if (kind === "int") {
    const rawInt = BigInt(Math.trunc(Number(value) || 0));
    return {
      key,
      label,
      rawCents: rawInt,
      formatted: rawInt.toString(),
      kind: "int",
      better,
    };
  }
  const c = safeCents(value);
  return {
    key,
    label,
    rawCents: c,
    formatted:
      kind === "pct"
        ? `${centsToFixed(c).replace(".", ",")}%`
        : formatBrlFromCents(c),
    kind,
    better,
  };
}

export function extractComparableMetrics(toolId, result) {
  if (!result || typeof result !== "object") return [];
  switch (toolId) {
    case "cnae": {
      const top = result.resultados?.[0];
      const out = [makeMetric("total_encontrados", "Ocupações encontradas", result.total_encontrados, "int", "neutral")];
      if (top) {
        out.push(makeMetric("das_mensal_estimado", "DAS mensal (1º resultado)", top.das_mensal_estimado, "money", "lower"));
      }
      return out;
    }
    case "desenquadramento":
      return [
        makeMetric("limite_proporcional_ano", "Teto proporcional MEI", result.limite_proporcional_ano, "money", "higher"),
        makeMetric("das_excesso_estimado", "DAS do excesso", result.das_excesso_estimado, "money", "lower"),
        makeMetric("lucro_mei", "Lucro líquido anual como MEI", result.comparativo_mei_vs_me?.lucro_liquido_estimado_mei, "money", "higher"),
        makeMetric("lucro_me", "Lucro líquido anual como ME", result.comparativo_mei_vs_me?.lucro_liquido_estimado_me, "money", "higher"),
      ];
    case "perdao":
      return [
        makeMetric("valor_estimado_perdoado", "Perdão federal estimado", result.valor_estimado_perdoado, "money", "higher"),
        makeMetric("valor_residual_icms_iss", "ICMS/ISS não perdoado", result.valor_residual_icms_iss_nao_perdoado, "money", "lower"),
        makeMetric("valor_fora_do_perdao", "Dívidas pós-corte", result.valor_fora_do_perdao, "money", "lower"),
      ];
    case "funcionario":
      return [
        makeMetric("quantidade_empregados", "Empregados simulados", result.quantidade_empregados, "int", "neutral"),
        makeMetric("desembolso_mensal_caixa_total", "Desembolso mensal caixa", result.desembolso_mensal_caixa_total, "money", "lower"),
        makeMetric("custo_real_mensal_total", "Custo real mensal (c/ provisões)", result.custo_real_mensal_total, "money", "lower"),
        makeMetric("custo_real_anual_total", "Custo real anual", result.custo_real_anual_total, "money", "lower"),
      ];
    case "preco-nfse":
      return [
        makeMetric("preco_venda_sugerido", "Preço de venda sugerido", result.preco_venda_sugerido, "money", "lower"),
        makeMetric("ponto_equilibrio_unidades", "Ponto de equilíbrio (unid.)", result.ponto_equilibrio_unidades, "int", "lower"),
        makeMetric("multa_maed_cheia", "Multa MAED cheia", result.multa_maed_cheia, "money", "lower"),
      ];
    case "compras-publicas":
      return [
        makeMetric("valor_comparativo_orgao", "Valor comparativo órgão (art. 18-B)", result.valor_comparativo_orgao, "money", "lower"),
        makeMetric("margem_empate_ficto_pct", "Margem empate ficto", result.margem_empate_ficto_pct, "pct", "higher"),
        makeMetric("faturamento_pos_contrato", "Receita projetada pós-contrato", result.faturamento_pos_contrato, "money", "neutral"),
      ];
    case "irpf-mei":
      return [
        makeMetric("parcela_isenta_mei", "Parcela isenta no CPF", result.parcela_isenta_mei, "money", "higher"),
        makeMetric("parcela_tributavel_mei", "Parcela tributável", result.parcela_tributavel_mei, "money", "lower"),
        makeMetric("irpf_anual_devido", "IRPF anual devido", result.irpf_anual_devido, "money", "lower"),
        makeMetric("economia_escrituracao_contabil", "Economia c/ contabilidade", result.economia_escrituracao_contabil, "money", "higher"),
      ];
    case "fator-r":
      return [
        makeMetric("pro_labore_otimo_mensal", "Pró-labore ótimo (28%)", result.pro_labore_otimo_mensal, "money", "neutral"),
        makeMetric("carga_anexo_iii_mensal", "Carga total mensal Anexo III", result.cenario_anexo_iii_otimo?.carga_tributaria_total_mensal, "money", "lower"),
        makeMetric("liquido_socio_mensal", "Líquido disponível sócio/mês", result.cenario_anexo_iii_otimo?.liquido_disponivel_socio_mensal, "money", "higher"),
        makeMetric("economia_anual_fator_r", "Economia anual Fator R", result.economia_anual_fator_r, "money", "higher"),
      ];
    case "previdencia-mei":
      return [
        makeMetric("inss_das_mensal", "INSS no DAS mensal", result.inss_das_mensal, "money", "lower"),
        makeMetric("gps_1910_mensal", "GPS 1910 mensal", result.gps_1910_mensal, "money", "lower"),
        makeMetric("inss_total_mensal", "Total mensal c/ complementação", result.inss_total_mensal_com_complementacao, "money", "lower"),
        makeMetric("valor_beneficio_base_somente_mei", "Benefício base INSS", result.valor_beneficio_base_somente_mei, "money", "higher"),
      ];
    case "reforma-tributaria":
      return [
        makeMetric("custo_unificado_mensal", "Custo Simples Unificado/mês", result.cenario_unificado_das?.custo_total_empresa_mensal, "money", "lower"),
        makeMetric("custo_hibrido_mensal", "Custo Regime Híbrido/mês", result.cenario_hibrido_fora_das?.custo_total_empresa_mensal, "money", "lower"),
        makeMetric("credito_extra_b2b", "Crédito extra ao cliente B2B/mês", result.credito_extra_b2b_hibrido_mensal, "money", "higher"),
        makeMetric("saldo_competitivo_b2b_anual", "Saldo competitivo anual B2B", result.saldo_competitivo_b2b_anual, "money", "higher"),
      ];
    case "exportacao-servicos":
      return [
        makeMetric("das_com_isencao_exportacao_mensal", "DAS exportação/mês", result.das_com_isencao_exportacao_mensal, "money", "lower"),
        makeMetric("economia_tributaria_exportacao_mensal", "Economia tributária/mês", result.economia_tributaria_exportacao_mensal, "money", "higher"),
        makeMetric("valor_liquido_mensal_brl", "Valor líquido mensal (BRL)", result.valor_liquido_mensal_brl, "money", "higher"),
        makeMetric("valor_liquido_anual_brl", "Valor líquido anual (BRL)", result.valor_liquido_anual_brl, "money", "higher"),
      ];
    case "conflitos-mei":
      return [
        makeMetric("salario_contribuicao_combinado_inss", "Soma CLT + MEI p/ INSS", result.salario_contribuicao_combinado_inss, "money", "neutral"),
        makeMetric("excedente_teto_inss_mensal", "Excedente acima teto INSS", result.excedente_teto_inss_mensal, "money", "lower"),
        makeMetric("renda_per_capita_familiar_mensal", "Renda per capita CadÚnico", result.renda_per_capita_familiar_mensal, "money", "neutral"),
      ];
    case "credito-mei": {
      const best = (result.linhas ?? []).find((l) => l.codigo === result.melhor_linha_codigo);
      return [
        makeMetric("economia_maxima_vs_mercado_brl", "Economia máx. vs. mercado", result.economia_maxima_vs_mercado_brl, "money", "higher"),
        makeMetric("primeira_parcela_melhor", "1ª parcela (melhor linha)", best?.primeira_parcela ?? "0.00", "money", "lower"),
        makeMetric("cet_anual_melhor", "CET anual (melhor linha)", best?.cet_anual_aproximado_pct ?? "0.00", "pct", "lower"),
        makeMetric("total_pago_melhor", "Total pago (melhor linha)", best?.total_pago ?? "0.00", "money", "lower"),
      ];
    }
    case "livro-caixa":
      return [
        makeMetric("receita_bruta_total_anual", "Receita bruta anual", result.receita_bruta_total_anual, "money", "higher"),
        makeMetric("compras_mercadorias_total", "Compras de mercadorias", result.compras_mercadorias_total, "money", "lower"),
        makeMetric("despesas_comprovadas_total", "Despesas comprovadas", result.despesas_comprovadas_total, "money", "lower"),
        makeMetric("lucro_liquido_anual", "Lucro líquido anual", result.lucro_liquido_anual, "money", "higher"),
      ];
    case "guia-mei":
      return [
        makeMetric("custo_oficial_portal_brl", "Taxa oficial portal .gov.br", result.custo_oficial_portal_brl, "money", "lower"),
        makeMetric("retencao_itens", "Documentos em guarda quinquenal", (result.retencao_documental ?? []).length, "int", "neutral"),
      ];
    case "segregacao-pgdas":
      return [
        makeMetric("das_sem_segregacao_mensal", "DAS sem segregação/mês", result.das_sem_segregacao_mensal, "money", "lower"),
        makeMetric("das_com_segregacao_mensal", "DAS segregado/mês", result.das_com_segregacao_mensal, "money", "lower"),
        makeMetric("economia_mensal", "Economia mensal PGDAS-D", result.economia_mensal, "money", "higher"),
        makeMetric("recuperacao_liquida_estimada", "Recuperação líquida (5 anos)", result.recuperacao_liquida_estimada, "money", "higher"),
      ];
    case "simples-vs-presumido":
      return [
        makeMetric(
          "custo_simples_mensal",
          "Custo mensal Simples Nacional",
          result.simples_nacional?.custo_total_mensal,
          "money",
          "lower",
        ),
        makeMetric(
          "custo_presumido_mensal",
          "Custo mensal Lucro Presumido",
          result.lucro_presumido?.custo_total_mensal,
          "money",
          "lower",
        ),
        makeMetric(
          "economia_anual_melhor_regime",
          "Economia anual melhor regime",
          result.economia_anual_melhor_regime,
          "money",
          "higher",
        ),
      ];
    case "nanoempreendedor": {
      const cenarios = Array.isArray(result.cenarios) ? result.cenarios : [];
      const findCen = (key) => cenarios.find((c) => c.enquadramento === key);
      return [
        makeMetric(
          "renda_nano",
          "Renda líquida Nanoempreendedor",
          findCen("nanoempreendedor_cpf")?.renda_liquida_anual,
          "money",
          "higher",
        ),
        makeMetric(
          "renda_mei",
          "Renda líquida MEI",
          findCen("mei")?.renda_liquida_anual,
          "money",
          "higher",
        ),
        makeMetric(
          "renda_me",
          "Renda líquida ME (Simples)",
          findCen("me_simples")?.renda_liquida_anual,
          "money",
          "higher",
        ),
        makeMetric(
          "renda_liquida_recomendada_anual",
          "Renda líquida recomendada (anual)",
          result.renda_liquida_recomendada_anual,
          "money",
          "higher",
        ),
      ];
    }
    case "retirada-socios-me": {
      const totalLiquidoSocios = Array.isArray(result.socios)
        ? result.socios.reduce((acc, s) => acc + safeCents(s.liquido_anual_socio), 0n)
        : 0n;
      return [
        makeMetric(
          "pro_labore_aplicado_total_mensal",
          "Pró-labore total mensal",
          result.pro_labore_aplicado_total_mensal,
          "money",
          "lower",
        ),
        makeMetric(
          "lucro_isento_total_mensal",
          "Lucro isento mensal",
          result.lucro_isento_total_mensal,
          "money",
          "higher",
        ),
        makeMetric(
          "irrf_dividendos_anual_total_escolhida",
          "IRRF 10% sobre lucros (ano)",
          result.irrf_dividendos_anual_total_escolhida,
          "money",
          "lower",
        ),
        makeMetric(
          "liquido_anual_socios",
          "Líquido anual conjunto dos sócios",
          centsToFixed(totalLiquidoSocios),
          "money",
          "higher",
        ),
      ];
    }
    case "parcelamento-dividas":
      return [
        makeMetric(
          "divida_consolidada_total",
          "Dívida consolidada atual",
          result.divida_consolidada_total,
          "money",
          "lower",
        ),
        makeMetric(
          "economia_maxima_estimada",
          "Desconto / economia máxima",
          result.economia_maxima_estimada,
          "money",
          "higher",
        ),
        makeMetric(
          "salto_tributario_anual_exclusao",
          "Salto anual se excluído do Simples",
          result.salto_tributario_anual_exclusao,
          "money",
          "lower",
        ),
      ];
    case "unit-economics-difal":
      return [
        makeMetric(
          "difal_aplicado_unitario",
          "DIFAL aplicado / unid.",
          result.difal_aplicado_unitario,
          "money",
          "lower",
        ),
        makeMetric(
          "cmv_efetivo_unitario",
          "CMV efetivo / unid.",
          result.cmv_efetivo_unitario,
          "money",
          "lower",
        ),
        makeMetric(
          "melhor_margem_unitaria",
          "Melhor margem líquida / unid.",
          result.melhor_margem_unitaria,
          "money",
          "higher",
        ),
        makeMetric(
          "razao_compras_faturamento_pct",
          "Compras / Receita (Trava 80%)",
          result.razao_compras_faturamento_pct,
          "pct",
          "lower",
        ),
      ];
    case "rescisao-equipe":
      return [
        makeMetric(
          "desembolso_imediato_caixa_total",
          "Desembolso imediato TRCT",
          result.trct?.desembolso_imediato_caixa_total,
          "money",
          "lower",
        ),
        makeMetric(
          "desembolso_ferias_equipe",
          "Desembolso férias equipe",
          result.calendario_picos?.desembolso_ferias_equipe,
          "money",
          "lower",
        ),
        makeMetric(
          "pico_caixa_13_dezembro_equipe",
          "Pico 13º em Dezembro",
          result.calendario_picos?.pico_caixa_13_dezembro_equipe,
          "money",
          "lower",
        ),
        makeMetric(
          "reserva_mensal_recomendada_equipe",
          "Reserva mensal férias/13º",
          result.calendario_picos?.reserva_mensal_recomendada_equipe,
          "money",
          "lower",
        ),
        makeMetric(
          "economia_mensal_das_fator_r_estimada",
          "Economia mensal DAS (Fator R)",
          result.economia_mensal_das_fator_r_estimada,
          "money",
          "higher",
        ),
      ];
    case "calendario-obrigacoes":
      return [
        makeMetric("total_eventos", "Total de obrigações no ano", result.total_eventos, "int", "neutral"),
        makeMetric("eventos_criticos", "Obrigações críticas", result.eventos_criticos, "int", "neutral"),
        makeMetric(
          "das_mensal_estimado_mei",
          "DAS-MEI mensal estimado",
          result.das_mensal_estimado_mei,
          "money",
          "lower",
        ),
        makeMetric(
          "multa_minima_declaracao_atraso",
          "Multa mínima MAED atraso",
          result.multa_minima_declaracao_atraso,
          "money",
          "lower",
        ),
      ];
    case "capital-de-giro-split":
      return [
        makeMetric("ciclo_financeiro_dias", "Ciclo financeiro (dias)", result.ciclo_financeiro_dias, "int", "lower"),
        makeMetric("ncg_antes_split", "NCG clássica antes Split", result.ncg_antes_split, "money", "lower"),
        makeMetric("impacto_split_na_ncg", "Impacto Split na NCG", result.impacto_split_na_ncg, "money", "lower"),
        makeMetric("ncg_apos_split", "NCG após Split Payment", result.ncg_apos_split, "money", "lower"),
        makeMetric("deficit_capital_giro", "Déficit de capital de giro", result.deficit_capital_giro, "money", "lower"),
      ];
    case "validador-xml":
      return [
        makeMetric("valor_total_documento", "Valor total do documento", result.valor_total_documento, "money", "neutral"),
        makeMetric("total_erros", "Erros críticos no XML", result.total_erros, "int", "lower"),
        makeMetric("total_alertas", "Alertas de revisão/PGDAS-D", result.total_alertas, "int", "lower"),
        makeMetric("receita_monofasica_identificada", "Parcela Monofásica PIS/COFINS", result.receita_monofasica_identificada, "money", "higher"),
        makeMetric("receita_icms_st_identificada", "Parcela ICMS-ST", result.receita_icms_st_identificada, "money", "higher"),
      ];
    case "raio-x":
      return [
        makeMetric("score_saude_fiscal", "Score de Saúde Fiscal (0-100)", result.score_saude_fiscal, "int", "higher"),
        makeMetric("total_riscos_identificados", "Riscos identificados", result.total_riscos_identificados, "int", "lower"),
        makeMetric("risco_financeiro_anual_top3", "Exposição Top 3 Riscos", result.risco_financeiro_anual_top3, "money", "lower"),
        makeMetric("economia_potencial_anual_top3", "Economia potencial Top 3/ano", result.economia_potencial_anual_top3, "money", "higher"),
      ];
    case "importacao-produtos":
      return [
        makeMetric("valor_aduaneiro_brl", "Valor Aduaneiro (CIF)", result.valor_aduaneiro_brl, "money", "neutral"),
        makeMetric("total_tributos_aduaneiros_brl", "Total de Tributos", result.total_tributos_aduaneiros_brl, "money", "lower"),
        makeMetric("desembolso_total_brl", "Desembolso Total", result.desembolso_total_brl, "money", "lower"),
        makeMetric("custo_efetivo_total_brl", "Custo Efetivo Líquido", result.custo_efetivo_total_brl, "money", "lower"),
        makeMetric("custo_efetivo_unitario_brl", "Custo Unitário Efetivo", result.custo_efetivo_unitario_brl, "money", "lower"),
      ];
    case "exportacao-produtos":
      return [
        makeMetric("valor_fob_brl", "Valor FOB (BRL)", result.valor_fob_brl, "money", "neutral"),
        makeMetric("tributos_exportacao_brl", "Tributos na Exportação", result.tributos_exportacao_brl, "money", "lower"),
        makeMetric("economia_imunidades_operacao_brl", "Economia vs. Mercado Interno", result.economia_imunidades_operacao_brl, "money", "higher"),
        makeMetric("creditos_insumos_recuperaveis_brl", "Créditos de Insumos", result.creditos_insumos_recuperaveis_brl, "money", "higher"),
        makeMetric("lucro_operacional_liquido_brl", "Lucro Líquido da Operação", result.lucro_operacional_liquido_brl, "money", "higher"),
      ];
    default:
      return [];
  }
}

export function comparePinnedScenario(pinA, currentB) {
  const diff = compareScenarios(pinA, currentB);
  return {
    labelA: pinA?.label || "Cenário A",
    labelB: currentB?.label || "Cenário B",
    versaoA: pinA?.versao_tabela || "",
    versaoB: currentB?.versao_tabela || "",
    rows: diff.rows,
  };
}

export const DIREITOS_BR_BASE_URL = "https://vstiago.github.io/direitos-br";

export const VERIFIED_DIREITOS_BR_SLUGS = [
  "seguro-desemprego",
  "bolsa-familia",
  "salario-liquido",
  "rescisao",
  "inss",
  "mei",
  "acredita",
  "irpf-anual",
];

const DIREITOS_BR_CATALOG = {
  "seguro-desemprego": {
    title: "Seguro-Desemprego (direitos-br)",
    subtitle: "Parcelas, requisitos de carência CLT e prazo de recurso de 120 dias",
  },
  "bolsa-familia": {
    title: "Bolsa Família & Regra de Proteção (direitos-br)",
    subtitle: "Corte per capita de R$ 218,00 e permanência de 18 meses até R$ 706,00",
  },
  "salario-liquido": {
    title: "Salário Líquido CLT 2026/2027 (direitos-br)",
    subtitle: "INSS progressivo e IRRF mensal da Lei nº 15.270/2025 para comparar com PJ",
  },
  rescisao: {
    title: "Rescisão Trabalhista & FGTS (direitos-br)",
    subtitle: "Aviso prévio, 13º proporcional, férias + 1/3 e multa de 40% do FGTS",
  },
  inss: {
    title: "Previdência INSS no CPF (direitos-br)",
    subtitle: "Cálculo previdenciário completo de segurado empregado, contribuinte individual e BPC",
  },
  mei: {
    title: "Comparador CLT × PJ / MEI (direitos-br)",
    subtitle: "Quanto cobrar como PJ/MEI/ME para empatar no líquido com um salário CLT",
  },
  acredita: {
    title: "Programa Acredita & Desenrola (direitos-br)",
    subtitle: "Simulador cidadão/PJ do Acredita no Primeiro Passo, ProCred 360 e crédito popular",
  },
  "irpf-anual": {
    title: "IRPF Anual CPF + Lei 15.270/2025 (direitos-br)",
    subtitle: "Declaração completa vs. simplificada somando rendimentos CLT e dividendos",
  },
};

const COMPANION_BY_TOOL = {
  cnae: ["mei", "inss", "acredita"],
  desenquadramento: ["mei", "irpf-anual", "acredita"],
  perdao: ["mei", "acredita", "inss"],
  funcionario: ["salario-liquido", "rescisao", "inss", "mei"],
  "preco-nfse": ["mei", "irpf-anual"],
  "compras-publicas": ["mei", "acredita"],
  "irpf-mei": ["irpf-anual", "mei", "salario-liquido"],
  "fator-r": ["mei", "irpf-anual", "salario-liquido"],
  "previdencia-mei": ["inss", "mei"],
  "reforma-tributaria": ["mei", "irpf-anual"],
  "exportacao-servicos": ["mei", "irpf-anual", "salario-liquido"],
  "conflitos-mei": ["seguro-desemprego", "bolsa-familia", "inss", "rescisao"],
  "credito-mei": ["acredita", "mei"],
  "livro-caixa": ["mei", "irpf-anual", "acredita"],
  "guia-mei": ["mei", "inss", "acredita"],
  "segregacao-pgdas": ["mei", "irpf-anual"],
  "simples-vs-presumido": ["mei", "irpf-anual", "salario-liquido"],
  nanoempreendedor: ["mei", "irpf-anual", "inss"],
  "retirada-socios-me": ["irpf-anual", "salario-liquido", "inss"],
  "parcelamento-dividas": ["mei", "acredita", "inss"],
  "unit-economics-difal": ["mei", "irpf-anual"],
  "rescisao-equipe": ["rescisao", "salario-liquido", "inss", "mei"],
  "calendario-obrigacoes": ["mei", "inss", "irpf-anual"],
  "capital-de-giro-split": ["acredita", "mei", "irpf-anual"],
  "validador-xml": ["mei", "irpf-anual"],
  "raio-x": ["mei", "irpf-anual", "inss", "acredita"],
  "importacao-produtos": ["mei", "irpf-anual", "acredita"],
  "exportacao-produtos": ["mei", "irpf-anual", "acredita"],
};

export function getCompanionDireitosBrLinks(toolId) {
  const slugs = COMPANION_BY_TOOL[toolId] || ["mei", "inss", "irpf-anual"];
  return slugs
    .filter((slug) => VERIFIED_DIREITOS_BR_SLUGS.includes(slug))
    .map((slug) => ({
      slug,
      portal: "direitos-br",
      title: DIREITOS_BR_CATALOG[slug].title,
      subtitle: DIREITOS_BR_CATALOG[slug].subtitle,
      url: `${DIREITOS_BR_BASE_URL}/${slug}/`,
    }));
}

export const ESTUDANTE_BR_BASE_URL = "https://vstiago.github.io/estudante-br";

export const VERIFIED_ESTUDANTE_BR_SLUGS = [
  "estagio",
  "aprendiz",
  "bolsas",
  "tecnico",
  "catalogo-tecnico",
  "fies",
  "cotas",
  "sisu",
];

const ESTUDANTE_BR_CATALOG = {
  estagio: {
    title: "Estágio (Lei 11.788/2008) (estudante-br)",
    subtitle: "Bolsa-auxílio, recesso remunerado, carga horária e ausência de vínculo CLT",
  },
  aprendiz: {
    title: "Jovem Aprendiz (CLT art. 428) (estudante-br)",
    subtitle: "FGTS reduzido de 2%, jornada e regras do contrato de aprendizagem",
  },
  bolsas: {
    title: "Bolsas PNAES, ProUni & Permanência (estudante-br)",
    subtitle: "Critérios de renda familiar per capita e compatibilidade com atividade MEI",
  },
  tecnico: {
    title: "Ensino Técnico & Qualificação (estudante-br)",
    subtitle: "Trilhas de formação técnica e oportunidades para atuação autônoma/MEI",
  },
  "catalogo-tecnico": {
    title: "Catálogo Nacional de Cursos Técnicos (estudante-br)",
    subtitle: "Habilitações técnicas CNCT para cruzar com ocupações do Anexo XI",
  },
  fies: {
    title: "FIES & Financiamento Estudantil (estudante-br)",
    subtitle: "Simulador de renda per capita, juros e amortização do FIES/P-FIES",
  },
  cotas: {
    title: "Lei de Cotas & Renda Familiar (estudante-br)",
    subtitle: "Cálculo de renda bruta per capita familiar incluindo rendimentos de MEI",
  },
  sisu: {
    title: "SISU 2027 Multi-ENEM (estudante-br)",
    subtitle: "Simulador de notas, pesos e modalidades do SISU 100% offline",
  },
};

const ESTUDANTE_COMPANION_BY_TOOL = {
  cnae: ["catalogo-tecnico", "tecnico"],
  funcionario: ["estagio", "aprendiz"],
  "rescisao-equipe": ["estagio", "aprendiz"],
  "conflitos-mei": ["bolsas", "cotas", "estagio"],
  "irpf-mei": ["cotas", "bolsas"],
  "credito-mei": ["fies"],
  nanoempreendedor: ["estagio", "bolsas"],
  "fator-r": ["estagio", "aprendiz"],
  "simples-vs-presumido": ["estagio", "aprendiz"],
  "guia-mei": ["catalogo-tecnico", "estagio"],
  "raio-x": ["estagio", "aprendiz", "bolsas"],
};

export function getCompanionEstudanteBrLinks(toolId) {
  const slugs = ESTUDANTE_COMPANION_BY_TOOL[toolId] || [];
  return slugs
    .filter((slug) => VERIFIED_ESTUDANTE_BR_SLUGS.includes(slug))
    .map((slug) => ({
      slug,
      portal: "estudante-br",
      title: ESTUDANTE_BR_CATALOG[slug].title,
      subtitle: ESTUDANTE_BR_CATALOG[slug].subtitle,
      url: `${ESTUDANTE_BR_BASE_URL}/${slug}/`,
    }));
}

export const CAMPO_BR_BASE_URL = "https://vstiago.github.io/campo-br";

export const VERIFIED_CAMPO_BR_SLUGS = [
  "pf-vs-pj-rural",
  "reforma-rural",
  "funrural",
  "compras-publicas",
  "segurado-especial",
  "irpf-lcdpr",
  "trabalho-rural",
  "credito-safra",
  "renegociacao-credito",
];

const CAMPO_BR_CATALOG = {
  "pf-vs-pj-rural": {
    title: "PF vs. PJ Rural 2027 (campo-br)",
    subtitle: "Compare operar ou exportar produção agro como produtor PF vs. PJ (Presumido/Real)",
  },
  "reforma-rural": {
    title: "Reforma Tributária no Campo — LC 214 (campo-br)",
    subtitle: "Corte de R$ 3,6 mi para produtor não contribuinte, IBS/CBS e exportação rural",
  },
  funrural: {
    title: "FUNRURAL 2027: Comercialização × Folha (campo-br)",
    subtitle: "Compare recolhimento sobre receita bruta vs. folha de pagamento rural",
  },
  "compras-publicas": {
    title: "PNAE 45%, PAA & Radar PNCP Rural (campo-br)",
    subtitle: "Chamadas públicas sem licitação para agricultura familiar (CAF) e +30% orgânicos",
  },
  "segurado-especial": {
    title: "Segurado Especial INSS (campo-br)",
    subtitle: "Impacto de abrir MEI ou renda urbana na aposentadoria rural (regra dos 120 dias)",
  },
  "irpf-lcdpr": {
    title: "IRPF Atividade Rural & LCDPR (campo-br)",
    subtitle: "Resultado real vs. presunção de 20% e obrigatoriedade de Livro Caixa Rural",
  },
  "trabalho-rural": {
    title: "Trabalho Rural & Safra — Lei 5.889/73 (campo-br)",
    subtitle: "Adicional noturno rural de 25% (agrícola/pecuária), descontos e contrato de safra",
  },
  "credito-safra": {
    title: "Plano Safra 26/27 & PROAGRO (campo-br)",
    subtitle: "Linhas PRONAF/PRONAMP, parcelas SAC/Price e enquadramento PROAGRO",
  },
  "renegociacao-credito": {
    title: "Renegociação Rural — MCR 2-6-4 (campo-br)",
    subtitle: "Alongamento obrigatório de crédito rural por frustração de safra (Súmula 298 STJ)",
  },
};

const CAMPO_COMPANION_BY_TOOL = {
  "exportacao-produtos": ["pf-vs-pj-rural", "reforma-rural", "funrural"],
  "compras-publicas": ["compras-publicas"],
  "previdencia-mei": ["segurado-especial"],
  "conflitos-mei": ["segurado-especial"],
  "simples-vs-presumido": ["pf-vs-pj-rural"],
  "reforma-tributaria": ["reforma-rural"],
  "irpf-mei": ["irpf-lcdpr"],
  funcionario: ["trabalho-rural"],
  "rescisao-equipe": ["trabalho-rural"],
  "credito-mei": ["credito-safra"],
  "parcelamento-dividas": ["renegociacao-credito"],
};

export function getCompanionCampoBrLinks(toolId) {
  const slugs = CAMPO_COMPANION_BY_TOOL[toolId] || [];
  return slugs
    .filter((slug) => VERIFIED_CAMPO_BR_SLUGS.includes(slug))
    .map((slug) => ({
      slug,
      portal: "campo-br",
      title: CAMPO_BR_CATALOG[slug].title,
      subtitle: CAMPO_BR_CATALOG[slug].subtitle,
      url: `${CAMPO_BR_BASE_URL}/${slug}/`,
    }));
}

export const SAUDE_BR_BASE_URL = "https://vstiago.github.io/saude-br";

export const VERIFIED_SAUDE_BR_SLUGS = [
  "importacao-pf",
  "manutencao-demitido-aposentado-ans",
  "inadimplencia-rescisao-ans",
  "plano-saude",
];

const SAUDE_BR_CATALOG = {
  "importacao-pf": {
    title: "Importação Excepcional PF — ANVISA (saude-br)",
    subtitle: "Regras e isenções para importar medicamentos em nome de Pessoa Física (RDC ANVISA)",
  },
  "manutencao-demitido-aposentado-ans": {
    title: "Manutenção de Plano ANS pós-Demissão (saude-br)",
    subtitle: "Prazo de 30 dias para manter o plano empresarial após rescisão (Arts. 30–31 Lei 9.656)",
  },
  "inadimplencia-rescisao-ans": {
    title: "Rescisão e Regras de Plano via CNPJ/MEI (saude-br)",
    subtitle: "Cuidados de carência e rescisão em planos coletivos empresariais (RN 593 ANS)",
  },
  "plano-saude": {
    title: "Planos de Saúde ANS & Reajustes (saude-br)",
    subtitle: "Reajuste anual, faixa etária e diferenças entre plano individual e coletivo MEI",
  },
};

const SAUDE_COMPANION_BY_TOOL = {
  "importacao-produtos": ["importacao-pf"],
  "rescisao-equipe": ["manutencao-demitido-aposentado-ans"],
  "conflitos-mei": ["inadimplencia-rescisao-ans"],
  cnae: ["plano-saude"],
};

export function getCompanionSaudeBrLinks(toolId) {
  const slugs = SAUDE_COMPANION_BY_TOOL[toolId] || [];
  return slugs
    .filter((slug) => VERIFIED_SAUDE_BR_SLUGS.includes(slug))
    .map((slug) => ({
      slug,
      portal: "saude-br",
      title: SAUDE_BR_CATALOG[slug].title,
      subtitle: SAUDE_BR_CATALOG[slug].subtitle,
      url: `${SAUDE_BR_BASE_URL}/${slug}/`,
    }));
}

export function getCompanionEcosystemLinks(toolId) {
  return [
    ...getCompanionDireitosBrLinks(toolId),
    ...getCompanionEstudanteBrLinks(toolId),
    ...getCompanionCampoBrLinks(toolId),
    ...getCompanionSaudeBrLinks(toolId),
  ];
}
