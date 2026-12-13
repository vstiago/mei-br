/**
 * Sanitizador estritamente local e zero-PII de XML fiscal (NF-e / NFC-e / NFS-e Padrão Nacional).
 * Espelha `src/mei_br/core/xml_sanitizer.py`: todo parsing ocorre em memória local no navegador,
 * expurgando CNPJ/CPF, nomes, endereços, chaves e texto livre antes de acionar o motor de regras.
 */

import { centsToFixed, toCents } from "./engine/core.js";
import { containsPiiInInput } from "./share-state.js";

const MAX_XML_CHARS = 2_000_000;
const XXE_RE = /<!\s*(DOCTYPE|ENTITY)\b/i;

export const IDENT_TAGS = new Set([
  "CNPJ",
  "CPF",
  "idEstrangeiro",
  "xNome",
  "xFant",
  "IE",
  "IEST",
  "IM",
  "fone",
  "email",
]);
export const ADDRESS_TAGS = new Set(["xLgr", "nro", "xCpl", "xBairro", "CEP", "xPais"]);
export const KEY_NUM_TAGS = new Set([
  "chNFe",
  "chNFSe",
  "chNFSeRes",
  "nNF",
  "nNFSe",
  "nNFS",
  "nDPS",
  "nProt",
  "cNF",
  "serie",
  "verProc",
]);
export const FREETEXT_SIG_TAGS = new Set([
  "infAdFisco",
  "infCpl",
  "xDescServ",
  "xProd",
  "Signature",
  "X509Certificate",
  "DigestValue",
  "SignatureValue",
]);

const ST_CFOPS = new Set(["5401", "5403", "5404", "5405", "6401", "6403", "6404"]);
const ST_CSOSNS = new Set(["201", "202", "203", "500"]);
const ST_CSTS = new Set(["10", "30", "60", "70"]);

export const SAMPLE_XML_NFE_MEI_2027 = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
    <infNFe Id="NFe35270111222333000181550010000001231000001234" versao="4.00">
      <ide>
        <mod>55</mod>
        <serie>1</serie>
        <nNF>123</nNF>
        <dhEmi>2027-02-15T10:30:00-03:00</dhEmi>
      </ide>
      <emit>
        <CNPJ>11222333000181</CNPJ>
        <xNome>OFICINA EXEMPLO SINTETICO LTDA MEI</xNome>
        <enderEmit>
          <xLgr>RUA TESTE FICTICIO</xLgr>
          <nro>100</nro>
          <xBairro>CENTRO</xBairro>
          <CEP>01001000</CEP>
        </enderEmit>
        <CRT>1</CRT>
      </emit>
      <dest>
        <CNPJ>22333444000172</CNPJ>
        <xNome>COMPRADOR EXEMPLO B2B SA</xNome>
        <email>compras@exemplo.invalid</email>
      </dest>
      <det nItem="1">
        <prod>
          <xProd>REFRIGERANTE SINTETICO LATA 350ML</xProd>
          <NCM>22021000</NCM>
          <CFOP>5405</CFOP>
          <vProd>1800.00</vProd>
        </prod>
        <imposto>
          <ICMS>
            <ICMSSN102>
              <CSOSN>102</CSOSN>
            </ICMSSN102>
          </ICMS>
          <PIS><PISOutr><CST>49</CST></PISOutr></PIS>
          <COFINS><COFINSOutr><CST>49</CST></COFINSOutr></COFINS>
        </imposto>
      </det>
      <total>
        <ICMSTot><vNF>1800.00</vNF></ICMSTot>
      </total>
      <infAdic>
        <infCpl>Documento ficticio teste@exemplo.invalid CPF 123.456.789-00</infCpl>
      </infAdic>
    </infNFe>
  </NFe>
  <protNFe><infProt><chNFe>35270111222333000181550010000001231000001234</chNFe><nProt>135270000001234</nProt></infProt></protNFe>
