import { DEFAULT_CANAIS_VENDA } from "../engine/core.js";
import { esc } from "./dom.js";
import { appState } from "./state.js";

export function readToolInput(toolId, hooks = {}) {
  if (toolId === "cnae") {
    return {
      consulta: document.getElementById("cnae-consulta").value || "eletricista",
      limite_resultados: Number(document.getElementById("cnae-limite").value || 10),
    };
  }
  if (toolId === "desenquadramento") {
    return {
      categoria: document.getElementById("desenq-categoria").value,
      faturamento_acumulado_ano: document.getElementById("desenq-faturamento").value || "0",
      compras_mercadorias_ano: document.getElementById("desenq-compras").value || "0",
      meses_atividade_no_ano: Number(document.getElementById("desenq-meses-ativo").value || 12),
      meses_decorridos: Number(document.getElementById("desenq-meses-dec").value || 12),
      despesas_operacionais_anuais: document.getElementById("desenq-despesas").value || "0",
      anexo_me_destino: document.getElementById("desenq-anexo").value,
      custo_contabilidade_mensal_me: document.getElementById("desenq-contab").value || "350",
      ano_abertura: document.getElementById("desenq-abertura").checked,
      fator_r_atingivel: document.getElementById("desenq-fator-r").checked,
    };
  }
  if (toolId === "perdao") {
    return {
      situacao_atual_cnpj: document.getElementById("perdao-situacao").value,
      era_mei_no_vencimento: document.getElementById("perdao-era-mei").checked,
      valor_divida_inss_ate_corte: document.getElementById("perdao-inss").value || "0",
      meses_em_atraso_ate_corte: Number(document.getElementById("perdao-meses").value || 0),
      possui_icms_no_das: document.getElementById("perdao-icms").checked,
      possui_iss_no_das: document.getElementById("perdao-iss").checked,
      valor_divida_apos_corte: document.getElementById("perdao-pos").value || "0",
      possui_meses_nao_apurados_pgmei: document.getElementById("perdao-nao-apurado").checked,
      possui_dasn_pendente: document.getElementById("perdao-dasn").checked,
      possui_acao_judicial_divida: document.getElementById("perdao-judicial").checked,
      possui_parcelamento_ativo: document.getElementById("perdao-parcelamento").checked,
      cobranca_suspeita: document.getElementById("perdao-golpe").value,
    };
  }
  if (toolId === "funcionario") {
    const pisoRaw = document.getElementById("func-piso").value.trim();
    return {
      quantidade_empregados: Number(document.getElementById("func-qtd").value || 1),
      salario_base_por_empregado: document.getElementById("func-salario").value || "1743",
      piso_salarial_categoria: pisoRaw !== "" ? pisoRaw : null,
      vale_transporte_mensal_por_empregado: document.getElementById("func-vt").value || "0",
      outros_beneficios_mensais_por_empregado:
        document.getElementById("func-beneficios").value || "0",
      faturamento_mensal_estimado: document.getElementById("func-fat").value || "0",
      incluir_provisao_rescisoria_40_fgts: document.getElementById("func-prov40").checked,
    };
  }
  if (toolId === "preco-nfse") {
    return {
      categoria_mei: document.getElementById("preco-cat").value,
      tipo_operacao: document.getElementById("preco-op").value,
      tipo_cliente: document.getElementById("preco-cliente").value,
      custo_direto_unitario: document.getElementById("preco-custo").value || "0",
      custo_fixo_mensal_outros: document.getElementById("preco-fixos").value || "0",
      volume_mensal_estimado: Number(document.getElementById("preco-volume").value || 1),
      taxa_meio_pagamento_pct: document.getElementById("preco-taxa-pgto").value || "0",
      taxa_marketplace_pct: document.getElementById("preco-taxa-mkt").value || "0",
      margem_lucro_desejada_pct: document.getElementById("preco-margem").value || "0",
      meses_atraso_dasn: Number(document.getElementById("preco-atraso-dasn").value || 0),
      cliente_pf_solicitou_nf: document.getElementById("preco-pf-pediu").checked,
      cliente_pj_regime_regular_ibs_cbs: document.getElementById("preco-ibs-cbs").checked,
      volume_vendas_pf: document.getElementById("preco-volume-pf").value || "nao_informado",
    };
  }
  if (toolId === "compras-publicas") {
    return {
      porte_empresa: document.getElementById("gov-porte").value,
      objeto: document.getElementById("gov-objeto").value,
      modalidade: document.getElementById("gov-modalidade").value,
      valor_estimado_item_ou_contrato: document.getElementById("gov-valor").value || "1",
      faturamento_acumulado_ano: document.getElementById("gov-acumulado").value || "0",
      meses_atividade_no_ano: Number(document.getElementById("gov-meses").value || 12),
      custo_execucao_estimado: document.getElementById("gov-custo").value || "0",
      objeto_divisivel_bens: document.getElementById("gov-divisivel").checked,
    };
  }
  if (toolId === "irpf-mei") {
    return {
      atividade: document.getElementById("irpf-atividade").value,
      receita_bruta_anual: document.getElementById("irpf-receita").value || "0",
      despesas_comprovadas_anuais: document.getElementById("irpf-despesas").value || "0",
      possui_escrituracao_contabil: document.getElementById("irpf-escrituracao").checked,
      outros_rendimentos_tributaveis_anuais:
        document.getElementById("irpf-outros-trib").value || "0",
      contribuicao_previdenciaria_anual: document.getElementById("irpf-inss").value || "0",
      dependentes: Number(document.getElementById("irpf-deps").value || 0),
      outras_deducoes_legais_anuais: document.getElementById("irpf-outras-ded").value || "0",
      custo_anual_contador_escrituracao: document.getElementById("irpf-custo-contab").value || "0",
    };
  }
  if (toolId === "fator-r") {
    const rbt12Raw = document.getElementById("fatorr-rbt12").value.trim();
    const fs12Raw = document.getElementById("fatorr-fs12").value.trim();
    const proLabBaseRaw = document.getElementById("fatorr-prolabore-base").value.trim();
    return {
      faturamento_mensal: document.getElementById("fatorr-fat").value || "15000",
      rbt12_atual: rbt12Raw !== "" ? rbt12Raw : null,
      folha_12m_atual: fs12Raw !== "" ? fs12Raw : null,
      folha_empregados_mensal: document.getElementById("fatorr-emp").value || "0",
      pro_labore_atual_mensal: proLabBaseRaw !== "" ? proLabBaseRaw : null,
      dependentes_irpf: Number(document.getElementById("fatorr-deps").value || 0),
    };
  }
  if (toolId === "previdencia-mei") {
    return {
      tipo_mei: document.getElementById("prev-tipo-mei").value,
      sexo: document.getElementById("prev-sexo").value,
      idade_atual: Number(document.getElementById("prev-idade").value || 35),
      filiado_antes_ec103_2019: document.getElementById("prev-antes-2019").checked,
      contribuicoes_em_dia_total: Number(document.getElementById("prev-contrib").value || 0),
      meses_sem_contribuir_recentes: Number(document.getElementById("prev-sem-contrib").value || 0),
      meses_das_atrasados_ou_perdoados_lc238: Number(
        document.getElementById("prev-atrasados-lc238").value || 0,
      ),
      meses_a_complementar_gps_1910: Number(document.getElementById("prev-meses-gps").value || 0),
      possui_outra_contribuicao_inss: document.getElementById("prev-outra-contrib").checked,
      salario_contribuicao_externo_mensal: document.getElementById("prev-sal-ext").value || "0",
    };
  }
  if (toolId === "reforma-tributaria") {
    const rbt12RefRaw = document.getElementById("reforma-rbt12").value.trim();
    const ivaRefRaw = document.getElementById("reforma-iva").value.trim();
    return {
      anexo: document.getElementById("reforma-anexo").value,
      faturamento_mensal: document.getElementById("reforma-fat").value || "30000",
      rbt12_atual: rbt12RefRaw !== "" ? rbt12RefRaw : null,
      percentual_vendas_b2b: document.getElementById("reforma-b2b").value || "0",
      percentual_insumos_com_credito: document.getElementById("reforma-insumos").value || "0",
      fase_reforma: document.getElementById("reforma-fase").value,
      aliquota_iva_personalizada_pct: ivaRefRaw !== "" ? ivaRefRaw : null,
      custo_contabilidade_extra_hibrido_mensal:
        document.getElementById("reforma-contab-extra").value || "0",
    };
  }
  if (toolId === "exportacao-servicos") {
    const rbt12ExpRaw = document.getElementById("exp-rbt12").value.trim();
    const proLabExpRaw = document.getElementById("exp-prolabore").value.trim();
    return {
      porte: document.getElementById("exp-porte").value,
      ocupacao_consulta: document.getElementById("exp-ocupacao").value || "",
      moeda: document.getElementById("exp-moeda").value,
      valor_mensal_moeda_estrangeira: document.getElementById("exp-valor").value || "3000",
      cotacao_cambio: document.getElementById("exp-cotacao").value || "5.80",
      spread_cambio_pct: document.getElementById("exp-spread").value || "0",
      tarifa_fixa_remessa_brl: document.getElementById("exp-tarifa").value || "0",
      iof_cambio_pct: document.getElementById("exp-iof").value || "0",
      resultado_verificado_no_exterior: document.getElementById("exp-resultado-ext").checked,
      rbt12_atual: rbt12ExpRaw !== "" ? rbt12ExpRaw : null,
      pro_labore_mensal: proLabExpRaw !== "" ? proLabExpRaw : null,
      custo_contabilidade_mensal: document.getElementById("exp-contab").value || "0",
    };
  }
  if (toolId === "conflitos-mei") {
    return {
      possui_emprego_clt: document.getElementById("conf-clt").checked,
      salario_bruto_clt_mensal: document.getElementById("conf-salario-clt").value || "0",
      tipo_mei: document.getElementById("conf-tipo-mei").value,
      demitido_sem_justa_causa_ou_pedindo_seguro:
        document.getElementById("conf-seguro-desemprego").checked,
      mei_teve_faturamento_recente: document.getElementById("conf-mei-faturou").checked,
      recebe_bolsa_familia: document.getElementById("conf-bolsa-familia").checked,
      pessoas_na_familia: Number(document.getElementById("conf-pessoas").value || 3),
      renda_familiar_outras_fontes_mensal:
        document.getElementById("conf-renda-outras").value || "0",
      lucro_mensal_mei_estimado: document.getElementById("conf-lucro-mei").value || "0",
      socio_titular_outra_empresa: document.getElementById("conf-socio").checked,
      possui_filial: document.getElementById("conf-filial").checked,
      servidor_publico_federal: document.getElementById("conf-serv-federal").checked,
      servidor_estadual_ou_municipal: document.getElementById("conf-serv-local").checked,
      recebe_beneficio_inss_incapacidade_ou_bpc:
        document.getElementById("conf-inss-incap").checked,
      pensionista_ou_aposentado_idade: document.getElementById("conf-apos-pens").checked,
    };
  }
  if (toolId === "credito-mei") {
    const selicCredRaw = document.getElementById("cred-selic").value.trim();
    const mercadoCredRaw = document.getElementById("cred-mercado").value.trim();
    return {
      porte: document.getElementById("cred-porte").value,
      faturamento_anual_declarado: document.getElementById("cred-faturamento").value || "80000",
      valor_desejado: document.getElementById("cred-valor").value || "20000",
      prazo_meses: Number(document.getElementById("cred-prazo").value || 36),
      carencia_meses: Number(document.getElementById("cred-carencia").value || 3),
      sistema: document.getElementById("cred-sistema").value,
      lideranca_feminina_ou_selo_mulher: document.getElementById("cred-mulher").checked,
      saldo_devedor_pronampe_ativo: document.getElementById("cred-saldo-pronampe").value || "0",
      taxa_selic_anual_pct: selicCredRaw !== "" ? selicCredRaw : null,
      taxa_mercado_mensal_pct: mercadoCredRaw !== "" ? mercadoCredRaw : null,
      pedido_taxa_antecipada_intermediario: document.getElementById("cred-golpe").checked,
    };
  }
  if (toolId === "livro-caixa") {
    if (hooks?.readLivroCaixaInput) {
      return hooks.readLivroCaixaInput();
    }
    const anoEl = document.getElementById("lc-ano");
    const catEl = document.getElementById("lc-categoria");
    const estEl = document.getElementById("lc-estrategia-nf-pf");
    return {
      ...(appState.livroCaixaState || {
        ano: 2027,
        categoria_mei: "servicos",
        estrategia_nf_pf_2027: "nao_informada",
        meses: [],
      }),
      ano: Number(anoEl?.value || appState.livroCaixaState?.ano || 2027),
      categoria_mei: catEl?.value || appState.livroCaixaState?.categoria_mei || "servicos",
      estrategia_nf_pf_2027:
        estEl?.value || appState.livroCaixaState?.estrategia_nf_pf_2027 || "nao_informada",
    };
  }
  if (toolId === "guia-mei") {
    return {
      operacao: document.getElementById("guia-operacao").value,
      possui_empregado: document.getElementById("guia-empregado").checked,
      possui_dividas_das: document.getElementById("guia-dividas").checked,
      possui_inscricao_municipal_ou_estadual: document.getElementById("guia-inscricao").checked,
      recebeu_cobranca_taxa_abertura_ou_baixa: document.getElementById("guia-cobranca-taxa").checked,
      valor_taxa_cobrada_brl: document.getElementById("guia-valor-taxa").value || "0",
    };
  }
  if (toolId === "segregacao-pgdas") {
    const rbt12SegRaw = document.getElementById("seg-rbt12").value.trim();
    return {
      anexo: document.getElementById("seg-anexo").value,
      rbt12_atual: rbt12SegRaw !== "" ? rbt12SegRaw : null,
      receita_tributacao_normal_mensal: document.getElementById("seg-normal").value || "0",
      receita_monofasico_pis_cofins_mensal: document.getElementById("seg-monofasico").value || "0",
      receita_icms_st_mensal: document.getElementById("seg-icms-st").value || "0",
      receita_monofasico_e_icms_st_mensal: document.getElementById("seg-monofasico-st").value || "0",
      receita_iss_retido_mensal: document.getElementById("seg-iss-retido").value || "0",
      meses_retroativos_recuperacao: Number(document.getElementById("seg-meses-ret").value || 60),
      taxa_honorarios_recuperacao_pct: document.getElementById("seg-honorarios").value || "0",
    };
  }
  if (toolId === "simples-vs-presumido") {
    const rbt12SpRaw = document.getElementById("sp-rbt12").value.trim();
    return {
      atividade: document.getElementById("sp-atividade").value,
      faturamento_mensal: document.getElementById("sp-fat").value || "30000",
      rbt12_atual: rbt12SpRaw !== "" ? rbt12SpRaw : null,
      folha_mensal_empregados: document.getElementById("sp-folha-emp").value || "0",
      pro_labore_mensal: document.getElementById("sp-pro-labore").value || "0",
      aliquota_iss_municipal_pct: document.getElementById("sp-iss").value || "5.00",
      aliquota_icms_efetiva_pct: document.getElementById("sp-icms").value || "4.00",
      aliquota_rat_pct: document.getElementById("sp-rat").value || "2.00",
      custo_contabilidade_simples_mensal: document.getElementById("sp-contab-sn").value || "0",
      custo_contabilidade_presumido_mensal: document.getElementById("sp-contab-lp").value || "0",
    };
  }
  if (toolId === "nanoempreendedor") {
    return {
      atividade: document.getElementById("nano-atividade").value,
      receita_bruta_anual: document.getElementById("nano-receita").value || "42000",
      despesas_comprovadas_anuais: document.getElementById("nano-despesas").value || "0",
      precisa_emitir_nf_pj_b2b: Boolean(document.getElementById("nano-b2b").checked),
      profissao_regulamentada_ou_socio_pj: Boolean(document.getElementById("nano-reg").checked),
      plano_inss_autonomo: document.getElementById("nano-inss-plano").value,
      anexo_me: document.getElementById("nano-anexo-me").value,
      custo_contabilidade_me_mensal: document.getElementById("nano-contab-me").value || "0",
      dependentes_irpf: Number(document.getElementById("nano-deps").value || 0),
    };
  }
  if (toolId === "retirada-socios-me") {
    const rbt12RetRaw = document.getElementById("ret-rbt12").value.trim();
    const plRetRaw = document.getElementById("ret-pro-labore").value.trim();
    const cotaRetRaw = document.getElementById("ret-cota-principal").value.trim();
    return {
      atividade: document.getElementById("ret-atividade").value,
      faturamento_mensal: document.getElementById("ret-fat").value || "35000",
      rbt12_atual: rbt12RetRaw !== "" ? rbt12RetRaw : null,
      despesas_operacionais_mensais: document.getElementById("ret-desp").value || "0",
      folha_mensal_empregados: document.getElementById("ret-folha-emp").value || "0",
      pro_labore_total_mensal: plRetRaw !== "" ? plRetRaw : null,
      quantidade_socios: Number(document.getElementById("ret-socios").value || 1),
      participacao_socio_principal_pct: cotaRetRaw !== "" ? cotaRetRaw : null,
      possui_escrituracao_contabil: Boolean(document.getElementById("ret-contab").checked),
      periodicidade_distribuicao: document.getElementById("ret-periodicidade").value,
      dependentes_socio_principal: Number(document.getElementById("ret-deps").value || 0),
      outras_rendas_pf_anuais_socio_principal:
        document.getElementById("ret-outras-rendas").value || "0",
      migrando_do_mei: Boolean(document.getElementById("ret-migrando-mei").checked),
    };
  }
  if (toolId === "parcelamento-dividas") {
    const selicParcRaw = document.getElementById("parc-selic").value.trim();
    return {
      porte: document.getElementById("parc-porte").value,
      valor_principal_das: document.getElementById("parc-principal").value || "18000",
      dias_atraso: Number(document.getElementById("parc-dias-atraso").value || 180),
      selic_anual_pct: selicParcRaw !== "" ? selicParcRaw : null,
      inscrito_divida_ativa_pgfn: Boolean(document.getElementById("parc-pgfn").checked),
      capacidade_pagamento_pgfn: document.getElementById("parc-capag").value,
      recebeu_termo_exclusao: Boolean(document.getElementById("parc-exclusao").checked),
      faturamento_mensal_atual: document.getElementById("parc-faturamento").value || "0",
      atividade_empresa: document.getElementById("parc-atividade").value,
      folha_mensal_total: document.getElementById("parc-folha").value || "0",
      aliquota_iss_ou_icms_pct: document.getElementById("parc-aliquota-local").value || "5.00",
    };
  }
  if (toolId === "unit-economics-difal") {
    const customCanais = readUeCanaisFromDom();
    return {
      porte: document.getElementById("ue-porte").value,
      preco_venda_unitario: document.getElementById("ue-preco").value || "100",
      custo_mercadoria_nf_unitario: document.getElementById("ue-custo-nf").value || "50",
      frete_compra_unitario: document.getElementById("ue-frete-compra").value || "0",
      custo_embalagem_envio_unitario: document.getElementById("ue-embalagem").value || "0",
      volume_mensal_estimado: Number(document.getElementById("ue-volume").value || 100),
      margem_alvo_pct: document.getElementById("ue-margem-alvo").value || "20",
      aliquota_das_me_pct: document.getElementById("ue-das-me").value || "6",
      uf_origem: document.getElementById("ue-uf-origem").value,
      uf_destino: document.getElementById("ue-uf-destino").value,
      mercadoria_importada_4pct: Boolean(document.getElementById("ue-importada").checked),
      base_difal_tipo: document.getElementById("ue-base-difal").value,
      incluir_fecp_destino: Boolean(document.getElementById("ue-fecp").checked),
      aplicar_difal_no_cmv: Boolean(document.getElementById("ue-aplicar-difal").checked),
      canais: customCanais,
    };
  }
  if (toolId === "rescisao-equipe") {
    const reSaldoFgtsRaw = document.getElementById("re-saldo-fgts").value.trim();
    return {
      regime_empregador: document.getElementById("re-regime").value,
      salario_mensal_empregado: document.getElementById("re-salario").value || "2200",
      quantidade_empregados_equipe: Number(document.getElementById("re-qtd").value || 1),
      aliquota_rat_anexo4_pct: document.getElementById("re-rat").value || "2.00",
      faturamento_mensal_empresa: document.getElementById("re-faturamento").value || "0",
      pro_labore_mensal_socios: document.getElementById("re-pro-labore").value || "0",
      atividade_sujeita_fator_r: Boolean(document.getElementById("re-fator-r").checked),
      tipo_desligamento: document.getElementById("re-tipo-deslig").value,
      meses_trabalhados_total: Number(document.getElementById("re-meses-total").value || 1),
      dias_trabalhados_no_mes_rescisao: Number(document.getElementById("re-dias-mes").value || 0),
      meses_13_proporcional_ano: Number(document.getElementById("re-meses-13").value || 0),
      meses_ferias_proporcionais: Number(document.getElementById("re-meses-ferias").value || 0),
      possui_ferias_vencidas: Boolean(document.getElementById("re-ferias-venc").checked),
      aviso_previo_indenizado: Boolean(document.getElementById("re-aviso-ind").checked),
      dias_restantes_experiencia: Number(document.getElementById("re-dias-exp").value || 0),
      saldo_fgts_informado: reSaldoFgtsRaw !== "" ? reSaldoFgtsRaw : null,
      dias_abono_pecuniario_ferias: Number(document.getElementById("re-abono-dias").value || 0),
      fracionamento_ferias_periodos: Number(document.getElementById("re-fracionamento").value || 1),
    };
  }
  if (toolId === "calendario-obrigacoes") {
    const calDiaRaw = document.getElementById("cal-dia-nf-consolidada")?.value.trim() ?? "";
    const calDiaNum = calDiaRaw !== "" ? Number(calDiaRaw) : null;
    return {
      porte_perfil: document.getElementById("cal-porte").value,
      ano_calendario: Number(document.getElementById("cal-ano").value || 2027),
      possui_empregado: Boolean(document.getElementById("cal-empregado").checked),
      atividade_comercio_icms: Boolean(document.getElementById("cal-comercio").checked),
      atividade_servicos_iss: Boolean(document.getElementById("cal-servicos").checked),
      optante_hibrido_ibs_cbs: Boolean(document.getElementById("cal-ibs-cbs").checked),
      vende_para_governo: Boolean(document.getElementById("cal-governo").checked),
      sujeito_fator_r: Boolean(document.getElementById("cal-fator-r").checked),
      possui_perdao_lc238: Boolean(document.getElementById("cal-perdao-lc238").checked),
      dias_antecedencia_alerta: Number(document.getElementById("cal-antecedencia").value || 0),
      incluir_alerta_vespera: Boolean(document.getElementById("cal-vespera").checked),
      estrategia_nf_pf_2027: document.getElementById("cal-estrategia-nf-pf")?.value || "nao_informada",
      dia_fechamento_nf_consolidada:
        calDiaRaw === "" ? null : Number.isFinite(calDiaNum) ? calDiaNum : calDiaRaw,
    };
  }
  if (toolId === "capital-de-giro-split") {
    const cgIvaRaw = document.getElementById("cg-iva-custom").value.trim();
    return {
      regime_tributario: document.getElementById("cg-regime").value,
      fase_reforma: document.getElementById("cg-fase").value,
      faturamento_mensal: document.getElementById("cg-faturamento").value || "40000",
      margem_bruta_pct: document.getElementById("cg-margem").value || "45",
      despesas_fixas_mensais: document.getElementById("cg-despesas").value || "8000",
      aliquota_das_atual_pct: document.getElementById("cg-das-pct").value || "6.00",
      pct_vendas_pix_avista: document.getElementById("cg-pix").value || "0",
      pct_vendas_cartao_parcelado: document.getElementById("cg-cartao").value || "0",
      pct_vendas_boleto_prazo: document.getElementById("cg-boleto").value || "0",
      pme_dias: Number(document.getElementById("cg-pme").value || 0),
      pmr_dias: Number(document.getElementById("cg-pmr").value || 0),
      pmp_dias: Number(document.getElementById("cg-pmp").value || 0),
      pct_insumos_com_credito: document.getElementById("cg-insumos").value || "0",
      prazo_compensacao_credito_dias: Number(document.getElementById("cg-prazo-cred").value || 0),
      caixa_atual_disponivel: document.getElementById("cg-caixa").value || "0",
      aliquota_iva_personalizada_pct: cgIvaRaw !== "" ? cgIvaRaw : null,
    };
  }
  if (toolId === "importacao-produtos") {
    const optNum = (id) => {
      const raw = document.getElementById(id)?.value.trim() ?? "";
      return raw !== "" ? raw : null;
    };
    const intOr = (id, fb) => {
      const raw = document.getElementById(id)?.value ?? "";
      return raw === "" ? fb : Number(raw);
    };
    return {
      regime_tributario: document.getElementById("imp-regime").value || "me_simples_unificado",
      modalidade: document.getElementById("imp-modalidade").value || "auto",
      via_transporte: document.getElementById("imp-via").value || "aereo",
      moeda: document.getElementById("imp-moeda").value || "USD",
      cotacao_cambio: document.getElementById("imp-cotacao").value || "5.80",
      cotacao_usd_referencia: optNum("imp-cotacao-usd"),
      valor_fob_moeda: document.getElementById("imp-fob").value || "2000.00",
      frete_internacional_moeda: document.getElementById("imp-frete").value || "300.00",
      seguro_internacional_moeda: document.getElementById("imp-seguro").value || "20.00",
      quantidade_unidades: intOr("imp-qtd", 100),
      uf_destino: document.getElementById("imp-uf").value || "SP",
      incluir_fecp_destino: Boolean(document.getElementById("imp-fecp").checked),
      ncm_consulta: document.getElementById("imp-ncm").value.trim(),
      aliquota_ii_pct: optNum("imp-ii"),
      aliquota_ipi_pct: optNum("imp-ipi"),
      aliquota_pis_importacao_pct: optNum("imp-pis"),
      aliquota_cofins_importacao_pct: optNum("imp-cofins"),
      aliquota_cofins_adicional_pct: optNum("imp-cofins-adic"),
      quantidade_adicoes_duimp: intOr("imp-adicoes", 1),
      despesas_aduaneiras_brl: document.getElementById("imp-despesas").value || "0.00",
      honorarios_despachante_frete_interno_brl:
        document.getElementById("imp-honorarios").value || "0.00",
      iof_cambio_pct: document.getElementById("imp-iof").value || "0.38",
      spread_cambio_pct: document.getElementById("imp-spread").value || "1.50",
      fase_reforma: document.getElementById("imp-fase").value || "atual_vigente",
      faturamento_anual_mei_estimado: optNum("imp-fat-mei"),
      compras_ano_ja_realizadas_brl: document.getElementById("imp-compras-mei").value || "0.00",
      operacoes_semestre_estimadas: intOr("imp-ops-semestre", 1),
      destinacao: document.getElementById("imp-destinacao").value || "revenda",
    };
  }
  if (toolId === "exportacao-produtos") {
    const optNum = (id) => {
      const raw = document.getElementById(id)?.value.trim() ?? "";
      return raw !== "" ? raw : null;
    };
    const intOr = (id, fb) => {
      const raw = document.getElementById(id)?.value ?? "";
      return raw === "" ? fb : Number(raw);
    };
    return {
      regime_tributario: document.getElementById("expp-regime").value || "me_simples_unificado",
      atividade: document.getElementById("expp-atividade").value || "comercio_anexo_1",
      modalidade: document.getElementById("expp-modalidade").value || "auto",
      via_transporte: document.getElementById("expp-via").value || "courier_expresso",
      moeda: document.getElementById("expp-moeda").value || "USD",
      cotacao_cambio: document.getElementById("expp-cotacao").value || "5.80",
      cotacao_usd_referencia: optNum("expp-cotacao-usd"),
      valor_fob_moeda: document.getElementById("expp-fob").value || "5000.00",
      quantidade_unidades: intOr("expp-qtd", 100),
      uf_origem: document.getElementById("expp-uf").value || "SP",
      ncm_consulta: document.getElementById("expp-ncm").value.trim(),
      custo_mercadoria_insumos_brl: document.getElementById("expp-custo-insumos").value || "12000.00",
      despesas_exportacao_logistica_brl: document.getElementById("expp-despesas").value || "1200.00",
      spread_cambio_pct: document.getElementById("expp-spread").value || "1.00",
      tarifa_fechamento_cambio_brl: document.getElementById("expp-tarifa-cambio").value || "0.00",
      operacoes_ano_estimadas: intOr("expp-ops-ano", 6),
      faturamento_mercado_interno_12m: document.getElementById("expp-fat-interno").value || "120000.00",
      rbt12_exportacao_atual: optNum("expp-rbt12-exp"),
      possui_insumos_importados: Boolean(document.getElementById("expp-insumos-imp").checked),
      custo_insumos_importados_brl: document.getElementById("expp-custo-insumos-imp").value || "0.00",
      aliquota_credito_insumos_pct: optNum("expp-cred-insumos"),
      fase_reforma: document.getElementById("expp-fase").value || "atual_vigente",
    };
  }
  if (toolId === "raio-x") {
    const intOr = (id, fb) => {
      const raw = document.getElementById(id)?.value ?? "";
      return raw === "" ? fb : Number(raw);
    };
    return {
      enquadramento: document.getElementById("rx-enquadramento").value || "mei_geral",
      atividade_principal: document.getElementById("rx-atividade").value || "servicos_anexo_3",
      consulta_cnae_ou_ocupacao: document.getElementById("rx-cnae").value.trim(),
      faturamento_12m: document.getElementById("rx-fat-12m").value || "0",
      meses_atividade_no_ano: intOr("rx-meses-ativo", 12),
      meses_decorridos: intOr("rx-meses-dec", 12),
      ano_abertura: Boolean(document.getElementById("rx-ano-abertura").checked),
      compras_mercadorias_ano: document.getElementById("rx-compras").value || "0",
      despesas_operacionais_anuais: document.getElementById("rx-despesas").value || "0",
      quantidade_empregados: intOr("rx-empregados", 0),
      folha_empregados_mensal: document.getElementById("rx-folha-emp").value || "0",
      pro_labore_mensal: document.getElementById("rx-pro-labore").value || "0",
      possui_escrituracao_contabil: Boolean(document.getElementById("rx-escrituracao").checked),
      pct_vendas_b2b: document.getElementById("rx-b2b-pct").value || "0",
      pct_receita_st_monofasico_ou_iss_retido: document.getElementById("rx-st-mono-pct").value || "0",
      possui_emprego_clt: Boolean(document.getElementById("rx-clt").checked),
      salario_bruto_clt_mensal: document.getElementById("rx-salario-clt").value || "0",
      demitido_sem_justa_causa_ou_pedindo_seguro: Boolean(
        document.getElementById("rx-seguro-desemp").checked,
      ),
      recebe_bolsa_familia: Boolean(document.getElementById("rx-bolsa-familia").checked),
      socio_outra_empresa_ou_servidor_federal: Boolean(
        document.getElementById("rx-impedimento").checked,
      ),
      meses_das_atrasados_ou_perdoados_lc238: intOr("rx-meses-perdoados", 0),
      valor_divida_das_atraso: document.getElementById("rx-divida-das").value || "0",
      recebeu_termo_exclusao: Boolean(document.getElementById("rx-termo-exclusao").checked),
      exporta_servicos: Boolean(document.getElementById("rx-exporta").checked),
      vende_para_governo: Boolean(document.getElementById("rx-governo").checked),
      contribuicoes_inss_em_dia_total: intOr("rx-contrib-inss", 24),
      meses_sem_contribuir_recentes: intOr("rx-meses-sem-inss", 0),
      dependentes_irpf: intOr("rx-dependentes", 0),
    };
  }
  const xmlTipo = document.getElementById("xml-tipo").value;
  const xmlCrtRaw = document.getElementById("xml-crt").value.trim();
  const xmlOpRaw = document.getElementById("xml-op-simp-nac").value.trim();
  const xmlValorRaw = document.getElementById("xml-valor-total").value.trim();
  const xmlCtribRaw = document.getElementById("xml-ctribnac").value.trim();
  const xmlNbsRaw = document.getElementById("xml-nbs").value.trim();
  const xmlCstIbsRaw = document.getElementById("xml-cst-ibs").value.trim();
  const xmlCclassRaw = document.getElementById("xml-cclass-trib").value.trim();
  const xmlBlocoIbs = Boolean(document.getElementById("xml-bloco-ibs").checked);
  const manualItem = {
    numero_item: 1,
    ncm: document.getElementById("xml-item-ncm").value.trim(),
    cfop: document.getElementById("xml-item-cfop").value.trim() || "5102",
    csosn: document.getElementById("xml-item-csosn").value.trim() || null,
    cst_icms: document.getElementById("xml-item-cst-icms").value.trim() || null,
    cst_pis_cofins: document.getElementById("xml-item-cst-pis").value.trim() || null,
    valor_item: xmlValorRaw !== "" ? xmlValorRaw : "1000.00",
    possui_icms_st: Boolean(document.getElementById("xml-item-st").checked),
    possui_grupo_ibs_cbs: xmlBlocoIbs,
  };
  let xmlItens = [];
  if (xmlTipo === "nfe" || xmlTipo === "nfce") {
    xmlItens = appState.xmlLoadedItems && appState.xmlLoadedItems.length > 0 ? appState.xmlLoadedItems : [manualItem];
  }
  return {
    tipo_documento: xmlTipo,
    regime_emitente: document.getElementById("xml-regime").value,
    tipo_destinatario: document.getElementById("xml-destinatario").value,
    ano_competencia: Number(document.getElementById("xml-ano").value || 2027),
    crt_informado: xmlCrtRaw !== "" ? Number(xmlCrtRaw) : null,
    op_simp_nac: xmlOpRaw !== "" ? Number(xmlOpRaw) : null,
    valor_total_documento: xmlValorRaw !== "" ? xmlValorRaw : null,
    c_trib_nac: xmlCtribRaw !== "" ? xmlCtribRaw : null,
    nbs: xmlNbsRaw !== "" ? xmlNbsRaw : null,
    iss_retido: Boolean(document.getElementById("xml-iss-retido").checked),
    exportacao_servico: Boolean(document.getElementById("xml-exportacao").checked),
    possui_bloco_ibs_cbs: xmlBlocoIbs,
    cst_ibs_cbs: xmlCstIbsRaw !== "" ? xmlCstIbsRaw : null,
    cclass_trib: xmlCclassRaw !== "" ? xmlCclassRaw : null,
    itens: xmlItens,
  };
}

