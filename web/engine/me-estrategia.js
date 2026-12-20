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
} from "./core.js";
import { computeAnnualIrpfCents, ceilMulRateCents, computeMonthlyIrrfCents } from "./tributario-base.js";

const SEGREGACAO_ANEXO_LABELS = {
  anexo_1: "Anexo I (Comércio)",
  anexo_2: "Anexo II (Indústria)",
  anexo_3: "Anexo III (Serviços)",
  anexo_4: "Anexo IV (Serviços c/ CPP fora do DAS)",
  anexo_5: "Anexo V (Serviços Fator R < 28%)",
};

function parseBp4(rawDecimal) {
  const { sign, intVal, scale } = parseDecimalParts(rawDecimal);
  if (scale <= 4) {
    return sign * intVal * 10n ** BigInt(4 - scale);
  }
  return sign * divHalfUpBigInt(intVal, 10n ** BigInt(scale - 4));
}

export function selectSimplesBracketIndexed(rbt12Cents, anexo, params) {
  const sn = params.simples_nacional;
  const map = {
    anexo_1: sn.anexo_1_faixas,
    anexo_2: sn.anexo_2_faixas,
    anexo_3: sn.anexo_3_faixas,
    anexo_4: sn.anexo_4_faixas,
    anexo_5: sn.anexo_5_faixas,
  };
  const brackets = map[anexo] || sn.anexo_1_faixas;
  for (let i = 0; i < brackets.length; i += 1) {
    if (rbt12Cents <= toCents(brackets[i].limite)) {
      return { faixaNum: i + 1, faixa: brackets[i] };
    }
  }
  return { faixaNum: brackets.length, faixa: brackets[brackets.length - 1] };
}

