/**
 * Camada de Experiência do Hub (`mei-br`):
 * - Triagem guiada de 2 cliques ("Qual ferramenta usar?")
 * - Agrupamento MEI / Transição / Estratégia ME preservando rotas e #fragments
 */

export const HUB_GROUPS = [
  {
    id: "all",
    label: "Todas (15)",
    description: "Visão completa das 15 ferramentas MEI & ME",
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
    ],
  },
  {
    id: "dia_a_dia",
    label: "Dia a Dia MEI (7)",
    description: "Operação cotidiana: CNAE, Notas, Livro-Caixa, Guia .gov.br, Equipe, Governo & INSS",
    tools: [
      "cnae",
      "preco-nfse",
      "livro-caixa",
      "guia-mei",
      "funcionario",
      "compras-publicas",
      "previdencia-mei",
    ],
  },
  {
    id: "transicao",
    label: "Transição, Dívidas & Conflitos (4)",
    description: "Risco de estouro, perdão LC 238/2026, IRPF do titular e conflitos CLT/benefícios",
    tools: ["desenquadramento", "perdao", "irpf-mei", "conflitos-mei"],
  },
  {
    id: "estrategia_me",
    label: "Estratégia ME & Crédito (4)",
    description: "Fator R 28%, IBS/CBS Reforma Tributária, Exportação USD/EUR & Crédito Oficial",
    tools: ["fator-r", "reforma-tributaria", "exportacao-servicos", "credito-mei"],
  },
];

export function getGroupForTool(toolId) {
  for (const grp of HUB_GROUPS) {
    if (grp.id !== "all" && grp.tools.includes(toolId)) {
      return grp.id;
    }
  }
  return "dia_a_dia";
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
    ],
  },
  {
    id: "crescendo",
    label: "Estou crescendo / virando ME",
    subtitle: "Estouro de teto, desenquadramento e linhas de crédito oficiais",
    needs: [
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
    ],
  },
];

export function resolveTriageRecommendation(momentId, needId) {
  const moment = TRIAGE_MOMENTS.find((m) => m.id === momentId);
  if (!moment) return null;
  return moment.needs.find((n) => n.id === needId) || null;
}
