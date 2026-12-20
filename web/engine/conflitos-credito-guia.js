import {
  AVISO_LEGAL_MEI,
  divHalfUpBigInt,
  toCents,
  mulScaledHalfUp,
  centsToFixed,
  formatBrlFromCents,
  clampInt,
  normalizeNonNegCents,
  selectParams,
} from "./core.js";

// ---------------------------------------------------------------------------
// Tool 12: Conflitos do MEI (CLT, Seguro-Desemprego, Bolsa Família & Cargos)
// ---------------------------------------------------------------------------
const LINKS_DIREITOS_BR = [
  "https://vstiago.github.io/direitos-br/seguro-desemprego/",
  "https://vstiago.github.io/direitos-br/bolsa-familia/",
  "https://vstiago.github.io/direitos-br/salario-liquido/",
  "https://vstiago.github.io/direitos-br/rescisao/",
  "https://vstiago.github.io/direitos-br/inss/",
];

export function evaluateConflitosMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const smCents = toCents(params.salario_minimo.valor);
  const mei = params.mei;
  const inssCfg = params.inss;
  const assist = params.assistencia;

  const possuiClt = Boolean(rawInput?.possui_emprego_clt);
  const tipoMei = rawInput?.tipo_mei === "mei_caminhoneiro" ? "mei_caminhoneiro" : "mei_geral";
  const pediuSeguro = Boolean(rawInput?.demitido_sem_justa_causa_ou_pedindo_seguro);
  const meiFaturou = Boolean(rawInput?.mei_teve_faturamento_recente);
  const recebeBf = Boolean(rawInput?.recebe_bolsa_familia);
  const pessoasFamilia = clampInt(rawInput?.pessoas_na_familia, 3, 1, 20);
  const rendaOutrasCents = normalizeNonNegCents(
    rawInput?.renda_familiar_outras_fontes_mensal,
    "0.00",
  );
  const lucroMeiCents = normalizeNonNegCents(rawInput?.lucro_mensal_mei_estimado, "0.00");
  const socioOutra = Boolean(rawInput?.socio_titular_outra_empresa);
  const possuiFilial = Boolean(rawInput?.possui_filial);
  const servFederal = Boolean(rawInput?.servidor_publico_federal);
  const servLocal = Boolean(rawInput?.servidor_estadual_ou_municipal);
  const benIncapBpc = Boolean(rawInput?.recebe_beneficio_inss_incapacidade_ou_bpc);
  const pensApos = Boolean(rawInput?.pensionista_ou_aposentado_idade);

  const aliquotaDas =
    tipoMei === "mei_caminhoneiro" ? mei.inss_aliquota_caminhoneiro : mei.inss_aliquota_geral;
  const dasInssCents = mulScaledHalfUp(smCents, aliquotaDas);
  const salCltCents = possuiClt
    ? normalizeNonNegCents(rawInput?.salario_bruto_clt_mensal, "0.00")
    : 0n;
  const salCombCents = salCltCents + smCents;
  const tetoInssCents = toCents(inssCfg.teto_mensal);
  const excedeTeto = possuiClt && salCombCents > tetoInssCents;
  const excedenteTetoCents = excedeTeto ? salCombCents - tetoInssCents : 0n;

  const podeSerMei = !(socioOutra || possuiFilial || servFederal);

  let sdStatus;
  let checklistSd;
  if (!pediuSeguro) {
    sdStatus = "nao_aplicavel";
    checklistSd = [];
  } else if (!meiFaturou) {
    sdStatus = "provavel_bloqueio_com_recurso";
    checklistSd = [
      "1. Separar a última DASN-SIMEI entregue ZERADA (ou comprovante de baixa CCMEI) para comprovar ausência de renda própria no CNPJ.",
      "2. Reunir extratos bancários e demonstrar ausência de notas fiscais (NFS-e/NF-e) emitidas após a data de dispensa.",
      "3. Guardar o TRCT (Termo de Rescisão), o Requerimento de Seguro-Desemprego e a tela com o motivo de bloqueio (código 551).",
      `4. Protocolar Recurso Administrativo pela Carteira de Trabalho Digital ou Portal Gov.br em até ${assist.seguro_desemprego_prazo_recurso_dias} dias da notificação (Res. CODEFAT nº 957/2022).`,
      "5. Acompanhar o resultado no aplicativo Carteira de Trabalho Digital / Emprega Brasil até a liberação das parcelas.",
    ];
  } else {
    sdStatus = "inelegivel_renda_propria";
    checklistSd = [
      "1. A Lei nº 7.998/1990 (art. 3º, V) impede o Seguro-Desemprego a quem possui renda própria de qualquer natureza suficiente à manutenção.",
      "2. Com faturamento no MEI, o cruzamento automático bloqueia ou indefere o pedido por presunção de renda própria ativa.",
      "3. Se a receita foi eventual e comprovadamente insuficiente ao sustento, junte livro-caixa, extratos bancários e DASN-SIMEI em recurso administrativo.",
      `4. Prazo legal para recurso administrativo (Res. CODEFAT nº 957/2022): ${assist.seguro_desemprego_prazo_recurso_dias} dias contados da notificação.`,
      "5. Se encerrou as atividades como autônomo antes da demissão, avalie formalizar a baixa gratuita do CNPJ MEI no Portal do Empreendedor (.gov.br).",
    ];
  }

  const rendaTotalFamCents = rendaOutrasCents + lucroMeiCents + salCltCents;
  const rendaPerCapitaCents = divHalfUpBigInt(rendaTotalFamCents, BigInt(pessoasFamilia));
  const bfLimCents = toCents(assist.bolsa_familia_limite_per_capita);
  const bfProtCents = toCents(assist.bolsa_familia_regra_protecao_limite);

  let bfStatus;
  if (!recebeBf) {
    bfStatus = "nao_aplicavel";
  } else if (rendaPerCapitaCents <= bfLimCents) {
    bfStatus = "mantem_integral";
  } else if (rendaPerCapitaCents <= bfProtCents) {
    bfStatus = "regra_protecao_50_pct";
  } else {
    bfStatus = "acima_limite_desligamento";
  }

  const matriz = [];

  if (socioOutra || possuiFilial) {
    const partes = [];
    if (socioOutra) partes.push("sócio, titular ou administrador de outra empresa");
    if (possuiFilial) partes.push("possui filial");
    matriz.push({
      tema: "Impedimentos Societários & Filial (LC 123 art. 18-A § 4º)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        `IMPEDIMENTO LEGAL NO SIMEI (${partes.join(" e ")}): a LC nº 123/2006 (art. 18-A, § 4º) ` +
        "proíbe que o MEI tenha filial ou participe de outro CNPJ como titular, sócio ou adm.",
      acao_recomendada:
        "Regularize antes da opção ou migre para Microempresa (ME) no Simples Nacional para " +
        "evitar desenquadramento retroativo.",
      link_direitos_br: null,
    });
  } else {
    matriz.push({
      tema: "Impedimentos Societários & Filial (LC 123 art. 18-A § 4º)",
      status: "compativel",
      resumo:
        "Sem impedimento societário ou filial: titular atua em estabelecimento único sem " +
        "participação em outro CNPJ (LC nº 123/2006 art. 18-A, § 4º).",
      acao_recomendada: "Manter cadastro sem filiais e sem ingresso no quadro societário de outras EPs.",
      link_direitos_br: null,
    });
  }

  if (servFederal) {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "VEDAÇÃO PARA SERVIDOR FEDERAL: a Lei nº 8.112/1990 (art. 117, X) proíbe o servidor " +
        "público federal da ativa de exercer comércio ou atuar como empresário individual MEI.",
      acao_recomendada:
        "Não abra nem mantenha MEI enquanto estiver na ativa federal para não responder a " +
        "Processo Administrativo Disciplinar (PAD).",
      link_direitos_br: null,
    });
  } else if (servLocal) {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "atencao",
      resumo:
        "ATENÇÃO AO ESTATUTO LOCAL: servidores estaduais ou municipais seguem regime próprio " +
        "(muitos estatutos estaduais/municipais replicam a proibição do art. 117, X).",
      acao_recomendada:
        "Verifique o Estatuto dos Servidores do seu ente federativo e consulte o RH/Corregedoria " +
        "antes de abrir ou movimentar CNPJ MEI.",
      link_direitos_br: null,
    });
  } else {
    matriz.push({
      tema: "Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
      status: "compativel",
      resumo:
        "Sem restrição funcional informada por vínculo estatutário federal, estadual ou " +
        "municipal.",
      acao_recomendada: "Nenhuma restrição de cargo público identificada para os parâmetros informados.",
      link_direitos_br: null,
    });
  }

  if (!possuiClt) {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "compativel",
      resumo:
        "A legislação permite acumular emprego com carteira assinada (CLT) e MEI sem perda " +
        "automática do emprego nem impedimento cadastral.",
      acao_recomendada:
        "Se vier a assinar carteira CLT, mantenha os DAS-MEI mensais em dia e verifique " +
        "eventual cláusula contratual de não concorrência.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  } else if (excedeTeto) {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "atencao",
      resumo:
        `CLT + MEI é permitido, porém a soma das bases (${formatBrlFromCents(salCltCents)} CLT + ` +
        `${formatBrlFromCents(smCents)} MEI = ${formatBrlFromCents(salCombCents)}) supera o teto do INSS ` +
        `(${formatBrlFromCents(tetoInssCents)}) em ${formatBrlFromCents(excedenteTetoCents)}/mês.`,
      acao_recomendada:
        "Como o INSS do MEI integra o DAS fixo, avalie pedido de restituição de excesso ao " +
        "INSS (PER/DCOMP) e confira seu salário líquido no direitos-br.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  } else {
    matriz.push({
      tema: "Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
      status: "compativel",
      resumo:
        `CLT + MEI 100% compatíveis: soma das bases (${formatBrlFromCents(salCombCents)}) fica ` +
        `dentro do teto do INSS (${formatBrlFromCents(tetoInssCents)}), reforçando o histórico previdenciário.`,
      acao_recomendada:
        "Mantenha o DAS-MEI em dia mesmo nos meses de férias ou afastamentos e evite " +
        "prestar serviço concorrente ao empregador.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/salario-liquido/",
    });
  }

  if (sdStatus === "nao_aplicavel") {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "compativel",
      resumo:
        "Pedido de Seguro-Desemprego não marcado. Importante: manter CNPJ MEI ativo costuma " +
        "gerar trava preventiva automática quando há dispensa sem justa causa.",
      acao_recomendada:
        "Mantenha a DASN-SIMEI rigorosamente em dia e guardada caso precise comprovar " +
        "inatividade em futuro recurso do Seguro-Desemprego.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  } else if (sdStatus === "provavel_bloqueio_com_recurso") {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "atencao",
      resumo:
        "BLOQUEIO PREVENTIVO PROVÁVEL COM DIREITO A RECURSO: o sistema bloqueia pelo CNPJ ativo " +
        "(motivo 551), mas o MEI SEM renda própria tem direito às parcelas provando inatividade.",
      acao_recomendada:
        `Protocole recurso em até ${assist.seguro_desemprego_prazo_recurso_dias} dias na CTPS ` +
        "Digital anexando DASN-SIMEI zerada, extratos bancários e TRCT.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  } else {
    matriz.push({
      tema: "Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "RISCO ALTO DE INDEFERIMENTO: havendo faturamento recente no MEI, presume-se renda " +
        "própria ativa (Lei nº 7.998/1990 art. 3º, V), impedindo o Seguro-Desemprego.",
      acao_recomendada:
        "Recorra apenas se a receita eventual tiver sido insuficientemente baixa e comprovada; " +
        "não movimente o CNPJ nem receba parcelas sem documentação.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    });
  }

  if (bfStatus === "nao_aplicavel") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.191/2026)",
      status: "compativel",
      resumo:
        "Ter CNPJ MEI não impede Bolsa Família nem CadÚnico: o critério único é a renda " +
        `per capita familiar (calculada em ${formatBrlFromCents(rendaPerCapitaCents)}/pessoa).`,
      acao_recomendada:
        "No CadÚnico, informe sempre o lucro líquido mensal real do negócio (não apenas o " +
        "faturamento bruto) junto ao CRAS.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else if (bfStatus === "mantem_integral") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.191/2026)",
      status: "compativel",
      resumo:
        `BOLSA FAMÍLIA MANTIDO A 100%: renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} ` +
        `permanece até o limite integral de ${formatBrlFromCents(bfLimCents)} por pessoa.`,
      acao_recomendada: "Manter CadÚnico atualizado no CRAS e condicionalidades escolares/vacinais.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else if (bfStatus === "regra_protecao_50_pct") {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.191/2026)",
      status: "atencao",
      resumo:
        `REGRA DE PROTEÇÃO (50%): renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} está ` +
        `entre ${formatBrlFromCents(bfLimCents)} e ${formatBrlFromCents(bfProtCents)}; a família recebe metade do ` +
        `benefício por até ${assist.bolsa_familia_regra_protecao_meses} meses.`,
      acao_recomendada:
        "Atualize a renda no CadÚnico com transparência; se a renda cair depois, volta a 100%.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  } else {
    matriz.push({
      tema: "Bolsa Família & CadÚnico (Portaria MDS nº 1.191/2026)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        `ACIMA DO TETO DE PROTEÇÃO: renda per capita de ${formatBrlFromCents(rendaPerCapitaCents)} supera ` +
        `o limite de ${formatBrlFromCents(bfProtCents)} (Portaria MDS nº 1.191/2026), gerando desligamento.`,
      acao_recomendada:
        `Se a renda voltar a cair até ${formatBrlFromCents(bfLimCents)}, acione o Retorno Garantido no ` +
        "CRAS com prioridade por até 36 meses.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/bolsa-familia/",
    });
  }

  if (benIncapBpc) {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "bloqueado_ou_risco_alto",
      resumo:
        "RISCO CRÍTICO DE CESSAÇÃO/DEVOLUÇÃO: formalizar ou faturar no MEI durante auxílio-" +
        "doença, aposentadoria por invalidez ou BPC-LOAS leva ao corte do benefício.",
      acao_recomendada:
        "Suspenda a abertura ou dê baixa no MEI se não estiver apto ao trabalho; consulte o " +
        "INSS antes de qualquer recolhimento.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  } else if (pensApos) {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "compativel",
      resumo:
        "Aposentado por idade/tempo ou pensionista pode ser MEI sem perder o benefício, mas " +
        "continua obrigado a pagar o DAS-MEI normalmente.",
      acao_recomendada:
        "Acompanhe apenas a soma dos rendimentos para verificar obrigatoriedade de IRPF na " +
        "ferramenta 7.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  } else {
    matriz.push({
      tema: "Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
      status: "compativel",
      resumo: "Sem conflito com benefícios ativos por incapacidade ou BPC-LOAS informado.",
      acao_recomendada: "Manter recolhimentos DAS em dia para preservar coberturas e carências.",
      link_direitos_br: "https://vstiago.github.io/direitos-br/inss/",
    });
  }

  let statusGeral = "liberado";
  if (!podeSerMei) {
    statusGeral = "impedido";
  } else if (matriz.some((item) => item.status !== "compativel")) {
    statusGeral = "atencao";
  }

  const alertas = [];
  if (params.meta.provisional) {
    alertas.push(
      `Parâmetros provisórios (${params.meta.version}): salário mínimo em ${formatBrlFromCents(smCents)} ` +
        `e teto INSS de referência em ${formatBrlFromCents(tetoInssCents)}.`,
    );
  }
  if (!podeSerMei) {
    alertas.push(
      "IMPEDIMENTO FORMAL AO MEI: há vedação expressa para ingresso/permanência no SIMEI " +
        "(outro CNPJ/filial na LC 123 art. 18-A § 4º ou cargo público federal na Lei 8.112).",
    );
  }
  if (benIncapBpc) {
    alertas.push(
      "ALERTA INSS / BPC-LOAS: não atue como MEI enquanto recebe benefício por " +
        "incapacidade ou BPC-LOAS, sob pena de cessação e cobrança de devolução.",
    );
  }
  if (excedeTeto) {
    alertas.push(
      `TETO DO INSS ULTRAPASSADO EM ${formatBrlFromCents(excedenteTetoCents)}/mês: soma CLT ` +
        `(${formatBrlFromCents(salCltCents)}) + SM do MEI (${formatBrlFromCents(smCents)}) excede ${formatBrlFromCents(tetoInssCents)}.`,
    );
  }
  if (sdStatus === "provavel_bloqueio_com_recurso") {
    alertas.push(
      "SEGURO-DESEMPREGO BLOQUEADO PELO CNPJ INATIVO: é possível reverter via recurso " +
        `administrativo em até ${assist.seguro_desemprego_prazo_recurso_dias} dias com ` +
        "DASN-SIMEI zerada.",
    );
  } else if (sdStatus === "inelegivel_renda_propria") {
    alertas.push(
      "SEGURO-DESEMPREGO COM RENDA PRÓPRIA MEI: faturamento no CNPJ descaracteriza o " +
        "requisito legal de hipossuficiência (Lei nº 7.998/1990 art. 3º, V).",
    );
  }
  if (bfStatus === "regra_protecao_50_pct") {
    alertas.push(
      `BOLSA FAMÍLIA NA REGRA DE PROTEÇÃO (50%): renda per capita de ` +
        `${formatBrlFromCents(rendaPerCapitaCents)} garante metade do benefício por até ` +
        `${assist.bolsa_familia_regra_protecao_meses} meses.`,
    );
  } else if (bfStatus === "acima_limite_desligamento") {
    alertas.push(
      `BOLSA FAMÍLIA ACIMA DE ${formatBrlFromCents(bfProtCents)}/PESSOA: haverá desligamento com ` +
        "direito ao Retorno Garantido prioritário por até 36 meses.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    pode_ser_mei: podeSerMei,
    status_geral: statusGeral,
    salario_contribuicao_mei_mensal: centsToFixed(smCents),
    salario_contribuicao_combinado_inss: centsToFixed(salCombCents),
    teto_inss_mensal: centsToFixed(tetoInssCents),
    excede_teto_inss: excedeTeto,
    excedente_teto_inss_mensal: centsToFixed(excedenteTetoCents),
    contribuicao_inss_das_mensal: centsToFixed(dasInssCents),
    seguro_desemprego_status: sdStatus,
    checklist_recurso_seguro_desemprego: checklistSd,
    bolsa_familia_status: bfStatus,
    renda_per_capita_familiar_mensal: centsToFixed(rendaPerCapitaCents),
    limite_bolsa_familia_per_capita: centsToFixed(bfLimCents),
    limite_regra_protecao_per_capita: centsToFixed(bfProtCents),
    matriz_conflitos: matriz,
    links_direitos_br: [...LINKS_DIREITOS_BR],
    alertas,
    prazos: [
      {
        descricao:
          "Prazo máximo para recurso administrativo de Seguro-Desemprego bloqueado " +
          "(motivo 551)",
        prazo_quantidade: assist.seguro_desemprego_prazo_recurso_dias,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Resolução CODEFAT nº 957/2022 e Lei nº 7.998/1990",
      },
      {
        descricao: "Permanência máxima na Regra de Proteção do Bolsa Família (50% do valor)",
        prazo_quantidade: assist.bolsa_familia_regra_protecao_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Portaria MDS nº 1.191/2026 e Lei nº 14.601/2023",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Carteira de Trabalho Digital / Emprega Brasil (Seguro-Desemprego)",
        acao:
          "Se bloqueado por motivo de CNPJ MEI sem movimento, protocolar recurso " +
          "administrativo anexando DASN-SIMEI zerada (ou CCMEI de baixa) e extratos.",
        documentos_sugeridos: [
          "DASN-SIMEI zerada ou CCMEI de baixa",
          "TRCT + Requerimento SD",
          "Extratos bancários recentes",
        ],
        url_oficial: "https://www.gov.br/pt-br/servicos/solicitar-o-seguro-desemprego",
      },
      {
        ordem: 2,
        canal: "CRAS / CadÚnico + Hub irmão direitos-br (Módulos CLT / Benefícios)",
        acao:
          "Atualizar renda líquida no CadÚnico sem confundir faturamento bruto com lucro, " +
          "e conferir cálculos trabalhistas/sociais complementares no direitos-br.",
        documentos_sugeridos: [
          "Relatório Mensal de Receitas Brutas",
          "Comprovantes de despesas do negócio",
        ],
        url_oficial: "https://vstiago.github.io/direitos-br/bolsa-familia/",
      },
    ],
    fundamento_legal: [
      {
        norma: "LC nº 123/2006 e Lei nº 8.112/1990",
        dispositivo: "Art. 18-A § 4º (vedações SIMEI) e art. 117, X (servidor público federal)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        resumo:
          "Impede outro CNPJ/filial no MEI e veda comércio/gerência empresarial por " +
          "servidor público federal civil da ativa.",
      },
      {
        norma: "Lei nº 7.998/1990 & Resolução CODEFAT nº 957/2022",
        dispositivo: "Art. 3º, inciso V e prazo de 120 dias para recurso administrativo",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/l7998.htm",
        resumo:
          "Proíbe cumulação de Seguro-Desemprego apenas quando há renda própria " +
          "comprovada, assegurando recurso em 120 dias ao MEI inativo.",
      },
      {
        norma: "Lei nº 14.601/2023 & Portaria MDS nº 1.191/2026",
        dispositivo: `Bolsa Família e Regra de Proteção (R$ 218 / R$ 706 por ${assist.bolsa_familia_regra_protecao_meses} meses)`,
        url_oficial: "https://www.gov.br/mds/pt-br/acoes-e-programas/bolsa-familia",
        resumo:
          "Permite ao MEI receber Bolsa Família pelo critério de renda per capita familiar " +
          `com transição de 50% por até ${assist.bolsa_familia_regra_protecao_meses} meses.`,
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

// ---------------------------------------------------------------------------
// Tool 13: Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Mercado)
// ---------------------------------------------------------------------------
const CRED_SCALE = 1000000000000n; // 10^12
const CRED_PPM_BASE = 1000000n; // 10^6

const CHECKLIST_ECAC = [
  "1. Acessar o Portal e-CAC oficial (cav.receita.fazenda.gov.br) com conta Gov.br Prata ou Ouro vinculada ao perfil do responsável legal.",
  "2. Abrir o menu 'Pronampe / ProCred 360' -> 'Autorizar Compartilhamento de Dados' e selecionar o banco público/privado ou cooperativa desejada.",
  "3. Conferir o valor do faturamento autorizado (DASN-SIMEI ou PGDAS-D) antes de solicitar a operação no aplicativo oficial do banco.",
  "4. Nunca pagar boleto ou Pix antecipado a 'consultores/correspondentes': os bancos habilitados debitam eventuais encargos apenas na própria operação contratada.",
];

function pow12BigInt(x) {
  const x2 = (x * x) / CRED_SCALE;
  const x4 = (x2 * x2) / CRED_SCALE;
  const x8 = (x4 * x4) / CRED_SCALE;
  return (x8 * x4) / CRED_SCALE;
}

function divHalfUpNonNegBig(num, den) {
  if (num <= 0n) return 0n;
  return (num * 2n + den) / (2n * den);
}

function annualPctCentsToMonthlyPpm(annualPctCents) {
  if (annualPctCents <= 0n) return 0n;
  const target = (10000n + annualPctCents) * 100000000n;
  let lo = CRED_SCALE;
  let hi = 2n * CRED_SCALE;
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (pow12BigInt(mid) <= target) {
      lo = mid;
    } else {
      hi = mid - 1n;
    }
  }
  return divHalfUpNonNegBig(lo - CRED_SCALE, CRED_PPM_BASE);
}

function monthlyPpmToAnnualPctCents(monthlyPpm) {
  if (monthlyPpm <= 0n) return 0n;
  const x = CRED_SCALE + monthlyPpm * CRED_PPM_BASE;
  const x12 = pow12BigInt(x);
  return divHalfUpNonNegBig(x12 - CRED_SCALE, 100000000n);
}

function computeIofCreditoCents(valorCents, prazoTotalMeses, isSimplesAte30k) {
  if (valorCents <= 0n) return 0n;
  const diasNum = prazoTotalMeses * 30 < 365 ? prazoTotalMeses * 30 : 365;
  const dias = BigInt(diasNum);
  const iofAdic = divHalfUpNonNegBig(valorCents * 38n, 10000n);
  const taxaDiariaNum = isSimplesAte30k && valorCents <= 3000000n ? 137n : 410n;
  const iofDiario = divHalfUpNonNegBig(valorCents * taxaDiariaNum * dias, 10000000n);
  return iofAdic + iofDiario;
}

function computeCetMonthlyPpm(valorCents, carenciaMeses, parcelas) {
  if (valorCents <= 0n || parcelas.length === 0) return 0n;
  let lo = 0n;
  let hi = 300000n;
  for (let iter = 0; iter < 20; iter += 1) {
    const mid = (lo + hi + 1n) / 2n;
    const factor = CRED_SCALE + mid * CRED_PPM_BASE;
    let disc = CRED_SCALE;
    for (let c = 0; c < carenciaMeses; c += 1) {
      disc = (disc * factor) / CRED_SCALE;
    }
    let pv = 0n;
    for (const p of parcelas) {
      disc = (disc * factor) / CRED_SCALE;
      if (disc <= 0n) break;
      pv += (p * CRED_SCALE) / disc;
    }
    if (pv >= valorCents) {
      lo = mid;
    } else {
      hi = mid - 1n;
    }
  }
  return lo;
}

function simulateAmortizationCents(
  valorCents,
  monthlyPpm,
  prazoMeses,
  carenciaMeses,
  sistema,
  isSimplesAte30k,
) {
  const iofCents = computeIofCreditoCents(
    valorCents,
    prazoMeses + carenciaMeses,
    isSimplesAte30k,
  );
  let saldo = valorCents + iofCents;
  for (let c = 0; c < carenciaMeses; c += 1) {
    saldo += divHalfUpNonNegBig(saldo * monthlyPpm, CRED_PPM_BASE);
  }
  const jurosCarenciaCents = saldo - (valorCents + iofCents);
  const saldoPosCarencia = saldo;

  const schedule = [];
  const parcelas = [];
  let totalJuros = jurosCarenciaCents;
  const nBig = BigInt(prazoMeses);

  let pmt = 0n;
  if (sistema === "price") {
    if (monthlyPpm === 0n) {
      pmt = divHalfUpNonNegBig(saldoPosCarencia, nBig);
    } else {
      const bPow = CRED_PPM_BASE ** nBig;
      const aPow = (CRED_PPM_BASE + monthlyPpm) ** nBig;
      pmt = divHalfUpNonNegBig(saldoPosCarencia * monthlyPpm * aPow, CRED_PPM_BASE * (aPow - bPow));
    }
  }
  const amortSacBase = divHalfUpNonNegBig(saldoPosCarencia, nBig);

  for (let k = 1; k <= prazoMeses; k += 1) {
    const saldoIni = saldo;
    const jurosK = divHalfUpNonNegBig(saldoIni * monthlyPpm, CRED_PPM_BASE);
    let amortK;
    let parcelaK;
    if (sistema === "sac") {
      amortK = k === prazoMeses ? saldoIni : saldoIni < amortSacBase ? saldoIni : amortSacBase;
      parcelaK = amortK + jurosK;
    } else if (k === prazoMeses) {
      amortK = saldoIni;
      parcelaK = amortK + jurosK;
    } else {
      parcelaK = pmt;
      const diff = parcelaK > jurosK ? parcelaK - jurosK : 0n;
      amortK = saldoIni < diff ? saldoIni : diff;
    }
    saldo = saldoIni - amortK;
    totalJuros += jurosK;
    parcelas.push(parcelaK);
    schedule.push([k, saldoIni, amortK, jurosK, parcelaK, saldo]);
  }

  let totalPago = 0n;
  for (const p of parcelas) totalPago += p;
  const cetMonthlyPpm = computeCetMonthlyPpm(valorCents, carenciaMeses, parcelas);
  const cetAnualCents = monthlyPpmToAnnualPctCents(cetMonthlyPpm);

  const rawCkpts = [
    1,
    Math.max(1, Math.floor(prazoMeses / 3)),
    Math.max(1, Math.floor((2 * prazoMeses) / 3)),
    prazoMeses,
  ];
  const uniqueCkpts = [];
  for (const c of rawCkpts) {
    if (!uniqueCkpts.includes(c)) uniqueCkpts.push(c);
  }

  const resumo = schedule
    .filter((row) => uniqueCkpts.includes(row[0]))
    .map((row) => ({
      mes: row[0],
      saldo_inicial: centsToFixed(row[1]),
      amortizacao: centsToFixed(row[2]),
      juros: centsToFixed(row[3]),
      valor_parcela: centsToFixed(row[4]),
      saldo_devedor_final: centsToFixed(row[5]),
    }));

  return {
    iofCents,
    jurosCarenciaCents,
    saldoPosCarenciaCents: saldoPosCarencia,
    primeiraParcelaCents: parcelas[0],
    ultimaParcelaCents: parcelas[parcelas.length - 1],
    totalJurosCents: totalJuros,
    totalPagoCents: totalPago,
    cetAnualCents,
    resumo,
  };
}

export function evaluateCreditoOficialMei(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const cred = params.credito_oficial;

  const porte = ["mei", "me_ate_360k", "me_geral"].includes(rawInput?.porte)
    ? rawInput.porte
    : "mei";
  const sistema = rawInput?.sistema === "sac" ? "sac" : "price";
  const liderancaFem = Boolean(rawInput?.lideranca_feminina_ou_selo_mulher);
  const pedidoTaxaAntecipada = Boolean(rawInput?.pedido_taxa_antecipada_intermediario);
  const prazoMeses = clampInt(rawInput?.prazo_meses, 36, 6, 60);
  const carenciaMeses = clampInt(rawInput?.carencia_meses, 3, 0, 12);

  const rawFatCents = normalizeNonNegCents(rawInput?.faturamento_anual_declarado, "80000.00");
  const fatCents = rawFatCents > 0n ? rawFatCents : 100n;
  const rawDesejCents = normalizeNonNegCents(rawInput?.valor_desejado, "20000.00");
  const desejadoCents = rawDesejCents > 0n ? rawDesejCents : 100n;
  const saldoPronampeCents = normalizeNonNegCents(rawInput?.saldo_devedor_pronampe_ativo, "0.00");

  const hasSelic =
    rawInput?.taxa_selic_anual_pct !== undefined &&
    rawInput?.taxa_selic_anual_pct !== null &&
    String(rawInput.taxa_selic_anual_pct).trim() !== "";
  const selicCents = hasSelic
    ? normalizeNonNegCents(rawInput.taxa_selic_anual_pct, cred.selic_anual_referencia_pct)
    : toCents(cred.selic_anual_referencia_pct);

  const hasMercado =
    rawInput?.taxa_mercado_mensal_pct !== undefined &&
    rawInput?.taxa_mercado_mensal_pct !== null &&
    String(rawInput.taxa_mercado_mensal_pct).trim() !== "";
  let mercadoAmCents = hasMercado
    ? normalizeNonNegCents(rawInput.taxa_mercado_mensal_pct, cred.mercado_taxa_mensal_referencia_pct)
    : toCents(cred.mercado_taxa_mensal_referencia_pct);
  if (mercadoAmCents <= 0n) mercadoAmCents = 1n;

  const mercadoMonthlyPpm = mercadoAmCents * 100n;
  const mercadoAnualCents = monthlyPpmToAnnualPctCents(mercadoMonthlyPpm);
  const isSimplesLine = true;

  function buildLine(
    codigo,
    nome,
    elegivel,
    motivoIneleg,
    limiteCents,
    anualNominalCents,
    monthlyPpm,
    prazoMax,
    carenciaMax,
    compareWithMarket,
  ) {
    const prazoAp = Math.min(prazoMeses, prazoMax);
    const carAp = Math.min(carenciaMeses, carenciaMax);
    const mensalEqCents = divHalfUpNonNegBig(monthlyPpm, 100n);

    if (!elegivel || limiteCents <= 0n) {
      return {
        codigo,
        nome,
        elegivel: false,
        motivo_inelegibilidade: motivoIneleg,
        limite_maximo_linha: centsToFixed(limiteCents > 0n ? limiteCents : 0n),
        valor_simulado_brl: "0.00",
        limitado_pelo_teto_linha: false,
        prazo_aplicado_meses: prazoAp,
        carencia_aplicada_meses: carAp,
        taxa_anual_nominal_pct: centsToFixed(anualNominalCents),
        taxa_mensal_equivalente_pct: centsToFixed(mensalEqCents),
        cet_anual_aproximado_pct: "0.00",
        juros_capitalizados_carencia: "0.00",
        saldo_apos_carencia: "0.00",
        primeira_parcela: "0.00",
        ultima_parcela: "0.00",
        total_juros: "0.00",
        total_iof_estimado: "0.00",
        total_pago: "0.00",
        economia_vs_mercado_brl: "0.00",
        resumo_amortizacao: [],
      };
    }

    const limitado = desejadoCents > limiteCents;
    const valorSimCents = desejadoCents < limiteCents ? desejadoCents : limiteCents;
    const sim = simulateAmortizationCents(
      valorSimCents,
      monthlyPpm,
      prazoAp,
      carAp,
      sistema,
      isSimplesLine,
    );

    let economiaCents = 0n;
    if (compareWithMarket) {
      const mktEquiv = simulateAmortizationCents(
        valorSimCents,
        mercadoMonthlyPpm,
        prazoAp,
        carAp,
        sistema,
        isSimplesLine,
      );
      economiaCents =
        mktEquiv.totalPagoCents > sim.totalPagoCents
          ? mktEquiv.totalPagoCents - sim.totalPagoCents
          : 0n;
    }

    return {
      codigo,
      nome,
      elegivel: true,
      motivo_inelegibilidade: null,
      limite_maximo_linha: centsToFixed(limiteCents),
      valor_simulado_brl: centsToFixed(valorSimCents),
      limitado_pelo_teto_linha: limitado,
      prazo_aplicado_meses: prazoAp,
      carencia_aplicada_meses: carAp,
      taxa_anual_nominal_pct: centsToFixed(anualNominalCents),
      taxa_mensal_equivalente_pct: centsToFixed(mensalEqCents),
      cet_anual_aproximado_pct: centsToFixed(sim.cetAnualCents),
      juros_capitalizados_carencia: centsToFixed(sim.jurosCarenciaCents),
      saldo_apos_carencia: centsToFixed(sim.saldoPosCarenciaCents),
      primeira_parcela: centsToFixed(sim.primeiraParcelaCents),
      ultima_parcela: centsToFixed(sim.ultimaParcelaCents),
      total_juros: centsToFixed(sim.totalJurosCents),
      total_iof_estimado: centsToFixed(sim.iofCents),
      total_pago: centsToFixed(sim.totalPagoCents),
      economia_vs_mercado_brl: centsToFixed(economiaCents),
      resumo_amortizacao: sim.resumo,
    };
  }

  // 1) ProCred 360
  const procredFatMaxCents = toCents(cred.procred_faturamento_max_anual);
  const procredTetoOpCents = toCents(cred.procred_teto_operacao);
  const procredPctNum = liderancaFem ? 50n : 30n;
  const procredAnualCents = selicCents + toCents(cred.procred_spread_anual_max_pct);
  const procredPpm = annualPctCentsToMonthlyPpm(procredAnualCents);

  const procredElegivel =
    (porte === "mei" || porte === "me_ate_360k") && fatCents <= procredFatMaxCents;
  let procredMotivo = null;
  let procredLimiteCents = 0n;
  if (!procredElegivel) {
    procredMotivo =
      "ProCred 360 restrito a MEI e Microempresas com faturamento anual de até " +
      `${formatBrlFromCents(procredFatMaxCents)} (Lei nº 14.995/2024).`;
  } else {
    const rawLim = divHalfUpNonNegBig(fatCents * procredPctNum, 100n);
    procredLimiteCents = procredTetoOpCents < rawLim ? procredTetoOpCents : rawLim;
  }

  const linhaProcred = buildLine(
    "procred_360",
    "ProCred 360 (Programa Acredita)",
    procredElegivel,
    procredMotivo,
    procredLimiteCents,
    procredAnualCents,
    procredPpm,
    cred.procred_prazo_max_meses,
    cred.procred_carencia_max_meses,
    true,
  );

  // 2) Pronampe / FGO
  const pronampeFatMaxCents = toCents(cred.pronampe_faturamento_max_anual);
  const pronampeAnualCents = selicCents + toCents(cred.pronampe_spread_anual_max_pct);
  const pronampePpm = annualPctCentsToMonthlyPpm(pronampeAnualCents);

  const rawPronampeLim = divHalfUpNonNegBig(fatCents * 30n, 100n);
  const pronampeLimiteCents =
    rawPronampeLim > saldoPronampeCents ? rawPronampeLim - saldoPronampeCents : 0n;
  const pronampeElegivel = fatCents <= pronampeFatMaxCents && pronampeLimiteCents > 0n;
  let pronampeMotivo = null;
  if (fatCents > pronampeFatMaxCents) {
    pronampeMotivo =
      `Faturamento supera o teto do Pronampe (${formatBrlFromCents(pronampeFatMaxCents)}).`;
  } else if (pronampeLimiteCents <= 0n) {
    pronampeMotivo =
      "Limite de 30% do faturamento anual já integralmente comprometido pelo saldo " +
      "devedor Pronampe informado.";
  }

  const linhaPronampe = buildLine(
    "pronampe",
    "Pronampe / FGO (Garantia União)",
    pronampeElegivel,
    pronampeMotivo,
    pronampeLimiteCents,
    pronampeAnualCents,
    pronampePpm,
    cred.pronampe_prazo_max_meses,
    cred.pronampe_carencia_max_meses,
    true,
  );

  // 3) Capital de Giro Bancário
  const linhaMercado = buildLine(
    "capital_giro_mercado",
    "Capital de Giro Bancário (Mercado)",
    true,
    null,
    desejadoCents,
    mercadoAnualCents,
    mercadoMonthlyPpm,
    60,
    12,
    false,
  );

  const linhas = [linhaProcred, linhaPronampe, linhaMercado];
  const rankTie = { procred_360: 0, pronampe: 1, capital_giro_mercado: 2 };
  const eligibleLines = linhas.filter((l) => l.elegivel);
  let bestLine = eligibleLines[0];
  for (const cand of eligibleLines) {
    const candCet = toCents(cand.cet_anual_aproximado_pct);
    const bestCet = toCents(bestLine.cet_anual_aproximado_pct);
    if (candCet < bestCet || (candCet === bestCet && rankTie[cand.codigo] < rankTie[bestLine.codigo])) {
      bestLine = cand;
    }
  }
  let econMaxCents = 0n;
  for (const line of eligibleLines) {
    const ec = toCents(line.economia_vs_mercado_brl);
    if (ec > econMaxCents) econMaxCents = ec;
  }

  const alertas = [];
  if (pedidoTaxaAntecipada) {
    alertas.push(
      "GOLPE DETECTADO (TAXA ANTECIPADA): nenhum banco oficial ou programa do Governo " +
        "(ProCred 360 / Pronampe) cobra depósito prévio, seguro fiança via Pix ou taxa de " +
        "liberação para aprovar empréstimo.",
    );
  }
  alertas.push(
    "Aviso anti-golpe: compartilhe seu faturamento apenas diretamente no Portal e-CAC " +
      "(.gov.br) e negocie exclusivamente nos canais oficiais do banco habilitado.",
  );
  if (liderancaFem && linhaProcred.elegivel) {
    alertas.push(
      "CONDIÇÃO ESPECIAL MULHERES EMPREENDEDORAS: teto do ProCred 360 ampliado de 30% " +
        "para 50% do faturamento anual (limite calculado de " +
        `${formatBrlFromCents(toCents(linhaProcred.limite_maximo_linha))}).`,
    );
  }
  if (carenciaMeses > 0) {
    alertas.push(
      `Efeito da carência (${carenciaMeses} meses): durante a carência sem pagamento ` +
        "de parcela, os juros são capitalizados mensalmente ao saldo devedor antes da 1ª " +
        "amortização.",
    );
  }
  if (!linhaProcred.elegivel && linhaPronampe.elegivel) {
    alertas.push(
      "ProCred 360 indisponível para este porte/faturamento: o Pronampe passa a ser a " +
        "melhor linha oficial subsidiada com garantia do FGO.",
    );
  }
  if (
    (linhaProcred.elegivel && linhaProcred.limitado_pelo_teto_linha) ||
    (linhaPronampe.elegivel && linhaPronampe.limitado_pelo_teto_linha)
  ) {
    alertas.push(
      "Valor solicitado superior ao teto de pelo menos uma linha oficial: a simulação " +
        "respeitou automaticamente o limite legal elegível pelo faturamento.",
    );
  }

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    porte,
    sistema,
    taxa_selic_utilizada_pct: centsToFixed(selicCents),
    taxa_mercado_mensal_utilizada_pct: centsToFixed(mercadoAmCents),
    melhor_linha_codigo: bestLine.codigo,
    melhor_linha_nome: bestLine.nome,
    economia_maxima_vs_mercado_brl: centsToFixed(econMaxCents),
    linhas,
    checklist_ecac_compartilhamento: [...CHECKLIST_ECAC],
    alerta_golpe_taxa_antecipada: pedidoTaxaAntecipada,
    alertas,
    prazos: [
      {
        descricao: "Prazo máximo de amortização do ProCred 360 (até 12 meses de carência)",
        prazo_quantidade: cred.procred_prazo_max_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Lei nº 14.995/2024 e regulamentação operacional do FGO/Acredita",
      },
      {
        descricao: "Prazo máximo de amortização do Pronampe (até 11 meses de carência)",
        prazo_quantidade: cred.pronampe_prazo_max_meses,
        unidade: "meses",
        data_limite: null,
        base_legal: "Lei nº 13.999/2020, art. 3º",
      },
    ],
    passos_praticos: [
      {
        ordem: 1,
        canal: "Portal e-CAC da Receita Federal (Compartilhamento Faturamento)",
        acao:
          "Autorizar o compartilhamento de dados da DASN-SIMEI ou PGDAS-D no módulo " +
          "'Pronampe / ProCred 360' do e-CAC antes de solicitar a proposta no banco.",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro", "Última DASN-SIMEI ou PGDAS-D"],
        url_oficial: "https://cav.receita.fazenda.gov.br/",
      },
      {
        ordem: 2,
        canal: "Programa Acredita / Bancos Públicos, Privados e Cooperativas Habilitadas",
        acao:
          "Solicitar proposta formal comparando o Custo Efetivo Total (CET) no contrato e " +
          "dispensando qualquer venda casada de seguros ou títulos de capitalização.",
        documentos_sugeridos: ["CCMEI ou Contrato Social", "Protocolo de autorização e-CAC"],
        url_oficial: "https://www.gov.br/memp/pt-br/programa-acredita",
      },
    ],
    fundamento_legal: [
      {
        norma: "Lei nº 14.995/2024 (Programa Acredita / ProCred 360)",
        dispositivo: "Taxa máxima Selic + 5% a.a., 30% (ou 50% liderança feminina) até R$ 150k",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14995.htm",
        resumo:
          "Institui crédito com garantia do FGO para MEIs e microempresas com receita bruta " +
          "anual de até R$ 360 mil.",
      },
      {
        norma: "Lei nº 13.999/2020 (Pronampe / FGO)",
        dispositivo: "Art. 2º e art. 3º (até 30% do faturamento e Selic + 6% a.a.)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13999.htm",
        resumo:
          "Linha permanente garantida pelo FGO para capital de giro e investimento de MEs " +
          "e EPPs até R$ 4,8 milhões/ano.",
      },
      {
        norma: "Decreto nº 6.306/2007 (Regulamento do IOF)",
        dispositivo: "Art. 7º (IOF adicional 0,38% + alíquota diária reduzida Simples até 30k)",
        url_oficial: "https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
        resumo:
          "Define a incidência de IOF em operações de crédito PJ e alíquota diária reduzida " +
          "para optantes do Simples Nacional em operações até R$ 30 mil.",
      },
    ],
    aviso_legal: AVISO_LEGAL_MEI,
  };
}

const GUIA_URL_QUERO_SER_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/quero-ser-mei";
const GUIA_URL_ALTERAR_MEI =
  "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/atualizacao-cadastral-de-mei";
const GUIA_URL_BAIXAR_MEI =
  "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/baixa-de-mei";
const GUIA_URL_REDESIM = "https://www.gov.br/empresas-e-negocios/pt-br/redesim";
const GUIA_URL_PGMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao";
const GUIA_URL_DASN_SIMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao";
const GUIA_URL_DESENQ_SIMEI =
  "https://www8.receita.fazenda.gov.br/SimplesNacional/Servicos/Grupo.aspx?grp=t&area=2";
const GUIA_URL_NFSE = "https://www.nfse.gov.br/EmissorNacional";
const GUIA_URL_REGULARIZE = "https://www.regularize.pgfn.gov.br/";
const GUIA_URL_GOVBR_CONTA = "https://www.gov.br/governodigital/pt-br/identidade/conta-gov-br";
const GUIA_URL_LC123 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm";
const GUIA_URL_CGSN140 = "https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278";
const GUIA_URL_CTN = "https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm";

const GUIA_SINAIS_DE_GOLPE = [
  "Anúncio patrocinado levando para site terminado em .com, .com.br, .net ou .org imitando cores e brasão do governo.",
  "Cobrança via Pix, boleto ou cartão de R$ 150,00 a R$ 500,00 para formalizar, alterar CNAE/endereço, desenquadrar ou emitir baixa do MEI.",
  "E-mail, SMS ou WhatsApp cobrando 'Taxa Associativa', 'Contribuição Sindical Obrigatória' ou 'Registro Empresarial' após abrir ou alterar o CNPJ.",
  "Solicitação de senha da conta Gov.br ou envio de código SMS para terceiros por chat ou telefone.",
  "Guia DAS fora do PGMEI oficial: confira sempre o endereço terminado em .gov.br antes de gerar ou pagar qualquer boleto.",
];

export function evaluateGuiaOperacaoMei(input, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);
  const operacao = ["abrir_mei", "alterar_mei", "migrar_mei_para_me", "baixar_mei"].includes(input?.operacao)
    ? input.operacao
    : "abrir_mei";
  const possuiEmpregado = Boolean(input?.possui_empregado);
  const possuiDividasDas = Boolean(input?.possui_dividas_das);
  const possuiInscricao = Boolean(input?.possui_inscricao_municipal_ou_estadual);
  const recebeuCobranca = Boolean(input?.recebeu_cobranca_taxa_abertura_ou_baixa);
  const valorTaxaCents = toCents(input?.valor_taxa_cobrada_brl ?? "0.00");
  if (valorTaxaCents < 0n) {
    throw new Error("valor_taxa_cobrada_brl não pode ser negativo.");
  }

  const alertaGolpeAtivo = recebeuCobranca || valorTaxaCents > 0n;
  let mensagemAntigolpe;
  if (alertaGolpeAtivo && valorTaxaCents > 0n) {
    mensagemAntigolpe =
      `GOLPE CONFIRMADO: NÃO pague a cobrança de ${formatBrlFromCents(valorTaxaCents)}! Abrir, alterar ou baixar o MEI e solicitar o desenquadramento SIMEI tem custo oficial de R$ 0,00 no Portal do Empreendedor (.gov.br).`;
  } else if (alertaGolpeAtivo) {
    mensagemAntigolpe =
      "GOLPE DETECTADO: Desconsidere boletos, links patrocinados ou taxas privadas de intermediação/contribuição associativa. Todo o procedimento oficial do MEI no Portal .gov.br custa R$ 0,00.";
  } else {
    mensagemAntigolpe =
      "Navegação segura: utilize exclusivamente endereços terminados em .gov.br com sua conta Gov.br (Prata ou Ouro). Sites privados cobram R$ 200 a R$ 500 por algo gratuito.";
  }

  const retencaoDocumental = [
    {
      documento: "Guias DAS pagas e comprovantes de parcelamento PGMEI/PGFN",
      prazo_guarda_anos: 5,
      base_legal: "CTN art. 173 e 174; Res. CGSN nº 140/2018",
      observacao:
        "Guarde por 5 anos contados do primeiro dia do exercício seguinte para comprovar contribuição INSS e evitar cobrança em duplicidade.",
    },
    {
      documento: "DASN-SIMEI (anual e Extinção) + Relatórios Mensais (Anexo X)",
      prazo_guarda_anos: 5,
      base_legal: "Res. CGSN nº 140/2018, art. 106 e art. 109",
      observacao:
        "Mantenha recibos de entrega e relatórios mensais com notas de compras e vendas arquivados em PDF/nuvem.",
    },
    {
      documento: "Notas Fiscais de venda/serviço (NFS-e/NF-e) e compras",
      prazo_guarda_anos: 5,
      base_legal: "LC nº 123/2006, art. 26 par. 1º",
      observacao:
        "Necessário para comprovar receita dentro do teto e compras abaixo de 80% da receita bruta.",
    },
    {
      documento: "CCMEI, Certidão de Baixa ou Termo de Desenquadramento SIMEI",
      prazo_guarda_anos: 5,
      base_legal: "LC nº 123/2006, art. 4º; Res. CGSIM nº 48/2018",
      observacao:
        "Comprova abertura, alterações cadastrais ou data exata da baixa na RFB; recomenda-se guarda permanente.",
    },
  ];
  if (possuiEmpregado) {
    retencaoDocumental.push({
      documento: "eSocial, guias FGTS, recibos salariais, férias e rescisão",
      prazo_guarda_anos: 5,
      base_legal: "CF art. 7º XXIX; Lei nº 8.036/1990 (STF ARE 709.212)",
      observacao:
        "Prazo trabalhista de 5 anos após o desligamento (rescisão deve ocorrer no eSocial antes de baixar o CNPJ).",
    });
  }

  const alertas = [];
  if (alertaGolpeAtivo) {
    alertas.push(
      "GOLPE ATIVO: Feche sites não terminados em .gov.br, não pague boletos de intermediários e confira suas obrigações diretamente no Portal do Empreendedor.",
    );
  }

  let tituloFluxo;
  let requerContador;
  let portalPrincipal;
  let requisitos;
  let prazos;
  let passos;

  if (operacao === "abrir_mei") {
    tituloFluxo = "Abrir MEI (Formalização Gratuita 100% Online)";
    requerContador = false;
    portalPrincipal = GUIA_URL_QUERO_SER_MEI;
    requisitos = [
      "Conta Gov.br com selo Prata ou Ouro (validação facial ou banco credenciado).",
      "Título de eleitor ou número dos recibos de IRPF dos últimos 2 anos.",
      "Conferência prévia das ocupações permitidas no Anexo XI e da regra municipal de alvará.",
      "Não ser titular, sócio ou administrador de outra empresa, nem servidor federal.",
    ];
    prazos = [
      {
        descricao: "Vencimento do primeiro DAS mensal após a abertura",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 40 (dia 20 do mês seguinte)",
      },
      {
        descricao: "Entrega da primeira DASN-SIMEI anual (ano seguinte à abertura)",
        prazo_quantidade: 5,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018, art. 109 (até 31 de maio do ano seguinte)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal Gov.br - Conta Prata ou Ouro",
        acao: "Elevar o nível da conta Gov.br para Prata ou Ouro pelo app Gov.br ou internet banking antes de iniciar a inscrição.",
        documentos_sugeridos: ["CPF", "Biometria facial no app Gov.br ou banco"],
        url_oficial: GUIA_URL_GOVBR_CONTA,
      },
      {
        ordem: 2,
        canal: "Portal do Empreendedor (.gov.br) - Quero ser MEI",
        acao: "Preencher ocupações principal e secundárias (até 15 secundárias do Anexo XI), endereço e emitir na hora o CNPJ e o CCMEI com custo R$ 0,00.",
        documentos_sugeridos: ["CEP residencial/comercial", "Código da ocupação Anexo XI"],
        url_oficial: GUIA_URL_QUERO_SER_MEI,
      },
      {
        ordem: 3,
        canal: "Emissor Nacional NFS-e (.gov.br) / SEFAZ Estadual",
        acao: "Habilitar o Emissor Nacional de NFS-e (se serviços — novo layout pós-07/12/2026, NT 009; cancelamento gratuito em nfse.gov.br/EmissorNacional) ou credenciar NF-e na SEFAZ estadual (se comércio) e baixar os DAS apenas no PGMEI.",
        documentos_sugeridos: ["CCMEI em PDF"],
        url_oficial: GUIA_URL_NFSE,
      },
    ];
    alertas.push(
      "Abertura gratuita: a inscrição e o CCMEI saem imediatamente sem pagamento de nenhuma taxa; o único tributo oficial passa a ser o DAS mensal a partir do mês da abertura.",
    );
    if (possuiDividasDas) {
      alertas.push(
        "Histórico de dívidas de CNPJ anterior: regularize eventuais pendências no PGMEI ou PGFN Regularize em paralelo para manter CND negativa.",
      );
    }
  } else if (operacao === "alterar_mei") {
    tituloFluxo = "Alterar Dados do MEI (CNAE, Endereço, Telefone ou Nome Fantasia)";
    requerContador = false;
    portalPrincipal = GUIA_URL_ALTERAR_MEI;
    requisitos = [
      "Conta Gov.br Prata ou Ouro do titular do MEI.",
      "Código correto das novas ocupações do Anexo XI (até 1 principal + 15 secundárias).",
      "Verificação prévia na prefeitura se mudança de endereço ou atividade exige alvará.",
    ];
    prazos = [
      {
        descricao: "Atualização imediata do CCMEI e cadastro CNPJ/Redesim",
        prazo_quantidade: 1,
        unidade: "dias_uteis",
        data_limite: null,
        base_legal: "Res. CGSIM nº 48/2018 (alteração cadastral eletrônica integrada)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Empreendedor (.gov.br) - Atualização Cadastral",
        acao: "Acessar 'Já sou MEI' -> 'Atualização Cadastral' -> 'Alterar dados' com Gov.br e atualizar CNAEs, endereço, capital social ou nome fantasia.",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro", "CEP do novo endereço"],
        url_oficial: GUIA_URL_ALTERAR_MEI,
      },
      {
        ordem: 2,
        canal: "Redesim / Cadastro Municipal ou Estadual",
        acao: "Conferir na Redesim e na prefeitura/SEFAZ se a troca de CNAE ou endereço altera enquadramento de ISS/ICMS ou exige atualização do alvará.",
        documentos_sugeridos: ["Novo CCMEI atualizado"],
        url_oficial: GUIA_URL_REDESIM,
      },
      {
        ordem: 3,
        canal: "Emissor Nacional NFS-e (.gov.br)",
        acao: "Se houver inclusão de serviços, conferir cTribNac e cNBS habilitados no novo layout pós-07/12/2026 (NT 009; MEI usa opSimpNac = 2). Erros e cancelamentos ('Notas Emitidas > Cancelar NFS-e') são feitos gratuitamente em nfse.gov.br/EmissorNacional.",
        documentos_sugeridos: ["CNAE/Anexo XI atualizado no CCMEI"],
        url_oficial: GUIA_URL_NFSE,
      },
    ];
    if (possuiInscricao) {
      alertas.push(
        "Inscrição Municipal/Estadual ativa: após salvar no Portal do Empreendedor, verifique a sincronização automática na Prefeitura e na SEFAZ antes de emitir notas.",
      );
    }
    if (possuiDividasDas) {
      alertas.push(
        "Débitos no DAS não bloqueiam alterações cadastrais no Portal do Empreendedor, mas devem ser regularizados no PGMEI.",
      );
    }
  } else if (operacao === "migrar_mei_para_me") {
    tituloFluxo = "Migrar de MEI para ME (Desenquadramento SIMEI + Simples Nacional)";
    requerContador = true;
    portalPrincipal = GUIA_URL_DESENQ_SIMEI;
    requisitos = [
      "Apuração do motivo (opção voluntária, excesso, ocupação vedada, filial ou sócio).",
      "Código de acesso do Simples Nacional ou conta Gov.br com nível Prata/Ouro.",
      "Contratação de contabilidade obrigatória após sair do MEI (LC 123 art. 27).",
    ];
    prazos = [
      {
        descricao: "Comunicação obrigatória de desenquadramento SIMEI por fato superveniente ou excesso de receita",
        prazo_quantidade: 1,
        unidade: "meses",
        data_limite: null,
        base_legal: "LC nº 123/2006 art. 18-A par. 7º (até o último dia útil do mês subsequente ao evento)",
      },
      {
        descricao: "Início da apuração mensal no PGDAS-D como Microempresa",
        prazo_quantidade: 20,
        unidade: "dias_corridos",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 (vencimento até o dia 20 do mês seguinte)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Simples Nacional (.gov.br) - Desenquadramento SIMEI",
        acao: "Acessar 'SIMEI - Serviços' -> 'Desenquadramento do SIMEI' e registrar o motivo oficial (por opção ou obrigatório). O protocolo no portal custa R$ 0,00.",
        documentos_sugeridos: ["Conta Gov.br ou Certificado Digital"],
        url_oficial: GUIA_URL_DESENQ_SIMEI,
      },
      {
        ordem: 2,
        canal: "Redesim / Junta Comercial (.gov.br)",
        acao: "Atualizar o porte para ME (Microempresa) e o requerimento de empresário ou contrato social (SLU) na Junta Comercial com apoio contábil.",
        documentos_sugeridos: ["Termo de Desenquadramento do SIMEI", "Documento societário"],
        url_oficial: GUIA_URL_REDESIM,
      },
      {
        ordem: 3,
        canal: "Receita Federal - PGDAS-D e Certificado Digital",
        acao: "Transmitir a DASN-SIMEI referente ao período ainda como MEI e iniciar a apuração mensal no PGDAS-D (Anexos I a V).",
        documentos_sugeridos: ["Livro-Caixa Anexo X do período MEI", "DASN-SIMEI"],
        url_oficial: GUIA_URL_DASN_SIMEI,
      },
    ];
    alertas.push(
      "O pedido no Portal do Simples Nacional custa R$ 0,00, porém a partir dos efeitos da migração para ME torna-se obrigatória a escrituração contábil/PGDAS-D com contador e eventual emissão de e-CNPJ.",
    );
    if (possuiEmpregado) {
      alertas.push(
        "Empregado ativo na migração: atualize o cadastro do trabalhador e alíquotas no eSocial do regime ME sem rescindir contratos vigentes.",
      );
    }
    if (possuiDividasDas) {
      alertas.push(
        "Pendências de DAS do período MEI permanecem exigíveis e podem impedir permanência no Simples Nacional se houver edital de exclusão.",
      );
    }
  } else {
    tituloFluxo = "Baixar / Encerrar MEI Definitivamente (Extinção + DASN Especial)";
    requerContador = false;
    portalPrincipal = GUIA_URL_BAIXAR_MEI;
    requisitos = [
      "Conta Gov.br Prata ou Ouro vinculada ao CPF do titular.",
      "Apuração do faturamento total do ano até a data da baixa para a DASN Especial.",
      possuiEmpregado
        ? "Quitação e rescisão no eSocial caso haja empregado registrado."
        : "Confirmação de ausência de vínculo empregatício ativo no eSocial.",
    ];
    prazos = [
      {
        descricao: "DASN-SIMEI Especial (Extinção) se baixado entre Maio e Dezembro",
        prazo_quantidade: 1,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 art. 109 par. 1º I (último dia do mês seguinte ao evento)",
      },
      {
        descricao: "DASN-SIMEI Especial (Extinção) se baixado entre Janeiro e Abril",
        prazo_quantidade: 6,
        unidade: "meses",
        data_limite: null,
        base_legal: "Res. CGSN nº 140/2018 art. 109 par. 1º II (até 30 de junho)",
      },
    ];
    passos = [
      {
        ordem: 1,
        canal: "Portal do Empreendedor (.gov.br) - Baixa de MEI",
        acao: "Acessar 'Já sou MEI' -> 'Baixa da Empresa', autenticar com Gov.br Prata/Ouro, confirmar o encerramento definitivo e salvar a Certidão de Baixa (CCMEI).",
        documentos_sugeridos: ["Conta Gov.br Prata/Ouro"],
        url_oficial: GUIA_URL_BAIXAR_MEI,
      },
      {
        ordem: 2,
        canal: "Portal DASN-SIMEI (.gov.br) - Declaração de Situação Especial (Extinção)",
        acao: "Entregar obrigatoriamente a DASN-SIMEI marcando 'Situação Especial (Extinção)' com a receita até a data da baixa para evitar multa MAED.",
        documentos_sugeridos: ["Total de receitas até a baixa (Anexo X)", "Certidão de Baixa"],
        url_oficial: GUIA_URL_DASN_SIMEI,
      },
      {
        ordem: 3,
        canal: "PGMEI / PGFN Regularize (.gov.br)",
        acao: "Emitir ou parcelar guias DAS remanescentes dos meses anteriores à baixa; os débitos seguem vinculados ao CPF do titular após a extinção.",
        documentos_sugeridos: ["Certidão de Baixa", "Guias pendentes PGMEI"],
        url_oficial: possuiDividasDas ? GUIA_URL_REGULARIZE : GUIA_URL_PGMEI,
      },
    ];
    if (possuiDividasDas) {
      alertas.push(
        "ATENÇÃO DÍVIDAS DAS: Débitos em aberto NÃO impedem a baixa gratuita do CNPJ, porém NÃO são apagados pela extinção e passam a ser cobrados diretamente no CPF do titular (PGMEI / PGFN Regularize).",
      );
    }
    if (possuiEmpregado) {
      alertas.push(
        "ATENÇÃO EMPREGADO ATIVO: Formalize a rescisão trabalhista, pague guias de FGTS/INSS e encerre o vínculo no eSocial antes ou na data da baixa do MEI.",
      );
    }
    if (possuiInscricao) {
      alertas.push(
        "Inscrição Municipal/Estadual: confira com a Prefeitura e SEFAZ se a baixa integrada pela Redesim encerrou também a inscrição local sem pendências.",
      );
    }
  }

  const fundamento = [
    {
      norma: "Lei Complementar nº 123/2006 (Estatuto ME/EPP e SIMEI)",
      dispositivo: "Art. 4º par. 3º e 3º-A (isenção de taxas de abertura/alteração/baixa)",
      url_oficial: GUIA_URL_LC123,
      resumo: "Proíbe a cobrança de taxas, emolumentos e demais custos no registro, alteração e baixa do MEI.",
    },
    {
      norma: "Resolução CGSN nº 140/2018 (Regulamento Simples Nacional / SIMEI)",
      dispositivo: "Art. 106, art. 109 e art. 115 (DASN normal/extinção e saída)",
      url_oficial: GUIA_URL_CGSN140,
      resumo: "Define obrigações acessórias, prazos da DASN-SIMEI de situação especial e regras de guarda documental.",
    },
    {
      norma: "Código Tributário Nacional - Lei nº 5.172/1966",
      dispositivo: "Art. 173 e art. 174 (decadência e prescrição quinquenal)",
      url_oficial: GUIA_URL_CTN,
      resumo: "Fixa o prazo de 5 anos para constituição e cobrança de créditos tributários, justificando a guarda documental mínima.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: params.meta.provisional,
    operacao,
    titulo_fluxo: tituloFluxo,
    custo_oficial_portal_brl: "0.00",
    requer_contador: requerContador,
    portal_principal_url: portalPrincipal,
    alerta_golpe_ativo: alertaGolpeAtivo,
    mensagem_antigolpe: mensagemAntigolpe,
    sinais_de_golpe: [...GUIA_SINAIS_DE_GOLPE],
    requisitos_previos: requisitos,
    retencao_documental: retencaoDocumental,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
