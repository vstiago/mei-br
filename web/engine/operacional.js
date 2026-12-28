import {
  AVISO_LEGAL_MEI,
  DEFAULT_CANAIS_VENDA,
  parseDecimalParts,
  divHalfUpBigInt,
  toCents,
  mulScaledHalfUp,
  centsToFixed,
  formatBrlFromCents,
  clampInt,
  normalizeNonNegCents,
  selectParams,
} from "./core.js";
import { nextBusinessDayWeekendOnlyUtc } from "./mei-core.js";
import { selectSimplesBracketIndexed } from "./me-estrategia.js";
export { DEFAULT_CANAIS_VENDA } from "./core.js";

const CANAL_DEFAULT_NAMES = {
  pix_balcao: "Pix / Dinheiro (Balcao)",
  maquininha_debito: "Maquininha (Debito)",
  maquininha_credito_antecipado: "Maquininha (Credito c/ Antecip.)",
  ifood: "iFood (Entrega + Pagto Online)",
  shopee: "Shopee (Frete Gratis Extra)",
  mercado_livre: "Mercado Livre (Classico + Tarifa)",
  amazon: "Amazon Brasil (Profissional + Env.)",
  personalizado: "Canal Personalizado",
};



function toScaledRate6(raw) {
  const { sign, intVal, scale } = parseDecimalParts(raw);
  if (scale <= 6) {
    return sign * intVal * 10n ** BigInt(6 - scale);
  }
  return sign * divHalfUpBigInt(intVal, 10n ** BigInt(scale - 6));
}