const UE_CHANNEL_LABELS = {
  pix_balcao: "Pix / Dinheiro (Balcao)",
  maquininha_debito: "Maquininha (Debito)",
  maquininha_credito_antecipado: "Maquininha (Credito c/ Antecip.)",
  ifood: "iFood (Entrega + Pagto Online)",
  shopee: "Shopee (Frete Gratis Extra)",
  mercado_livre: "Mercado Livre (Classico + Tarifa)",
  amazon: "Amazon Brasil (Profissional + Env.)",
  personalizado: "Canal Personalizado",
};

export function renderUeChannelsTable(canais) {
  const tbody = document.getElementById("ue-channels-tbody");
  if (!tbody) return;
  const rowsData = Array.isArray(canais) && canais.length > 0 ? canais : DEFAULT_CANAIS_VENDA;
  tbody.innerHTML = rowsData
    .map((ch, idx) => {
      const code = ch.codigo || "personalizado";
      const defLabel = UE_CHANNEL_LABELS[code] || "Canal Personalizado";
      return `
        <tr data-ue-row="${idx}" data-ue-codigo="${esc(code)}">
          <td>
            <input type="text" maxlength="60" data-ue-field="rotulo" placeholder="${esc(defLabel)}" value="${esc(ch.rotulo ?? "")}" aria-label="Rótulo canal ${esc(defLabel)}" style="min-width:165px;" />
          </td>
          <td><input type="number" step="0.01" min="0" max="60" data-ue-field="comissao_pct" value="${esc(ch.comissao_pct ?? "0.00")}" aria-label="Comissão % ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="500" data-ue-field="taxa_fixa_por_item" value="${esc(ch.taxa_fixa_por_item ?? "0.00")}" aria-label="Taxa fixa R$ ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="500" data-ue-field="frete_subsidiado_unitario" value="${esc(ch.frete_subsidiado_unitario ?? "0.00")}" aria-label="Frete sub. R$ ${esc(defLabel)}" style="width:74px;" /></td>
          <td><input type="number" step="0.01" min="0" max="50" data-ue-field="cupom_desconto_pct" value="${esc(ch.cupom_desconto_pct ?? "0.00")}" aria-label="Cupom % ${esc(defLabel)}" style="width:70px;" /></td>
          <td><input type="number" step="0.01" min="0" max="30" data-ue-field="taxa_antecipacao_pct" value="${esc(ch.taxa_antecipacao_pct ?? "0.00")}" aria-label="Antecipação % ${esc(defLabel)}" style="width:74px;" /></td>
        </tr>
      `;
    })
    .join("");
}