</nfeProc>`;

export const SAMPLE_XML_NFE_ME_BITRIBUTACAO = `<?xml version="1.0" encoding="UTF-8"?>
<NFe xmlns="http://www.portalfiscal.inf.br/nfe">
  <infNFe Id="NFe35270322333444000172550010000004561000004567" versao="4.00">
    <ide>
      <mod>55</mod>
      <serie>1</serie>
      <nNF>456</nNF>
      <dhEmi>2027-03-10T14:20:00-03:00</dhEmi>
    </ide>
    <emit>
      <CNPJ>22333444000172</CNPJ>
      <xNome>DISTRIBUIDORA SINTETICA ME LTDA</xNome>
      <CRT>1</CRT>
    </emit>
    <dest>
      <CNPJ>33444555000163</CNPJ>
      <xNome>VAREJO FICTICIO LTDA</xNome>
    </dest>
    <det nItem="1">
      <prod>
        <xProd>BEBIDA FRIA MONOFASICA EXEMPLO</xProd>
        <NCM>22021000</NCM>
        <CFOP>5102</CFOP>
        <vProd>2500.00</vProd>
      </prod>
      <imposto>
        <ICMS><ICMSSN102><CSOSN>102</CSOSN></ICMSSN102></ICMS>
        <PIS><PISAliq><CST>01</CST></PISAliq></PIS>
        <COFINS><COFINSAliq><CST>01</CST></COFINSAliq></COFINS>
      </imposto>
    </det>
    <det nItem="2">
      <prod>
        <xProd>COMPONENTE AUTOMOTIVO ST EXEMPLO</xProd>
        <NCM>87089990</NCM>
        <CFOP>5405</CFOP>
        <vProd>1500.00</vProd>
      </prod>
      <imposto>
        <ICMS><ICMSSN500><CSOSN>500</CSOSN><vICMSSTRet>180.00</vICMSSTRet></ICMSSN500></ICMS>
        <PIS><PISNT><CST>04</CST></PISNT></PIS>
        <COFINS><COFINSNT><CST>04</CST></COFINSNT></COFINS>
      </imposto>
    </det>
    <total>
      <ICMSTot><vNF>4000.00</vNF></ICMSTot>
      <IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS></IBSCBSTot>
    </total>
  </infNFe>
</NFe>`;

export const SAMPLE_XML_NFSE_NACIONAL_2027 = `<?xml version="1.0" encoding="UTF-8"?>
<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.00">
  <infNFSe Id="NFS35503082244555666000154000000000012702">
    <nNFSe>1</nNFSe>
    <DPS versao="1.00">
      <infDPS Id="DPS355030824455566600015400001000000000000001">
        <dhEmi>2027-02-20T09:00:00-03:00</dhEmi>
        <dCompet>2027-02-20</dCompet>
        <prest>
          <CNPJ>44555666000154</CNPJ>
          <xNome>TECNOLOGIA SINTETICA MEI</xNome>
          <regTrib>
            <opSimpNac>2</opSimpNac>
          </regTrib>
        </prest>
        <toma>
          <CNPJ>55666777000145</CNPJ>
          <xNome>CONTRATANTE B2B SINTETICA SA</xNome>
          <end><xLgr>AV MODELO</xLgr><nro>500</nro><CEP>01310000</CEP></end>
        </toma>
        <serv>
          <cServ>
            <cTribNac>010701</cTribNac>
            <cNBS>115022000</cNBS>
            <xDescServ>Suporte tecnico sintetico de informatica</xDescServ>
          </cServ>
        </serv>
        <valores>
          <vServPrest><vServ>3200.00</vServ></vServPrest>
          <trib>
            <tribMun>
              <tribISSQN>1</tribISSQN>
              <tpRetISSQN>2</tpRetISSQN>
            </tribMun>
          </trib>
          <IBSCBS>
            <CST>000</CST>
            <cClassTrib>000001</cClassTrib>
          </IBSCBS>
        </valores>
      </infDPS>
    </DPS>
  </infNFSe>