export function evaluateUnitEconomicsDifal(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const dcfg = params.difal_icms;

  const porte = rawInput?.porte === "me" ? "me" : "mei";
  let precoC = normalizeNonNegCents(rawInput?.preco_venda_unitario, "100.00");
  if (precoC <= 0n) precoC = 10000n;
  const custoNfC = normalizeNonNegCents(rawInput?.custo_mercadoria_nf_unitario, "50.00");
  const freteCompraC = normalizeNonNegCents(rawInput?.frete_compra_unitario, "0.00");
  const embalagemC = normalizeNonNegCents(rawInput?.custo_embalagem_envio_unitario, "2.00");
  const volume = clampInt(rawInput?.volume_mensal_estimado, 100, 1, 1000000);
  const margemAlvoC = normalizeNonNegCents(rawInput?.margem_alvo_pct, "20.00");
  const aliqDasMeC = normalizeNonNegCents(rawInput?.aliquota_das_me_pct, "6.00");
  const baseEntradaC = custoNfC + freteCompraC;

  const ufOrigRaw = String(rawInput?.uf_origem ?? "SP").toUpperCase();
  const ufDestRaw = String(rawInput?.uf_destino ?? "BA").toUpperCase();
  const ufOrigem = Object.hasOwn(dcfg.aliquotas_internas_uf, ufOrigRaw) ? ufOrigRaw : "SP";
  const ufDestino = Object.hasOwn(dcfg.aliquotas_internas_uf, ufDestRaw) ? ufDestRaw : "BA";

  const importada4 = Boolean(rawInput?.mercadoria_importada_4pct ?? false);
  const baseDifalTipo = rawInput?.base_difal_tipo === "base_dupla" ? "base_dupla" : "base_simples";
  const incluirFecp = rawInput?.incluir_fecp_destino === undefined ? true : Boolean(rawInput.incluir_fecp_destino);
  const aplicarDifal = rawInput?.aplicar_difal_no_cmv === undefined ? true : Boolean(rawInput.aplicar_difal_no_cmv);

  const scaleFactor = 1000000n;
  const aliqIntBaseS = toScaledRate6(dcfg.aliquotas_internas_uf[ufDestino]);
  const fecpRaw = incluirFecp && Object.hasOwn(dcfg.fecp_padrao_uf || {}, ufDestino) ? dcfg.fecp_padrao_uf[ufDestino] : "0.000";
  const fecpS = toScaledRate6(fecpRaw);
  const aliqIntTotalS = aliqIntBaseS + fecpS;
  const operacaoInterestadual = ufOrigem !== ufDestino;

  let aliqInterS = 0n;
  let difalSimplesC = 0n;
  let difalDuplaC = 0n;
  if (operacaoInterestadual) {
    const origensRed = Array.isArray(dcfg.origens_aliquota_reduzida) ? dcfg.origens_aliquota_reduzida : [];
    if (importada4) {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_importados);
    } else if (origensRed.includes(ufOrigem) && !origensRed.includes(ufDestino)) {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_reduzida);
    } else {
      aliqInterS = toScaledRate6(dcfg.aliquota_interestadual_padrao);
    }

    if (baseEntradaC > 0n && aliqIntTotalS > aliqInterS) {
      difalSimplesC = divHalfUpBigInt(baseEntradaC * (aliqIntTotalS - aliqInterS), scaleFactor);
      const icmsOrigemC = divHalfUpBigInt(baseEntradaC * aliqInterS, scaleFactor);
      const valorSemIcmsC = baseEntradaC - icmsOrigemC;
      const baseDuplaC = divHalfUpBigInt(valorSemIcmsC * scaleFactor, scaleFactor - aliqIntTotalS);
      const icmsDestC = divHalfUpBigInt(baseDuplaC * aliqIntTotalS, scaleFactor);
      difalDuplaC = icmsDestC > icmsOrigemC ? icmsDestC - icmsOrigemC : 0n;
    }
  }

  const difalAplicadoC = aplicarDifal
    ? baseDifalTipo === "base_dupla"
      ? difalDuplaC
      : difalSimplesC
    : 0n;
  const cmvEfetivoC = baseEntradaC + difalAplicadoC;

  const volumeBig = BigInt(volume);
  const faturamentoAnualC = precoC * volumeBig * 12n;
  const comprasAnuaisC = cmvEfetivoC * volumeBig * 12n;
  const razaoComprasPctC = divHalfUpBigInt(cmvEfetivoC * 10000n, precoC);
  const limiteComprasPctC = mulScaledHalfUp(10000n, params.mei.limite_compras_pct);
  const trava80 = porte === "mei" && razaoComprasPctC > limiteComprasPctC;
  const tetoMeiC = toCents(params.mei.limite_anual_geral);
  const estouraTeto = porte === "mei" && faturamentoAnualC > tetoMeiC;

  const dasPctC = porte === "mei" ? 0n : aliqDasMeC;
  const canaisInp =
    Array.isArray(rawInput?.canais) && rawInput.canais.length > 0
      ? rawInput.canais.slice(0, 12)
      : DEFAULT_CANAIS_VENDA;

  const canaisRes = [];
  for (const c of canaisInp) {
    const codRaw = String(c?.codigo ?? "personalizado");
    const codigo = Object.hasOwn(CANAL_DEFAULT_NAMES, codRaw) ? codRaw : "personalizado";
    const rotuloLimpo = String(c?.rotulo ?? "").trim();
    const nomeCanal = rotuloLimpo ? rotuloLimpo : CANAL_DEFAULT_NAMES[codigo];

    const comPctC = normalizeNonNegCents(c?.comissao_pct, "0.00");
    const fixaC = normalizeNonNegCents(c?.taxa_fixa_por_item, "0.00");
    const freteSubC = normalizeNonNegCents(c?.frete_subsidiado_unitario, "0.00");
    const cupomPctC = normalizeNonNegCents(c?.cupom_desconto_pct, "0.00");
    const antecPctC = normalizeNonNegCents(c?.taxa_antecipacao_pct, "0.00");

    const comValC = divHalfUpBigInt(precoC * comPctC, 10000n);
    const cupValC = divHalfUpBigInt(precoC * cupomPctC, 10000n);
    const antValC = divHalfUpBigInt(precoC * antecPctC, 10000n);
    const dasValC = divHalfUpBigInt(precoC * dasPctC, 10000n);

    const taxasVarC = comValC + cupValC + antValC + fixaC + freteSubC;
    const custoTotalC = cmvEfetivoC + embalagemC + dasValC + taxasVarC;
    const margemUC = precoC - custoTotalC;
    const margemPctC = divHalfUpBigInt(margemUC * 10000n, precoC);
    const lucroMC = margemUC * volumeBig;

    const cargaEmpateC = comPctC + cupomPctC + antecPctC + dasPctC;
    const custoFixoCanalC = cmvEfetivoC + embalagemC + fixaC + freteSubC;
    const precoEmpateC = cargaEmpateC < 9900n ? divHalfUpBigInt(custoFixoCanalC * 10000n, 10000n - cargaEmpateC) : 0n;
    const cargaAlvoC = cargaEmpateC + margemAlvoC;
    const metaViavel = cargaAlvoC <= 9500n;
    const precoAlvoC = metaViavel ? divHalfUpBigInt(custoFixoCanalC * 10000n, 10000n - cargaAlvoC) : 0n;

    canaisRes.push({
      codigo,
      nome: nomeCanal,
      comissao_pct: centsToFixed(comPctC),
      comissao_valor: centsToFixed(comValC),
      taxa_fixa_por_item: centsToFixed(fixaC),
      frete_subsidiado_unitario: centsToFixed(freteSubC),
      cupom_desconto_pct: centsToFixed(cupomPctC),
      cupom_valor: centsToFixed(cupValC),
      taxa_antecipacao_pct: centsToFixed(antecPctC),
      antecipacao_valor: centsToFixed(antValC),
      imposto_das_valor: centsToFixed(dasValC),
      taxas_variaveis_totais: centsToFixed(taxasVarC),
      custo_total_unitario: centsToFixed(custoTotalC),
      margem_liquida_unitaria: centsToFixed(margemUC),
      margem_liquida_pct: centsToFixed(margemPctC),
      lucro_mensal_estimado: centsToFixed(lucroMC),
      venda_no_prejuizo: margemUC < 0n,
      abaixo_margem_alvo: margemPctC < margemAlvoC,
      preco_minimo_empate: centsToFixed(precoEmpateC),
      preco_sugerido_margem_alvo: centsToFixed(precoAlvoC),
      meta_viavel: metaViavel,
      _margemUC: margemUC,
      _precoAlvoC: precoAlvoC,
    });
  }

  let melhor = canaisRes[0];
  let pior = canaisRes[0];
  let qtdPrejuizo = 0;
  for (let i = 0; i < canaisRes.length; i += 1) {
    const ch = canaisRes[i];
    if (ch._margemUC < 0n) qtdPrejuizo += 1;
    if (i > 0) {
      if (ch._margemUC > melhor._margemUC) melhor = ch;
      if (ch._margemUC < pior._margemUC) pior = ch;
    }
  }

  const aliqInterPctC = divHalfUpBigInt(aliqInterS, 100n);
  const aliqIntBasePctC = divHalfUpBigInt(aliqIntBaseS, 100n);
  const fecpPctC = divHalfUpBigInt(fecpS, 100n);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): aliquotas modais estaduais ` +
        `de ICMS e teto MEI (${formatBrlFromCents(tetoMeiC)}) seguem ` +
        "base vigente/LC 238 ate eventuais alteracoes nas leis estaduais de destino.",
    );
  }
  if (qtdPrejuizo > 0) {
    alertas.push(
      `ALERTA DE VENDA NO PREJUIZO: ${qtdPrejuizo} canal(is) operam com margem ` +
        `negativa ao preco de ${formatBrlFromCents(precoC)} (pior canal: ${pior.nome} com ` +
        `${formatBrlFromCents(pior._margemUC)}/un.). Ajuste o preco para ` +
        `${formatBrlFromCents(pior._precoAlvoC)} ou revise as taxas do canal.`,
    );
  }
  if (operacaoInterestadual && difalSimplesC > 0n) {
    let msgDifal =
      `DIFAL INTERESTADUAL (${ufOrigem} -> ${ufDestino}): STF Tema 517 ` +
      `autoriza cobranca na entrada do Simples Nacional. Base simples = ` +
      `${formatBrlFromCents(difalSimplesC)}/un. vs. base dupla (por dentro) = ` +
      `${formatBrlFromCents(difalDuplaC)}/un.`;
    if (porte === "mei") {
      msgDifal +=
        " Para MEI, confira na SEFAZ de destino se ha dispensa estadual " +
        "especifica de antecipacao/DIFAL antes de recompor o preco.";
    }
    alertas.push(msgDifal);
  }
  if (trava80) {
    alertas.push(
      `RISCO TRAVA 80% DE COMPRAS MEI (Res. CGSN 140 art. 105 III): seu CMV ` +
        `efetivo (${formatBrlFromCents(cmvEfetivoC)}) representa ` +
        `${centsToFixed(razaoComprasPctC).replace(".", ",")}% do preco de venda (compras anuais de ` +
        `${formatBrlFromCents(comprasAnuaisC)} vs. receita de ${formatBrlFromCents(faturamentoAnualC)}), ` +
        "acima do limite de 80% para compras sobre receita bruta no ano.",
    );
  }
  if (estouraTeto) {
    alertas.push(
      `ESTOURO DE TETO ANUAL MEI: faturamento anual estimado de ` +
        `${formatBrlFromCents(faturamentoAnualC)} ultrapassa o teto de ` +
        `${formatBrlFromCents(tetoMeiC)} da LC 238/2026 — simule ` +
        "migracao para ME na Ferramenta 2 (Desenquadramento).",
    );
  }

  const passos = [
    {
      ordem: 1,
      canal: "SEFAZ Estadual de Destino / Contabilidade",
      acao:
        `Conferir na legislacao do ICMS de ${ufDestino} se a entrada ` +
        "interestadual adota base simples ou base dupla, eventual MVA/ICMS-ST " +
        "e guia GNRE/DAE de recolhimento.",
      documentos_sugeridos: [
        "DANFE de compra interestadual (CFOP/CST/NCM e UF de origem)",
        "Tabela estadual vigente de aliquota interna e FECP",
      ],
      url_oficial: "https://www.confaz.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Painel Financeiro dos Marketplaces / Maquininhas",
      acao:
        "Ajustar tabelas de preco por canal ou separar SKU com frete/comissao " +
        "maior para evitar prejuizo liquido ou bloqueio na trava de 80% do MEI.",
      documentos_sugeridos: [
        "Extrato de repasses e taxas efetivas (comissao, tarifa fixa e antecipacao)",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
    },
  ];

  const fundamento = [
    {
      norma: "LC nº 123/2006 e STF Tema 517 (RE 970.821)",
      dispositivo: "Art. 13 par. 1 XIII 'h' (DIFAL na entrada de optantes pelo Simples)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Reconhece a constitucionalidade da cobranca de diferenca de aliquota de " +
        "ICMS nas aquisicoes interestaduais para revenda por empresas do Simples.",
    },
    {
      norma: "Resolucoes Senado Federal nº 22/1989 e nº 13/2012",
      dispositivo: "Aliquotas interestaduais de ICMS (7%, 12% e 4% importados)",
      url_oficial: "https://www25.senado.leg.br/",
      resumo:
        "Fixa 7% nas saidas de Sul/Sudeste (exceto ES) para Norte/Nordeste/" +
        "Centro-Oeste/ES, 12% nos demais casos e 4% para importados.",
    },
    {
      norma: "Resolucao CGSN nº 140/2018",
      dispositivo: "Art. 105 III (desenquadramento por compras superiores a 80% da receita)",
      url_oficial: "https://normasinternet2.receita.fazenda.gov.br/",
      resumo:
        "Determina exclusao de oficio do SIMEI quando as aquisicoes de mercadorias " +
        "para revenda superarem 80% da receita bruta no ano-calendario.",
    },
  ];

  const cleanCanais = canaisRes.map(({ _margemUC, _precoAlvoC, ...rest }) => rest);

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    uf_origem: ufOrigem,
    uf_destino: ufDestino,
    operacao_interestadual: operacaoInterestadual,
    aliquota_interestadual_pct: centsToFixed(aliqInterPctC),
    aliquota_interna_destino_pct: centsToFixed(aliqIntBasePctC),
    fecp_destino_pct: centsToFixed(fecpPctC),
    base_difal_tipo: baseDifalTipo,
    aplicar_difal_no_cmv: aplicarDifal,
    difal_base_simples_unitario: centsToFixed(difalSimplesC),
    difal_base_dupla_unitario: centsToFixed(difalDuplaC),
    difal_aplicado_unitario: centsToFixed(difalAplicadoC),
    cmv_efetivo_unitario: centsToFixed(cmvEfetivoC),
    preco_venda_unitario: centsToFixed(precoC),
    volume_mensal_estimado: volume,
    faturamento_anual_estimado: centsToFixed(faturamentoAnualC),
    compras_anuais_estimadas: centsToFixed(comprasAnuaisC),
    razao_compras_faturamento_pct: centsToFixed(razaoComprasPctC),
    trava_80_compras_violada: trava80,
    estoura_teto_mei: estouraTeto,
    canais: cleanCanais,
    melhor_canal_codigo: melhor.codigo,
    melhor_canal_nome: melhor.nome,
    melhor_margem_unitaria: melhor.margem_liquida_unitaria,
    pior_canal_codigo: pior.codigo,
    pior_canal_nome: pior.nome,
    pior_margem_unitaria: pior.margem_liquida_unitaria,
    quantidade_canais_prejuizo: qtdPrejuizo,
    alertas,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

function inssPatronalPctForRegime(regime, ratPctC, params) {
  if (regime === "mei") {
    return mulScaledHalfUp(10000n, params.mei.empregado_inss_patronal);
  }
  if (regime === "me_anexo_4") {
    const cppPctC = mulScaledHalfUp(10000n, params.simples_nacional.anexo_4_cpp_patronal_fora_das);
    return cppPctC + ratPctC;
  }
  return 0n;
}

export function evaluateRescisaoEquipe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);

  const validRegimes = new Set(["mei", "me_anexo_1_2_3_5", "me_anexo_4"]);
  const regimeRaw = String(rawInput?.regime_empregador ?? "me_anexo_1_2_3_5");
  const regime = validRegimes.has(regimeRaw) ? regimeRaw : "me_anexo_1_2_3_5";

  let salC = normalizeNonNegCents(rawInput?.salario_mensal_empregado, "2200.00");
  if (salC <= 0n) salC = 220000n;
  const qtd = clampInt(rawInput?.quantidade_empregados_equipe, 2, 1, 10);
  let ratPctC = normalizeNonNegCents(rawInput?.aliquota_rat_anexo4_pct, "2.00");
  if (ratPctC < 100n) ratPctC = 100n;
  if (ratPctC > 300n) ratPctC = 300n;

  const fatMC = normalizeNonNegCents(rawInput?.faturamento_mensal_empresa, "25000.00");
  const proLabC = normalizeNonNegCents(rawInput?.pro_labore_mensal_socios, "3000.00");
  const ativFatorR = Boolean(rawInput?.atividade_sujeita_fator_r ?? false);

  const validTipos = new Set([
    "sem_justa_causa",
    "pedido_demissao",
    "acordo_484a",
    "termino_experiencia",
    "rescisao_antecipada_experiencia_empregador",
  ]);
  const tipoRaw = String(rawInput?.tipo_desligamento ?? "sem_justa_causa");
  const tipoDeslig = validTipos.has(tipoRaw) ? tipoRaw : "sem_justa_causa";

  const mesesTotal = clampInt(rawInput?.meses_trabalhados_total, 14, 1, 360);
  const diasMes = clampInt(rawInput?.dias_trabalhados_no_mes_rescisao, 15, 0, 30);
  const meses13Prop = clampInt(rawInput?.meses_13_proporcional_ano, 6, 0, 12);
  const mesesFerProp = clampInt(rawInput?.meses_ferias_proporcionais, 6, 0, 11);
  const possuiFerVenc = Boolean(rawInput?.possui_ferias_vencidas ?? false);
  const avisoIndenizado =
    rawInput?.aviso_previo_indenizado === undefined ? true : Boolean(rawInput.aviso_previo_indenizado);
  const diasRestExp = clampInt(rawInput?.dias_restantes_experiencia, 30, 0, 89);
  const hasSaldoFgts =
    rawInput?.saldo_fgts_informado !== undefined &&
    rawInput?.saldo_fgts_informado !== null &&
    String(rawInput.saldo_fgts_informado).trim() !== "";
  const diasAbono = clampInt(rawInput?.dias_abono_pecuniario_ferias, 0, 0, 10);
  const fracionamentoPeriodos = clampInt(rawInput?.fracionamento_ferias_periodos, 1, 1, 3);

  const fgtsRateRaw = params.mei.empregado_fgts;
  const fgtsPctC = mulScaledHalfUp(10000n, fgtsRateRaw);
  const inssPctAtivoC = inssPatronalPctForRegime(regime, ratPctC, params);

  // Pilar A: TRCT
  const anosCompletos = Math.floor(mesesTotal / 12);
  const diasAviso = Math.min(90, 30 + 3 * anosCompletos);

  let avisoValC = 0n;
  if (tipoDeslig === "sem_justa_causa" && avisoIndenizado) {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasAviso), 30n);
  } else if (tipoDeslig === "acordo_484a" && avisoIndenizado) {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasAviso), 60n);
  } else if (tipoDeslig === "rescisao_antecipada_experiencia_empregador") {
    avisoValC = divHalfUpBigInt(salC * BigInt(diasRestExp), 60n);
  }

  const projetaAviso =
    (tipoDeslig === "sem_justa_causa" || tipoDeslig === "acordo_484a") && avisoIndenizado;
  const avosProj = projetaAviso ? Math.floor((diasAviso + 15) / 30) : 0;

  const saldoSalC = divHalfUpBigInt(salC * BigInt(diasMes), 30n);
  const avos13 = Math.min(12, meses13Prop + avosProj);
  const dec13PropC = divHalfUpBigInt(salC * BigInt(avos13), 12n);

  const ferVencC = possuiFerVenc ? salC : 0n;
  const tercoVencC = possuiFerVenc ? divHalfUpBigInt(ferVencC, 3n) : 0n;
  const ferVencTotalC = ferVencC + tercoVencC;

  const avosFer = Math.min(12, mesesFerProp + avosProj);
  const ferPropC = divHalfUpBigInt(salC * BigInt(avosFer), 12n);
  const tercoPropC = divHalfUpBigInt(ferPropC, 3n);
  const ferPropTotalC = ferPropC + tercoPropC;

  const totalBrutoTrctC = saldoSalC + avisoValC + dec13PropC + ferVencTotalC + ferPropTotalC;

  const avisoFgtsC = tipoDeslig === "sem_justa_causa" || tipoDeslig === "acordo_484a" ? avisoValC : 0n;
  const baseFgtsRescC = saldoSalC + dec13PropC + avisoFgtsC;
  const fgtsRescC = mulScaledHalfUp(baseFgtsRescC, fgtsRateRaw);

  let saldoFgtsBaseC = 0n;
  if (hasSaldoFgts) {
    saldoFgtsBaseC = normalizeNonNegCents(rawInput.saldo_fgts_informado, "0.00");
  } else {
    const fgtsMC = mulScaledHalfUp(salC, fgtsRateRaw);
    const dep13C = divHalfUpBigInt(fgtsMC * BigInt(mesesTotal), 12n);
    saldoFgtsBaseC = fgtsMC * BigInt(mesesTotal) + dep13C;
  }

  let multaPctC = 0n;
  if (tipoDeslig === "sem_justa_causa" || tipoDeslig === "rescisao_antecipada_experiencia_empregador") {
    multaPctC = 4000n;
  } else if (tipoDeslig === "acordo_484a") {
    multaPctC = 2000n;
  }

  const multaFgtsValC = divHalfUpBigInt((saldoFgtsBaseC + fgtsRescC) * multaPctC, 10000n);
  const inssPatRescC = divHalfUpBigInt((saldoSalC + dec13PropC) * inssPctAtivoC, 10000n);
  const desembolsoTrctC = totalBrutoTrctC + fgtsRescC + multaFgtsValC + inssPatRescC;

  const prov13AcumC = divHalfUpBigInt(salC * BigInt(meses13Prop), 12n);
  const mesesFerAcum = mesesFerProp + (possuiFerVenc ? 12 : 0);
  const ferAcumBaseC = divHalfUpBigInt(salC * BigInt(mesesFerAcum), 12n);
  const tercoAcumBaseC = divHalfUpBigInt(ferAcumBaseC, 3n);
  const provMultaAcumC = mulScaledHalfUp(saldoFgtsBaseC, params.mei.empregado_multa_fgts_rescisao);
  const valorProvC = prov13AcumC + ferAcumBaseC + tercoAcumBaseC + provMultaAcumC;
  const impactoAlemProvC = desembolsoTrctC - valorProvC;

  const trct = {
    tipo_desligamento: tipoDeslig,
    dias_aviso_previo_legal: diasAviso,
    avos_projecao_aviso: avosProj,
    saldo_salario: centsToFixed(saldoSalC),
    aviso_previo_valor: centsToFixed(avisoValC),
    decimo_terceiro_proporcional: centsToFixed(dec13PropC),
    ferias_vencidas_com_terco: centsToFixed(ferVencTotalC),
    ferias_proporcionais_com_terco: centsToFixed(ferPropTotalC),
    total_bruto_verbas_trct: centsToFixed(totalBrutoTrctC),
    saldo_fgts_base_utilizado: centsToFixed(saldoFgtsBaseC),
    fgts_sobre_verbas_rescisao: centsToFixed(fgtsRescC),
    multa_fgts_pct: centsToFixed(multaPctC),
    multa_fgts_valor: centsToFixed(multaFgtsValC),
    inss_patronal_rescisao: centsToFixed(inssPatRescC),
    desembolso_imediato_caixa_total: centsToFixed(desembolsoTrctC),
    valor_provisionado_estimado: centsToFixed(valorProvC),
    impacto_liquido_alem_provisao: centsToFixed(impactoAlemProvC),
    prazo_pagamento_dias_corridos: 10,
  };

  // Pilar B: Ferias & 13o
  const diasGozo = 30 - diasAbono;
  const ferGozoC = divHalfUpBigInt(salC * BigInt(diasGozo), 30n);
  const tercoGozoC = divHalfUpBigInt(ferGozoC, 3n);
  const ferGozoTotalC = ferGozoC + tercoGozoC;

  const abonoVC = divHalfUpBigInt(salC * BigInt(diasAbono), 30n);
  const tercoAbonoC = divHalfUpBigInt(abonoVC, 3n);
  const abonoTotalC = abonoVC + tercoAbonoC;

  const encFerPctC = inssPctAtivoC + fgtsPctC;
  const encFerUnitC = divHalfUpBigInt(ferGozoTotalC * encFerPctC, 10000n);
  const desembFerUnitC = ferGozoTotalC + abonoTotalC + encFerUnitC;
  const desembFerEquipeC = desembFerUnitC * BigInt(qtd);

  let regraFrac = "";
  if (fracionamentoPeriodos === 1) {
    regraFrac = "Periodo unico de gozo integral (pagamento ate 2 dias antes do inicio - CLT art. 145).";
  } else if (fracionamentoPeriodos === 2) {
    regraFrac = "Fracionamento em 2 periodos (CLT art. 134 par. 1: um periodo >= 14 dias e o outro >= 5 dias).";
  } else {
    regraFrac = "Fracionamento em 3 periodos (CLT art. 134 par. 1: um periodo >= 14 dias e demais >= 5 dias).";
  }

  const p113C = divHalfUpBigInt(salC, 2n);
  const fgtsP1C = mulScaledHalfUp(p113C, fgtsRateRaw);
  const picoNovEqC = (p113C + fgtsP1C) * BigInt(qtd);

  const p213C = salC - p113C;
  const fgtsP2C = mulScaledHalfUp(p213C, fgtsRateRaw);
  const inss13C = divHalfUpBigInt(salC * inssPctAtivoC, 10000n);
  const picoDezEqC = (p213C + fgtsP2C + inss13C) * BigInt(qtd);

  const reservaMEqC = divHalfUpBigInt(desembFerEquipeC + picoNovEqC + picoDezEqC, 12n);

  const calendario = {
    dias_gozo_ferias: diasGozo,
    dias_abono_pecuniario: diasAbono,
    fracionamento_periodos: fracionamentoPeriodos,
    regra_fracionamento_resumo: regraFrac,
    ferias_gozo_com_terco_unitario: centsToFixed(ferGozoTotalC),
    abono_pecuniario_com_terco_unitario: centsToFixed(abonoTotalC),
    encargos_ferias_unitario: centsToFixed(encFerUnitC),
    desembolso_ferias_unitario: centsToFixed(desembFerUnitC),
    desembolso_ferias_equipe: centsToFixed(desembFerEquipeC),
    pico_caixa_13_novembro_equipe: centsToFixed(picoNovEqC),
    pico_caixa_13_dezembro_equipe: centsToFixed(picoDezEqC),
    reserva_mensal_recomendada_equipe: centsToFixed(reservaMEqC),
  };

  // Pilar C: 3 Regimes Comparativos
  const smC = toCents(params.salario_minimo.valor);
  const ratStr = `${centsToFixed(ratPctC).replace(".", ",")}%`;
  const regimesSpec = [
    ["mei", "MEI (Art. 18-C: 3% INSS + 8% FGTS)"],
    ["me_anexo_1_2_3_5", "ME Simples Anexos I/II/III/V (0% CPP fora + 8% FGTS)"],
    ["me_anexo_4", `ME Simples Anexo IV (20% CPP + RAT ${ratStr} + 8% FGTS)`],
  ];

  const compRegimes = [];
  for (const [rCode, rNome] of regimesSpec) {
    const rInssPctC = inssPatronalPctForRegime(rCode, ratPctC, params);
    let eleg = true;
    let motivo = "";
    if (rCode === "mei") {
      const maxEmp = params.mei.max_empregados;
      eleg = qtd <= maxEmp;
      if (!eleg) {
        motivo =
          `Inelegivel na vigencia ${params.meta.version}: teto art. 18-C e de ` +
          `${maxEmp} empregado(s) (equipe informada: ${qtd}).`;
      } else if (salC > smC) {
        motivo =
          `Permitido ate ${maxEmp} empregado(s) SOMENTE se ${formatBrlFromCents(salC)} ` +
          `corresponder ao piso sindical/CCT (caso contrario teto MEI e ` +
          `${formatBrlFromCents(smC)}).`;
      } else {
        motivo =
          `Elegivel no MEI (ate ${maxEmp} empregado(s) em ` +
          `${params.meta.version}; 3% INSS + 8% FGTS).`;
      }
    } else if (rCode === "me_anexo_1_2_3_5") {
      motivo = "CPP patronal substituida dentro do DAS; folha ajuda a bater Fator R >= 28%.";
    } else {
      motivo =
        "Anexo IV (obras, limpeza, vigilancia, advocacia): recolhe 20% CPP + RAT " +
        "em DARF previdenciario fora do DAS.";
    }

    const inssUC = divHalfUpBigInt(salC * rInssPctC, 10000n);
    const fgtsUC = mulScaledHalfUp(salC, fgtsRateRaw);
    const caixaUC = salC + inssUC + fgtsUC;

    const encSomaPctC = rInssPctC + fgtsPctC;
    const base13C = divHalfUpBigInt(salC, 12n);
    const prov13C = base13C + divHalfUpBigInt(base13C * encSomaPctC, 10000n);
    const baseTercoC = divHalfUpBigInt(salC, 36n);
    const provTercoC = baseTercoC + divHalfUpBigInt(baseTercoC * encSomaPctC, 10000n);
    const fgtsComProvC = mulScaledHalfUp(salC + base13C + baseTercoC, fgtsRateRaw);
    const prov40C = mulScaledHalfUp(fgtsComProvC, params.mei.empregado_multa_fgts_rescisao);
    const provisoesUC = prov13C + provTercoC + prov40C;

    const realUC = caixaUC + provisoesUC;
    const realMEqC = realUC * BigInt(qtd);
    const realAEqC = realMEqC * 12n;
    const multC = divHalfUpBigInt(realUC * 100n, salC);

    compRegimes.push({
      regime: rCode,
      nome: rNome,
      elegivel: eleg,
      motivo_elegibilidade: motivo,
      inss_patronal_pct: centsToFixed(rInssPctC),
      fgts_pct: centsToFixed(fgtsPctC),
      desembolso_mensal_caixa_unitario: centsToFixed(caixaUC),
      provisoes_mensais_unitario: centsToFixed(provisoesUC),
      custo_real_mensal_unitario: centsToFixed(realUC),
      custo_real_mensal_equipe: centsToFixed(realMEqC),
      custo_real_anual_equipe: centsToFixed(realAEqC),
      fator_multiplicador_salario: centsToFixed(multC),
    });
  }

  // Fator R gain
  const salEqC = salC * BigInt(qtd);
  const fgtsEqC = mulScaledHalfUp(salEqC, fgtsRateRaw);
  const folhaFrComEqC = salEqC + fgtsEqC + proLabC;

  let frSemC = 0n;
  let frComC = 0n;
  let destravaFr = false;
  let econDasFrC = 0n;
  if (fatMC > 0n) {
    frSemC = divHalfUpBigInt(proLabC * 10000n, fatMC);
    frComC = divHalfUpBigInt(folhaFrComEqC * 10000n, fatMC);
    destravaFr = ativFatorR && frSemC < 2800n && frComC >= 2800n;
    if (destravaFr) {
      const rbt12C = fatMC * 12n;
      const f5 = selectSimplesBracketIndexed(rbt12C, "anexo_5", params).faixa;
      const f3 = selectSimplesBracketIndexed(rbt12C, "anexo_3", params).faixa;
      const dasAnual5RawC = mulScaledHalfUp(rbt12C, f5.aliquota) - toCents(f5.deducao);
      const dasAnual5C = dasAnual5RawC > 0n ? dasAnual5RawC : 0n;
      const das5C = divHalfUpBigInt(fatMC * dasAnual5C, rbt12C);
      const dasAnual3RawC = mulScaledHalfUp(rbt12C, f3.aliquota) - toCents(f3.deducao);
      const dasAnual3C = dasAnual3RawC > 0n ? dasAnual3RawC : 0n;
      const das3C = divHalfUpBigInt(fatMC * dasAnual3C, rbt12C);
      econDasFrC = das5C > das3C ? das5C - das3C : 0n;
    }
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): limite MEI de ` +
        `${params.mei.max_empregados} empregado(s) e piso de ` +
        `${formatBrlFromCents(smC)} seguem LC 238/2026 e PLOA 2027.`,
    );
  }
  if (regime === "mei" && qtd > params.mei.max_empregados) {
    alertas.push(
      `EXCEDE LIMITE DE EMPREGADOS MEI: a equipe (${qtd}) ultrapassa o teto de ` +
        `${params.mei.max_empregados} empregado(s) do art. 18-C na vigencia ` +
        `${params.meta.version}, exigindo migracao para ME.`,
    );
  }
  if (regime === "mei" && salC > smC) {
    alertas.push(
      `ATENCÃO ART. 18-C MEI: salario acima de ${formatBrlFromCents(smC)} ` +
        `(${formatBrlFromCents(salC)}) so e valido no MEI se previsto como piso salarial em CCT/sindicato.`,
    );
  }
  if (tipoDeslig === "acordo_484a") {
    alertas.push(
      "ACORDO TRABALHISTA (CLT art. 484-A): exige mutuo consentimento formal, " +
        "paga 50% do aviso indenizado + 20% da multa do FGTS e permite saque de 80% do FGTS " +
        "pelo empregado (sem seguro-desemprego).",
    );
  }
  if (destravaFr && econDasFrC > 0n) {
    alertas.push(
      `DESTRAVAMENTO DE FATOR R (Anexo V -> Anexo III): a folha da equipe eleva o ` +
        `Fator R de ${centsToFixed(frSemC).replace(".", ",")}% para ` +
        `${centsToFixed(frComC).replace(".", ",")}% (>= 28%), gerando ` +
        `economia estimada de ${formatBrlFromCents(econDasFrC)}/mes no DAS do Simples.`,
    );
  }
  if (diasAbono > 0) {
    alertas.push(
      `ABONO PECUNIARIO (${diasAbono} dias): venda de ate 1/3 das ferias e direito do ` +
        "empregado se requerida ate 15 dias antes do periodo aquisitivo e nao sofre " +
        "incidencia de INSS ou FGTS (CLT art. 143 e Lei 8.212 art. 28 par. 9 'e').",
    );
  }

  const prazos = [
    {
      descricao: "Prazo legal para quitacao integral do TRCT e entrega das guias rescisorias",
      prazo_quantidade: 10,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "CLT art. 477 par. 6 (contados a partir do termino do contrato)",
    },
    {
      descricao: "Pagamento da 1a parcela do 13o salario (50% sem descontos) ate 30 de nov",
      prazo_quantidade: 11,
      unidade: "meses",
      data_limite: null,
      base_legal: "Lei nº 4.090/1962 e Lei nº 4.749/1965 art. 2 (ate dia 30/11)",
    },
    {
      descricao: "Pagamento da 2a parcela do 13o salario e encargos patronais ate 20 de dez",
      prazo_quantidade: 12,
      unidade: "meses",
      data_limite: null,
      base_legal: "Lei nº 4.749/1965 art. 1 (ate dia 20/12 de cada ano)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "eSocial & FGTS Digital (.gov.br)",
      acao:
        "Lancar evento S-2299 (Desligamento), exame demissional (ASO), calcular guia " +
        "rescisoria no FGTS Digital e transmitir DAE/DCTFWeb dentro dos 10 dias.",
      documentos_sugeridos: [
        "ASO demissional (NR-7)",
        "TRCT assinado + Termo de Quitacao",
        "Guia FGTS Digital (GRF) e comprovante de deposito",
      ],
      url_oficial: "https://fgtsdigital.sistema.gov.br/",
    },
    {
      ordem: 2,
      canal: "Sindicato / Contabilidade & Provisionamento",
      acao:
        `Provisionar ${formatBrlFromCents(reservaMEqC)}/mes em conta separada para absorver ` +
        "ferias e 13o da equipe e conferir piso/estabilidade em CCT.",
      documentos_sugeridos: [
        "Convencao Coletiva de Trabalho (CCT)",
        "Controle de periodos aquisitivos de ferias",
      ],
      url_oficial: "https://www.gov.br/esocial/",
    },
  ];

  const fundamento = [
    {
      norma: "CLT arts. 129-149, 477, 479 e 484-A; Lei nº 12.506/2011",
      dispositivo: "Ferias (+1/3 e abono), TRCT em 10 dias, acordo 50%/20% e aviso proporcional",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
      resumo:
        "Define verbas rescisorias por modalidade de desligamento, 3 dias extras por ano " +
        "no aviso previo (max. 90 dias) e fracionamento de ferias em ate 3 periodos.",
    },
    {
      norma: "Lei nº 4.090/1962 e Lei nº 8.036/1990",
      dispositivo: "13o salario (nov/dez) e FGTS 8% + multa rescisoria 40%/20%",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8036consol.htm",
      resumo:
        "Obriga deposito mensal de 8% sobre remuneracoes + 13o e multa rescisoria na " +
        "dispensa sem justa causa ou acordo trabalhista.",
    },
    {
      norma: "LC nº 123/2006 arts. 13 par. 3, 18 par. 5-C/5-J e 18-C",
      dispositivo: "Encargos MEI (3% INSS), Anexos I/II/III/V (CPP no DAS) e Anexo IV",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Dispoe que empresas do Simples nos Anexos I, II, III e V nao pagam 20% CPP " +
        "na folha (diferente do Anexo IV) e a folha compoe o Fator R >= 28%.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_empregador: regime,
    salario_mensal_empregado: centsToFixed(salC),
    quantidade_empregados_equipe: qtd,
    trct,
    calendario_picos: calendario,
    comparativo_regimes: compRegimes,
    fator_r_sem_equipe_pct: centsToFixed(frSemC),
    fator_r_com_equipe_pct: centsToFixed(frComC),
    destrava_fator_r_anexo_iii: destravaFr,
    economia_mensal_das_fator_r_estimada: centsToFixed(econDasFrC),
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Ferramenta 23: Calendario Fiscal & Trabalhista Personalizado (.ics)
// ---------------------------------------------------------------------------
const CAL_DTSTAMP_FIXO = "20261212T120000Z";
const CAL_URL_PGMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao";
const CAL_URL_DASN =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao";
const CAL_URL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/";
const CAL_URL_DET = "https://det.sit.trabalho.gov.br/";
const CAL_URL_NFSE = "https://www.nfse.gov.br/EmissorNacional";
const CAL_URL_FGTS_DIGITAL = "https://fgtsdigital.sistema.gov.br/";
const CAL_URL_ESOCIAL = "https://www.gov.br/esocial/";
const CAL_URL_RECEITA_IRPF = "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda";
const CAL_URL_CONTRATA = "https://www.gov.br/compras/pt-br/contratamaisbrasil";
const CAL_URL_PORTAL_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor";

function prevBusinessDayWeekendOnlyUtc(year, month1Based, day) {
  const dt = new Date(Date.UTC(year, month1Based - 1, day));
  const wd = dt.getUTCDay();
  if (wd === 6) {
    dt.setUTCDate(dt.getUTCDate() - 1);
  } else if (wd === 0) {
    dt.setUTCDate(dt.getUTCDate() - 2);
  }
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function lastBusinessDayOfMonthUtc(year, month1Based) {
  const lastDay = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  return prevBusinessDayWeekendOnlyUtc(year, month1Based, lastDay);
}

function formatUtcIsoDate(year, month1Based, day) {
  const m = String(month1Based).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function addOneDayCompactUtc(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function escapeIcsTextEngine(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function buildCalendarioIcsContent(porteLabel, ano, eventos, diasAntecedencia, incluirVespera) {
  const alarmDays = [];
  if (diasAntecedencia > 0) {
    alarmDays.push(diasAntecedencia);
  }
  if (incluirVespera && !alarmDays.includes(1)) {
    alarmDays.push(1);
  }

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario Fiscal e Trabalhista Zero-PII//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsTextEngine(`mei-br ${porteLabel} ${ano} (Zero-PII)`)}`,
  ];

  for (const ev of eventos) {
    const startCompact = ev.data_limite.replace(/-/g, "");
    const endCompact = addOneDayCompactUtc(ev.data_limite);
    const descFull =
      `${ev.descricao} | Competencia: ${ev.competencia} | ` +
      `Multa/Risco: ${ev.multa_atraso_resumo} | Base legal: ${ev.base_legal} | ` +
      `Canal oficial: ${ev.url_oficial}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:mei-br-${ev.codigo}@vstiago.github.io`,
      `DTSTAMP:${CAL_DTSTAMP_FIXO}`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsTextEngine(ev.titulo)}`,
      `DESCRIPTION:${escapeIcsTextEngine(descFull)}`,
      `CATEGORIES:${ev.categoria.toUpperCase()}`,
      `URL:${ev.url_oficial}`,
    );
    for (const d of alarmDays) {
      lines.push(
        "BEGIN:VALARM",
        `TRIGGER:-P${d}D`,
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsTextEngine(ev.titulo)}`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

export function evaluateCalendarioObrigacoes(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const inp = rawInput || {};
  const porte = inp.porte_perfil ?? "mei_geral";
  if (!["mei_geral", "mei_caminhoneiro", "me_simples"].includes(porte)) {
    throw new Error(`Porte de calendario invalido: '${porte}'`);
  }
  const ano = clampInt(inp.ano_calendario, 2027, 2026, 2030);
  const possuiEmpregado = Boolean(inp.possui_empregado ?? false);
  const comercio = Boolean(inp.atividade_comercio_icms ?? false);
  const servicos = inp.atividade_servicos_iss !== undefined ? Boolean(inp.atividade_servicos_iss) : true;
  const optHibrido = Boolean(inp.optante_hibrido_ibs_cbs ?? false);
  const vendeGoverno = Boolean(inp.vende_para_governo ?? false);
  const sujeitoFatorR = Boolean(inp.sujeito_fator_r ?? false);
  const possuiPerdao = Boolean(inp.possui_perdao_lc238 ?? false);
  const diasAntec = clampInt(inp.dias_antecedencia_alerta, 3, 0, 30);
  const incluirVespera = inp.incluir_alerta_vespera !== undefined ? Boolean(inp.incluir_alerta_vespera) : true;
  const estrategiaRaw = inp.estrategia_nf_pf_2027 ?? "nao_informada";
  if (
    !["nao_informada", "dasn_anual", "consolidada_mensal", "individual_por_operacao"].includes(
      estrategiaRaw,
    )
  ) {
    throw new Error(`Estrategia NF PF 2027 invalida: '${estrategiaRaw}'`);
  }
  const diaConsRaw = inp.dia_fechamento_nf_consolidada;
  let diaConsParsed = null;
  if (diaConsRaw !== undefined && diaConsRaw !== null && String(diaConsRaw).trim() !== "") {
    const num = typeof diaConsRaw === "number" ? diaConsRaw : Number(String(diaConsRaw).trim());
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 28) {
      throw new Error("dia_fechamento_nf_consolidada deve ser um inteiro entre 1 e 28.");
    }
    diaConsParsed = num;
  }

  const isMei = porte === "mei_geral" || porte === "mei_caminhoneiro";
  const nfPfAtivo = isMei && ano >= 2027;
  const estrategiaPf = nfPfAtivo ? estrategiaRaw : "nao_informada";
  const diaNfCons = diaConsParsed ?? 26;
  let dasnRelSuffix = "";
  if (estrategiaPf === "dasn_anual") {
    if (comercio) {
      dasnRelSuffix =
        " Separar no Relatorio Mensal vendas PJ / PF c/ NF individual x PF s/ NF " +
        "individual. Comercio/carga com transito fisico exige nota fiscal em transito " +
        "(ressalva: manuais/NTs operacionais pendentes).";
    } else {
      dasnRelSuffix =
        " Separar no Relatorio Mensal vendas PJ / PF c/ NF individual x PF s/ NF " +
        "individual (ressalva: manuais/NTs operacionais da DASN como DF-e ainda pendentes).";
    }
  }
  let dasMeiC = 0n;
  if (isMei) {
    const smC = toCents(params.salario_minimo.valor);
    const inssAliq =
      porte === "mei_caminhoneiro" ? params.mei.inss_aliquota_caminhoneiro : params.mei.inss_aliquota_geral;
    const dasInssC = mulScaledHalfUp(smC, inssAliq);
    dasMeiC =
      dasInssC +
      (comercio ? toCents(params.mei.icms_fixo) : 0n) +
      (servicos ? toCents(params.mei.iss_fixo) : 0n);
  }

  const maedMinC = toCents(params.mei.maed_minimo);
  const maedEspC = mulScaledHalfUp(maedMinC, params.mei.maed_reducao_espontanea);
  const dasStr = formatBrlFromCents(dasMeiC);
  const maedMinStr = formatBrlFromCents(maedMinC);
  const maedEspStr = formatBrlFromCents(maedEspC);

  const eventos = [];
  let mensaisCount = 0;

  // A. 12 vencimentos mensais (DAS-MEI ou PGDAS-D/DAS ME)
  for (let m = 1; m <= 12; m += 1) {
    const dueDt = nextBusinessDayWeekendOnlyUtc(ano, m, 20);
    const compM = m === 1 ? 12 : m - 1;
    const compY = m === 1 ? ano - 1 : ano;
    const compMPad = String(compM).padStart(2, "0");
    const mPad = String(m).padStart(2, "0");
    const compStr = `${compY}-${compMPad}`;
    const dasnRelAplica = compY >= 2027 ? dasnRelSuffix : "";
    const isPerdaoMonth =
      isMei && possuiPerdao && compY === 2027 && compM >= 1 && compM <= params.perdao_lc238.meses_adimplencia_obrigatoria;

    if (isMei && isPerdaoMonth) {
      eventos.push({
        codigo: `das-perdao-lc238-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `DAS-MEI ${compMPad}/${compY} (PERDAO LC 238 ${compM}/6) + Relatorio Mensal`,
        categoria: "perdao_lc238",
        criticidade: "critica",
        descricao:
          `Pagamento IMPRESCINDIVEL em dia (${dasStr} estimado) no PGMEI oficial ` +
          "e atualizacao do Relatorio Mensal Anexo X ate dia 20 do mes seguinte." +
          dasnRelAplica,
        multa_atraso_resumo:
          "PERDA INTEGRAL DO PERDAO LC 238/2026 + multa 0,33%/dia (max. 20%) + Selic",
        base_legal: "LC no 238/2026 art. 5 par. 4; Portaria Conjunta RFB/PGFN no 740/2026",
        url_oficial: CAL_URL_PGMEI,
      });
    } else if (isMei) {
      eventos.push({
        codigo: `das-mei-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `Vencimento DAS-MEI (${compMPad}/${compY}) + Relatorio Mensal`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          `Emitir guia oficial no PGMEI (${dasStr} estimado; sem taxas extras) e ` +
          "preencher Relatorio Mensal de Receitas Brutas (Anexo X)." +
          dasnRelAplica,
        multa_atraso_resumo: "Multa de 0,33%/dia (teto 20%) + Selic e risco de exclusao do SIMEI",
        base_legal: "Res. CGSN no 140/2018 arts. 40 e 106 par. 1",
        url_oficial: CAL_URL_PGMEI,
      });
    } else {
      eventos.push({
        codigo: `pgdas-das-me-${ano}-${mPad}`,
        data_limite: dueDt,
        competencia: compStr,
        titulo: `PGDAS-D e Vencimento DAS Simples (${compMPad}/${compY})`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          "Transmitir apuracao mensal no PGDAS-D (segregando monofasicos/ST/ISS " +
          "retido) e quitar DAS dentro do prazo legal.",
        multa_atraso_resumo: "Multa mora 0,33%/dia (teto 20%) + Selic; MAED na omissao do PGDAS-D",
        base_legal: "LC no 123/2006 art. 21 III; Res. CGSN no 140/2018 arts. 38 e 40",
        url_oficial: CAL_URL_SIMPLES,
      });
    }
    mensaisCount += 1;
  }

  // B. Declaracoes anuais e janela de opcao
  eventos.push({
    codigo: `janela-opcao-simples-simei-${ano}`,
    data_limite: lastBusinessDayOfMonthUtc(ano, 1),
    competencia: `Exercicio ${ano}`,
    titulo: `Fim da janela de opcao/reingresso Simples & SIMEI (${ano})`,
    categoria: "declaracao",
    criticidade: "critica",
    descricao:
      "Ultimo dia util de janeiro para solicitar opcao ou regularizar pendencias " +
      "fiscais e evitar permanencia no Lucro Presumido durante todo o ano.",
    multa_atraso_resumo: "Exclusao durante todo o ano-calendario e salto tributario ao Presumido",
    base_legal: "LC no 123/2006 art. 16 par. 2; Res. CGSN no 140/2018 arts. 6 e 102",
    url_oficial: CAL_URL_SIMPLES,
  });

  if (isMei) {
    let dasnDesc =
      "Declarar gratuitamente o faturamento bruto total (comercio e servicos) " +
      "em gov.br/mei e informar se houve empregado no ano anterior.";
    let dasnBaseLegal = "Res. CGSN no 140/2018 arts. 107 e 109 (MAED)";
    if (estrategiaPf === "dasn_anual" && ano >= 2028) {
      dasnDesc +=
        ` Estrategia DASN anual PF (Res. CGSN 195/2026): cobre vendas PF sem CNPJ ` +
        `do ano-base ${ano - 1} sem duplicar notas individuais ja emitidas ` +
        "(ressalva: manuais/NTs operacionais pendentes).";
      dasnBaseLegal = "Res. CGSN no 140/2018 arts. 106-C (Res. CGSN 195/2026), 107 e 109 (MAED)";
    }
    eventos.push({
      codigo: `dasn-simei-${ano}`,
      data_limite: formatUtcIsoDate(ano, 5, 31),
      competencia: `Ano-base ${ano - 1}`,
      titulo: `Entrega da DASN-SIMEI anual (ano-calendario ${ano - 1})`,
      categoria: "declaracao",
      criticidade: "critica",
      descricao: dasnDesc,
      multa_atraso_resumo:
        `MAED 2%/mes (teto 20%), minimo ${maedMinStr} ` +
        `(${maedEspStr} se entrega espontanea) + inaptidao do CNPJ`,
      base_legal: dasnBaseLegal,
      url_oficial: CAL_URL_DASN,
    });
  } else {
    eventos.push({
      codigo: `informes-rendimentos-me-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 2),
      competencia: `Ano-base ${ano - 1}`,
      titulo: "Fechamento eSocial/EFD-Reinf e Informes de Rendimentos (Socios/Empregados)",
      categoria: "declaracao",
      criticidade: "alta",
      descricao:
        "Disponibilizar comprovantes anuais de pro-labore, lucros distribuidos " +
        "(atencao a trava de R$ 50 mil/mes da Lei 15.270/2025) e salarios.",
      multa_atraso_resumo: "Multa por falta de entrega do informe e divergencia na malha IRPF",
      base_legal: "IN RFB no 2.060/2021; Lei no 15.270/2025",
      url_oficial: CAL_URL_ESOCIAL,
    });
    eventos.push({
      codigo: `defis-me-${ano}`,
      data_limite: formatUtcIsoDate(ano, 3, 31),
      competencia: `Ano-base ${ano - 1}`,
      titulo: `Entrega da DEFIS — Simples Nacional (ano-base ${ano - 1})`,
      categoria: "declaracao",
      criticidade: "critica",
      descricao:
        "Transmitir no Portal do Simples Nacional os dados economicos, estoque, " +
        "despesas e lucros distribuidos isentos aos socios no ano anterior.",
      multa_atraso_resumo: "Bloqueio da apuracao PGDAS-D a partir de marco ate transmissao da DEFIS",
      base_legal: "LC no 123/2006 art. 25; Res. CGSN no 140/2018 art. 72",
      url_oficial: CAL_URL_SIMPLES,
    });
  }

  eventos.push({
    codigo: `dirpf-titular-${ano}`,
    data_limite: lastBusinessDayOfMonthUtc(ano, 5),
    competencia: `Ano-base ${ano - 1}`,
    titulo: `Prazo DIRPF Pessoa Fisica (Titular MEI/Socios ME - ${ano})`,
    categoria: "declaracao",
    criticidade: "alta",
    descricao:
      "Verificar obrigatoriedade pelos rendimentos tributaveis e isentos " +
      "(regra 8%/16%/32% no MEI ou lucro contabil/DRE) do ano anterior.",
    multa_atraso_resumo: "Multa 1%/mes sobre imposto devido (minimo R$ 165,74, teto 20%)",
    base_legal: "Lei no 9.249/1995 art. 15; Lei no 15.270/2025",
    url_oficial: CAL_URL_RECEITA_IRPF,
  });

  // C. DET
  eventos.push({
    codigo: `det-verificacao-sem1-${ano}`,
    data_limite: prevBusinessDayWeekendOnlyUtc(ano, 2, 10),
    competencia: `1o Semestre ${ano}`,
    titulo: "Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 1",
    categoria: "trabalhista",
    criticidade: "critica",
    descricao:
      "Acessar caixa postal no DET com Gov.br prata/ouro e checar e-mail de alerta " +
      "(obrigatorio inclusive para MEI sem empregados).",
    multa_atraso_resumo: "Ciencia tacita automatica em 15 dias + risco de auto de infracao MTE",
    base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    url_oficial: CAL_URL_DET,
  });
  eventos.push({
    codigo: `det-verificacao-sem2-${ano}`,
    data_limite: prevBusinessDayWeekendOnlyUtc(ano, 8, 10),
    competencia: `2o Semestre ${ano}`,
    titulo: "Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 2",
    categoria: "trabalhista",
    criticidade: "alta",
    descricao:
      "Validar contatos atualizados, procuracoes e eventuais notificacoes da " +
      "Inspecao do Trabalho na plataforma DET.",
    multa_atraso_resumo: "Ciencia tacita automatica apos 15 dias corridos do envio no portal DET",
    base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    url_oficial: CAL_URL_DET,
  });

  // D. NFS-e Padrao Nacional & NF PF 2027
  if (servicos || isMei) {
    const pfVigente = ano >= 2027 || Boolean(params.nf_regras.obriga_nf_pf);
    const tituloNfse = pfVigente
      ? `Revisao NFS-e Padrao Nacional & Regra NF Pessoa Fisica (${ano})`
      : `Adequacao Emissor Nacional NFS-e (${ano} -> pre-2027)`;
    let descNfse = pfVigente
      ? "Conferir cadastro gov.br no Emissor Nacional NFS-e, codigos NBS/tributacao " +
        "IBS/CBS e politica para vendas a Pessoa Fisica (CGSN 190/195/196)."
      : "Testar cadastro no Emissor Nacional NFS-e e preparar rotinas antes de 2027.";
    if (estrategiaPf === "consolidada_mensal") {
      descNfse +=
        " Estrategia consolidada mensal PF: conferir fechamento ate ultimo dia do " +
        "proprio mes da operacao (anti-duplicidade com notas individuais PJ/PF).";
    } else if (estrategiaPf === "dasn_anual") {
      descNfse +=
        " Estrategia DASN anual PF (Res. CGSN 195/2026): manter separacao PJ/PF c/ NF " +
        "indiv. vs. PF s/ NF indiv. no Relatorio Mensal (ano-base 2027 entregue em " +
        "2028+; ressalva: manuais/NTs pendentes).";
      if (comercio) {
        descNfse += " Comercio/carga com transito fisico segue exigencia SEFAZ de nota em transito.";
      }
    } else if (estrategiaPf === "individual_por_operacao") {
      descNfse +=
        " Estrategia individual por operacao: emitir nota individual para todas as " +
        "vendas PJ e PF, sem consolidacao mensal.";
    }
    eventos.push({
      codigo: `nfse-padrao-nacional-check-${ano}`,
      data_limite: nextBusinessDayWeekendOnlyUtc(ano, 1, 15),
      competencia: `Exercicio ${ano}`,
      titulo: tituloNfse,
      categoria: "reforma_nfse",
      criticidade: "alta",
      descricao: descNfse,
      multa_atraso_resumo: "Bloqueio de faturamento PJ/prefeitura e perda de competitividade em licitacoes",
      base_legal: "Res. CGSN no 140/2018 arts. 106 e 106-C (CGSN 190/195/196/2026)",
      url_oficial: CAL_URL_NFSE,
    });
  }

  // D2. 12 lembretes mensais da NF Consolidada Mensal PF (art. 106-C par. unico, CGSN 196/2026)
  if (estrategiaPf === "consolidada_mensal") {
    let canalConsNota;
    if (servicos && comercio) {
      canalConsNota =
        "Separar Servicos (Emissor Nacional NFS-e) de Comercio/Industria " +
        "(SEFAZ estadual; remessas com transito fisico exigem NF-e/NFA-e mesmo sem pedido PF).";
    } else if (comercio) {
      canalConsNota =
        "Emitir via SEFAZ estadual para vendas presenciais elegiveis " +
        "(remessas com transito fisico exigem NF-e/NFA-e mesmo sem pedido PF).";
    } else {
      canalConsNota =
        "Emitir via Emissor Nacional NFS-e (gov.br Prata/Ouro) para servicos " +
        "prestados a PF sem pedido.";
    }
    const urlCons = servicos ? CAL_URL_NFSE : CAL_URL_PORTAL_MEI;
    for (let m = 1; m <= 12; m += 1) {
      const mPad = String(m).padStart(2, "0");
      let dtCons = prevBusinessDayWeekendOnlyUtc(ano, m, diaNfCons);
      if (dtCons.slice(0, 7) !== `${ano}-${mPad}`) {
        dtCons = nextBusinessDayWeekendOnlyUtc(ano, m, diaNfCons);
      }
      eventos.push({
        codigo: `nf-consolidada-pf-${ano}-${mPad}`,
        data_limite: dtCons,
        competencia: `${ano}-${mPad}`,
        titulo: `Emissao NF Consolidada Mensal PF (${mPad}/${ano}) — Prazo: ultimo dia do mes`,
        categoria: "reforma_nfse",
        criticidade: "alta",
        descricao:
          `Prazo legal: ultimo dia do proprio mes da operacao (${mPad}/${ano}) ` +
          "— art. 106-C, par. unico, Res. CGSN no 196/2026 (nao prorroga para o " +
          "mes seguinte; nao confundir com dia 20 do DAS/Relatorio Mensal). " +
          "NAO incluir/duplicar vendas PJ nem PF com nota individual. " +
          `${canalConsNota} ` +
          "Ressalva: manuais/NTs operacionais de emissao consolidada ainda pendentes.",
        multa_atraso_resumo:
          "Risco de autuacao por descumprimento de obrigacao acessoria fiscal 2027+ " +
          "(LC 123 art. 26 par. 6 II)",
        base_legal:
          "LC 123/2006 art. 26 par. 6 II (LC 214/2025); " +
          "Res. CGSN 140/2018 art. 106-C par. unico (CGSN 196/2026)",
        url_oficial: urlCons,
      });
      mensaisCount += 1;
    }
  }

  // E. Janelas semestrais IBS/CBS
  if (optHibrido) {
    eventos.push({
      codigo: `janela-ibs-cbs-marco-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 3),
      competencia: `1a Janela ${ano}`,
      titulo: "Janela Semestral IBS/CBS Fora do DAS - Marco (efeitos Julho)",
      categoria: "reforma_nfse",
      criticidade: "critica",
      descricao:
        "Ultimo dia util de marco para optar ou desistir da apuracao hibrida de " +
        "IBS/CBS fora do DAS com efeito a partir de 01/07.",
      multa_atraso_resumo: "Perda da janela vincula a empresa ao regime atual por todo o 2o semestre",
      base_legal: "LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
      url_oficial: CAL_URL_SIMPLES,
    });
    eventos.push({
      codigo: `janela-ibs-cbs-setembro-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 9),
      competencia: `2a Janela ${ano}`,
      titulo: `Janela Semestral IBS/CBS Fora do DAS - Setembro (efeitos Jan/${ano + 1})`,
      categoria: "reforma_nfse",
      criticidade: "critica",
      descricao:
        `Ultimo dia util de setembro para definir apuracao hibrida de IBS/CBS ` +
        `para o inicio do ano-calendario de ${ano + 1}.`,
      multa_atraso_resumo: "Perda da janela vincula a empresa ao regime atual no semestre seguinte",
      base_legal: "LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
      url_oficial: CAL_URL_SIMPLES,
    });
  }

  // F. Pre-check 2026 Perdao LC 238
  if (isMei && possuiPerdao && ano === 2026) {
    eventos.push({
      codigo: "perdao-lc238-precheck-2026",
      data_limite: prevBusinessDayWeekendOnlyUtc(2026, 12, 18),
      competencia: "2026-12",
      titulo: "Pre-check Perdao LC 238: Apurar PGMEI/DASN antes de 01/01/2027",
      categoria: "perdao_lc238",
      criticidade: "critica",
      descricao:
        "Conferir e apurar meses nao apurados no PGMEI e DASN-SIMEI pendentes para " +
        "habilitar a baixa automatica dos debitos ate 13/10/2026 em 01/01/2027.",
      multa_atraso_resumo: "Sem apuracao previa no PGMEI, a baixa automatica fica pendente na Receita",
      base_legal: "LC no 238/2026 arts. 5 e 6; Portaria Conjunta RFB/PGFN no 740/2026",
      url_oficial: CAL_URL_PGMEI,
    });
  }

  // G. Empregado CLT
  if (possuiEmpregado) {
    for (let m = 1; m <= 12; m += 1) {
      const dueFgts = prevBusinessDayWeekendOnlyUtc(ano, m, 20);
      const compM = m === 1 ? 12 : m - 1;
      const compY = m === 1 ? ano - 1 : ano;
      const compMPad = String(compM).padStart(2, "0");
      const mPad = String(m).padStart(2, "0");
      const compStr = `${compY}-${compMPad}`;
      if (isMei) {
        eventos.push({
          codigo: `esocial-dae-mei-${ano}-${mPad}`,
          data_limite: dueFgts,
          competencia: compStr,
          titulo: `eSocial + FGTS Digital + DAE MEI (${compMPad}/${compY})`,
          categoria: "trabalhista",
          criticidade: "critica",
          descricao:
            "Fechar folha no eSocial Simplificado, emitir DAE (8% FGTS + 3% INSS " +
            "patronal + INSS retido) e pagar ate dia 20 (antecipa se fds).",
          multa_atraso_resumo: "Encargos FGTS Digital + multa administrativa CLT / art. 47 eSocial",
          base_legal: "Lei no 14.438/2022; LC no 123/2006 art. 18-C; Manual eSocial",
          url_oficial: CAL_URL_FGTS_DIGITAL,
        });
      } else {
        eventos.push({
          codigo: `esocial-fgts-dctfweb-me-${ano}-${mPad}`,
          data_limite: dueFgts,
          competencia: compStr,
          titulo: `eSocial, FGTS Digital & DCTFWeb (${compMPad}/${compY})`,
          categoria: "trabalhista",
          criticidade: "critica",
          descricao:
            "Transmitir eventos de folha no eSocial/EFD-Reinf, pagar guia GFD " +
            "(FGTS Digital, antecipa para sexta se fds) e quitar DCTFWeb.",
          multa_atraso_resumo: "Multa DCTFWeb minima R$ 200/R$ 500 + juros Selic no FGTS Digital",
          base_legal: "Lei no 8.036/1990 art. 15 (Lei 14.438/2022); IN RFB 2.005/2021",
          url_oficial: CAL_URL_FGTS_DIGITAL,
        });
      }
      mensaisCount += 1;
    }

    eventos.push({
      codigo: `decimo-terceiro-1p-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 11, 30),
      competencia: `${ano}-11`,
      titulo: `Pagamento 1a Parcela do 13o Salario da Equipe (${ano})`,
      categoria: "trabalhista",
      criticidade: "critica",
      descricao:
        "Pagar 50% do salario bruto ao(s) empregado(s) sem descontos de INSS/IRRF " +
        "ate 30 de novembro (antecipado para ultimo dia util se fim de semana).",
      multa_atraso_resumo: "Multa administrativa MTE por empregado prejudicado",
      base_legal: "Lei no 4.090/1962; Lei no 4.749/1965 art. 2",
      url_oficial: CAL_URL_ESOCIAL,
    });
    eventos.push({
      codigo: `decimo-terceiro-2p-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 12, 20),
      competencia: `${ano}-12`,
      titulo: `Pagamento 2a Parcela do 13o Salario & eSocial 13o (${ano})`,
      categoria: "trabalhista",
      criticidade: "critica",
      descricao:
        "Pagar 2a parcela do 13o salario com descontos de INSS/IRRF ate 20/12 " +
        "e fechar folha anual S-1299 de 13o no eSocial + FGTS Digital.",
      multa_atraso_resumo: "Multa MTE + juros FGTS/INSS por atraso na guia do 13o",
      base_legal: "Lei no 4.749/1965 art. 1; Portaria MTP no 671/2021",
      url_oficial: CAL_URL_FGTS_DIGITAL,
    });
  }

  // H. Comercio / ICMS
  if (comercio) {
    const descCom = isMei
      ? "Conferir razao compras/faturamento (trava 80% do art. 18-A) e recolhimento de DIFAL / antecipacao ICMS interestadual."
      : "Conferir inventario de estoque, segregacao PGDAS-D (monofasicos/ICMS-ST) e guias de DIFAL interestadual.";
    eventos.push({
      codigo: `comercio-icms-sem1-${ano}`,
      data_limite: lastBusinessDayOfMonthUtc(ano, 6),
      competencia: `1o Semestre ${ano}`,
      titulo: "Auditoria Semestral Comercio: Trava 80% MEI, ST/Monofasico & DIFAL",
      categoria: "tributaria",
      criticidade: "media",
      descricao: descCom,
      multa_atraso_resumo: "Desenquadramento retroativo MEI ou pagamento a maior no Simples",
      base_legal: "LC no 123/2006 art. 18-A par. 4 III e art. 13 par. 1 XIII",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    });
    eventos.push({
      codigo: `comercio-icms-sem2-${ano}`,
      data_limite: prevBusinessDayWeekendOnlyUtc(ano, 12, 15),
      competencia: `Fechamento ${ano}`,
      titulo: "Fechamento Anual Comercio: Estoque, Notas Entrada & DIFAL",
      categoria: "tributaria",
      criticidade: "media",
      descricao: descCom,
      multa_atraso_resumo: "Risco de desenquadramento na trava 80% ou omissao no inventario da DEFIS",
      base_legal: "Res. CGSN no 140/2018 arts. 72 e 115",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    });
  }

  // I. Fator R (ME)
  if (sujeitoFatorR && !isMei) {
    for (const [q, month] of [
      [1, 3],
      [2, 6],
      [3, 9],
      [4, 11],
    ]) {
      eventos.push({
        codigo: `fator-r-revisao-q${q}-${ano}`,
        data_limite: lastBusinessDayOfMonthUtc(ano, month),
        competencia: `T${q}/${ano}`,
        titulo: `Revisao Trimestral Fator R >= 28% (Q${q}/${ano})`,
        categoria: "tributaria",
        criticidade: "alta",
        descricao:
          "Conferir folha + pro-labore dos ultimos 12 meses (FS12/RBT12 >= 28%) " +
          "antes do fechamento do PGDAS-D para tributar no Anexo III (6%) em vez do Anexo V (15,5%).",
        multa_atraso_resumo: "Cair no Anexo V eleva a aliquota inicial de 6% para 15,5% (+9,5 p.p.)",
        base_legal: "LC no 123/2006 art. 18 par. 5-J e par. 5-M",
        url_oficial: CAL_URL_SIMPLES,
      });
    }
  }

  // J. Vendas ao Governo
  if (vendeGoverno) {
    for (const [q, month] of [
      [1, 3],
      [2, 6],
      [3, 9],
      [4, 12],
    ]) {
      eventos.push({
        codigo: `governo-cnd-sicaf-q${q}-${ano}`,
        data_limite: prevBusinessDayWeekendOnlyUtc(ano, month, 15),
        competencia: `T${q}/${ano}`,
        titulo: `Renovacao CNDs, FGTS & SICAF / Contrata+Brasil (T${q}/${ano})`,
        categoria: "governo",
        criticidade: "media",
        descricao:
          "Verificar regularidade de CND Federal/PGFN, CRF-FGTS, CNDT e baliza " +
          "do art. 48 LC 123 para manter habilitacao no Contrata+Brasil e PNCP.",
        multa_atraso_resumo: "Inabilitacao em dispensas eletronicas e retencao de pagamento publico",
        base_legal: "Lei no 14.133/2021 art. 68; LC no 238/2026 art. 8",
        url_oficial: CAL_URL_CONTRATA,
      });
    }
  }

  eventos.sort((a, b) => {
    if (a.data_limite !== b.data_limite) {
      return a.data_limite < b.data_limite ? -1 : 1;
    }
    if (a.codigo !== b.codigo) {
      return a.codigo < b.codigo ? -1 : 1;
    }
    return 0;
  });

  const totalEventos = eventos.length;
  const eventosCriticos = eventos.filter((e) => e.criticidade === "critica").length;
  const anuaisCount = totalEventos - mensaisCount;

  const checklistDet = [
    {
      codigo: "det-acesso-govbr",
      titulo: "Primeiro acesso e atualizacao cadastral no DET (.gov.br)",
      obrigatorio_para_perfil: true,
      prazo_referencia: "Obrigatorio para 100% dos CNPJs (inclusive MEI sem empregado)",
      acao_pratica:
        "Entrar em det.sit.trabalho.gov.br com conta Gov.br nivel Prata ou Ouro, " +
        "cadastrar palavra-chave e ate 3 e-mails de notificacao ativos.",
      risco_ou_multa: "Sem e-mail valido, intimacoes correm sem aviso em sua caixa postal",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-procuracao-spe",
      titulo: "Procuracao eletronica no SPE para contador ou responsavel",
      obrigatorio_para_perfil: !isMei || possuiEmpregado,
      prazo_referencia: "Imediato ao contratar ou constituir ME",
      acao_pratica:
        "Cadastrar procuracao especifica no Sistema de Procuracoes Eletronicas (SPE) " +
        "para monitoramento continuo de alertas trabalhistas.",
      risco_ou_multa: "Perda de prazo de defesa administrativa perante a Auditoria Fiscal",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-rotina-15d",
      titulo: "Rotina quinzenal/semestral da caixa postal DET",
      obrigatorio_para_perfil: true,
      prazo_referencia: "Ciencia tacita ocorre em 15 dias corridos apos postagem",
      acao_pratica:
        "Checar a caixa postal no DET sempre que houver disparo de e-mail ou nas datas semestrais do calendario.",
      risco_ou_multa: "Decisao definitiva por revelia e multa trabalhista (CLT art. 630 par. 6)",
      url_oficial: CAL_URL_DET,
    },
    {
      codigo: "det-esocial-fgts",
      titulo: "Integracao DET + FGTS Digital + eSocial (empregador)",
      obrigatorio_para_perfil: possuiEmpregado,
      prazo_referencia: "Mensal ate dia 20 (antecipado se sabado/domingo)",
      acao_pratica:
        "Manter cadastro de empregados e eventos S-2200/S-1200 consistentes com guias do FGTS Digital e DAE.",
      risco_ou_multa: "Bloqueio de CRF-FGTS e notificacao direta via caixa postal DET",
      url_oficial: CAL_URL_FGTS_DIGITAL,
    },
  ];

  const checklistNfse = [
    {
      codigo: "nfse-credenciamento",
      titulo: "Habilitacao no Emissor Nacional NFS-e (.gov.br)",
      obrigatorio_para_perfil: servicos || isMei,
      prazo_referencia: "Continuo (obrigatorio nacionalmente para prestadores MEI/ME)",
      acao_pratica:
        "Acessar nfse.gov.br/EmissorNacional com Gov.br Prata/Ouro ou certificado, " +
        `cadastrar servico favorito, serie padrao (zero taxa) e revisar ${isMei ? "opSimpNac=2 (MEI)" : "opSimpNac=3 (ME/EPP Simples Nacional)"}, ` +
        "cTribNac e cNBS (NT 009).",
      risco_ou_multa: "Impossibilidade de faturar tomadores PJ ou orgaos publicos",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-regra-pf-2027",
      titulo: "Regra de emissao para Pessoa Fisica (Res. CGSN 190/195/196)",
      obrigatorio_para_perfil: isMei,
      prazo_referencia:
        "Consolidada: ultimo dia do proprio mes da operacao | " +
        "DASN: ano-base 2027 entregue em 2028+",
      acao_pratica:
        "A partir de 2027, PF sem pedido aceita nota individual, consolidada mensal " +
        "(ate ultimo dia do proprio mes; NAO incluir PJ nem PF c/ nota indiv.) ou " +
        "DASN-SIMEI anual (operacoes 2027+, entregues em 2028+). " +
        "Se o cliente PF solicitar nota individual, ela e obrigatoria (no Livro-Caixa, " +
        "nao mover 'PF s/ NF indiv.' para 'com NF indiv.'). " +
        "Ressalva: manuais/NTs oficiais pendentes.",
      risco_ou_multa: "Autuacao por falta de documento fiscal em fiscalizacao 2027+",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-padrao-nbs-ibs",
      titulo: "Adequacao do layout NFS-e ao NBS e tags IBS/CBS (LC 214/2025)",
      obrigatorio_para_perfil: !isMei && servicos,
      prazo_referencia: "Transicao 2026-2027 (obrigatorio para MEs em servicos)",
      acao_pratica:
        "Conferir com o ERP/contador o mapeamento do codigo NBS e campos informativos " +
        "de IBS/CBS na NFS-e padrao nacional ou padrao convenio.",
      risco_ou_multa: "Rejeicao de notas por prefeituras integradas ao ADN em 2027+",
      url_oficial: CAL_URL_NFSE,
    },
    {
      codigo: "nfse-comercio-nfe-nfce",
      titulo: "NF-e / NFC-e estadual para vendas de mercadorias (Comercio)",
      obrigatorio_para_perfil: comercio,
      prazo_referencia: "Por operacao para PJ, interestadual ou quando exigido pela UF",
      acao_pratica:
        "Validar credenciamento na SEFAZ estadual (NF-e / NFC-e / NFA-e), exigencia " +
        "de documento fiscal em transito fisico (Correios/transportadora) e CSOSN " +
        "102/500 sem destaque indevido de ICMS.",
      risco_ou_multa: "Apreensao de mercadoria em transito e perda de enquadramento",
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    },
  ];

  const porteSlug = porte.replace(/_/g, "-");
  const porteTituloMap = {
    mei_geral: "MEI Geral",
    mei_caminhoneiro: "MEI Caminhoneiro",
    me_simples: "ME Simples Nacional",
  };
  const porteTitulo = porteTituloMap[porte];
  const icsNome = `calendario-${porteSlug}-${ano}.ics`;
  const icsConteudo = buildCalendarioIcsContent(
    porteTitulo,
    ano,
    eventos,
    diasAntec,
    incluirVespera,
  );

  const alertas = [
    "DET OBRIGATORIO INCLUSIVE PARA MEI SEM EMPREGADO (Decreto 11.905/2024): " +
      "todos os CNPJs devem manter e-mail ativo em det.sit.trabalho.gov.br; " +
      "intimacoes tem ciencia tacita em 15 dias corridos mesmo sem abertura.",
  ];
  if (isMei && possuiPerdao && ano === 2027) {
    alertas.push(
      "PERDAO LC 238/2026 (ALERTA MAXIMO 01-06/2027): atraso de 1 unico dia em qualquer " +
        "dos 6 DAS de janeiro a junho de 2027 cancela integralmente a remissao federal.",
    );
  }
  if (!isMei && possuiPerdao) {
    alertas.push(
      "OBSERVACAO LC 238/2026: o perdao de 6 meses aplica-se a debitos do SIMEI (MEI) " +
        "vencidos ate 13/10/2026; empresas no Simples Nacional (ME) seguem PGFN/60x.",
    );
  }
  if (isMei && sujeitoFatorR) {
    alertas.push(
      "OBSERVACAO FATOR R: o Fator R (28%) aplica-se a ME no Simples Nacional; enquanto " +
        "enquadrado no MEI o valor do DAS mensal permanece fixo.",
    );
  }
  if (possuiEmpregado) {
    alertas.push(
      "REGRA DE FIM DE SEMANA OPOSTA (Lei 14.438/2022 vs. CGSN 140): quando dia 20 cai " +
        "no sabado/domingo, o FGTS Digital / DAE ANTECIPA para sexta-feira, enquanto o " +
        "DAS-MEI / DAS Simples PRORROGA para segunda-feira.",
    );
  }
  if (optHibrido) {
    alertas.push(
      "JANELAS IBS/CBS (Res. CGSN 190/2026): a escolha pelo regime hibrido fora do DAS " +
        "e irretratavel para o semestre seguinte, com prazo rigoroso em marco e setembro.",
    );
  }
  if (!isMei && (ano === 2026 || ano === 2027)) {
    alertas.push(
      "FIM DO REGIME DE CAIXA (Res. CGSN 196/2026, art. 144-C): ME/EPP optantes em 2026 " +
        "devem reconhecer recebiveis pendentes no fechamento de dez/2026; a partir de 2027 " +
        "vigora apenas o Regime de Competencia no Simples Nacional.",
    );
  }
  if (estrategiaPf === "consolidada_mensal") {
    alertas.push(
      `ESTRATEGIA NF CONSOLIDADA MENSAL PF (${ano}): 12 lembretes gerados ` +
        `(fechamento alvo dia ${diaNfCons}, antecipado se fds). Prazo legal e o ultimo ` +
        "dia do proprio mes da operacao (CGSN 196/2026) — diferente do dia 20 do " +
        "DAS/Relatorio Mensal. Anti-duplicidade: NAO incluir vendas PJ nem PF com nota " +
        "individual.",
    );
  } else if (estrategiaPf === "dasn_anual") {
    if (ano === 2027) {
      alertas.push(
        "ESTRATEGIA DASN ANUAL PF (ANO-BASE 2026 vs. 2027): a DASN-SIMEI entregue em " +
          "maio/2027 refere-se ao ano-base 2026 (quando PF ainda era dispensada). As " +
          "vendas PF de 2027 so entram como DF-e na DASN entregue em 2028; mantenha " +
          "separacao PJ/PF no Relatorio Mensal.",
      );
    } else {
      alertas.push(
        `ESTRATEGIA DASN ANUAL PF (${ano}): a DASN-SIMEI entregue ate 31/05/${ano} ` +
          `abrange o ano-base ${ano - 1} (operacoes PF sem nota individual; ` +
          "anti-duplicidade com notas PJ/PF ja emitidas). Ressalva: manuais/NTs " +
          "operacionais pendentes.",
      );
    }
  } else if (estrategiaPf === "individual_por_operacao") {
    alertas.push(
      `ESTRATEGIA NF INDIVIDUAL POR OPERACAO (${ano}): todas as vendas PJ e PF exigem ` +
        "emissao individual por operacao, sem consolidacao mensal.",
    );
  }
  if (params.meta.provisional) {
    alertas.push(
      `Tabela ${params.meta.version} [PROVISORIO]: confira confirmacao de decreto do ` +
        "Salario Minimo e feriados locais (datas acima ajustam apenas sabados e domingos).",
    );
  }

  const prazos = [
    {
      descricao: "Vencimento mensal DAS-MEI e PGDAS-D (dia 20, prorroga se fds)",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Res. CGSN no 140/2018 art. 40 par. 3",
    },
    {
      descricao: "Prazo anual DEFIS (ME em 31/03) e DASN-SIMEI (MEI em 31/05)",
      prazo_quantidade: !isMei ? 3 : 5,
      unidade: "meses",
      data_limite: !isMei ? formatUtcIsoDate(ano, 3, 31) : formatUtcIsoDate(ano, 5, 31),
      base_legal: "Res. CGSN no 140/2018 arts. 72 e 107",
    },
    {
      descricao: "Ciencia tacita de notificacoes no DET (Domicilio Eletronico Trabalhista)",
      prazo_quantidade: 15,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Agenda Google / Apple / Outlook (.ics)",
      acao:
        `Baixar o arquivo \`${icsNome}\` com ${totalEventos} eventos personalizados e ` +
        "importar em sua agenda principal com lembretes automaticos.",
      documentos_sugeridos: [`Arquivo \`${icsNome}\` gerado localmente (100% Zero-PII)`],
      url_oficial: isMei ? CAL_URL_PORTAL_MEI : CAL_URL_SIMPLES,
    },
    {
      ordem: 2,
      canal: "DET & Emissor Nacional NFS-e (.gov.br)",
      acao:
        "Validar e-mail de alerta ativo no DET e credenciamento gratuito no Emissor " +
        "Nacional NFS-e antes de iniciar faturamento ou contratacao.",
      documentos_sugeridos: [
        "Conta Gov.br nivel Prata ou Ouro",
        "E-mails ativos de notificacao para caixa postal DET",
      ],
      url_oficial: CAL_URL_DET,
    },
  ];

  const fundamento = [
    {
      norma: "Resolucao CGSN no 140/2018 (arts. 38, 40, 72, 102, 106-109)",
      dispositivo: "Vencimento DAS dia 20, janela janeiro, DEFIS 31/03 e DASN 31/05",
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
      resumo:
        "Estabelece prazos mensais do PGMEI/PGDAS-D com prorrogacao no fim de semana " +
        "e penalidades MAED de 2%/mes (minimo R$ 50,00) na DASN-SIMEI em atraso.",
    },
    {
      norma: "Decreto no 11.905/2024 e Portaria MTE no 3.869/2023",
      dispositivo: "Domicilio Eletronico Trabalhista (DET) e ciencia tacita em 15 dias",
      url_oficial: "https://det.sit.trabalho.gov.br/",
      resumo:
        "Obriga MEI (com ou sem empregado) e demais empresas a acompanhar notificacoes " +
        "eletronicas da Inspecao do Trabalho, com ciencia presumida em 15 dias corridos.",
    },
    {
      norma:
        "LC no 123/2006 art. 26 par. 6 II (LC 214/2025); " +
        "Res. CGSN no 190/195/196/2026; LC no 238/2026; Lei no 14.438/2022",
      dispositivo: "Janelas IBS/CBS mar/set, NFS-e PF 2027, Perdao LC 238 e FGTS dia 20",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/lei/lcp238.htm",
      resumo:
        "Regula a transicao da NFS-e 2027, opcoes semestrais do regime hibrido, os 6 " +
        "meses em dia do perdao federal e a antecipacao do FGTS no fim de semana.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte_perfil: porte,
    ano_calendario: ano,
    total_eventos: totalEventos,
    eventos_criticos: eventosCriticos,
    total_eventos_mensais: mensaisCount,
    total_eventos_anuais_periodicos: anuaisCount,
    dias_antecedencia_alerta: diasAntec,
    incluir_alerta_vespera: incluirVespera,
    das_mensal_estimado_mei: centsToFixed(dasMeiC),
    multa_minima_declaracao_atraso: centsToFixed(maedMinC),
    eventos,
    checklist_det: checklistDet,
    checklist_nfse_nacional: checklistNfse,
    ics_nome_arquivo: icsNome,
    ics_conteudo: icsConteudo,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const CG_FLOAT_MEDIO_TRADICIONAL_DIAS = 35;
const CG_URL_PORTAL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/";
const CG_URL_REFORMA_RFB =
  "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/" +
  "acoes-e-programas/reforma-tributaria";
const CG_URL_LC214 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm";

function computeSplitComponentsCents({
  fatMC,
  cmvMC,
  pctPixC,
  pctEletronicoC,
  pmrDias,
  pctInsumosCredC,
  prazoCompDias,
  aliqIvaPctC,
}) {
  if (aliqIvaPctC <= 0n || pctEletronicoC <= 0n) {
    return {
      ibsBrutoC: 0n,
      ibsCredC: 0n,
      ibsLiqC: 0n,
      perdaFloatC: 0n,
      travaCredC: 0n,
      impactoNcgC: 0n,
    };
  }
  const fatEletronicoC = divHalfUpBigInt(fatMC * pctEletronicoC, 10000n);
  const ibsBrutoC = divHalfUpBigInt(fatEletronicoC * aliqIvaPctC, 10000n);
  const baseInsumosC = divHalfUpBigInt(cmvMC * pctInsumosCredC, 10000n);
  const ibsCredRawC = divHalfUpBigInt(baseInsumosC * aliqIvaPctC, 10000n);
  const ibsCredC = ibsCredRawC < ibsBrutoC ? ibsCredRawC : ibsBrutoC;
  const ibsLiqC = ibsBrutoC > ibsCredC ? ibsBrutoC - ibsCredC : 0n;

  const ibsLiqPixC = divHalfUpBigInt(ibsLiqC * pctPixC, pctEletronicoC);
  const ibsLiqPrazoC = ibsLiqC - ibsLiqPixC;
  const diasFloatPrazo = Math.max(0, CG_FLOAT_MEDIO_TRADICIONAL_DIAS - pmrDias);
  const perdaNum = ibsLiqPixC * 35n + ibsLiqPrazoC * BigInt(diasFloatPrazo);
  const perdaFloatC = divHalfUpBigInt(perdaNum, 30n);
  const travaCredC = divHalfUpBigInt(ibsCredC * BigInt(prazoCompDias), 30n);
  const impactoNcgC = perdaFloatC + travaCredC;
  return {
    ibsBrutoC,
    ibsCredC,
    ibsLiqC,
    perdaFloatC,
    travaCredC,
    impactoNcgC,
  };
}

export function evaluateCapitalGiroSplit(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const rt = params.reforma_tributaria;

  const validRegimes = ["mei_das_fixo", "me_simples_unificado", "me_simples_hibrido"];
  const regime = validRegimes.includes(rawInput?.regime_tributario)
    ? rawInput.regime_tributario
    : "me_simples_hibrido";
  const validFases = ["vigente_2027_2028", "pleno_2033"];
  const fase = validFases.includes(rawInput?.fase_reforma)
    ? rawInput.fase_reforma
    : "vigente_2027_2028";

  const fatRaw =
    rawInput?.faturamento_mensal !== undefined &&
    rawInput?.faturamento_mensal !== null &&
    String(rawInput.faturamento_mensal).trim() !== ""
      ? rawInput.faturamento_mensal
      : "40000.00";
  const fatMC = toCents(fatRaw);
  if (fatMC <= 0n) {
    throw new Error("Faturamento mensal deve ser maior que zero.");
  }

  const margemPctC = toCents(
    rawInput?.margem_bruta_pct !== undefined &&
      rawInput?.margem_bruta_pct !== null &&
      String(rawInput.margem_bruta_pct).trim() !== ""
      ? rawInput.margem_bruta_pct
      : "45.00",
  );
  const despFixasC = normalizeNonNegCents(rawInput?.despesas_fixas_mensais, "8000.00");
  const dasPctC = normalizeNonNegCents(rawInput?.aliquota_das_atual_pct, "6.00");

  const pctPixC = normalizeNonNegCents(rawInput?.pct_vendas_pix_avista, "40.00");
  const pctCartaoC = normalizeNonNegCents(rawInput?.pct_vendas_cartao_parcelado, "35.00");
  const pctBoletoC = normalizeNonNegCents(rawInput?.pct_vendas_boleto_prazo, "25.00");
  const pctEletronicoC = pctPixC + pctCartaoC + pctBoletoC;
  if (pctEletronicoC > 10000n) {
    throw new Error("A soma de Pix + Cartao + Boleto nao pode ultrapassar 100%.");
  }
  const pctDinheiroC = 10000n - pctEletronicoC;

  const pmeDias = clampInt(rawInput?.pme_dias, 30, 0, 360);
  const pmrDias = clampInt(rawInput?.pmr_dias, 35, 0, 360);
  const pmpDias = clampInt(rawInput?.pmp_dias, 25, 0, 360);
  const pctInsumosCredC = normalizeNonNegCents(rawInput?.pct_insumos_com_credito, "70.00");
  const prazoCompDias = clampInt(rawInput?.prazo_compensacao_credito_dias, 15, 0, 60);
  const caixaInitC = normalizeNonNegCents(rawInput?.caixa_atual_disponivel, "15000.00");

  const cmvMC = divHalfUpBigInt(fatMC * (10000n - margemPctC), 10000n);
  const cicloOperacional = pmeDias + pmrDias;
  const cicloFinanceiro = pmeDias + pmrDias - pmpDias;

  const contasReceberC = divHalfUpBigInt(fatMC * BigInt(pmrDias), 30n);
  const estoquesC = divHalfUpBigInt(cmvMC * BigInt(pmeDias), 30n);
  const fornecedoresC = divHalfUpBigInt(cmvMC * BigInt(pmpDias), 30n);
  const ncgAntesC = contasReceberC + estoquesC - fornecedoresC;

  let aliqIvaFasePctC;
  const ivaCustomRaw = rawInput?.aliquota_iva_personalizada_pct;
  if (ivaCustomRaw !== undefined && ivaCustomRaw !== null && String(ivaCustomRaw).trim() !== "") {
    aliqIvaFasePctC = toCents(ivaCustomRaw);
  } else if (fase === "vigente_2027_2028") {
    const somaScaled =
      mulScaledHalfUp(100000000n, rt.cbs_aliquota_referencia) +
      mulScaledHalfUp(100000000n, rt.ibs_aliquota_referencia);
    aliqIvaFasePctC = divHalfUpBigInt(somaScaled, 10000n);
  } else {
    const somaScaled =
      mulScaledHalfUp(100000000n, rt.cbs_aliquota_plena_2033) +
      mulScaledHalfUp(100000000n, rt.ibs_aliquota_plena_2033);
    aliqIvaFasePctC = divHalfUpBigInt(somaScaled, 10000n);
  }

  const refHibrido = computeSplitComponentsCents({
    fatMC,
    cmvMC,
    pctPixC,
    pctEletronicoC,
    pmrDias,
    pctInsumosCredC,
    prazoCompDias,
    aliqIvaPctC: aliqIvaFasePctC,
  });
  const impactoHibridoRefC = refHibrido.impactoNcgC;

  let aliqAplicadaC = 0n;
  let ibsBrutoC = 0n;
  let ibsCredC = 0n;
  let ibsLiqC = 0n;
  let perdaFloatC = 0n;
  let travaCredC = 0n;
  let impactoNcgC = 0n;
  let tributoTotalC = 0n;

  if (regime === "me_simples_hibrido") {
    aliqAplicadaC = aliqIvaFasePctC;
    const comp = computeSplitComponentsCents({
      fatMC,
      cmvMC,
      pctPixC,
      pctEletronicoC,
      pmrDias,
      pctInsumosCredC,
      prazoCompDias,
      aliqIvaPctC: aliqAplicadaC,
    });
    ibsBrutoC = comp.ibsBrutoC;
    ibsCredC = comp.ibsCredC;
    ibsLiqC = comp.ibsLiqC;
    perdaFloatC = comp.perdaFloatC;
    travaCredC = comp.travaCredC;
    impactoNcgC = comp.impactoNcgC;
    const dasCheioC = divHalfUpBigInt(fatMC * dasPctC, 10000n);
    const dasResidualC = mulScaledHalfUp(
      dasCheioC,
      fase === "vigente_2027_2028" ? "0.84" : "0.50",
    );
    tributoTotalC = dasResidualC + ibsLiqC;
  } else if (regime === "me_simples_unificado") {
    tributoTotalC = divHalfUpBigInt(fatMC * dasPctC, 10000n);
  } else {
    const smC = toCents(params.salario_minimo.valor);
    const dasInssMeiC = mulScaledHalfUp(smC, params.mei.inss_aliquota_geral);
    const tributoAdicMeiC =
      pmeDias > 0 ? toCents(params.mei.icms_fixo) : toCents(params.mei.iss_fixo);
    tributoTotalC = dasInssMeiC + tributoAdicMeiC;
  }

  const ncgAposC = ncgAntesC + impactoNcgC;
  const geracaoLiqMesC = fatMC - cmvMC - despFixasC - tributoTotalC;

  const credM1C = ibsCredC > travaCredC ? ibsCredC - travaCredC : 0n;
  const pressaoM1C = impactoNcgC;
  const saldo1C = caixaInitC + geracaoLiqMesC - pressaoM1C;
  const saldo2C = saldo1C + geracaoLiqMesC;
  const saldo3C = saldo2C + geracaoLiqMesC;

  const projecao = [
    {
      mes_numero: 1,
      rotulo: "Mes 1 (Virada Split)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(credM1C),
      pressao_caixa_transicao_mes: centsToFixed(pressaoM1C),
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo1C),
    },
    {
      mes_numero: 2,
      rotulo: "Mes 2 (Estabilizacao)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(ibsCredC),
      pressao_caixa_transicao_mes: "0.00",
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo2C),
    },
    {
      mes_numero: 3,
      rotulo: "Mes 3 (Regime Continuo)",
      retencao_split_mes: centsToFixed(ibsBrutoC),
      credito_fornecedor_compensado_mes: centsToFixed(ibsCredC),
      pressao_caixa_transicao_mes: "0.00",
      geracao_operacional_liquida_mes: centsToFixed(geracaoLiqMesC),
      saldo_caixa_final_mes: centsToFixed(saldo3C),
    },
  ];

  let menorSaldoC = saldo1C;
  if (saldo2C < menorSaldoC) menorSaldoC = saldo2C;
  if (saldo3C < menorSaldoC) menorSaldoC = saldo3C;

  const reservaMinC = (ncgAposC > 0n ? ncgAposC : 0n) + despFixasC;
  const deficitGiroC = reservaMinC > caixaInitC ? reservaMinC - caixaInitC : 0n;
  const possuiDeficit = deficitGiroC > 0n || menorSaldoC < 0n;
  const sugerirCredito = possuiDeficit;
  const negMenorC = menorSaldoC < 0n ? -menorSaldoC : 0n;
  const valorCreditoSugC = possuiDeficit
    ? deficitGiroC > negMenorC
      ? deficitGiroC
      : negMenorC
    : 0n;

  const alertas = [];
  if (cicloFinanceiro > 0) {
    alertas.push(
      `CICLO FINANCEIRO DE ${cicloFinanceiro} DIAS: sua empresa financia clientes e ` +
        `estoques por ${cicloFinanceiro} dias antes de receber, exigindo NCG classica de ` +
        `${formatBrlFromCents(ncgAntesC)}.`,
    );
  } else {
    alertas.push(
      `CICLO FINANCEIRO NEGATIVO (${cicloFinanceiro} dias): fornecedores financiam a ` +
        `operacao antes do vencimento, gerando folga classica de ${formatBrlFromCents(ncgAntesC)}.`,
    );
  }

  if (regime === "me_simples_hibrido") {
    alertas.push(
      `IMPACTO SPLIT PAYMENT (LC 214/2025 arts. 31-35): a retencao automatica de ` +
        `IBS/CBS na liquidacao eletronica (${centsToFixed(pctEletronicoC)}%) reduz o float tributario ` +
        `(${formatBrlFromCents(perdaFloatC)}) e trava creditos por ${prazoCompDias}d ` +
        `(${formatBrlFromCents(travaCredC)}), elevando a NCG em ${formatBrlFromCents(impactoNcgC)}.`,
    );
  } else {
    alertas.push(
      `SEM RETENCAO DIRETA DE SPLIT NO REGIME ATUAL: no MEI e no Simples Unificado, a ` +
        `guia continua no DAS mensal; caso migre para o regime hibrido nesta fase, o aperto ` +
        `adicional de capital de giro estimado seria de ${formatBrlFromCents(impactoHibridoRefC)}.`,
    );
  }

  if (geracaoLiqMesC < 0n) {
    alertas.push(
      `QUEIMA OPERACIONAL MENSAL: receita menos CMV, despesas fixas e tributos resulta ` +
        `em ${formatBrlFromCents(geracaoLiqMesC)}/mes. Revise precos e margem bruta na Ferramenta 5 ` +
        "ou Ferramenta 21.",
    );
  }

  if (possuiDeficit) {
    alertas.push(
      `DEFICIT / APERTO DE CAPITAL DE GIRO: falta ${formatBrlFromCents(valorCreditoSugC)} entre ` +
        "caixa disponivel, transicao do Split e reserva recomendada. Avalie linhas oficiais " +
        "(ProCred 360 / Pronampe) na Ferramenta 13.",
    );
  }

  if (params.meta.provisional) {
    alertas.push(
      `Tabela ${params.meta.version} [PROVISORIO]: aliquota de referencia IBS/CBS e ` +
        "cronograma de transicao seguem LC 214/2025 e aguardam regulamentacao operacional.",
    );
  }

  const prazos = [
    {
      descricao: "Prazo medio de recebimento das vendas (PMR)",
      prazo_quantidade: Math.max(1, pmrDias),
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Fluxo comercial (Pix, cartao parcelado e boleto)",
    },
    {
      descricao: "Janela de compensacao / ressarcimento de creditos no Split Payment",
      prazo_quantidade: Math.max(1, prazoCompDias),
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "LC no 214/2025 arts. 31-35 e 39 (Split Payment e ressarcimento)",
    },
    {
      descricao: "Transicao integral do Split Payment e extincao gradual de ICMS/ISS",
      prazo_quantidade: 6,
      unidade: "anos",
      data_limite: null,
      base_legal: "EC no 132/2023 e LC no 214/2025 (cronograma 2027-2033)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Gestao Financeira & Conciliacao Bancaria",
      acao:
        `Manter reserva minima de ${formatBrlFromCents(reservaMinC)} em liquidez diaria e ` +
        "renegociar PMP com fornecedores ou antecipacao apenas abaixo do custo da " +
        "Ferramenta 13.",
      documentos_sugeridos: [
        "Demonstrativo de ciclo financeiro (PME, PMR e PMP)",
        "Relatorio de taxas de maquininha, Pix e boletos",
      ],
      url_oficial: CG_URL_REFORMA_RFB,
    },
    {
      ordem: 2,
      canal: "PGDAS-D / Emissor Fiscal & Credito Oficial",
      acao:
        "Exigir NFS-e/NF-e com destaque correto dos creditos de insumos de " +
        "fornecedores e comparar ProCred 360 vs. Pronampe se houver deficit.",
      documentos_sugeridos: [
        "XMLs de compras de fornecedores com direito a credito IBS/CBS",
        "Extrato de faturamento PGDAS-D (12 meses) para e-CAC / ProCred 360",
      ],
      url_oficial: CG_URL_PORTAL_SIMPLES,
    },
  ];

  const fundamento = [
    {
      norma: "LC no 214/2025 arts. 31 a 35 e art. 47",
      dispositivo: "Split Payment na liquidacao financeira de IBS e CBS",
      url_oficial: CG_URL_LC214,
      resumo:
        "Determina a segregacao e retencao automatica da parcela de IBS/CBS " +
        "pelas instituicoes de pagamento (Pix, cartoes e boletos) no ato da liquidacao.",
    },
    {
      norma: "EC no 132/2023 e Resolucao CGSN no 190/2026",
      dispositivo: "Opcao hibrida semestral fora do DAS vs. Simples Unificado",
      url_oficial: CG_URL_REFORMA_RFB,
      resumo:
        "Regula a convivencia entre recolhimento unificado no DAS e apuracao " +
        "regular de IBS/CBS sujeita a Split Payment e aproveitamento de creditos.",
    },
    {
      norma: "Lei no 14.995/2024 e Lei no 13.999/2020",
      dispositivo: "ProCred 360 (MEI/ME ate R$ 360 mil) e Pronampe",
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
      resumo:
        "Linhas oficiais de credito com garantia publica e juros limitados para " +
        "recomposicao de capital de giro quando o ciclo ou Split gera deficit.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    regime_tributario: regime,
    fase_reforma: fase,
    faturamento_mensal: centsToFixed(fatMC),
    cmv_mensal: centsToFixed(cmvMC),
    despesas_fixas_mensais: centsToFixed(despFixasC),
    pct_meios_eletronicos_split: centsToFixed(pctEletronicoC),
    pct_vendas_dinheiro_fora_split: centsToFixed(pctDinheiroC),
    ciclo_operacional_dias: cicloOperacional,
    ciclo_financeiro_dias: cicloFinanceiro,
    contas_a_receber_estimadas: centsToFixed(contasReceberC),
    estoques_estimados: centsToFixed(estoquesC),
    fornecedores_a_pagar_estimados: centsToFixed(fornecedoresC),
    ncg_antes_split: centsToFixed(ncgAntesC),
    aliquota_ibs_cbs_aplicada_pct: centsToFixed(aliqAplicadaC),
    ibs_cbs_bruto_retido_mensal: centsToFixed(ibsBrutoC),
    ibs_cbs_credito_fornecedores_mensal: centsToFixed(ibsCredC),
    ibs_cbs_liquido_mensal: centsToFixed(ibsLiqC),
    tributo_mensal_total_estimado: centsToFixed(tributoTotalC),
    perda_float_tributario_ncg: centsToFixed(perdaFloatC),
    trava_credito_fornecedores_ncg: centsToFixed(travaCredC),
    impacto_split_na_ncg: centsToFixed(impactoNcgC),
    ncg_apos_split: centsToFixed(ncgAposC),
    impacto_split_se_hibrido_referencia: centsToFixed(impactoHibridoRefC),
    reserva_minima_recomendada: centsToFixed(reservaMinC),
    caixa_atual_disponivel: centsToFixed(caixaInitC),
    deficit_capital_giro: centsToFixed(deficitGiroC),
    menor_saldo_caixa_transicao: centsToFixed(menorSaldoC),
    possui_deficit_caixa: possuiDeficit,
    sugerir_credito_oficial_tool13: sugerirCredito,
    valor_credito_sugerido_tool13: centsToFixed(valorCreditoSugC),
    projecao_transicao_3m: projecao,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