export function readUeCanaisFromDom() {
  const tbody = document.getElementById("ue-channels-tbody");
  if (!tbody) return null;
  const rows = [...tbody.querySelectorAll("tr[data-ue-codigo]")];
  if (rows.length === 0) return null;
  return rows.map((tr) => {
    const val = (f, fb = "0.00") => tr.querySelector(`[data-ue-field="${f}"]`)?.value ?? fb;
    const rotRaw = String(val("rotulo", "")).trim();
    return {
      codigo: tr.getAttribute("data-ue-codigo") || "personalizado",
      rotulo: rotRaw !== "" ? rotRaw : null,
      comissao_pct: val("comissao_pct") || "0.00",
      taxa_fixa_por_item: val("taxa_fixa_por_item") || "0.00",
      frete_subsidiado_unitario: val("frete_subsidiado_unitario") || "0.00",
      cupom_desconto_pct: val("cupom_desconto_pct") || "0.00",
      taxa_antecipacao_pct: val("taxa_antecipacao_pct") || "0.00",
    };
  });
}

export function applyToolState(toolId, refDate, formState, callbacks = {}) {
  if (refDate && document.querySelector(`#ref-date-select option[value="${refDate}"]`)) {
    document.getElementById("ref-date-select").value = refDate;
    callbacks.updateVersionBadge?.();
  }
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = String(v);
  };
  const setChk = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined) el.checked = Boolean(v);
  };

  if (toolId === "cnae") {
    setVal("cnae-consulta", formState.consulta);
    setVal("cnae-limite", formState.limite_resultados);
  } else if (toolId === "desenquadramento") {
    setVal("desenq-categoria", formState.categoria);
    setVal("desenq-faturamento", formState.faturamento_acumulado_ano);
    setVal("desenq-compras", formState.compras_mercadorias_ano);
    setVal("desenq-meses-ativo", formState.meses_atividade_no_ano);
    setVal("desenq-meses-dec", formState.meses_decorridos);
    setVal("desenq-despesas", formState.despesas_operacionais_anuais);
    setVal("desenq-anexo", formState.anexo_me_destino);
    setVal("desenq-contab", formState.custo_contabilidade_mensal_me);
    setChk("desenq-abertura", formState.ano_abertura);
    setChk("desenq-fator-r", formState.fator_r_atingivel);
  } else if (toolId === "perdao") {
    setVal("perdao-situacao", formState.situacao_atual_cnpj);
    setVal("perdao-inss", formState.valor_divida_inss_ate_corte);
    setVal("perdao-meses", formState.meses_em_atraso_ate_corte);
    setVal("perdao-pos", formState.valor_divida_apos_corte);
    setVal("perdao-golpe", formState.cobranca_suspeita);
    setChk("perdao-era-mei", formState.era_mei_no_vencimento);
    setChk("perdao-icms", formState.possui_icms_no_das);
    setChk("perdao-iss", formState.possui_iss_no_das);
    setChk("perdao-nao-apurado", formState.possui_meses_nao_apurados_pgmei);
    setChk("perdao-dasn", formState.possui_dasn_pendente);
    setChk("perdao-judicial", formState.possui_acao_judicial_divida);
    setChk("perdao-parcelamento", formState.possui_parcelamento_ativo);
  } else if (toolId === "funcionario") {
    setVal("func-qtd", formState.quantidade_empregados);
    setVal("func-salario", formState.salario_base_por_empregado);
    setVal("func-piso", formState.piso_salarial_categoria ?? "");
    setVal("func-vt", formState.vale_transporte_mensal_por_empregado);
    setVal("func-beneficios", formState.outros_beneficios_mensais_por_empregado);
    setVal("func-fat", formState.faturamento_mensal_estimado);
    setChk("func-prov40", formState.incluir_provisao_rescisoria_40_fgts);
  } else if (toolId === "preco-nfse") {
    setVal("preco-cat", formState.categoria_mei);
    setVal("preco-op", formState.tipo_operacao);
    setVal("preco-cliente", formState.tipo_cliente);
    setVal("preco-custo", formState.custo_direto_unitario);
    setVal("preco-fixos", formState.custo_fixo_mensal_outros);
    setVal("preco-volume", formState.volume_mensal_estimado);
    setVal("preco-taxa-pgto", formState.taxa_meio_pagamento_pct);
    setVal("preco-taxa-mkt", formState.taxa_marketplace_pct);
    setVal("preco-margem", formState.margem_lucro_desejada_pct);
    setVal("preco-atraso-dasn", formState.meses_atraso_dasn);
    setChk("preco-pf-pediu", formState.cliente_pf_solicitou_nf);
    setChk("preco-ibs-cbs", formState.cliente_pj_regime_regular_ibs_cbs);
    setVal("preco-volume-pf", formState.volume_vendas_pf ?? "nao_informado");
  } else if (toolId === "compras-publicas") {
    setVal("gov-porte", formState.porte_empresa);
    setVal("gov-objeto", formState.objeto);
    setVal("gov-modalidade", formState.modalidade);
    setVal("gov-valor", formState.valor_estimado_item_ou_contrato);
    setVal("gov-acumulado", formState.faturamento_acumulado_ano);
    setVal("gov-meses", formState.meses_atividade_no_ano);
    setVal("gov-custo", formState.custo_execucao_estimado);
    setChk("gov-divisivel", formState.objeto_divisivel_bens);
  } else if (toolId === "irpf-mei") {
    setVal("irpf-atividade", formState.atividade);
    setVal("irpf-receita", formState.receita_bruta_anual);
    setVal("irpf-despesas", formState.despesas_comprovadas_anuais);
    setVal("irpf-outros-trib", formState.outros_rendimentos_tributaveis_anuais);
    setVal("irpf-inss", formState.contribuicao_previdenciaria_anual);
    setVal("irpf-deps", formState.dependentes);
    setVal("irpf-outras-ded", formState.outras_deducoes_legais_anuais);
    setVal("irpf-custo-contab", formState.custo_anual_contador_escrituracao);
    setChk("irpf-escrituracao", formState.possui_escrituracao_contabil);
  } else if (toolId === "fator-r") {
    setVal("fatorr-fat", formState.faturamento_mensal);
    setVal("fatorr-rbt12", formState.rbt12_atual ?? "");
    setVal("fatorr-fs12", formState.folha_12m_atual ?? "");
    setVal("fatorr-emp", formState.folha_empregados_mensal);
    setVal("fatorr-prolabore-base", formState.pro_labore_atual_mensal ?? "");
    setVal("fatorr-deps", formState.dependentes_irpf);
  } else if (toolId === "previdencia-mei") {
    setVal("prev-tipo-mei", formState.tipo_mei);
    setVal("prev-sexo", formState.sexo);
    setVal("prev-idade", formState.idade_atual);
    setVal("prev-contrib", formState.contribuicoes_em_dia_total);
    setVal("prev-sem-contrib", formState.meses_sem_contribuir_recentes);
    setVal("prev-atrasados-lc238", formState.meses_das_atrasados_ou_perdoados_lc238);
    setVal("prev-meses-gps", formState.meses_a_complementar_gps_1910);
    setVal("prev-sal-ext", formState.salario_contribuicao_externo_mensal);
    setChk("prev-antes-2019", formState.filiado_antes_ec103_2019);
    setChk("prev-outra-contrib", formState.possui_outra_contribuicao_inss);
  } else if (toolId === "reforma-tributaria") {
    setVal("reforma-anexo", formState.anexo);
    setVal("reforma-fat", formState.faturamento_mensal);
    setVal("reforma-rbt12", formState.rbt12_atual ?? "");
    setVal("reforma-b2b", formState.percentual_vendas_b2b);
    setVal("reforma-insumos", formState.percentual_insumos_com_credito);
    setVal("reforma-fase", formState.fase_reforma);
    setVal("reforma-iva", formState.aliquota_iva_personalizada_pct ?? "");
    setVal("reforma-contab-extra", formState.custo_contabilidade_extra_hibrido_mensal);
  } else if (toolId === "exportacao-servicos") {
    setVal("exp-porte", formState.porte);
    setVal("exp-ocupacao", formState.ocupacao_consulta ?? "");
    setVal("exp-moeda", formState.moeda);
    setVal("exp-valor", formState.valor_mensal_moeda_estrangeira);
    setVal("exp-cotacao", formState.cotacao_cambio);
    setVal("exp-spread", formState.spread_cambio_pct);
    setVal("exp-tarifa", formState.tarifa_fixa_remessa_brl);
    setVal("exp-iof", formState.iof_cambio_pct);
    setChk("exp-resultado-ext", formState.resultado_verificado_no_exterior);
    setVal("exp-rbt12", formState.rbt12_atual ?? "");
    setVal("exp-prolabore", formState.pro_labore_mensal ?? "");
    setVal("exp-contab", formState.custo_contabilidade_mensal);
  } else if (toolId === "conflitos-mei") {
    setChk("conf-clt", formState.possui_emprego_clt);
    setVal("conf-salario-clt", formState.salario_bruto_clt_mensal);
    setVal("conf-tipo-mei", formState.tipo_mei);
    setChk("conf-seguro-desemprego", formState.demitido_sem_justa_causa_ou_pedindo_seguro);
    setChk("conf-mei-faturou", formState.mei_teve_faturamento_recente);
    setChk("conf-bolsa-familia", formState.recebe_bolsa_familia);
    setVal("conf-pessoas", formState.pessoas_na_familia);
    setVal("conf-renda-outras", formState.renda_familiar_outras_fontes_mensal);
    setVal("conf-lucro-mei", formState.lucro_mensal_mei_estimado);
    setChk("conf-socio", formState.socio_titular_outra_empresa);
    setChk("conf-filial", formState.possui_filial);
    setChk("conf-serv-federal", formState.servidor_publico_federal);
    setChk("conf-serv-local", formState.servidor_estadual_ou_municipal);
    setChk("conf-inss-incap", formState.recebe_beneficio_inss_incapacidade_ou_bpc);
    setChk("conf-apos-pens", formState.pensionista_ou_aposentado_idade);
  } else if (toolId === "credito-mei") {
    setVal("cred-porte", formState.porte);
    setVal("cred-faturamento", formState.faturamento_anual_declarado);
    setVal("cred-valor", formState.valor_desejado);
    setVal("cred-prazo", formState.prazo_meses);
    setVal("cred-carencia", formState.carencia_meses);
    setVal("cred-sistema", formState.sistema);
    setChk("cred-mulher", formState.lideranca_feminina_ou_selo_mulher);
    setVal("cred-saldo-pronampe", formState.saldo_devedor_pronampe_ativo);
    setVal("cred-selic", formState.taxa_selic_anual_pct ?? "");
    setVal("cred-mercado", formState.taxa_mercado_mensal_pct ?? "");
    setChk("cred-golpe", formState.pedido_taxa_antecipada_intermediario);
  } else if (toolId === "livro-caixa") {
    if (callbacks.applyLivroCaixaFormState) {
      callbacks.applyLivroCaixaFormState(formState);
    } else {
      appState.pendingLivroCaixaShare = formState;
    }
  } else if (toolId === "guia-mei") {
    setVal("guia-operacao", formState.operacao);
    setChk("guia-empregado", formState.possui_empregado);
    setChk("guia-dividas", formState.possui_dividas_das);
    setChk("guia-inscricao", formState.possui_inscricao_municipal_ou_estadual);
    setChk("guia-cobranca-taxa", formState.recebeu_cobranca_taxa_abertura_ou_baixa);
    setVal("guia-valor-taxa", formState.valor_taxa_cobrada_brl);
  } else if (toolId === "segregacao-pgdas") {
    setVal("seg-anexo", formState.anexo);
    setVal("seg-rbt12", formState.rbt12_atual ?? "");
    setVal("seg-normal", formState.receita_tributacao_normal_mensal);
    setVal("seg-monofasico", formState.receita_monofasico_pis_cofins_mensal);
    setVal("seg-icms-st", formState.receita_icms_st_mensal);
    setVal("seg-monofasico-st", formState.receita_monofasico_e_icms_st_mensal);
    setVal("seg-iss-retido", formState.receita_iss_retido_mensal);
    setVal("seg-meses-ret", formState.meses_retroativos_recuperacao);
    setVal("seg-honorarios", formState.taxa_honorarios_recuperacao_pct);
  } else if (toolId === "simples-vs-presumido") {
    setVal("sp-atividade", formState.atividade);
    setVal("sp-fat", formState.faturamento_mensal);
    setVal("sp-rbt12", formState.rbt12_atual ?? "");
    setVal("sp-folha-emp", formState.folha_mensal_empregados);
    setVal("sp-pro-labore", formState.pro_labore_mensal);
    setVal("sp-iss", formState.aliquota_iss_municipal_pct);
    setVal("sp-icms", formState.aliquota_icms_efetiva_pct);
    setVal("sp-rat", formState.aliquota_rat_pct);
    setVal("sp-contab-sn", formState.custo_contabilidade_simples_mensal);
    setVal("sp-contab-lp", formState.custo_contabilidade_presumido_mensal);
  } else if (toolId === "nanoempreendedor") {
    setVal("nano-atividade", formState.atividade);
    setVal("nano-receita", formState.receita_bruta_anual);
    setVal("nano-despesas", formState.despesas_comprovadas_anuais);
    setChk("nano-b2b", formState.precisa_emitir_nf_pj_b2b);
    setChk("nano-reg", formState.profissao_regulamentada_ou_socio_pj);
    setVal("nano-inss-plano", formState.plano_inss_autonomo);
    setVal("nano-anexo-me", formState.anexo_me);
    setVal("nano-contab-me", formState.custo_contabilidade_me_mensal);
    setVal("nano-deps", formState.dependentes_irpf);
  } else if (toolId === "retirada-socios-me") {
    setVal("ret-atividade", formState.atividade);
    setVal("ret-fat", formState.faturamento_mensal);
    setVal("ret-rbt12", formState.rbt12_atual ?? "");
    setVal("ret-desp", formState.despesas_operacionais_mensais);
    setVal("ret-folha-emp", formState.folha_mensal_empregados);
    setVal("ret-pro-labore", formState.pro_labore_total_mensal ?? "");
    setVal("ret-socios", formState.quantidade_socios);
    setVal("ret-cota-principal", formState.participacao_socio_principal_pct ?? "");
    setChk("ret-contab", formState.possui_escrituracao_contabil);
    setVal("ret-periodicidade", formState.periodicidade_distribuicao);
    setVal("ret-deps", formState.dependentes_socio_principal);
    setVal("ret-outras-rendas", formState.outras_rendas_pf_anuais_socio_principal);
    setChk("ret-migrando-mei", formState.migrando_do_mei);
  } else if (toolId === "parcelamento-dividas") {
    setVal("parc-porte", formState.porte);
    setVal("parc-principal", formState.valor_principal_das);
    setVal("parc-dias-atraso", formState.dias_atraso);
    setVal("parc-selic", formState.selic_anual_pct ?? "");
    setChk("parc-pgfn", formState.inscrito_divida_ativa_pgfn);
    setVal("parc-capag", formState.capacidade_pagamento_pgfn);
    setChk("parc-exclusao", formState.recebeu_termo_exclusao);
    setVal("parc-faturamento", formState.faturamento_mensal_atual);
    setVal("parc-atividade", formState.atividade_empresa);
    setVal("parc-folha", formState.folha_mensal_total);
    setVal("parc-aliquota-local", formState.aliquota_iss_ou_icms_pct);
  } else if (toolId === "unit-economics-difal") {
    setVal("ue-porte", formState.porte);
    setVal("ue-preco", formState.preco_venda_unitario);
    setVal("ue-custo-nf", formState.custo_mercadoria_nf_unitario);
    setVal("ue-frete-compra", formState.frete_compra_unitario);
    setVal("ue-embalagem", formState.custo_embalagem_envio_unitario);
    setVal("ue-volume", formState.volume_mensal_estimado);
    setVal("ue-margem-alvo", formState.margem_alvo_pct);
    setVal("ue-das-me", formState.aliquota_das_me_pct);
    setVal("ue-uf-origem", formState.uf_origem);
    setVal("ue-uf-destino", formState.uf_destino);
    setVal("ue-base-difal", formState.base_difal_tipo);
    setChk("ue-importada", formState.mercadoria_importada_4pct);
    setChk("ue-fecp", formState.incluir_fecp_destino ?? true);
    setChk("ue-aplicar-difal", formState.aplicar_difal_no_cmv ?? true);
    renderUeChannelsTable(formState.canais || DEFAULT_CANAIS_VENDA);
  } else if (toolId === "rescisao-equipe") {
    setVal("re-regime", formState.regime_empregador ?? "me_anexo_1_2_3_5");
    setVal("re-salario", formState.salario_mensal_empregado ?? "2200");
    setVal("re-qtd", formState.quantidade_empregados_equipe ?? 2);
    setVal("re-rat", formState.aliquota_rat_anexo4_pct ?? "2.00");
    setVal("re-faturamento", formState.faturamento_mensal_empresa ?? "25000");
    setVal("re-pro-labore", formState.pro_labore_mensal_socios ?? "3000");
    setChk("re-fator-r", formState.atividade_sujeita_fator_r ?? false);
    setVal("re-tipo-deslig", formState.tipo_desligamento ?? "sem_justa_causa");
    setVal("re-meses-total", formState.meses_trabalhados_total ?? 14);
    setVal("re-dias-mes", formState.dias_trabalhados_no_mes_rescisao ?? 15);
    setVal("re-meses-13", formState.meses_13_proporcional_ano ?? 6);
    setVal("re-meses-ferias", formState.meses_ferias_proporcionais ?? 6);
    setChk("re-ferias-venc", formState.possui_ferias_vencidas ?? false);
    setChk("re-aviso-ind", formState.aviso_previo_indenizado ?? true);
    setVal("re-dias-exp", formState.dias_restantes_experiencia ?? 30);
    setVal("re-saldo-fgts", formState.saldo_fgts_informado ?? "");
    setVal("re-abono-dias", formState.dias_abono_pecuniario_ferias ?? 0);
    setVal("re-fracionamento", String(formState.fracionamento_ferias_periodos ?? 1));
  } else if (toolId === "calendario-obrigacoes") {
    setVal("cal-porte", formState.porte_perfil ?? "mei_geral");
    setVal("cal-ano", String(formState.ano_calendario ?? 2027));
    setVal("cal-antecedencia", formState.dias_antecedencia_alerta ?? 3);
    setChk("cal-vespera", formState.incluir_alerta_vespera ?? true);
    setChk("cal-empregado", formState.possui_empregado ?? false);
    setChk("cal-comercio", formState.atividade_comercio_icms ?? false);
    setChk("cal-servicos", formState.atividade_servicos_iss ?? true);
    setChk("cal-ibs-cbs", formState.optante_hibrido_ibs_cbs ?? false);
    setChk("cal-governo", formState.vende_para_governo ?? false);
    setChk("cal-fator-r", formState.sujeito_fator_r ?? false);
    setChk("cal-perdao-lc238", formState.possui_perdao_lc238 ?? false);
    setVal("cal-estrategia-nf-pf", formState.estrategia_nf_pf_2027 ?? "nao_informada");
    setVal("cal-dia-nf-consolidada", formState.dia_fechamento_nf_consolidada ?? "");
  } else if (toolId === "capital-de-giro-split") {
    setVal("cg-regime", formState.regime_tributario ?? "me_simples_hibrido");
    setVal("cg-fase", formState.fase_reforma ?? "vigente_2027_2028");
    setVal("cg-faturamento", formState.faturamento_mensal ?? "40000");
    setVal("cg-margem", formState.margem_bruta_pct ?? "45");
    setVal("cg-despesas", formState.despesas_fixas_mensais ?? "8000");
    setVal("cg-das-pct", formState.aliquota_das_atual_pct ?? "6.00");
    setVal("cg-pix", formState.pct_vendas_pix_avista ?? "40");
    setVal("cg-cartao", formState.pct_vendas_cartao_parcelado ?? "35");
    setVal("cg-boleto", formState.pct_vendas_boleto_prazo ?? "25");
    setVal("cg-pme", formState.pme_dias ?? 30);
    setVal("cg-pmr", formState.pmr_dias ?? 35);
    setVal("cg-pmp", formState.pmp_dias ?? 25);
    setVal("cg-insumos", formState.pct_insumos_com_credito ?? "70");
    setVal("cg-prazo-cred", formState.prazo_compensacao_credito_dias ?? 15);
    setVal("cg-caixa", formState.caixa_atual_disponivel ?? "15000");
    setVal("cg-iva-custom", formState.aliquota_iva_personalizada_pct ?? "");
  } else if (toolId === "validador-xml") {
    const tipo = formState.tipo_documento ?? "nfe";
    setVal("xml-tipo", tipo);
    setVal("xml-regime", formState.regime_emitente ?? "mei_das_fixo");
    setVal("xml-destinatario", formState.tipo_destinatario ?? "pj_b2b");
    setVal("xml-ano", formState.ano_competencia ?? 2027);
    setVal("xml-crt", formState.crt_informado ?? (tipo === "nfse_nacional" ? "" : "4"));
    setVal("xml-op-simp-nac", formState.op_simp_nac ?? "");
    setVal("xml-valor-total", formState.valor_total_documento ?? "");
    setVal("xml-ctribnac", formState.c_trib_nac ?? "");
    setVal("xml-nbs", formState.nbs ?? "");
    setChk("xml-iss-retido", formState.iss_retido ?? false);
    setChk("xml-exportacao", formState.exportacao_servico ?? false);
    setChk("xml-bloco-ibs", formState.possui_bloco_ibs_cbs ?? false);
    setVal("xml-cst-ibs", formState.cst_ibs_cbs ?? "");
    setVal("xml-cclass-trib", formState.cclass_trib ?? "");
    const rawItems = Array.isArray(formState.itens) ? formState.itens : [];
    const first = rawItems[0] ?? {};
    setVal("xml-item-ncm", first.ncm ?? "");
    setVal("xml-item-cfop", first.cfop ?? "5102");
    setVal("xml-item-csosn", first.csosn ?? "");
    setVal("xml-item-cst-icms", first.cst_icms ?? "");
    setVal("xml-item-cst-pis", first.cst_pis_cofins ?? "");
    setChk("xml-item-st", first.possui_icms_st ?? false);
    const noteEl = document.getElementById("xml-multi-item-note");
    if (rawItems.length > 1) {
      appState.xmlLoadedItems = rawItems.slice(0, 50);
      if (noteEl) {
        noteEl.textContent =
          `${appState.xmlLoadedItems.length} itens do XML carregados em memória (sem dados pessoais). ` +
          "Editar os campos 'Item 1' substitui a lista por um item manual.";
        noteEl.hidden = false;
      }
    } else {
      appState.xmlLoadedItems = null;
      if (noteEl) noteEl.hidden = true;
    }
  } else if (toolId === "importacao-produtos") {
    setVal("imp-regime", formState.regime_tributario ?? "me_simples_unificado");
    setVal("imp-modalidade", formState.modalidade ?? "auto");
    setVal("imp-via", formState.via_transporte ?? "aereo");
    setVal("imp-moeda", formState.moeda ?? "USD");
    setVal("imp-cotacao", formState.cotacao_cambio ?? "5.80");
    setVal("imp-cotacao-usd", formState.cotacao_usd_referencia ?? "");
    setVal("imp-fob", formState.valor_fob_moeda ?? "2000.00");
    setVal("imp-frete", formState.frete_internacional_moeda ?? "300.00");
    setVal("imp-seguro", formState.seguro_internacional_moeda ?? "20.00");
    setVal("imp-qtd", formState.quantidade_unidades ?? 100);
    setVal("imp-uf", formState.uf_destino ?? "SP");
    setChk("imp-fecp", formState.incluir_fecp_destino ?? true);
    setVal("imp-ncm", formState.ncm_consulta ?? "");
    setVal("imp-ii", formState.aliquota_ii_pct ?? "");
    setVal("imp-ipi", formState.aliquota_ipi_pct ?? "");
    setVal("imp-pis", formState.aliquota_pis_importacao_pct ?? "");
    setVal("imp-cofins", formState.aliquota_cofins_importacao_pct ?? "");
    setVal("imp-cofins-adic", formState.aliquota_cofins_adicional_pct ?? "");
    setVal("imp-adicoes", formState.quantidade_adicoes_duimp ?? 1);
    setVal("imp-despesas", formState.despesas_aduaneiras_brl ?? "0.00");
    setVal("imp-honorarios", formState.honorarios_despachante_frete_interno_brl ?? "0.00");
    setVal("imp-iof", formState.iof_cambio_pct ?? "0.38");
    setVal("imp-spread", formState.spread_cambio_pct ?? "1.50");
    setVal("imp-fase", formState.fase_reforma ?? "atual_vigente");
    setVal("imp-fat-mei", formState.faturamento_anual_mei_estimado ?? "");
    setVal("imp-compras-mei", formState.compras_ano_ja_realizadas_brl ?? "0.00");
    setVal("imp-ops-semestre", formState.operacoes_semestre_estimadas ?? 1);
    setVal("imp-destinacao", formState.destinacao ?? "revenda");
  } else if (toolId === "exportacao-produtos") {
    setVal("expp-regime", formState.regime_tributario ?? "me_simples_unificado");
    setVal("expp-atividade", formState.atividade ?? "comercio_anexo_1");
    setVal("expp-modalidade", formState.modalidade ?? "auto");
    setVal("expp-via", formState.via_transporte ?? "courier_expresso");
    setVal("expp-moeda", formState.moeda ?? "USD");
    setVal("expp-cotacao", formState.cotacao_cambio ?? "5.80");
    setVal("expp-cotacao-usd", formState.cotacao_usd_referencia ?? "");
    setVal("expp-fob", formState.valor_fob_moeda ?? "5000.00");
    setVal("expp-qtd", formState.quantidade_unidades ?? 100);
    setVal("expp-uf", formState.uf_origem ?? "SP");
    setVal("expp-ncm", formState.ncm_consulta ?? "");
    setVal("expp-custo-insumos", formState.custo_mercadoria_insumos_brl ?? "12000.00");
    setVal("expp-despesas", formState.despesas_exportacao_logistica_brl ?? "1200.00");
    setVal("expp-spread", formState.spread_cambio_pct ?? "1.00");
    setVal("expp-tarifa-cambio", formState.tarifa_fechamento_cambio_brl ?? "0.00");
    setVal("expp-ops-ano", formState.operacoes_ano_estimadas ?? 6);
    setVal("expp-fat-interno", formState.faturamento_mercado_interno_12m ?? "120000.00");
    setVal("expp-rbt12-exp", formState.rbt12_exportacao_atual ?? "");
    setChk("expp-insumos-imp", formState.possui_insumos_importados ?? false);
    setVal("expp-custo-insumos-imp", formState.custo_insumos_importados_brl ?? "0.00");
    setVal("expp-cred-insumos", formState.aliquota_credito_insumos_pct ?? "");
    setVal("expp-fase", formState.fase_reforma ?? "atual_vigente");
  } else if (toolId === "raio-x") {
    setVal("rx-enquadramento", formState.enquadramento ?? "mei_geral");
    setVal("rx-atividade", formState.atividade_principal ?? "servicos_anexo_3");
    setVal("rx-cnae", formState.consulta_cnae_ou_ocupacao ?? "");
    setVal("rx-fat-12m", formState.faturamento_12m ?? "90000");
    setVal("rx-meses-ativo", formState.meses_atividade_no_ano ?? 12);
    setVal("rx-meses-dec", formState.meses_decorridos ?? 12);
    setChk("rx-ano-abertura", formState.ano_abertura ?? false);
    setVal("rx-compras", formState.compras_mercadorias_ano ?? "0");
    setVal("rx-despesas", formState.despesas_operacionais_anuais ?? "12000");
    setVal("rx-empregados", formState.quantidade_empregados ?? 0);
    setVal("rx-folha-emp", formState.folha_empregados_mensal ?? "0");
    setVal("rx-pro-labore", formState.pro_labore_mensal ?? "0");
    setChk("rx-escrituracao", formState.possui_escrituracao_contabil ?? false);
    setVal("rx-b2b-pct", formState.pct_vendas_b2b ?? "50");
    setVal("rx-st-mono-pct", formState.pct_receita_st_monofasico_ou_iss_retido ?? "0");
    setChk("rx-clt", formState.possui_emprego_clt ?? false);
    setVal("rx-salario-clt", formState.salario_bruto_clt_mensal ?? "0");
    setChk("rx-seguro-desemp", formState.demitido_sem_justa_causa_ou_pedindo_seguro ?? false);
    setChk("rx-bolsa-familia", formState.recebe_bolsa_familia ?? false);
    setChk("rx-impedimento", formState.socio_outra_empresa_ou_servidor_federal ?? false);
    setVal("rx-meses-perdoados", formState.meses_das_atrasados_ou_perdoados_lc238 ?? 0);
    setVal("rx-divida-das", formState.valor_divida_das_atraso ?? "0");
    setChk("rx-termo-exclusao", formState.recebeu_termo_exclusao ?? false);
    setChk("rx-exporta", formState.exporta_servicos ?? false);
    setChk("rx-governo", formState.vende_para_governo ?? false);
    setVal("rx-contrib-inss", formState.contribuicoes_inss_em_dia_total ?? 24);
    setVal("rx-meses-sem-inss", formState.meses_sem_contribuir_recentes ?? 0);
    setVal("rx-dependentes", formState.dependentes_irpf ?? 0);
  }
  return callbacks.switchTool?.(toolId);
}
