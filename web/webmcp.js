/**
 * Integração WebMCP (`navigator.modelContext`) expondo as 27 ferramentas locais zero-PII no navegador.
 */

import { loadNcmCatalog } from "./app/loaders.js";
import { getAssetPrefix } from "./app/state.js";
import {
  evaluateCalendarioObrigacoes,
  evaluateCapitalGiroSplit,
  evaluateCnaeMei,
  evaluateComprasPublicasMei,
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateDesenquadramentoMei,
  evaluateExportacaoProdutos,
  evaluateExportacaoServicos,
  evaluateFatorRMe,
  evaluateFuncionarioMei,
  evaluateGuiaOperacaoMei,
  evaluateImportacaoProdutos,
  evaluateIrpfMei,
  evaluateNanoempreendedor,
  evaluateParcelamentoDividas,
  evaluatePerdaoDividasMei,
  evaluatePrecoNfseMei,
  evaluatePrevidenciaMei,
  evaluateRaioX,
  evaluateReformaTributariaMe,
  evaluateRescisaoEquipe,
  evaluateRetiradaSociosMe,
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
  evaluateUnitEconomicsDifal,
  evaluateValidadorXml,
} from "./engine.js";
import { containsPiiInInput } from "./share-state.js";
import { registerWebMcpToolsBatchAsync } from "./vendor/ecobr/webmcp-core.js";

function assertZeroPii(args) {
  const reason = containsPiiInInput(args);
  if (reason) {
    throw new Error(`Solicitação bloqueada pela política zero-PII: ${reason}`);
  }
}

