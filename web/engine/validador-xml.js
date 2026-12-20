import {
  AVISO_LEGAL_MEI,
  toCents,
  centsToFixed,
  formatBrlFromCents,
  clampInt,
  normalizeNonNegCents,
  selectParams,
} from "./core.js";

const XML_MONO_NCM_PREFIXES = new Set([
  "2201",
  "2202",
  "2203",
  "2710",
  "3003",
  "3004",
  "3005",
  "3006",
  "3303",
  "3304",
  "3305",
  "3307",
  "3401",
  "4011",
  "4013",
  "8407",
  "8408",
  "8409",
  "8507",
  "8511",
  "8708",
]);
const XML_ST_CFOPS = new Set(["5401", "5403", "5404", "5405", "6401", "6403", "6404"]);
const XML_NORMAL_CFOPS = new Set(["5101", "5102", "5103", "6101", "6102"]);
const XML_MEI_VEDADO_CSOSNS = new Set(["101", "201", "202", "203"]);
const XML_ST_CSOSNS = new Set(["201", "202", "203", "500"]);
const XML_ST_CSTS = new Set(["10", "30", "60", "70"]);

const XML_REGIME_LABELS = {
  mei_das_fixo: "MEI (SIMEI - DAS Fixo)",
  me_simples_unificado: "ME Simples Nacional (DAS Unificado)",
  me_simples_hibrido: "ME Simples Hibrido (IBS/CBS por fora)",
  regime_normal: "Regime Normal (Lucro Presumido / Real)",
};

function cleanOptionalCode(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s !== "" ? s : null;
}

