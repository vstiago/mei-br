"""Ferramenta 25: Validador Offline de XML (NFS-e Padrao Nacional & NF-e 2027)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO, format_brl, quantize_brl
from mei_br.models import (
    DiagnosticoXmlItem,
    RegimeEmitenteXml,
    StatusGeralXml,
    ValidadorXmlInput,
    ValidadorXmlResult,
)
from mei_br.params import StatutoryParams

MONO_NCM_PREFIXES: tuple[str, ...] = (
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
)
ST_CFOPS: tuple[str, ...] = ("5401", "5403", "5404", "5405", "6401", "6403", "6404")
NORMAL_CFOPS: tuple[str, ...] = ("5101", "5102", "5103", "6101", "6102")
MEI_VEDADO_CSOSNS: tuple[str, ...] = ("101", "201", "202", "203")
ST_CSOSNS: tuple[str, ...] = ("201", "202", "203", "500")
ST_CSTS: tuple[str, ...] = ("10", "30", "60", "70")

_REGIME_LABELS: dict[RegimeEmitenteXml, str] = {
    "mei_das_fixo": "MEI (SIMEI - DAS Fixo)",
    "me_simples_unificado": "ME Simples Nacional (DAS Unificado)",
    "me_simples_hibrido": "ME Simples Hibrido (IBS/CBS por fora)",
    "regime_normal": "Regime Normal (Lucro Presumido / Real)",
}


def evaluate_validador_xml(
    inp: ValidadorXmlInput,
    params: StatutoryParams,
) -> ValidadorXmlResult:
    """Audita resumo estruturado e zero-PII de XML NF-e, NFC-e ou NFS-e Padrao Nacional."""
    itens_ativos = inp.itens if inp.tipo_documento in ("nfe", "nfce") else []
    soma_itens = ZERO
    for it in itens_ativos:
        soma_itens = quantize_brl(soma_itens + quantize_brl(it.valor_item))

    valor_doc = (
        quantize_brl(inp.valor_total_documento)
        if inp.valor_total_documento is not None
        else soma_itens
    )

    diags: list[DiagnosticoXmlItem] = []

    # 1) Consistencia de regime / CRT / opSimpNac
    if inp.tipo_documento in ("nfe", "nfce"):
        if inp.regime_emitente == "mei_das_fixo":
            if inp.crt_informado is None:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_AUSENTE",
                        categoria="regime_crt",
                        severidade="alerta",
                        titulo="Tag <CRT> ausente no XML NF-e/NFC-e",
                        detalhe=(
                            "Nao foi encontrado <CRT> no bloco <emit>. Desde a NT 2024.001, "
                            "emitente MEI deve informar CRT = 4."
                        ),
                        recomendacao="Preencher <CRT>4</CRT> no cadastro fiscal do emissor.",
                        base_legal="Ajuste SINIEF 03/2024 e NT NF-e 2024.001",
                    )
                )
            elif inp.crt_informado != 4:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_MEI_DEVE_SER_4",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo=f"MEI informou CRT = {inp.crt_informado} (esperado CRT = 4)",
                        detalhe=(
                            f"Documento de emitente MEI com CRT={inp.crt_informado}. "
                            "A SEFAZ exige CRT=4 especifico para MEI (SIMEI), evitando "
                            "rejeicoes e classificacao incorreta como Simples Nacional ME."
                        ),
                        recomendacao=(
                            "Alterar o Codigo de Regime Tributario no emissor para CRT = 4 (MEI)."
                        ),
                        base_legal="NT NF-e 2024.001 e Ajuste SINIEF 07/2005",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_MEI_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="CRT = 4 compativel com emitente MEI",
                        detalhe="Emitente identificado corretamente como MEI (CRT = 4).",
                        recomendacao="Manter CRT = 4 enquanto enquadrado no SIMEI.",
                        base_legal="NT NF-e 2024.001",
                    )
                )
        elif inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido"):
            if inp.crt_informado == 4:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_4_EXCLUSIVO_MEI",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo="ME do Simples Nacional usou CRT = 4 (exclusivo MEI)",
                        detalhe=(
                            "CRT = 4 e exclusivo para MEI. Microempresa optante pelo Simples "
                            "Nacional deve emitir com CRT = 1 (ou CRT = 2 se acima do sublimite)."
                        ),
                        recomendacao=(
                            "Corrigir para CRT = 1 no emissor apos desenquadramento do MEI."
                        ),
                        base_legal="NT NF-e 2024.001 e LC 123/2006",
                    )
                )
            elif inp.crt_informado == 3:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_3_INCOMPATIVEL_SIMPLES",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo="CRT = 3 (Regime Normal) em emitente do Simples Nacional",
                        detalhe=(
                            "Emitente informado como ME do Simples Nacional esta com CRT = 3 "
                            "(Lucro Presumido/Real), gerando destaque/CST incompativel."
                        ),
                        recomendacao=(
                            "Ajustar para CRT = 1 (Simples Nacional) antes da transmissao."
                        ),
                        base_legal="Ajuste SINIEF 07/2005 e Res. CGSN 140/2018",
                    )
                )
            elif inp.crt_informado == 2:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_2_EXCEDE_SUBLIMITE",
                        categoria="regime_crt",
                        severidade="alerta",
                        titulo="CRT = 2 (Simples com excesso de sublimite R$ 3,6M)",
                        detalhe=(
                            "CRT = 2 indica recolhimento de ICMS fora do DAS por estouro do "
                            "sublimite estadual (R$ 3,6 milhoes)."
                        ),
                        recomendacao=(
                            "Confirmar RBT12 para validar se nao houve retorno ao CRT = 1."
                        ),
                        base_legal="LC 123/2006 art. 19 e art. 20",
                    )
                )
            elif inp.crt_informado == 1:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_SIMPLES_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="CRT = 1 coerente com ME optante pelo Simples Nacional",
                        detalhe="Codigo de Regime Tributario 1 valido para Simples Nacional.",
                        recomendacao="Manter CRT = 1 abaixo do sublimite estadual de R$ 3,6M.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_AUSENTE",
                        categoria="regime_crt",
                        severidade="alerta",
                        titulo="Tag <CRT> nao localizada no XML",
                        detalhe="Esperado CRT = 1 para ME optante pelo Simples Nacional.",
                        recomendacao="Informar <CRT>1</CRT> no grupo <emit>.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
        else:
            if inp.crt_informado in (1, 4):
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_SIMPLES_EM_REGIME_NORMAL",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo=f"CRT = {inp.crt_informado} incompativel com Regime Normal",
                        detalhe=(
                            "Empresas fora do Simples Nacional (Presumido/Real) devem "
                            "informar CRT = 3."
                        ),
                        recomendacao="Alterar <CRT> para 3 no cadastro fiscal.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
            elif inp.crt_informado == 3:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_NORMAL_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="CRT = 3 coerente com Regime Normal",
                        detalhe="Emitente identificado corretamente em Regime Normal (CRT = 3).",
                        recomendacao="Manter CST de ICMS/PIS/COFINS do Regime Normal.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CRT_AUSENTE",
                        categoria="regime_crt",
                        severidade="alerta",
                        titulo="Tag <CRT> ausente ou divergente para Regime Normal",
                        detalhe="Esperado <CRT>3</CRT> para Lucro Presumido ou Real.",
                        recomendacao="Confirmar <CRT>3</CRT> no arquivo XML.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
    else:
        if inp.regime_emitente == "mei_das_fixo":
            if inp.op_simp_nac is not None and inp.op_simp_nac != 2:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_OP_SIMP_NAC_MEI",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo=(
                            f"NFS-e MEI informou opSimpNac = {inp.op_simp_nac} (esperado 2 = SIMEI)"
                        ),
                        detalhe=(
                            "No layout do Padrao Nacional da NFS-e/DPS, opSimpNac = 2 "
                            "identifica o optante pelo SIMEI (MEI), enquanto 3 e ME/EPP."
                        ),
                        recomendacao="Ajustar <opSimpNac>2</opSimpNac> no grupo <regTrib> da DPS.",
                        base_legal="Layout Padrao Nacional NFS-e (CGNFS-e / LC 214/2025)",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_OP_SIMP_NAC_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="Enquadramento NFS-e compativel com MEI (opSimpNac = 2)",
                        detalhe="Indicador de optante SIMEI consistente na NFS-e Nacional.",
                        recomendacao="Confirmar parametrizacao SIMEI no Emissor Nacional gov.br.",
                        base_legal="Res. CGSN 140/2018 e CGSN 195/2026",
                    )
                )
        elif inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido"):
            if inp.op_simp_nac == 2:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_OP_SIMP_NAC_ME",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo="ME informou opSimpNac = 2 (exclusivo MEI)",
                        detalhe=(
                            "Microempresa fora do SIMEI deve declarar opSimpNac = 3 "
                            "(Optante ME/EPP) na NFS-e Padrao Nacional."
                        ),
                        recomendacao="Atualizar cadastro da DPS para opSimpNac = 3.",
                        base_legal="Layout Padrao Nacional NFS-e (CGNFS-e)",
                    )
                )
            elif inp.op_simp_nac == 1:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_NAO_OPTANTE_SIMPLES",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo="opSimpNac = 1 (Nao Optante) em NFS-e do Simples Nacional",
                        detalhe="Microempresa optante pelo Simples deve preencher opSimpNac = 3.",
                        recomendacao="Corrigir <opSimpNac>3</opSimpNac> antes de transmitir a DPS.",
                        base_legal="Layout Padrao Nacional NFS-e",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_OP_SIMP_NAC_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="Enquadramento opSimpNac compativel com ME Simples Nacional",
                        detalhe="Grupo <regTrib> alinhado a Microempresa no Simples Nacional.",
                        recomendacao="Manter opSimpNac = 3 nas emissoes municipais/nacionais.",
                        base_legal="Res. CGSN 140/2018 e 190/2026",
                    )
                )
        else:
            if inp.op_simp_nac in (2, 3):
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_REGIME_NORMAL_OP_ERRADO",
                        categoria="regime_crt",
                        severidade="erro",
                        titulo=(f"Empresa Regime Normal informou opSimpNac = {inp.op_simp_nac}"),
                        detalhe="Emitente fora do Simples deve usar opSimpNac = 1 (Nao Optante).",
                        recomendacao="Alterar <opSimpNac>1</opSimpNac> na DPS.",
                        base_legal="Layout Padrao Nacional NFS-e",
                    )
                )
            else:
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFSE_OP_SIMP_NAC_OK",
                        categoria="regime_crt",
                        severidade="ok",
                        titulo="Enquadramento NFS-e compativel com Regime Normal",
                        detalhe="Indicador nao optante alinhado ao Regime Normal.",
                        recomendacao="Verificar retencoes de PIS/COFINS/CSLL/ISS conforme tomador.",
                        base_legal="Layout Padrao Nacional NFS-e",
                    )
                )

    rec_mono_puro = Decimal("0.00")
    rec_st_puro = Decimal("0.00")
    rec_ambos = Decimal("0.00")
    rec_iss_retido = Decimal("0.00")
    alerta_bitributacao = False

    # 2) NF-e / NFC-e item-level rules: CSOSN x CFOP + Monofasicos / ICMS-ST
    if inp.tipo_documento in ("nfe", "nfce"):
        if len(itens_ativos) == 0:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFE_SEM_ITENS",
                    categoria="csosn_cfop",
                    severidade="alerta",
                    titulo="Nenhum item <det> informado para auditoria CFOP/CSOSN",
                    detalhe=(
                        "Adicione ao menos 1 item (NCM, CFOP, CSOSN e CST PIS/COFINS) "
                        "ou carregue o XML NF-e/NFC-e completo localmente."
                    ),
                    recomendacao="Informar itens <det> para auditar bitributacao e rejeicoes.",
                    base_legal="Ajuste SINIEF 07/2005",
                )
            )
        for item in itens_ativos:
            item_val = quantize_brl(item.valor_item)
            item_has_csosn_issue = False

            if inp.regime_emitente == "mei_das_fixo" and item.csosn in MEI_VEDADO_CSOSNS:
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CSOSN_CREDITO_VEDADO_MEI",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=f"Item {item.numero_item}: CSOSN {item.csosn} vedado ao MEI (CRT=4)",
                        detalhe=(
                            f"MEI (CRT=4) nao transfere credito de ICMS nem usa CSOSN "
                            f"{item.csosn} (permissao de credito/ST substituto)."
                        ),
                        recomendacao=(
                            "Substituir por CSOSN 102 (tributado sem credito) ou 500 (ST)."
                        ),
                        base_legal="NT NF-e 2024.001 e Res. CGSN 140/2018",
                    )
                )
            elif (
                inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido")
                and item.csosn is None
                and item.cst_icms is not None
            ):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CST_EM_VEZ_DE_CSOSN",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=f"Item {item.numero_item}: CST {item.cst_icms} usado no Simples",
                        detalhe=(
                            "Empresas do Simples Nacional devem utilizar CSOSN (3 digitos) "
                            "e nao CST (2 digitos) de Regime Normal."
                        ),
                        recomendacao=(
                            "Converter CST de ICMS para o CSOSN equivalente (101/102/500)."
                        ),
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
            elif (
                inp.regime_emitente == "regime_normal"
                and item.csosn is not None
                and item.cst_icms is None
            ):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CSOSN_EM_REGIME_NORMAL",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=(
                            f"Item {item.numero_item}: CSOSN {item.csosn} em Regime Normal (CRT=3)"
                        ),
                        detalhe="Regime Normal (Presumido/Real) exige CST de 2 digitos.",
                        recomendacao="Substituir CSOSN por CST de ICMS (00, 10, 20, 40, 60 etc.).",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )
            elif item.csosn == "900":
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CSOSN_900_GENERICO",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="alerta",
                        titulo=f"Item {item.numero_item}: CSOSN 900 (Outros) em uso",
                        detalhe=(
                            "CSOSN 900 e generico e frequentemente bloqueia identificacao "
                            "automatica de ICMS-ST ou gera alertas em malhas estaduais."
                        ),
                        recomendacao="Prefira 102 (venda normal) ou 500 (mercadoria ja com ST).",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )

            if item.cfop in ST_CFOPS and item.csosn in ("101", "102"):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CFOP_ST_COM_CSOSN_TRIBUTADO",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=(
                            f"Item {item.numero_item}: CFOP {item.cfop} (ST) com "
                            f"CSOSN {item.csosn} (tributado normal)"
                        ),
                        detalhe=(
                            f"Conflito critico: CFOP {item.cfop} indica Substituicao Tributaria, "
                            f"mas CSOSN {item.csosn} marca tributacao integral de ICMS no DAS."
                        ),
                        recomendacao=(
                            "Se ja houve retencao anterior de ST, corrigir CSOSN para 500. "
                            "Se nao ha ST, corrigir CFOP para 5102."
                        ),
                        base_legal="Ajuste SINIEF 07/2005 e LC 123/2006 art. 18 § 4o-A",
                    )
                )
            elif item.cfop in NORMAL_CFOPS and item.csosn == "500":
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CFOP_NORMAL_COM_CSOSN_500",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=(
                            f"Item {item.numero_item}: CFOP {item.cfop} (sem ST) com CSOSN 500 (ST)"
                        ),
                        detalhe=(
                            "CSOSN 500 exige operacao de contribuinte substituido "
                            "(CFOP 5405 na revenda interna com ST)."
                        ),
                        recomendacao=(
                            "Corrigir CFOP para 5405 se a mercadoria possui ICMS-ST anterior, "
                            "ou alterar CSOSN para 102 se nao houver ST."
                        ),
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )

            if inp.tipo_documento == "nfce" and item.cfop.startswith("6"):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="NFCE_CFOP_INTERESTADUAL",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=(
                            f"Item {item.numero_item}: NFC-e (mod=65) com CFOP "
                            f"interestadual {item.cfop}"
                        ),
                        detalhe=(
                            "NFC-e e restrita a operacao presencial/interna no estado (CFOP 5xxx)."
                        ),
                        recomendacao="Emitir NF-e modelo 55 para operacoes interestaduais (6xxx).",
                        base_legal="Ajuste SINIEF 19/2016 (NFC-e)",
                    )
                )

            if (
                item.cfop.startswith("6")
                and item.csosn == "101"
                and inp.tipo_destinatario == "pf_consumidor"
            ):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CSOSN_101_INTERESTADUAL_NAO_CONTRIB",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="erro",
                        titulo=(
                            f"Item {item.numero_item}: CSOSN 101 para consumidor PF "
                            "nao contribuinte"
                        ),
                        detalhe=(
                            "CSOSN 101 permite aproveitamento de credito por destinatario PJ "
                            "contribuinte do ICMS; consumidor PF nao aproveita credito."
                        ),
                        recomendacao="Alterar CSOSN 101 para CSOSN 102 em vendas a PF.",
                        base_legal="Ajuste SINIEF 07/2005 e EC 87/2015",
                    )
                )

            if item.cfop.startswith("7") and item.csosn in ("101", "102"):
                item_has_csosn_issue = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CFOP_EXPORTACAO_CSOSN",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="alerta",
                        titulo=(
                            f"Item {item.numero_item}: CFOP de exportacao {item.cfop} "
                            f"com CSOSN {item.csosn}"
                        ),
                        detalhe=(
                            "Operacoes de exportacao tem imunidade constitucional; normalmente "
                            "utilizam CSOSN 300 (imune) ou 400 (nao tributada)."
                        ),
                        recomendacao="Verificar uso de CSOSN 300 e segregar receita no PGDAS-D.",
                        base_legal="CF art. 155 § 2o X 'a' e LC 123 art. 18 § 14",
                    )
                )

            if not item_has_csosn_issue:
                cod_trib = item.csosn if item.csosn is not None else (item.cst_icms or "--")
                diags.append(
                    DiagnosticoXmlItem(
                        codigo="CSOSN_CFOP_ITEM_OK",
                        categoria="csosn_cfop",
                        item_referencia=item.numero_item,
                        severidade="ok",
                        titulo=f"Item {item.numero_item}: CFOP {item.cfop} e codigo {cod_trib} OK",
                        detalhe="Combinacao CFOP x CSOSN/CST consistente com o regime.",
                        recomendacao="Sem ajustes de CFOP/CSOSN necessarios para este item.",
                        base_legal="Ajuste SINIEF 07/2005",
                    )
                )

            # Bitributacao Monofasico + ICMS-ST
            is_mono = len(item.ncm) >= 4 and item.ncm[:4] in MONO_NCM_PREFIXES
            is_st = bool(
                item.possui_icms_st
                or item.csosn in ST_CSOSNS
                or item.cst_icms in ST_CSTS
                or item.cfop in ST_CFOPS
            )

            if is_mono and is_st:
                rec_ambos = quantize_brl(rec_ambos + item_val)
            elif is_mono:
                rec_mono_puro = quantize_brl(rec_mono_puro + item_val)
            elif is_st:
                rec_st_puro = quantize_brl(rec_st_puro + item_val)

            if is_mono and item.cst_pis_cofins not in ("04", "06"):
                cst_txt = item.cst_pis_cofins or "ausente"
                is_me_or_norm = inp.regime_emitente != "mei_das_fixo"
                if inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido"):
                    alerta_bitributacao = True
                diags.append(
                    DiagnosticoXmlItem(
                        codigo=(
                            "MONO_CST_TRIBUTADO_INTEGRAL"
                            if is_me_or_norm
                            else "MONO_CST_ATUALIZAR_REVENDA"
                        ),
                        categoria="bitributacao_st_mono",
                        item_referencia=item.numero_item,
                        severidade="erro" if is_me_or_norm else "alerta",
                        titulo=(
                            f"Item {item.numero_item}: NCM monofasico {item.ncm} com "
                            f"CST PIS/COFINS '{cst_txt}'"
                        ),
                        detalhe=(
                            f"NCM {item.ncm} pertence a grupo de tributacao monofasica de "
                            f"PIS/COFINS (CST esperado 04 ou 06 na revenda). Valor "
                            f"{format_brl(item_val)} em risco de bitributacao caso nao seja "
                            "segregado no PGDAS-D."
                        ),
                        recomendacao=(
                            "Ajustar CST PIS/COFINS para 04 na revenda e segregar na Ferramenta 16 "
                            "(PGDAS-D / recuperacao 5 anos)."
                        ),
                        base_legal="LC 123/2006 art. 18 § 4o-A I e Lei 10.147/2000",
                    )
                )
            elif is_mono:
                if inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido"):
                    alerta_bitributacao = True
                    diags.append(
                        DiagnosticoXmlItem(
                            codigo="MONO_SEGREGAR_PGDAS",
                            categoria="bitributacao_st_mono",
                            item_referencia=item.numero_item,
                            severidade="alerta",
                            titulo=(
                                f"Item {item.numero_item}: Receita monofasica "
                                f"({format_brl(item_val)}) — segregar no PGDAS-D"
                            ),
                            detalhe=(
                                f"NCM {item.ncm} com CST PIS/COFINS {item.cst_pis_cofins} OK no "
                                "XML. Na apuracao mensal do Simples, segregue esta receita para "
                                "nao pagar PIS/COFINS em duplicidade no DAS."
                            ),
                            recomendacao=(
                                "Simular economia e 60 meses retroativos na Ferramenta 16."
                            ),
                            base_legal="LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25-A",
                        )
                    )
                else:
                    diags.append(
                        DiagnosticoXmlItem(
                            codigo="MONO_CST_OK",
                            categoria="bitributacao_st_mono",
                            item_referencia=item.numero_item,
                            severidade="ok",
                            titulo=(
                                f"Item {item.numero_item}: Monofasico com CST {item.cst_pis_cofins}"
                            ),
                            detalhe=f"NCM monofasico {item.ncm} marcado com CST aliquota zero.",
                            recomendacao="Guardar XML caso migre futuramente para ME (PGDAS-D).",
                            base_legal="Lei 10.147/2000 e Lei 10.485/2002",
                        )
                    )

            if is_st:
                if inp.regime_emitente in ("me_simples_unificado", "me_simples_hibrido"):
                    alerta_bitributacao = True
                    diags.append(
                        DiagnosticoXmlItem(
                            codigo="ICMS_ST_SEGREGAR_PGDAS",
                            categoria="bitributacao_st_mono",
                            item_referencia=item.numero_item,
                            severidade="alerta",
                            titulo=(
                                f"Item {item.numero_item}: ICMS-ST detectado "
                                f"({format_brl(item_val)}) — segregar ICMS no PGDAS-D"
                            ),
                            detalhe=(
                                f"CSOSN {item.csosn or '--'} / CFOP {item.cfop} indica ICMS-ST "
                                "retido anteriormente. Exclua a fracao de ICMS no PGDAS-D."
                            ),
                            recomendacao="Lancar valor na coluna ICMS-ST da Ferramenta 16.",
                            base_legal="LC 123/2006 art. 18 § 4o-A I e Res. CGSN 140 art. 25",
                        )
                    )
                else:
                    diags.append(
                        DiagnosticoXmlItem(
                            codigo="ICMS_ST_IDENTIFICADO_OK",
                            categoria="bitributacao_st_mono",
                            item_referencia=item.numero_item,
                            severidade="ok",
                            titulo=f"Item {item.numero_item}: Indicador ICMS-ST coerente",
                            detalhe=f"Operacao identificada com ICMS-ST ({format_brl(item_val)}).",
                            recomendacao="Manter XMLs de compra com ST para conferencia fiscal.",
                            base_legal="LC 123/2006 art. 13 § 1o XIII 'a'",
                        )
                    )

    # 3) NFS-e Padrao Nacional rules (cTribNac, NBS, ISS Retido, PF 2027)
    if inp.tipo_documento == "nfse_nacional":
        if not inp.c_trib_nac:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFSE_CTRIBNAC_AUSENTE",
                    categoria="iss_nfse",
                    severidade="erro",
                    titulo="Codigo cTribNac (6 digitos) ausente na NFS-e Nacional",
                    detalhe=(
                        "O Padrao Nacional da NFS-e exige codigo cTribNac de 6 digitos "
                        "(correspondente a Lista de Servicos da LC 116/2003)."
                    ),
                    recomendacao="Preencher <cTribNac> conforme atividade no Emissor Nacional.",
                    base_legal="LC 116/2003 e Res. CGSN 195/2026 / Padrao Nacional NFS-e",
                )
            )
        else:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFSE_CTRIBNAC_OK",
                    categoria="iss_nfse",
                    severidade="ok",
                    titulo=f"Codigo cTribNac {inp.c_trib_nac} presente",
                    detalhe="Codigo nacional de tributacao preenchido com 6 digitos.",
                    recomendacao="Confirmar correspondencia com o CNAE autorizado.",
                    base_legal="Layout Padrao Nacional NFS-e",
                )
            )

        if not inp.nbs:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFSE_NBS_AUSENTE",
                    categoria="iss_nfse",
                    severidade="alerta",
                    titulo="Codigo cNBS (9 digitos) ausente na NFS-e",
                    detalhe=(
                        "A Nomenclatura Brasileira de Servicos (cNBS) integra a correlacao "
                        "do Padrao Nacional com IBS/CBS (NT SE/CGNFS-e) e exportacoes."
                    ),
                    recomendacao="Informar <cNBS> compativel com o <cTribNac> informado.",
                    base_legal="LC 214/2025 e Nota Tecnica SE/CGNFS-e",
                )
            )
        else:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFSE_NBS_OK",
                    categoria="iss_nfse",
                    severidade="ok",
                    titulo=f"Codigo cNBS {inp.nbs} preenchido",
                    detalhe="Correlacao NBS de 9 digitos presente na DPS/NFS-e.",
                    recomendacao="Manter cNBS alinhado ao cTribNac.",
                    base_legal="Nota Tecnica SE/CGNFS-e",
                )
            )

        if inp.iss_retido and inp.exportacao_servico:
            rec_iss_retido = valor_doc
            diags.append(
                DiagnosticoXmlItem(
                    codigo="ISS_RETIDO_EXPORTACAO",
                    categoria="iss_nfse",
                    severidade="erro",
                    titulo="ISS retido indevido em exportacao de servicos",
                    detalhe=(
                        "Exportacao de servicos com resultado no exterior goza de nao "
                        "incidencia de ISS, vedando retencao na fonte."
                    ),
                    recomendacao="Alterar tpRetISSQN para 1 (nao retido) e tribISSQN = 3.",
                    base_legal="LC 116/2003 art. 2o I e LC 214/2025 art. 79",
                )
            )
        elif inp.iss_retido and inp.regime_emitente == "mei_das_fixo":
            rec_iss_retido = valor_doc
            diags.append(
                DiagnosticoXmlItem(
                    codigo="ISS_RETIDO_INDEVIDO_MEI",
                    categoria="iss_nfse",
                    severidade="erro",
                    titulo="MEI com ISS retido pelo tomador (vedado pela Res. CGSN 140)",
                    detalhe=(
                        "A NFS-e marca retencao de ISS (tpRetISSQN=2/3), porem o MEI recolhe "
                        "ISS em valor fixo no DAS-MEI. Retencao gera desconto indevido na fatura."
                    ),
                    recomendacao=(
                        "Substituir/cancelar a NFS-e corrigindo tpRetISSQN = 1 (nao retido)."
                    ),
                    base_legal="Res. CGSN 140/2018 art. 103 § 4o II e art. 94",
                )
            )
        elif inp.iss_retido and inp.regime_emitente in (
            "me_simples_unificado",
            "me_simples_hibrido",
        ):
            rec_iss_retido = valor_doc
            alerta_bitributacao = True
            diags.append(
                DiagnosticoXmlItem(
                    codigo="ISS_RETIDO_SEGREGACAO_PGDAS",
                    categoria="iss_nfse",
                    severidade="alerta",
                    titulo=(f"ISS retido na fonte ({format_brl(valor_doc)}) — segregar no PGDAS-D"),
                    detalhe=(
                        "Confirmar se o servico se enquadra nas excecoes do art. 3o da LC 116 "
                        "e segregar a receita com ISS retido no PGDAS-D (Ferramenta 16)."
                    ),
                    recomendacao="Evite pagar ISS duas vezes informando retencao na Ferramenta 16.",
                    base_legal="LC 123/2006 art. 18 § 4o IV e LC 116/2003 art. 3o",
                )
            )
        elif inp.iss_retido:
            rec_iss_retido = valor_doc
            diags.append(
                DiagnosticoXmlItem(
                    codigo="ISS_RETIDO_NORMAL_OK",
                    categoria="iss_nfse",
                    severidade="ok",
                    titulo=f"ISS retido sinalizado ({format_brl(valor_doc)})",
                    detalhe="Retencao marcada para tomador em Regime Normal.",
                    recomendacao="Conciliar recolhimento de ISS retido na escrituracao municipal.",
                    base_legal="LC 116/2003 art. 6o",
                )
            )

        if (
            inp.ano_competencia >= 2027
            and inp.regime_emitente == "mei_das_fixo"
            and inp.tipo_destinatario == "pf_consumidor"
        ):
            diags.append(
                DiagnosticoXmlItem(
                    codigo="NFSE_MEI_PF_2027_OK",
                    categoria="iss_nfse",
                    severidade="ok",
                    titulo="Emissao para Pessoa Fisica alinhada ao ciclo 2027 (CGSN 195)",
                    detalhe=(
                        "NFS-e emitida para CPF/consumidor final no Padrao Nacional; conferir "
                        "na Ferramenta 5 eventuais dispensas/consolidacao mensal."
                    ),
                    recomendacao="Manter emissao no Portal Nacional quando exigivel.",
                    base_legal="Res. CGSN 195/2026 e CGSN 196/2026",
                )
            )

    # 4) IBS / CBS 2026-2027 structural check
    has_ibs_cbs = bool(
        inp.possui_bloco_ibs_cbs or any(it.possui_grupo_ibs_cbs for it in itens_ativos)
    )
    if inp.regime_emitente in ("regime_normal", "me_simples_hibrido"):
        if not has_ibs_cbs:
            is_err = inp.ano_competencia >= 2027 or inp.regime_emitente == "regime_normal"
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_BLOCO_AUSENTE",
                    categoria="ibs_cbs_2027",
                    severidade="erro" if is_err else "alerta",
                    titulo=f"Grupo <IBSCBS> ausente no layout {inp.ano_competencia}",
                    detalhe=(
                        f"Emitente ({_REGIME_LABELS[inp.regime_emitente]}) sem bloco "
                        "<IBSCBS>/<IBSCBSTot> no XML. Emissor deve informar CST e cClassTrib "
                        "conforme NT da Reforma Tributaria."
                    ),
                    recomendacao="Atualizar versao/layout do emissor para preencher grupo IBSCBS.",
                    base_legal="NT NF-e 2025.002, NT CGNFS-e e LC 214/2025",
                )
            )
        elif not inp.cst_ibs_cbs or not inp.cclass_trib:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_CODIGOS_INCOMPLETOS",
                    categoria="ibs_cbs_2027",
                    severidade="erro",
                    titulo="Grupo <IBSCBS> presente com CST ou cClassTrib incompleto",
                    detalhe=(
                        f"CST={inp.cst_ibs_cbs or 'ausente'} / "
                        f"cClassTrib={inp.cclass_trib or 'ausente'}. Ambos sao obrigatorios "
                        "dentro do grupo <IBSCBS>."
                    ),
                    recomendacao="Preencher CST (3 digitos) e cClassTrib (6 digitos) no XML.",
                    base_legal="NT NF-e 2025.002 e LC 214/2025",
                )
            )
        else:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_ESTRUTURA_OK",
                    categoria="ibs_cbs_2027",
                    severidade="ok",
                    titulo=(
                        f"Grupo <IBSCBS> completo (CST {inp.cst_ibs_cbs} / "
                        f"cClassTrib {inp.cclass_trib})"
                    ),
                    detalhe="Tags estruturais de IBS/CBS presentes e padronizadas.",
                    recomendacao="Validar aliquotas aplicaveis ao cClassTrib na competencia.",
                    base_legal="NT NF-e 2025.002 e LC 214/2025",
                )
            )
    elif inp.regime_emitente == "me_simples_unificado":
        if not has_ibs_cbs:
            is_b2b = inp.tipo_destinatario == "pj_b2b"
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_UNIFICADO_B2B" if is_b2b else "IBS_CBS_SIMPLES_DISPENSADO",
                    categoria="ibs_cbs_2027",
                    severidade="alerta",
                    titulo=(
                        "Simples Unificado sem grupo <IBSCBS> (avaliar impacto B2B)"
                        if is_b2b
                        else "Sem grupo <IBSCBS> (dispensa padrao Simples Unificado)"
                    ),
                    detalhe=(
                        "ME no Simples Unificado recolhe dentro do DAS, mas tomador PJ B2B "
                        "pode perder credito cheio; verifique se compensa Regime Hibrido na "
                        "Ferramenta 10 e exigencia tecnica da UF/municipio."
                        if is_b2b
                        else "ME no Simples Unificado permanece no DAS; confirmar se o layout "
                        "estadual/municipal exige tags informativas de nao tributacao IBS/CBS."
                    ),
                    recomendacao="Comparar DAS Unificado vs. Hibrido na Ferramenta 10.",
                    base_legal="LC 214/2025 art. 41 e Res. CGSN 190/2026",
                )
            )
        elif not inp.cst_ibs_cbs or not inp.cclass_trib:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_CODIGOS_INCOMPLETOS",
                    categoria="ibs_cbs_2027",
                    severidade="alerta",
                    titulo="Grupo <IBSCBS> parcial (falta CST ou cClassTrib completo)",
                    detalhe=(
                        f"CST={inp.cst_ibs_cbs or 'ausente'} / "
                        f"cClassTrib={inp.cclass_trib or 'ausente'}."
                    ),
                    recomendacao="Completar CST (3 digitos) e cClassTrib (6 digitos).",
                    base_legal="NT NF-e 2025.002",
                )
            )
        else:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_ESTRUTURA_OK",
                    categoria="ibs_cbs_2027",
                    severidade="ok",
                    titulo=(
                        f"Grupo <IBSCBS> presente (CST {inp.cst_ibs_cbs} / "
                        f"cClassTrib {inp.cclass_trib})"
                    ),
                    detalhe="Bloco IBS/CBS informado no layout.",
                    recomendacao="Conferir enquadramento de credito B2B conforme Simples/Hibrido.",
                    base_legal="LC 214/2025 e Res. CGSN 190/2026",
                )
            )
    else:
        if has_ibs_cbs:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_PRESENTE_EM_MEI",
                    categoria="ibs_cbs_2027",
                    severidade="alerta",
                    titulo="Grupo <IBSCBS> detectado em documento de emitente MEI",
                    detalhe=(
                        "O MEI nao recolhe IBS/CBS por fora do DAS fixo (LC 214 art. 26 § 1o). "
                        "Confirme que os codigos usados indicam nao incidencia/MEI sem destaque "
                        "indevido a pagar."
                    ),
                    recomendacao="Validar que nao ha valor de IBS/CBS somado/retido na fatura.",
                    base_legal="LC 214/2025 art. 26 § 1o e Res. CGSN 195/2026",
                )
            )
        else:
            diags.append(
                DiagnosticoXmlItem(
                    codigo="IBS_CBS_MEI_DISPENSA_OK",
                    categoria="ibs_cbs_2027",
                    severidade="ok",
                    titulo=f"MEI dispensado de destaque IBS/CBS em {inp.ano_competencia}",
                    detalhe=(
                        "Ausencia de tributacao IBS/CBS coerente com a isencao legal do MEI "
                        "prevista na Reforma Tributaria."
                    ),
                    recomendacao="Manter CRT = 4 (NF-e) ou opSimpNac = 2 (NFS-e).",
                    base_legal="LC 214/2025 art. 26 § 1o",
                )
            )

    total_erros = sum(1 for d in diags if d.severidade == "erro")
    total_alertas = sum(1 for d in diags if d.severidade == "alerta")
    total_ok = sum(1 for d in diags if d.severidade == "ok")

    if total_erros > 0:
        status_geral: StatusGeralXml = "inconsistente_risco_rejeicao"
    elif total_alertas > 0:
        status_geral = "atencao_pendencias"
    else:
        status_geral = "aprovado_sem_erros"

    soma_segregada = quantize_brl(rec_mono_puro + rec_st_puro + rec_ambos + rec_iss_retido)
    rec_normal = max(ZERO, quantize_brl(valor_doc - soma_segregada))

    alertas: list[str] = []
    if total_erros > 0:
        alertas.append(
            f"CRÍTICO: Detectado(s) {total_erros} erro(s) estrutural(is) com risco de rejeicao "
            "SEFAZ/CGNFS-e ou glosa/desconto indevido."
        )
    if alerta_bitributacao:
        total_seg = quantize_brl(rec_mono_puro + rec_st_puro + rec_ambos + rec_iss_retido)
        alertas.append(
            f"Atenção: {format_brl(total_seg)} em receitas monofasicas, ICMS-ST ou ISS "
            "retido devem ser segregadas no PGDAS-D (Ferramenta 16) para evitar bitributacao."
        )
    alertas.append(
        "Auditoria 100% local e zero-PII: CNPJ/CPF, nomes, enderecos, chaves NF-e/NFS-e e "
        "descricoes livres nao sao analisados nem armazenados."
    )

    prazos = [
        StatutoryDeadline(
            descricao="Prazo padrao para cancelamento de NF-e autorizada sem evento extemporaneo.",
            prazo_quantidade=1,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="Ajuste SINIEF nº 07/2005 (clausula 12a)",
        ),
        StatutoryDeadline(
            descricao=(
                "Guarda obrigatoria dos arquivos XML originais autorizados (emissor e tomador)."
            ),
            prazo_quantidade=5,
            unidade="anos",
            data_limite=None,
            base_legal="CTN art. 173 e Ajuste SINIEF nº 07/2005",
        ),
        StatutoryDeadline(
            descricao=(
                "Janela para retificar PGDAS-D e pedir restituicao de monofasicos/ICMS-ST/ISS."
            ),
            prazo_quantidade=60,
            unidade="meses",
            data_limite=None,
            base_legal="CTN art. 168 e Res. CGSN nº 140/2018",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Emissor Fiscal / Sistema ERP Local",
            acao=(
                "Corrigir eventuais inconsistencias de CRT (4 para MEI), CSOSN x CFOP, "
                "CST PIS/COFINS 04 para monofasicos e bloco IBSCBS antes da transmissao."
            ),
            documentos_sugeridos=["XML retificado ou Carta de Correcao Eletronica (CC-e)"],
            url_oficial="https://www.nfe.fazenda.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Emissor Nacional NFS-e (.gov.br)",
            acao=(
                "Para prestadores de servico, conferir opSimpNac (MEI = 2), cTribNac, cNBS "
                "e garantir tpRetISSQN = 1 (nao retido). Erros pos-07/12/2026 (NT 009, sem "
                "rejeicao de layout ate 31/12/2026): revisar correlacao cNBS/cTribNac ou "
                "cancelar/substituir gratuitamente em 'Notas Emitidas > Cancelar NFS-e' "
                "no portal nfse.gov.br/EmissorNacional."
            ),
            documentos_sugeridos=["DPS / NFS-e Padrao Nacional autorizada"],
            url_oficial="https://www.nfse.gov.br/EmissorNacional",
        ),
        ActionStep(
            ordem=3,
            canal="Portal do Simples Nacional — PGDAS-D (Ferramenta 16)",
            acao=(
                "Apurar as parcelas monofasicas, ICMS-ST e ISS retido identificadas nos XMLs "
                "para calcular a economia mensal e eventual recuperacao de 60 meses."
            ),
            documentos_sugeridos=["Resumo mensal por NCM/CSOSN/CFOP dos XMLs"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Ajuste SINIEF nº 07/2005 e Notas Tecnicas NF-e 2024.001 / 2025.002",
            dispositivo="CRT = 4 exclusivo MEI, CSOSN, CFOP e leiaute IBSCBS",
            url_oficial="https://www.nfe.fazenda.gov.br/",
            resumo=(
                "Define o uso obrigatorio do CRT = 4 pelo MEI e o layout de campos IBS/CBS "
                "para documentos fiscais eletronicos 2026-2027."
            ),
        ),
        LegalCitation(
            norma="Resolucao CGSN nº 140/2018 e Resolucoes CGSN nº 190/195/196/2026",
            dispositivo="Arts. 25, 25-A, 103 § 4o II (vedacao retencao ISS MEI) e NFS-e PF",
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
            resumo=(
                "Proibe retencao de ISS de MEI, exige segregacao no PGDAS-D e disciplina "
                "a emissao fiscal de MEI e Simples na transicao tributaria."
            ),
        ),
        LegalCitation(
            norma="Lei Complementar nº 214/2025 (Reforma Tributaria)",
            dispositivo="Art. 26 § 1o (MEI) e arts. 41 / 79 (Simples Hibrido e NFS-e Nacional)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
            resumo=(
                "Estabelece a dispensa de IBS/CBS para MEI, o modelo hibrido opcional de "
                "Simples Nacional e o padrao nacional de NFS-e."
            ),
        ),
        LegalCitation(
            norma="LC nº 123/2006 art. 18 § 4o-A e Lei nº 10.147/2000",
            dispositivo="Segregacao de monofasicos PIS/COFINS e ICMS-ST no PGDAS-D",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Assegura a reducao das parcelas ja tributadas na fonte ao segregar receitas "
                "monofasicas e com substituicao tributaria."
            ),
        ),
    ]

    return ValidadorXmlResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        tipo_documento=inp.tipo_documento,
        regime_emitente=inp.regime_emitente,
        tipo_destinatario=inp.tipo_destinatario,
        ano_competencia=inp.ano_competencia,
        valor_total_documento=valor_doc,
        total_itens_analisados=len(itens_ativos),
        total_erros=total_erros,
        total_alertas=total_alertas,
        total_ok=total_ok,
        status_geral=status_geral,
        possui_bloco_ibs_cbs=has_ibs_cbs,
        alerta_bitributacao_pgdas_tool16=alerta_bitributacao,
        receita_monofasica_identificada=rec_mono_puro,
        receita_icms_st_identificada=rec_st_puro,
        receita_monofasico_e_st_identificada=rec_ambos,
        receita_iss_retido_identificada=rec_iss_retido,
        receita_tributacao_normal_estimada=rec_normal,
        diagnosticos=diags,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["MONO_NCM_PREFIXES", "evaluate_validador_xml"]
