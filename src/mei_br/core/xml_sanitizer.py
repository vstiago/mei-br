"""Sanitizador estritamente local e zero-PII de XML fiscal (NF-e / NFC-e / NFS-e Nacional)."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from mei_br.core.money import ZERO, quantize_brl
from mei_br.core.zero_pii import detect_pii_in_string
from mei_br.models import (
    RegimeEmitenteXml,
    TipoDestinatarioXml,
    TipoDocumentoXml,
    ValidadorXmlInput,
)

MAX_XML_CHARS = 2_000_000
_XXE_PATTERN = re.compile(r"<!\s*(DOCTYPE|ENTITY)\b", re.IGNORECASE)
_XML_DECL_PATTERN = re.compile(r"<\?[\s\S]*?\?>")

IDENT_TAGS = frozenset(
    {"CNPJ", "CPF", "idEstrangeiro", "xNome", "xFant", "IE", "IEST", "IM", "fone", "email"}
)
ADDRESS_TAGS = frozenset({"xLgr", "nro", "xCpl", "xBairro", "CEP", "xPais"})
KEY_NUM_TAGS = frozenset(
    {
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
    }
)
FREETEXT_SIG_TAGS = frozenset(
    {
        "infAdFisco",
        "infCpl",
        "xDescServ",
        "xProd",
        "Signature",
        "X509Certificate",
        "DigestValue",
        "SignatureValue",
    }
)
ST_CFOPS = frozenset({"5401", "5403", "5404", "5405", "6401", "6403", "6404"})
ST_CSOSNS = frozenset({"201", "202", "203", "500"})
ST_CSTS = frozenset({"10", "30", "60", "70"})

SAMPLE_XML_NFE_MEI_2027 = """<?xml version="1.0" encoding="UTF-8"?>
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
</nfeProc>"""

SAMPLE_XML_NFE_ME_BITRIBUTACAO = """<?xml version="1.0" encoding="UTF-8"?>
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
</NFe>"""

SAMPLE_XML_NFSE_NACIONAL_2027 = """<?xml version="1.0" encoding="UTF-8"?>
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
</NFSe>"""


@dataclass(frozen=True)
class XmlPiiStats:
    """Contagem consolidada dos elementos PII removidos em memoria durante a sanitizacao."""

    tags_identificacao_removidas: int
    tags_endereco_removidas: int
    tags_chaves_numeros_removidas: int
    tags_texto_livre_removidas: int

    @property
    def pii_removidos_total(self) -> int:
        return (
            self.tags_identificacao_removidas
            + self.tags_endereco_removidas
            + self.tags_chaves_numeros_removidas
            + self.tags_texto_livre_removidas
        )

    def to_dict(self) -> dict[str, int]:
        return {
            "pii_removidos_total": self.pii_removidos_total,
            "tags_identificacao_removidas": self.tags_identificacao_removidas,
            "tags_endereco_removidas": self.tags_endereco_removidas,
            "tags_chaves_numeros_removidas": self.tags_chaves_numeros_removidas,
            "tags_texto_livre_removidas": self.tags_texto_livre_removidas,
        }


@dataclass(frozen=True)
class SanitizedXmlEnvelope:
    """Envelope contendo apenas entrada anonima (zero-PII) e metricas de expurgo."""

    entrada: ValidadorXmlInput
    resumo_sanitizacao: XmlPiiStats


def _local_tag(raw_tag: str) -> str:
    tag = raw_tag.rsplit("}", 1)[-1]
    return tag.rsplit(":", 1)[-1]


def _digits_only(raw: str | None) -> str:
    if not raw:
        return ""
    return re.sub(r"\D+", "", raw)


def _safe_decimal(raw: str | None, fallback: Decimal = ZERO) -> Decimal:
    if raw is None:
        return fallback
    cleaned = raw.strip().replace(",", ".")
    if not cleaned:
        return fallback
    try:
        val = Decimal(cleaned)
    except InvalidOperation:
        return fallback
    if val < ZERO:
        return fallback
    return quantize_brl(val)


def _find_first(node: ET.Element, target: str) -> ET.Element | None:
    if _local_tag(node.tag) == target:
        return node
    for elem in node.iter():
        if elem is not node and _local_tag(elem.tag) == target:
            return elem
    return None


def _direct_child(node: ET.Element | None, target: str) -> ET.Element | None:
    if node is None:
        return None
    for child in node:
        if _local_tag(child.tag) == target:
            return child
    return None


def _direct_children(node: ET.Element | None, target: str) -> list[ET.Element]:
    if node is None:
        return []
    return [c for c in node if _local_tag(c.tag) == target]


def _text_of(node: ET.Element | None) -> str:
    if node is None or node.text is None:
        return ""
    return node.text.strip()


def _find_text(node: ET.Element | None, target: str) -> str:
    if node is None:
        return ""
    found = _find_first(node, target)
    return _text_of(found)


def _extract_year(raw: str | None, fallback: int = 2027) -> int:
    if raw:
        m = re.match(r"^\s*(20\d{2})\b", raw)
        if m:
            y = int(m.group(1))
            return max(2025, min(2033, y))
    return fallback


def _count_stripped_pii(root: ET.Element) -> XmlPiiStats:
    ident = 0
    addr = 0
    keys = 0
    freetext = 0

    def _walk(node: ET.Element) -> None:
        nonlocal ident, addr, keys, freetext
        for attr_name, attr_val in node.attrib.items():
            if _local_tag(attr_name) == "Id" and str(attr_val).strip():
                keys += 1
        tag = _local_tag(node.tag)
        if tag in IDENT_TAGS:
            ident += 1
            return
        if tag in ADDRESS_TAGS:
            addr += 1
            return
        if tag in KEY_NUM_TAGS:
            keys += 1
            return
        if tag in FREETEXT_SIG_TAGS:
            freetext += 1
            return
        for child in node:
            _walk(child)

    _walk(root)
    return XmlPiiStats(
        tags_identificacao_removidas=ident,
        tags_endereco_removidas=addr,
        tags_chaves_numeros_removidas=keys,
        tags_texto_livre_removidas=freetext,
    )


def decode_xml_bytes(raw: bytes | str) -> str:
    """Decodifica XML fiscal em UTF-8 com fallback ISO-8859-1."""
    if isinstance(raw, str):
        text = raw
    else:
        try:
            text = raw.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            text = raw.decode("latin-1")
    return text.lstrip("\ufeff").strip()


def sanitize_fiscal_xml(raw_xml: bytes | str) -> SanitizedXmlEnvelope:
    """Parseia XML local, expurga toda PII em memoria e retorna entrada anonimizada."""
    xml_text = decode_xml_bytes(raw_xml)
    if not xml_text:
        raise ValueError("Conteúdo XML vazio.")
    if len(xml_text) > MAX_XML_CHARS:
        raise ValueError("Arquivo XML excede o limite de segurança de 2 MB.")
    if _XXE_PATTERN.search(xml_text):
        raise ValueError("Declarações DOCTYPE/ENTITY (XXE) não são permitidas por segurança.")

    cleaned_for_parse = _XML_DECL_PATTERN.sub("", xml_text, count=1).strip()
    try:
        root = ET.fromstring(cleaned_for_parse)
    except ET.ParseError as exc:
        raise ValueError(f"XML fiscal inválido ou malformado: {exc}") from exc

    pii_stats = _count_stripped_pii(root)

    inf_dps = _find_first(root, "infDPS")
    inf_nfse = _find_first(root, "infNFSe")
    inf_nfe = _find_first(root, "infNFe")

    if inf_dps is not None or inf_nfse is not None or _local_tag(root.tag) in ("NFSe", "DPS"):
        payload = _extract_nfse_nacional(root, inf_nfse, inf_dps)
    elif inf_nfe is not None or _local_tag(root.tag) in ("NFe", "NFCe", "nfeProc"):
        payload = _extract_nfe_or_nfce(root, inf_nfe if inf_nfe is not None else root)
    else:
        raise ValueError(
            "XML não reconhecido como NF-e (<infNFe>), NFC-e ou "
            "NFS-e Padrão Nacional (<infDPS>/<infNFSe>)."
        )

    _assert_dict_has_no_pii(payload)
    model_inp = ValidadorXmlInput.model_validate(payload)
    return SanitizedXmlEnvelope(entrada=model_inp, resumo_sanitizacao=pii_stats)


def _assert_dict_has_no_pii(obj: Any) -> None:
    if isinstance(obj, str):
        reason = detect_pii_in_string(obj)
        if reason:
            raise ValueError(f"Falha na sanitização zero-PII: {reason}")
        return
    if isinstance(obj, list):
        for item in obj:
            _assert_dict_has_no_pii(item)
        return
    if isinstance(obj, dict):
        for val in obj.values():
            _assert_dict_has_no_pii(val)


def _extract_nfe_or_nfce(root: ET.Element, inf_nfe: ET.Element) -> dict[str, Any]:
    ide = _direct_child(inf_nfe, "ide")
    mod_str = _text_of(_direct_child(ide, "mod"))
    tipo_doc: TipoDocumentoXml = "nfce" if mod_str == "65" else "nfe"
    emissao_raw = _text_of(_direct_child(ide, "dhEmi")) or _text_of(_direct_child(ide, "dEmi"))
    ano = _extract_year(emissao_raw)

    emit = _direct_child(inf_nfe, "emit")
    crt_raw = _digits_only(_text_of(_direct_child(emit, "CRT")))
    crt_informado = int(crt_raw) if crt_raw in {"1", "2", "3", "4"} else None
    regime_map: dict[int, RegimeEmitenteXml] = {
        4: "mei_das_fixo",
        1: "me_simples_unificado",
        2: "me_simples_unificado",
        3: "regime_normal",
    }
    regime: RegimeEmitenteXml = (
        regime_map[crt_informado] if crt_informado is not None else "mei_das_fixo"
    )

    dest = _direct_child(inf_nfe, "dest")
    tipo_dest: TipoDestinatarioXml = "pf_consumidor"
    if dest is not None:
        if _find_first(dest, "idEstrangeiro") is not None:
            tipo_dest = "exterior"
        elif _find_first(dest, "CNPJ") is not None:
            tipo_dest = "pj_b2b"

    itens_raw: list[dict[str, Any]] = []
    soma_itens = ZERO
    any_item_ibs = False
    first_cst_ibs: str | None = None
    first_cclass_trib: str | None = None

    for idx, det in enumerate(_direct_children(inf_nfe, "det")[:50], start=1):
        n_item_raw = _digits_only(det.attrib.get("nItem"))
        num_item = int(n_item_raw) if n_item_raw and 1 <= int(n_item_raw) <= 990 else idx
        prod = _direct_child(det, "prod")
        ncm_digits = _digits_only(_text_of(_direct_child(prod, "NCM")))
        ncm = ncm_digits if len(ncm_digits) in (2, 4, 8) else ""
        cfop_digits = _digits_only(_text_of(_direct_child(prod, "CFOP")))
        cfop = cfop_digits if len(cfop_digits) == 4 else "5102"
        v_prod = _safe_decimal(_text_of(_direct_child(prod, "vProd")), ZERO)
        soma_itens = quantize_brl(soma_itens + v_prod)

        imposto = _direct_child(det, "imposto")
        icms = _direct_child(imposto, "ICMS")
        csosn_digits = _digits_only(_find_text(icms, "CSOSN"))
        csosn = csosn_digits if len(csosn_digits) == 3 else None
        cst_icms_digits = _digits_only(_find_text(icms, "CST"))
        cst_icms = cst_icms_digits if len(cst_icms_digits) == 2 else None

        v_st = max(
            _safe_decimal(_find_text(icms, "vICMSST"), ZERO),
            _safe_decimal(_find_text(icms, "vICMSSTRet"), ZERO),
        )
        possui_st = bool(
            v_st > ZERO or (csosn in ST_CSOSNS) or (cst_icms in ST_CSTS) or (cfop in ST_CFOPS)
        )

        pis = _direct_child(imposto, "PIS")
        cofins = _direct_child(imposto, "COFINS")
        cst_pis_digits = _digits_only(_find_text(pis, "CST") or _find_text(cofins, "CST"))
        cst_pis_cofins = cst_pis_digits if len(cst_pis_digits) == 2 else None

        ibs_node = _find_first(imposto, "IBSCBS") if imposto is not None else None
        has_item_ibs = ibs_node is not None
        if has_item_ibs:
            any_item_ibs = True
            if first_cst_ibs is None:
                c_digits = _digits_only(_find_text(ibs_node, "CST"))
                if len(c_digits) == 3:
                    first_cst_ibs = c_digits
            if first_cclass_trib is None:
                cc_digits = _digits_only(_find_text(ibs_node, "cClassTrib"))
                if len(cc_digits) == 6:
                    first_cclass_trib = cc_digits

        itens_raw.append(
            {
                "numero_item": num_item,
                "ncm": ncm,
                "cfop": cfop,
                "csosn": csosn,
                "cst_icms": cst_icms,
                "cst_pis_cofins": cst_pis_cofins,
                "valor_item": str(v_prod),
                "possui_icms_st": possui_st,
                "possui_grupo_ibs_cbs": has_item_ibs,
            }
        )

    total_node = _direct_child(inf_nfe, "total")
    icms_tot = _direct_child(total_node, "ICMSTot")
    vnf_text = _text_of(_direct_child(icms_tot, "vNF"))
    valor_total = _safe_decimal(vnf_text, soma_itens) if vnf_text else soma_itens
    if valor_total == ZERO and soma_itens > ZERO:
        valor_total = soma_itens

    ibs_tot = _find_first(total_node, "IBSCBSTot") if total_node is not None else None
    if ibs_tot is None:
        ibs_tot = _find_first(root, "IBSCBSTot")
    possui_ibs = bool(ibs_tot is not None or any_item_ibs)
    if ibs_tot is not None:
        if first_cst_ibs is None:
            c_digits = _digits_only(_find_text(ibs_tot, "CST"))
            if len(c_digits) == 3:
                first_cst_ibs = c_digits
        if first_cclass_trib is None:
            cc_digits = _digits_only(_find_text(ibs_tot, "cClassTrib"))
            if len(cc_digits) == 6:
                first_cclass_trib = cc_digits

    return {
        "tipo_documento": tipo_doc,
        "regime_emitente": regime,
        "tipo_destinatario": tipo_dest,
        "ano_competencia": ano,
        "crt_informado": crt_informado,
        "op_simp_nac": None,
        "valor_total_documento": str(valor_total),
        "c_trib_nac": None,
        "nbs": None,
        "iss_retido": False,
        "exportacao_servico": bool(any(it["cfop"].startswith("7") for it in itens_raw)),
        "possui_bloco_ibs_cbs": possui_ibs,
        "cst_ibs_cbs": first_cst_ibs,
        "cclass_trib": first_cclass_trib,
        "itens": itens_raw,
    }


def _extract_nfse_nacional(
    root: ET.Element,
    inf_nfse: ET.Element | None,
    inf_dps: ET.Element | None,
) -> dict[str, Any]:
    if inf_dps is not None:
        scope = inf_dps
    elif inf_nfse is not None:
        scope = inf_nfse
    else:
        scope = root
    ano = _extract_year(_find_text(scope, "dCompet") or _find_text(scope, "dhEmi"))

    op_raw = _digits_only(_find_text(scope, "opSimpNac"))
    op_simp_nac = int(op_raw) if op_raw in {"1", "2", "3"} else None
    reg_ap_raw = _digits_only(_find_text(scope, "regApTribSN"))

    if op_simp_nac == 2:
        regime: RegimeEmitenteXml = "mei_das_fixo"
    elif op_simp_nac == 3:
        regime = "me_simples_hibrido" if reg_ap_raw == "3" else "me_simples_unificado"
    elif op_simp_nac == 1:
        regime = "regime_normal"
    else:
        regime = "mei_das_fixo"

    toma = _find_first(scope, "toma")
    tipo_dest: TipoDestinatarioXml = "pf_consumidor"
    if toma is not None:
        if _find_first(toma, "NIF") is not None or _find_first(toma, "cNaoNIF") is not None:
            tipo_dest = "exterior"
        elif _find_first(toma, "CNPJ") is not None:
            tipo_dest = "pj_b2b"

    serv = _find_first(scope, "serv")
    ctrib_raw = _find_text(serv, "cTribNac") if serv is not None else _find_text(root, "cTribNac")
    ctrib_digits = _digits_only(ctrib_raw)
    c_trib_nac = ctrib_digits if len(ctrib_digits) == 6 else None
    nbs_raw = _find_text(serv, "cNBS") if serv is not None else _find_text(root, "cNBS")
    nbs_digits = _digits_only(nbs_raw)
    nbs = nbs_digits if len(nbs_digits) == 9 else None

    trib_issqn = _digits_only(_find_text(root, "tribISSQN"))
    exportacao_servico = bool(
        (serv is not None and _find_first(serv, "comExt") is not None) or trib_issqn == "3"
    )
    if exportacao_servico and tipo_dest == "pf_consumidor":
        tipo_dest = "exterior"

    tp_ret = _digits_only(_find_text(root, "tpRetISSQN"))
    iss_retido = tp_ret in {"2", "3"}

    vserv_raw = (
        _find_text(scope, "vServ") or _find_text(inf_nfse, "vLiq") or _find_text(root, "vBC")
    )
    valor_total = _safe_decimal(vserv_raw, ZERO)

    ibs_node = _find_first(root, "IBSCBS")
    possui_ibs = ibs_node is not None
    cst_ibs: str | None = None
    cclass_trib: str | None = None
    if ibs_node is not None:
        c_digits = _digits_only(_find_text(ibs_node, "CST"))
        if len(c_digits) == 3:
            cst_ibs = c_digits
        cc_digits = _digits_only(_find_text(ibs_node, "cClassTrib"))
        if len(cc_digits) == 6:
            cclass_trib = cc_digits

    return {
        "tipo_documento": "nfse_nacional",
        "regime_emitente": regime,
        "tipo_destinatario": tipo_dest,
        "ano_competencia": ano,
        "crt_informado": None,
        "op_simp_nac": op_simp_nac,
        "valor_total_documento": str(valor_total),
        "c_trib_nac": c_trib_nac,
        "nbs": nbs,
        "iss_retido": iss_retido,
        "exportacao_servico": exportacao_servico,
        "possui_bloco_ibs_cbs": possui_ibs,
        "cst_ibs_cbs": cst_ibs,
        "cclass_trib": cclass_trib,
        "itens": [],
    }


__all__ = [
    "ADDRESS_TAGS",
    "FREETEXT_SIG_TAGS",
    "IDENT_TAGS",
    "KEY_NUM_TAGS",
    "SAMPLE_XML_NFE_MEI_2027",
    "SAMPLE_XML_NFE_ME_BITRIBUTACAO",
    "SAMPLE_XML_NFSE_NACIONAL_2027",
    "SanitizedXmlEnvelope",
    "XmlPiiStats",
    "decode_xml_bytes",
    "sanitize_fiscal_xml",
]