export function evaluateSegregacaoPgdas(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;

  const anexoRaw = String(rawInput?.anexo ?? "anexo_1");
  const anexo = Object.hasOwn(SEGREGACAO_ANEXO_LABELS, anexoRaw) ? anexoRaw : "anexo_1";

  const recNormalC = normalizeNonNegCents(rawInput?.receita_tributacao_normal_mensal, "0.00");
  const recMonoC = normalizeNonNegCents(rawInput?.receita_monofasico_pis_cofins_mensal, "0.00");
  const recStC = normalizeNonNegCents(rawInput?.receita_icms_st_mensal, "0.00");
  const recAmbosC = normalizeNonNegCents(rawInput?.receita_monofasico_e_icms_st_mensal, "0.00");
  const recIssRetC = normalizeNonNegCents(rawInput?.receita_iss_retido_mensal, "0.00");

  const fatTotalC = recNormalC + recMonoC + recStC + recAmbosC + recIssRetC;
  if (fatTotalC <= 0n) {
    throw new Error("Informe ao menos uma parcela de receita mensal maior que zero.");
  }

  const hasCustomRbt12 =
    rawInput?.rbt12_atual !== null &&
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== "";
  const rbt12C = hasCustomRbt12 ? normalizeNonNegCents(rawInput.rbt12_atual) : fatTotalC * 12n;
  if (rbt12C <= 0n) {
    throw new Error("rbt12_atual deve ser maior que zero.");
  }

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexo, params);
  const sublimiteC = toCents(sn.sublimite_iss_icms);
  const acimaSublimite = rbt12C > sublimiteC;

  const dasAnualRawC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = dasAnualRawC > 0n ? dasAnualRawC : 0n;
  const aliqEfetivaSemC = divHalfUpBigInt(dasAnualRbt12C * 10000n, rbt12C);
  const dasSemTotalC = divHalfUpBigInt(fatTotalC * dasAnualRbt12C, rbt12C);

  const isComercioInd = anexo === "anexo_1" || anexo === "anexo_2";
  const isServicos = !isComercioInd;

  const repPisBp4 = parseBp4(faixa.pis_cofins_reparticao);
  const repIcmsIssBp4 = parseBp4(faixa.icms_iss_reparticao);
  const repAmbosBp4 = repPisBp4 + repIcmsIssBp4;

  const specs = [
    ["normal", "Tributação normal integral", recNormalC, true, 0n],
    [
      "monofasico_pis_cofins",
      "Monofásico PIS/COFINS",
      recMonoC,
      isComercioInd,
      isComercioInd ? repPisBp4 : 0n,
    ],
    [
      "icms_st",
      "Substituição Tributária (ICMS-ST)",
      recStC,
      isComercioInd,
      isComercioInd ? repIcmsIssBp4 : 0n,
    ],
    [
      "monofasico_e_icms_st",
      "Monofásico PIS/COFINS + ICMS-ST",
      recAmbosC,
      isComercioInd,
      isComercioInd ? repAmbosBp4 : 0n,
    ],
    [
      "iss_retido",
      "Serviços com ISS retido na fonte",
      recIssRetC,
      isServicos,
      isServicos ? repIcmsIssBp4 : 0n,
    ],
  ];

  const parcelas = [];
  let economiaMensalC = 0n;

  for (const [codigo, desc, recC, aplicavel, redBp4] of specs) {
    if (recC <= 0n) continue;
    const dasBrutoPC = divHalfUpBigInt(recC * dasAnualRbt12C, rbt12C);
    const econPC = divHalfUpBigInt(dasBrutoPC * redBp4, 10000n);
    const dasSegRawPC = dasBrutoPC - econPC;
    const dasSegPC = dasSegRawPC > 0n ? dasSegRawPC : 0n;
    const aliqPPctC = divHalfUpBigInt(dasSegPC * 10000n, recC);
    economiaMensalC += econPC;
    parcelas.push({
      codigo,
      descricao: desc,
      receita_mensal: centsToFixed(recC),
      aplicavel_ao_anexo: aplicavel,
      reducao_reparticao_pct: centsToFixed(redBp4),
      das_sem_segregacao_mensal: centsToFixed(dasBrutoPC),
      das_com_segregacao_mensal: centsToFixed(dasSegPC),
      economia_mensal: centsToFixed(econPC),
      aliquota_efetiva_parcela_pct: centsToFixed(aliqPPctC),
    });
  }

  const dasComRawC = dasSemTotalC - economiaMensalC;
  const dasComTotalC = dasComRawC > 0n ? dasComRawC : 0n;
  const aliqEfetivaComC = divHalfUpBigInt(dasComTotalC * 10000n, fatTotalC);
  const reducaoCargaC =
    dasSemTotalC > 0n ? divHalfUpBigInt(economiaMensalC * 10000n, dasSemTotalC) : 0n;
  const economiaAnualC = economiaMensalC * 12n;

  const mesesRet = clampInt(rawInput?.meses_retroativos_recuperacao, 60, 1, 60);
  const recupBrutaC = economiaMensalC * BigInt(mesesRet);
  let taxaHonC = normalizeNonNegCents(rawInput?.taxa_honorarios_recuperacao_pct, "0.00");
  if (taxaHonC > 5000n) taxaHonC = 5000n;
  const honorariosC = divHalfUpBigInt(recupBrutaC * taxaHonC, 10000n);
  const recupLiqRawC = recupBrutaC - honorariosC;
  const recupLiqC = recupLiqRawC > 0n ? recupLiqRawC : 0n;

  const alertas = [];
  if (!isComercioInd && (recMonoC > 0n || recStC > 0n || recAmbosC > 0n)) {
    alertas.push(
      "PARCELA INCOMPATÍVEL COM O ANEXO DE SERVIÇOS: receitas de PIS/COFINS monofásico e ICMS-ST aplicam-se apenas a revenda/indústria (Anexos I e II). Essas parcelas foram mantidas com tributação integral nesta simulação.",
    );
  }
  if (!isServicos && recIssRetC > 0n) {
    alertas.push(
      "ISS RETIDO EM ANEXO DE COMÉRCIO/INDÚSTRIA: segregação de ISS retido na fonte aplica-se apenas a serviços (Anexos III, IV e V). Para mercadorias sujeitas a ST, utilize o campo ICMS-ST.",
    );
  }
  if (anexo === "anexo_4") {
    alertas.push(
      "ANEXO IV (CPP FORA DO DAS): além do DAS apurado no PGDAS-D, o Anexo IV exige recolhimento à parte de 20% de INSS patronal + RAT sobre pró-labore e folha (LC nº 123/2006, art. 18 § 5º-C). A segregação de ISS retido reduz apenas a parcela de ISS dentro do DAS.",
    );
  }
  if (acimaSublimite) {
    alertas.push(
      `SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteC)}): acima da 5ª faixa, ICMS e ISS já são apurados fora do DAS (repartição ICMS/ISS = 0% dentro do PGDAS-D), restando apenas a segregação de PIS/COFINS monofásico.`,
    );
  }
  if (economiaMensalC === 0n) {
    alertas.push(
      "NENHUMA REDUÇÃO APLICÁVEL NO CENÁRIO INFORMADO: verifique o Anexo selecionado e os campos de receita segregada (monofásico, ICMS-ST ou ISS retido).",
    );
  }
  if (isComercioInd) {
    alertas.push(
      "Auditoria de NCM e CSOSN: garanta que apenas mercadorias classificadas com NCM monofásico (ex.: bebidas frias, autopeças, farmácia/perfumaria, pet/ração) ou ICMS-ST (CSOSN 500 na NF-e/NFC-e) sejam segregadas no PGDAS-D.",
    );
  } else {
    alertas.push(
      "Comprovação de ISS Retido: a dedução do ISS no PGDAS-D exige que o tomador do serviço tenha retido o ISS na NFS-e/contrato conforme art. 6º da LC nº 116/2003.",
    );
  }
  alertas.push(
    `Estimativa retroativa (${mesesRet} meses): projeta a economia mensal atual para trás; na prática exige conferência NCM/NFS-e e retificação mensal no PGDAS-D competência a competência (CTN art. 168 — janela de 5 anos).`,
  );

  const fmtPctBr = (pctC) => `${centsToFixed(pctC).replace(".", ",")}%`;
  const anexoLabel = SEGREGACAO_ANEXO_LABELS[anexo];
  const minutaContador = [
    "ASSUNTO: Auditoria de Segregação PGDAS-D (Monofásicos / ICMS-ST / ISS Retido) e Recuperação de 5 Anos",
    "",
    "Ao(À) Contador(a) Responsável — [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
    "",
    `Solicito revisão do enquadramento no PGDAS-D para o ${anexoLabel} (faixa ${faixaNum}, RBT12 de ${formatBrlFromCents(rbt12C)}, alíquota efetiva cheia ${fmtPctBr(aliqEfetivaSemC)}):`,
    `- Faturamento mensal analisado: ${formatBrlFromCents(fatTotalC)}`,
    `- Receita normal tributada integralmente: ${formatBrlFromCents(recNormalC)}`,
    `- Monofásico PIS/COFINS: ${formatBrlFromCents(recMonoC)} | ICMS-ST: ${formatBrlFromCents(recStC)} | Ambos: ${formatBrlFromCents(recAmbosC)} | ISS retido: ${formatBrlFromCents(recIssRetC)}`,
    `- DAS mensal estimado sem segregação: ${formatBrlFromCents(dasSemTotalC)} -> com segregação: ${formatBrlFromCents(dasComTotalC)} (alíquota média ${fmtPctBr(aliqEfetivaComC)})`,
    `- Economia mensal estimada: ${formatBrlFromCents(economiaMensalC)} (${formatBrlFromCents(economiaAnualC)}/ano)`,
    `- Potencial retroativo em ${mesesRet} meses: bruto ${formatBrlFromCents(recupBrutaC)} / líquido estimado ${formatBrlFromCents(recupLiqC)}`,
    "",
    "Pedidos objetivos:",
    "1. Auditar cadastro de NCMs (revenda monofásica PIS/COFINS e ICMS-ST CSOSN 500) ou NFS-e com ISS retido na fonte;",
    "2. Parametrizar a segregação correta nas próximas apurações mensais do PGDAS-D;",
    "3. Verificar competências pagas a maior nos últimos 60 meses para retificação do PGDAS-D e Pedido Eletrônico de Restituição/Compensação no Portal do Simples Nacional.",
  ].join("\n");

  const prazos = [
    {
      descricao:
        "Prazo decadencial de 5 anos (60 meses) para retificar o PGDAS-D e pleitear restituição ou compensação de tributos pagos a maior no Simples Nacional.",
      prazo_quantidade: 60,
      unidade: "meses",
      data_limite: null,
      base_legal: "Código Tributário Nacional (Lei nº 5.172/1966), art. 168",
    },
    {
      descricao:
        "Apuração e vencimento mensal do DAS segregado no PGDAS-D até o dia 20 do mês subsequente à competência.",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018, art. 40",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Cadastro de Produtos / ERP e Notas Fiscais (NF-e / NFC-e / NFS-e)",
      acao: "Auditar tabela de NCMs monofásicos de PIS/COFINS, itens com CSOSN 500 (ICMS-ST) ou notas de serviço com retenção confirmada de ISS pelo tomador.",
      documentos_sugeridos: [
        "XMLs de entradas e saídas (NF-e / NFC-e / NFS-e)",
        "Relatório de faturamento mensal por NCM / CST / CSOSN",
      ],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 2,
      canal: "Portal do Simples Nacional — PGDAS-D",
      acao: "Informar separadamente no PGDAS-D as parcelas sujeitas à tributação concentrada (monofásica), substituição tributária de ICMS ou retenção de ISS nas apurações mensais correntes.",
      documentos_sugeridos: ["Memória de cálculo mensal segregada"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 3,
      canal: "Portal do Simples Nacional — Retificação PGDAS-D (60 meses)",
      acao: "Para períodos passados não prescritos (últimos 5 anos), transmitir PGDAS-D retificadores competência a competência antes de protocolar restituição.",
      documentos_sugeridos: ["Recibos PGDAS-D originais e extratos DAS quitados"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 4,
      canal: "Portal do Simples Nacional / e-CAC — Pedido Eletrônico de Restituição",
      acao: "Solicitar restituição ou compensação dos valores pagos a maior via módulo específico do Simples Nacional (não utilizar PER/DCOMP comum para tributos dentro do DAS).",
      documentos_sugeridos: ["Demonstrativo de créditos por competência e NCM"],
      url_oficial: "https://cav.receita.fazenda.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Estatuto do Simples Nacional)",
      dispositivo: "Art. 18, §§ 4º, 4º-A (inciso I) e 14",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Determina a segregação de receitas com incidência monofásica, substituição tributária de ICMS e ISS retido para exclusão da respectiva fração no DAS.",
    },
    {
      norma: "Resolução CGSN nº 140/2018",
      dispositivo: "Art. 25, art. 25-A e arts. 129-133 (segregação e restituição)",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo:
        "Regulamenta a segregação no PGDAS-D e o pedido eletrônico de restituição ou compensação de pagamentos indevidos ou a maior no Simples Nacional.",
    },
    {
      norma: "Código Tributário Nacional (Lei nº 5.172/1966)",
      dispositivo: "Art. 168 (prazo quinquenal de extinção do direito de pleitear restituição)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm",
      resumo: "Limita o pedido administrativo de restituição aos últimos 5 anos (60 meses).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    anexo,
    faixa_simples: faixaNum,
    acima_sublimite_iss_icms: acimaSublimite,
    faturamento_mensal_total: centsToFixed(fatTotalC),
    rbt12_utilizada: centsToFixed(rbt12C),
    aliquota_efetiva_sem_segregacao_pct: centsToFixed(aliqEfetivaSemC),
    aliquota_efetiva_com_segregacao_pct: centsToFixed(aliqEfetivaComC),
    reparticao_pis_cofins_pct: centsToFixed(repPisBp4),
    reparticao_icms_iss_pct: centsToFixed(repIcmsIssBp4),
    das_sem_segregacao_mensal: centsToFixed(dasSemTotalC),
    das_com_segregacao_mensal: centsToFixed(dasComTotalC),
    economia_mensal: centsToFixed(economiaMensalC),
    economia_anual: centsToFixed(economiaAnualC),
    reducao_carga_pct: centsToFixed(reducaoCargaC),
    meses_retroativos_recuperacao: mesesRet,
    recuperacao_bruta_retroativa: centsToFixed(recupBrutaC),
    honorarios_recuperacao_estimados: centsToFixed(honorariosC),
    recuperacao_liquida_estimada: centsToFixed(recupLiqC),
    parcelas,
    minuta_contador: minutaContador,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 17: Simples Nacional (incluindo Anexo IV) x Lucro Presumido
// ---------------------------------------------------------------------------
const SP_ATIVIDADE_LABELS = {
  comercio: "Comércio (Anexo I)",
  industria: "Indústria (Anexo II)",
  servicos_anexo_3: "Serviços Gerais (Anexo III)",
  servicos_anexo_4: "Serviços Anexo IV (construção, limpeza, vigilância, advocacia)",
  servicos_anexo_5_fator_r: "Serviços Intelectuais / TI / Saúde (Anexo V ou III via Fator R)",
  transporte_passageiros: "Transporte Municipal / Metropolitano de Passageiros",
};

const SP_ANEXO_NAMES = {
  anexo_1: "Anexo I",
  anexo_2: "Anexo II",
  anexo_3: "Anexo III",
  anexo_4: "Anexo IV",
  anexo_5: "Anexo V",
};

function clampPctCents(val, fallbackStr, minC, maxC) {
  const c =
    val === undefined || val === null || val === ""
      ? toCents(fallbackStr)
      : toCents(val);
  if (c < minC) return minC;
  if (c > maxC) return maxC;
  return c;
}

export function evaluateSimplesVsPresumido(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const lp = params.lucro_presumido;

  const atvRaw = String(rawInput?.atividade ?? "servicos_anexo_4");
  const atividade = Object.hasOwn(SP_ATIVIDADE_LABELS, atvRaw) ? atvRaw : "servicos_anexo_4";

  const fatMC = toCents(rawInput?.faturamento_mensal ?? "30000.00");
  if (fatMC <= 0n) {
    throw new Error("faturamento_mensal deve ser maior que zero.");
  }

  const hasCustomRbt12 =
    rawInput?.rbt12_atual !== null &&
    rawInput?.rbt12_atual !== undefined &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rbt12C = hasCustomRbt12 ? toCents(rawInput.rbt12_atual) : fatMC * 12n;
  if (rbt12C <= 0n) {
    throw new Error("rbt12_atual deve ser maior que zero.");
  }

  const folhaEmpC = normalizeNonNegCents(rawInput?.folha_mensal_empregados, "6000.00");
  const proLaboreC = normalizeNonNegCents(rawInput?.pro_labore_mensal, "3000.00");
  const folhaTotalC = folhaEmpC + proLaboreC;
  const razaoFolhaPctC = divHalfUpBigInt(folhaTotalC * 10000n, fatMC);

  const issPctC = clampPctCents(rawInput?.aliquota_iss_municipal_pct, "5.00", 200n, 500n);
  const icmsPctC = clampPctCents(rawInput?.aliquota_icms_efetiva_pct, "4.00", 0n, 2500n);
  const ratPctC = clampPctCents(rawInput?.aliquota_rat_pct, "2.00", 50n, 600n);
  const contabSnC = normalizeNonNegCents(rawInput?.custo_contabilidade_simples_mensal, "250.00");
  const contabLpC = normalizeNonNegCents(
    rawInput?.custo_contabilidade_presumido_mensal,
    "600.00",
  );

  const tetoSimplesC = toCents(sn.teto_anual_simples);
  const sublimiteC = toCents(sn.sublimite_iss_icms);
  const simplesElegivel = rbt12C <= tetoSimplesC;
  const acimaSublimite = rbt12C > sublimiteC;

  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const fatorRAtingido = folhaTotalC * 10n ** BigInt(frParts.scale) >= fatMC * frParts.intVal;

  let anexoAplicado;
  if (atividade === "comercio") {
    anexoAplicado = "anexo_1";
  } else if (atividade === "industria") {
    anexoAplicado = "anexo_2";
  } else if (atividade === "servicos_anexo_3" || atividade === "transporte_passageiros") {
    anexoAplicado = "anexo_3";
  } else if (atividade === "servicos_anexo_4") {
    anexoAplicado = "anexo_4";
  } else {
    anexoAplicado = fatorRAtingido ? "anexo_3" : "anexo_5";
  }

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexoAplicado, params);
  const dasAnualRawC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = dasAnualRawC > 0n ? dasAnualRawC : 0n;
  const aliqNominalPctC = mulScaledHalfUp(10000n, faixa.aliquota);
  const aliqEfetivaDasPctC = divHalfUpBigInt(dasAnualRbt12C * 10000n, rbt12C);
  const dasMensalC = divHalfUpBigInt(fatMC * dasAnualRbt12C, rbt12C);

  const isMercadoria = atividade === "comercio" || atividade === "industria";
  const tributoIndiretoTipo = isMercadoria ? "ICMS" : "ISS";
  const taxaIndiretaPctC = isMercadoria ? icmsPctC : issPctC;
  const tributoIndiretoForaDasC = acimaSublimite
    ? divHalfUpBigInt(fatMC * taxaIndiretaPctC, 10000n)
    : 0n;

  const cppSnC =
    anexoAplicado === "anexo_4"
      ? mulScaledHalfUp(folhaTotalC, sn.anexo_4_cpp_patronal_fora_das)
      : 0n;
  const ratSnC = anexoAplicado === "anexo_4" ? divHalfUpBigInt(folhaEmpC * ratPctC, 10000n) : 0n;

  const encargosSnC = cppSnC + ratSnC;
  const cargaSnMC = dasMensalC + tributoIndiretoForaDasC + encargosSnC;
  const cargaSnAC = cargaSnMC * 12n;
  const aliqCargaSnPctC = divHalfUpBigInt(cargaSnMC * 10000n, fatMC);
  const custoTotalSnMC = cargaSnMC + contabSnC;
  const custoTotalSnAC = custoTotalSnMC * 12n;

  const resumoSn = {
    elegivel: simplesElegivel,
    anexo_aplicado: anexoAplicado,
    faixa_simples: faixaNum,
    acima_sublimite_iss_icms: acimaSublimite,
    aliquota_nominal_pct: centsToFixed(aliqNominalPctC),
    aliquota_efetiva_das_pct: centsToFixed(aliqEfetivaDasPctC),
    das_mensal: centsToFixed(dasMensalC),
    tributo_indireto_fora_das_mensal: centsToFixed(tributoIndiretoForaDasC),
    cpp_patronal_fora_das_mensal: centsToFixed(cppSnC),
    rat_fora_das_mensal: centsToFixed(ratSnC),
    encargos_folha_mensal: centsToFixed(encargosSnC),
    carga_tributaria_mensal: centsToFixed(cargaSnMC),
    carga_tributaria_anual: centsToFixed(cargaSnAC),
    aliquota_carga_tributaria_efetiva_pct: centsToFixed(aliqCargaSnPctC),
    custo_contabilidade_mensal: centsToFixed(contabSnC),
    custo_total_mensal: centsToFixed(custoTotalSnMC),
    custo_total_anual: centsToFixed(custoTotalSnAC),
  };

  // Lucro Presumido
  let presIrpjStr;
  let presCsllStr;
  if (isMercadoria) {
    presIrpjStr = lp.presuncao_irpj_comercio;
    presCsllStr = lp.presuncao_csll_comercio;
  } else if (atividade === "transporte_passageiros") {
    presIrpjStr = lp.presuncao_irpj_transporte_passageiros;
    presCsllStr = lp.presuncao_csll_comercio;
  } else {
    presIrpjStr = lp.presuncao_irpj_servicos;
    presCsllStr = lp.presuncao_csll_servicos;
  }

  const presIrpjPctC = mulScaledHalfUp(10000n, presIrpjStr);
  const presCsllPctC = mulScaledHalfUp(10000n, presCsllStr);
  const baseIrpjC = mulScaledHalfUp(fatMC, presIrpjStr);
  const irpjBaseC = mulScaledHalfUp(baseIrpjC, lp.aliquota_irpj);
  const adicLimC = toCents(lp.adicional_irpj_limite_mensal);
  const excessoAdicC = baseIrpjC > adicLimC ? baseIrpjC - adicLimC : 0n;
  const irpjAdicC = mulScaledHalfUp(excessoAdicC, lp.adicional_irpj_aliquota);
  const baseCsllC = mulScaledHalfUp(fatMC, presCsllStr);
  const csllC = mulScaledHalfUp(baseCsllC, lp.aliquota_csll);
  const pisC = mulScaledHalfUp(fatMC, lp.aliquota_pis);
  const cofinsC = mulScaledHalfUp(fatMC, lp.aliquota_cofins);
  const tributoIndiretoLpC = divHalfUpBigInt(fatMC * taxaIndiretaPctC, 10000n);
  const tributosReceitaLpC = irpjBaseC + irpjAdicC + csllC + pisC + cofinsC + tributoIndiretoLpC;

  const cppLpC = mulScaledHalfUp(folhaTotalC, lp.cpp_patronal_folha);
  const ratLpC = divHalfUpBigInt(folhaEmpC * ratPctC, 10000n);
  const terceirosLpC = mulScaledHalfUp(folhaEmpC, lp.terceiros_sistema_s_padrao);
  const encargosLpC = cppLpC + ratLpC + terceirosLpC;
  const cargaLpMC = tributosReceitaLpC + encargosLpC;
  const cargaLpAC = cargaLpMC * 12n;
  const aliqCargaLpPctC = divHalfUpBigInt(cargaLpMC * 10000n, fatMC);
  const custoTotalLpMC = cargaLpMC + contabLpC;
  const custoTotalLpAC = custoTotalLpMC * 12n;

  const resumoLp = {
    presuncao_irpj_pct: centsToFixed(presIrpjPctC),
    presuncao_csll_pct: centsToFixed(presCsllPctC),
    base_presumida_irpj_mensal: centsToFixed(baseIrpjC),
    irpj_base_mensal: centsToFixed(irpjBaseC),
    irpj_adicional_mensal: centsToFixed(irpjAdicC),
    csll_mensal: centsToFixed(csllC),
    pis_mensal: centsToFixed(pisC),
    cofins_mensal: centsToFixed(cofinsC),
    tributo_indireto_tipo: tributoIndiretoTipo,
    tributo_indireto_mensal: centsToFixed(tributoIndiretoLpC),
    tributos_sobre_receita_mensal: centsToFixed(tributosReceitaLpC),
    cpp_patronal_mensal: centsToFixed(cppLpC),
    rat_mensal: centsToFixed(ratLpC),
    terceiros_sistema_s_mensal: centsToFixed(terceirosLpC),
    encargos_folha_mensal: centsToFixed(encargosLpC),
    carga_tributaria_mensal: centsToFixed(cargaLpMC),
    carga_tributaria_anual: centsToFixed(cargaLpAC),
    aliquota_carga_tributaria_efetiva_pct: centsToFixed(aliqCargaLpPctC),
    custo_contabilidade_mensal: centsToFixed(contabLpC),
    custo_total_mensal: centsToFixed(custoTotalLpMC),
    custo_total_anual: centsToFixed(custoTotalLpAC),
  };

  let regimeRec;
  let econMC = 0n;
  let econAC = 0n;
  let pontoEq = null;

  if (!simplesElegivel) {
    regimeRec = "lucro_presumido";
  } else {
    if (custoTotalSnMC < custoTotalLpMC) {
      regimeRec = "simples_nacional";
      econMC = custoTotalLpMC - custoTotalSnMC;
    } else if (custoTotalLpMC < custoTotalSnMC) {
      regimeRec = "lucro_presumido";
      econMC = custoTotalSnMC - custoTotalLpMC;
    } else {
      regimeRec = "empate_tecnico";
    }
    econAC = econMC * 12n;

    const baseSnC = dasMensalC + tributoIndiretoForaDasC + contabSnC;
    const baseLpC = tributosReceitaLpC + contabLpC;
    const diffBaseC = baseSnC - baseLpC;
    if (diffBaseC <= 0n) {
      pontoEq = "0.00";
    } else {
      const deltaBp4 =
        anexoAplicado === "anexo_4"
          ? parseBp4(lp.terceiros_sistema_s_padrao)
          : parseBp4(lp.cpp_patronal_folha) + parseBp4(lp.terceiros_sistema_s_padrao) + ratPctC;
      pontoEq = centsToFixed(divHalfUpBigInt(diffBaseC * 100000000n, fatMC * deltaBp4));
    }
  }

  const fmtPctBr = (pctC) => `${centsToFixed(pctC).replace(".", ",")}%`;
  const tetoLpC = toCents(lp.teto_anual_faturamento);
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): alíquotas do Simples Nacional e do Lucro Presumido refletem a legislação vigente até consolidação da transição IBS/CBS.`,
    );
  }
  if (!simplesElegivel) {
    alertas.push(
      `FORA DO TETO DO SIMPLES NACIONAL (${formatBrlFromCents(tetoSimplesC)}): a RBT12 de ${formatBrlFromCents(rbt12C)} impede a opção pelo Simples Nacional, restando o Lucro Presumido (teto de ${formatBrlFromCents(tetoLpC)}/ano) ou Lucro Real.`,
    );
  } else if (acimaSublimite) {
    alertas.push(
      `ACIMA DO SUBLIMITE ESTADUAL/MUNICIPAL (${formatBrlFromCents(sublimiteC)}): no Simples Nacional, o ${tributoIndiretoTipo} deixa de integrar o DAS e passa a ser recolhido por fora conforme a alíquota municipal/estadual.`,
    );
  }
  if (atividade === "servicos_anexo_4") {
    alertas.push(
      "ANEXO IV (EX-MEI EM CONSTRUÇÃO, LIMPEZA, VIGILÂNCIA OU ADVOCACIA): diferente dos demais anexos do Simples, a empresa no Anexo IV recolhe 20% de CPP patronal + RAT por fora do DAS (LC 123 art. 18 § 5º-C), mas permanece ISENTA dos 5,8% de Terceiros / Sistema S (LC 123 art. 13 § 3º), vantagem mantida frente ao Lucro Presumido.",
    );
  }
  if (atividade === "servicos_anexo_5_fator_r") {
    if (fatorRAtingido) {
      alertas.push(
        `FATOR R ATINGIDO (${fmtPctBr(razaoFolhaPctC)} >= 28,00%): a atividade foi enquadrada no Anexo III no Simples Nacional. Use a Ferramenta 8 (Fator R) para calibrar o pró-labore mínimo com isenção de IRRF da Lei nº 15.270/2025.`,
      );
    } else {
      alertas.push(
        `FATOR R ABAIXO DE 28% (${fmtPctBr(razaoFolhaPctC)}): sem atingir 28% de folha + pró-labore sobre o faturamento, o Simples aplica o Anexo V (mais caro). Simule o ajuste de pró-labore na Ferramenta 8 (Fator R) antes de migrar para o Lucro Presumido.`,
      );
    }
  }
  if (irpjAdicC > 0n) {
    alertas.push(
      `ADICIONAL DE 10% DE IRPJ NO PRESUMIDO: a base presumida mensal (${formatBrlFromCents(baseIrpjC)}) ultrapassou ${formatBrlFromCents(adicLimC)}, gerando adicional de ${formatBrlFromCents(irpjAdicC)}/mês (Lei nº 9.430/1996).`,
    );
  }
  if (atividade === "industria") {
    alertas.push(
      "INDÚSTRIA NO LUCRO PRESUMIDO: considere separadamente eventual IPI sobre produtos industrializados e o efeito de créditos não cumulativos se o porte exigir Lucro Real.",
    );
  }
  alertas.push(
    "JANELA ANUAL DE OPÇÃO EM JANEIRO: a mudança de regime entre Simples Nacional e Lucro Presumido deve ser formalizada até o último dia útil de janeiro e vale de forma irretratável para todo o ano-calendário (LC nº 123/2006, art. 16 § 2º).",
  );
  alertas.push(
    "REFORMA TRIBUTÁRIA 2027+ (LC 214/2025): se seus clientes forem majoritariamente PJ (B2B), avalie na Ferramenta 10 (/reforma-tributaria-me/) o impacto do crédito de IBS/CBS no Simples Híbrido vs. Lucro Presumido.",
  );
  if (["2026-10", "2027-01"].includes(params.meta.version)) {
    alertas.push(
      "FIM DO REGIME DE CAIXA NO SIMPLES NACIONAL (Res. CGSN nº 196/2026, art. 144-C): ME/EPP que adotavam Regime de Caixa em 2026 devem reconhecer os recebíveis pendentes no fechamento de dezembro/2026; a partir de 2027 vigora apenas o Regime de Competência.",
    );
  }

  const ativLabel = SP_ATIVIDADE_LABELS[atividade];
  const anexoStr = SP_ANEXO_NAMES[anexoAplicado];
  const recLabel =
    regimeRec === "simples_nacional"
      ? "Simples Nacional"
      : regimeRec === "lucro_presumido"
        ? "Lucro Presumido"
        : "Empate Técnico";
  const eqStr =
    pontoEq !== null
      ? `${fmtPctBr(toCents(pontoEq))} da folha sobre o faturamento`
      : "N/A (RBT12 acima do teto de R$ 4,8 milhões)";

  const minutaContador = [
    "ASSUNTO: Planejamento Tributário Anual - Simples Nacional vs. Lucro Presumido",
    "",
    "Ao(À) Contador(a) Responsável - [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
    "",
    `Solicito validação do regime tributário para ${ativLabel}:`,
    `- Faturamento mensal analisado: ${formatBrlFromCents(fatMC)} (RBT12: ${formatBrlFromCents(rbt12C)})`,
    `- Folha empregados: ${formatBrlFromCents(folhaEmpC)} | Pró-labore: ${formatBrlFromCents(proLaboreC)} (Razão folha/receita: ${fmtPctBr(razaoFolhaPctC)})`,
    `- Simples Nacional (${anexoStr}, faixa ${faixaNum}): DAS ${formatBrlFromCents(dasMensalC)} + CPP/RAT fora DAS ${formatBrlFromCents(encargosSnC)} + contabilidade ${formatBrlFromCents(contabSnC)} = ${formatBrlFromCents(custoTotalSnMC)}/mês (${formatBrlFromCents(custoTotalSnAC)}/ano, carga ${fmtPctBr(aliqCargaSnPctC)})`,
    `- Lucro Presumido (${tributoIndiretoTipo} ${fmtPctBr(taxaIndiretaPctC)}): tributos s/ receita ${formatBrlFromCents(tributosReceitaLpC)} + folha c/ Terceiros ${formatBrlFromCents(encargosLpC)} + contabilidade ${formatBrlFromCents(contabLpC)} = ${formatBrlFromCents(custoTotalLpMC)}/mês (${formatBrlFromCents(custoTotalLpAC)}/ano, carga ${fmtPctBr(aliqCargaLpPctC)})`,
    `- Regime indicado na simulação: ${recLabel} (economia de ${formatBrlFromCents(econMC)}/mês | ${formatBrlFromCents(econAC)}/ano)`,
    `- Ponto de equilíbrio estimado: ${eqStr}`,
    "",
    "Pedidos objetivos:",
    "1. Conferir eventual variação na alíquota de ISS municipal ou crédito real de ICMS;",
    "2. Confirmar se haverá transferência de crédito B2B ou retenções na fonte relevantes;",
    "3. Formalizar a opção definitiva até o último dia útil de janeiro, se vantajosa.",
  ].join("\n");

  const prazos = [
    {
      descricao:
        "Prazo anual para opção ou exclusão voluntária do Simples Nacional (efeitos irretratáveis no ano-calendário)",
      prazo_quantidade: 1,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006, art. 16 § 2º e Res. CGSN nº 140/2018 (até 31 de janeiro)",
    },
    {
      descricao: "Vencimento mensal do DAS (PGDAS-D) e das contribuições de folha (DCTFWeb)",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Portal do Simples Nacional / e-CAC",
      acao: "Levantar RBT12 efetiva, folhas dos últimos 12 meses e margem real antes do fim de janeiro para decidir entre Simples Nacional e Lucro Presumido.",
      documentos_sugeridos: [
        "Extrato PGDAS-D / RBT12",
        "Folha eSocial + guias DCTFWeb",
        "Alíquota exata de ISS ou regime estadual de ICMS",
      ],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
    {
      ordem: 2,
      canal: "Simulador de Fator R & Reforma Tributária (Ferramentas 8 e 10)",
      acao: "Caso esteja no Anexo V ou atenda clientes PJ (B2B), simular pró-labore ótimo de 28% e transferência de crédito IBS/CBS em 2027+ antes de alterar o regime.",
      documentos_sugeridos: [
        "Projeção de faturamento B2B vs. B2C",
        "Contrato social e CNAEs cadastrados no CNPJ",
      ],
      url_oficial: "https://vstiago.github.io/mei-br/reforma-tributaria-me/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Simples Nacional)",
      dispositivo: "Art. 13 § 3º (isenção Sistema S), art. 16 § 2º e art. 18 §§ 5º-C e 5º-J",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Fixa CPP patronal fora do DAS no Anexo IV com isenção de 5,8% de Terceiros, regra do Fator R (28%) e prazo de opção anual em janeiro.",
    },
    {
      norma: "Leis nº 9.249/1995 (arts. 15 e 20), 9.430/1996 e 9.718/1998",
      dispositivo: "Presunção 8%/12%/16%/32%, IRPJ 15% + adicional 10%, CSLL 9% e PIS/COFINS",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l9249.htm",
      resumo:
        "Define bases presumidas e alíquotas do Lucro Presumido, além do adicional de 10% de IRPJ sobre parcela mensal acima de R$ 20.000,00.",
    },
    {
      norma: "Lei nº 8.212/1991 (art. 22) e LC nº 116/2003",
      dispositivo: "CPP 20%, RAT, Terceiros (5,8%) e ISS municipal (2% a 5%)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
      resumo:
        "Estabelece encargos previdenciários patronais sobre folha no Lucro Presumido e faixa legal do ISS municipal.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    atividade,
    faturamento_mensal: centsToFixed(fatMC),
    rbt12_utilizada: centsToFixed(rbt12C),
    folha_total_mensal: centsToFixed(folhaTotalC),
    razao_folha_receita_pct: centsToFixed(razaoFolhaPctC),
    simples_nacional: resumoSn,
    lucro_presumido: resumoLp,
    regime_recomendado: regimeRec,
    economia_mensal_melhor_regime: centsToFixed(econMC),
    economia_anual_melhor_regime: centsToFixed(econAC),
    ponto_equilibrio_folha_receita_pct: pontoEq,
    minuta_contador: minutaContador,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 18: Nanoempreendedor (LC 214/2025) x MEI x ME (Virada 2027)
// ---------------------------------------------------------------------------
const NANO_ATIVIDADES = new Set(["servicos", "comercio", "motorista_entregador_app"]);
const NANO_PLANOS_INSS = new Set(["simplificado_11", "normal_20", "nenhum"]);
const NANO_ANEXOS_ME = new Set(["anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"]);
const NANO_PRIORITY = { mei: 0, nanoempreendedor_cpf: 1, me_simples: 2 };

export function evaluateNanoempreendedor(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smC = toCents(params.salario_minimo.valor);
  const tetoInssC = toCents(params.inss.teto_mensal);
  const nano = params.nanoempreendedor;
  const mei = params.mei;
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;

  const atvRaw = String(rawInput?.atividade ?? "servicos");
  const atividade = NANO_ATIVIDADES.has(atvRaw) ? atvRaw : "servicos";

  const receitaC = toCents(rawInput?.receita_bruta_anual ?? "42000.00");
  if (receitaC <= 0n) {
    throw new Error("receita_bruta_anual deve ser maior que zero.");
  }
  const despesasC = normalizeNonNegCents(rawInput?.despesas_comprovadas_anuais, "6000.00");
  const lucroOpC = receitaC > despesasC ? receitaC - despesasC : 0n;

  const precisaNfB2b = Boolean(rawInput?.precisa_emitir_nf_pj_b2b ?? false);
  const profRegOuSocio = Boolean(rawInput?.profissao_regulamentada_ou_socio_pj ?? false);

  const planoRaw = String(rawInput?.plano_inss_autonomo ?? "simplificado_11");
  const planoInss = NANO_PLANOS_INSS.has(planoRaw) ? planoRaw : "simplificado_11";

  const anexoRaw = String(rawInput?.anexo_me ?? "anexo_3");
  const anexoMe = NANO_ANEXOS_ME.has(anexoRaw) ? anexoRaw : "anexo_3";

  const contabMeMC = normalizeNonNegCents(rawInput?.custo_contabilidade_me_mensal, "250.00");
  const dependentes = clampInt(rawInput?.dependentes_irpf, 0, 0, 20);

  const limiteNanoC = toCents(nano.limite_anual_referencia);
  const limiteMeiC = toCents(mei.limite_anual_geral);

  let recConsideradaNanoC;
  let tetoBrutoEfetivoNanoC;
  if (atividade === "motorista_entregador_app") {
    recConsideradaNanoC = mulScaledHalfUp(receitaC, nano.fator_receita_app);
    const fParts = parseDecimalParts(nano.fator_receita_app);
    tetoBrutoEfetivoNanoC = divHalfUpBigInt(limiteNanoC * 10n ** BigInt(fParts.scale), fParts.intVal);
  } else {
    recConsideradaNanoC = receitaC;
    tetoBrutoEfetivoNanoC = limiteNanoC;
  }

  // 1. Nanoempreendedor / CPF Autonomo
  const motivosNano = [];
  if (recConsideradaNanoC >= limiteNanoC) {
    if (atividade === "motorista_entregador_app") {
      motivosNano.push(
        `Receita considerada de 25% (${formatBrlFromCents(recConsideradaNanoC)}) não é estritamente inferior ao teto do Nanoempreendedor (${formatBrlFromCents(limiteNanoC)}, bruto efetivo ${formatBrlFromCents(tetoBrutoEfetivoNanoC)}): exige inscrição no CNPJ Técnico IBS/CBS.`,
      );
    } else {
      motivosNano.push(
        `Receita bruta anual (${formatBrlFromCents(receitaC)}) não é estritamente inferior a ${formatBrlFromCents(limiteNanoC)} (50% do teto MEI): exige inscrição no CNPJ Técnico IBS/CBS ou abertura de MEI.`,
      );
    }
  }
  if (profRegOuSocio) {
    motivosNano.push(
      "Atividade intelectual regulamentada ou participação societária veda o enquadramento como Nanoempreendedor (LC nº 214/2025 art. 26 c/c LC 123 art. 18-A §§ 4º e 4º-B).",
    );
  }
  if (precisaNfB2b) {
    motivosNano.push(
      "Necessidade de CNPJ/NF PJ para clientes B2B incompatível com dispensa de CNPJ do Nanoempreendedor (Ato Conjunto RFB/CGIBS nº 6/2026).",
    );
  }

  let inssNanoC = 0n;
  if (planoInss === "simplificado_11") {
    inssNanoC = mulScaledHalfUp(smC, nano.inss_autonomo_aliquota_simplificada) * 12n;
  } else if (planoInss === "normal_20") {
    const lucroMC = divHalfUpBigInt(lucroOpC, 12n);
    const minSmOrLucroC = lucroMC > smC ? lucroMC : smC;
    const baseInssMC = minSmOrLucroC < tetoInssC ? minSmOrLucroC : tetoInssC;
    inssNanoC = mulScaledHalfUp(baseInssMC, nano.inss_autonomo_aliquota_normal) * 12n;
  }

  const irpfNanoC = computeAnnualIrpfCents(lucroOpC, inssNanoC, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const custoTotalNanoC = inssNanoC + irpfNanoC;
  const rendaLiqNanoC = lucroOpC - custoTotalNanoC;
  const cargaNanoPctC = divHalfUpBigInt(custoTotalNanoC * 10000n, receitaC);

  const cenNano = {
    enquadramento: "nanoempreendedor_cpf",
    titulo: "CPF Autônomo / Nanoempreendedor (LC 214/2025)",
    elegivel: motivosNano.length === 0,
    motivos_inelegibilidade: motivosNano,
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: "0.00",
    inss_anual: centsToFixed(inssNanoC),
    irpf_anual: centsToFixed(irpfNanoC),
    custo_contabilidade_anual: "0.00",
    custo_total_anual: centsToFixed(custoTotalNanoC),
    renda_liquida_anual: centsToFixed(rendaLiqNanoC),
    carga_total_pct: centsToFixed(cargaNanoPctC),
    cobertura_inss_inclusa: planoInss !== "nenhum",
    _rendaLiqC: rendaLiqNanoC,
  };

  // 2. MEI (SIMEI)
  const motivosMei = [];
  if (profRegOuSocio) {
    motivosMei.push(
      "Ocupação intelectual regulamentada ou condição de sócio/administrador em outra empresa é vedada no SIMEI (LC nº 123/2006 art. 18-A § 4º).",
    );
  }
  if (receitaC > limiteMeiC) {
    motivosMei.push(
      `Receita bruta anual (${formatBrlFromCents(receitaC)}) excede o teto do MEI na vigência (${formatBrlFromCents(limiteMeiC)}).`,
    );
  }

  const inssMeiC = mulScaledHalfUp(smC, mei.inss_aliquota_geral) * 12n;
  const tributoFixoMC = toCents(atividade === "comercio" ? mei.icms_fixo : mei.iss_fixo);
  const tributosPjMeiC = tributoFixoMC * 12n;

  let presRateStr;
  if (atividade === "comercio") {
    presRateStr = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "motorista_entregador_app") {
    presRateStr = irpfCfg.presuncao_transporte_passageiros;
  } else {
    presRateStr = irpfCfg.presuncao_servicos;
  }

  const tetoPresMeiC = mulScaledHalfUp(receitaC, presRateStr);
  const isentoMeiC = lucroOpC < tetoPresMeiC ? lucroOpC : tetoPresMeiC;
  const tribMeiC = lucroOpC > isentoMeiC ? lucroOpC - isentoMeiC : 0n;
  const irpfMeiC = computeAnnualIrpfCents(tribMeiC, 0n, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const custoTotalMeiC = tributosPjMeiC + inssMeiC + irpfMeiC;
  const rendaLiqMeiC = lucroOpC - custoTotalMeiC;
  const cargaMeiPctC = divHalfUpBigInt(custoTotalMeiC * 10000n, receitaC);

  const cenMei = {
    enquadramento: "mei",
    titulo: "MEI (Simples SIMEI)",
    elegivel: motivosMei.length === 0,
    motivos_inelegibilidade: motivosMei,
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: centsToFixed(tributosPjMeiC),
    inss_anual: centsToFixed(inssMeiC),
    irpf_anual: centsToFixed(irpfMeiC),
    custo_contabilidade_anual: "0.00",
    custo_total_anual: centsToFixed(custoTotalMeiC),
    renda_liquida_anual: centsToFixed(rendaLiqMeiC),
    carga_total_pct: centsToFixed(cargaMeiPctC),
    cobertura_inss_inclusa: true,
    _rendaLiqC: rendaLiqMeiC,
  };

  // 3. ME (Simples Nacional)
  const { faixa: faixaMe } = selectSimplesBracketIndexed(receitaC, anexoMe, params);
  const rawDasMeC = mulScaledHalfUp(receitaC, faixaMe.aliquota) - toCents(faixaMe.deducao);
  const dasAnualMeC = rawDasMeC > 0n ? rawDasMeC : 0n;
  const proLaboreMC = smC;
  const proLaboreAC = proLaboreMC * 12n;
  const inssMeC = mulScaledHalfUp(proLaboreMC, sn.inss_pro_labore_aliquota) * 12n;
  const cppMeC =
    anexoMe === "anexo_4"
      ? mulScaledHalfUp(proLaboreMC, sn.anexo_4_cpp_patronal_fora_das) * 12n
      : 0n;
  const tributosPjMeC = dasAnualMeC + cppMeC;
  const irpfMeC = computeAnnualIrpfCents(proLaboreAC, inssMeC, dependentes, 0n, irpfCfg).impostoDevidoCents;
  const contabMeC = contabMeMC * 12n;
  const custoTotalMeC = tributosPjMeC + inssMeC + irpfMeC + contabMeC;
  const rendaLiqMeC = lucroOpC - custoTotalMeC;
  const cargaMePctC = divHalfUpBigInt(custoTotalMeC * 10000n, receitaC);

  const cenMe = {
    enquadramento: "me_simples",
    titulo: "ME (Simples Nacional)",
    elegivel: true,
    motivos_inelegibilidade: [],
    receita_bruta_anual: centsToFixed(receitaC),
    despesas_anuais: centsToFixed(despesasC),
    tributos_pj_anual: centsToFixed(tributosPjMeC),
    inss_anual: centsToFixed(inssMeC),
    irpf_anual: centsToFixed(irpfMeC),
    custo_contabilidade_anual: centsToFixed(contabMeC),
    custo_total_anual: centsToFixed(custoTotalMeC),
    renda_liquida_anual: centsToFixed(rendaLiqMeC),
    carga_total_pct: centsToFixed(cargaMePctC),
    cobertura_inss_inclusa: true,
    _rendaLiqC: rendaLiqMeC,
  };

  const cenariosInternos = [cenNano, cenMei, cenMe];
  const elegiveis = cenariosInternos.filter((c) => c.elegivel);
  const orderedElig = [...elegiveis].sort(
    (a, b) => NANO_PRIORITY[a.enquadramento] - NANO_PRIORITY[b.enquadramento],
  );
  let best = orderedElig[0];
  for (let i = 1; i < orderedElig.length; i += 1) {
    if (orderedElig[i]._rendaLiqC > best._rendaLiqC) {
      best = orderedElig[i];
    }
  }

  let hasOther = false;
  let maxOtherC = 0n;
  for (const c of elegiveis) {
    if (c.enquadramento === best.enquadramento) continue;
    if (!hasOther || c._rendaLiqC > maxOtherC) {
      hasOther = true;
      maxOtherC = c._rendaLiqC;
    }
  }
  const economiaVsAltC = hasOther && best._rendaLiqC > maxOtherC ? best._rendaLiqC - maxOtherC : 0n;

  const cenariosDto = cenariosInternos.map(({ _rendaLiqC: _, ...dto }) => dto);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisória (${params.meta.version}): projeta teto MEI de ${formatBrlFromCents(limiteMeiC)}/ano (LC nº 238/2026) e limite do Nanoempreendedor em 50% (${formatBrlFromCents(limiteNanoC)}/ano) frente à base vigente de R$ 40.500,00 sobre R$ 81 mil.`,
    );
  }
  if (!nano.vigente) {
    alertas.push(
      "TRANSICÃO IBS/CBS INICIA EM 2027: em 2026 ainda não há cobrança efetiva de IBS/CBS para PF, mas o Ato Conjunto RFB/CGIBS nº 6/2026 já dispensa o Nanoempreendedor do CNPJ Técnico IBS/CBS até 31/12/2028.",
    );
  }
  if (atividade === "motorista_entregador_app") {
    alertas.push(
      `REGRA DOS 25% PARA MOTORISTA/ENTREGADOR DE APP (LC 214 art. 26 § 10): para o teto do Nanoempreendedor conta apenas 25% do valor bruto (elevando o teto bruto efetivo para ${formatBrlFromCents(tetoBrutoEfetivoNanoC)}/ano). ATENÇÃO: esse fator de 25% NÃO se aplica ao IRPF/Carnê-Leão, onde transporte de passageiros/carga possui presunção própria (Lei nº 7.713/1988 art. 9º) ou livro-caixa de despesas.`,
    );
  }
  if (planoInss === "nenhum") {
    alertas.push(
      "NANOEMPREENDEDOR SEM COBERTURA DO INSS: ao contrário do MEI (que recolhe 5% no DAS e garante aposentadoria por idade, incapacidade e salário-maternidade), atuar apenas como Nanoempreendedor no CPF sem guia GPS própria deixa você descoberto no INSS.",
    );
  }
  if (recConsideradaNanoC === limiteNanoC) {
    alertas.push(
      `REGRA ESTRITA (< 50%): a receita considerada (${formatBrlFromCents(recConsideradaNanoC)}) é exatamente igual ao limite (${formatBrlFromCents(limiteNanoC)}). A lei exige receita ESTRITAMENTE INFERIOR ao teto - atingindo o valor exato, perde-se o enquadramento como Nanoempreendedor.`,
    );
  }
  if (precisaNfB2b) {
    alertas.push(
      "EXIGÊNCIA B2B DE CNPJ / NOTA FISCAL: clientes Pessoa Jurídica geralmente exigem NFS-e ou NF-e vinculada a CNPJ ativo; nesse caso o MEI ou a ME supera a atuação no CPF.",
    );
  }
  alertas.push(
    "OBRIGAÇÕES DE PESSOA FÍSICA NO CPF: a isenção de IBS/CBS do Nanoempreendedor não afasta o Carnê-Leão/DIRPF (Lei nº 15.270/2025 isenta até R$ 5.000/mês), eventual Receita Saúde para profissionais liberais e a verificação de ISS autônomo na prefeitura.",
  );

  const prazos = [
    {
      descricao:
        "Dispensa temporária de inscrição no CNPJ Técnico e emissão de documentos fiscais do IBS/CBS para o Nanoempreendedor",
      prazo_quantidade: 2028,
      unidade: "anos",
      data_limite: null,
      base_legal: "Ato Conjunto RFB/CGIBS nº 6/2026 (efeitos até 31/12/2028)",
    },
    {
      descricao: "Entrega anual da DASN-SIMEI (MEI) e DIRPF (CPF) quando obrigado",
      prazo_quantidade: 5,
      unidade: "meses",
      data_limite: null,
      base_legal: "Resolução CGSN nº 140/2018 art. 109 e IN RFB nº 2.312/2026 (até 31/05)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Calculadora / Meu Imposto de Renda & Portal do Empreendedor (.gov.br)",
      acao: "Monitorar receita bruta mensal no CPF (incluindo todas as plataformas digitais) para verificar se permanece estritamente abaixo de 50% do teto MEI ou se compensa formalizar MEI gratuito com INSS de 5% e CNPJ.",
      documentos_sugeridos: [
        "Informes anuais ou extratos de plataformas digitais",
        "Comprovantes de despesas dedutíveis no livro-caixa PF",
        "Recibos de clientes PJ / PF",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
    },
    {
      ordem: 2,
      canal: "Meu INSS / Guia da Previdência Social (GPS 1163 ou 1007)",
      acao: "Se optar por atuar como autônomo/Nanoempreendedor sem MEI, manter recolhimento mensal via GPS (código 1163 de 11% ou 1007 de 20%) para não perder qualidade de segurado.",
      documentos_sugeridos: ["Comprovantes mensais de pagamento da GPS ou DAS-MEI"],
      url_oficial: "https://meu.inss.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 214/2025 e Ato Conjunto RFB/CGIBS nº 6/2026",
      dispositivo: "Art. 26, IV, §§ 1º e 10 e dispensa de CNPJ Técnico até 31/12/2028",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
      resumo:
        "Define o Nanoempreendedor (receita bruta inferior a 50% do teto MEI, sem adesão ao SIMEI e considerando 25% em apps de transporte/entrega) como não contribuinte de IBS e CBS.",
    },
    {
      norma: "Lei Complementar nº 123/2006 (art. 18-A) e Lei nº 15.270/2025",
      dispositivo: "Enquadramento SIMEI (5% INSS) e tabela anual IRPF (isenção R$ 60 mil)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Regula limites/impedimentos do MEI e aplica redução de IRPF até R$ 60 mil anuais (transição até R$ 88,2 mil) na comparação CPF vs. PJ.",
    },
    {
      norma: "Lei nº 8.212/1991 (art. 21)",
      dispositivo: "Contribuinte individual (20% padrão / 11% plano simplificado s/ 1 SM)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
      resumo:
        "Estabelece alíquotas previdenciárias do autônomo no CPF em contraste com a alíquota reduzida de 5% do MEI no DAS.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    atividade,
    nanoempreendedor_vigente_na_data: Boolean(nano.vigente),
    limite_nanoempreendedor_anual: centsToFixed(limiteNanoC),
    teto_bruto_efetivo_nano_anual: centsToFixed(tetoBrutoEfetivoNanoC),
    receita_considerada_nano_anual: centsToFixed(recConsideradaNanoC),
    limite_mei_anual: centsToFixed(limiteMeiC),
    cenarios: cenariosDto,
    enquadramento_recomendado: best.enquadramento,
    renda_liquida_recomendada_anual: best.renda_liquida_anual,
    economia_anual_vs_melhor_alternativa_elegivel: centsToFixed(economiaVsAltC),
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 19: Planejador de Retirada de Socios ME & Decisor EI vs. SLU vs. LTDA
// ---------------------------------------------------------------------------
function computeQuotasBp(n, principalPctRaw) {
  if (n === 1) return [10000n];
  const hasP1 =
    principalPctRaw !== undefined &&
    principalPctRaw !== null &&
    String(principalPctRaw).trim() !== "";
  if (hasP1) {
    const rawBp = toCents(principalPctRaw);
    if (rawBp > 0n && rawBp < 10000n) {
      const maxP1 = BigInt(10000 - (n - 1));
      const clampedRaw = rawBp < 1n ? 1n : rawBp;
      const p1Bp = clampedRaw < maxP1 ? clampedRaw : maxP1;
      const rest = 10000n - p1Bp;
      const nRest = BigInt(n - 1);
      const q = rest / nRest;
      const rem = rest - q * nRest;
      const res = [p1Bp, q + rem];
      for (let i = 0; i < n - 2; i += 1) {
        res.push(q);
      }
      return res;
    }
  }
  const nBig = BigInt(n);
  const q = 10000n / nBig;
  const rem = 10000n - q * nBig;
  const res = [q + rem];
  for (let i = 0; i < n - 1; i += 1) {
    res.push(q);
  }
  return res;
}

function selectAnexoRetirada(atividade, fatorRAtingido) {
  if (atividade === "comercio") return "anexo_1";
  if (atividade === "industria") return "anexo_2";
  if (atividade === "servicos_anexo_3" || atividade === "transporte_passageiros") return "anexo_3";
  if (atividade === "servicos_anexo_4") return "anexo_4";
  return fatorRAtingido ? "anexo_3" : "anexo_5";
}

export function evaluateRetiradaSociosMe(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const sn = params.simples_nacional;
  const irpfCfg = params.irpf;
  const divCfg = params.dividendos_me;
  const smC = toCents(params.salario_minimo.valor);
  const tetoInssC = toCents(params.inss.teto_mensal);

  const atividade = String(rawInput?.atividade ?? "servicos_anexo_3");
  const rawFatC = toCents(rawInput?.faturamento_mensal ?? "35000.00");
  const fatMC = rawFatC > 0n ? rawFatC : 1n;

  const hasRbt12 =
    rawInput?.rbt12_atual !== undefined &&
    rawInput?.rbt12_atual !== null &&
    String(rawInput.rbt12_atual).trim() !== "";
  const rawRbt12C = hasRbt12 ? toCents(rawInput.rbt12_atual) : fatMC * 12n;
  const rbt12C = rawRbt12C > 0n ? rawRbt12C : fatMC * 12n;

  const despMC = normalizeNonNegCents(rawInput?.despesas_operacionais_mensais, "5000.00");
  const folhaEmpMC = normalizeNonNegCents(rawInput?.folha_mensal_empregados, "0.00");
  const nSocios = clampInt(rawInput?.quantidade_socios, 1, 1, 10);

  const minPlSmC = smC * BigInt(nSocios);
  const fatorRAplicavel = atividade === "servicos_anexo_5_fator_r";
  let proLaboreRecC;
  if (fatorRAplicavel) {
    const folhaAlvo28C = ceilMulRateCents(fatMC, sn.fator_r_minimo);
    const gapFolhaC = folhaAlvo28C > folhaEmpMC ? folhaAlvo28C - folhaEmpMC : 0n;
    proLaboreRecC = minPlSmC > gapFolhaC ? minPlSmC : gapFolhaC;
  } else {
    proLaboreRecC = minPlSmC;
  }

  const hasPlManual =
    rawInput?.pro_labore_total_mensal !== undefined &&
    rawInput?.pro_labore_total_mensal !== null &&
    String(rawInput.pro_labore_total_mensal).trim() !== "";
  const proLaboreTotalC = hasPlManual
    ? normalizeNonNegCents(rawInput.pro_labore_total_mensal, "0.00")
    : proLaboreRecC;

  const folhaTotalC = folhaEmpMC + proLaboreTotalC;
  const frParts = parseDecimalParts(sn.fator_r_minimo);
  const fatorRAtingido =
    folhaTotalC * 10n ** BigInt(frParts.scale) >= fatMC * frParts.intVal;
  const anexoAplicado = selectAnexoRetirada(atividade, fatorRAtingido);

  const { faixaNum, faixa } = selectSimplesBracketIndexed(rbt12C, anexoAplicado, params);
  const rawDasAnualC = mulScaledHalfUp(rbt12C, faixa.aliquota) - toCents(faixa.deducao);
  const dasAnualRbt12C = rawDasAnualC > 0n ? rawDasAnualC : 0n;
  const dasMensalC = divHalfUpBigInt(fatMC * dasAnualRbt12C, rbt12C);

  const cppAnexo4MC =
    anexoAplicado === "anexo_4"
      ? mulScaledHalfUp(folhaTotalC, sn.anexo_4_cpp_patronal_fora_das)
      : 0n;

  const rawLucroContabC =
    fatMC - despMC - folhaEmpMC - proLaboreTotalC - dasMensalC - cppAnexo4MC;
  const lucroContabilMC = rawLucroContabC > 0n ? rawLucroContabC : 0n;

  let presRateStr;
  if (atividade === "comercio" || atividade === "industria") {
    presRateStr = irpfCfg.presuncao_comercio_industria_carga;
  } else if (atividade === "transporte_passageiros") {
    presRateStr = irpfCfg.presuncao_transporte_passageiros;
  } else {
    presRateStr = irpfCfg.presuncao_servicos;
  }

  const tetoSemContabC = mulScaledHalfUp(fatMC, presRateStr);
  const isentoSemContabTotalC =
    lucroContabilMC < tetoSemContabC ? lucroContabilMC : tetoSemContabC;
  const tribSemContabTotalC =
    lucroContabilMC > isentoSemContabTotalC ? lucroContabilMC - isentoSemContabTotalC : 0n;

  const possuiEscrit =
    rawInput?.possui_escrituracao_contabil !== undefined
      ? Boolean(rawInput.possui_escrituracao_contabil)
      : true;
  const isentoTotalC = possuiEscrit ? lucroContabilMC : isentoSemContabTotalC;
  const tribTotalC = possuiEscrit ? 0n : tribSemContabTotalC;

  const periodicidade = String(rawInput?.periodicidade_distribuicao ?? "mensal");
  const cadenceMap = {
    mensal: [1n, 12n, "Mensal (12x/ano)"],
    trimestral: [3n, 4n, "Trimestral (4x/ano)"],
    semestral: [6n, 2n, "Semestral (2x/ano)"],
    anual_unica: [12n, 1n, "Parcela unica anual (1x/ano)"],
  };
  const [mesesEvento, eventosAno, labelCadence] =
    cadenceMap[periodicidade] || cadenceMap.mensal;

  const quotasBp = computeQuotasBp(nSocios, rawInput?.participacao_socio_principal_pct);
  const dependentesPrincipal = clampInt(rawInput?.dependentes_socio_principal, 0, 0, 20);
  const outrasPfPrincipalC = normalizeNonNegCents(
    rawInput?.outras_rendas_pf_anuais_socio_principal,
    "0.00",
  );
  const lim50kC = toCents(divCfg.limite_mensal_isento_por_pj);
  const lim600kC = toCents(divCfg.irpfm_limite_anual_renda_total);
  const degrauTotal = Boolean(divCfg.incide_sobre_total_efeito_degrau);

  const socios = [];
  let econEscritAnualC = 0n;
  let irrfDivTotalEscC = 0n;
  let irrfDivTotalOtimoC = 0n;
  let econCalTotalC = 0n;
  let qualquerTrava50k = false;
  let qualquerIrpfm600k = false;

  for (let i = 0; i < quotasBp.length; i += 1) {
    const idx = i + 1;
    const bp = quotasBp[i];
    const plMC = divHalfUpBigInt(proLaboreTotalC * bp, 10000n);
    const baseInssC = plMC < tetoInssC ? plMC : tetoInssC;
    const inssMC = mulScaledHalfUp(baseInssC, sn.inss_pro_labore_aliquota);
    const lucroIsentoMC = divHalfUpBigInt(isentoTotalC * bp, 10000n);
    const lucroTribMC = divHalfUpBigInt(tribTotalC * bp, 10000n);

    const deps = idx === 1 ? dependentesPrincipal : 0;
    const irrfPlMC = computeMonthlyIrrfCents(
      plMC + lucroTribMC,
      inssMC,
      deps,
      irpfCfg,
    ).irrfDevidoCents;

    const irrfComCC = computeMonthlyIrrfCents(plMC, inssMC, deps, irpfCfg).irrfDevidoCents;
    const tribSemCMC = divHalfUpBigInt(tribSemContabTotalC * bp, 10000n);
    const irrfSemCC = computeMonthlyIrrfCents(
      plMC + tribSemCMC,
      inssMC,
      deps,
      irpfCfg,
    ).irrfDevidoCents;
    const diffEscritMC = irrfSemCC > irrfComCC ? irrfSemCC - irrfComCC : 0n;
    econEscritAnualC += diffEscritMC * 12n;

    const parcelaEventoC = lucroIsentoMC * mesesEvento;
    const aciona50k = parcelaEventoC > lim50kC;
    let irrfDivEscAnualC = 0n;
    if (aciona50k) {
      const baseDegrauC = degrauTotal ? parcelaEventoC : parcelaEventoC - lim50kC;
      irrfDivEscAnualC =
        mulScaledHalfUp(baseDegrauC, divCfg.irrf_aliquota_excesso) * eventosAno;
    }

    const aciona50kMensal = lucroIsentoMC > lim50kC;
    let irrfDivOtimoAnualC = 0n;
    if (aciona50kMensal) {
      const baseMensalDegrauC = degrauTotal ? lucroIsentoMC : lucroIsentoMC - lim50kC;
      irrfDivOtimoAnualC =
        mulScaledHalfUp(baseMensalDegrauC, divCfg.irrf_aliquota_excesso) * 12n;
    }

    const econCalC =
      irrfDivEscAnualC > irrfDivOtimoAnualC ? irrfDivEscAnualC - irrfDivOtimoAnualC : 0n;
    const outrasPfC = idx === 1 ? outrasPfPrincipalC : 0n;
    const rendaTotalAC = (plMC + lucroIsentoMC + lucroTribMC) * 12n + outrasPfC;
    const acionaIrpfm = rendaTotalAC > lim600kC;
    const liquidoAC =
      (plMC + lucroIsentoMC + lucroTribMC - inssMC - irrfPlMC) * 12n - irrfDivEscAnualC;

    irrfDivTotalEscC += irrfDivEscAnualC;
    irrfDivTotalOtimoC += irrfDivOtimoAnualC;
    econCalTotalC += econCalC;
    if (aciona50k) qualquerTrava50k = true;
    if (acionaIrpfm) qualquerIrpfm600k = true;

    socios.push({
      indice_socio: idx,
      participacao_pct: centsToFixed(bp),
      pro_labore_mensal: centsToFixed(plMC),
      inss_mensal: centsToFixed(inssMC),
      irrf_pro_labore_mensal: centsToFixed(irrfPlMC),
      lucro_isento_mensal: centsToFixed(lucroIsentoMC),
      lucro_tributavel_sem_contab_mensal: centsToFixed(lucroTribMC),
      parcela_distribuicao_evento: centsToFixed(parcelaEventoC),
      irrf_dividendos_anual_escolhida: centsToFixed(irrfDivEscAnualC),
      irrf_dividendos_anual_otimo_mensal: centsToFixed(irrfDivOtimoAnualC),
      economia_anual_calendario: centsToFixed(econCalC),
      renda_total_anual_irpfm: centsToFixed(rendaTotalAC),
      aciona_trava_50k_mes: aciona50k,
      aciona_alerta_irpfm_600k: acionaIrpfm,
      liquido_anual_socio: centsToFixed(liquidoAC),
    });
  }

  const natRec = nSocios === 1 ? "slu" : "ltda";
  const matriz = [
    {
      codigo: "ei",
      nome: "Empresario Individual (EI)",
      elegivel: nSocios === 1,
      recomendada: false,
      protecao_patrimonial:
        "Nenhuma (responsabilidade ilimitada: patrimonio pessoal responde por dividas)",
      capital_minimo_legal: "Sem minimo legal",
      exige_socio: false,
      observacao_migracao_mei:
        "Evite permanecer em EI por padrao ao desenquadrar do MEI: ha confusao patrimonial " +
        "sem protecao ao patrimônio privado.",
    },
    {
      codigo: "slu",
      nome: "Sociedade Limitada Unipessoal (SLU)",
      elegivel: nSocios === 1,
      recomendada: nSocios === 1,
      protecao_patrimonial:
        "Limitada ao capital social integralizado (Codigo Civil art. 1.052 paragrafos 1 e 2)",
      capital_minimo_legal: "Sem minimo legal (dispensa 100 SM da extinta EIRELI)",
      exige_socio: false,
      observacao_migracao_mei:
        "Opcao ideal para titular individual migrando do MEI via Redesim/Junta Comercial " +
        "sem precisar de socio figurante.",
    },
    {
      codigo: "ltda",
      nome: "Sociedade Empresaria Limitada (LTDA)",
      elegivel: nSocios >= 2,
      recomendada: nSocios >= 2,
      protecao_patrimonial:
        "Limitada ao capital social integralizado entre os socios (CC art. 1.052)",
      capital_minimo_legal: "Sem minimo legal (cotas conforme contrato social)",
      exige_socio: true,
      observacao_migracao_mei:
        "Obrigatoria quando houver 2 ou mais socios dividindo capital e retiradas.",
    },
  ];

  const migrandoDoMei = Boolean(rawInput?.migrando_do_mei ?? false);
  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): faixas de IRPF, teto INSS e trava de ` +
        "dividendos (Lei 15.270/2025) seguem os parametros normativos provisorios.",
    );
  }
  if (proLaboreTotalC < minPlSmC) {
    alertas.push(
      `PRO-LABORE ABAIXO DE 1 SALARIO MINIMO/SOCIO (${formatBrlFromCents(minPlSmC)}): para socio ` +
        "administrador com retirada remunerada, a RFB (COSIT 120/2016) exige pro-labore " +
        "minimo tributado ao INSS (11%) sob risco de descaracterizacao da isencao dos lucros.",
    );
  }
  if (qualquerTrava50k) {
    alertas.push(
      `ARMADILHA DA TRAVA R$ 50 MIL/MES (LEI 15.270/2025): com periodicidade ` +
        `'${labelCadence}', ao menos um socio recebe mais de ` +
        `${formatBrlFromCents(lim50kC)} em um unico mes pela mesma PJ, ` +
        `acionando IRRF de 10% sobre O TOTAL da parcela no mes ` +
        `(${formatBrlFromCents(irrfDivTotalEscC)}/ano). Distribuir mensalmente economiza ` +
        `${formatBrlFromCents(econCalTotalC)}/ano em IRRF na fonte!`,
    );
  }
  if (qualquerIrpfm600k) {
    alertas.push(
      `ALERTA IRPFM (> ${formatBrlFromCents(lim600kC)}/ano): a soma de ` +
        "pro-labore, lucros e outras rendas de ao menos um socio ultrapassa o piso anual do " +
        "imposto minimo da Lei 15.270/2025 (apuracao na DIRPF, respeitado o limite global " +
        "conjugado PJ+PF).",
    );
  }
  if (!possuiEscrit && tribTotalC > 0n) {
    alertas.push(
      `SEM CONTABILIDADE FORMAL (LC 123 art. 14): apenas ${formatBrlFromCents(tetoSemContabC)}/mes ` +
        `sai isento por presuncao; ${formatBrlFromCents(tribTotalC)}/mes torna-se tributavel no IRPF. ` +
        `Manter DRE/Balanco economizaria ${formatBrlFromCents(econEscritAnualC)}/ano em IRRF.`,
    );
  }
  if (migrandoDoMei || nSocios === 1) {
    alertas.push(
      "ARMADILHA NA MIGRACAO MEI -> ME: o portal muitas vezes transforma o CNPJ em EI " +
        "(Empresario Individual) automaticamente. Para proteger bens pessoais, formalize a " +
        "transformacao para SLU (Sociedade Limitada Unipessoal) na Junta Comercial/Redesim.",
    );
  }

  const anexoLabels = {
    anexo_1: "Anexo I",
    anexo_2: "Anexo II",
    anexo_3: "Anexo III",
    anexo_4: "Anexo IV",
    anexo_5: "Anexo V",
  };
  const anexoLbl = anexoLabels[anexoAplicado];
  const minutaLines = [
    "MINUTA PARA O CONTADOR - PLANEJAMENTO DE RETIRADAS ME & NATUREZA JURIDICA (ZERO-PII)",
    `- Enquadramento Simples: ${anexoLbl} (Faixa ${faixaNum}) | Fator R aplicavel: ` +
      `${fatorRAplicavel ? "Sim" : "Nao"} | Fator R >= 28%: ${fatorRAtingido ? "Sim" : "Nao"}`,
    `- Pro-labore total sugerido/aplicado: ${formatBrlFromCents(proLaboreTotalC)}/mes ` +
      `(recomendado minimo: ${formatBrlFromCents(proLaboreRecC)}/mes) | Socios: ${nSocios}`,
    `- DAS estimado: ${formatBrlFromCents(dasMensalC)}/mes | Lucro contabil disponivel: ` +
      `${formatBrlFromCents(lucroContabilMC)}/mes`,
    `- Escrituracao contabil (DRE/Balanco): ${possuiEscrit ? "Sim" : "Nao"} ` +
      `| Isento distribuido: ${formatBrlFromCents(isentoTotalC)}/mes | Excedente tributavel: ` +
      `${formatBrlFromCents(tribTotalC)}/mes`,
    `- Calendario simulado: ${labelCadence} | IRRF dividendos (> R$ 50k/mes): ` +
      `${formatBrlFromCents(irrfDivTotalEscC)}/ano (mensal otimizado: ` +
      `${formatBrlFromCents(irrfDivTotalOtimoC)}/ano)`,
    `- Tipo societario recomendado: ${natRec.toUpperCase()} (evitar EI por protecao patrimonial).`,
  ];
  const minuta = minutaLines.join("\n");

  const prazos = [
    {
      descricao: "Recolhimento DARF IRRF 10% se ultrapassar R$ 50 mil/mes em lucros",
      prazo_quantidade: 20,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Lei nº 15.270/2025 (vencimento padrao ate o dia 20 do mes subsequente)",
    },
    {
      descricao: "Fechamento de Balanco Patrimonial / DRE para isencao integral de lucros",
      prazo_quantidade: 12,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 14 par. 2 e Codigo Civil art. 1.078",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Contabilidade / eSocial / DCTFWeb",
      acao:
        "Transmitir pro-labore mensal via eSocial ate o dia 15 do mes seguinte para gerar " +
        "INSS (11%) e compor a folha dos ultimos 12 meses (Fator R) sem falhas.",
      documentos_sugeridos: [
        "Definicao mensal do pro-labore por socio conforme contrato social",
        "Extratos bancarios conciliados para escrituracao contabil mensal",
      ],
      url_oficial: "https://www.gov.br/esocial/pt-br",
    },
    {
      ordem: 2,
      canal: "Redesim / Junta Comercial Estadual (.gov.br)",
      acao:
        "Na migracao de MEI ou abertura de ME, selecionar Natureza Juridica SLU (1 socio) " +
        "ou LTDA (2+ socios) para garantir separacao entre patrimonio pessoal e da PJ.",
      documentos_sugeridos: [
        "Ato constitutivo de SLU ou Contrato Social LTDA via DBE Redesim",
      ],
      url_oficial: "https://www.gov.br/empresas-e-negocios/pt-br/redesim",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006",
      dispositivo: "Art. 14 (distribuicao de lucros isenta ate presuncao ou total com contabilidade)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Limita isencao de lucros na ME ao percentual de presuncao menos impostos devidos, " +
        "liberando 100% do lucro real apurado quando houver escrituracao contabil regular.",
    },
    {
      norma: "Lei nº 15.270/2025",
      dispositivo: "Reducao IRRF R$ 5 mil/mes e retencao de 10% em dividendos > R$ 50 mil/mes",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15270.htm",
      resumo:
        "Tributa na fonte em 10% o total de lucros e dividendos pagos acima de R$ 50.000,00 " +
        "no mesmo mes pela mesma PJ ao mesmo socio PF, alem do piso anual de IRPFM.",
    },
    {
      norma: "Codigo Civil (Lei nº 10.406/2002) alterada pela Lei nº 13.874/2019",
      dispositivo: "Art. 1.052 paragrafos 1 e 2 (Sociedade Limitada Unipessoal - SLU)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm",
      resumo:
        "Permite constituir sociedade limitada com apenas 1 socio sem capital minimo, " +
        "protegendo o patrimonio particular frente ao Empresario Individual (EI).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    anexo_aplicado: anexoAplicado,
    faixa_simples: faixaNum,
    fator_r_aplicavel: fatorRAplicavel,
    fator_r_atingido: fatorRAtingido,
    pro_labore_minimo_recomendado_total_mensal: centsToFixed(proLaboreRecC),
    pro_labore_aplicado_total_mensal: centsToFixed(proLaboreTotalC),
    das_mensal: centsToFixed(dasMensalC),
    cpp_anexo4_fora_das_mensal: centsToFixed(cppAnexo4MC),
    lucro_contabil_mensal: centsToFixed(lucroContabilMC),
    teto_lucro_isento_sem_contab_mensal: centsToFixed(tetoSemContabC),
    lucro_isento_total_mensal: centsToFixed(isentoTotalC),
    lucro_excedente_tributavel_mensal: centsToFixed(tribTotalC),
    economia_anual_escrituracao_contabil: centsToFixed(econEscritAnualC),
    irrf_dividendos_anual_total_escolhida: centsToFixed(irrfDivTotalEscC),
    irrf_dividendos_anual_total_otimo_mensal: centsToFixed(irrfDivTotalOtimoC),
    economia_anual_calendario_total: centsToFixed(econCalTotalC),
    qualquer_socio_aciona_trava_50k: qualquerTrava50k,
    qualquer_socio_aciona_irpfm_600k: qualquerIrpfm600k,
    socios,
    natureza_juridica_recomendada: natRec,
    matriz_natureza_juridica: matriz,
    minuta_contador: minuta,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 20: Parcelamento de Dividas MEI/ME (PGFN vs. Ordinario 60x) & Exclusao
// ---------------------------------------------------------------------------
export function evaluateParcelamentoDividas(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const pcfg = params.parcelamento;
  const smC = toCents(params.salario_minimo.valor);

  const porteRaw = String(rawInput?.porte ?? "me");
  const porte = porteRaw === "mei" ? "mei" : "me";
  const rawPrincipalC = toCents(rawInput?.valor_principal_das ?? "18000.00");
  const principalC = rawPrincipalC > 0n ? rawPrincipalC : 1n;
  const diasAtraso = clampInt(rawInput?.dias_atraso, 180, 1, 1825);

  const diariaParts = parseDecimalParts(pcfg.multa_mora_diaria_pct);
  const maxParts = parseDecimalParts(pcfg.multa_mora_max_pct);
  const maxScale = diariaParts.scale > maxParts.scale ? diariaParts.scale : maxParts.scale;
  const diariaScaled =
    diariaParts.intVal * 10n ** BigInt(maxScale - diariaParts.scale) * BigInt(diasAtraso);
  const maxScaled = maxParts.intVal * 10n ** BigInt(maxScale - maxParts.scale);
  const multaRateScaled = diariaScaled < maxScaled ? diariaScaled : maxScaled;
  const multaDenom = 10n ** BigInt(maxScale);
  const multaMoraPctC = divHalfUpBigInt(multaRateScaled * 10000n, multaDenom);
  const multaMoraValorC = divHalfUpBigInt(principalC * multaRateScaled, multaDenom);

  const hasCustomSelic =
    rawInput?.selic_anual_pct !== undefined &&
    rawInput?.selic_anual_pct !== null &&
    String(rawInput.selic_anual_pct).trim() !== "";
  const selicAnualC = hasCustomSelic
    ? normalizeNonNegCents(rawInput.selic_anual_pct, pcfg.selic_anual_mora_pct)
    : toCents(pcfg.selic_anual_mora_pct);
  const jurosSelicPctC = divHalfUpBigInt(selicAnualC * BigInt(diasAtraso), 360n) + 100n;
  const jurosSelicValorC = divHalfUpBigInt(principalC * jurosSelicPctC, 10000n);

  const subtotalRfbC = principalC + multaMoraValorC + jurosSelicValorC;
  const encargoLegalPgfnSimC = divHalfUpBigInt(subtotalRfbC * 20n, 100n);
  const inscritoPgfn = Boolean(rawInput?.inscrito_divida_ativa_pgfn ?? false);
  const encargoLegalPgfnC = inscritoPgfn ? encargoLegalPgfnSimC : 0n;
  const dividaConsolidadaC = subtotalRfbC + encargoLegalPgfnC;
  const dividaPgfnBaseC = subtotalRfbC + encargoLegalPgfnSimC;
  const acrescimosPgfnC = dividaPgfnBaseC > principalC ? dividaPgfnBaseC - principalC : 0n;

  const parcelaMinC = toCents(porte === "mei" ? pcfg.parcela_minima_mei : pcfg.parcela_minima_me);
  const limitePvC = BigInt(pcfg.pgfn_pequeno_valor_limite_sm) * smC;

  // 1. A Vista
  const modAVista = {
    codigo: "a_vista",
    nome: "Quitacao Integral A Vista (DARF/DAS)",
    elegivel: true,
    disponivel_imediatamente: true,
    observacao_elegibilidade: "Disponivel na hora no PGMEI/PGDAS-D ou portal Regularize.",
    divida_base_calculo: centsToFixed(dividaConsolidadaC),
    desconto_estimado: "0.00",
    valor_final_estimado: centsToFixed(dividaConsolidadaC),
    entrada_valor: centsToFixed(dividaConsolidadaC),
    numero_parcelas: 1,
    valor_parcela_inicial: centsToFixed(dividaConsolidadaC),
    economia_vs_consolidado: "0.00",
  };

  // 2. Ordinario Simples
  const ordElegivel = !inscritoPgfn;
  const ordRawQ = Number(dividaConsolidadaC / parcelaMinC);
  const ordParcelas = Math.min(pcfg.ordinario_max_parcelas, Math.max(1, ordRawQ));
  const ordParcelaC = divHalfUpBigInt(dividaConsolidadaC, BigInt(ordParcelas));
  const modOrdinario = {
    codigo: "ordinario_simples",
    nome: `Parcelamento Ordinario Simples (ate ${pcfg.ordinario_max_parcelas}x RFB)`,
    elegivel: ordElegivel,
    disponivel_imediatamente: ordElegivel,
    observacao_elegibilidade: ordElegivel
      ? "Ativo no e-CAC/PGMEI enquanto o debito ainda estiver na Receita Federal."
      : "Indisponivel: debito ja inscrito em Divida Ativa (migrou para a PGFN).",
    divida_base_calculo: centsToFixed(dividaConsolidadaC),
    desconto_estimado: "0.00",
    valor_final_estimado: centsToFixed(dividaConsolidadaC),
    entrada_valor: "0.00",
    numero_parcelas: ordParcelas,
    valor_parcela_inicial: centsToFixed(ordParcelaC),
    economia_vs_consolidado: "0.00",
  };

  // 3. PGFN Pequeno Valor
  const pvElegivel = dividaPgfnBaseC <= limitePvC;
  const pvDisp = inscritoPgfn && pvElegivel;
  const pvDescontoC = pvElegivel
    ? mulScaledHalfUp(dividaPgfnBaseC, pcfg.pgfn_pequeno_valor_desconto_max_pct)
    : 0n;
  const pvFinalC = dividaPgfnBaseC - pvDescontoC;
  const pvEntradaC = pvElegivel
    ? mulScaledHalfUp(dividaPgfnBaseC, pcfg.pgfn_pequeno_valor_entrada_pct)
    : 0n;
  const pvSaldoC = pvFinalC > pvEntradaC ? pvFinalC - pvEntradaC : 0n;
  const pvParcelas =
    pvSaldoC > 0n
      ? Math.min(pcfg.pgfn_pequeno_valor_max_parcelas, Math.max(1, Number(pvSaldoC / parcelaMinC)))
      : 1;
  const pvParcelaC = divHalfUpBigInt(pvSaldoC, BigInt(pvParcelas));
  const pvEconC =
    pvElegivel && dividaConsolidadaC > pvFinalC ? dividaConsolidadaC - pvFinalC : 0n;
  const modPv = {
    codigo: "pgfn_pequeno_valor",
    nome: "Transacao PGFN Pequeno Valor (ate 60 SM / ate 50% desc.)",
    elegivel: pvElegivel,
    disponivel_imediatamente: pvDisp,
    observacao_elegibilidade: pvDisp
      ? "Elegivel no Regularize PGFN (teto <= 60 SM)."
      : pvElegivel
        ? "Requer inscricao do debito em Divida Ativa da Uniao (PGFN) e respeitar teto <= 60 SM."
        : `Inelegivel: saldo com encargo PGFN excede teto de ${formatBrlFromCents(limitePvC)}.`,
    divida_base_calculo: centsToFixed(dividaPgfnBaseC),
    desconto_estimado: centsToFixed(pvDescontoC),
    valor_final_estimado: centsToFixed(pvFinalC),
    entrada_valor: centsToFixed(pvEntradaC),
    numero_parcelas: pvParcelas,
    valor_parcela_inicial: centsToFixed(pvParcelaC),
    economia_vs_consolidado: centsToFixed(pvEconC),
  };

  // 4. PGFN CAPAG
  const capagRaw = String(rawInput?.capacidade_pagamento_pgfn ?? "c_baixa");
  const capagLabels = {
    a_alta: "CAPAG A (Alta - sem desconto)",
    b_media: "CAPAG B (Media - sem desconto)",
    c_baixa: "CAPAG C (Baixa - ate 70% sobre juros/multa/encargos)",
    d_irrecuperavel: "CAPAG D (Irrecuperavel - ate 70% sobre juros/multa/encargos)",
  };
  const capag = Object.hasOwn(capagLabels, capagRaw) ? capagRaw : "c_baixa";
  const hasCapagDisc = capag === "c_baixa" || capag === "d_irrecuperavel";
  const capagDescC = hasCapagDisc
    ? mulScaledHalfUp(acrescimosPgfnC, pcfg.pgfn_capag_desconto_max_encargos_pct)
    : 0n;
  const capagFinalC = dividaPgfnBaseC - capagDescC;
  const capagParcelas = Math.min(
    pcfg.pgfn_capag_max_parcelas_me_epp,
    Math.max(1, Number(capagFinalC / parcelaMinC)),
  );
  const capagParcelaC = divHalfUpBigInt(capagFinalC, BigInt(capagParcelas));
  const capagEconC = dividaConsolidadaC > capagFinalC ? dividaConsolidadaC - capagFinalC : 0n;
  const modCapag = {
    codigo: "pgfn_capag",
    nome: `Transacao PGFN CAPAG ME/MEI (ate ${pcfg.pgfn_capag_max_parcelas_me_epp}x)`,
    elegivel: true,
    disponivel_imediatamente: inscritoPgfn,
    observacao_elegibilidade: inscritoPgfn
      ? `Disponivel no portal Regularize PGFN (${capagLabels[capag]}).`
      : "Aguardando inscricao em Divida Ativa da Uniao (PGFN) para adesao por edital.",
    divida_base_calculo: centsToFixed(dividaPgfnBaseC),
    desconto_estimado: centsToFixed(capagDescC),
    valor_final_estimado: centsToFixed(capagFinalC),
    entrada_valor: "0.00",
    numero_parcelas: capagParcelas,
    valor_parcela_inicial: centsToFixed(capagParcelaC),
    economia_vs_consolidado: centsToFixed(capagEconC),
  };

  const modalidades = [modAVista, modOrdinario, modPv, modCapag];
  const byCode = {
    a_vista: { dto: modAVista, finalC: dividaConsolidadaC, econC: 0n },
    ordinario_simples: { dto: modOrdinario, finalC: dividaConsolidadaC, econC: 0n },
    pgfn_pequeno_valor: { dto: modPv, finalC: pvFinalC, econC: pvEconC },
    pgfn_capag: { dto: modCapag, finalC: capagFinalC, econC: capagEconC },
  };
  const priorityOrder = ["pgfn_pequeno_valor", "pgfn_capag", "ordinario_simples", "a_vista"];
  let bestMod = modAVista;
  let bestCostC = null;
  for (const code of priorityOrder) {
    const entry = byCode[code];
    if (!entry.dto.disponivel_imediatamente) continue;
    if (bestCostC === null || entry.finalC < bestCostC) {
      bestCostC = entry.finalC;
      bestMod = entry.dto;
    }
  }

  let econMaxC = 0n;
  for (const code of priorityOrder) {
    if (byCode[code].econC > econMaxC) econMaxC = byCode[code].econC;
  }

  // Salto tributario exclusao Simples -> Lucro Presumido
  const fatMC = normalizeNonNegCents(rawInput?.faturamento_mensal_atual, "25000.00");
  const atividadeEmpresa = String(rawInput?.atividade_empresa ?? "servicos_anexo_3");
  const folhaTotalMC = normalizeNonNegCents(rawInput?.folha_mensal_total, "3000.00");
  const aliqLocalC = normalizeNonNegCents(rawInput?.aliquota_iss_ou_icms_pct, "5.00");

  let custoSnAC = 0n;
  let custoLpAC = 0n;
  let saltoAC = 0n;
  if (fatMC > 0n) {
    const issClampedC = aliqLocalC < 200n ? 200n : aliqLocalC > 500n ? 500n : aliqLocalC;
    const sp = evaluateSimplesVsPresumido(
      {
        atividade: atividadeEmpresa,
        faturamento_mensal: centsToFixed(fatMC),
        rbt12_atual: null,
        folha_mensal_empregados: "0.00",
        pro_labore_mensal: centsToFixed(folhaTotalMC),
        aliquota_iss_municipal_pct: centsToFixed(issClampedC),
        aliquota_icms_efetiva_pct: centsToFixed(aliqLocalC),
        aliquota_rat_pct: "2.00",
        custo_contabilidade_simples_mensal: "0.00",
        custo_contabilidade_presumido_mensal: "0.00",
      },
      paramsPayload,
      referenceDate,
    );
    custoLpAC = toCents(sp.lucro_presumido.carga_tributaria_anual);
    if (porte === "me") {
      custoSnAC = toCents(sp.simples_nacional.carga_tributaria_anual);
    } else {
      const inssMeiC = mulScaledHalfUp(smC, params.mei.inss_aliquota_geral);
      const localMeiC = toCents(
        atividadeEmpresa === "comercio" || atividadeEmpresa === "industria"
          ? params.mei.icms_fixo
          : params.mei.iss_fixo,
      );
      custoSnAC = (inssMeiC + localMeiC) * 12n;
    }
    saltoAC = custoLpAC > custoSnAC ? custoLpAC - custoSnAC : 0n;
  }

  const prazoRegDias = pcfg.prazo_regularizacao_exclusao_dias;
  const recebeuTermo = Boolean(rawInput?.recebeu_termo_exclusao ?? false);

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Tabela provisoria (${params.meta.version}): Selic referencial de mora ` +
        `(${pcfg.selic_anual_mora_pct}% a.a.) e teto de 60 SM (${formatBrlFromCents(limitePvC)}) ` +
        "seguem parametros vigentes/PLOA ate edital PGFN vigente na data.",
    );
  }
  if (recebeuTermo) {
    alertas.push(
      `URGENTE - TERMO DE EXCLUSAO RECEBIDO: voce tem ${prazoRegDias} dias corridos ` +
        "apos a ciencia no DTE-SN para pagar ou parcelar todas as dividas impeditivas; " +
        "caso contrario o CNPJ e excluido em 1o de janeiro.",
    );
  }
  if (porte === "mei") {
    alertas.push(
      "DEBITOS INSS MEI ATE 13/10/2026: verifique primeiro na Ferramenta 3 (Perdao LC 238) " +
        "se suas guias antigas foram alcançadas pela remissao automatica antes de parcelar.",
    );
  }
  if (!inscritoPgfn) {
    alertas.push(
      "DEBITO AINDA NA RECEITA FEDERAL (RFB): hoje estao disponiveis apenas Quitacao A Vista " +
        "ou Parcelamento Ordinario 60x sem descontos; apos inscricao em Divida Ativa incide " +
        "encargo legal PGFN de 20% (DL 1.025/1969), mas liberam editais PGFN com desconto.",
    );
  }
  if (capag === "a_alta" || capag === "b_media") {
    alertas.push(
      "CAPAG A ou B NA PGFN: contribuintes com capacidade alta/media nao recebem descontos " +
        "de juros/multa na modalidade CAPAG tradicional (use Transacao Pequeno Valor se " +
        `debito <= ${formatBrlFromCents(limitePvC)}).`,
    );
  }
  if (saltoAC > 0n) {
    alertas.push(
      `RISCO FINANCEIRO DA EXCLUSAO DO SIMPLES: sair para o Lucro Presumido eleva sua carga ` +
        `tributaria estimada em +${formatBrlFromCents(saltoAC)}/ano (de ${formatBrlFromCents(custoSnAC)} para ` +
        `${formatBrlFromCents(custoLpAC)}/ano), fora obrigacoes acessorias adicionais.`,
    );
  }

  const minutaLines = [
    "MINUTA PARA O CONTADOR / PORTAL REGULARIZE - REGULARIZACAO DE DIVIDAS (ZERO-PII)",
    `- Porte: ${porte.toUpperCase()} | Principal: ${formatBrlFromCents(principalC)} | ` +
      `Atraso: ${diasAtraso} dias`,
    `- Multa de mora (${centsToFixed(multaMoraPctC)}%): ${formatBrlFromCents(multaMoraValorC)} | ` +
      `Juros Selic (${centsToFixed(jurosSelicPctC)}%): ${formatBrlFromCents(jurosSelicValorC)}`,
    `- Divida consolidada atual (${inscritoPgfn ? "PGFN +20%" : "RFB"}): ` +
      `${formatBrlFromCents(dividaConsolidadaC)}`,
    `- Modalidade indicada hoje: ${bestMod.nome} -> Total estimado ` +
      `${formatBrlFromCents(toCents(bestMod.valor_final_estimado))} (${bestMod.numero_parcelas}x de ` +
      `${formatBrlFromCents(toCents(bestMod.valor_parcela_inicial))})`,
    `- Termo de Exclusao ativo: ${recebeuTermo ? "SIM (prazo 30 dias)" : "Nao"}` +
      ` | Salto se excluido para Presumido: +${formatBrlFromCents(saltoAC)}/ano`,
  ];
  const minuta = minutaLines.join("\n");

  const prazos = [
    {
      descricao: "Prazo legal para regularizar debitos apos ciencia do Termo de Exclusao",
      prazo_quantidade: prazoRegDias,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 31 par. 2 (evita exclusao no dia 1o de janeiro)",
    },
    {
      descricao: "Janela anual de reopcao pelo Simples Nacional (caso seja excluido em jan)",
      prazo_quantidade: 1,
      unidade: "meses",
      data_limite: null,
      base_legal: "LC nº 123/2006 art. 16 par. 2 (ate ultimo dia util de janeiro)",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Portal e-CAC / Simples Nacional (.gov.br)",
      acao:
        "Emitir diagnostico completo de pendencias (PGDAS-D, DEFIS/DASN e debitos em " +
        "cobranca RFB vs. ja inscritos em PGFN) e conferir se ha Termo de Exclusao no DTE.",
      documentos_sugeridos: [
        "Relatorio de Situacao Fiscal (e-CAC)",
        "Caixa Postal DTE-SN (ciencia de eventuais Termos de Exclusao)",
      ],
      url_oficial: "https://cav.receita.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Portal Regularize PGFN (.gov.br)",
      acao:
        "Para debitos ja inscritos em Divida Ativa, consultar CAPAG oficial e editais " +
        "abertos (Pequeno Valor <= 60 SM ou Transacao por Capacidade de Pagamento).",
      documentos_sugeridos: [
        "Inscricoes em Divida Ativa da Uniao e demonstrativo CAPAG no Regularize",
      ],
      url_oficial: "https://www.regularize.pgfn.gov.br/",
    },
  ];

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006",
      dispositivo: "Arts. 17 V, 21 pars. 15-24 e 29-31 (exclusao por debitos e parcelamento)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Impede permanencia no Simples com debitos exigiveis, concede 30 dias para " +
        "regularizacao apos Termo de Exclusao e disciplina o parcelamento ordinario 60x.",
    },
    {
      norma: "Lei nº 9.430/1996",
      dispositivo: "Art. 61 (multa moratoria de 0,33%/dia limitada a 20% + juros Selic)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l9430.htm",
      resumo:
        "Define a atualizacao padrao dos tributos federais e DAS em atraso (1% no mes " +
        "do pagamento + Selic acumulada + multa diaria ate 20%).",
    },
    {
      norma: "Lei nº 13.988/2020 e Decreto-Lei nº 1.025/1969",
      dispositivo: "Transacao Tributaria PGFN (Pequeno Valor / CAPAG) e encargo legal 20%",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13988.htm",
      resumo:
        "Autoriza descontos em creditos inscritos em Divida Ativa da Uniao (ate 50% no " +
        "pequeno valor <= 60 SM ou ate 70% sobre juros/multas/encargos conforme CAPAG).",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    porte,
    valor_principal: centsToFixed(principalC),
    dias_atraso: diasAtraso,
    multa_mora_pct: centsToFixed(multaMoraPctC),
    multa_mora_valor: centsToFixed(multaMoraValorC),
    juros_selic_pct: centsToFixed(jurosSelicPctC),
    juros_selic_valor: centsToFixed(jurosSelicValorC),
    encargo_legal_pgfn_valor: centsToFixed(encargoLegalPgfnC),
    divida_consolidada_total: centsToFixed(dividaConsolidadaC),
    limite_pgfn_pequeno_valor: centsToFixed(limitePvC),
    parcela_minima_legal: centsToFixed(parcelaMinC),
    modalidades,
    modalidade_recomendada: bestMod.codigo,
    economia_maxima_estimada: centsToFixed(econMaxC),
    custo_anual_simples_atual: centsToFixed(custoSnAC),
    custo_anual_lucro_presumido_se_excluido: centsToFixed(custoLpAC),
    salto_tributario_anual_exclusao: centsToFixed(saltoAC),
    prazo_regularizacao_exclusao_dias: prazoRegDias,
    minuta_contador: minuta,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
