import {
  AVISO_LEGAL_MEI,
  divHalfUpBigInt,
  toCents,
  mulScaledHalfUp,
  centsToFixed,
  formatBrlFromCents,
  clampInt,
  normalizeNonNegCents,
  resolveRefIso,
  selectParams,
  evaluateCnaeMei,
} from "./core.js";
import { evaluateDesenquadramentoMei, evaluateComprasPublicasMei } from "./mei-core.js";
import {
  evaluateIrpfMei,
  evaluateFatorRMe,
  evaluatePrevidenciaMei,
  evaluateReformaTributariaMe,
  evaluateExportacaoServicos,
} from "./tributario-base.js";
import { evaluateConflitosMei } from "./conflitos-credito-guia.js";
import {
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
  evaluateNanoempreendedor,
  evaluateParcelamentoDividas,
} from "./me-estrategia.js";
import { evaluateCalendarioObrigacoes } from "./operacional.js";

// ---------------------------------------------------------------------------
// Tool 26: Raio-X Completo MEI/ME (Orquestrador Unificado)
// ---------------------------------------------------------------------------
const RAIO_X_VERSION_DEFAULT_DATE_ISO = {
  "2026-10": "2026-10-25",
  "2027-01": "2027-01-15",
  "2028-01": "2028-01-15",
};

const RAIO_X_SEV_RANK = {
  critico: 4,
  alto: 3,
  moderado: 2,
  baixo: 1,
};

const RAIO_X_SEV_DEDUCTION = {
  critico: 25,
  alto: 15,
  moderado: 7,
  baixo: 3,
};

const RAIO_X_ENQUADRAMENTO_LABELS = {
  mei_geral: "MEI Geral",
  mei_caminhoneiro: "MEI Caminhoneiro",
  me_simples: "Microempresa (Simples Nacional)",
};

const RAIO_X_ATIVIDADE_LABELS = {
  comercio: "Comércio (Anexo I)",
  industria: "Indústria (Anexo II)",
  servicos_anexo_3: "Serviços Gerais (Anexo III)",
  servicos_anexo_4: "Serviços c/ CPP fora DAS (Anexo IV)",
  servicos_anexo_5_fator_r: "Serviços Intelectuais (Anexo V / Fator R)",
  transporte_passageiros: "Transporte de Passageiros (16% IRPF)",
  transporte_cargas: "Transporte de Cargas",
};

