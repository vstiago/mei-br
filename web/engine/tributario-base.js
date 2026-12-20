import {
  AVISO_LEGAL_MEI,
  parseDecimalParts,
  divHalfUpBigInt,
  toCents,
  mulScaledHalfUp,
  centsToFixed,
  formatBrlFromCents,
  clampInt,
  normalizeNonNegCents,
  selectParams,
  evaluateCnaeMei,
  selectSimplesBracket,
} from "./core.js";

// ---------------------------------------------------------------------------
// Tool 7: MEI no IRPF (Lucro Isento vs. Tributável + Lei 15.270/2025)
// ---------------------------------------------------------------------------
export function computeAnnualIrpfCents(
  totalTributavelCents,
  inssDedutivelCents,
  dependentes,
  outrasDeducoesCents,
  irpfCfg,
) {
  const tribCents = totalTributavelCents > 0n ? totalTributavelCents : 0n;
  if (tribCents <= 0n) {
    return {
      modelo: "simplificado",
      deducaoAplicadaCents: 0n,
      baseCalculoCents: 0n,
      impostoTabelaCents: 0n,
      reducao15270Cents: 0n,
      impostoDevidoCents: 0n,
    };
  }

  const depUnitCents = toCents(irpfCfg.deducao_anual_dependente);
  const deducaoDepsCents = BigInt(dependentes) * depUnitCents;
  const deducaoLegalCents = inssDedutivelCents + deducaoDepsCents + outrasDeducoesCents;

  const simpPctCents = mulScaledHalfUp(tribCents, irpfCfg.desconto_simplificado_anual_pct);
  const simpMaxCents = toCents(irpfCfg.desconto_simplificado_anual_max);
  const deducaoSimpCents = simpPctCents < simpMaxCents ? simpPctCents : simpMaxCents;

  let modelo = "simplificado";
  let deducaoAplicadaCents = deducaoSimpCents;
  if (deducaoSimpCents < deducaoLegalCents) {
    modelo = "completo";
    deducaoAplicadaCents = deducaoLegalCents;
  }

  const baseCents = tribCents > deducaoAplicadaCents ? tribCents - deducaoAplicadaCents : 0n;

  const faixas = irpfCfg.faixas_anuais;
  let selectedFaixa = faixas[faixas.length - 1];
  for (const faixa of faixas) {
    if (baseCents <= toCents(faixa.limite)) {
      selectedFaixa = faixa;
      break;
    }
  }

  const brutoTabelaCents =
    mulScaledHalfUp(baseCents, selectedFaixa.aliquota) - toCents(selectedFaixa.deducao);
  const impostoTabelaCents = brutoTabelaCents > 0n ? brutoTabelaCents : 0n;

  const limIsencaoCents = toCents(irpfCfg.reducao_anual_isencao_limite);
  const limIsencaoMaxCents = toCents(irpfCfg.reducao_anual_isencao_max);
  const limTransCents = toCents(irpfCfg.reducao_anual_transicao_limite);
  const constTransCents = toCents(irpfCfg.reducao_anual_transicao_constante);

  let reducaoCents = 0n;
  if (tribCents <= limIsencaoCents) {
    reducaoCents = impostoTabelaCents < limIsencaoMaxCents ? impostoTabelaCents : limIsencaoMaxCents;
  } else if (tribCents <= limTransCents) {
    const fatorRedCents =
      constTransCents - mulScaledHalfUp(tribCents, irpfCfg.reducao_anual_transicao_fator);
    if (fatorRedCents > 0n) {
      reducaoCents = fatorRedCents < impostoTabelaCents ? fatorRedCents : impostoTabelaCents;
    }
  }

  const impostoDevidoCents =
    impostoTabelaCents > reducaoCents ? impostoTabelaCents - reducaoCents : 0n;

  return {
    modelo,
    deducaoAplicadaCents,
    baseCalculoCents: baseCents,
    impostoTabelaCents,
    reducao15270Cents: reducaoCents,
    impostoDevidoCents,
  };
}