export function evaluateValidadorXml(rawInput, paramsPayload, referenceDate = null) {
  const params = selectParams(paramsPayload, referenceDate);

  const validTipos = ["nfe", "nfce", "nfse_nacional"];
  const tipoDoc = validTipos.includes(rawInput?.tipo_documento) ? rawInput.tipo_documento : "nfe";
  const validRegimes = [
    "mei_das_fixo",
    "me_simples_unificado",
    "me_simples_hibrido",
    "regime_normal",
  ];
  const regimeEmitente = validRegimes.includes(rawInput?.regime_emitente)
    ? rawInput.regime_emitente
    : "mei_das_fixo";
  const validDest = ["pf_consumidor", "pj_b2b", "orgao_publico", "exterior"];
  const tipoDestinatario = validDest.includes(rawInput?.tipo_destinatario)
    ? rawInput.tipo_destinatario
    : "pj_b2b";

  const anoComp = clampInt(rawInput?.ano_competencia, 2027, 2025, 2033);
  const hasCrtKey =
    rawInput !== null &&
    rawInput !== undefined &&
    Object.prototype.hasOwnProperty.call(rawInput, "crt_informado");
  let crtInformado = 4;
  if (hasCrtKey) {
    crtInformado =
      rawInput.crt_informado === null ||
      rawInput.crt_informado === undefined ||
      rawInput.crt_informado === ""
        ? null
        : clampInt(rawInput.crt_informado, 4, 1, 4);
  }

  const opSimpNac =
    rawInput?.op_simp_nac === null ||
    rawInput?.op_simp_nac === undefined ||
    rawInput?.op_simp_nac === ""
      ? null
      : clampInt(rawInput.op_simp_nac, 2, 1, 3);

  const cTribNac = cleanOptionalCode(rawInput?.c_trib_nac);
  const nbs = cleanOptionalCode(rawInput?.nbs);
  const issRetido = Boolean(rawInput?.iss_retido);
  const exportacao = Boolean(rawInput?.exportacao_servico);
  const possuiBlocoIbs = Boolean(rawInput?.possui_bloco_ibs_cbs);
  const cstIbs = cleanOptionalCode(rawInput?.cst_ibs_cbs);
  const cclassTrib = cleanOptionalCode(rawInput?.cclass_trib);

  let itensList;
  if (rawInput && Array.isArray(rawInput.itens)) {
    itensList = rawInput.itens.slice(0, 50).map((it) => {
      const hasCsosn = it && Object.prototype.hasOwnProperty.call(it, "csosn");
      const hasCstIcms = it && Object.prototype.hasOwnProperty.call(it, "cst_icms");
      const hasCstPis = it && Object.prototype.hasOwnProperty.call(it, "cst_pis_cofins");
      return {
        numero_item: it?.numero_item === undefined ? 1 : clampInt(it.numero_item, 1, 1, 990),
        ncm: it?.ncm === undefined ? "61091000" : String(it.ncm ?? "").trim(),
        cfop: it?.cfop === undefined ? "5102" : String(it.cfop ?? "5102").trim(),
        csosn: hasCsosn ? cleanOptionalCode(it.csosn) : "102",
        cst_icms: hasCstIcms ? cleanOptionalCode(it.cst_icms) : null,
        cst_pis_cofins: hasCstPis ? cleanOptionalCode(it.cst_pis_cofins) : "49",
        valor_item_c:
          it?.valor_item === undefined
            ? toCents("1000.00")
            : normalizeNonNegCents(it.valor_item, "0.00"),
        possui_icms_st: Boolean(it?.possui_icms_st),
        possui_grupo_ibs_cbs: Boolean(it?.possui_grupo_ibs_cbs),
      };
    });
  } else {
    itensList = [
      {
        numero_item: 1,
        ncm: "61091000",
        cfop: "5102",
        csosn: "102",
        cst_icms: null,
        cst_pis_cofins: "49",
        valor_item_c: toCents("1000.00"),
        possui_icms_st: false,
        possui_grupo_ibs_cbs: false,
      },
    ];
  }

  const itensAtivos = tipoDoc === "nfe" || tipoDoc === "nfce" ? itensList : [];
  const somaItensC = itensAtivos.reduce((acc, it) => acc + it.valor_item_c, 0n);
  const hasExplicitValor =
    rawInput?.valor_total_documento !== undefined &&
    rawInput?.valor_total_documento !== null &&
    rawInput?.valor_total_documento !== "";
  const valorDocC = hasExplicitValor
    ? normalizeNonNegCents(rawInput.valor_total_documento, "0.00")
    : somaItensC;

  const diags = [];
  const pushDiag = ({
    codigo,
    categoria,
    severidade,
    item_referencia = null,
    titulo,
    detalhe,
    recomendacao,
    base_legal,
  }) => {
    diags.push({
      codigo,
      categoria,
      severidade,
      item_referencia,
      titulo,
      detalhe,
      recomendacao,
      base_legal,
    });
  };

  // 1) Consistencia de regime / CRT / opSimpNac
  if (tipoDoc === "nfe" || tipoDoc === "nfce") {
    if (regimeEmitente === "mei_das_fixo") {
      if (crtInformado === null) {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> ausente no XML NF-e/NFC-e",
          detalhe:
            "Nao foi encontrado <CRT> no bloco <emit>. Desde a NT 2024.001, " +
            "emitente MEI deve informar CRT = 4.",
          recomendacao: "Preencher <CRT>4</CRT> no cadastro fiscal do emissor.",
          base_legal: "Ajuste SINIEF 03/2024 e NT NF-e 2024.001",
        });
      } else if (crtInformado !== 4) {
        pushDiag({
          codigo: "CRT_MEI_DEVE_SER_4",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `MEI informou CRT = ${crtInformado} (esperado CRT = 4)`,
          detalhe:
            `Documento de emitente MEI com CRT=${crtInformado}. ` +
            "A SEFAZ exige CRT=4 especifico para MEI (SIMEI), evitando " +
            "rejeicoes e classificacao incorreta como Simples Nacional ME.",
          recomendacao: "Alterar o Codigo de Regime Tributario no emissor para CRT = 4 (MEI).",
          base_legal: "NT NF-e 2024.001 e Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_MEI_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 4 compativel com emitente MEI",
          detalhe: "Emitente identificado corretamente como MEI (CRT = 4).",
          recomendacao: "Manter CRT = 4 enquanto enquadrado no SIMEI.",
          base_legal: "NT NF-e 2024.001",
        });
      }
    } else if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
      if (crtInformado === 4) {
        pushDiag({
          codigo: "CRT_4_EXCLUSIVO_MEI",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "ME do Simples Nacional usou CRT = 4 (exclusivo MEI)",
          detalhe:
            "CRT = 4 e exclusivo para MEI. Microempresa optante pelo Simples " +
            "Nacional deve emitir com CRT = 1 (ou CRT = 2 se acima do sublimite).",
          recomendacao: "Corrigir para CRT = 1 no emissor apos desenquadramento do MEI.",
          base_legal: "NT NF-e 2024.001 e LC 123/2006",
        });
      } else if (crtInformado === 3) {
        pushDiag({
          codigo: "CRT_3_INCOMPATIVEL_SIMPLES",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "CRT = 3 (Regime Normal) em emitente do Simples Nacional",
          detalhe:
            "Emitente informado como ME do Simples Nacional esta com CRT = 3 " +
            "(Lucro Presumido/Real), gerando destaque/CST incompativel.",
          recomendacao: "Ajustar para CRT = 1 (Simples Nacional) antes da transmissao.",
          base_legal: "Ajuste SINIEF 07/2005 e Res. CGSN 140/2018",
        });
      } else if (crtInformado === 2) {
        pushDiag({
          codigo: "CRT_2_EXCEDE_SUBLIMITE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "CRT = 2 (Simples com excesso de sublimite R$ 3,6M)",
          detalhe:
            "CRT = 2 indica recolhimento de ICMS fora do DAS por estouro do " +
            "sublimite estadual (R$ 3,6 milhoes).",
          recomendacao: "Confirmar RBT12 para validar se nao houve retorno ao CRT = 1.",
          base_legal: "LC 123/2006 art. 19 e art. 20",
        });
      } else if (crtInformado === 1) {
        pushDiag({
          codigo: "CRT_SIMPLES_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 1 coerente com ME optante pelo Simples Nacional",
          detalhe: "Codigo de Regime Tributario 1 valido para Simples Nacional.",
          recomendacao: "Manter CRT = 1 abaixo do sublimite estadual de R$ 3,6M.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> nao localizada no XML",
          detalhe: "Esperado CRT = 1 para ME optante pelo Simples Nacional.",
          recomendacao: "Informar <CRT>1</CRT> no grupo <emit>.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }
    } else {
      if (crtInformado === 1 || crtInformado === 4) {
        pushDiag({
          codigo: "CRT_SIMPLES_EM_REGIME_NORMAL",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `CRT = ${crtInformado} incompativel com Regime Normal`,
          detalhe:
            "Empresas fora do Simples Nacional (Presumido/Real) devem informar CRT = 3.",
          recomendacao: "Alterar <CRT> para 3 no cadastro fiscal.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (crtInformado === 3) {
        pushDiag({
          codigo: "CRT_NORMAL_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "CRT = 3 coerente com Regime Normal",
          detalhe: "Emitente identificado corretamente em Regime Normal (CRT = 3).",
          recomendacao: "Manter CST de ICMS/PIS/COFINS do Regime Normal.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else {
        pushDiag({
          codigo: "CRT_AUSENTE",
          categoria: "regime_crt",
          severidade: "alerta",
          titulo: "Tag <CRT> ausente ou divergente para Regime Normal",
          detalhe: "Esperado <CRT>3</CRT> para Lucro Presumido ou Real.",
          recomendacao: "Confirmar <CRT>3</CRT> no arquivo XML.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }
    }
  } else {
    if (regimeEmitente === "mei_das_fixo") {
      if (opSimpNac !== null && opSimpNac !== 2) {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_MEI",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `NFS-e MEI informou opSimpNac = ${opSimpNac} (esperado 2 = SIMEI)`,
          detalhe:
            "No layout do Padrao Nacional da NFS-e/DPS, opSimpNac = 2 " +
            "identifica o optante pelo SIMEI (MEI), enquanto 3 e ME/EPP.",
          recomendacao: "Ajustar <opSimpNac>2</opSimpNac> no grupo <regTrib> da DPS.",
          base_legal: "Layout Padrao Nacional NFS-e (CGNFS-e / LC 214/2025)",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento NFS-e compativel com MEI (opSimpNac = 2)",
          detalhe: "Indicador de optante SIMEI consistente na NFS-e Nacional.",
          recomendacao: "Confirmar parametrizacao SIMEI no Emissor Nacional gov.br.",
          base_legal: "Res. CGSN 140/2018 e CGSN 195/2026",
        });
      }
    } else if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
      if (opSimpNac === 2) {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_ME",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "ME informou opSimpNac = 2 (exclusivo MEI)",
          detalhe:
            "Microempresa fora do SIMEI deve declarar opSimpNac = 3 " +
            "(Optante ME/EPP) na NFS-e Padrao Nacional.",
          recomendacao: "Atualizar cadastro da DPS para opSimpNac = 3.",
          base_legal: "Layout Padrao Nacional NFS-e (CGNFS-e)",
        });
      } else if (opSimpNac === 1) {
        pushDiag({
          codigo: "NFSE_NAO_OPTANTE_SIMPLES",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: "opSimpNac = 1 (Nao Optante) em NFS-e do Simples Nacional",
          detalhe: "Microempresa optante pelo Simples deve preencher opSimpNac = 3.",
          recomendacao: "Corrigir <opSimpNac>3</opSimpNac> antes de transmitir a DPS.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento opSimpNac compativel com ME Simples Nacional",
          detalhe: "Grupo <regTrib> alinhado a Microempresa no Simples Nacional.",
          recomendacao: "Manter opSimpNac = 3 nas emissoes municipais/nacionais.",
          base_legal: "Res. CGSN 140/2018 e 190/2026",
        });
      }
    } else {
      if (opSimpNac === 2 || opSimpNac === 3) {
        pushDiag({
          codigo: "NFSE_REGIME_NORMAL_OP_ERRADO",
          categoria: "regime_crt",
          severidade: "erro",
          titulo: `Empresa Regime Normal informou opSimpNac = ${opSimpNac}`,
          detalhe: "Emitente fora do Simples deve usar opSimpNac = 1 (Nao Optante).",
          recomendacao: "Alterar <opSimpNac>1</opSimpNac> na DPS.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      } else {
        pushDiag({
          codigo: "NFSE_OP_SIMP_NAC_OK",
          categoria: "regime_crt",
          severidade: "ok",
          titulo: "Enquadramento NFS-e compativel com Regime Normal",
          detalhe: "Indicador nao optante alinhado ao Regime Normal.",
          recomendacao: "Verificar retencoes de PIS/COFINS/CSLL/ISS conforme tomador.",
          base_legal: "Layout Padrao Nacional NFS-e",
        });
      }
    }
  }

  let recMonoPuroC = 0n;
  let recStPuroC = 0n;
  let recAmbosC = 0n;
  let recIssRetidoC = 0n;
  let alertaBitributacao = false;

  // 2) NF-e / NFC-e item-level rules: CSOSN x CFOP + Monofasicos / ICMS-ST
  if (tipoDoc === "nfe" || tipoDoc === "nfce") {
    if (itensAtivos.length === 0) {
      pushDiag({
        codigo: "NFE_SEM_ITENS",
        categoria: "csosn_cfop",
        severidade: "alerta",
        titulo: "Nenhum item <det> informado para auditoria CFOP/CSOSN",
        detalhe:
          "Adicione ao menos 1 item (NCM, CFOP, CSOSN e CST PIS/COFINS) " +
          "ou carregue o XML NF-e/NFC-e completo localmente.",
        recomendacao: "Informar itens <det> para auditar bitributacao e rejeicoes.",
        base_legal: "Ajuste SINIEF 07/2005",
      });
    }
    for (const item of itensAtivos) {
      const itemValC = item.valor_item_c;
      const itemValBrl = formatBrlFromCents(itemValC);
      let itemHasCsosnIssue = false;

      if (regimeEmitente === "mei_das_fixo" && item.csosn && XML_MEI_VEDADO_CSOSNS.has(item.csosn)) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_CREDITO_VEDADO_MEI",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN ${item.csosn} vedado ao MEI (CRT=4)`,
          detalhe:
            `MEI (CRT=4) nao transfere credito de ICMS nem usa CSOSN ` +
            `${item.csosn} (permissao de credito/ST substituto).`,
          recomendacao: "Substituir por CSOSN 102 (tributado sem credito) ou 500 (ST).",
          base_legal: "NT NF-e 2024.001 e Res. CGSN 140/2018",
        });
      } else if (
        (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") &&
        item.csosn === null &&
        item.cst_icms !== null
      ) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CST_EM_VEZ_DE_CSOSN",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CST ${item.cst_icms} usado no Simples`,
          detalhe:
            "Empresas do Simples Nacional devem utilizar CSOSN (3 digitos) " +
            "e nao CST (2 digitos) de Regime Normal.",
          recomendacao: "Converter CST de ICMS para o CSOSN equivalente (101/102/500).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (
        regimeEmitente === "regime_normal" &&
        item.csosn !== null &&
        item.cst_icms === null
      ) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_EM_REGIME_NORMAL",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN ${item.csosn} em Regime Normal (CRT=3)`,
          detalhe: "Regime Normal (Presumido/Real) exige CST de 2 digitos.",
          recomendacao: "Substituir CSOSN por CST de ICMS (00, 10, 20, 40, 60 etc.).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      } else if (item.csosn === "900") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_900_GENERICO",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "alerta",
          titulo: `Item ${item.numero_item}: CSOSN 900 (Outros) em uso`,
          detalhe:
            "CSOSN 900 e generico e frequentemente bloqueia identificacao " +
            "automatica de ICMS-ST ou gera alertas em malhas estaduais.",
          recomendacao: "Prefira 102 (venda normal) ou 500 (mercadoria ja com ST).",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      if (XML_ST_CFOPS.has(item.cfop) && (item.csosn === "101" || item.csosn === "102")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_ST_COM_CSOSN_TRIBUTADO",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo:
            `Item ${item.numero_item}: CFOP ${item.cfop} (ST) com ` +
            `CSOSN ${item.csosn} (tributado normal)`,
          detalhe:
            `Conflito critico: CFOP ${item.cfop} indica Substituicao Tributaria, ` +
            `mas CSOSN ${item.csosn} marca tributacao integral de ICMS no DAS.`,
          recomendacao:
            "Se ja houve retencao anterior de ST, corrigir CSOSN para 500. " +
            "Se nao ha ST, corrigir CFOP para 5102.",
          base_legal: "Ajuste SINIEF 07/2005 e LC 123/2006 art. 18 § 4o-A",
        });
      } else if (XML_NORMAL_CFOPS.has(item.cfop) && item.csosn === "500") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_NORMAL_COM_CSOSN_500",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CFOP ${item.cfop} (sem ST) com CSOSN 500 (ST)`,
          detalhe:
            "CSOSN 500 exige operacao de contribuinte substituido " +
            "(CFOP 5405 na revenda interna com ST).",
          recomendacao:
            "Corrigir CFOP para 5405 se a mercadoria possui ICMS-ST anterior, " +
            "ou alterar CSOSN para 102 se nao houver ST.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      if (tipoDoc === "nfce" && item.cfop.startsWith("6")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "NFCE_CFOP_INTERESTADUAL",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: NFC-e (mod=65) com CFOP interestadual ${item.cfop}`,
          detalhe: "NFC-e e restrita a operacao presencial/interna no estado (CFOP 5xxx).",
          recomendacao: "Emitir NF-e modelo 55 para operacoes interestaduais (6xxx).",
          base_legal: "Ajuste SINIEF 19/2016 (NFC-e)",
        });
      }

      if (item.cfop.startsWith("6") && item.csosn === "101" && tipoDestinatario === "pf_consumidor") {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CSOSN_101_INTERESTADUAL_NAO_CONTRIB",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "erro",
          titulo: `Item ${item.numero_item}: CSOSN 101 para consumidor PF nao contribuinte`,
          detalhe:
            "CSOSN 101 permite aproveitamento de credito por destinatario PJ " +
            "contribuinte do ICMS; consumidor PF nao aproveita credito.",
          recomendacao: "Alterar CSOSN 101 para CSOSN 102 em vendas a PF.",
          base_legal: "Ajuste SINIEF 07/2005 e EC 87/2015",
        });
      }

      if (item.cfop.startsWith("7") && (item.csosn === "101" || item.csosn === "102")) {
        itemHasCsosnIssue = true;
        pushDiag({
          codigo: "CFOP_EXPORTACAO_CSOSN",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "alerta",
          titulo: `Item ${item.numero_item}: CFOP de exportacao ${item.cfop} com CSOSN ${item.csosn}`,
          detalhe:
            "Operacoes de exportacao tem imunidade constitucional; normalmente " +
            "utilizam CSOSN 300 (imune) ou 400 (nao tributada).",
          recomendacao: "Verificar uso de CSOSN 300 e segregar receita no PGDAS-D.",
          base_legal: "CF art. 155 § 2o X 'a' e LC 123 art. 18 § 14",
        });
      }

      if (!itemHasCsosnIssue) {
        const codTrib = item.csosn !== null ? item.csosn : item.cst_icms || "--";
        pushDiag({
          codigo: "CSOSN_CFOP_ITEM_OK",
          categoria: "csosn_cfop",
          item_referencia: item.numero_item,
          severidade: "ok",
          titulo: `Item ${item.numero_item}: CFOP ${item.cfop} e codigo ${codTrib} OK`,
          detalhe: "Combinacao CFOP x CSOSN/CST consistente com o regime.",
          recomendacao: "Sem ajustes de CFOP/CSOSN necessarios para este item.",
          base_legal: "Ajuste SINIEF 07/2005",
        });
      }

      const isMono = item.ncm.length >= 4 && XML_MONO_NCM_PREFIXES.has(item.ncm.slice(0, 4));
      const isSt = Boolean(
        item.possui_icms_st ||
          (item.csosn && XML_ST_CSOSNS.has(item.csosn)) ||
          (item.cst_icms && XML_ST_CSTS.has(item.cst_icms)) ||
          XML_ST_CFOPS.has(item.cfop),
      );

      if (isMono && isSt) {
        recAmbosC += itemValC;
      } else if (isMono) {
        recMonoPuroC += itemValC;
      } else if (isSt) {
        recStPuroC += itemValC;
      }

      if (isMono && item.cst_pis_cofins !== "04" && item.cst_pis_cofins !== "06") {
        const cstTxt = item.cst_pis_cofins || "ausente";
        const isMeOrNorm = regimeEmitente !== "mei_das_fixo";
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
        }
        pushDiag({
          codigo: isMeOrNorm ? "MONO_CST_TRIBUTADO_INTEGRAL" : "MONO_CST_ATUALIZAR_REVENDA",
          categoria: "bitributacao_st_mono",
          item_referencia: item.numero_item,
          severidade: isMeOrNorm ? "erro" : "alerta",
          titulo: `Item ${item.numero_item}: NCM monofasico ${item.ncm} com CST PIS/COFINS '${cstTxt}'`,
          detalhe:
            `NCM ${item.ncm} pertence a grupo de tributacao monofasica de ` +
            `PIS/COFINS (CST esperado 04 ou 06 na revenda). Valor ${itemValBrl} ` +
            "em risco de bitributacao caso nao seja segregado no PGDAS-D.",
          recomendacao:
            "Ajustar CST PIS/COFINS para 04 na revenda e segregar na Ferramenta 16 " +
            "(PGDAS-D / recuperacao 5 anos).",
          base_legal: "LC 123/2006 art. 18 § 4o-A I e Lei 10.147/2000",
        });
      } else if (isMono) {
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
          pushDiag({
            codigo: "MONO_SEGREGAR_PGDAS",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "alerta",
            titulo: `Item ${item.numero_item}: Receita monofasica (${itemValBrl}) — segregar no PGDAS-D`,
            detalhe:
              `NCM ${item.ncm} com CST PIS/COFINS ${item.cst_pis_cofins} OK no ` +
              "XML. Na apuracao mensal do Simples, segregue esta receita para " +
              "nao pagar PIS/COFINS em duplicidade no DAS.",
            recomendacao: "Simular economia e 60 meses retroativos na Ferramenta 16.",
            base_legal: "LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25-A",
          });
        } else {
          pushDiag({
            codigo: "MONO_CST_OK",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "ok",
            titulo: `Item ${item.numero_item}: Monofasico com CST ${item.cst_pis_cofins}`,
            detalhe: `NCM monofasico ${item.ncm} marcado com CST aliquota zero.`,
            recomendacao: "Guardar XML caso migre futuramente para ME (PGDAS-D).",
            base_legal: "Lei 10.147/2000 e Lei 10.485/2002",
          });
        }
      }

      if (isSt) {
        if (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido") {
          alertaBitributacao = true;
          pushDiag({
            codigo: "ICMS_ST_SEGREGAR_PGDAS",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "alerta",
            titulo: `Item ${item.numero_item}: ICMS-ST detectado (${itemValBrl}) — segregar ICMS no PGDAS-D`,
            detalhe:
              `CSOSN ${item.csosn || "--"} / CFOP ${item.cfop} indica ICMS-ST ` +
              "retido anteriormente. Exclua a fracao de ICMS no PGDAS-D.",
            recomendacao: "Lancar valor na coluna ICMS-ST da Ferramenta 16.",
            base_legal: "LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25",
          });
        } else {
          pushDiag({
            codigo: "ICMS_ST_IDENTIFICADO_OK",
            categoria: "bitributacao_st_mono",
            item_referencia: item.numero_item,
            severidade: "ok",
            titulo: `Item ${item.numero_item}: Indicador ICMS-ST coerente`,
            detalhe: `Operacao identificada com ICMS-ST (${itemValBrl}).`,
            recomendacao: "Manter XMLs de compra com ST para conferencia fiscal.",
            base_legal: "LC 123/2006 art. 13 § 1o XIII 'a'",
          });
        }
      }
    }
  }

  // 3) NFS-e Padrao Nacional
  if (tipoDoc === "nfse_nacional") {
    if (!cTribNac) {
      pushDiag({
        codigo: "NFSE_CTRIBNAC_AUSENTE",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "Codigo cTribNac (6 digitos) ausente na NFS-e Nacional",
        detalhe:
          "O Padrao Nacional da NFS-e exige codigo cTribNac de 6 digitos " +
          "(correspondente a Lista de Servicos da LC 116/2003).",
        recomendacao: "Preencher <cTribNac> conforme atividade no Emissor Nacional.",
        base_legal: "LC 116/2003 e Res. CGSN 195/2026 / Padrao Nacional NFS-e",
      });
    } else {
      pushDiag({
        codigo: "NFSE_CTRIBNAC_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `Codigo cTribNac ${cTribNac} presente`,
        detalhe: "Codigo nacional de tributacao preenchido com 6 digitos.",
        recomendacao: "Confirmar correspondencia com o CNAE autorizado.",
        base_legal: "Layout Padrao Nacional NFS-e",
      });
    }

    if (!nbs) {
      pushDiag({
        codigo: "NFSE_NBS_AUSENTE",
        categoria: "iss_nfse",
        severidade: "alerta",
        titulo: "Codigo cNBS (9 digitos) ausente na NFS-e",
        detalhe:
          "A Nomenclatura Brasileira de Servicos (cNBS) integra a correlacao " +
          "do Padrao Nacional com IBS/CBS (NT SE/CGNFS-e) e exportacoes.",
        recomendacao: "Informar <cNBS> compativel com o <cTribNac> informado.",
        base_legal: "LC 214/2025 e Nota Tecnica SE/CGNFS-e",
      });
    } else {
      pushDiag({
        codigo: "NFSE_NBS_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `Codigo cNBS ${nbs} preenchido`,
        detalhe: "Correlacao NBS de 9 digitos presente na DPS/NFS-e.",
        recomendacao: "Manter cNBS alinhado ao cTribNac.",
        base_legal: "Nota Tecnica SE/CGNFS-e",
      });
    }

    if (issRetido && exportacao) {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_EXPORTACAO",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "ISS retido indevido em exportacao de servicos",
        detalhe:
          "Exportacao de servicos com resultado no exterior goza de nao " +
          "incidencia de ISS, vedando retencao na fonte.",
        recomendacao: "Alterar tpRetISSQN para 1 (nao retido) e tribISSQN = 3.",
        base_legal: "LC 116/2003 art. 2o I e LC 214/2025 art. 79",
      });
    } else if (issRetido && regimeEmitente === "mei_das_fixo") {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_INDEVIDO_MEI",
        categoria: "iss_nfse",
        severidade: "erro",
        titulo: "MEI com ISS retido pelo tomador (vedado pela Res. CGSN 140)",
        detalhe:
          "A NFS-e marca retencao de ISS (tpRetISSQN=2/3), porem o MEI recolhe " +
          "ISS em valor fixo no DAS-MEI. Retencao gera desconto indevido na fatura.",
        recomendacao: "Substituir/cancelar a NFS-e corrigindo tpRetISSQN = 1 (nao retido).",
        base_legal: "Res. CGSN 140/2018 art. 103 § 4o II e art. 94",
      });
    } else if (
      issRetido &&
      (regimeEmitente === "me_simples_unificado" || regimeEmitente === "me_simples_hibrido")
    ) {
      recIssRetidoC = valorDocC;
      alertaBitributacao = true;
      pushDiag({
        codigo: "ISS_RETIDO_SEGREGACAO_PGDAS",
        categoria: "iss_nfse",
        severidade: "alerta",
        titulo: `ISS retido na fonte (${formatBrlFromCents(valorDocC)}) — segregar no PGDAS-D`,
        detalhe:
          "Confirmar se o servico se enquadra nas excecoes do art. 3o da LC 116 " +
          "e segregar a receita com ISS retido no PGDAS-D (Ferramenta 16).",
        recomendacao: "Evite pagar ISS duas vezes informando retencao na Ferramenta 16.",
        base_legal: "LC 123/2006 art. 18 § 4o IV e LC 116/2003 art. 3o",
      });
    } else if (issRetido) {
      recIssRetidoC = valorDocC;
      pushDiag({
        codigo: "ISS_RETIDO_NORMAL_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: `ISS retido sinalizado (${formatBrlFromCents(valorDocC)})`,
        detalhe: "Retencao marcada para tomador em Regime Normal.",
        recomendacao: "Conciliar recolhimento de ISS retido na escrituracao municipal.",
        base_legal: "LC 116/2003 art. 6o",
      });
    }

    if (anoComp >= 2027 && regimeEmitente === "mei_das_fixo" && tipoDestinatario === "pf_consumidor") {
      pushDiag({
        codigo: "NFSE_MEI_PF_2027_OK",
        categoria: "iss_nfse",
        severidade: "ok",
        titulo: "Emissao para Pessoa Fisica alinhada ao ciclo 2027 (CGSN 195)",
        detalhe:
          "NFS-e emitida para CPF/consumidor final no Padrao Nacional; conferir " +
          "na Ferramenta 5 eventuais dispensas/consolidacao mensal.",
        recomendacao: "Manter emissao no Portal Nacional quando exigivel.",
        base_legal: "Res. CGSN 195/2026 e CGSN 196/2026",
      });
    }
  }

  // 4) IBS / CBS 2026-2027 structural check
  const hasIbsCbs = Boolean(possuiBlocoIbs || itensAtivos.some((it) => it.possui_grupo_ibs_cbs));
  if (regimeEmitente === "regime_normal" || regimeEmitente === "me_simples_hibrido") {
    if (!hasIbsCbs) {
      const isErr = anoComp >= 2027 || regimeEmitente === "regime_normal";
      pushDiag({
        codigo: "IBS_CBS_BLOCO_AUSENTE",
        categoria: "ibs_cbs_2027",
        severidade: isErr ? "erro" : "alerta",
        titulo: `Grupo <IBSCBS> ausente no layout ${anoComp}`,
        detalhe:
          `Emitente (${XML_REGIME_LABELS[regimeEmitente]}) sem bloco ` +
          "<IBSCBS>/<IBSCBSTot> no XML. Emissor deve informar CST e cClassTrib " +
          "conforme NT da Reforma Tributaria.",
        recomendacao: "Atualizar versao/layout do emissor para preencher grupo IBSCBS.",
        base_legal: "NT NF-e 2025.002, NT CGNFS-e e LC 214/2025",
      });
    } else if (!cstIbs || !cclassTrib) {
      pushDiag({
        codigo: "IBS_CBS_CODIGOS_INCOMPLETOS",
        categoria: "ibs_cbs_2027",
        severidade: "erro",
        titulo: "Grupo <IBSCBS> presente com CST ou cClassTrib incompleto",
        detalhe:
          `CST=${cstIbs || "ausente"} / cClassTrib=${cclassTrib || "ausente"}. Ambos sao obrigatorios ` +
          "dentro do grupo <IBSCBS>.",
        recomendacao: "Preencher CST (3 digitos) e cClassTrib (6 digitos) no XML.",
        base_legal: "NT NF-e 2025.002 e LC 214/2025",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_ESTRUTURA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `Grupo <IBSCBS> completo (CST ${cstIbs} / cClassTrib ${cclassTrib})`,
        detalhe: "Tags estruturais de IBS/CBS presentes e padronizadas.",
        recomendacao: "Validar aliquotas aplicaveis ao cClassTrib na competencia.",
        base_legal: "NT NF-e 2025.002 e LC 214/2025",
      });
    }
  } else if (regimeEmitente === "me_simples_unificado") {
    if (!hasIbsCbs) {
      const isB2b = tipoDestinatario === "pj_b2b";
      pushDiag({
        codigo: isB2b ? "IBS_CBS_UNIFICADO_B2B" : "IBS_CBS_SIMPLES_DISPENSADO",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: isB2b
          ? "Simples Unificado sem grupo <IBSCBS> (avaliar impacto B2B)"
          : "Sem grupo <IBSCBS> (dispensa padrao Simples Unificado)",
        detalhe: isB2b
          ? "ME no Simples Unificado recolhe dentro do DAS, mas tomador PJ B2B " +
            "pode perder credito cheio; verifique se compensa Regime Hibrido na " +
            "Ferramenta 10 e exigencia tecnica da UF/municipio."
          : "ME no Simples Unificado permanece no DAS; confirmar se o layout " +
            "estadual/municipal exige tags informativas de nao tributacao IBS/CBS.",
        recomendacao: "Comparar DAS Unificado vs. Hibrido na Ferramenta 10.",
        base_legal: "LC 214/2025 art. 41 e Res. CGSN 190/2026",
      });
    } else if (!cstIbs || !cclassTrib) {
      pushDiag({
        codigo: "IBS_CBS_CODIGOS_INCOMPLETOS",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: "Grupo <IBSCBS> parcial (falta CST ou cClassTrib completo)",
        detalhe: `CST=${cstIbs || "ausente"} / cClassTrib=${cclassTrib || "ausente"}.`,
        recomendacao: "Completar CST (3 digitos) e cClassTrib (6 digitos).",
        base_legal: "NT NF-e 2025.002",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_ESTRUTURA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `Grupo <IBSCBS> presente (CST ${cstIbs} / cClassTrib ${cclassTrib})`,
        detalhe: "Bloco IBS/CBS informado no layout.",
        recomendacao: "Conferir enquadramento de credito B2B conforme Simples/Hibrido.",
        base_legal: "LC 214/2025 e Res. CGSN 190/2026",
      });
    }
  } else {
    if (hasIbsCbs) {
      pushDiag({
        codigo: "IBS_CBS_PRESENTE_EM_MEI",
        categoria: "ibs_cbs_2027",
        severidade: "alerta",
        titulo: "Grupo <IBSCBS> detectado em documento de emitente MEI",
        detalhe:
          "O MEI nao recolhe IBS/CBS por fora do DAS fixo (LC 214 art. 26 § 1o). " +
          "Confirme que os codigos usados indicam nao incidencia/MEI sem destaque " +
          "indevido a pagar.",
        recomendacao: "Validar que nao ha valor de IBS/CBS somado/retido na fatura.",
        base_legal: "LC 214/2025 art. 26 § 1o e Res. CGSN 195/2026",
      });
    } else {
      pushDiag({
        codigo: "IBS_CBS_MEI_DISPENSA_OK",
        categoria: "ibs_cbs_2027",
        severidade: "ok",
        titulo: `MEI dispensado de destaque IBS/CBS em ${anoComp}`,
        detalhe:
          "Ausencia de tributacao IBS/CBS coerente com a isencao legal do MEI " +
          "prevista na Reforma Tributaria.",
        recomendacao: "Manter CRT = 4 (NF-e) ou opSimpNac = 2 (NFS-e).",
        base_legal: "LC 214/2025 art. 26 § 1o",
      });
    }
  }

  let totalErros = 0;
  let totalAlertas = 0;
  let totalOk = 0;
  for (const d of diags) {
    if (d.severidade === "erro") totalErros += 1;
    else if (d.severidade === "alerta") totalAlertas += 1;
    else totalOk += 1;
  }

  let statusGeral = "aprovado_sem_erros";
  if (totalErros > 0) statusGeral = "inconsistente_risco_rejeicao";
  else if (totalAlertas > 0) statusGeral = "atencao_pendencias";

  const somaSegC = recMonoPuroC + recStPuroC + recAmbosC + recIssRetidoC;
  const recNormalC = valorDocC > somaSegC ? valorDocC - somaSegC : 0n;

  const alertas = [];
  if (totalErros > 0) {
    alertas.push(
      `CRÍTICO: Detectado(s) ${totalErros} erro(s) estrutural(is) com risco de rejeicao ` +
        "SEFAZ/CGNFS-e ou glosa/desconto indevido.",
    );
  }
  if (alertaBitributacao) {
    alertas.push(
      `Atenção: ${formatBrlFromCents(somaSegC)} em receitas monofasicas, ICMS-ST ou ISS ` +
        "retido devem ser segregadas no PGDAS-D (Ferramenta 16) para evitar bitributacao.",
    );
  }
  alertas.push(
    "Auditoria 100% local e zero-PII: CNPJ/CPF, nomes, enderecos, chaves NF-e/NFS-e e " +
      "descricoes livres nao sao analisados nem armazenados.",
  );

  const prazos = [
    {
      descricao: "Prazo padrao para cancelamento de NF-e autorizada sem evento extemporaneo.",
      prazo_quantidade: 1,
      unidade: "dias_corridos",
      data_limite: null,
      base_legal: "Ajuste SINIEF nº 07/2005 (clausula 12a)",
    },
    {
      descricao:
        "Guarda obrigatoria dos arquivos XML originais autorizados (emissor e tomador).",
      prazo_quantidade: 5,
      unidade: "anos",
      data_limite: null,
      base_legal: "CTN art. 173 e Ajuste SINIEF nº 07/2005",
    },
    {
      descricao:
        "Janela para retificar PGDAS-D e pedir restituicao de monofasicos/ICMS-ST/ISS.",
      prazo_quantidade: 60,
      unidade: "meses",
      data_limite: null,
      base_legal: "CTN art. 168 e Res. CGSN nº 140/2018",
    },
  ];

  const passos = [
    {
      ordem: 1,
      canal: "Emissor Fiscal / Sistema ERP Local",
      acao:
        "Corrigir eventuais inconsistencias de CRT (4 para MEI), CSOSN x CFOP, " +
        "CST PIS/COFINS 04 para monofasicos e bloco IBSCBS antes da transmissao.",
      documentos_sugeridos: ["XML retificado ou Carta de Correcao Eletronica (CC-e)"],
      url_oficial: "https://www.nfe.fazenda.gov.br/",
    },
    {
      ordem: 2,
      canal: "Emissor Nacional NFS-e (.gov.br)",
      acao:
        "Para prestadores de servico, conferir opSimpNac (MEI = 2), cTribNac, cNBS " +
        "e garantir tpRetISSQN = 1 (nao retido). Erros pos-07/12/2026 (NT 009, sem " +
        "rejeicao de layout ate 31/12/2026): revisar correlacao cNBS/cTribNac ou " +
        "cancelar/substituir gratuitamente em 'Notas Emitidas > Cancelar NFS-e' " +
        "no portal nfse.gov.br/EmissorNacional.",
      documentos_sugeridos: ["DPS / NFS-e Padrao Nacional autorizada"],
      url_oficial: "https://www.nfse.gov.br/EmissorNacional",
    },
    {
      ordem: 3,
      canal: "Portal do Simples Nacional — PGDAS-D (Ferramenta 16)",
      acao:
        "Apurar as parcelas monofasicas, ICMS-ST e ISS retido identificadas nos XMLs " +
        "para calcular a economia mensal e eventual recuperacao de 60 meses.",
      documentos_sugeridos: ["Resumo mensal por NCM/CSOSN/CFOP dos XMLs"],
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
    },
  ];

  const fundamento = [
    {
      norma: "Ajuste SINIEF nº 07/2005 e Notas Tecnicas NF-e 2024.001 / 2025.002",
      dispositivo: "CRT = 4 exclusivo MEI, CSOSN, CFOP e leiaute IBSCBS",
      url_oficial: "https://www.nfe.fazenda.gov.br/",
      resumo:
        "Define o uso obrigatorio do CRT = 4 pelo MEI e o layout de campos IBS/CBS " +
        "para documentos fiscais eletronicos 2026-2027.",
    },
    {
      norma: "Resolucao CGSN nº 140/2018 e Resolucoes CGSN nº 190/195/196/2026",
      dispositivo: "Arts. 25, 25-A, 103 § 4o II (vedacao retencao ISS MEI) e NFS-e PF",
      url_oficial: "https://www8.receita.fazenda.gov.br/SimplesNacional/",
      resumo:
        "Proibe retencao de ISS de MEI, exige segregacao no PGDAS-D e disciplina " +
        "a emissao fiscal de MEI e Simples na transicao tributaria.",
    },
    {
      norma: "Lei Complementar nº 214/2025 (Reforma Tributaria)",
      dispositivo: "Art. 26 § 1o (MEI) e arts. 41 / 79 (Simples Hibrido e NFS-e Nacional)",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
      resumo:
        "Estabelece a dispensa de IBS/CBS para MEI, o modelo hibrido opcional de " +
        "Simples Nacional e o padrao nacional de NFS-e.",
    },
    {
      norma: "LC nº 123/2006 art. 18 § 4o-A e Lei nº 10.147/2000",
      dispositivo: "Segregacao de monofasicos PIS/COFINS e ICMS-ST no PGDAS-D",
      url_oficial: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
      resumo:
        "Assegura a reducao das parcelas ja tributadas na fonte ao segregar receitas " +
        "monofasicas e com substituicao tributaria.",
    },
  ];

  return {
    versao_tabela: params.meta.version,
    provisorio: Boolean(params.meta.provisional),
    tipo_documento: tipoDoc,
    regime_emitente: regimeEmitente,
    tipo_destinatario: tipoDestinatario,
    ano_competencia: anoComp,
    valor_total_documento: centsToFixed(valorDocC),
    total_itens_analisados: itensAtivos.length,
    total_erros: totalErros,
    total_alertas: totalAlertas,
    total_ok: totalOk,
    status_geral: statusGeral,
    possui_bloco_ibs_cbs: hasIbsCbs,
    alerta_bitributacao_pgdas_tool16: alertaBitributacao,
    receita_monofasica_identificada: centsToFixed(recMonoPuroC),
    receita_icms_st_identificada: centsToFixed(recStPuroC),
    receita_monofasico_e_st_identificada: centsToFixed(recAmbosC),
    receita_iss_retido_identificada: centsToFixed(recIssRetidoC),
    receita_tributacao_normal_estimada: centsToFixed(recNormalC),
    diagnosticos: diags,
    alertas,
    prazos,
    passos_praticos: passos,
    fundamento_legal: fundamento,
    aviso_legal: AVISO_LEGAL_MEI,
  };
}
