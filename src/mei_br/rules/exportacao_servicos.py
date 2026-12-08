"""Ferramenta 11: Exportação de Serviços MEI & ME (ISS/PIS/COFINS/IBS/CBS e IOF 0%)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesMe,
    CnaeLookupInput,
    ExportacaoServicosInput,
    ExportacaoServicosResult,
)
from mei_br.params import AnexoXICatalog, SimplesFaixa, StatutoryParams
from mei_br.rules.cnae_anexo_xi import evaluate_cnae_mei
from mei_br.rules.fator_r import compute_monthly_irrf


def _select_simples_bracket(
    rbt12: Decimal,
    anexo: AnexoSimplesMe,
    params: StatutoryParams,
) -> SimplesFaixa:
    sn = params.simples_nacional
    brackets = sn.anexo_3_faixas if anexo == "anexo_3" else sn.anexo_5_faixas
    for faixa in brackets:
        if rbt12 <= faixa.limite:
            return faixa
    return brackets[-1]


def evaluate_exportacao_servicos(
    inp: ExportacaoServicosInput,
    params: StatutoryParams,
    catalog: AnexoXICatalog,
) -> ExportacaoServicosResult:
    """Apura câmbio, segregação PGDAS-D de exportação, IOF 0%, teto MEI/ME e vedação Anexo XI."""
    sm = params.salario_minimo.valor
    mei = params.mei
    sn = params.simples_nacional
    rt = params.reforma_tributaria

    val_fx = quantize_brl(inp.valor_mensal_moeda_estrangeira)
    cotacao = quantize_brl(inp.cotacao_cambio)
    receita_bruta_mensal = quantize_brl(val_fx * cotacao)
    receita_bruta_anual = quantize_brl(receita_bruta_mensal * Decimal("12"))

    spread_pct = quantize_brl(inp.spread_cambio_pct)
    iof_pct = quantize_brl(inp.iof_cambio_pct)
    tarifa = quantize_brl(inp.tarifa_fixa_remessa_brl)

    custo_spread = quantize_brl((receita_bruta_mensal * spread_pct) / CEM)
    custo_iof = quantize_brl((receita_bruta_mensal * iof_pct) / CEM)
    custo_cambial = quantize_brl(custo_spread + custo_iof + tarifa)
    valor_creditado = max(ZERO, quantize_brl(receita_bruta_mensal - custo_cambial))

    ocupacao_vedada_mei = False
    ocupacao_vedada_motivo: str | None = None
    consulta_q = inp.ocupacao_consulta.strip()
    if consulta_q:
        cnae_res = evaluate_cnae_mei(
            CnaeLookupInput(consulta=consulta_q, limite_resultados=1),
            params,
            catalog,
        )
        ocupacao_vedada_mei = bool(cnae_res.provavel_vedado)
        if ocupacao_vedada_mei and cnae_res.vedadas_relacionadas:
            ocupacao_vedada_motivo = cnae_res.vedadas_relacionadas[0].motivo_vedacao

    if inp.porte == "mei":
        das_fixo = quantize_brl(quantize_brl(sm * mei.inss_aliquota_geral) + mei.iss_fixo)
        fracao_isenta_pct = ZERO
        das_sem_isencao = das_fixo
        das_com_isencao = das_fixo
        economia_mensal = ZERO
        aliq_dom_pct = (
            quantize_brl((das_fixo * CEM) / receita_bruta_mensal)
            if receita_bruta_mensal > ZERO
            else ZERO
        )
        aliq_exp_pct = aliq_dom_pct
        pro_labore = ZERO
        inss_pl = ZERO
        irrf_pl = ZERO
        contab_aplicado = ZERO
        teto_aplicavel = mei.limite_anual_geral
        excede_teto = receita_bruta_anual > teto_aplicavel
    else:
        anexo: AnexoSimplesMe = "anexo_3" if inp.porte == "me_anexo_3" else "anexo_5"
        rbt12 = (
            quantize_brl(inp.rbt12_atual) if inp.rbt12_atual is not None else receita_bruta_anual
        )
        if rbt12 <= ZERO:
            rbt12 = Decimal("0.01")
        faixa = _select_simples_bracket(rbt12, anexo, params)
        das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa.aliquota) - faixa.deducao)
        aliq_dom_pct = quantize_brl((das_anual_rbt12 * CEM) / rbt12)
        das_sem_isencao = quantize_brl((receita_bruta_mensal * das_anual_rbt12) / rbt12)
        fracao_isenta_pct = quantize_brl(
            (faixa.pis_cofins_reparticao + faixa.icms_iss_reparticao) * CEM
        )

        if inp.resultado_verificado_no_exterior:
            economia_mensal = quantize_brl((das_sem_isencao * fracao_isenta_pct) / CEM)
            das_com_isencao = quantize_brl(das_sem_isencao - economia_mensal)
        else:
            economia_mensal = ZERO
            das_com_isencao = das_sem_isencao

        aliq_exp_pct = (
            quantize_brl((das_com_isencao * CEM) / receita_bruta_mensal)
            if receita_bruta_mensal > ZERO
            else ZERO
        )
        pro_labore = (
            quantize_brl(inp.pro_labore_mensal) if inp.pro_labore_mensal is not None else sm
        )
        base_inss = min(pro_labore, params.inss.teto_mensal)
        inss_pl = quantize_brl(base_inss * sn.inss_pro_labore_aliquota)
        irrf_pl = compute_monthly_irrf(pro_labore, inss_pl, 0, params.irpf).irrf_devido
        contab_aplicado = quantize_brl(inp.custo_contabilidade_mensal)
        teto_aplicavel = sn.teto_exportacao_adicional_simples
        excede_teto = receita_bruta_anual > teto_aplicavel

    tributos_totais = quantize_brl(das_com_isencao + inss_pl + irrf_pl)
    economia_anual = quantize_brl(economia_mensal * Decimal("12"))
    liquido_mensal = quantize_brl(valor_creditado - tributos_totais - contab_aplicado)
    liquido_anual = quantize_brl(liquido_mensal * Decimal("12"))
    carga_combinada_pct = (
        quantize_brl(
            ((custo_cambial + tributos_totais + contab_aplicado) * CEM) / receita_bruta_mensal
        )
        if receita_bruta_mensal > ZERO
        else ZERO
    )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): salário mínimo em "
            f"{format_brl(sm)} e teto MEI em {format_brl(mei.limite_anual_geral)}."
        )
    if inp.porte == "mei" and ocupacao_vedada_mei:
        alertas.append(
            f"ATIVIDADE CRÍTICA VEDADA AO MEI ('{consulta_q}'): profissões intelectuais e de TI "
            "não podem operar no MEI pelo Anexo XI. Abra como Microempresa (SLU/LTDA) com "
            "Fator R >= 28% no Anexo III (~3,05% de DAS na 1ª faixa após isenção de exportação)."
        )
    elif inp.porte != "mei" and ocupacao_vedada_mei:
        alertas.append(
            f"Atividade confirmada fora do MEI ('{consulta_q}'): enquadramento como Microempresa "
            "está juridicamente adequado para prestação regular de serviços ao exterior."
        )
    if excede_teto:
        if inp.porte == "mei":
            alertas.append(
                "ESTOURO DO TETO DO MEI: receita anual em reais "
                f"({format_brl(receita_bruta_anual)}) "
                f"ultrapassa o teto de {format_brl(teto_aplicavel)} — na exportação, "
                "o MEI não possui teto adicional separado como a ME; avalie migrar para "
                "Microempresa."
            )
        else:
            alertas.append(
                "ESTOURO DO LIMITE ADICIONAL DE EXPORTAÇÃO: receita externa "
                f"({format_brl(receita_bruta_anual)}) "
                f"ultrapassa o teto exclusivo de {format_brl(teto_aplicavel)} "
                "da LC 123 art. 3º § 14."
            )
    if inp.porte == "mei":
        alertas.append(
            "Regra do DAS fixo no MEI: diferentemente da Microempresa (que reduz o DAS no PGDAS-D "
            "ao exportar), o DAS mensal fixo do MEI (5% SM + R$ 5,00 ISS) NÃO sofre abatimento na "
            "exportação de serviços."
        )
    elif inp.porte == "me_anexo_5":
        alertas.append(
            "DICA DO FATOR R (>= 28%): nesta faixa de exportação, manter pró-labore >= 28% do "
            "faturamento migra a ME do Anexo V para o Anexo III, reduzindo o DAS de exportação de "
            "~10,67% para apenas ~3,05% na 1ª faixa (consulte a ferramenta 8)."
        )
    if not inp.resultado_verificado_no_exterior:
        alertas.append(
            "SEM ISENÇÃO (RESULTADO NO BRASIL): pela LC nº 116/2003 art. 2º parágrafo único, "
            "quando o resultado do serviço se verifica no país, não se aplicam as "
            "imunidades/isenções de ISS, PIS e COFINS sobre a receita cambial."
        )
    if iof_pct > ZERO:
        alertas.append(
            "ATENÇÃO AO IOF CÂMBIO (DECRETO 6.306 ART. 15-B, I): o ingresso de divisas decorrente "
            "de exportação de serviços tem alíquota ZERO (0,00%) de IOF! Confira a classificação "
            "da ordem de pagamento/invoice no banco ou plataforma para não pagar IOF indevido."
        )
    if rt.hibrido_vigente:
        alertas.append(
            "Imunidade garantida na Reforma Tributária (LC nº 214/2025, art. 79): em 2027+, a "
            "exportação de serviços com resultado no exterior mantém imunidade integral também "
            "quanto ao IBS e à CBS (inclusive no Regime Híbrido)."
        )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Emissão da NFS-e Nacional de Exportação e fechamento da ordem de câmbio/invoice"
            ),
            prazo_quantidade=30,
            unidade="dias_corridos",
            base_legal="Res. CGSN nº 140/2018, art. 106 / Padrão Portal Nacional NFS-e",
        ),
        StatutoryDeadline(
            descricao=(
                "Segregação de receita de exportação no PGDAS-D (ME) até o dia 20 do mês seguinte"
            ),
            prazo_quantidade=20,
            unidade="dias_corridos",
            base_legal="Res. CGSN nº 140/2018, art. 40 e LC nº 123/2006, art. 18 § 14",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal Nacional da NFS-e (Emitir NFS-e de Exportação)",
            acao=(
                "Emitir a Nota Fiscal de Serviço Eletrônica indicando tomador domiciliado no "
                "exterior, código do país, moeda estrangeira e vinculação ao resultado no exterior."
            ),
            documentos_sugeridos=[
                "Contrato / Service Agreement ou Invoice comercial em USD/EUR/GBP"
            ],
            url_oficial="https://www.nfse.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="PGDAS-D / Banco ou Corretora de Câmbio Autorizada BACEN",
            acao=(
                "No fechamento do câmbio, exigir natureza de 'Exportação de Serviços' (IOF 0,00%) "
                "e, se Microempresa, segregar a receita como 'Prestação de serviços para o "
                "exterior' no PGDAS-D para abater ISS, PIS e COFINS do DAS."
            ),
            documentos_sugeridos=["Comprovante de Liquidação de Câmbio / SWIFT", "Recibo PGDAS-D"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC nº 116/2003 & LC nº 123/2006",
            dispositivo="Art. 2º, I / par. único (ISS) e art. 3º § 14 + art. 18 § 14 (Simples)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Estabelece isenção de ISS, PIS e COFINS na exportação de serviços com resultado "
                "no exterior e concede teto adicional exclusivo de exportação para ME/EPP."
            ),
        ),
        LegalCitation(
            norma="Decreto nº 6.306/2007 (Regulamento do IOF)",
            dispositivo="Art. 15-B, inciso I (IOF Câmbio = 0%)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
            resumo=(
                "Fixa alíquota zero de IOF nas operações de câmbio relativas ao ingresso de "
                "receitas de exportação de bens e serviços."
            ),
        ),
        LegalCitation(
            norma="LC nº 214/2025 (Reforma Tributária)",
            dispositivo="Art. 79 (Imunidade de IBS e CBS nas exportações)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
            resumo="Assegura imunidade de IBS e CBS na exportação de serviços para o exterior.",
        ),
    ]

    return ExportacaoServicosResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte=inp.porte,
        moeda=inp.moeda,
        valor_mensal_moeda_estrangeira=val_fx,
        cotacao_cambio=cotacao,
        receita_bruta_mensal_brl=receita_bruta_mensal,
        receita_bruta_anual_brl=receita_bruta_anual,
        custo_spread_cambio_mensal=custo_spread,
        custo_iof_cambio_mensal=custo_iof,
        tarifa_fixa_remessa_brl=tarifa,
        custo_cambial_total_mensal=custo_cambial,
        valor_creditado_conta_brl=valor_creditado,
        resultado_verificado_no_exterior=inp.resultado_verificado_no_exterior,
        fracao_das_isenta_exportacao_pct=fracao_isenta_pct,
        aliquota_efetiva_domestica_pct=aliq_dom_pct,
        aliquota_efetiva_exportacao_pct=aliq_exp_pct,
        das_sem_isencao_exportacao_mensal=das_sem_isencao,
        das_com_isencao_exportacao_mensal=das_com_isencao,
        economia_tributaria_exportacao_mensal=economia_mensal,
        economia_tributaria_exportacao_anual=economia_anual,
        pro_labore_utilizado_mensal=pro_labore,
        inss_pro_labore_mensal=inss_pl,
        irrf_pro_labore_mensal=irrf_pl,
        tributos_totais_mensais=tributos_totais,
        custo_contabilidade_aplicado=contab_aplicado,
        valor_liquido_mensal_brl=liquido_mensal,
        valor_liquido_anual_brl=liquido_anual,
        carga_total_combinada_pct=carga_combinada_pct,
        teto_anual_aplicavel=teto_aplicavel,
        excede_teto_enquadramento=excede_teto,
        ocupacao_vedada_mei=ocupacao_vedada_mei,
        ocupacao_vedada_motivo=ocupacao_vedada_motivo,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_exportacao_servicos"]