function encodeBase64UrlUtf8Local(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeShareFragmentLocal(toolId, refDateIso, formState) {
  const payload = JSON.stringify({ t: toolId, d: refDateIso, f: formState });
  return `#s=${encodeBase64UrlUtf8Local(payload)}`;
}

function resolveRaioXRefDate(referenceDate, params) {
  if (referenceDate) {
    return resolveRefIso(referenceDate);
  }
  const mapped = RAIO_X_VERSION_DEFAULT_DATE_ISO[params.meta.version];
  if (mapped) {
    return mapped;
  }
  return String(params.meta.effective_from);
}

function raioXEconomySeverity(impactCents) {
  if (impactCents >= 300000n) return "alto";
  if (impactCents >= 80000n) return "moderado";
  return "baixo";
}

function formatPctBrFromCents(cents) {
  return `${centsToFixed(cents).replace(".", ",")}%`;
}

function mapRaioXProfiles(enquadramento, atividade) {
  let catMei;
  if (enquadramento === "mei_caminhoneiro") {
    if (atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas") {
      catMei = "caminhoneiro_icms";
    } else if (atividade === "transporte_passageiros") {
      catMei = "caminhoneiro_iss";
    } else {
      catMei = "caminhoneiro_ambos";
    }
  } else if (
    atividade === "comercio" ||
    atividade === "industria" ||
    atividade === "transporte_cargas"
  ) {
    catMei = "comercio_industria";
  } else {
    catMei = "servicos";
  }

  let anexoMeDest;
  let anexoAll;
  let atvIrpf;
  let atvNano;
  if (atividade === "comercio" || atividade === "transporte_cargas") {
    anexoMeDest = "anexo_1";
    anexoAll = "anexo_1";
    atvIrpf = "comercio_industria_carga";
    atvNano = "comercio";
  } else if (atividade === "industria") {
    anexoMeDest = "anexo_2";
    anexoAll = "anexo_2";
    atvIrpf = "comercio_industria_carga";
    atvNano = "comercio";
  } else if (atividade === "servicos_anexo_4") {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_4";
    atvIrpf = "servicos";
    atvNano = "servicos";
  } else if (atividade === "servicos_anexo_5_fator_r") {
    anexoMeDest = "anexo_5";
    anexoAll = "anexo_5";
    atvIrpf = "servicos";
    atvNano = "servicos";
  } else if (atividade === "transporte_passageiros") {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_3";
    atvIrpf = "transporte_passageiros";
    atvNano = "servicos";
  } else {
    anexoMeDest = "anexo_3";
    anexoAll = "anexo_3";
    atvIrpf = "servicos";
    atvNano = "servicos";
  }

  const atvSvp = atividade === "transporte_cargas" ? "comercio" : atividade;
  return { catMei, anexoMeDest, anexoAll, atvIrpf, atvSvp, atvNano };
}

export function evaluateRaioX(
  rawInput,
  paramsPayload,
  catalog,
  referenceDate = null,
) {
  const params = selectParams(paramsPayload, referenceDate);
  const refDateIso = resolveRaioXRefDate(referenceDate, params);

  const enqRaw = String(rawInput?.enquadramento ?? "mei_geral");
  const enquadramento = Object.hasOwn(RAIO_X_ENQUADRAMENTO_LABELS, enqRaw) ? enqRaw : "mei_geral";

  const atvRaw = String(rawInput?.atividade_principal ?? "servicos_anexo_3");
  const atividade = Object.hasOwn(RAIO_X_ATIVIDADE_LABELS, atvRaw) ? atvRaw : "servicos_anexo_3";

  const cnaeQuery = String(rawInput?.consulta_cnae_ou_ocupacao ?? "").trim();

  const fat12mC = normalizeNonNegCents(rawInput?.faturamento_12m, "90000.00");
  const maxFatC = 480000000n;
  const fat12mClampedC = fat12mC > maxFatC ? maxFatC : fat12mC;
  const fatMensalC = divHalfUpBigInt(fat12mClampedC, 12n);

  const mesesAtividade = clampInt(rawInput?.meses_atividade_no_ano, 12, 1, 12);
  const mesesDecRaw = clampInt(rawInput?.meses_decorridos, 12, 1, 12);
  const mesesDec = Math.min(mesesDecRaw, mesesAtividade);
  const anoAbertura = Boolean(rawInput?.ano_abertura ?? false);

  const comprasC = normalizeNonNegCents(rawInput?.compras_mercadorias_ano, "0.00");
  const despesasC = normalizeNonNegCents(rawInput?.despesas_operacionais_anuais, "12000.00");
  const qtdEmp = clampInt(rawInput?.quantidade_empregados, 0, 0, 50);
  const folhaEmpC = normalizeNonNegCents(rawInput?.folha_empregados_mensal, "0.00");
  const proLaboreC = normalizeNonNegCents(rawInput?.pro_labore_mensal, "0.00");
  const possuiEscr = Boolean(rawInput?.possui_escrituracao_contabil ?? false);

  const rawB2bC = normalizeNonNegCents(rawInput?.pct_vendas_b2b, "50.00");
  const pctB2bC = rawB2bC > 10000n ? 10000n : rawB2bC;

  const rawStMonoC = normalizeNonNegCents(
    rawInput?.pct_receita_st_monofasico_ou_iss_retido,
    "0.00",
  );
  const pctStMonoC = rawStMonoC > 10000n ? 10000n : rawStMonoC;

  const possuiClt = Boolean(rawInput?.possui_emprego_clt ?? false);
  const salCltC = normalizeNonNegCents(rawInput?.salario_bruto_clt_mensal, "0.00");
  const pedindoSd = Boolean(rawInput?.demitido_sem_justa_causa_ou_pedindo_seguro ?? false);
  const recebeBf = Boolean(rawInput?.recebe_bolsa_familia ?? false);
  const impSocietario = Boolean(rawInput?.socio_outra_empresa_ou_servidor_federal ?? false);
  const mesesPerdoados = clampInt(rawInput?.meses_das_atrasados_ou_perdoados_lc238, 0, 0, 120);
  const dividaDasC = normalizeNonNegCents(rawInput?.valor_divida_das_atraso, "0.00");
  const recebeuTermo = Boolean(rawInput?.recebeu_termo_exclusao ?? false);
  const exporta = Boolean(rawInput?.exporta_servicos ?? false);
  const vendeGov = Boolean(rawInput?.vende_para_governo ?? false);
  const contribInss = clampInt(rawInput?.contribuicoes_inss_em_dia_total, 24, 0, 600);
  const mesesSemInss = clampInt(rawInput?.meses_sem_contribuir_recentes, 0, 0, 120);
  const depsIrpf = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const isMei = enquadramento === "mei_geral" || enquadramento === "mei_caminhoneiro";
  const tipoMeiPrev = enquadramento === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const smC = toCents(params.salario_minimo.valor);
  const anoCal = Math.max(2026, Math.min(2028, Number.parseInt(refDateIso.slice(0, 4), 10) || 2027));

  const { catMei, anexoMeDest, anexoAll, atvIrpf, atvSvp, atvNano } = mapRaioXProfiles(
    enquadramento,
    atividade,
  );

  const modulos = [];
  const riscos = [];
  const economias = [];
  const subPrazos = [];
  const subCitations = [];
  const subSteps = [];

  const collectMeta = (res) => {
    for (const p of res?.prazos ?? []) subPrazos.push(p);
    for (const c of res?.fundamento_legal ?? []) subCitations.push(c);
    for (const s of res?.passos_praticos ?? []) subSteps.push(s);
  };

  const addRisk = ({
    codigo,
    severidade,
    titulo,
    resumo,
    impactoCents,
    modulo_origem,
    deep_link_fragment,
    base_legal,
  }) => {
    const safeC = impactoCents < 0n ? 0n : impactoCents;
    riscos.push({
      codigo,
      tipo: "risco",
      severidade,
      titulo,
      resumo,
      impacto_financeiro_anual_brl: centsToFixed(safeC),
      modulo_origem,
      deep_link_fragment,
      base_legal,
      _impactCents: safeC,
    });
  };

  const addEconomy = ({
    codigo,
    titulo,
    resumo,
    impactoCents,
    modulo_origem,
    deep_link_fragment,
    base_legal,
  }) => {
    const safeC = impactoCents < 0n ? 0n : impactoCents;
    economias.push({
      codigo,
      tipo: "economia",
      severidade: raioXEconomySeverity(safeC),
      titulo,
      resumo,
      impacto_financeiro_anual_brl: centsToFixed(safeC),
      modulo_origem,
      deep_link_fragment,
      base_legal,
      _impactCents: safeC,
    });
  };

  // M1: CNAE Anexo XI
  if (cnaeQuery) {
    const cnaePayload = {
      consulta: cnaeQuery,
      limite_resultados: 5,
    };
    const cnaeFrag = encodeShareFragmentLocal("cnae", refDateIso, cnaePayload);
    const cnaeRes = evaluateCnaeMei(cnaePayload, paramsPayload, catalog, refDateIso);
    collectMeta(cnaeRes);
    const topMatch = cnaeRes.resultados?.[0] ?? null;
    const topPermScore = topMatch ? Number(topMatch.relevancia_score || 0) : 0;
    const topVedScore = cnaeRes.vedadas_relacionadas?.[0]
      ? Number(cnaeRes.vedadas_relacionadas[0].relevancia_score || 0)
      : 0;
    const isVedada =
      (cnaeRes.total_encontrados === 0 && (cnaeRes.vedadas_relacionadas?.length ?? 0) > 0) ||
      (Boolean(cnaeRes.provavel_vedado) && (topPermScore < 600 || topVedScore >= 800));
    let cnaeStatus = "ok";
    if (isMei && isVedada) {
      cnaeStatus = "critico";
      addRisk({
        codigo: "RISCO_CNAE_VEDADO_MEI",
        severidade: "critico",
        titulo: "Ocupação consultada pode ser vedada ao MEI",
        resumo:
          `A busca '${cnaeQuery}' aponta vedação no Anexo XI; atuar como MEI em ` +
          "atividade impeditiva gera desenquadramento retroativo para Simples/Presumido.",
        impactoCents: mulScaledHalfUp(fat12mClampedC, "0.06"),
        modulo_origem: "cnae",
        deep_link_fragment: cnaeFrag,
        base_legal: "Resolução CGSN nº 140/2018 Anexo XI e LC nº 123/2006 art. 18-A § 4º",
      });
    } else if (isMei && topMatch !== null && topMatch.art_18b_inss_20) {
      cnaeStatus = "atencao";
      addRisk({
        codigo: "RISCO_ART_18B_INSS_20",
        severidade: "moderado",
        titulo: "Atividade sujeita ao art. 18-B (20% INSS ao tomador PJ)",
        resumo:
          `A ocupação '${topMatch.ocupacao}' exige recolhimento de 20% INSS patronal ` +
          "pelo contratante PJ quando prestada a empresas " +
          "(impacto no preço B2B/licitação).",
        impactoCents: mulScaledHalfUp(fat12mClampedC, params.mei.art_18b_inss_tomador),
        modulo_origem: "cnae",
        deep_link_fragment: cnaeFrag,
        base_legal: "LC nº 123/2006 art. 18-B e Resolução CGSN nº 140/2018 art. 113",
      });
    } else if (topMatch === null) {
      cnaeStatus = "atencao";
    }
    const indCnae =
      topMatch !== null
        ? `${topMatch.cnae} · DAS ${formatBrlFromCents(toCents(topMatch.das_mensal_estimado))}`
        : isVedada
          ? "Vedação identificada"
          : "Sem correspondência exata";
    const resumoCnae =
      topMatch !== null
        ? `Top match: ${topMatch.ocupacao} (${topMatch.cnae})`
        : "Nenhuma ocupação permitida encontrada no Anexo XI para a busca.";
    modulos.push({
      tool_id: "cnae",
      titulo: "1. CNAE & Anexo XI",
      aplicavel: true,
      status: cnaeStatus,
      indicador_chave: indCnae,
      resumo: resumoCnae,
      deep_link_fragment: cnaeFrag,
    });
  }

  // M2: Desenquadramento & MEI -> ME
  let desenqRes = null;
  if (isMei) {
    const fatorRAlc = atividade !== "servicos_anexo_5_fator_r";
    const desenqPayload = {
      categoria: catMei,
      faturamento_acumulado_ano: centsToFixed(fat12mClampedC),
      compras_mercadorias_ano: centsToFixed(comprasC),
      meses_atividade_no_ano: mesesAtividade,
      meses_decorridos: mesesDec,
      despesas_operacionais_anuais: centsToFixed(despesasC),
      anexo_me_destino: anexoMeDest,
      custo_contabilidade_mensal_me: "350.00",
      ano_abertura: anoAbertura,
      fator_r_atingivel: fatorRAlc,
    };
    const desenqFrag = encodeShareFragmentLocal("desenquadramento", refDateIso, desenqPayload);
    desenqRes = evaluateDesenquadramentoMei(desenqPayload, paramsPayload, refDateIso);
    collectMeta(desenqRes);

    let desenqStatus = "ok";
    const estRetroC = toCents(desenqRes.estimativa_simples_retroativo);
    const tol20C = toCents(desenqRes.limite_tolerancia_20);
    const limPropC = toCents(desenqRes.limite_proporcional_ano);
    const dasExcC = toCents(desenqRes.das_excesso_estimado);
    const percLimC = toCents(desenqRes.percentual_limite_atingido);
    const compMei = desenqRes.comparativo_mei_vs_me;
    const custoMeiTotC = toCents(compMei.custo_tributario_total_mei);
    const custoMeTotC = toCents(compMei.custo_tributario_burocratico_total_me);
    const difMeMenosMeiC = toCents(compMei.diferenca_anual_me_menos_mei);

    if (desenqRes.status === "desenquadramento_retroativo") {
      desenqStatus = "critico";
      addRisk({
        codigo: "RISCO_DESENQUADRAMENTO_RETROATIVO",
        severidade: "critico",
        titulo: "Desenquadramento retroativo do MEI (> 120% do teto)",
        resumo:
          `Receita de ${formatBrlFromCents(fat12mClampedC)} ultrapassa o limite com tolerância de 20% ` +
          `(${formatBrlFromCents(tol20C)}), gerando cobrança retroativa ` +
          `estimada de ${formatBrlFromCents(estRetroC)} no Simples.`,
        impactoCents: estRetroC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A §§ 16-18 e Res. CGSN nº 140/2018 art. 115",
      });
    } else if (desenqRes.status === "excesso_ate_20_porcento") {
      desenqStatus = "atencao";
      addRisk({
        codigo: "RISCO_EXCESSO_TETO_MEI_20",
        severidade: "alto",
        titulo: "Excesso do teto MEI na faixa de até 20%",
        resumo:
          `Faturamento em ${formatPctBrFromCents(percLimC)} do teto ` +
          `(${formatBrlFromCents(limPropC)}): exige DAS complementar ` +
          `estimado de ${formatBrlFromCents(dasExcC)} e migração em jan.`,
        impactoCents: dasExcC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A § 16 e Res. CGSN nº 198/2026",
      });
    } else if (percLimC >= 8000n) {
      desenqStatus = "atencao";
      const custoSaltoC = custoMeTotC > custoMeiTotC ? custoMeTotC - custoMeiTotC : 0n;
      addRisk({
        codigo: "RISCO_PROXIMIDADE_TETO_MEI",
        severidade: "moderado",
        titulo: "Faturamento acima de 80% do teto anual do MEI",
        resumo:
          `Consumo atual em ${formatPctBrFromCents(percLimC)} do ` +
          `teto (${formatBrlFromCents(limPropC)}). Planeje notas e ` +
          "eventual transição para evitar estouro abrupto.",
        impactoCents: custoSaltoC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A e LC nº 238/2026",
      });
    }

    if (desenqRes.trava_80_compras_violada) {
      desenqStatus = "critico";
      const pctCompStr =
        desenqRes.percentual_compras_sobre_receita !== null &&
        desenqRes.percentual_compras_sobre_receita !== undefined
          ? formatPctBrFromCents(toCents(desenqRes.percentual_compras_sobre_receita))
          : "> 80%";
      addRisk({
        codigo: "RISCO_TRAVA_80_COMPRAS",
        severidade: "critico",
        titulo: "Violação da trava de 80% de compras de mercadorias",
        resumo:
          `Compras representam ${pctCompStr} da receita bruta, acima do limite ` +
          "legal de 80%, sujeitando o CNPJ a exclusão de ofício do SIMEI.",
        impactoCents: estRetroC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "Resolução CGSN nº 140/2018 art. 105 III e LC nº 123/2006 art. 29 X",
      });
    }

    if (desenqRes.status === "regular" && difMeMenosMeiC < 0n) {
      const econManterMeiC = -difMeMenosMeiC;
      addEconomy({
        codigo: "ECON_MANTER_ENQUADRAMENTO_MEI",
        titulo: "Economia ao preservar o enquadramento no MEI",
        resumo:
          `Permanecer como MEI economiza ${formatBrlFromCents(econManterMeiC)}/ano em DAS ` +
          "e contabilidade frente à migração antecipada para ME do Simples.",
        impactoCents: econManterMeiC,
        modulo_origem: "desenquadramento",
        deep_link_fragment: desenqFrag,
        base_legal: "LC nº 123/2006 art. 18-A vs. art. 18",
      });
    }

    modulos.push({
      tool_id: "desenquadramento",
      titulo: "2. Teto, 80% Compras & MEI → ME",
      aplicavel: true,
      status: desenqStatus,
      indicador_chave: `${formatPctBrFromCents(percLimC)} do teto (${formatBrlFromCents(limPropC)})`,
      resumo: `Status: ${desenqRes.status} · DAS excesso ${formatBrlFromCents(dasExcC)}`,
      deep_link_fragment: desenqFrag,
    });
  }

  // M_FUNC: Checagem de limite de empregados no MEI (art. 18-C)
  const maxEmpregadosMei = Number(params.mei.max_empregados);
  if (isMei && qtdEmp > maxEmpregadosMei) {
    const funcPayload = {
      quantidade_empregados: Math.min(qtdEmp, 5),
      salario_base_por_empregado: centsToFixed(smC),
      piso_salarial_categoria: null,
      vale_transporte_mensal_por_empregado: "0.00",
      outros_beneficios_mensais_por_empregado: "0.00",
      faturamento_mensal_estimado: centsToFixed(fatMensalC),
      incluir_provisao_rescisoria_40_fgts: true,
    };
    const funcFrag = encodeShareFragmentLocal("funcionario", refDateIso, funcPayload);
    let impactEmpC = mulScaledHalfUp(fat12mClampedC, "0.06");
    if (desenqRes !== null) {
      const cMei = toCents(desenqRes.comparativo_mei_vs_me.custo_tributario_total_mei);
      const cMe = toCents(desenqRes.comparativo_mei_vs_me.custo_tributario_burocratico_total_me);
      impactEmpC = cMe > cMei ? cMe - cMei : 0n;
    }
    addRisk({
      codigo: "RISCO_MEI_LIMITE_EMPREGADOS",
      severidade: "critico",
      titulo: `Excesso de empregados para MEI (${qtdEmp} > ${maxEmpregadosMei} permitido em ${params.meta.version})`,
      resumo:
        `Na tabela ${params.meta.version}, o MEI suporta no máximo ` +
        `${maxEmpregadosMei} empregado(s). Manter ${qtdEmp} exige migração para ME.`,
      impactoCents: impactEmpC,
      modulo_origem: "funcionario",
      deep_link_fragment: funcFrag,
      base_legal: "LC nº 123/2006 art. 18-C e LC nº 238/2026",
    });
  }

  // M3: IRPF do MEI no CPF (Lei 15.270/2025)
  if (isMei) {
    const outrosTribC = possuiClt ? salCltC * 12n : 0n;
    const irpfPayload = {
      atividade: atvIrpf,
      receita_bruta_anual: centsToFixed(fat12mClampedC),
      despesas_comprovadas_anuais: centsToFixed(despesasC),
      possui_escrituracao_contabil: possuiEscr,
      outros_rendimentos_tributaveis_anuais: centsToFixed(outrosTribC),
      contribuicao_previdenciaria_anual: "0.00",
      dependentes: depsIrpf,
      outras_deducoes_legais_anuais: "0.00",
      custo_anual_contador_escrituracao: "2400.00",
    };
    const irpfFrag = encodeShareFragmentLocal("irpf-mei", refDateIso, irpfPayload);
    const irpfRes = evaluateIrpfMei(irpfPayload, paramsPayload, refDateIso);
    collectMeta(irpfRes);

    let irpfStatus = "ok";
    const irpfDevidoC = toCents(irpfRes.irpf_anual_devido);
    const parcIsentaC = toCents(irpfRes.parcela_isenta_mei);
    const parcTribC = toCents(irpfRes.parcela_tributavel_mei);
    const econEscrC = toCents(irpfRes.economia_escrituracao_contabil);

    if (irpfDevidoC > 0n) {
      const sevIrpf = irpfDevidoC >= 300000n ? "alto" : "moderado";
      irpfStatus = "atencao";
      addRisk({
        codigo: "RISCO_IRPF_MEI_TRIBUTAVEL",
        severidade: sevIrpf,
        titulo: "IRPF anual devido sobre lucro tributável no CPF",
        resumo:
          `Parcela tributável do MEI em ${formatBrlFromCents(parcTribC)} ` +
          `gera imposto estimado de ${formatBrlFromCents(irpfDevidoC)}/ano.`,
        impactoCents: irpfDevidoC,
        modulo_origem: "irpf-mei",
        deep_link_fragment: irpfFrag,
        base_legal: "Lei nº 9.249/1995 art. 15, LC nº 123/2006 art. 14 e Lei nº 15.270/2025",
      });
    }
    if (irpfRes.escrituracao_contabil_compensa && econEscrC > 0n) {
      addEconomy({
        codigo: "ECON_IRPF_ESCRITURACAO_CONTABIL",
        titulo: "Economia no IRPF com escrituração contábil (DRE)",
        resumo:
          "Com escrituração contábil regular, todo o lucro líquido contábil fica isento, " +
          `gerando economia líquida de ${formatBrlFromCents(econEscrC)}/ano.`,
        impactoCents: econEscrC,
        modulo_origem: "irpf-mei",
        deep_link_fragment: irpfFrag,
        base_legal: "Resolução CGSN nº 140/2018 art. 145 § 1º e LC nº 123/2006 art. 14",
      });
    }
    modulos.push({
      tool_id: "irpf-mei",
      titulo: "7. MEI no IRPF (CPF)",
      aplicavel: true,
      status: irpfStatus,
      indicador_chave: `IRPF ${formatBrlFromCents(irpfDevidoC)}`,
      resumo:
        `Lucro isento: ${formatBrlFromCents(parcIsentaC)} · ` +
        `Tributável: ${formatBrlFromCents(parcTribC)}`,
      deep_link_fragment: irpfFrag,
    });
  }

  // M4: Conflitos CLT, Seguro-Desemprego & Bolsa Família
  if (isMei) {
    const netAnualC = fat12mClampedC - comprasC - despesasC;
    const netMensalRawC = netAnualC > 0n ? divHalfUpBigInt(netAnualC, 12n) : 0n;
    const lucroMensalCapC = netMensalRawC > 5000000n ? 5000000n : netMensalRawC;
    const rendaOutrasFam = centsToFixed(possuiClt ? salCltC : 0n);
    const confPayload = {
      possui_emprego_clt: possuiClt,
      salario_bruto_clt_mensal: centsToFixed(salCltC),
      tipo_mei: tipoMeiPrev,
      demitido_sem_justa_causa_ou_pedindo_seguro: pedindoSd,
      mei_teve_faturamento_recente: fat12mClampedC > 0n,
      recebe_bolsa_familia: recebeBf,
      pessoas_na_familia: 3,
      renda_familiar_outras_fontes_mensal: rendaOutrasFam,
      lucro_mensal_mei_estimado: centsToFixed(lucroMensalCapC),
      socio_titular_outra_empresa: impSocietario,
      possui_filial: false,
      servidor_publico_federal: false,
      servidor_estadual_ou_municipal: false,
      recebe_beneficio_inss_incapacidade_ou_bpc: false,
      pensionista_ou_aposentado_idade: false,
    };
    const confFrag = encodeShareFragmentLocal("conflitos-mei", refDateIso, confPayload);
    const conflitosRes = evaluateConflitosMei(confPayload, paramsPayload, refDateIso);
    collectMeta(conflitosRes);

    let confStatus = "ok";
    if (!conflitosRes.pode_ser_mei) {
      confStatus = "critico";
      let impactImpC = mulScaledHalfUp(fat12mClampedC, "0.06");
      if (desenqRes !== null && toCents(desenqRes.estimativa_simples_retroativo) > 0n) {
        impactImpC = toCents(desenqRes.estimativa_simples_retroativo);
      }
      addRisk({
        codigo: "RISCO_CONFLITO_IMPEDIMENTO_MEI",
        severidade: "critico",
        titulo: "Impedimento legal para permanência como MEI",
        resumo:
          "Participação societária em outra empresa ou cargo vedado impede opção pelo " +
          "SIMEI, exigindo desenquadramento e apuração no Simples/Presumido.",
        impactoCents: impactImpC,
        modulo_origem: "conflitos-mei",
        deep_link_fragment: confFrag,
        base_legal: "LC nº 123/2006 art. 18-A § 4º e Lei nº 8.112/1990 art. 117",
      });
    }
    if (
      conflitosRes.seguro_desemprego_status !== "nao_aplicavel" ||
      conflitosRes.bolsa_familia_status === "regra_protecao_50_pct" ||
      conflitosRes.bolsa_familia_status === "acima_limite_desligamento"
    ) {
      if (confStatus === "ok") confStatus = "atencao";
      addRisk({
        codigo: "RISCO_SEGURO_DESEMPREGO_BOLSA",
        severidade: "alto",
        titulo: "Risco em benefício assistencial ou Seguro-Desemprego",
        resumo:
          "CNPJ MEI ativo pode bloquear Seguro-Desemprego " +
          "(exigindo recurso administrativo com comprovante de inatividade/renda) " +
          "ou reduzir o Bolsa Família.",
        impactoCents: smC * 5n,
        modulo_origem: "conflitos-mei",
        deep_link_fragment: confFrag,
        base_legal: "Lei nº 7.998/1990 art. 3º e Res. CODEFAT / Lei nº 14.601/2023",
      });
    } else if (conflitosRes.status_geral === "atencao" && confStatus === "ok") {
      confStatus = "atencao";
    }

    modulos.push({
      tool_id: "conflitos-mei",
      titulo: "12. Conflitos CLT & Benefícios",
      aplicavel: true,
      status: confStatus,
      indicador_chave: `Status: ${conflitosRes.status_geral}`,
      resumo:
        `Pode ser MEI: ${conflitosRes.pode_ser_mei ? "Sim" : "Não"} · ` +
        `SD: ${conflitosRes.seguro_desemprego_status}`,
      deep_link_fragment: confFrag,
    });
  }

  // M5: Previdência MEI & GPS 1910
  if (isMei) {
    const prevPayload = {
      tipo_mei: tipoMeiPrev,
      sexo: "feminino",
      idade_atual: 35,
      filiado_antes_ec103_2019: true,
      contribuicoes_em_dia_total: contribInss,
      meses_sem_contribuir_recentes: mesesSemInss,
      meses_das_atrasados_ou_perdoados_lc238: mesesPerdoados,
      meses_a_complementar_gps_1910: 12,
      possui_outra_contribuicao_inss: possuiClt,
      salario_contribuicao_externo_mensal: centsToFixed(salCltC),
    };
    const prevFrag = encodeShareFragmentLocal("previdencia-mei", refDateIso, prevPayload);
    const prevRes = evaluatePrevidenciaMei(prevPayload, paramsPayload, refDateIso);
    collectMeta(prevRes);

    let prevStatus = "ok";
    if (
      prevRes.status_qualidade_segurado === "perda_qualidade_segurado" ||
      prevRes.status_qualidade_segurado === "sem_contribuicoes_validas"
    ) {
      prevStatus = "atencao";
      addRisk({
        codigo: "RISCO_PERDA_QUALIDADE_SEGURADO_INSS",
        severidade: "alto",
        titulo: "Risco de perda da qualidade de segurado no INSS",
        resumo:
          `Status '${prevRes.status_qualidade_segurado}' compromete auxílio-doença, ` +
          "salário-maternidade e pensão até recomposição da carência em dia.",
        impactoCents: smC * 12n,
        modulo_origem: "previdencia-mei",
        deep_link_fragment: prevFrag,
        base_legal: "Lei nº 8.213/1991 arts. 15 e 25 e IN PRES/INSS nº 188/2025",
      });
    }
    if (mesesPerdoados > 0) {
      if (prevStatus === "ok") prevStatus = "atencao";
      addRisk({
        codigo: "RISCO_MESES_PERDOADOS_NAO_CONTAM_INSS",
        severidade: "moderado",
        titulo: "Meses atrasados ou perdoados na LC 238 não contam para INSS",
        resumo:
          `${mesesPerdoados} mês(es) em atraso/remidos exigem regularização de ` +
          "contribuição previdenciária para compor carência.",
        impactoCents: mulScaledHalfUp(BigInt(mesesPerdoados) * smC, "0.20"),
        modulo_origem: "previdencia-mei",
        deep_link_fragment: prevFrag,
        base_legal: "LC nº 238/2026 art. 5º e Lei nº 8.212/1991 art. 21 §§ 2º-3º",
      });
    }

    modulos.push({
      tool_id: "previdencia-mei",
      titulo: "9. Previdência & INSS MEI",
      aplicavel: true,
      status: prevStatus,
      indicador_chave: `Qualidade: ${prevRes.status_qualidade_segurado}`,
      resumo:
        `INSS no DAS: ${formatBrlFromCents(toCents(prevRes.inss_das_mensal))}/mês · ` +
        `GPS 1910: ${formatBrlFromCents(toCents(prevRes.gps_1910_mensal))}/mês`,
      deep_link_fragment: prevFrag,
    });
  }

  // M6: Nanoempreendedor (LC 214/2025) x MEI x ME
  if (enquadramento === "mei_geral" && fat12mClampedC > 0n && fat12mClampedC <= 8100000n) {
    const nanoPayload = {
      atividade: atvNano,
      receita_bruta_anual: centsToFixed(fat12mClampedC),
      despesas_comprovadas_anuais: centsToFixed(despesasC),
      precisa_emitir_nf_pj_b2b: pctB2bC >= 5000n,
      profissao_regulamentada_ou_socio_pj: impSocietario,
      plano_inss_autonomo: "simplificado_11",
      anexo_me: anexoAll,
      custo_contabilidade_me_mensal: "250.00",
      dependentes_irpf: depsIrpf,
    };
    const nanoFrag = encodeShareFragmentLocal("nanoempreendedor", refDateIso, nanoPayload);
    const nanoRes = evaluateNanoempreendedor(nanoPayload, paramsPayload, refDateIso);
    collectMeta(nanoRes);

    const econNanoC = toCents(nanoRes.economia_anual_vs_melhor_alternativa_elegivel);
    if (nanoRes.enquadramento_recomendado === "nanoempreendedor_cpf" && econNanoC > 0n) {
      addEconomy({
        codigo: "ECON_NANOEMPREENDEDOR_2027",
        titulo: "Nanoempreendedor (CPF — LC 214/2025) supera MEI na faixa atual",
        resumo:
          "Pela receita anual <= 50% do teto MEI e perfil sem exigência B2B, o regime " +
          "Nanoempreendedor gera ganho líquido estimado de " +
          `${formatBrlFromCents(econNanoC)}/ano.`,
        impactoCents: econNanoC,
        modulo_origem: "nanoempreendedor",
        deep_link_fragment: nanoFrag,
        base_legal: "LC nº 214/2025 art. 9º § 1º",
      });
    }
    modulos.push({
      tool_id: "nanoempreendedor",
      titulo: "18. Nanoempreendedor x MEI x ME",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Recomendado: ${nanoRes.enquadramento_recomendado}`,
      resumo: `Renda líquida anual: ${formatBrlFromCents(toCents(nanoRes.renda_liquida_recomendada_anual))}`,
      deep_link_fragment: nanoFrag,
    });
  }

  // M7: Otimizador Fator R (>= 28%)
  if (atividade === "servicos_anexo_5_fator_r" && fatMensalC > 0n) {
    const folha12mEstC = (folhaEmpC + proLaboreC) * 12n;
    const frPayload = {
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      folha_12m_atual: centsToFixed(folha12mEstC),
      folha_empregados_mensal: centsToFixed(folhaEmpC),
      pro_labore_atual_mensal: proLaboreC > 0n ? centsToFixed(proLaboreC) : null,
      dependentes_irpf: depsIrpf,
    };
    const frFrag = encodeShareFragmentLocal("fator-r", refDateIso, frPayload);
    const frRes = evaluateFatorRMe(frPayload, paramsPayload, refDateIso);
    collectMeta(frRes);

    let frStatus = "ok";
    const econFrC = toCents(frRes.economia_anual_fator_r);
    const plOtimoC = toCents(frRes.pro_labore_otimo_mensal);
    const frAtualPctC = toCents(frRes.fator_r_atual_pct);
    if (!frRes.ja_atinge_fator_r_atual && frRes.fator_r_compensa) {
      frStatus = "atencao";
      addRisk({
        codigo: "RISCO_FATOR_R_ABAIXO_28",
        severidade: "alto",
        titulo: "Fator R abaixo de 28% mantém tributação no Anexo V (15,5%+)",
        resumo:
          `Folha atual em ${formatPctBrFromCents(frAtualPctC)} da receita ` +
          "mantém o DAS no Anexo V; ajustar pró-labore ótimo de " +
          `${formatBrlFromCents(plOtimoC)}/mês destrava Anexo III.`,
        impactoCents: econFrC,
        modulo_origem: "fator-r",
        deep_link_fragment: frFrag,
        base_legal: "LC nº 123/2006 art. 18 § 5º-J e Lei nº 15.270/2025",
      });
      addEconomy({
        codigo: "ECON_FATOR_R_ANEXO_III",
        titulo: "Economia anual com Fator R (Anexo V → Anexo III)",
        resumo:
          `Elevar pró-labore para ${formatBrlFromCents(plOtimoC)}/mês ` +
          `reduz a carga combinada em ${formatBrlFromCents(econFrC)}/ano.`,
        impactoCents: econFrC,
        modulo_origem: "fator-r",
        deep_link_fragment: frFrag,
        base_legal: "LC nº 123/2006 art. 18 § 5º-J e Resolução CGSN nº 140/2018",
      });
    }
    modulos.push({
      tool_id: "fator-r",
      titulo: "8. Fator R (Anexo V → III)",
      aplicavel: true,
      status: frStatus,
      indicador_chave: `Fator R: ${formatPctBrFromCents(frAtualPctC)}`,
      resumo:
        `Anexo recomendado: ${frRes.anexo_recomendado} · ` +
        `Economia ${formatBrlFromCents(econFrC)}/ano`,
      deep_link_fragment: frFrag,
    });
  }

  const meOuEstouro = !isMei || (desenqRes !== null && desenqRes.status !== "regular");

  // M8: Segregação PGDAS-D (Monofásico / ICMS-ST / ISS Retido)
  if (meOuEstouro && pctStMonoC > 0n && fatMensalC > 0n) {
    const recSegC = divHalfUpBigInt(fatMensalC * pctStMonoC, 10000n);
    const recNormC = fatMensalC > recSegC ? fatMensalC - recSegC : 0n;
    const isComInd = anexoAll === "anexo_1" || anexoAll === "anexo_2";
    const segPayload = {
      anexo: anexoAll,
      rbt12_atual: centsToFixed(fat12mClampedC),
      receita_tributacao_normal_mensal: centsToFixed(recNormC),
      receita_monofasico_pis_cofins_mensal: "0.00",
      receita_icms_st_mensal: isComInd ? centsToFixed(recSegC) : "0.00",
      receita_monofasico_e_icms_st_mensal: "0.00",
      receita_iss_retido_mensal: isComInd ? "0.00" : centsToFixed(recSegC),
      meses_retroativos_recuperacao: 60,
      taxa_honorarios_recuperacao_pct: "0.00",
    };
    const segFrag = encodeShareFragmentLocal("segregacao-pgdas", refDateIso, segPayload);
    const segRes = evaluateSegregacaoPgdas(segPayload, paramsPayload, refDateIso);
    collectMeta(segRes);

    const segEconAnualC = toCents(segRes.economia_anual);
    const segEconMensalC = toCents(segRes.economia_mensal);
    const segRecupC = toCents(segRes.recuperacao_liquida_estimada);
    if (segEconAnualC > 0n) {
      addEconomy({
        codigo: "ECON_SEGREGACAO_PGDAS",
        titulo: "Segregação PGDAS-D (ST/Monofásico/ISS Retido) + 5 anos",
        resumo:
          `Reduz o DAS em ${formatBrlFromCents(segEconAnualC)}/ano e permite pedir ` +
          `restituição retroativa de até ${formatBrlFromCents(segRecupC)} (60 meses).`,
        impactoCents: segEconAnualC,
        modulo_origem: "segregacao-pgdas",
        deep_link_fragment: segFrag,
        base_legal: "LC nº 123/2006 art. 18 § 4º-A I, Res. CGSN 140 art. 25-A e CTN art. 168",
      });
    }
    modulos.push({
      tool_id: "segregacao-pgdas",
      titulo: "16. Segregação PGDAS-D",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Economia ${formatBrlFromCents(segEconMensalC)}/mês`,
      resumo: `Recuperação 60m: ${formatBrlFromCents(segRecupC)}`,
      deep_link_fragment: segFrag,
    });
  }

  // M9: Simples Nacional vs Lucro Presumido
  if (meOuEstouro && fatMensalC > 0n) {
    const plSvpC = proLaboreC > 0n ? proLaboreC : smC;
    const svpPayload = {
      atividade: atvSvp,
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      folha_mensal_empregados: centsToFixed(folhaEmpC),
      pro_labore_mensal: centsToFixed(plSvpC),
      aliquota_iss_municipal_pct: "5.00",
      aliquota_icms_efetiva_pct: "4.00",
      aliquota_rat_pct: "2.00",
      custo_contabilidade_simples_mensal: "250.00",
      custo_contabilidade_presumido_mensal: "600.00",
    };
    const svpFrag = encodeShareFragmentLocal("simples-vs-presumido", refDateIso, svpPayload);
    const svpRes = evaluateSimplesVsPresumido(svpPayload, paramsPayload, refDateIso);
    collectMeta(svpRes);

    const econSvpAnualC = toCents(svpRes.economia_anual_melhor_regime);
    if (svpRes.regime_recomendado === "lucro_presumido" && econSvpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_MIGRAR_LUCRO_PRESUMIDO",
        titulo: "Lucro Presumido supera Simples Nacional no perfil atual",
        resumo:
          "Considerando folha/CPP e alíquotas efetivas, o Lucro Presumido economiza " +
          `${formatBrlFromCents(econSvpAnualC)}/ano frente ao Simples.`,
        impactoCents: econSvpAnualC,
        modulo_origem: "simples-vs-presumido",
        deep_link_fragment: svpFrag,
        base_legal: "Leis nº 9.249/1995, 9.430/1996 e 9.718/1998 vs. LC nº 123/2006",
      });
    } else if (svpRes.regime_recomendado === "simples_nacional" && econSvpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_REGIME_ME_DESTINO_OTIMO",
        titulo: "Permanecer no Simples Nacional é mais econômico que Presumido",
        resumo:
          `O ${svpRes.simples_nacional.anexo_aplicado} economiza ` +
          `${formatBrlFromCents(econSvpAnualC)}/ano comparado ao Lucro Presumido.`,
        impactoCents: econSvpAnualC,
        modulo_origem: "simples-vs-presumido",
        deep_link_fragment: svpFrag,
        base_legal: "LC nº 123/2006 art. 18 e Anexo aplicável",
      });
    }
    modulos.push({
      tool_id: "simples-vs-presumido",
      titulo: "17. Simples x Lucro Presumido",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Melhor: ${svpRes.regime_recomendado}`,
      resumo:
        `Simples ${formatBrlFromCents(toCents(svpRes.simples_nacional.custo_total_mensal))}/mês ` +
        `x Presumido ${formatBrlFromCents(toCents(svpRes.lucro_presumido.custo_total_mensal))}/mês`,
      deep_link_fragment: svpFrag,
    });
  }

  // M10: Reforma Tributária ME (DAS vs Híbrido IBS/CBS)
  if (meOuEstouro && fatMensalC > 0n) {
    const refPayload = {
      anexo: anexoMeDest,
      faturamento_mensal: centsToFixed(fatMensalC),
      rbt12_atual: centsToFixed(fat12mClampedC),
      percentual_vendas_b2b: centsToFixed(pctB2bC),
      percentual_insumos_com_credito: "25.00",
      fase_reforma: "vigente_2027_2028",
      aliquota_iva_personalizada_pct: null,
      custo_contabilidade_extra_hibrido_mensal: "350.00",
    };
    const refFrag = encodeShareFragmentLocal("reforma-tributaria", refDateIso, refPayload);
    const refRes = evaluateReformaTributariaMe(refPayload, paramsPayload, refDateIso);
    collectMeta(refRes);

    const saldoB2bAnualC = toCents(refRes.saldo_competitivo_b2b_anual);
    if (refRes.regime_recomendado === "simples_hibrido_fora_das" && saldoB2bAnualC > 0n) {
      addEconomy({
        codigo: "ECON_REFORMA_HIBRIDO_B2B",
        titulo: "Opção Híbrida IBS/CBS melhora competitividade B2B",
        resumo:
          `Com ${formatPctBrFromCents(pctB2bC)} B2B, recolher IBS/CBS por fora gera ` +
          `saldo competitivo de ${formatBrlFromCents(saldoB2bAnualC)}/ano.`,
        impactoCents: saldoB2bAnualC,
        modulo_origem: "reforma-tributaria",
        deep_link_fragment: refFrag,
        base_legal: "EC nº 132/2023, LC nº 214/2025 e Res. CGSN nº 190/2026",
      });
    }
    modulos.push({
      tool_id: "reforma-tributaria",
      titulo: "10. Reforma 2027 (IBS/CBS)",
      aplicavel: true,
      status: "ok",
      indicador_chave: `Recomendado: ${refRes.regime_recomendado}`,
      resumo: `Saldo competitivo B2B: ${formatBrlFromCents(saldoB2bAnualC)}/ano`,
      deep_link_fragment: refFrag,
    });
  }

  // M11: Exportação de Serviços MEI & ME
  if (exporta && fatMensalC >= 100n) {
    const porteExp = isMei
      ? "mei"
      : atividade === "servicos_anexo_5_fator_r"
        ? "me_anexo_5"
        : "me_anexo_3";
    const valorUsdC = divHalfUpBigInt(fatMensalC * 100n, 580n);
    const expPayload = {
      porte: porteExp,
      ocupacao_consulta: cnaeQuery,
      moeda: "USD",
      valor_mensal_moeda_estrangeira: centsToFixed(valorUsdC),
      cotacao_cambio: "5.80",
      spread_cambio_pct: "1.00",
      tarifa_fixa_remessa_brl: "0.00",
      iof_cambio_pct: "0.00",
      resultado_verificado_no_exterior: true,
      rbt12_atual: centsToFixed(fat12mClampedC),
      pro_labore_mensal: proLaboreC > 0n ? centsToFixed(proLaboreC) : null,
      custo_contabilidade_mensal: isMei ? "0.00" : "350.00",
    };
    const expFrag = encodeShareFragmentLocal("exportacao-servicos", refDateIso, expPayload);
    const expRes = evaluateExportacaoServicos(expPayload, paramsPayload, catalog, refDateIso);
    collectMeta(expRes);

    const econExpAnualC = toCents(expRes.economia_tributaria_exportacao_anual);
    if (econExpAnualC > 0n) {
      addEconomy({
        codigo: "ECON_EXPORTACAO_ISENCAO_DAS",
        titulo: "Segregação de exportação de serviços (ISENTO ISS/PIS/COFINS)",
        resumo:
          "Aplicando imunidade/isenção para resultado no exterior, a economia no DAS é " +
          `de ${formatBrlFromCents(econExpAnualC)}/ano.`,
        impactoCents: econExpAnualC,
        modulo_origem: "exportacao-servicos",
        deep_link_fragment: expFrag,
        base_legal: "LC nº 116/2003 art. 2º e LC nº 123/2006 art. 18 § 14",
      });
    }
    modulos.push({
      tool_id: "exportacao-servicos",
      titulo: "11. Exportação de Serviços",
      aplicavel: true,
      status: expRes.ocupacao_vedada_mei ? "atencao" : "ok",
      indicador_chave: `Economia ${formatBrlFromCents(econExpAnualC)}/ano`,
      resumo: `Alíquota exportação: ${formatPctBrFromCents(toCents(expRes.aliquota_efetiva_exportacao_pct))}`,
      deep_link_fragment: expFrag,
    });
  }

  // M12: Vender para o Governo (Compras Públicas / Contrata+Brasil)
  if (vendeGov) {
    const porteGov =
      enquadramento === "mei_caminhoneiro"
        ? "mei_caminhoneiro"
        : isMei
          ? "mei"
          : "me";
    const objGov =
      atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas"
        ? "bens_comuns"
        : "servicos_comuns";
    const govPayload = {
      porte_empresa: porteGov,
      categoria_mei: catMei,
      objeto: objGov,
      modalidade: "nao_sei",
      valor_estimado_item_ou_contrato: "30000.00",
      faturamento_acumulado_ano: centsToFixed(fat12mClampedC),
      meses_atividade_no_ano: mesesAtividade,
      custo_execucao_estimado: "0.00",
      objeto_divisivel_bens: false,
    };
    const govFrag = encodeShareFragmentLocal("compras-publicas", refDateIso, govPayload);
    const govRes = evaluateComprasPublicasMei(govPayload, paramsPayload, refDateIso);
    collectMeta(govRes);

    if (govRes.enquadra_exclusivo_mei_art48_iv || govRes.enquadra_exclusivo_me_epp_art48_i) {
      addEconomy({
        codigo: "ECON_COMPRAS_PUBLICAS_EXCLUSIVO",
        titulo: "Elegibilidade a editais exclusivos e Contrata+Brasil",
        resumo:
          "Perfil habilitado às faixas exclusivas do art. 48 LC 123/2006 e " +
          "Contrata+Brasil (referência R$ 4.500,00 de margem sobre contrato de R$ 30k).",
        impactoCents: 450000n,
        modulo_origem: "compras-publicas",
        deep_link_fragment: govFrag,
        base_legal: "Lei nº 14.133/2021 e LC nº 123/2006 art. 48 I/IV (LC 238/2026)",
      });
    }
    const govStatus =
      govRes.impacto_teto_mei === "excede_ate_20_porcento" ||
      govRes.impacto_teto_mei === "desenquadramento_retroativo"
        ? "atencao"
        : "ok";
    modulos.push({
      tool_id: "compras-publicas",
      titulo: "6. Compras Públicas & PNCP",
      aplicavel: true,
      status: govStatus,
      indicador_chave: `Contrata+Brasil: ${govRes.elegivel_contratamais_brasil ? "Sim" : "Não"}`,
      resumo: govRes.rota_recomendada,
      deep_link_fragment: govFrag,
    });
  }

  // M13: Parcelamento de Dívidas & Exclusão
  if (dividaDasC > 0n) {
    const folhaParcSumC = folhaEmpC + proLaboreC;
    const folhaParcCapC = folhaParcSumC > 20000000n ? 20000000n : folhaParcSumC;
    const fatParcEstC = fatMensalC > 0n ? fatMensalC : 1000000n;
    const parcPayload = {
      porte: isMei ? "mei" : "me",
      valor_principal_das: centsToFixed(dividaDasC),
      dias_atraso: 180,
      selic_anual_pct: null,
      inscrito_divida_ativa_pgfn: false,
      capacidade_pagamento_pgfn: "c_baixa",
      recebeu_termo_exclusao: recebeuTermo,
      faturamento_mensal_atual: centsToFixed(fatParcEstC),
      atividade_empresa: atvSvp,
      folha_mensal_total: centsToFixed(folhaParcCapC),
      aliquota_iss_ou_icms_pct: "5.00",
    };
    const parcFrag = encodeShareFragmentLocal("parcelamento-dividas", refDateIso, parcPayload);
    const parcRes = evaluateParcelamentoDividas(parcPayload, paramsPayload, refDateIso);
    collectMeta(parcRes);

    const saltoC = toCents(parcRes.salto_tributario_anual_exclusao);
    const divConsC = toCents(parcRes.divida_consolidada_total);
    const econParcC = toCents(parcRes.economia_maxima_estimada);
    let parcStatus;
    if (recebeuTermo) {
      addRisk({
        codigo: "RISCO_TERMO_EXCLUSAO_SIMPLES",
        severidade: "critico",
        titulo: "Termo de Exclusão do Simples Nacional (prazo de 30 dias)",
        resumo:
          "A não regularização no prazo legal provoca exclusão de ofício com salto " +
          `tributário anual estimado de ${formatBrlFromCents(saltoC)}.`,
        impactoCents: saltoC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "LC nº 123/2006 arts. 17 V e 29-31",
      });
      parcStatus = "critico";
    } else {
      addRisk({
        codigo: "RISCO_DIVIDA_DAS_ATRASO",
        severidade: "alto",
        titulo: "Débitos de DAS em atraso expõem CNPJ a exclusão futura",
        resumo:
          `Dívida consolidada estimada em ${formatBrlFromCents(divConsC)}; ` +
          "inadimplência recorrente bloqueia CND e motiva Termo de Exclusão.",
        impactoCents: saltoC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "LC nº 123/2006 art. 21 §§ 15-24 e Lei nº 9.430/1996 art. 61",
      });
      parcStatus = "atencao";
    }

    if (econParcC > 0n) {
      addEconomy({
        codigo: "ECON_PARCELAMENTO_TRANSACAO_PGFN",
        titulo: "Desconto em transação/parcelamento PGFN frente à cobrança cheia",
        resumo:
          `Modalidade recomendada (${parcRes.modalidade_recomendada}) pode abater até ` +
          `${formatBrlFromCents(econParcC)} em multas/juros.`,
        impactoCents: econParcC,
        modulo_origem: "parcelamento-dividas",
        deep_link_fragment: parcFrag,
        base_legal: "Lei nº 13.988/2020 (Transação Tributária PGFN)",
      });
    }

    modulos.push({
      tool_id: "parcelamento-dividas",
      titulo: "20. Dívidas DAS & Exclusão",
      aplicavel: true,
      status: parcStatus,
      indicador_chave: `Consolidado: ${formatBrlFromCents(divConsC)}`,
      resumo: `Recomendado: ${parcRes.modalidade_recomendada}`,
      deep_link_fragment: parcFrag,
    });
  }

  // M14: Calendário de Obrigações (sempre executado)
  const isComIndCal =
    atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas";
  const calPayload = {
    porte_perfil: enquadramento,
    ano_calendario: anoCal,
    possui_empregado: qtdEmp > 0,
    atividade_comercio_icms: isComIndCal,
    atividade_servicos_iss: !isComIndCal,
    optante_hibrido_ibs_cbs: false,
    vende_para_governo: vendeGov,
    sujeito_fator_r: atividade === "servicos_anexo_5_fator_r",
    possui_perdao_lc238: isMei && mesesPerdoados > 0,
    dias_antecedencia_alerta: 3,
    incluir_alerta_vespera: true,
  };
  const calFrag = encodeShareFragmentLocal("calendario-obrigacoes", refDateIso, calPayload);
  const calRes = evaluateCalendarioObrigacoes(calPayload, paramsPayload, refDateIso);
  collectMeta(calRes);

  const maedMinC = toCents(calRes.multa_minima_declaracao_atraso);
  if (calRes.eventos_criticos > 0) {
    addRisk({
      codigo: "RISCO_OBRIGACOES_DET_NFSE_2027",
      severidade: "baixo",
      titulo: "Agenda de obrigações críticas (DAS, DASN/DEFIS, DET & NFS-e)",
      resumo:
        `${calRes.eventos_criticos} marco(s) crítico(s) em ${calRes.ano_calendario} ` +
        `(multa mínima por atraso na declaração: ${formatBrlFromCents(maedMinC)}).`,
      impactoCents: maedMinC,
      modulo_origem: "calendario-obrigacoes",
      deep_link_fragment: calFrag,
      base_legal: "Res. CGSN nº 140/2018 e Decreto nº 11.905/2024 (DET)",
    });
  }
  modulos.push({
    tool_id: "calendario-obrigacoes",
    titulo: "23. Calendário .ics, DET & NFS-e",
    aplicavel: true,
    status: "ok",
    indicador_chave: `${calRes.total_eventos} eventos (${calRes.eventos_criticos} críticos)`,
    resumo: `DAS-MEI ref.: ${formatBrlFromCents(toCents(calRes.das_mensal_estimado_mei))}/mês`,
    deep_link_fragment: calFrag,
  });

  // Ranqueamento determinístico
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const todosRiscosSorted = [...riscos].sort((a, b) => {
    const dr = RAIO_X_SEV_RANK[b.severidade] - RAIO_X_SEV_RANK[a.severidade];
    if (dr !== 0) return dr;
    if (b._impactCents !== a._impactCents) return b._impactCents > a._impactCents ? 1 : -1;
    return cmpStr(a.codigo, b.codigo);
  });
  const todasEconomiasSorted = [...economias].sort((a, b) => {
    if (b._impactCents !== a._impactCents) return b._impactCents > a._impactCents ? 1 : -1;
    const dr = RAIO_X_SEV_RANK[b.severidade] - RAIO_X_SEV_RANK[a.severidade];
    if (dr !== 0) return dr;
    return cmpStr(a.codigo, b.codigo);
  });

  const stripPrivate = (arr) =>
    arr.map(({ _impactCents, ...publicFields }) => publicFields);

  const todosRiscos = stripPrivate(todosRiscosSorted);
  const todasEconomias = stripPrivate(todasEconomiasSorted);
  const top3RiscosSorted = todosRiscosSorted.slice(0, 3);
  const top3EconomiasSorted = todasEconomiasSorted.slice(0, 3);
  const top3Riscos = stripPrivate(top3RiscosSorted);
  const top3Economias = stripPrivate(top3EconomiasSorted);

  let riscoTop3C = 0n;
  for (const r of top3RiscosSorted) riscoTop3C += r._impactCents;
  let econTop3C = 0n;
  for (const e of top3EconomiasSorted) econTop3C += e._impactCents;

  let score = 100;
  for (const r of todosRiscosSorted) {
    score -= RAIO_X_SEV_DEDUCTION[r.severidade];
  }
  score = Math.max(0, Math.min(100, score));

  const hasCrit = todosRiscosSorted.some((r) => r.severidade === "critico");
  const hasAlto = todosRiscosSorted.some((r) => r.severidade === "alto");
  const saudeGeral =
    hasCrit || score < 50 ? "critico" : hasAlto || score < 80 ? "atencao" : "saudavel";

  const seenPrazos = new Set();
  const prazosUnicos = [];
  for (const p of subPrazos) {
    const key = `${p.descricao}::${p.data_limite || ""}`;
    if (!seenPrazos.has(key)) {
      seenPrazos.add(key);
      prazosUnicos.push(p);
    }
  }
  const proximosPrazos = prazosUnicos.slice(0, 6);

  const baseCits = [
    {
      norma: "LC nº 123/2006",
      dispositivo: "arts. 18, 18-A, 18-B, 18-C, 29-31 e 48",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo: "Estatuto Nacional da Microempresa, EPP e Microempreendedor Individual.",
    },
    {
      norma: "LC nº 238/2026 e Res. CGSN nº 190/195/196/198/2026",
      dispositivo: "Transição 2026-2028 e reforma tributária do Simples/MEI",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo: "Parâmetros versionados de teto, 2 empregados, perdão federal e opções híbridas.",
    },
  ];
  const seenCits = new Set();
  const fundamentoLegal = [];
  for (const cit of [...baseCits, ...subCitations]) {
    const ck = `${cit.norma}::${cit.dispositivo}`;
    if (!seenCits.has(ck)) {
      seenCits.add(ck);
      fundamentoLegal.push(cit);
    }
    if (fundamentoLegal.length >= 12) break;
  }

  const seenAcoes = new Set();
  const passosPraticos = [];
  for (const r of top3Riscos) {
    passosPraticos.push({
      ordem: passosPraticos.length + 1,
      canal: `Módulo mei-br (${r.modulo_origem})`,
      acao: `Tratar risco [${r.severidade.toUpperCase()}]: ${r.titulo}`,
      documentos_sugeridos: [r.base_legal],
      url_oficial: `https://vstiago.github.io/mei-br/${r.deep_link_fragment}`,
    });
  }
  for (const e of top3Economias) {
    const valC = toCents(e.impacto_financeiro_anual_brl);
    passosPraticos.push({
      ordem: passosPraticos.length + 1,
      canal: `Módulo mei-br (${e.modulo_origem})`,
      acao: `Capturar economia de ${formatBrlFromCents(valC)}/ano: ${e.titulo}`,
      documentos_sugeridos: [e.base_legal],
      url_oficial: `https://vstiago.github.io/mei-br/${e.deep_link_fragment}`,
    });
  }
  const nfPf2027Ativo = isMei && Boolean(params.nf_regras?.obriga_nf_pf) && pctB2bC < 10000n;
  if (nfPf2027Ativo && passosPraticos.length < 10) {
    let catPreco;
    if (enquadramento === "mei_caminhoneiro") {
      catPreco =
        atividade === "comercio" || atividade === "industria" || atividade === "transporte_cargas"
          ? "caminhoneiro_icms"
          : "caminhoneiro_iss";
    } else if (
      atividade === "comercio" ||
      atividade === "industria" ||
      atividade === "transporte_cargas"
    ) {
      catPreco = "comercio_industria";
    } else {
      catPreco = "servicos";
    }
    let tipoOpPreco;
    if (atividade === "comercio" || atividade === "industria") {
      tipoOpPreco = "comercio_industria_icms";
    } else if (atividade === "transporte_cargas") {
      tipoOpPreco = "transporte_intermunicipal_cargas";
    } else {
      tipoOpPreco = "servicos_iss";
    }
    const tipoClientePreco = pctB2bC > 0n ? "misto_pf_pj" : "pessoa_fisica";
    const precoFrag = encodeShareFragmentLocal("preco-nfse", refDateIso, {
      categoria_mei: catPreco,
      tipo_operacao: tipoOpPreco,
      tipo_cliente: tipoClientePreco,
    });
    const acaoPf =
      "Revisar regra NF PF 2027 (CGSN 190/195/196, art. 106-C), separar PF x PJ no " +
      "Livro-Caixa (sem duplicar notas individuais) e configurar lembretes mensais " +
      "no Calendário .ics caso opte pela nota consolidada mensal.";
    seenAcoes.add(acaoPf);
    passosPraticos.push({
      ordem: passosPraticos.length + 1,
      canal: "Roteador Preço & NF (Ferramenta 5)",
      acao: acaoPf,
      documentos_sugeridos: [
        "LC nº 123/2006 art. 26 § 6º II; Res. CGSN 190/195/196",
        "Extratos bancários e Livro-Caixa 2027 (zero-PII)",
      ],
      url_oficial: `https://vstiago.github.io/mei-br/${precoFrag}`,
    });
  }
  for (const st of subSteps) {
    if (passosPraticos.length >= 10) break;
    if (!seenAcoes.has(st.acao)) {
      seenAcoes.add(st.acao);
      passosPraticos.push({
        ordem: passosPraticos.length + 1,
        canal: st.canal,
        acao: st.acao,
        documentos_sugeridos: st.documentos_sugeridos,
        url_oficial: st.url_oficial,
      });
    }
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Diagnóstico calculado com parâmetros provisórios (${params.meta.version}, vigência ` +
        `${refDateIso}). Confirme sanção/vigência final antes de alterar enquadramento.`,
    );
  }
  if (saudeGeral === "critico") {
    alertas.push(
      `ATENÇÃO CRÍTICA: Score ${score}/100 com ${todosRiscos.length} risco(s) apontado(s). ` +
        "Priorize os Top 3 Riscos Urgentes para evitar exclusão retroativa ou multas.",
    );
  } else if (saudeGeral === "atencao") {
    alertas.push(
      `Estado de atenção (Score ${score}/100): acompanhe prazos fiscais e avalie as ` +
        "economias identificadas antes do próximo fechamento de competência.",
    );
  } else {
    alertas.push(
      `Saúde fiscal regular (Score ${score}/100): mantenha DAS, DET e Relatório Mensal ` +
        "em dia e monitore periodicamente os limites anuais.",
    );
  }
  if (pctStMonoC > 0n && isMei && desenqRes !== null && desenqRes.status === "regular") {
    alertas.push(
      "No MEI regular o DAS é fixo, portanto a segregação PGDAS-D passa a gerar " +
        "economia direta apenas em caso de migração ou desenquadramento para ME.",
    );
  }
  if (nfPf2027Ativo) {
    let transitoSuffix = "";
    if (atividade === "comercio" || atividade === "industria") {
      transitoSuffix =
        " No comércio/indústria, remessas com trânsito físico (Correios/transportadora) " +
        "exigem NF-e/NFA-e na SEFAZ mesmo sem pedido PF.";
    } else if (atividade === "transporte_cargas") {
      transitoSuffix =
        " No transporte intermunicipal/interestadual de cargas, verifique " +
        "CT-e/MDF-e/NFA-e em trânsito na SEFAZ.";
    } else if (atividade === "transporte_passageiros") {
      transitoSuffix =
        " No transporte de passageiros, trajetos municipais (ISS) usam o Emissor Nacional " +
        "NFS-e e trajetos intermunicipais/interestaduais (ICMS) seguem documento estadual " +
        "da SEFAZ (CT-e OS, BP-e ou NFA-e conforme a UF).";
    }
    alertas.push(
      "NF Pessoa Física 2027+ (LC nº 123/2006 art. 26 § 6º II, alterada pela LC nº 214/2025; " +
        "Res. CGSN nº 140/2018 arts. 106 e 106-C (redação Res. CGSN nº 190/195/196/2026)): " +
        "separe PF x PJ no Livro-Caixa — nota individual é obrigatória para PJ e para PF que " +
        "solicitar (sem duplicar na consolidada). Prazo da consolidada mensal: último dia do " +
        "próprio mês da operação (não dia 20); DASN-SIMEI como DF-e aplica-se às operações de " +
        `2027+ entregues a partir de 2028 (não maio/2027).${transitoSuffix} Ressalva: manuais ` +
        "e notas técnicas operacionais da RFB, do CGSN e das SEFAZs ainda estão pendentes.",
    );
  }

  const linhasMinuta = [
    "DOSSIE UNIFICADO RAIO-X MEI/ME (ZERO-PII) — ENCAMINHAMENTO AO CONTADOR",
    "Identificacao: [PREENCHER NOME/RAZAO SOCIAL E CNPJ APENAS FORA DA FERRAMENTA]",
    `Tabela normativa: ${params.meta.version} (ref. ${refDateIso}) | ` +
      `Perfil: ${RAIO_X_ENQUADRAMENTO_LABELS[enquadramento]} | ` +
      `Atividade: ${RAIO_X_ATIVIDADE_LABELS[atividade]}`,
    `Receita bruta 12m: ${formatBrlFromCents(fat12mClampedC)} (${formatBrlFromCents(fatMensalC)}/mes) | ` +
      `Compras/ano: ${formatBrlFromCents(comprasC)} | Despesas/ano: ${formatBrlFromCents(despesasC)}`,
    `Score Saude Fiscal: ${score}/100 (${saudeGeral.toUpperCase()}) | ` +
      `Modulos executados: ${modulos.length} | Riscos: ${todosRiscos.length} | ` +
      `Economias: ${todasEconomias.length}`,
    "",
    "TOP 3 RISCOS URGENTES:",
  ];
  if (top3Riscos.length > 0) {
    top3Riscos.forEach((r, idx) => {
      const impStr = formatBrlFromCents(toCents(r.impacto_financeiro_anual_brl));
      linhasMinuta.push(
        `${idx + 1}. [${r.severidade.toUpperCase()}] ${r.titulo} — Impacto est.: ${impStr} (${r.base_legal})`,
      );
    });
  } else {
    linhasMinuta.push("1. Nenhum risco critico ou alto identificado nos dados informados.");
  }

  linhasMinuta.push("");
  linhasMinuta.push("TOP 3 ECONOMIAS IMEDIATAS EM R$:");
  if (top3Economias.length > 0) {
    top3Economias.forEach((e, idx) => {
      const impStr = formatBrlFromCents(toCents(e.impacto_financeiro_anual_brl));
      linhasMinuta.push(
        `${idx + 1}. ${e.titulo} — Ganho est.: ${impStr}/ano (${e.base_legal})`,
      );
    });
  } else {
    linhasMinuta.push(
      "1. Nenhuma economia tributaria adicional identificada para os parametros atuais.",
    );
  }
  linhasMinuta.push("");
  linhasMinuta.push(
    "AVISO: Dossie sintetico gerado offline sem envio ou coleta de PII. Conferir no e-CAC/PGMEI.",
  );

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    data_referencia_utilizada: refDateIso,
    enquadramento,
    atividade_principal: atividade,
    faturamento_12m: centsToFixed(fat12mClampedC),
    faturamento_mensal_medio: centsToFixed(fatMensalC),
    score_saude_fiscal: score,
    saude_geral: saudeGeral,
    total_modulos_executados: modulos.length,
    total_riscos_identificados: todosRiscos.length,
    total_economias_identificadas: todasEconomias.length,
    risco_financeiro_anual_top3: centsToFixed(riscoTop3C),
    economia_potencial_anual_top3: centsToFixed(econTop3C),
    top_3_riscos: top3Riscos,
    top_3_economias: top3Economias,
    todos_riscos: todosRiscos,
    todas_economias: todasEconomias,
    modulos,
    proximos_prazos_criticos: proximosPrazos,
    minuta_dossie_contador: linhasMinuta.join("\n"),
    alertas,
    prazos: prazosUnicos.slice(0, 12),
    passos_praticos: passosPraticos,
    fundamento_legal: fundamentoLegal,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