export function evaluateIrpfMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const irpfCfg = params.irpf;

  const atividade = rawInput?.atividade ?? "servicos";
  const receitaCents = toCents(rawInput?.receita_bruta_anual ?? "80000.00");
  const despesasCents = toCents(rawInput?.despesas_comprovadas_anuais ?? "10000.00");
  const possuiEscrituracao = Boolean(rawInput?.possui_escrituracao_contabil ?? false);
  const outrosTribCents = toCents(rawInput?.outros_rendimentos_tributaveis_anuais ?? "0.00");
  const inssDedutivelCents = toCents(rawInput?.contribuicao_previdenciaria_anual ?? "0.00");
  const dependentes = clampInt(rawInput?.dependentes, 0, 0, 20);
  const outrasDeducoesCents = toCents(rawInput?.outras_deducoes_legais_anuais ?? "0.00");
  const custoContadorCents = toCents(rawInput?.custo_anual_contador_escrituracao ?? "2400.00");

  const lucroLiquidoCents = receitaCents > despesasCents ? receitaCents - despesasCents : 0n;
  let pctRaw = irpfCfg.presuncao_servicos;
  if (atividade === "comercio_industria_carga") {
    pctRaw = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "transporte_passageiros") {
    pctRaw = irpfCfg.presuncao_transporte_passageiros;
  }

  const pctDisplayCents = mulScaledHalfUp(10000n, pctRaw);
  const tetoPresuncaoCents = mulScaledHalfUp(receitaCents, pctRaw);

  const isentoSemEscritCents =
    lucroLiquidoCents < tetoPresuncaoCents ? lucroLiquidoCents : tetoPresuncaoCents;
  const tributavelSemEscritCents = lucroLiquidoCents - isentoSemEscritCents;

  const parcelaIsentaCents = possuiEscrituracao ? lucroLiquidoCents : isentoSemEscritCents;
  const parcelaTributavelCents = possuiEscrituracao ? 0n : tributavelSemEscritCents;

  const totalTributavelCents = outrosTribCents + parcelaTributavelCents;
  const totalTribSemEscritCents = outrosTribCents + tributavelSemEscritCents;

  const atual = computeAnnualIrpfCents(
    totalTributavelCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );
  const semEscrit = computeAnnualIrpfCents(
    totalTribSemEscritCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );
  const comEscrit = computeAnnualIrpfCents(
    outrosTribCents,
    inssDedutivelCents,
    dependentes,
    outrasDeducoesCents,
    irpfCfg,
  );

  const economiaEscritCents =
    semEscrit.impostoDevidoCents > comEscrit.impostoDevidoCents
      ? semEscrit.impostoDevidoCents - comEscrit.impostoDevidoCents
      : 0n;
  const escritCompensa = economiaEscritCents > custoContadorCents;

  const aliquotaEfetivaCents =
    totalTributavelCents > 0n
      ? divHalfUpBigInt(atual.impostoDevidoCents * 10000n, totalTributavelCents)
      : 0n;

  const limObrTribCents = toCents(irpfCfg.limite_obrigatoriedade_tributaveis);
  const limObrIsentosCents = toCents(irpfCfg.limite_obrigatoriedade_isentos);

  const motivos = [];
  if (totalTributavelCents > limObrTribCents) {
    motivos.push(
      `Rendimentos tributáveis totais (${formatBrlFromCents(totalTributavelCents)}) superam o ` +
        `limite anual de obrigatoriedade (${formatBrlFromCents(limObrTribCents)}).`,
    );
  }
  if (parcelaIsentaCents > limObrIsentosCents) {
    motivos.push(
      `Rendimentos isentos apurados (${formatBrlFromCents(parcelaIsentaCents)}) superam o teto de ` +
        `dispensa (${formatBrlFromCents(limObrIsentosCents)}) — comum no MEI Caminhoneiro.`,
    );
  }
  const obrigado = motivos.length > 0;

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): faixas do IRPF e limites de ` +
        "obrigatoriedade refletem a Lei nº 15.270/2025 e a IN RFB nº 2.312/2026 até " +
        "eventual atualização anual.",
    );
  }
  if (despesasCents > receitaCents) {
    alertas.push(
      "Despesas comprovadas excedem a receita bruta informada: lucro líquido do MEI foi " +
        "considerado zerado (R$ 0,00) para distribuição ao CPF.",
    );
  }
  if (obrigado && atual.impostoDevidoCents === 0n) {
    alertas.push(
      "ISENTO DE PAGAR, MAS OBRIGADO A ENTREGAR A DIRPF: com a redução da Lei nº " +
        "15.270/2025 (até R$ 60 mil anuais), o IR devido zerou, porém seus rendimentos " +
        "ultrapassam o piso de obrigatoriedade — não deixe de entregar a declaração anual.",
    );
  }
  if (atual.reducao15270Cents > 0n) {
    alertas.push(
      `Redução da Lei nº 15.270/2025 aplicada: abatimento de ` +
        `${formatBrlFromCents(atual.reducao15270Cents)} sobre o imposto da tabela progressiva.`,
    );
  }
  if (!possuiEscrituracao && escritCompensa) {
    alertas.push(
      `ESCRITURAÇÃO CONTÁBIL COMPENSA: contratar contador (${formatBrlFromCents(custoContadorCents)}/ano) ` +
        `torna 100% do lucro isento (LC 123 art. 14) e economiza ` +
        `${formatBrlFromCents(economiaEscritCents)} em IRPF no ano!`,
    );
  } else if (possuiEscrituracao) {
    alertas.push(
      `Escrituração contábil regular ativa: 100% do lucro do MEI (${formatBrlFromCents(lucroLiquidoCents)}) ` +
        `entra como rendimento isento no CPF (economia de ${formatBrlFromCents(economiaEscritCents)} no IRPF).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    atividade,
    receita_bruta_anual: centsToFixed(receitaCents),
    despesas_comprovadas_anuais: centsToFixed(despesasCents),
    lucro_liquido_mei: centsToFixed(lucroLiquidoCents),
    percentual_presuncao_isenta_pct: centsToFixed(pctDisplayCents),
    teto_presuncao_isenta: centsToFixed(tetoPresuncaoCents),
    parcela_isenta_mei: centsToFixed(parcelaIsentaCents),
    parcela_tributavel_mei: centsToFixed(parcelaTributavelCents),
    total_rendimentos_tributaveis: centsToFixed(totalTributavelCents),
    melhor_modelo_declaracao: atual.modelo,
    deducao_aplicada: centsToFixed(atual.deducaoAplicadaCents),
    base_calculo_irpf: centsToFixed(atual.baseCalculoCents),
    imposto_tabela_progressiva: centsToFixed(atual.impostoTabelaCents),
    reducao_lei_15270: centsToFixed(atual.reducao15270Cents),
    irpf_anual_devido: centsToFixed(atual.impostoDevidoCents),
    aliquota_efetiva_irpf_pct: centsToFixed(aliquotaEfetivaCents),
    irpf_sem_escrituracao_contabil: centsToFixed(semEscrit.impostoDevidoCents),
    irpf_com_escrituracao_contabil: centsToFixed(comEscrit.impostoDevidoCents),
    economia_escrituracao_contabil: centsToFixed(economiaEscritCents),
    escrituracao_contabil_compensa: escritCompensa,
    obrigado_declarar_irpf: obrigado,
    motivos_obrigatoriedade: motivos,
    alertas,
    prazos: [
      {
        descricao: "Entrega anual da DASN-SIMEI do CNPJ MEI (até 31 de maio)",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 109 (declaração do CNPJ, distinta do IRPF)",
      },
      {
        descricao: "Entrega anual da Declaração de IRPF (DIRPF) quando aplicável",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "IN RFB nº 2.312/2026 (regra geral até o último dia útil de maio)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Programa IRPF / Meu Imposto de Renda (gov.br)",
        acao:
          `Lançar ${formatBrlFromCents(parcelaIsentaCents)} na ficha 'Rendimentos Isentos e Não ` +
          `Tributáveis' (código 13 — Sócio/Titular ME ou EPP/MEI) e ` +
          `${formatBrlFromCents(parcelaTributavelCents)} na ficha 'Rendimentos Tributáveis Recebidos ` +
          "de Pessoa Jurídica' informando o CNPJ do próprio MEI.",
        documentos_sugeridos: [
          "DASN-SIMEI transmitida",
          "Comprovantes de despesas do MEI",
          "Balancete/DRE (se houver escrituração contábil)",
        ],
        url_oficial: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda",
      },
      {
        ordem: 2,
        canal: "Portal do Empreendedor / DASN-SIMEI",
        acao:
          "Separar claramente as duas obrigações anuais: entregar a DASN-SIMEI do CNPJ " +
          "(obrigatória a todo MEI) e a DIRPF do CPF apenas se enquadrado nos critérios.",
        documentos_sugeridos: ["Relatório Mensal de Receitas Brutas"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 9.249/1995 e LC nº 123/2006",
        dispositivo: "Art. 15 (presunção 8%/16%/32%) e art. 14 (escrituração contábil)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define a parcela isenta do lucro distribuído sem contabilidade formal e a " +
          "isenção integral com escrituração contábil.",
      },
      {
        norma: "Lei nº 15.270/2025 e Lei nº 15.191/2025",
        dispositivo: "Tabelas progressivas e redução anual (até R$ 60 mil / R$ 88,2 mil)",
        url_oficial:
          "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026",
        resumo:
          "Zera o IR para tributáveis anuais até R$ 60 mil e reduz progressivamente " +
          "até R$ 88,2 mil no ajuste.",
      },
      {
        norma: "IN RFB nº 2.312/2026",
        dispositivo: "Critérios anuais de obrigatoriedade da DIRPF",
        url_oficial: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/quem",
        resumo:
          "Estabelece obrigatoriedade de entrega quando tributáveis > R$ 35.584,00 ou " +
          "isentos > R$ 200.000,00.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 8: Otimizador Fator R & Pró-Labore para ME (Anexo V -> Anexo III)
// ---------------------------------------------------------------------------
export function ceilMulRateCents(cents, rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  const denom = 10n ** BigInt(scale);
  const prod = cents * sign * intVal;
  return (prod + denom - 1n) / denom;
}

export function computeMonthlyIrrfCents(
  rendimentoBrutoCents,
  inssRetidoCents,
  dependentes,
  irpfCfg,
) {
  const brutoCents = rendimentoBrutoCents > 0n ? rendimentoBrutoCents : 0n;
  if (brutoCents <= 0n) {
    return {
      modelo: "simplificado",
      deducaoAplicadaCents: 0n,
      baseCalculoCents: 0n,
      impostoTabelaCents: 0n,
      reducao15270Cents: 0n,
      irrfDevidoCents: 0n,
    };
  }

  const depUnitCents = toCents(irpfCfg.deducao_mensal_dependente);
  const deducaoDepsCents = BigInt(dependentes) * depUnitCents;
  const deducaoLegalCents = inssRetidoCents + deducaoDepsCents;
  const deducaoSimpCents = toCents(irpfCfg.desconto_simplificado_mensal);

  let modelo = "simplificado";
  let deducaoAplicadaCents = deducaoSimpCents;
  if (deducaoSimpCents < deducaoLegalCents) {
    modelo = "legal";
    deducaoAplicadaCents = deducaoLegalCents;
  }

  const baseCents = brutoCents > deducaoAplicadaCents ? brutoCents - deducaoAplicadaCents : 0n;

  const faixas = irpfCfg.faixas_mensais;
  let selectedFaixa = faixas[faixas.length - 1];
  for (const faixa of faixas) {
    if (baseCents <= toCents(faixa.limite)) {
      selectedFaixa = faixa;
      break;
    }
  }

  const brutoTabelaCents =
    mulScaledHalfUp(baseCents, selectedFaixa.aliquota) - toCents(selectedFaixa.deducao);
  const impostoTabelaCents = brutoTabelaCents > 0n ? brutoTabelaCents : 0n;

  const limIsencaoCents = toCents(irpfCfg.reducao_mensal_isencao_limite);
  const limIsencaoMaxCents = toCents(irpfCfg.reducao_mensal_isencao_max);
  const limTransCents = toCents(irpfCfg.reducao_mensal_transicao_limite);
  const constTransCents = toCents(irpfCfg.reducao_mensal_transicao_constante);

  let reducaoCents = 0n;
  if (brutoCents <= limIsencaoCents) {
    reducaoCents = impostoTabelaCents < limIsencaoMaxCents ? impostoTabelaCents : limIsencaoMaxCents;
  } else if (brutoCents <= limTransCents) {
    const fatorRedCents =
      constTransCents - mulScaledHalfUp(brutoCents, irpfCfg.reducao_mensal_transicao_fator);
    if (fatorRedCents > 0n) {
      reducaoCents = fatorRedCents < impostoTabelaCents ? fatorRedCents : impostoTabelaCents;
    }
  }

  const irrfDevidoCents =
    impostoTabelaCents > reducaoCents ? impostoTabelaCents - reducaoCents : 0n;

  return {
    modelo,
    deducaoAplicadaCents,
    baseCalculoCents: baseCents,
    impostoTabelaCents,
    reducao15270Cents: reducaoCents,
    irrfDevidoCents,
  };
}

function buildCenarioFatorRCents(
  anexo,
  fatMCents,
  rbt12Cents,
  folhaEmpMCents,
  proLaboreMCents,
  dependentes,
  params,
) {
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;
  const tetoInssCents = toCents(params.inss.teto_mensal);

  const faixaSn = selectSimplesBracket(rbt12Cents, anexo, params);
  const rawDasAnualCents =
    mulScaledHalfUp(rbt12Cents, faixaSn.aliquota) - toCents(faixaSn.deducao);
  const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
  const aliqNominalPctCents = mulScaledHalfUp(10000n, faixaSn.aliquota);
  const aliqEfetivaSimplesCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
  const dasMensalCents = divHalfUpBigInt(fatMCents * dasAnualRbt12Cents, rbt12Cents);

  const folhaTotalMCents = folhaEmpMCents + proLaboreMCents;
  const baseInssCents = proLaboreMCents < tetoInssCents ? proLaboreMCents : tetoInssCents;
  const inssMCents = mulScaledHalfUp(baseInssCents, sn.inss_pro_labore_aliquota);

  const irrf = computeMonthlyIrrfCents(proLaboreMCents, inssMCents, dependentes, irpfCfg);
  const cargaMensalCents = dasMensalCents + inssMCents + irrf.irrfDevidoCents;
  const cargaAnualCents = cargaMensalCents * 12n;
  const aliqCargaTotalPctCents = divHalfUpBigInt(cargaMensalCents * 10000n, fatMCents);
  const liquidoSocioCents = fatMCents - folhaEmpMCents - cargaMensalCents;

  return {
    _cargaMensalCents: cargaMensalCents,
    _inssMCents: inssMCents,
    _proLaboreMCents: proLaboreMCents,
    _reducao15270Cents: irrf.reducao15270Cents,
    _irrfMCents: irrf.irrfDevidoCents,
    dto: {
      anexo,
      aliquota_nominal_pct: centsToFixed(aliqNominalPctCents),
      parcela_deduzir_simples: centsToFixed(toCents(faixaSn.deducao)),
      aliquota_efetiva_simples_pct: centsToFixed(aliqEfetivaSimplesCents),
      das_mensal: centsToFixed(dasMensalCents),
      pro_labore_mensal: centsToFixed(proLaboreMCents),
      folha_total_mensal: centsToFixed(folhaTotalMCents),
      inss_pro_labore_mensal: centsToFixed(inssMCents),
      modelo_irrf: irrf.modelo,
      imposto_irrf_tabela_mensal: centsToFixed(irrf.impostoTabelaCents),
      reducao_irrf_lei_15270: centsToFixed(irrf.reducao15270Cents),
      irrf_mensal: centsToFixed(irrf.irrfDevidoCents),
      carga_tributaria_total_mensal: centsToFixed(cargaMensalCents),
      carga_tributaria_total_anual: centsToFixed(cargaAnualCents),
      aliquota_carga_total_efetiva_pct: centsToFixed(aliqCargaTotalPctCents),
      liquido_disponivel_socio_mensal: centsToFixed(liquidoSocioCents),
    },
  };
}

export function evaluateFatorRMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const smCents = toCents(params.salario_minimo.valor);
  const tetoInssCents = toCents(params.inss.teto_mensal);

  const rawFatCents = toCents(rawInput?.faturamento_mensal ?? "15000.00");
  const fatMCents = rawFatCents > 0n ? rawFatCents : toCents("0.01");

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMCents * 12n;
  const rbt12Cents = rawRbt12Cents > 0n ? rawRbt12Cents : fatMCents * 12n;

  const folhaEmpMCents = normalizeNonNegCents(rawInput?.folha_empregados_mensal, "0.00");

  const hasProLabBase =
    rawInput?.pro_labore_atual_mensal !== undefined &&
    rawInput?.pro_labore_atual_mensal !== null &&
    String(rawInput.pro_labore_atual_mensal).trim() !== "";
  const proLaboreBaseMCents = hasProLabBase
    ? normalizeNonNegCents(rawInput.pro_labore_atual_mensal, "0.00")
    : smCents;

  const hasFs12 =
    rawInput?.folha_12m_atual !== undefined &&
    rawInput?.folha_12m_atual !== null &&
    String(rawInput.folha_12m_atual).trim() !== "";
  const fs12AtualCents = hasFs12
    ? normalizeNonNegCents(rawInput.folha_12m_atual, "0.00")
    : (folhaEmpMCents + proLaboreBaseMCents) * 12n;

  const dependentes = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const folha12mMinimaCents = ceilMulRateCents(rbt12Cents, sn.fator_r_minimo);
  const gapFolha12mCents =
    folha12mMinimaCents > fs12AtualCents ? folha12mMinimaCents - fs12AtualCents : 0n;
  const fatorRAtualPctCents = divHalfUpBigInt(fs12AtualCents * 10000n, rbt12Cents);
  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const jaAtingeFatorR =
    fs12AtualCents * 10n ** BigInt(frParts.scale) >= rbt12Cents * frParts.intVal;

  const folhaMensalAlvo28Cents = ceilMulRateCents(fatMCents, sn.fator_r_minimo);
  const neededOwnerCents =
    folhaMensalAlvo28Cents > folhaEmpMCents ? folhaMensalAlvo28Cents - folhaEmpMCents : 0n;
  const proLaboreOtimoMCents = neededOwnerCents > smCents ? neededOwnerCents : smCents;

  const cenV = buildCenarioFatorRCents(
    "anexo_5",
    fatMCents,
    rbt12Cents,
    folhaEmpMCents,
    proLaboreBaseMCents,
    dependentes,
    params,
  );
  const cenIII = buildCenarioFatorRCents(
    "anexo_3",
    fatMCents,
    rbt12Cents,
    folhaEmpMCents,
    proLaboreOtimoMCents,
    dependentes,
    params,
  );

  const difIiiMenosVCents = cenIII._cargaMensalCents - cenV._cargaMensalCents;
  const fatorRCompensa = cenIII._cargaMensalCents < cenV._cargaMensalCents;
  const anexoRecomendado = fatorRCompensa ? "anexo_3" : "anexo_5";
  const economiaMensalCents = difIiiMenosVCents < 0n ? -difIiiMenosVCents : 0n;
  const economiaAnualCents = economiaMensalCents * 12n;

  const tetoSimplesCents = toCents(sn.teto_anual_simples);
  const sublimiteCents = toCents(sn.sublimite_iss_icms);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo de referência em ` +
        `${formatBrlFromCents(smCents)}.`,
    );
  }
  if (rbt12Cents > tetoSimplesCents) {
    alertas.push(
      `ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada (${formatBrlFromCents(rbt12Cents)}) ` +
        `ultrapassa o teto legal de ${formatBrlFromCents(tetoSimplesCents)}, gerando ` +
        "exclusão do Simples Nacional.",
    );
  } else if (rbt12Cents > sublimiteCents) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL: a RBT12 (${formatBrlFromCents(rbt12Cents)}) supera o sublimite ` +
        `de ${formatBrlFromCents(sublimiteCents)}; o ISS passa a ser recolhido por fora ` +
        "do DAS diretamente na prefeitura.",
    );
  }
  if (gapFolha12mCents > 0n) {
    alertas.push(
      "Gap na janela móvel (FS12): sua folha dos últimos 12 meses " +
        `(${formatBrlFromCents(fs12AtualCents)}) está ${formatBrlFromCents(gapFolha12mCents)} abaixo do piso de ` +
        `28% (${formatBrlFromCents(folha12mMinimaCents)}). Ajuste o pró-labore nos próximos meses ` +
        "para garantir o Anexo III no PGDAS-D.",
    );
  }
  if (proLaboreOtimoMCents > tetoInssCents) {
    alertas.push(
      `Teto do INSS aplicado: o pró-labore ótimo (${formatBrlFromCents(proLaboreOtimoMCents)}) ` +
        `supera o teto previdenciário vigente (${formatBrlFromCents(tetoInssCents)}), limitando o ` +
        `INSS individual de 11% a ${formatBrlFromCents(cenIII._inssMCents)}/mês.`,
    );
  }
  if (cenIII._reducao15270Cents > 0n) {
    if (cenIII._irrfMCents === 0n) {
      alertas.push(
        "Benefício da Lei nº 15.270/2025 no pró-labore: com a redução mensal para " +
          "rendimentos até R$ 5.000,00, o IRRF sobre o pró-labore ótimo de " +
          `${formatBrlFromCents(proLaboreOtimoMCents)} ZEROU (economia adicional de ` +
          `${formatBrlFromCents(cenIII._reducao15270Cents)}/mês), turbinando a migração ` +
          "para o Anexo III.",
      );
    } else {
      alertas.push(
        "Redutor da Lei nº 15.270/2025 aplicado (faixa de transição): abatimento de " +
          `${formatBrlFromCents(cenIII._reducao15270Cents)}/mês no IRRF sobre o pró-labore ` +
          "ótimo.",
      );
    }
  }
  if (!fatorRCompensa) {
    alertas.push(
      "FATOR R NÃO REDUZ A CARGA NESTA FAIXA: elevar o pró-labore de " +
        `${formatBrlFromCents(cenV._proLaboreMCents)} para ` +
        `${formatBrlFromCents(cenIII._proLaboreMCents)} não gerou ganho líquido frente ao ` +
        `Anexo V (diferença de ${formatBrlFromCents(difIiiMenosVCents)}/mês em INSS/IRRF vs. DAS).`,
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    faturamento_mensal: centsToFixed(fatMCents),
    rbt12_utilizada: centsToFixed(rbt12Cents),
    folha_12m_atual: centsToFixed(fs12AtualCents),
    folha_12m_minima_28: centsToFixed(folha12mMinimaCents),
    gap_folha_12m: centsToFixed(gapFolha12mCents),
    fator_r_atual_pct: centsToFixed(fatorRAtualPctCents),
    ja_atinge_fator_r_atual: jaAtingeFatorR,
    folha_mensal_alvo_28: centsToFixed(folhaMensalAlvo28Cents),
    folha_empregados_mensal: centsToFixed(folhaEmpMCents),
    pro_labore_otimo_mensal: centsToFixed(proLaboreOtimoMCents),
    cenario_anexo_v: cenV.dto,
    cenario_anexo_iii_otimo: cenIII.dto,
    anexo_recomendado: anexoRecomendado,
    fator_r_compensa: fatorRCompensa,
    economia_mensal_fator_r: centsToFixed(economiaMensalCents),
    economia_anual_fator_r: centsToFixed(economiaAnualCents),
    diferenca_carga_mensal_iii_menos_v: centsToFixed(difIiiMenosVCents),
    alertas,
    prazos: [
      {
        descricao:
          "Fechamento da folha/pró-labore no eSocial e vencimento do DARF DCTFWeb " +
          "(INSS 11% + IRRF)",
        prazo_quantidade: 15,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Lei nº 8.212/1991, art. 30 e Lei nº 11.196/2005 (até o dia 15/20)",
      },
      {
        descricao: "Transmissão mensal do PGDAS-D e vencimento do DAS do Simples Nacional",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 40 (até o dia 20 do mês seguinte)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "PGDAS-D / Portal do Simples Nacional",
        acao:
          "Informar a folha de salários + pró-labore acumulada dos últimos 12 meses " +
          `(FS12 >= ${formatBrlFromCents(folha12mMinimaCents)}) para que o sistema aplique a ` +
          "tributação pelo Anexo III na competência.",
        documentos_sugeridos: [
          "RBT12 dos 12 meses anteriores",
          "Recibos de pró-labore e extratos de folha/FGTS (últimos 12 meses)",
        ],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
      {
        ordem: 2,
        canal: "eSocial Web / DCTFWeb / Portal e-CAC",
        acao:
          "Emitir recibo de pró-labore no valor sugerido de " +
          `${formatBrlFromCents(proLaboreOtimoMCents)}, fechar a folha no eSocial e recolher o ` +
          "DARF previdenciário unificado (e eventual IRRF) via DCTFWeb.",
        documentos_sugeridos: [
          "Evento S-1200 / S-1210 no eSocial",
          "Guia DARF gerada na DCTFWeb",
        ],
        url_oficial: "https://www.gov.br/esocial/pt-br",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 e Resolução CGSN nº 140/2018",
        dispositivo: "Art. 13 (VI), art. 18 (§§ 1º-A, 5º-J e 24) e Anexos III e V",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define o Fator R >= 28% (FS12/RBT12) para migrar serviços do Anexo V para o " +
          "Anexo III com CPP inclusa no DAS.",
      },
      {
        norma: "Lei nº 15.270/2025 e Lei nº 15.191/2025",
        dispositivo: "Tabela progressiva mensal de IRRF e redução até R$ 5.000 / R$ 7.350",
        url_oficial:
          "https://www.gov.br/receitafederal/pt-br/assuntos/" +
          "meu-imposto-de-renda/tabelas/2026",
        resumo:
          "Zera o IRRF mensal para rendimentos até R$ 5.000,00 e reduz na faixa até " +
          "R$ 7.350,00, diminuindo o custo tributário do pró-labore.",
      },
      {
        norma: "Portaria Interministerial MPS/MF nº 13/2026 & Cosit nº 120/2016",
        dispositivo: "Teto previdenciário R$ 8.475,55 e incidência de 11% sobre pró-labore",
        url_oficial: "https://www.gov.br/inss/pt-br",
        resumo:
          "Limita o INSS retido (11%) do sócio-administrador no Simples Nacional ao teto " +
          "do RGPS e exige pró-labore ao sócio que trabalha na empresa.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 9: Previdência do MEI, Carências & Complementação GPS 1910
// ---------------------------------------------------------------------------
function evalCarenciaBenefitJs(statusQualidade, contrib, carenciaReq) {
  if (statusQualidade === "sem_contribuicoes_validas") {
    return ["sem_qualidade_segurado", carenciaReq];
  }
  if (statusQualidade === "perda_qualidade_segurado") {
    if (carenciaReq === 0) {
      return ["sem_qualidade_segurado", 0];
    }
    const half = Math.floor(carenciaReq / 2);
    return ["sem_qualidade_segurado", Math.max(1, half)];
  }
  const faltam = Math.max(0, carenciaReq - contrib);
  return [faltam === 0 ? "elegivel" : "em_carencia", faltam];
}

export function evaluatePrevidenciaMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const inssCfg = params.inss;

  const tipoMei = rawInput?.tipo_mei === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const sexo = rawInput?.sexo === "masculino" ? "masculino" : "feminino";
  const idadeAtual = clampInt(rawInput?.idade_atual, 35, 16, 100);
  const filiadoAntes =
    rawInput?.filiado_antes_ec103_2019 !== undefined
      ? Boolean(rawInput.filiado_antes_ec103_2019)
      : true;
  const contrib = clampInt(rawInput?.contribuicoes_em_dia_total, 24, 0, 600);
  const semContrib = clampInt(rawInput?.meses_sem_contribuir_recentes, 0, 0, 120);
  const mesesAtrasados = clampInt(rawInput?.meses_das_atrasados_ou_perdoados_lc238, 0, 0, 240);
  const mesesGps = clampInt(rawInput?.meses_a_complementar_gps_1910, 12, 0, 360);
  const possuiOutra = Boolean(rawInput?.possui_outra_contribuicao_inss ?? false);
  const salExtInputCents = normalizeNonNegCents(
    rawInput?.salario_contribuicao_externo_mensal,
    "0.00",
  );

  const isCam = tipoMei === "mei_caminhoneiro";
  const aliqDasStr = isCam ? mei.inss_aliquota_caminhoneiro : mei.inss_aliquota_geral;
  const aliqGpsStr = isCam
    ? inssCfg.complementacao_aliquota_caminhoneiro
    : inssCfg.complementacao_aliquota_geral;

  const aliqDasPctCents = mulScaledHalfUp(10000n, aliqDasStr);
  const aliqGpsPctCents = mulScaledHalfUp(10000n, aliqGpsStr);
  const inssDasMCents = mulScaledHalfUp(smCents, aliqDasStr);
  const gps1910MCents = mulScaledHalfUp(smCents, aliqGpsStr);
  const inssTotalMCents = inssDasMCents + gps1910MCents;
  const gpsTotalEstCents = gps1910MCents * BigInt(mesesGps);

  const periodoGracaMax = contrib >= 120 ? 24 : 12;
  let statusQualidade;
  if (contrib === 0) {
    statusQualidade = "sem_contribuicoes_validas";
  } else if (semContrib === 0) {
    statusQualidade = "ativo_em_dia";
  } else if (semContrib <= periodoGracaMax) {
    statusQualidade = "periodo_de_graca";
  } else {
    statusQualidade = "perda_qualidade_segurado";
  }

  const possuiQualidade =
    statusQualidade === "ativo_em_dia" || statusQualidade === "periodo_de_graca";
  const mesesRestantesGraca = contrib >= 1 ? Math.max(0, periodoGracaMax - semContrib) : 0;

  const idadeMin =
    sexo === "feminino"
      ? inssCfg.idade_minima_aposentadoria_mulher
      : inssCfg.idade_minima_aposentadoria_homem;
  const carenciaApos =
    sexo === "feminino" || filiadoAntes
      ? inssCfg.carencia_aposentadoria_idade_meses
      : inssCfg.carencia_aposentadoria_idade_homem_pos_ec103_meses;

  const anosFaltantes = Math.max(0, idadeMin - idadeAtual);
  const mesesFaltantesApos = Math.max(0, carenciaApos - contrib);

  const tetoInssCents = toCents(inssCfg.teto_mensal);
  const salExtCents = possuiOutra ? salExtInputCents : 0n;
  const salCombinadoCents = smCents + salExtCents;
  const excedeTeto = possuiOutra && salCombinadoCents > tetoInssCents;

  const [stMat, faltMat] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_salario_maternidade_meses,
  );
  const [stInc, faltInc] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_incapacidade_meses,
  );
  const [stPen, faltPen] = evalCarenciaBenefitJs(statusQualidade, contrib, 0);
  const [stRec, faltRec] = evalCarenciaBenefitJs(
    statusQualidade,
    contrib,
    inssCfg.carencia_auxilio_reclusao_meses,
  );
  const stApos =
    anosFaltantes === 0 && mesesFaltantesApos === 0 ? "elegivel" : "requer_idade_e_ou_carencia";
  const faltTempoCtc = Math.max(0, inssCfg.carencia_aposentadoria_idade_meses - contrib);

  const tetoBaixaRendaFmt = formatBrlFromCents(toCents(inssCfg.teto_baixa_renda_auxilio_reclusao));
  const beneficios = [
    {
      codigo: "salario_maternidade",
      nome: "Salário-Maternidade (120 dias)",
      carencia_exigida_meses: inssCfg.carencia_salario_maternidade_meses,
      meses_faltantes_carencia: faltMat,
      status: stMat,
      observacao:
        "ADIs 2.110/2.111 (STF) e IN PRES/INSS nº 188/2025: basta 1 contribuição " +
        "válida + qualidade de segurada. Internação pós-parto > 2 semanas prorroga " +
        "o início dos 120 dias após a alta (Lei nº 15.222/2025).",
    },
    {
      codigo: "incapacidade_temporaria",
      nome: "Auxílio por Incapacidade Temporária / Aposentadoria por Incapacidade",
      carencia_exigida_meses: inssCfg.carencia_incapacidade_meses,
      meses_faltantes_carencia: faltInc,
      status: stInc,
      observacao:
        "Exige 12 contribuições em dia + qualidade de segurado. Carência dispensada em " +
        "acidente de qualquer natureza ou doenças graves do art. 151 da Lei 8.213.",
    },
    {
      codigo: "pensao_por_morte",
      nome: "Pensão por Morte aos Dependentes",
      carencia_exigida_meses: 0,
      meses_faltantes_carencia: faltPen,
      status: stPen,
      observacao:
        "Sem carência (depende apenas de qualidade de segurado na data do óbito); " +
        "duração maior que 4 meses para cônjuge exige >= 18 contribuições e >= 2 anos " +
        "de união (Lei 8.213, art. 77, § 2º, V).",
    },
    {
      codigo: "auxilio_reclusao",
      nome: "Auxílio-Reclusão (Baixa Renda)",
      carencia_exigida_meses: inssCfg.carencia_auxilio_reclusao_meses,
      meses_faltantes_carencia: faltRec,
      status: stRec,
      observacao:
        "Exige 24 contribuições + regime fechado + média dos últimos 12 salários " +
        `<= ${tetoBaixaRendaFmt} (Portaria MPS/MF nº 13/2026).`,
    },
    {
      codigo: "aposentadoria_idade",
      nome: `Aposentadoria por Idade (${idadeMin} anos)`,
      carencia_exigida_meses: carenciaApos,
      meses_faltantes_carencia: mesesFaltantesApos,
      status: stApos,
      observacao:
        "Não exige qualidade de segurado na data do pedido (Lei nº 10.666/2003). " +
        "Inclusa no DAS-MEI normal (5% ou 12%), no piso de 1 salário mínimo.",
    },
    {
      codigo: "aposentadoria_tempo_ctc",
      nome: "Aposentadoria por Tempo de Contribuição / CTC (via GPS 1910)",
      carencia_exigida_meses: inssCfg.carencia_aposentadoria_idade_meses,
      meses_faltantes_carencia: faltTempoCtc,
      status: "requer_complementacao_gps_1910",
      observacao:
        `DAS-MEI sem GPS ${inssCfg.gps_codigo_complementacao} NÃO conta para regras ` +
        "de transição por tempo de contribuição nem gera CTC para concurso/RPPS.",
    },
  ];

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): piso de benefícios e base de ` +
        `cálculo em ${formatBrlFromCents(smCents)}.`,
    );
  }
  if (statusQualidade === "perda_qualidade_segurado") {
    alertas.push(
      `PERDA DA QUALIDADE DE SEGURADO: ${semContrib} meses sem contribuir superam o ` +
        `período de graça máximo de ${periodoGracaMax} meses (Lei 8.213 art. 15). Auxílios ` +
        "por incapacidade/maternidade e pensão ficam bloqueados até cumprir metade da " +
        "carência em novos DAS em dia (aposentadoria por idade segue preservada pela " +
        "Lei nº 10.666/2003).",
    );
  } else if (statusQualidade === "periodo_de_graca") {
    alertas.push(
      `Período de graça ativo: restam ${mesesRestantesGraca} mês(es) de cobertura ` +
        `(limite de ${periodoGracaMax} meses). Retome o DAS no vencimento para não perder ` +
        "a qualidade de segurado.",
    );
  } else if (statusQualidade === "sem_contribuicoes_validas") {
    alertas.push(
      "Nenhuma contribuição válida em dia informada: regularize o pagamento pontual no " +
        "PGMEI para ativar a cobertura previdenciária.",
    );
  }

  if (contrib <= 10) {
    alertas.push(
      "Atenção ao Salário-Maternidade (STF Tema 1.502 / dez-2026): embora a IN " +
        "PRES/INSS nº 188/2025 dispense carência de 10 meses, o STF analisa casos com " +
        "pouquíssimas contribuições próximas ao parto. Mantenha comprovação real da " +
        "atividade MEI (CCMEI, notas fiscais, recibos e extratos).",
    );
  }

  if (mesesAtrasados > 0) {
    alertas.push(
      `ARMADILHA DOS ${mesesAtrasados} MESES EM ATRASO / PERDÃO LC 238: DAS pago em atraso após perda de qualidade NÃO conta para carência ` +
        "(LC 123 art. 18-A § 15 e IN PRES/INSS 128 art. 191); competências remitidas pela " +
        "LC nº 238/2026 (Portaria 740/2026) são comunicadas ao INSS e não contam " +
        "automaticamente como tempo contribuído sem recolhimento.",
    );
  }

  const aliqGpsStrPct = centsToFixed(aliqGpsPctCents);
  if (mesesGps > 0) {
    alertas.push(
      `ANTI-MITO DA GPS ${inssCfg.gps_codigo_complementacao} (+${aliqGpsStrPct}% = ` +
        `${formatBrlFromCents(gps1910MCents)}/mês): complementar a alíquota para 20% NÃO aumenta o ` +
        `valor dos benefícios pagos pelo MEI acima de 1 salário mínimo (${formatBrlFromCents(smCents)}); ` +
        "serve apenas para somar tempo de contribuição (regras de transição EC 103) ou " +
        "averbar CTC no serviço público.",
    );
    if (!filiadoAntes) {
      alertas.push(
        "Filiado após 13/11/2019 (EC nº 103/2019): a Reforma da Previdência extinguiu a " +
          "aposentadoria pura por tempo de contribuição para novos filiados; pagar GPS " +
          `${inssCfg.gps_codigo_complementacao} só costuma compensar se você precisar de ` +
          "Certidão de Tempo de Contribuição (CTC) para RPPS.",
      );
    }
    alertas.push(
      `Principal acumulado estimado da GPS ${inssCfg.gps_codigo_complementacao}: ` +
        `${formatBrlFromCents(gpsTotalEstCents)} (${mesesGps} meses). Para ` +
        "competências passadas, calcule multa/SELIC atualizadas no Sistema de Acréscimos " +
        "Legais (SAL) da Receita Federal antes de emitir.",
    );
  }

  if (excedeTeto) {
    alertas.push(
      `SOBREPOSIÇÃO ACIMA DO TETO DO INSS (${formatBrlFromCents(tetoInssCents)}): a soma ` +
        `do salário-base MEI (${formatBrlFromCents(smCents)}) com a contribuição externa ` +
        `(${formatBrlFromCents(salExtCents)}) totaliza ${formatBrlFromCents(salCombinadoCents)}. Conforme a ` +
        "IN RFB nº 2.110/2022, informe os recolhimentos simultâneos para respeitar o teto " +
        "e evitar contribuição sem retorno no benefício.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    tipo_mei: tipoMei,
    sexo,
    salario_minimo_vigente: centsToFixed(smCents),
    teto_inss_vigente: centsToFixed(tetoInssCents),
    aliquota_das_inss_pct: centsToFixed(aliqDasPctCents),
    inss_das_mensal: centsToFixed(inssDasMCents),
    codigo_gps_complementacao: inssCfg.gps_codigo_complementacao,
    aliquota_gps_complementacao_pct: aliqGpsStrPct,
    gps_1910_mensal: centsToFixed(gps1910MCents),
    inss_total_mensal_com_complementacao: centsToFixed(inssTotalMCents),
    meses_a_complementar_gps_1910: mesesGps,
    gps_1910_total_principal_estimado: centsToFixed(gpsTotalEstCents),
    valor_beneficio_base_somente_mei: centsToFixed(smCents),
    status_qualidade_segurado: statusQualidade,
    possui_qualidade_segurado: possuiQualidade,
    periodo_graca_max_meses: periodoGracaMax,
    meses_restantes_periodo_graca: mesesRestantesGraca,
    idade_minima_aposentadoria: idadeMin,
    carencia_aposentadoria_idade_meses: carenciaApos,
    anos_faltantes_idade_aposentadoria: anosFaltantes,
    meses_faltantes_carencia_aposentadoria: mesesFaltantesApos,
    salario_contribuicao_combinado: centsToFixed(salCombinadoCents),
    excede_teto_inss_combinado: excedeTeto,
    beneficios,
    alertas,
    prazos: [
      {
        descricao: "Vencimento mensal do DAS-MEI e prazo normal da GPS 1910 da competência",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991, art. 21 § 3º",
      },
      {
        descricao: "Requerimento do Salário-Maternidade MEI (parto ou adoção)",
        prazo_quantidade: 60,
        unidade: "meses",
        data_limite: null,
        base_legal: "Decreto nº 3.048/1999, art. 93 / prazo prescricional de 5 anos no Meu INSS",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Meu INSS (Extrato CNIS)",
        acao:
          "Baixar o Extrato de Contribuições (CNIS) e conferir se todas as competências do " +
          "DAS-MEI aparecem com o indicador regular (sem marcação de pendência por atraso).",
        documentos_sugeridos: ["Conta gov.br", "CNIS completo (Meu INSS)"],
        url_oficial: "https://meu.inss.gov.br/",
      },
      {
        ordem: 2,
        canal: "Sistema SAL — Receita Federal (se for complementar GPS 1910)",
        acao:
          `Gerar guia no código ${inssCfg.gps_codigo_complementacao} (${aliqGpsStrPct}% sobre ` +
          `${formatBrlFromCents(smCents)} = ${formatBrlFromCents(gps1910MCents)}/mês + SELIC se retroativo) apenas ` +
          "após confirmar no simulador do Meu INSS se há regra de transição ou CTC vantajosa.",
        documentos_sugeridos: [
          "NIT/PIS e competências a complementar",
          "Simulação de aposentadoria no Meu INSS",
        ],
        url_oficial: "https://sal.rfb.gov.br/",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 8.212/1991 & IN PRES/INSS nº 128/2022 (redação IN 212/2026)",
        dispositivo: "Art. 21, §§ 2º e 3º (alíquota 5%/12% e complementação código 1910)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
        resumo:
          "Define o recolhimento simplificado do MEI sem tempo de contribuição e a " +
          "complementação para 20% via código 1910 mantendo 1 salário mínimo.",
      },
      {
        norma: "STF ADIs 2.110 e 2.111, IN PRES/INSS nº 188/2025 & Lei nº 15.222/2025",
        dispositivo: "Dispensa da carência de 10 meses no salário-maternidade e prazo pós-alta",
        url_oficial: "https://www.gov.br/inss/pt-br",
        resumo:
          "Exige 1 contribuição válida + qualidade de segurada para o salário-maternidade " +
          "do MEI, observando acompanhamento do Tema 1.502/STF.",
      },
      {
        norma: "EC nº 103/2019 & Portaria Interministerial MPS/MF nº 13/2026",
        dispositivo: "Arts. 18-19 (62/65 anos e 180/240 meses) e teto INSS R$ 8.475,55",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc103.htm",
        resumo: "Estabelece idades/carências da aposentadoria e piso/teto previdenciário 2026.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 10: Reforma Tributária ME - Simples Unificado (DAS) vs. Regime Híbrido
// ---------------------------------------------------------------------------
export function evaluateReformaTributariaMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const rt = params.reforma_tributaria;

  const validAnexos = new Set(["anexo_1", "anexo_2", "anexo_3", "anexo_5"]);
  const anexo = validAnexos.has(rawInput?.anexo) ? rawInput.anexo : "anexo_3";

  const rawFatCents = toCents(rawInput?.faturamento_mensal ?? "30000.00");
  const fatMCents = rawFatCents > 0n ? rawFatCents : toCents("0.01");

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMCents * 12n;
  const rbt12Cents = rawRbt12Cents > 0n ? rawRbt12Cents : fatMCents * 12n;

  const pctB2bCents = (() => {
    const c = normalizeNonNegCents(rawInput?.percentual_vendas_b2b, "80.00");
    return c > 10000n ? 10000n : c;
  })();
  const pctInsumosCents = (() => {
    const c = normalizeNonNegCents(rawInput?.percentual_insumos_com_credito, "25.00");
    return c > 10000n ? 10000n : c;
  })();
  const faseReforma =
    rawInput?.fase_reforma === "pleno_2033" ? "pleno_2033" : "vigente_2027_2028";

  const hasCustomIva =
    rawInput?.aliquota_iva_personalizada_pct !== undefined &&
    rawInput?.aliquota_iva_personalizada_pct !== null &&
    String(rawInput.aliquota_iva_personalizada_pct).trim() !== "";
  const contabExtraCents = normalizeNonNegCents(
    rawInput?.custo_contabilidade_extra_hibrido_mensal,
    "350.00",
  );

  const faixa = selectSimplesBracket(rbt12Cents, anexo, params);
  const rawDasAnualCents =
    mulScaledHalfUp(rbt12Cents, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
  const aliqEfetivaDasPctCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
  const dasUnificadoCents = divHalfUpBigInt(fatMCents * dasAnualRbt12Cents, rbt12Cents);

  let fracaoSubstPctCents;
  if (faseReforma === "vigente_2027_2028") {
    fracaoSubstPctCents = mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao);
  } else {
    const pisCofinsPct = mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao);
    const icmsIssPct = mulScaledHalfUp(10000n, faixa.icms_iss_reparticao);
    fracaoSubstPctCents = pisCofinsPct + icmsIssPct;
  }

  let aliqIvaPctCents;
  if (hasCustomIva) {
    aliqIvaPctCents = normalizeNonNegCents(rawInput.aliquota_iva_personalizada_pct, "0.00");
    if (aliqIvaPctCents > 4000n) aliqIvaPctCents = 4000n;
  } else if (faseReforma === "vigente_2027_2028") {
    aliqIvaPctCents =
      mulScaledHalfUp(10000n, rt.cbs_aliquota_referencia) +
      mulScaledHalfUp(10000n, rt.ibs_aliquota_referencia);
  } else {
    aliqIvaPctCents =
      mulScaledHalfUp(10000n, rt.cbs_aliquota_plena_2033) +
      mulScaledHalfUp(10000n, rt.ibs_aliquota_plena_2033);
  }

  const receitaB2bCents = divHalfUpBigInt(fatMCents * pctB2bCents, 10000n);
  const baseInsumosCents = divHalfUpBigInt(fatMCents * pctInsumosCents, 10000n);
  const parcelaIbsCbsDasCents = divHalfUpBigInt(dasUnificadoCents * fracaoSubstPctCents, 10000n);

  // Cenario 1: Simples Unificado (IBS/CBS dentro do DAS)
  const cargaUnifPctCents = divHalfUpBigInt(dasUnificadoCents * 10000n, fatMCents);
  const aliqCredUnifPctCents = divHalfUpBigInt(parcelaIbsCbsDasCents * 10000n, fatMCents);
  const credB2bUnifCents = divHalfUpBigInt(parcelaIbsCbsDasCents * pctB2bCents, 10000n);
  const custoLiqB2bUnifCents =
    receitaB2bCents > credB2bUnifCents ? receitaB2bCents - credB2bUnifCents : 0n;

  const cenUnificado = {
    regime: "unificado_das",
    das_mensal: centsToFixed(dasUnificadoCents),
    ibs_cbs_debito_mensal: "0.00",
    ibs_cbs_credito_insumos_mensal: "0.00",
    ibs_cbs_liquido_mensal: "0.00",
    custo_contabilidade_extra_mensal: "0.00",
    custo_total_empresa_mensal: centsToFixed(dasUnificadoCents),
    custo_total_empresa_anual: centsToFixed(dasUnificadoCents * 12n),
    carga_efetiva_empresa_pct: centsToFixed(cargaUnifPctCents),
    aliquota_credito_transferido_b2b_pct: centsToFixed(aliqCredUnifPctCents),
    credito_gerado_cliente_b2b_mensal: centsToFixed(credB2bUnifCents),
    custo_liquido_cliente_b2b_mensal: centsToFixed(custoLiqB2bUnifCents),
  };

  // Cenario 2: Simples Hibrido (IBS/CBS por fora no regime regular)
  const dasResidualCents =
    dasUnificadoCents > parcelaIbsCbsDasCents ? dasUnificadoCents - parcelaIbsCbsDasCents : 0n;
  const ibsCbsDebitoCents = divHalfUpBigInt(fatMCents * aliqIvaPctCents, 10000n);
  const ibsCbsCreditoCents = divHalfUpBigInt(baseInsumosCents * aliqIvaPctCents, 10000n);
  const ibsCbsLiquidoCents =
    ibsCbsDebitoCents > ibsCbsCreditoCents ? ibsCbsDebitoCents - ibsCbsCreditoCents : 0n;
  const custoTotalHibCents = dasResidualCents + ibsCbsLiquidoCents + contabExtraCents;
  const cargaHibPctCents = divHalfUpBigInt(custoTotalHibCents * 10000n, fatMCents);
  const credB2bHibCents = divHalfUpBigInt(ibsCbsDebitoCents * pctB2bCents, 10000n);
  const custoLiqB2bHibCents =
    receitaB2bCents > credB2bHibCents ? receitaB2bCents - credB2bHibCents : 0n;

  const cenHibrido = {
    regime: "hibrido_fora_das",
    das_mensal: centsToFixed(dasResidualCents),
    ibs_cbs_debito_mensal: centsToFixed(ibsCbsDebitoCents),
    ibs_cbs_credito_insumos_mensal: centsToFixed(ibsCbsCreditoCents),
    ibs_cbs_liquido_mensal: centsToFixed(ibsCbsLiquidoCents),
    custo_contabilidade_extra_mensal: centsToFixed(contabExtraCents),
    custo_total_empresa_mensal: centsToFixed(custoTotalHibCents),
    custo_total_empresa_anual: centsToFixed(custoTotalHibCents * 12n),
    carga_efetiva_empresa_pct: centsToFixed(cargaHibPctCents),
    aliquota_credito_transferido_b2b_pct: centsToFixed(aliqIvaPctCents),
    credito_gerado_cliente_b2b_mensal: centsToFixed(credB2bHibCents),
    custo_liquido_cliente_b2b_mensal: centsToFixed(custoLiqB2bHibCents),
  };

  const difCustoCents = custoTotalHibCents - dasUnificadoCents;
  const credExtraB2bCents =
    credB2bHibCents > credB2bUnifCents ? credB2bHibCents - credB2bUnifCents : 0n;
  const saldoCompMCents = credExtraB2bCents - difCustoCents;
  const saldoCompACents = saldoCompMCents * 12n;

  const tetoSimplesCents = toCents(sn.teto_anual_simples);
  const sublimiteCents = toCents(sn.sublimite_iss_icms);
  const acimaSublimite = rbt12Cents > sublimiteCents;

  let regimeRec;
  if (custoTotalHibCents <= dasUnificadoCents) {
    regimeRec = "simples_hibrido_fora_das";
  } else if (pctB2bCents >= 5000n && saldoCompMCents > 0n) {
    regimeRec = "avaliar_renegociacao_b2b";
  } else {
    regimeRec = "simples_unificado_das";
  }

  const alertas = [];
  if (!rt.hibrido_vigente) {
    alertas.push(
      "ANO DE TESTE EM 2026: optantes pelo Simples Nacional e MEI estão dispensados do " +
        "recolhimento teste de 0,9% CBS + 0,1% IBS em 2026 (LC nº 214/2025, art. 348). " +
        "A opção pelo regime híbrido passa a produzir efeitos a partir de 2027 (simulação " +
        "projeta a carga de 2027-2028 ou 2033+).",
    );
  }
  if (params.meta.provisional) {
    const fmtPct1 = (raw) => {
      const p = parseDecimalParts(raw);
      const tenths = divHalfUpBigInt(p.intVal * 1000n, 10n ** BigInt(p.scale));
      return `${(tenths / 10n).toString()},${(tenths % 10n).toString()}`;
    };
    const pCbs2033 = parseDecimalParts(rt.cbs_aliquota_plena_2033);
    const pIbs2033 = parseDecimalParts(rt.ibs_aliquota_plena_2033);
    const maxScale = Math.max(pCbs2033.scale, pIbs2033.scale);
    const plenaSum =
      pCbs2033.intVal * 10n ** BigInt(maxScale - pCbs2033.scale) +
      pIbs2033.intVal * 10n ** BigInt(maxScale - pIbs2033.scale);
    const plenaTenths = divHalfUpBigInt(plenaSum * 1000n, 10n ** BigInt(maxScale));
    const plenaStr = `${(plenaTenths / 10n).toString()},${(plenaTenths % 10n).toString()}`;
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): alíquotas de referência ` +
        `(CBS ${fmtPct1(rt.cbs_aliquota_referencia)}% / IBS ${fmtPct1(rt.ibs_aliquota_referencia)}% em 2027-2028 ou ${plenaStr}% pleno em 2033) ` +
        "são estimativas oficiais editáveis até resolução definitiva do Senado Federal / " +
        "Comitê Gestor.",
    );
  }
  if (params.meta.version === "2027-01") {
    alertas.push(
      "STATUS NO STF (19/12/2026): o Plenário manteve o início em 01/01/2027 " +
        "(18/12/2026), mas Fazenda/AGU/CG-IBS propuseram acordo judicial para estender " +
        "testes até 01/03/2027 (pendente de homologação). Até decisão do STF, 01/01/2027 " +
        "segue vigente; eventual adiamento não altera NFS-e Nacional nem regras CGSN.",
    );
  }
  if (rbt12Cents > tetoSimplesCents) {
    alertas.push(
      `ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada (${formatBrlFromCents(rbt12Cents)}) ` +
        `ultrapassa o teto de ${formatBrlFromCents(tetoSimplesCents)}, gerando exclusão do ` +
        "Simples Nacional e migração obrigatória para Lucro Presumido ou Real.",
    );
  } else if (acimaSublimite) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteCents)}): com RBT12 de ` +
        `${formatBrlFromCents(rbt12Cents)}, ICMS/ISS/IBS já saem obrigatoriamente do DAS na 6ª faixa, ` +
        "reduzindo a fração unificada e aproximando os regimes.",
    );
  }
  if (pctB2bCents < 3000n) {
    alertas.push(
      `CARTEIRA PREDOMINANTEMENTE B2C (${centsToFixed(pctB2bCents)}% B2B): vendas ao consumidor final não ` +
        "exigem transferência de crédito de IBS/CBS. Permanecer no Simples Unificado (Dentro " +
        "do DAS) evita elevar a alíquota na ponta final.",
    );
  }
  alertas.push(
    "Regra crítica de créditos na Reforma: folha de pagamento e pró-labore NÃO geram " +
      "crédito de IBS/CBS. Empresas de serviços com poucos insumos tributados tendem a " +
      "pagar mais no Regime Híbrido se não houver repasse ou exigência de crédito B2B.",
  );
  if (regimeRec === "avaliar_renegociacao_b2b") {
    alertas.push(
      "VANTAGEM COMPETITIVA B2B NO HÍBRIDO: embora o custo direto da ME suba " +
        `${formatBrlFromCents(difCustoCents)}/mês no Híbrido, seus clientes PJ (regime regular) ` +
        `aproveitam ${formatBrlFromCents(credExtraB2bCents)}/mês de crédito extra (saldo competitivo ` +
        `positivo de ${formatBrlFromCents(saldoCompMCents)}/mês). Avalie renegociar preço/contrato ` +
        "B2B antes da janela semestral.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    hibrido_vigente_na_data: Boolean(rt.hibrido_vigente),
    fase_reforma: faseReforma,
    anexo,
    faturamento_mensal: centsToFixed(fatMCents),
    rbt12_utilizada: centsToFixed(rbt12Cents),
    receita_b2b_mensal: centsToFixed(receitaB2bCents),
    base_insumos_com_credito_mensal: centsToFixed(baseInsumosCents),
    aliquota_efetiva_das_cheio_pct: centsToFixed(aliqEfetivaDasPctCents),
    fracao_das_substituida_pct: centsToFixed(fracaoSubstPctCents),
    aliquota_iva_externa_utilizada_pct: centsToFixed(aliqIvaPctCents),
    acima_sublimite_icms_iss: acimaSublimite,
    cenario_unificado_das: cenUnificado,
    cenario_hibrido_fora_das: cenHibrido,
    diferenca_custo_empresa_mensal_hibrido_menos_unificado: centsToFixed(difCustoCents),
    credito_extra_b2b_hibrido_mensal: centsToFixed(credExtraB2bCents),
    saldo_competitivo_b2b_mensal: centsToFixed(saldoCompMCents),
    saldo_competitivo_b2b_anual: centsToFixed(saldoCompACents),
    regime_recomendado: regimeRec,
    janela_opcao_1_semestre: rt.janela_opcao_1_semestre,
    janela_opcao_2_semestre: rt.janela_opcao_2_semestre,
    alertas,
    prazos: [
      {
        descricao:
          "1ª janela semestral de opção/desistência do Regime Híbrido " +
          `(efeitos no 1º semestre seguinte): ${rt.janela_opcao_1_semestre}`,
        prazo_quantidade: 9,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 190/2026, art. 40-D e LC nº 214/2025, art. 41 § 3º",
      },
      {
        descricao:
          "2ª janela semestral de opção/desistência do Regime Híbrido " +
          `(efeitos a partir de julho): ${rt.janela_opcao_2_semestre}`,
        prazo_quantidade: 3,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 190/2026, art. 40-D (irretratável dentro do semestre)",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal do Simples Nacional (Opção Híbrida IBS/CBS)",
        acao:
          "Registrar ou cancelar a opção pelo recolhimento de IBS/CBS por fora do DAS " +
          "exclusivamente dentro das janelas de março (para 2º semestre) ou setembro (para " +
          "o 1º semestre do ano seguinte).",
        documentos_sugeridos: [
          "Levantamento % vendas B2B (clientes no Lucro Real/Presumido) vs. B2C",
          "Extrato de despesas/insumos com NF-e ou NFS-e que geram crédito",
        ],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
      {
        ordem: 2,
        canal: "ERP / Emissor de NF-e e NFS-e Nacional",
        acao:
          "Caso opte pelo Regime Híbrido, parametrizar destaque em nota e apuração " +
          "assistida de IBS/CBS no sistema e revisar cláusulas de preço bruto/líquido " +
          "nos contratos B2B.",
        documentos_sugeridos: ["Leiaute NF-e / NFS-e com campos IBS e CBS"],
        url_oficial: "https://www.nfse.gov.br/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 214/2025 (Reforma Tributária do Consumo)",
        dispositivo: "Arts. 41 § 3º, 343-347, 516-519 e Anexos XVIII-XXII",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo:
          "Institui IBS e CBS, prevê a opção semestral pelo regime híbrido no Simples " +
          "Nacional e limita a transferência de crédito no Simples Unificado ao efetivo " +
          "embutido no DAS.",
      },
      {
        norma: "Resolução CGSN nº 190/2026 e nº 196/2026",
        dispositivo: "Art. 40-D (janelas semestrais) e segregação PGDAS-D",
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
        resumo:
          "Regulamenta as janelas de março e setembro para exercer ou cancelar a apuração " +
          "regular de IBS/CBS por fora do DAS.",
      },
      {
        norma: "Resolução do Senado Federal nº 61/2026",
        dispositivo: "DOU 11/12/2026 (alíquota de referência CBS 2027)",
        url_oficial: "https://www12.senado.leg.br/",
        resumo:
          "Fixa alíquota de referência da CBS em 10,5% para 2027; com o redutor de " +
          "0,1 p.p. da LC nº 214/2025 art. 347 (compensando IBS 0,1%), resulta em " +
          "CBS efetiva de 10,4% + IBS 0,1% = 10,5%.",
      },
      {
        norma: "LC nº 123/2006 (Anexos I, II, III e V)",
        dispositivo: "Art. 13-A (sublimite R$ 3,6M) e percentuais de repartição",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Define a partilha de PIS/COFINS e ICMS/ISS dentro de cada faixa do DAS para " +
          "abatimento no regime híbrido.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 11: Exportação de Serviços MEI & ME (USD/EUR/GBP & IOF 0%)
// ---------------------------------------------------------------------------
export function evaluateExportacaoServicos(
  rawInput,
  paramsPayload,
  catalog,
  referenceDate = null,
) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const sn = params.simples_nacional;
  const rt = params.reforma_tributaria;

  const validPortes = new Set(["mei", "me_anexo_3", "me_anexo_5"]);
  const porte = validPortes.has(rawInput?.porte) ? rawInput.porte : "me_anexo_3";
  const validMoedas = new Set(["USD", "EUR", "GBP"]);
  const moeda = validMoedas.has(rawInput?.moeda) ? rawInput.moeda : "USD";
  const ocupacaoConsulta = String(rawInput?.ocupacao_consulta ?? "").trim();

  const rawValFxCents = toCents(rawInput?.valor_mensal_moeda_estrangeira ?? "3000.00");
  const valFxCents = rawValFxCents > 0n ? rawValFxCents : toCents("0.01");

  const rawCotCents = toCents(rawInput?.cotacao_cambio ?? "5.80");
  const cotacaoCents =
    rawCotCents > 0n ? (rawCotCents > 10000n ? 10000n : rawCotCents) : toCents("0.01");

  const receitaBrutaMCents = divHalfUpBigInt(valFxCents * cotacaoCents, 100n);
  const receitaBrutaACents = receitaBrutaMCents * 12n;

  const spreadPctCents = (() => {
    const c = normalizeNonNegCents(rawInput?.spread_cambio_pct, "1.00");
    return c > 2000n ? 2000n : c;
  })();
  const iofPctCents = (() => {
    const c = normalizeNonNegCents(rawInput?.iof_cambio_pct, "0.00");
    return c > 1000n ? 1000n : c;
  })();
  const tarifaCents = normalizeNonNegCents(rawInput?.tarifa_fixa_remessa_brl, "0.00");

  const custoSpreadCents = divHalfUpBigInt(receitaBrutaMCents * spreadPctCents, 10000n);
  const custoIofCents = divHalfUpBigInt(receitaBrutaMCents * iofPctCents, 10000n);
  const custoCambialCents = custoSpreadCents + custoIofCents + tarifaCents;
  const valorCreditadoCents =
    receitaBrutaMCents > custoCambialCents ? receitaBrutaMCents - custoCambialCents : 0n;

  const resultadoExterior =
    rawInput?.resultado_verificado_no_exterior !== undefined
      ? Boolean(rawInput.resultado_verificado_no_exterior)
      : true;

  let ocupacaoVedadaMei = false;
  let ocupacaoVedadaMotivo = null;
  if (ocupacaoConsulta.length > 0 && catalog) {
    const cnaeRes = evaluateCnaeMei(
      { consulta: ocupacaoConsulta, limite_resultados: 1 },
      paramsPayload,
      catalog,
      referenceDate,
    );
    ocupacaoVedadaMei = Boolean(cnaeRes.provavel_vedado);
    if (ocupacaoVedadaMei && (cnaeRes.vedadas_relacionadas ?? []).length > 0) {
      ocupacaoVedadaMotivo = cnaeRes.vedadas_relacionadas[0].motivo_vedacao;
    }
  }

  let fracaoIsentaPctCents = 0n;
  let aliqDomPctCents = 0n;
  let aliqExpPctCents = 0n;
  let dasSemIsencaoCents = 0n;
  let dasComIsencaoCents = 0n;
  let economiaMensalCents = 0n;
  let proLaboreCents = 0n;
  let inssPlCents = 0n;
  let irrfPlCents = 0n;
  let contabAplicadoCents = 0n;
  let tetoAplicavelCents = 0n;

  if (porte === "mei") {
    const dasFixoCents = mulScaledHalfUp(smCents, mei.inss_aliquota_geral) + toCents(mei.iss_fixo);
    fracaoIsentaPctCents = 0n;
    dasSemIsencaoCents = dasFixoCents;
    dasComIsencaoCents = dasFixoCents;
    economiaMensalCents = 0n;
    aliqDomPctCents =
      receitaBrutaMCents > 0n ? divHalfUpBigInt(dasFixoCents * 10000n, receitaBrutaMCents) : 0n;
    aliqExpPctCents = aliqDomPctCents;
    tetoAplicavelCents = toCents(mei.limite_anual_geral);
  } else {
    const anexo = porte === "me_anexo_3" ? "anexo_3" : "anexo_5";
    const hasRbt12 =
      rawInput?.rbt12_atual !== undefined &&
      rawInput?.rbt12_atual !== null &&
      String(rawInput.rbt12_atual).trim() !== "";
    let rbt12Cents = hasRbt12 ? toCents(rawInput.rbt12_atual) : receitaBrutaACents;
    if (rbt12Cents <= 0n) rbt12Cents = 1n;

    const faixa = selectSimplesBracket(rbt12Cents, anexo, params);
    const rawDasAnualCents =
      mulScaledHalfUp(rbt12Cents, faixa.aliquota) - toCents(faixa.deducao);
    const dasAnualRbt12Cents = rawDasAnualCents > 0n ? rawDasAnualCents : 0n;
    aliqDomPctCents = divHalfUpBigInt(dasAnualRbt12Cents * 10000n, rbt12Cents);
    dasSemIsencaoCents = divHalfUpBigInt(receitaBrutaMCents * dasAnualRbt12Cents, rbt12Cents);

    fracaoIsentaPctCents =
      mulScaledHalfUp(10000n, faixa.pis_cofins_reparticao) +
      mulScaledHalfUp(10000n, faixa.icms_iss_reparticao);

    if (resultadoExterior) {
      economiaMensalCents = divHalfUpBigInt(dasSemIsencaoCents * fracaoIsentaPctCents, 10000n);
      dasComIsencaoCents = dasSemIsencaoCents - economiaMensalCents;
    } else {
      economiaMensalCents = 0n;
      dasComIsencaoCents = dasSemIsencaoCents;
    }
    aliqExpPctCents =
      receitaBrutaMCents > 0n
        ? divHalfUpBigInt(dasComIsencaoCents * 10000n, receitaBrutaMCents)
        : 0n;

    const hasPl =
      rawInput?.pro_labore_mensal !== undefined &&
      rawInput?.pro_labore_mensal !== null &&
      String(rawInput.pro_labore_mensal).trim() !== "";
    proLaboreCents = hasPl ? normalizeNonNegCents(rawInput.pro_labore_mensal, "0.00") : smCents;
    const tetoInssCents = toCents(params.inss.teto_mensal);
    const baseInssCents = proLaboreCents < tetoInssCents ? proLaboreCents : tetoInssCents;
    inssPlCents = mulScaledHalfUp(baseInssCents, sn.inss_pro_labore_aliquota);
    irrfPlCents = computeMonthlyIrrfCents(proLaboreCents, inssPlCents, 0, params.irpf).irrfDevidoCents;
    contabAplicadoCents = normalizeNonNegCents(rawInput?.custo_contabilidade_mensal, "350.00");
    tetoAplicavelCents = toCents(sn.teto_exportacao_adicional_simples);
  }

  const excedeTeto = receitaBrutaACents > tetoAplicavelCents;
  const tributosTotaisCents = dasComIsencaoCents + inssPlCents + irrfPlCents;
  const economiaAnualCents = economiaMensalCents * 12n;
  const liquidoMensalCents = valorCreditadoCents - tributosTotaisCents - contabAplicadoCents;
  const liquidoAnualCents = liquidoMensalCents * 12n;
  const cargaCombinadaPctCents =
    receitaBrutaMCents > 0n
      ? divHalfUpBigInt(
          (custoCambialCents + tributosTotaisCents + contabAplicadoCents) * 10000n,
          receitaBrutaMCents,
        )
      : 0n;

  const tetoMeiFmt = formatBrlFromCents(toCents(mei.limite_anual_geral));
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo em ` +
        `${formatBrlFromCents(smCents)} e teto MEI em ${tetoMeiFmt}.`,
    );
  }
  if (porte === "mei" && ocupacaoVedadaMei) {
    alertas.push(
      `ATIVIDADE CRÍTICA VEDADA AO MEI ('${ocupacaoConsulta}'): profissões intelectuais e de TI ` +
        "não podem operar no MEI pelo Anexo XI. Abra como Microempresa (SLU/LTDA) com " +
        "Fator R >= 28% no Anexo III (~3,05% de DAS na 1ª faixa após isenção de exportação).",
    );
  } else if (porte !== "mei" && ocupacaoVedadaMei) {
    alertas.push(
      `Atividade confirmada fora do MEI ('${ocupacaoConsulta}'): enquadramento como Microempresa ` +
        "está juridicamente adequado para prestação regular de serviços ao exterior.",
    );
  }
  if (excedeTeto) {
    if (porte === "mei") {
      alertas.push(
        `ESTOURO DO TETO DO MEI: receita anual em reais (${formatBrlFromCents(receitaBrutaACents)}) ` +
          `ultrapassa o teto de ${formatBrlFromCents(tetoAplicavelCents)} — na exportação, o MEI não possui ` +
          "teto adicional separado como a ME; avalie migrar para Microempresa.",
      );
    } else {
      alertas.push(
        `ESTOURO DO LIMITE ADICIONAL DE EXPORTAÇÃO: receita externa (${formatBrlFromCents(receitaBrutaACents)}) ` +
          `ultrapassa o teto exclusivo de ${formatBrlFromCents(tetoAplicavelCents)} da LC 123 art. 3º § 14.`,
      );
    }
  }
  if (porte === "mei") {
    alertas.push(
      "Regra do DAS fixo no MEI: diferentemente da Microempresa (que reduz o DAS no PGDAS-D " +
        "ao exportar), o DAS mensal fixo do MEI (5% SM + R$ 5,00 ISS) NÃO sofre abatimento na " +
        "exportação de serviços.",
    );
  } else if (porte === "me_anexo_5") {
    alertas.push(
      "DICA DO FATOR R (>= 28%): nesta faixa de exportação, manter pró-labore >= 28% do " +
        "faturamento migra a ME do Anexo V para o Anexo III, reduzindo o DAS de exportação de " +
        "~10,67% para apenas ~3,05% na 1ª faixa (consulte a ferramenta 8).",
    );
  }
  if (!resultadoExterior) {
    alertas.push(
      "SEM ISENÇÃO (RESULTADO NO BRASIL): pela LC nº 116/2003 art. 2º parágrafo único, " +
        "quando o resultado do serviço se verifica no país, não se aplicam as imunidades/isenções " +
        "de ISS, PIS e COFINS sobre a receita cambial.",
    );
  }
  if (iofPctCents > 0n) {
    alertas.push(
      "ATENÇÃO AO IOF CÂMBIO (DECRETO 6.306 ART. 15-B, I): o ingresso de divisas decorrente " +
        "de exportação de serviços tem alíquota ZERO (0,00%) de IOF! Confira a classificação " +
        "da ordem de pagamento/invoice no banco ou plataforma para não pagar IOF indevido.",
    );
  }
  if (rt.hibrido_vigente) {
    alertas.push(
      "Imunidade garantida na Reforma Tributária (LC nº 214/2025, art. 79): em 2027+, a " +
        "exportação de serviços com resultado no exterior mantém imunidade integral também " +
        "quanto ao IBS e à CBS (inclusive no Regime Híbrido).",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    moeda,
    valor_mensal_moeda_estrangeira: centsToFixed(valFxCents),
    cotacao_cambio: centsToFixed(cotacaoCents),
    receita_bruta_mensal_brl: centsToFixed(receitaBrutaMCents),
    receita_bruta_anual_brl: centsToFixed(receitaBrutaACents),
    custo_spread_cambio_mensal: centsToFixed(custoSpreadCents),
    custo_iof_cambio_mensal: centsToFixed(custoIofCents),
    tarifa_fixa_remessa_brl: centsToFixed(tarifaCents),
    custo_cambial_total_mensal: centsToFixed(custoCambialCents),
    valor_creditado_conta_brl: centsToFixed(valorCreditadoCents),
    resultado_verificado_no_exterior: resultadoExterior,
    fracao_das_isenta_exportacao_pct: centsToFixed(fracaoIsentaPctCents),
    aliquota_efetiva_domestica_pct: centsToFixed(aliqDomPctCents),
    aliquota_efetiva_exportacao_pct: centsToFixed(aliqExpPctCents),
    das_sem_isencao_exportacao_mensal: centsToFixed(dasSemIsencaoCents),
    das_com_isencao_exportacao_mensal: centsToFixed(dasComIsencaoCents),
    economia_tributaria_exportacao_mensal: centsToFixed(economiaMensalCents),
    economia_tributaria_exportacao_anual: centsToFixed(economiaAnualCents),
    pro_labore_utilizado_mensal: centsToFixed(proLaboreCents),
    inss_pro_labore_mensal: centsToFixed(inssPlCents),
    irrf_pro_labore_mensal: centsToFixed(irrfPlCents),
    tributos_totais_mensais: centsToFixed(tributosTotaisCents),
    custo_contabilidade_aplicado: centsToFixed(contabAplicadoCents),
    valor_liquido_mensal_brl: centsToFixed(liquidoMensalCents),
    valor_liquido_anual_brl: centsToFixed(liquidoAnualCents),
    carga_total_combinada_pct: centsToFixed(cargaCombinadaPctCents),
    teto_anual_aplicavel: centsToFixed(tetoAplicavelCents),
    excede_teto_enquadramento: excedeTeto,
    ocupacao_vedada_mei: ocupacaoVedadaMei,
    ocupacao_vedada_motivo: ocupacaoVedadaMotivo,
    alertas,
    prazos: [
      {
        descricao: "Emissão da NFS-e Nacional de Exportação e fechamento da ordem de câmbio/invoice",
        prazo_quantidade: 30,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 106 / Padrão Portal Nacional NFS-e",
      },
      {
        descricao: "Segregação de receita de exportação no PGDAS-D (ME) até o dia 20 do mês seguinte",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 40 e LC nº 123/2006, art. 18 § 14",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal Nacional da NFS-e (Emitir NFS-e de Exportação)",
        acao:
          "Emitir a Nota Fiscal de Serviço Eletrônica indicando tomador domiciliado no " +
          "exterior, código do país, moeda estrangeira e vinculação ao resultado no exterior.",
        documentos_sugeridos: ["Contrato / Service Agreement ou Invoice comercial em USD/EUR/GBP"],
        url_oficial: "https://www.nfse.gov.br/",
      },
      {
        ordem: 2,
        canal: "PGDAS-D / Banco ou Corretora de Câmbio Autorizada BACEN",
        acao:
          "No fechamento do câmbio, exigir natureza de 'Exportação de Serviços' (IOF 0,00%) " +
          "e, se Microempresa, segregar a receita como 'Prestação de serviços para o " +
          "exterior' no PGDAS-D para abater ISS, PIS e COFINS do DAS.",
        documentos_sugeridos: ["Comprovante de Liquidação de Câmbio / SWIFT", "Recibo PGDAS-D"],
        url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 116/2003 & LC nº 123/2006",
        dispositivo: "Art. 2º, I / par. único (ISS) e art. 3º § 14 + art. 18 § 14 (Simples)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Estabelece isenção de ISS, PIS e COFINS na exportação de serviços com resultado " +
          "no exterior e concede teto adicional exclusivo de exportação para ME/EPP.",
      },
      {
        norma: "Decreto nº 6.306/2007 (Regulamento do IOF)",
        dispositivo: "Art. 15-B, inciso I (IOF Câmbio = 0%)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
        resumo:
          "Fixa alíquota zero de IOF nas operações de câmbio relativas ao ingresso de " +
          "receitas de exportação de bens e serviços.",
      },
      {
        norma: "LC nº 214/2025 (Reforma Tributária)",
        dispositivo: "Art. 79 (Imunidade de IBS e CBS nas exportações)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        resumo: "Assegura imunidade de IBS e CBS na exportação de serviços para o exterior.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