export async function registerWebMcpTools(paramsPayload, catalog) {
  const mc = typeof navigator !== "undefined" ? navigator.modelContext : null;
  if (!mc || typeof mc.registerTool !== "function") {
    return false;
  }

  const tools = [
    {
      name: "consultar_cnae_mei",
      description: "Pesquisa nas 471 ocupações do Anexo XI + vedadas, calcula DAS e alerta art. 18-B (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          consulta: { type: "string" },
          limite_resultados: { type: "integer", minimum: 1, maximum: 50 },
          data_referencia: { type: "string" },
        },
        required: ["consulta"],
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateCnaeMei(args, paramsPayload, catalog, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_desenquadramento_mei",
      description: "Calcula teto proporcional, DAS de excesso, regra dos 80% de compras, transição CGSN 198 e MEI vs ME.",
      inputSchema: {
        type: "object",
        properties: {
          categoria: { type: "string" },
          faturamento_acumulado_ano: { type: "number" },
          compras_mercadorias_ano: { type: "number" },
          meses_atividade_no_ano: { type: "integer" },
          meses_decorridos: { type: "integer" },
          ano_abertura: { type: "boolean" },
          anexo_me_destino: { type: "string" },
          fator_r_atingivel: { type: "boolean" },
          data_referencia: { type: "string" },
        },
        required: ["faturamento_acumulado_ano"],
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateDesenquadramentoMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "avaliar_perdao_dividas_mei",
      description: "Avalia remissão federal LC 238/2026 até 13/10/2026, pendências PGMEI, 6 meses 2027 e golpes.",
      inputSchema: {
        type: "object",
        properties: {
          situacao_atual_cnpj: { type: "string" },
          era_mei_no_vencimento: { type: "boolean" },
          valor_divida_inss_ate_corte: { type: "number" },
          meses_em_atraso_ate_corte: { type: "integer" },
          cobranca_suspeita: { type: "string" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluatePerdaoDividasMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "calcular_funcionario_mei",
      description: "Calcula custo real de 1 ou 2 empregados no MEI (3% INSS, 8% FGTS, provisões) pela LC 238 art. 18-C.",
      inputSchema: {
        type: "object",
        properties: {
          quantidade_empregados: { type: "integer" },
          salario_base_por_empregado: { type: "number" },
          piso_salarial_categoria: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateFuncionarioMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_preco_e_nf_mei",
      description:
        "Calcula preço mínimo sugerido, equilíbrio, roteador NF-e/NFS-e 2026-2027 (PF/PJ/misto), recomendação PF e multa MAED.",
      inputSchema: {
        type: "object",
        properties: {
          categoria_mei: { type: "string" },
          tipo_operacao: {
            type: "string",
            enum: ["servicos_iss", "comercio_industria_icms", "transporte_intermunicipal_cargas"],
          },
          tipo_cliente: {
            type: "string",
            enum: ["pessoa_fisica", "pessoa_juridica", "orgao_publico", "misto_pf_pj"],
          },
          cliente_pf_solicitou_nf: { type: "boolean" },
          cliente_pj_regime_regular_ibs_cbs: { type: "boolean" },
          volume_vendas_pf: {
            type: "string",
            enum: ["nao_informado", "baixo_esporadico", "recorrente_alto"],
          },
          custo_direto_unitario: { type: "number", minimum: 0 },
          custo_fixo_mensal_outros: { type: "number", minimum: 0 },
          volume_mensal_estimado: { type: "integer", minimum: 1, maximum: 1000000 },
          taxa_meio_pagamento_pct: { type: "number", minimum: 0, maximum: 90 },
          taxa_marketplace_pct: { type: "number", minimum: 0, maximum: 90 },
          margem_lucro_desejada_pct: { type: "number", minimum: 0, maximum: 90 },
          meses_atraso_dasn: { type: "integer", minimum: 0, maximum: 60 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluatePrecoNfseMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "avaliar_venda_governo_mei",
      description: "Avalia vendas públicas no Contrata+Brasil, LC 238 art. 48 I/IV, impacto no teto e art. 18-B.",
      inputSchema: {
        type: "object",
        properties: {
          porte_empresa: { type: "string" },
          objeto: { type: "string" },
          valor_estimado_item_ou_contrato: { type: "number" },
          faturamento_acumulado_ano: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateComprasPublicasMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_irpf_mei",
      description: "Calcula lucro isento (8%/16%/32%) vs. tributável do MEI no CPF, obrigatoriedade DIRPF e redução Lei 15.270/2025.",
      inputSchema: {
        type: "object",
        properties: {
          atividade: { type: "string" },
          receita_bruta_anual: { type: "number" },
          despesas_comprovadas_anuais: { type: "number" },
          possui_escrituracao_contabil: { type: "boolean" },
          outros_rendimentos_tributaveis_anuais: { type: "number" },
          contribuicao_previdenciaria_anual: { type: "number" },
          dependentes: { type: "integer" },
          outras_deducoes_legais_anuais: { type: "number" },
          custo_anual_contador_escrituracao: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateIrpfMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "otimizar_fator_r_me",
      description:
        "Calcula pró-labore mínimo p/ Fator R >= 28% (Anexo V -> III), DAS, 11% INSS e IRRF Lei 15.270/2025.",
      inputSchema: {
        type: "object",
        properties: {
          faturamento_mensal: { type: "number" },
          rbt12_atual: { type: "number" },
          folha_12m_atual: { type: "number" },
          folha_empregados_mensal: { type: "number" },
          pro_labore_atual_mensal: { type: "number" },
          dependentes_irpf: { type: "integer" },
          data_referencia: { type: "string" },
        },
        required: ["faturamento_mensal"],
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateFatorRMe(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "avaliar_previdencia_mei",
      description:
        "Avalia qualidade de segurado, carências INSS (salário-maternidade 1 mês via IN 188/2025) e complementação GPS 1910 (15%/8%).",
      inputSchema: {
        type: "object",
        properties: {
          tipo_mei: { type: "string" },
          sexo: { type: "string" },
          idade_atual: { type: "integer" },
          filiado_antes_ec103_2019: { type: "boolean" },
          contribuicoes_em_dia_total: { type: "integer" },
          meses_sem_contribuir_recentes: { type: "integer" },
          meses_das_atrasados_ou_perdoados_lc238: { type: "integer" },
          meses_a_complementar_gps_1910: { type: "integer" },
          possui_outra_contribuicao_inss: { type: "boolean" },
          salario_contribuicao_externo_mensal: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluatePrevidenciaMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_reforma_tributaria_me",
      description:
        "Compara Simples Unificado (IBS/CBS dentro do DAS) vs. Regime Híbrido (por fora) com crédito B2B e janelas CGSN 190/2026.",
      inputSchema: {
        type: "object",
        properties: {
          anexo: { type: "string" },
          faturamento_mensal: { type: "number" },
          rbt12_atual: { type: "number" },
          percentual_vendas_b2b: { type: "number" },
          percentual_insumos_com_credito: { type: "number" },
          fase_reforma: { type: "string" },
          aliquota_iva_personalizada_pct: { type: "number" },
          custo_contabilidade_extra_hibrido_mensal: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateReformaTributariaMe(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_exportacao_servicos",
      description:
        "Calcula isenção ISS/PIS/COFINS/IBS/CBS no PGDAS-D, spread/IOF 0%, pro-labore e vedação Anexo XI na exportação de serviços.",
      inputSchema: {
        type: "object",
        properties: {
          porte: { type: "string" },
          ocupacao_consulta: { type: "string" },
          moeda: { type: "string" },
          valor_mensal_moeda_estrangeira: { type: "number" },
          cotacao_cambio: { type: "number" },
          spread_cambio_pct: { type: "number" },
          tarifa_fixa_remessa_brl: { type: "number" },
          iof_cambio_pct: { type: "number" },
          resultado_verificado_no_exterior: { type: "boolean" },
          rbt12_atual: { type: "number" },
          pro_labore_mensal: { type: "number" },
          custo_contabilidade_mensal: { type: "number" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateExportacaoServicos(args, paramsPayload, catalog, args?.data_referencia ?? null);
      },
    },
    {
      name: "diagnosticar_conflitos_mei",
      description:
        "Analisa compatibilidade CLT + MEI e teto INSS, recurso Seguro-Desemprego, Bolsa Família e impedimentos (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          possui_emprego_clt: { type: "boolean" },
          salario_bruto_clt_mensal: { type: "number" },
          tipo_mei: { type: "string", enum: ["mei_geral", "mei_caminhoneiro"] },
          demitido_sem_justa_causa_ou_pedindo_seguro: { type: "boolean" },
          mei_teve_faturamento_recente: { type: "boolean" },
          recebe_bolsa_familia: { type: "boolean" },
          pessoas_na_familia: { type: "integer", minimum: 1, maximum: 20 },
          renda_familiar_outras_fontes_mensal: { type: "number" },
          lucro_mensal_mei_estimado: { type: "number" },
          socio_titular_outra_empresa: { type: "boolean" },
          possui_filial: { type: "boolean" },
          servidor_publico_federal: { type: "boolean" },
          servidor_estadual_ou_municipal: { type: "boolean" },
          recebe_beneficio_inss_incapacidade_ou_bpc: { type: "boolean" },
          pensionista_ou_aposentado_idade: { type: "boolean" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateConflitosMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_credito_oficial_mei",
      description:
        "Compara ProCred 360 (Lei 14.995/2024), Pronampe e Capital de Giro com CET, Price/SAC e checklist e-CAC (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          porte: { type: "string", enum: ["mei", "me_ate_360k", "me_geral"] },
          faturamento_anual_declarado: { type: "number" },
          valor_desejado: { type: "number" },
          prazo_meses: { type: "integer", minimum: 6, maximum: 60 },
          carencia_meses: { type: "integer", minimum: 0, maximum: 12 },
          sistema: { type: "string", enum: ["price", "sac"] },
          lideranca_feminina_ou_selo_mulher: { type: "boolean" },
          saldo_devedor_pronampe_ativo: { type: "number" },
          taxa_selic_anual_pct: { type: "number" },
          taxa_mercado_mensal_pct: { type: "number" },
          pedido_taxa_antecipada_intermediario: { type: "boolean" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateCreditoOficialMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "guia_oficial_mei_antigolpe",
      description:
        "Fluxo oficial 100% .gov.br anti-golpe para abrir, alterar, migrar MEI->ME ou baixar MEI (custo R$ 0,00 e guarda documental de 5 anos).",
      inputSchema: {
        type: "object",
        properties: {
          operacao: {
            type: "string",
            enum: ["abrir_mei", "alterar_mei", "migrar_mei_para_me", "baixar_mei"],
          },
          possui_empregado: { type: "boolean" },
          possui_dividas_das: { type: "boolean" },
          possui_inscricao_municipal_ou_estadual: { type: "boolean" },
          recebeu_cobranca_taxa_abertura_ou_baixa: { type: "boolean" },
          valor_taxa_cobrada_brl: { type: "number", minimum: 0 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateGuiaOperacaoMei(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_segregacao_pgdas",
      description:
        "Simula economia no DAS ao segregar monofásicos PIS/COFINS, ICMS-ST e ISS retido no PGDAS-D + estimativa retroativa de 5 anos.",
      inputSchema: {
        type: "object",
        properties: {
          anexo: {
            type: "string",
            enum: ["anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"],
          },
          rbt12_atual: { type: "number", minimum: 1, maximum: 4800000 },
          receita_tributacao_normal_mensal: { type: "number", minimum: 0 },
          receita_monofasico_pis_cofins_mensal: { type: "number", minimum: 0 },
          receita_icms_st_mensal: { type: "number", minimum: 0 },
          receita_monofasico_e_icms_st_mensal: { type: "number", minimum: 0 },
          receita_iss_retido_mensal: { type: "number", minimum: 0 },
          meses_retroativos_recuperacao: { type: "integer", minimum: 1, maximum: 60 },
          taxa_honorarios_recuperacao_pct: { type: "number", minimum: 0, maximum: 50 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateSegregacaoPgdas(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "comparar_simples_vs_presumido",
      description:
        "Compara Simples Nacional (Anexos I-V e Anexo IV com CPP/RAT fora do DAS) vs. Lucro Presumido (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          atividade: {
            type: "string",
            enum: [
              "comercio",
              "industria",
              "servicos_anexo_3",
              "servicos_anexo_4",
              "servicos_anexo_5_fator_r",
              "transporte_passageiros",
            ],
          },
          faturamento_mensal: { type: "number", exclusiveMinimum: 0, maximum: 6500000 },
          rbt12_atual: { type: "number", exclusiveMinimum: 0, maximum: 78000000 },
          folha_mensal_empregados: { type: "number", minimum: 0 },
          pro_labore_mensal: { type: "number", minimum: 0 },
          aliquota_iss_municipal_pct: { type: "number", minimum: 2, maximum: 5 },
          aliquota_icms_efetiva_pct: { type: "number", minimum: 0, maximum: 25 },
          aliquota_rat_pct: { type: "number", minimum: 0.5, maximum: 6 },
          custo_contabilidade_simples_mensal: { type: "number", minimum: 0 },
          custo_contabilidade_presumido_mensal: { type: "number", minimum: 0 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateSimplesVsPresumido(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "comparar_nanoempreendedor_mei_me",
      description:
        "Compara elegibilidade e renda líquida anual entre Nanoempreendedor (LC 214/2025), MEI e ME considerando INSS e IRPF 2027 (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          atividade: {
            type: "string",
            enum: ["servicos", "comercio", "motorista_entregador_app"],
          },
          receita_bruta_anual: { type: "number", exclusiveMinimum: 0, maximum: 4800000 },
          despesas_comprovadas_anuais: { type: "number", minimum: 0 },
          precisa_emitir_nf_pj_b2b: { type: "boolean" },
          profissao_regulamentada_ou_socio_pj: { type: "boolean" },
          plano_inss_autonomo: {
            type: "string",
            enum: ["simplificado_11", "normal_20", "nenhum"],
          },
          anexo_me: {
            type: "string",
            enum: ["anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"],
          },
          custo_contabilidade_me_mensal: { type: "number", minimum: 0 },
          dependentes_irpf: { type: "integer", minimum: 0, maximum: 20 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateNanoempreendedor(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "planejar_retirada_socios_me",
      description:
        "Planeja pró-labore, lucros isentos (com/sem DRE), trava de 10% (> R$ 50k/mês) e matriz EI vs. SLU vs. LTDA (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          atividade: {
            type: "string",
            enum: [
              "comercio",
              "industria",
              "servicos_anexo_3",
              "servicos_anexo_4",
              "servicos_anexo_5_fator_r",
              "transporte_passageiros",
            ],
          },
          faturamento_mensal: { type: "number", exclusiveMinimum: 0, maximum: 400000 },
          rbt12_atual: { type: "number", exclusiveMinimum: 0, maximum: 4800000 },
          despesas_operacionais_mensais: { type: "number", minimum: 0 },
          folha_mensal_empregados: { type: "number", minimum: 0 },
          pro_labore_total_mensal: { type: "number", minimum: 0 },
          quantidade_socios: { type: "integer", minimum: 1, maximum: 10 },
          participacao_socio_principal_pct: { type: "number", exclusiveMinimum: 0, maximum: 100 },
          possui_escrituracao_contabil: { type: "boolean" },
          periodicidade_distribuicao: {
            type: "string",
            enum: ["mensal", "trimestral", "semestral", "anual_unica"],
          },
          dependentes_socio_principal: { type: "integer", minimum: 0, maximum: 20 },
          outras_rendas_pf_anuais_socio_principal: { type: "number", minimum: 0 },
          migrando_do_mei: { type: "boolean" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateRetiradaSociosMe(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_parcelamento_dividas",
      description:
        "Simula multa/Selic de DAS, compara PGFN (Pequeno Valor/CAPAG) vs. Ordinário 60x e mede salto da exclusão do Simples (zero-PII).",
      inputSchema: {
        type: "object",
        properties: {
          porte: { type: "string", enum: ["mei", "me"] },
          valor_principal_das: { type: "number", exclusiveMinimum: 0, maximum: 10000000 },
          dias_atraso: { type: "integer", minimum: 1, maximum: 1825 },
          selic_anual_pct: { type: "number", minimum: 0, maximum: 50 },
          inscrito_divida_ativa_pgfn: { type: "boolean" },
          capacidade_pagamento_pgfn: {
            type: "string",
            enum: ["a_alta", "b_media", "c_baixa", "d_irrecuperavel"],
          },
          recebeu_termo_exclusao: { type: "boolean" },
          faturamento_mensal_atual: { type: "number", minimum: 0, maximum: 400000 },
          atividade_empresa: {
            type: "string",
            enum: [
              "comercio",
              "industria",
              "servicos_anexo_3",
              "servicos_anexo_4",
              "servicos_anexo_5_fator_r",
              "transporte_passageiros",
            ],
          },
          folha_mensal_total: { type: "number", minimum: 0 },
          aliquota_iss_ou_icms_pct: { type: "number", minimum: 0, maximum: 25 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateParcelamentoDividas(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_unit_economics_difal",
      description: "Compara margem líquida por canal (Pix, Maquininha, iFood, Shopee, ML, Amazon) + DIFAL ICMS e trava 80% MEI.",
      inputSchema: {
        type: "object",
        properties: {
          porte: { type: "string", enum: ["mei", "me"] },
          preco_venda_unitario: { type: "number", exclusiveMinimum: 0 },
          custo_mercadoria_nf_unitario: { type: "number", minimum: 0 },
          frete_compra_unitario: { type: "number", minimum: 0 },
          custo_embalagem_envio_unitario: { type: "number", minimum: 0 },
          volume_mensal_estimado: { type: "integer", minimum: 1 },
          margem_alvo_pct: { type: "number", minimum: 0, maximum: 80 },
          aliquota_das_me_pct: { type: "number", minimum: 0, maximum: 35 },
          uf_origem: { type: "string", minLength: 2, maxLength: 2 },
          uf_destino: { type: "string", minLength: 2, maxLength: 2 },
          mercadoria_importada_4pct: { type: "boolean" },
          base_difal_tipo: { type: "string", enum: ["base_simples", "base_dupla"] },
          incluir_fecp_destino: { type: "boolean" },
          aplicar_difal_no_cmv: { type: "boolean" },
          canais: { type: "array" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateUnitEconomicsDifal(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_rescisao_equipe_mei_me",
      description:
        "Calcula TRCT rescisório, picos de caixa em Férias/13º, comparativo MEI vs. ME (Anexo IV) e destrave do Fator R.",
      inputSchema: {
        type: "object",
        properties: {
          regime_empregador: {
            type: "string",
            enum: ["mei", "me_anexo_1_2_3_5", "me_anexo_4"],
          },
          salario_mensal_empregado: { type: "number", exclusiveMinimum: 0, maximum: 50000 },
          quantidade_empregados_equipe: { type: "integer", minimum: 1, maximum: 10 },
          aliquota_rat_anexo4_pct: { type: "number", minimum: 1, maximum: 3 },
          faturamento_mensal_empresa: { type: "number", minimum: 0, maximum: 400000 },
          pro_labore_mensal_socios: { type: "number", minimum: 0, maximum: 200000 },
          atividade_sujeita_fator_r: { type: "boolean" },
          tipo_desligamento: {
            type: "string",
            enum: [
              "sem_justa_causa",
              "pedido_demissao",
              "acordo_484a",
              "termino_experiencia",
              "rescisao_antecipada_experiencia_empregador",
            ],
          },
          meses_trabalhados_total: { type: "integer", minimum: 1, maximum: 360 },
          dias_trabalhados_no_mes_rescisao: { type: "integer", minimum: 0, maximum: 30 },
          meses_13_proporcional_ano: { type: "integer", minimum: 0, maximum: 12 },
          meses_ferias_proporcionais: { type: "integer", minimum: 0, maximum: 11 },
          possui_ferias_vencidas: { type: "boolean" },
          aviso_previo_indenizado: { type: "boolean" },
          dias_restantes_experiencia: { type: "integer", minimum: 0, maximum: 89 },
          saldo_fgts_informado: { type: ["number", "null"], minimum: 0, maximum: 500000 },
          dias_abono_pecuniario_ferias: { type: "integer", minimum: 0, maximum: 10 },
          fracionamento_ferias_periodos: { type: "integer", minimum: 1, maximum: 3 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateRescisaoEquipe(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "gerar_calendario_obrigacoes_ics",
      description:
        "Gera calendário anual de obrigações fiscais/trabalhistas (DAS, DEFIS, DET, NFS-e, IBS/CBS e FGTS) com arquivo .ics RFC 5545.",
      inputSchema: {
        type: "object",
        properties: {
          porte_perfil: {
            type: "string",
            enum: ["mei_geral", "mei_caminhoneiro", "me_simples"],
          },
          ano_calendario: { type: "integer", minimum: 2026, maximum: 2030 },
          possui_empregado: { type: "boolean" },
          atividade_comercio_icms: { type: "boolean" },
          atividade_servicos_iss: { type: "boolean" },
          optante_hibrido_ibs_cbs: { type: "boolean" },
          vende_para_governo: { type: "boolean" },
          sujeito_fator_r: { type: "boolean" },
          possui_perdao_lc238: { type: "boolean" },
          dias_antecedencia_alerta: { type: "integer", minimum: 0, maximum: 30 },
          incluir_alerta_vespera: { type: "boolean" },
          estrategia_nf_pf_2027: {
            type: "string",
            enum: ["nao_informada", "dasn_anual", "consolidada_mensal", "individual_por_operacao"],
          },
          dia_fechamento_nf_consolidada: { type: ["integer", "null"], minimum: 1, maximum: 28 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateCalendarioObrigacoes(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_capital_de_giro_split",
      description:
        "Simula ciclo financeiro (PME/PMR/PMP), NCG antes e após Split Payment (IBS/CBS LC 214/2025), projeção 3 meses e alerta ProCred 360.",
      inputSchema: {
        type: "object",
        properties: {
          regime_tributario: {
            type: "string",
            enum: ["mei_das_fixo", "me_simples_unificado", "me_simples_hibrido"],
          },
          fase_reforma: {
            type: "string",
            enum: ["vigente_2027_2028", "pleno_2033"],
          },
          faturamento_mensal: { type: "string" },
          margem_bruta_pct: { type: "string" },
          despesas_fixas_mensais: { type: "string" },
          aliquota_das_atual_pct: { type: "string" },
          pct_vendas_pix_avista: { type: "string" },
          pct_vendas_cartao_parcelado: { type: "string" },
          pct_vendas_boleto_prazo: { type: "string" },
          pme_dias: { type: "integer", minimum: 0, maximum: 360 },
          pmr_dias: { type: "integer", minimum: 0, maximum: 360 },
          pmp_dias: { type: "integer", minimum: 0, maximum: 360 },
          pct_insumos_com_credito: { type: "string" },
          prazo_compensacao_credito_dias: { type: "integer", minimum: 0, maximum: 60 },
          caixa_atual_disponivel: { type: "string" },
          aliquota_iva_personalizada_pct: { type: "string" },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateCapitalGiroSplit(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "auditar_resumo_xml_fiscal",
      description:
        "Audita resumo estruturado e zero-PII de XML NF-e, NFC-e ou NFS-e Padrão Nacional 2027 (CRT, CSOSN x CFOP, cTribNac/NBS, monofásicos/ST e IBS/CBS).",
      inputSchema: {
        type: "object",
        properties: {
          tipo_documento: {
            type: "string",
            enum: ["nfe", "nfce", "nfse_nacional"],
          },
          regime_emitente: {
            type: "string",
            enum: [
              "mei_das_fixo",
              "me_simples_unificado",
              "me_simples_hibrido",
              "regime_normal",
            ],
          },
          tipo_destinatario: {
            type: "string",
            enum: ["pf_consumidor", "pj_b2b", "orgao_publico", "exterior"],
          },
          ano_competencia: { type: "integer", minimum: 2025, maximum: 2033 },
          crt_informado: { type: ["integer", "null"], minimum: 1, maximum: 4 },
          op_simp_nac: { type: ["integer", "null"], minimum: 1, maximum: 3 },
          valor_total_documento: { type: ["string", "null"] },
          c_trib_nac: { type: ["string", "null"] },
          nbs: { type: ["string", "null"] },
          iss_retido: { type: "boolean" },
          exportacao_servico: { type: "boolean" },
          possui_bloco_ibs_cbs: { type: "boolean" },
          cst_ibs_cbs: { type: ["string", "null"] },
          cclass_trib: { type: ["string", "null"] },
          itens: {
            type: "array",
            maxItems: 50,
            items: {
              type: "object",
              properties: {
                numero_item: { type: "integer", minimum: 1, maximum: 990 },
                ncm: { type: "string" },
                cfop: { type: "string" },
                csosn: { type: ["string", "null"] },
                cst_icms: { type: ["string", "null"] },
                cst_pis_cofins: { type: ["string", "null"] },
                valor_item: { type: "string" },
                possui_icms_st: { type: "boolean" },
                possui_grupo_ibs_cbs: { type: "boolean" },
              },
              additionalProperties: false,
            },
          },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateValidadorXml(args, paramsPayload, args?.data_referencia ?? null);
      },
    },
    {
      name: "diagnostico_completo_mei_me",
      description:
        "Orquestrador Raio-X Completo MEI/ME Zero-PII: executa até 14 motores e entrega Score 0-100, Top 3 Riscos Urgentes, Top 3 Economias em R$ e deep-links #s=.",
      inputSchema: {
        type: "object",
        properties: {
          enquadramento: {
            type: "string",
            enum: ["mei_geral", "mei_caminhoneiro", "me_simples"],
          },
          atividade_principal: {
            type: "string",
            enum: [
              "comercio",
              "industria",
              "servicos_anexo_3",
              "servicos_anexo_4",
              "servicos_anexo_5_fator_r",
              "transporte_passageiros",
              "transporte_cargas",
            ],
          },
          consulta_cnae_ou_ocupacao: { type: "string", maxLength: 120 },
          faturamento_12m: { type: "string" },
          meses_atividade_no_ano: { type: "integer", minimum: 1, maximum: 12 },
          meses_decorridos: { type: "integer", minimum: 1, maximum: 12 },
          ano_abertura: { type: "boolean" },
          compras_mercadorias_ano: { type: "string" },
          despesas_operacionais_anuais: { type: "string" },
          quantidade_empregados: { type: "integer", minimum: 0, maximum: 50 },
          folha_empregados_mensal: { type: "string" },
          pro_labore_mensal: { type: "string" },
          possui_escrituracao_contabil: { type: "boolean" },
          pct_vendas_b2b: { type: "string" },
          pct_receita_st_monofasico_ou_iss_retido: { type: "string" },
          possui_emprego_clt: { type: "boolean" },
          salario_bruto_clt_mensal: { type: "string" },
          demitido_sem_justa_causa_ou_pedindo_seguro: { type: "boolean" },
          recebe_bolsa_familia: { type: "boolean" },
          socio_outra_empresa_ou_servidor_federal: { type: "boolean" },
          meses_das_atrasados_ou_perdoados_lc238: { type: "integer", minimum: 0, maximum: 120 },
          valor_divida_das_atraso: { type: "string" },
          recebeu_termo_exclusao: { type: "boolean" },
          exporta_servicos: { type: "boolean" },
          vende_para_governo: { type: "boolean" },
          contribuicoes_inss_em_dia_total: { type: "integer", minimum: 0, maximum: 600 },
          meses_sem_contribuir_recentes: { type: "integer", minimum: 0, maximum: 120 },
          dependentes_irpf: { type: "integer", minimum: 0, maximum: 20 },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        return evaluateRaioX(args, paramsPayload, catalog, args?.data_referencia ?? null);
      },
    },
    {
      name: "simular_importacao_produtos",
      description:
        "Simula importação de produtos (Importa Fácil/RTS até US$ 3k vs. DUIMP formal, NCM offline, Radar Siscomex, trava MEI 80% e comparativo em 5 regimes).",
      inputSchema: {
        type: "object",
        properties: {
          regime_tributario: {
            type: "string",
            enum: [
              "mei",
              "me_simples_unificado",
              "me_simples_hibrido",
              "lucro_presumido",
              "lucro_real",
            ],
          },
          modalidade: {
            type: "string",
            enum: ["auto", "rts_importa_facil", "formal_duimp"],
          },
          via_transporte: {
            type: "string",
            enum: ["aereo", "maritimo", "courier_expresso", "postal_correios", "rodoviario"],
          },
          moeda: { type: "string", enum: ["USD", "EUR", "CNY", "GBP"] },
          cotacao_cambio: { type: "string" },
          cotacao_usd_referencia: { type: ["string", "null"] },
          valor_fob_moeda: { type: "string" },
          frete_internacional_moeda: { type: "string" },
          seguro_internacional_moeda: { type: "string" },
          quantidade_unidades: { type: "integer", minimum: 1, maximum: 10000000 },
          uf_destino: { type: "string" },
          incluir_fecp_destino: { type: "boolean" },
          ncm_consulta: { type: "string", maxLength: 120 },
          aliquota_ii_pct: { type: ["string", "null"] },
          aliquota_ipi_pct: { type: ["string", "null"] },
          aliquota_pis_importacao_pct: { type: ["string", "null"] },
          aliquota_cofins_importacao_pct: { type: ["string", "null"] },
          aliquota_cofins_adicional_pct: { type: ["string", "null"] },
          quantidade_adicoes_duimp: { type: "integer", minimum: 1, maximum: 200 },
          despesas_aduaneiras_brl: { type: "string" },
          honorarios_despachante_frete_interno_brl: { type: "string" },
          iof_cambio_pct: { type: "string" },
          spread_cambio_pct: { type: "string" },
          fase_reforma: {
            type: "string",
            enum: ["atual_vigente", "transicao_2027", "pleno_2033"],
          },
          faturamento_anual_mei_estimado: { type: ["string", "null"] },
          compras_ano_ja_realizadas_brl: { type: "string" },
          operacoes_semestre_estimadas: { type: "integer", minimum: 1, maximum: 100 },
          destinacao: {
            type: "string",
            enum: ["revenda", "insumo_industrializacao", "uso_consumo_ativo"],
          },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        const ncmCatalog = await loadNcmCatalog(getAssetPrefix());
        return evaluateImportacaoProdutos(
          args,
          paramsPayload,
          ncmCatalog,
          args?.data_referencia ?? null,
        );
      },
    },
    {
      name: "simular_exportacao_produtos",
      description:
        "Simula exportação de produtos (Exporta Fácil até US$ 50k FOB vs. DU-E formal, imunidades constitucionais, IOF 0%, Reintegra, Drawback e comparativo em 5 regimes).",
      inputSchema: {
        type: "object",
        properties: {
          regime_tributario: {
            type: "string",
            enum: [
              "mei",
              "me_simples_unificado",
              "me_simples_hibrido",
              "lucro_presumido",
              "lucro_real",
            ],
          },
          atividade: {
            type: "string",
            enum: ["comercio_anexo_1", "industria_anexo_2"],
          },
          modalidade: {
            type: "string",
            enum: ["auto", "exporta_facil", "formal_due"],
          },
          via_transporte: {
            type: "string",
            enum: ["aereo", "maritimo", "courier_expresso", "postal_correios", "rodoviario"],
          },
          moeda: { type: "string", enum: ["USD", "EUR", "GBP", "CNY"] },
          cotacao_cambio: { type: "string" },
          cotacao_usd_referencia: { type: ["string", "null"] },
          valor_fob_moeda: { type: "string" },
          quantidade_unidades: { type: "integer", minimum: 1, maximum: 10000000 },
          uf_origem: { type: "string" },
          ncm_consulta: { type: "string", maxLength: 120 },
          custo_mercadoria_insumos_brl: { type: "string" },
          despesas_exportacao_logistica_brl: { type: "string" },
          spread_cambio_pct: { type: "string" },
          tarifa_fechamento_cambio_brl: { type: "string" },
          operacoes_ano_estimadas: { type: "integer", minimum: 1, maximum: 365 },
          faturamento_mercado_interno_12m: { type: "string" },
          rbt12_exportacao_atual: { type: ["string", "null"] },
          possui_insumos_importados: { type: "boolean" },
          custo_insumos_importados_brl: { type: "string" },
          aliquota_credito_insumos_pct: { type: ["string", "null"] },
          fase_reforma: {
            type: "string",
            enum: ["atual_vigente", "transicao_2027", "pleno_2033"],
          },
          data_referencia: { type: "string" },
        },
        additionalProperties: false,
      },
      execute: async (args) => {
        assertZeroPii(args);
        const ncmCatalog = await loadNcmCatalog(getAssetPrefix());
        return evaluateExportacaoProdutos(
          args,
          paramsPayload,
          ncmCatalog,
          args?.data_referencia ?? null,
        );
      },
    },
  ];

  const res = await registerWebMcpToolsBatchAsync(tools, {
    modelContext: mc,
    wrapExecute: false,
  });
  return res.supported;
}