</NFSe>`;

function unescapeXmlEntities(raw) {
  return String(raw)
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function escapeXmlChars(raw) {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function localTag(rawTag) {
  const s = String(rawTag || "").trim();
  const colonIdx = s.lastIndexOf(":");
  return colonIdx >= 0 ? s.slice(colonIdx + 1) : s;
}

function parseAttributes(attrText) {
  const attrs = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRe.exec(attrText)) !== null) {
    const key = localTag(m[1]);
    const val = m[2] !== undefined ? m[2] : (m[3] ?? "");
    attrs[key] = unescapeXmlEntities(val);
  }
  return attrs;
}

export function decodeXmlBytes(input) {
  let text = "";
  if (typeof input === "string") {
    text = input;
  } else {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("iso-8859-1").decode(bytes);
    }
  }
  return text.replace(/^\uFEFF/, "").trim();
}

function parseXmlTree(rawXmlText) {
  const text = rawXmlText
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, inner) => escapeXmlChars(inner))
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  if (!text) {
    throw new Error("XML fiscal vazio ou inválido.");
  }

  const stack = [];
  let root = null;
  let i = 0;
  const n = text.length;

  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      const trailing = text.slice(i).trim();
      if (trailing && stack.length === 0) {
        throw new Error("XML fiscal inválido ou malformado.");
      }
      break;
    }
    if (lt > i) {
      const txtChunk = text.slice(i, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].text += unescapeXmlEntities(txtChunk);
      } else if (txtChunk.trim() !== "") {
        throw new Error("XML fiscal inválido ou malformado.");
      }
    }

    // Encontrar '>' fora de aspas de atributos
    let j = lt + 1;
    let quote = "";
    while (j < n) {
      const ch = text[j];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      j += 1;
    }
    if (j >= n || text[j] !== ">") {
      throw new Error("XML fiscal inválido ou malformado: tag não fechada.");
    }

    const inside = text.slice(lt + 1, j).trim();
    i = j + 1;

    if (!inside) {
      throw new Error("XML fiscal inválido: tag vazia.");
    }
    if (inside.startsWith("/")) {
      const closeName = localTag(inside.slice(1).trim());
      if (stack.length === 0 || stack[stack.length - 1].tag !== closeName) {
        throw new Error(`XML fiscal inválido: fechamento inesperado </${closeName}>.`);
      }
      stack.pop();
      continue;
    }

    const selfClosing = inside.endsWith("/");
    const content = selfClosing ? inside.slice(0, -1).trim() : inside;
    const spaceMatch = /^([A-Za-z_][\w:.-]*)([\s\S]*)$/.exec(content);
    if (!spaceMatch) {
      throw new Error("XML fiscal inválido ou malformado.");
    }
    const tag = localTag(spaceMatch[1]);
    const attrs = parseAttributes(spaceMatch[2] || "");
    const node = { tag, attrs, text: "", children: [] };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (root === null) {
      root = node;
    } else {
      throw new Error("XML fiscal inválido: múltiplos nós raiz.");
    }

    if (!selfClosing) {
      stack.push(node);
    }
  }

  if (root === null || stack.length > 0) {
    throw new Error("XML fiscal inválido ou malformado: tags abertas sem fechamento.");
  }
  return root;
}

function digitsOnly(raw) {
  return String(raw ?? "").replace(/\D+/g, "");
}

function safeDecimalStr(raw, fallback = "0.00") {
  if (raw === undefined || raw === null) return fallback;
  const cleaned = String(raw).trim().replace(",", ".");
  if (!cleaned) return fallback;
  try {
    const c = toCents(cleaned);
    if (c < 0n) return fallback;
    return centsToFixed(c);
  } catch {
    return fallback;
  }
}

function findFirst(node, targetTag) {
  if (!node) return null;
  if (node.tag === targetTag) return node;
  for (const child of node.children) {
    const found = findFirst(child, targetTag);
    if (found) return found;
  }
  return null;
}

function directChild(node, targetTag) {
  if (!node) return null;
  return node.children.find((c) => c.tag === targetTag) ?? null;
}

function directChildren(node, targetTag) {
  if (!node) return [];
  return node.children.filter((c) => c.tag === targetTag);
}

function textOf(node) {
  return node ? String(node.text || "").trim() : "";
}

function findText(node, targetTag) {
  if (!node) return "";
  return textOf(findFirst(node, targetTag));
}

function extractYear(raw, fallback = 2027) {
  if (raw) {
    const m = /^\s*(20\d{2})\b/.exec(String(raw));
    if (m) {
      const y = Number.parseInt(m[1], 10);
      return Math.max(2025, Math.min(2033, y));
    }
  }
  return fallback;
}

function countStrippedPii(root) {
  let ident = 0;
  let addr = 0;
  let keys = 0;
  let freetext = 0;

  function walk(node) {
    for (const [k, v] of Object.entries(node.attrs || {})) {
      if (localTag(k) === "Id" && String(v ?? "").trim() !== "") {
        keys += 1;
      }
    }
    if (IDENT_TAGS.has(node.tag)) {
      ident += 1;
      return;
    }
    if (ADDRESS_TAGS.has(node.tag)) {
      addr += 1;
      return;
    }
    if (KEY_NUM_TAGS.has(node.tag)) {
      keys += 1;
      return;
    }
    if (FREETEXT_SIG_TAGS.has(node.tag)) {
      freetext += 1;
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
  }

  walk(root);
  return {
    pii_removidos_total: ident + addr + keys + freetext,
    tags_identificacao_removidas: ident,
    tags_endereco_removidas: addr,
    tags_chaves_numeros_removidas: keys,
    tags_texto_livre_removidas: freetext,
  };
}

function extractNfeOrNfce(root, infNfe) {
  const ide = directChild(infNfe, "ide");
  const modStr = textOf(directChild(ide, "mod"));
  const tipoDoc = modStr === "65" ? "nfce" : "nfe";
  const ano = extractYear(
    textOf(directChild(ide, "dhEmi")) || textOf(directChild(ide, "dEmi")),
  );

  const emit = directChild(infNfe, "emit");
  const crtRaw = digitsOnly(textOf(directChild(emit, "CRT")));
  const crtInformado = ["1", "2", "3", "4"].includes(crtRaw) ? Number.parseInt(crtRaw, 10) : null;
  const regimeMap = {
    4: "mei_das_fixo",
    1: "me_simples_unificado",
    2: "me_simples_unificado",
    3: "regime_normal",
  };
  const regime = crtInformado !== null ? regimeMap[crtInformado] : "mei_das_fixo";

  const dest = directChild(infNfe, "dest");
  let tipoDest = "pf_consumidor";
  if (dest) {
    if (findFirst(dest, "idEstrangeiro")) {
      tipoDest = "exterior";
    } else if (findFirst(dest, "CNPJ")) {
      tipoDest = "pj_b2b";
    }
  }

  const detNodes = directChildren(infNfe, "det").slice(0, 50);
  const itens = [];
  let somaItensC = 0n;
  let anyItemIbs = false;
  let firstCstIbs = null;
  let firstCclassTrib = null;

  detNodes.forEach((det, idx) => {
    const nItemDigits = digitsOnly(det.attrs?.nItem);
    const nItemParsed = nItemDigits ? Number.parseInt(nItemDigits, 10) : 0;
    const numItem = nItemParsed >= 1 && nItemParsed <= 990 ? nItemParsed : idx + 1;

    const prod = directChild(det, "prod");
    const ncmDigits = digitsOnly(textOf(directChild(prod, "NCM")));
    const ncm = [2, 4, 8].includes(ncmDigits.length) ? ncmDigits : "";
    const cfopDigits = digitsOnly(textOf(directChild(prod, "CFOP")));
    const cfop = cfopDigits.length === 4 ? cfopDigits : "5102";
    const vProdStr = safeDecimalStr(textOf(directChild(prod, "vProd")), "0.00");
    somaItensC += toCents(vProdStr);

    const imposto = directChild(det, "imposto");
    const icms = directChild(imposto, "ICMS");
    const csosnDigits = digitsOnly(findText(icms, "CSOSN"));
    const csosn = csosnDigits.length === 3 ? csosnDigits : null;
    const cstIcmsDigits = digitsOnly(findText(icms, "CST"));
    const cstIcms = cstIcmsDigits.length === 2 ? cstIcmsDigits : null;

    const vSt1 = toCents(safeDecimalStr(findText(icms, "vICMSST"), "0.00"));
    const vSt2 = toCents(safeDecimalStr(findText(icms, "vICMSSTRet"), "0.00"));
    const possuiSt = Boolean(
      vSt1 > 0n ||
        vSt2 > 0n ||
        (csosn && ST_CSOSNS.has(csosn)) ||
        (cstIcms && ST_CSTS.has(cstIcms)) ||
        ST_CFOPS.has(cfop),
    );

    const pis = directChild(imposto, "PIS");
    const cofins = directChild(imposto, "COFINS");
    const cstPisDigits = digitsOnly(findText(pis, "CST") || findText(cofins, "CST"));
    const cstPisCofins = cstPisDigits.length === 2 ? cstPisDigits : null;

    const ibsNode = imposto ? findFirst(imposto, "IBSCBS") : null;
    const hasItemIbs = ibsNode !== null;
    if (hasItemIbs) {
      anyItemIbs = true;
      if (firstCstIbs === null) {
        const cDigits = digitsOnly(findText(ibsNode, "CST"));
        if (cDigits.length === 3) firstCstIbs = cDigits;
      }
      if (firstCclassTrib === null) {
        const ccDigits = digitsOnly(findText(ibsNode, "cClassTrib"));
        if (ccDigits.length === 6) firstCclassTrib = ccDigits;
      }
    }

    itens.push({
      numero_item: numItem,
      ncm,
      cfop,
      csosn,
      cst_icms: cstIcms,
      cst_pis_cofins: cstPisCofins,
      valor_item: vProdStr,
      possui_icms_st: possuiSt,
      possui_grupo_ibs_cbs: hasItemIbs,
    });
  });

  const somaItensStr = centsToFixed(somaItensC);
  const totalNode = directChild(infNfe, "total");
  const icmsTot = directChild(totalNode, "ICMSTot");
  const vnfText = textOf(directChild(icmsTot, "vNF"));
  let valorTotal = vnfText ? safeDecimalStr(vnfText, somaItensStr) : somaItensStr;
  if (toCents(valorTotal) === 0n && somaItensC > 0n) {
    valorTotal = somaItensStr;
  }

  let ibsTot = totalNode ? findFirst(totalNode, "IBSCBSTot") : null;
  if (!ibsTot) {
    ibsTot = findFirst(root, "IBSCBSTot");
  }
  const possuiIbs = Boolean(ibsTot !== null || anyItemIbs);
  if (ibsTot) {
    if (firstCstIbs === null) {
      const cDigits = digitsOnly(findText(ibsTot, "CST"));
      if (cDigits.length === 3) firstCstIbs = cDigits;
    }
    if (firstCclassTrib === null) {
      const ccDigits = digitsOnly(findText(ibsTot, "cClassTrib"));
      if (ccDigits.length === 6) firstCclassTrib = ccDigits;
    }
  }

  return {
    tipo_documento: tipoDoc,
    regime_emitente: regime,
    tipo_destinatario: tipoDest,
    ano_competencia: ano,
    crt_informado: crtInformado,
    op_simp_nac: null,
    valor_total_documento: valorTotal,
    c_trib_nac: null,
    nbs: null,
    iss_retido: false,
    exportacao_servico: itens.some((it) => it.cfop.startsWith("7")),
    possui_bloco_ibs_cbs: possuiIbs,
    cst_ibs_cbs: firstCstIbs,
    cclass_trib: firstCclassTrib,
    itens,
  };
}

function extractNfseNacional(root, infNfse, infDps) {
  const scope = infDps || infNfse || root;
  const ano = extractYear(findText(scope, "dCompet") || findText(scope, "dhEmi"));

  const opRaw = digitsOnly(findText(scope, "opSimpNac"));
  const opSimpNac = ["1", "2", "3"].includes(opRaw) ? Number.parseInt(opRaw, 10) : null;
  const regApRaw = digitsOnly(findText(scope, "regApTribSN"));

  let regime = "mei_das_fixo";
  if (opSimpNac === 2) {
    regime = "mei_das_fixo";
  } else if (opSimpNac === 3) {
    regime = regApRaw === "3" ? "me_simples_hibrido" : "me_simples_unificado";
  } else if (opSimpNac === 1) {
    regime = "regime_normal";
  }

  const toma = findFirst(scope, "toma");
  let tipoDest = "pf_consumidor";
  if (toma) {
    if (findFirst(toma, "NIF") || findFirst(toma, "cNaoNIF")) {
      tipoDest = "exterior";
    } else if (findFirst(toma, "CNPJ")) {
      tipoDest = "pj_b2b";
    }
  }

  const serv = findFirst(scope, "serv");
  const cTribDigits = digitsOnly(serv ? findText(serv, "cTribNac") : findText(root, "cTribNac"));
  const cTribNac = cTribDigits.length === 6 ? cTribDigits : null;
  const nbsDigits = digitsOnly(serv ? findText(serv, "cNBS") : findText(root, "cNBS"));
  const nbs = nbsDigits.length === 9 ? nbsDigits : null;

  const tribIssqn = digitsOnly(findText(root, "tribISSQN"));
  const exportacaoServico = Boolean((serv && findFirst(serv, "comExt")) || tribIssqn === "3");
  if (exportacaoServico && tipoDest === "pf_consumidor") {
    tipoDest = "exterior";
  }

  const tpRet = digitsOnly(findText(root, "tpRetISSQN"));
  const issRetido = tpRet === "2" || tpRet === "3";

  const vServRaw = findText(scope, "vServ") || findText(infNfse, "vLiq") || findText(root, "vBC");
  const valorTotal = safeDecimalStr(vServRaw, "0.00");

  const ibsNode = findFirst(root, "IBSCBS");
  const possuiIbs = ibsNode !== null;
  let cstIbs = null;
  let cclassTrib = null;
  if (ibsNode) {
    const cDigits = digitsOnly(findText(ibsNode, "CST"));
    if (cDigits.length === 3) cstIbs = cDigits;
    const ccDigits = digitsOnly(findText(ibsNode, "cClassTrib"));
    if (ccDigits.length === 6) cclassTrib = ccDigits;
  }

  return {
    tipo_documento: "nfse_nacional",
    regime_emitente: regime,
    tipo_destinatario: tipoDest,
    ano_competencia: ano,
    crt_informado: null,
    op_simp_nac: opSimpNac,
    valor_total_documento: valorTotal,
    c_trib_nac: cTribNac,
    nbs,
    iss_retido: issRetido,
    exportacao_servico: exportacaoServico,
    possui_bloco_ibs_cbs: possuiIbs,
    cst_ibs_cbs: cstIbs,
    cclass_trib: cclassTrib,
    itens: [],
  };
}

export function sanitizeFiscalXml(rawXml) {
  const xmlText = decodeXmlBytes(rawXml);
  if (!xmlText) {
    throw new Error("Conteúdo XML vazio.");
  }
  if (xmlText.length > MAX_XML_CHARS) {
    throw new Error("Arquivo XML excede o limite de segurança de 2 MB.");
  }
  if (XXE_RE.test(xmlText)) {
    throw new Error("Declarações DOCTYPE/ENTITY (XXE) não são permitidas por segurança.");
  }

  const root = parseXmlTree(xmlText);
  const piiStats = countStrippedPii(root);

  const infDps = findFirst(root, "infDPS");
  const infNfse = findFirst(root, "infNFSe");
  const infNfe = findFirst(root, "infNFe");

  let entrada;
  if (infDps !== null || infNfse !== null || root.tag === "NFSe" || root.tag === "DPS") {
    entrada = extractNfseNacional(root, infNfse, infDps);
  } else if (infNfe !== null || ["NFe", "NFCe", "nfeProc"].includes(root.tag)) {
    entrada = extractNfeOrNfce(root, infNfe || root);
  } else {
    throw new Error(
      "XML não reconhecido como NF-e (<infNFe>), NFC-e ou NFS-e Padrão Nacional (<infDPS>/<infNFSe>).",
    );
  }

  const piiReason = containsPiiInInput(entrada);
  if (piiReason) {
    throw new Error(`Falha na sanitização zero-PII: ${piiReason}`);
  }

  return {
    entrada,
    resumo_sanitizacao: piiStats,
  };
}
