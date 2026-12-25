"""Ferramenta 28: Exportação de Produtos (Exporta Fácil, DU-E, Imunidades e 5 Regimes)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    ComparativoRegimeExportacao,
    ExportacaoProdutosInput,
    ExportacaoProdutosResult,
    FaseReformaExportacaoEfetiva,
    ModalidadeExportacaoEfetiva,
    RadarExportacaoStatus,
    RegimeExportacaoProdutos,
)
from mei_br.params import NcmComexCatalog, SimplesFaixa, StatutoryParams
from mei_br.rules.importacao_produtos import lookup_ncm_comex

_DEFAULT_USD_REF = Decimal("5.80")
_REINTEGRA_ALIQUOTA = Decimal("0.001")
_DRAWBACK_FATOR_ESTIMADO = Decimal("0.35")
_PIS_COFINS_LUCRO_REAL = Decimal("0.0925")
_SIMPLES_REGIMES: tuple[RegimeExportacaoProdutos, ...] = (
    "me_simples_unificado",
    "me_simples_hibrido",
)

_REGIME_LABELS: dict[RegimeExportacaoProdutos, str] = {
    "mei": "MEI (SIMEI)",
    "me_simples_unificado": "Simples Nacional Unificado",
    "me_simples_hibrido": "Simples Nacional Híbrido (2027+)",
    "lucro_presumido": "Lucro Presumido",
    "lucro_real": "Lucro Real",
}

_REGIME_ORDER: tuple[RegimeExportacaoProdutos, ...] = (
    "mei",
    "me_simples_unificado",
    "me_simples_hibrido",
    "lucro_presumido",
    "lucro_real",
)


def _format_usd(val: Decimal) -> str:
    return format_brl(val).replace("R$ ", "US$ ")


def _select_bracket_with_index(
    rbt12: Decimal,
    brackets: list[SimplesFaixa],
) -> tuple[int, SimplesFaixa]:
    for idx, faixa in enumerate(brackets):
        if rbt12 <= faixa.limite:
            return idx, faixa
    return len(brackets) - 1, brackets[-1]


def _compute_embedded_iva(
    base_brl: Decimal,
    iva_rate: Decimal,
    icms_uf_rate: Decimal,
    fase_efetiva: FaseReformaExportacaoEfetiva,
) -> Decimal:
    """Extrai IBS/CBS ('por fora') de um valor bruto, excluindo o ICMS na transição."""
    if iva_rate <= ZERO or base_brl <= ZERO:
        return ZERO
    if fase_efetiva == "transicao_2027":
        icms_brl = quantize_brl(base_brl * icms_uf_rate)
        iva_base = max(ZERO, quantize_brl(base_brl - icms_brl))
    else:
        iva_base = base_brl
    return quantize_brl((iva_base * iva_rate) / (Decimal("1") + iva_rate))


def _compute_non_simples_indirect_tax(
    base_brl: Decimal,
    fase_efetiva: FaseReformaExportacaoEfetiva,
    icms_uf_rate: Decimal,
    cbs_rate: Decimal,
    ibs_rate: Decimal,
    pis_cofins_rate: Decimal,
) -> Decimal:
    """Apura ICMS + PIS/COFINS (Tema 69) ou ICMS + IBS/CBS ('por fora' extraído) no valor bruto."""
    if base_brl <= ZERO:
        return ZERO
    if fase_efetiva == "legado_2026":
        icms_brl = quantize_brl(base_brl * icms_uf_rate)
        pis_cofins_base = max(ZERO, quantize_brl(base_brl - icms_brl))
        pis_cofins_brl = quantize_brl(pis_cofins_base * pis_cofins_rate)
        return quantize_brl(icms_brl + pis_cofins_brl)
    iva_rate = cbs_rate + ibs_rate
    iva_brl = _compute_embedded_iva(base_brl, iva_rate, icms_uf_rate, fase_efetiva)
    if fase_efetiva == "transicao_2027":
        icms_brl = quantize_brl(base_brl * icms_uf_rate)
        return quantize_brl(icms_brl + iva_brl)
    return iva_brl


def _default_credit_brl(
    regime: RegimeExportacaoProdutos,
    custo_insumos: Decimal,
    fase_efetiva: FaseReformaExportacaoEfetiva,
    icms_uf_rate: Decimal,
    cbs_rate: Decimal,
    ibs_rate: Decimal,
) -> Decimal:
    if regime in ("mei", "me_simples_unificado"):
        return ZERO
    if regime == "me_simples_hibrido":
        if fase_efetiva == "legado_2026":
            return ZERO
        return _compute_embedded_iva(custo_insumos, cbs_rate + ibs_rate, icms_uf_rate, fase_efetiva)
    if regime == "lucro_presumido":
        if fase_efetiva == "legado_2026":
            return quantize_brl(custo_insumos * icms_uf_rate)
        return _compute_non_simples_indirect_tax(
            custo_insumos, fase_efetiva, icms_uf_rate, cbs_rate, ibs_rate, ZERO
        )
    # lucro_real
    return _compute_non_simples_indirect_tax(
        custo_insumos, fase_efetiva, icms_uf_rate, cbs_rate, ibs_rate, _PIS_COFINS_LUCRO_REAL
    )


def evaluate_exportacao_produtos(
    inp: ExportacaoProdutosInput,
    params: StatutoryParams,
    catalog: NcmComexCatalog,
) -> ExportacaoProdutosResult:
    """Apura imunidades, créditos de insumos, Radar, tetos MEI/Simples, Reintegra e Drawback."""
    cfg = params.comercio_exterior
    dcfg = params.difal_icms
    rt = params.reforma_tributaria
    sn = params.simples_nacional
    mei = params.mei
    lp = params.lucro_presumido
    sm = params.salario_minimo.valor

    cotacao = quantize_brl(inp.cotacao_cambio)
    cotacao_usd_efetiva = (
        cotacao
        if inp.moeda == "USD"
        else quantize_brl(
            inp.cotacao_usd_referencia
            if inp.cotacao_usd_referencia is not None
            else _DEFAULT_USD_REF
        )
    )
    fob_moeda = quantize_brl(inp.valor_fob_moeda)
    fob_brl = quantize_brl(fob_moeda * cotacao)
    fob_usd = (
        fob_moeda
        if inp.moeda == "USD"
        else (quantize_brl(fob_brl / cotacao_usd_efetiva) if cotacao_usd_efetiva > ZERO else ZERO)
    )

    spread_pct = quantize_brl(inp.spread_cambio_pct)
    tarifa_fx = quantize_brl(inp.tarifa_fechamento_cambio_brl)
    custo_spread = quantize_brl((fob_brl * spread_pct) / CEM)
    custo_iof = ZERO
    custo_cambio = quantize_brl(custo_spread + tarifa_fx)
    valor_liquido_cambio = max(ZERO, quantize_brl(fob_brl - custo_cambio))

    custo_insumos = quantize_brl(inp.custo_mercadoria_insumos_brl)
    despesas_log = quantize_brl(inp.despesas_exportacao_logistica_brl)
    custo_insumos_imp = quantize_brl(inp.custo_insumos_importados_brl)

    ncm_match, ncm_sugestoes = lookup_ncm_comex(inp.ncm_consulta, catalog, limit=5)
    orgaos_anuentes = list(ncm_match.orgaos_anuentes) if ncm_match is not None else []

    fase_efetiva: FaseReformaExportacaoEfetiva
    if inp.fase_reforma == "atual_vigente":
        fase_efetiva = "transicao_2027" if cfg.ibs_cbs_importacao_vigente else "legado_2026"
    else:
        fase_efetiva = inp.fase_reforma

    if inp.modalidade == "auto":
        modalidade_efetiva: ModalidadeExportacaoEfetiva = (
            "exporta_facil"
            if (
                inp.via_transporte in ("postal_correios", "courier_expresso")
                and fob_usd <= cfg.limite_exporta_facil_usd
            )
            else "formal_due"
        )
    else:
        modalidade_efetiva = inp.modalidade

    ef_acima_teto = modalidade_efetiva == "exporta_facil" and fob_usd > cfg.limite_exporta_facil_usd
    ef_modal_incompativel = modalidade_efetiva == "exporta_facil" and inp.via_transporte not in (
        "postal_correios",
        "courier_expresso",
    )
    if modalidade_efetiva == "exporta_facil" and not ef_acima_teto and not ef_modal_incompativel:
        radar_status: RadarExportacaoStatus = "dispensado_exporta_facil"
        exige_radar = False
    else:
        radar_status = "radar_sem_limite_exportacao"
        exige_radar = True

    receita_exp_anual = quantize_brl(fob_brl * Decimal(inp.operacoes_ano_estimadas))
    fat_interno = quantize_brl(inp.faturamento_mercado_interno_12m)
    fat_global = quantize_brl(fat_interno + receita_exp_anual)
    excede_teto_mei = fat_global > mei.limite_anual_geral
    excede_teto_interno_simples = fat_interno > sn.teto_anual_simples
    excede_teto_exportacao_simples = receita_exp_anual > sn.teto_exportacao_adicional_simples
    compras_anuais_mei = quantize_brl(custo_insumos * Decimal(inp.operacoes_ano_estimadas))
    teto_compras_80_mei = quantize_brl(fat_global * mei.limite_compras_pct)
    excede_trava_80_mei = fat_global > ZERO and compras_anuais_mei > teto_compras_80_mei

    if fase_efetiva == "legado_2026":
        cbs_rate = ZERO
        ibs_rate = ZERO
    elif fase_efetiva == "transicao_2027":
        cbs_rate = rt.cbs_aliquota_referencia
        ibs_rate = rt.ibs_aliquota_referencia
    else:
        cbs_rate = rt.cbs_aliquota_plena_2033
        ibs_rate = rt.ibs_aliquota_plena_2033

    icms_uf_rate = dcfg.aliquotas_internas_uf[inp.uf_origem]

    # Simples Nacional: segregação PGDAS-D (LC 123/2006 art. 18 §§ 1º-A e 4º-A).
    # Quando rbt12_exportacao_atual não é informado, usa receita global (interno + exportação)
    # para enquadramento da faixa PGDAS-D.
    rbt12_exp = (
        quantize_brl(inp.rbt12_exportacao_atual)
        if inp.rbt12_exportacao_atual is not None
        else fat_global
    )
    brackets = sn.anexo_1_faixas if inp.atividade == "comercio_anexo_1" else sn.anexo_2_faixas
    faixa_idx, faixa = _select_bracket_with_index(rbt12_exp, brackets)
    if rbt12_exp <= ZERO:
        das_interno_eq = quantize_brl(fob_brl * faixa.aliquota)
    else:
        das_anual = max(ZERO, quantize_brl(rbt12_exp * faixa.aliquota) - faixa.deducao)
        das_interno_eq = quantize_brl((fob_brl * das_anual) / rbt12_exp)
    # As tabelas anexo_2_faixas vigentes (2026-2028) ainda trazem alíquotas nominais
    # inclusivas de IPI; manter a repartição estatutária de IPI evita salto artificial em 2027+.
    ipi_repart = (
        (Decimal("0.0750") if faixa_idx < 5 else Decimal("0.3500"))
        if inp.atividade == "industria_anexo_2"
        else ZERO
    )
    fracao_segregada_rate = faixa.pis_cofins_reparticao + faixa.icms_iss_reparticao + ipi_repart
    fracao_segregada_pct = quantize_brl(fracao_segregada_rate * CEM)
    das_exportacao = quantize_brl(das_interno_eq * (Decimal("1") - fracao_segregada_rate))
    icms_fora_das_int_eq = (
        quantize_brl(fob_brl * icms_uf_rate)
        if (rbt12_exp > sn.sublimite_iss_icms and fase_efetiva != "pleno_2033")
        else ZERO
    )
    das_interno_eq_comparativo = quantize_brl(das_interno_eq + icms_fora_das_int_eq)

    das_mei = quantize_brl(quantize_brl(sm * mei.inss_aliquota_geral) + mei.icms_fixo)

    user_credit_rate = (
        quantize_brl(inp.aliquota_credito_insumos_pct) / CEM
        if inp.aliquota_credito_insumos_pct is not None
        else None
    )

    comparativo: list[ComparativoRegimeExportacao] = []
    for reg in _REGIME_ORDER:
        eligible_credit = reg in ("lucro_presumido", "lucro_real") or (
            reg == "me_simples_hibrido" and fase_efetiva != "legado_2026"
        )
        if user_credit_rate is not None and eligible_credit:
            creditos = quantize_brl(custo_insumos * user_credit_rate)
        else:
            creditos = _default_credit_brl(
                reg, custo_insumos, fase_efetiva, icms_uf_rate, cbs_rate, ibs_rate
            )

        if reg == "mei":
            tributos_exp = das_mei
            tributos_int_eq = das_mei
            obs = (
                "DAS fixo mensal integral (referência da operação); sem crédito de insumos e sem "
                "teto adicional de R$ 4,8 mi (exportação soma no teto global do MEI)."
            )
        elif reg == "me_simples_unificado":
            tributos_exp = das_exportacao
            tributos_int_eq = das_interno_eq_comparativo
            sublimite_txt = (
                " + ICMS por fora no comparativo interno" if icms_fora_das_int_eq > ZERO else ""
            )
            obs = (
                f"Segregação PGDAS-D ({fracao_segregada_pct}% isento: PIS/COFINS/ICMS"
                f"{'/IPI' if ipi_repart > ZERO else ''}){sublimite_txt}; "
                "teto adicional de R$ 4,8 mi."
            )
        elif reg == "me_simples_hibrido":
            tributos_exp = das_exportacao
            tributos_int_eq = das_interno_eq_comparativo
            obs = (
                "Mantém segregação do DAS e recupera IBS/CBS em 2027+ (extraído 'por fora' dos "
                "insumos, sem ICMS na base)."
                if fase_efetiva != "legado_2026"
                else "Opção híbrida IBS/CBS indisponível na tabela 2026 (entra em vigor em 2027+)."
            )
        elif reg == "lucro_presumido":
            base_irpj = quantize_brl(fob_brl * lp.presuncao_irpj_comercio)
            adicional_irpj = (
                quantize_brl(
                    (base_irpj - lp.adicional_irpj_limite_mensal) * lp.adicional_irpj_aliquota
                )
                if base_irpj > lp.adicional_irpj_limite_mensal
                else ZERO
            )
            irpj = quantize_brl(base_irpj * lp.aliquota_irpj) + adicional_irpj
            csll = quantize_brl(
                quantize_brl(fob_brl * lp.presuncao_csll_comercio) * lp.aliquota_csll
            )
            tributos_exp = quantize_brl(irpj + csll)
            dom_indirect = _compute_non_simples_indirect_tax(
                fob_brl,
                fase_efetiva,
                icms_uf_rate,
                cbs_rate,
                ibs_rate,
                lp.aliquota_pis + lp.aliquota_cofins,
            )
            tributos_int_eq = quantize_brl(tributos_exp + dom_indirect)
            obs = (
                "Imunidade de ICMS/IPI/PIS/COFINS/IBS/CBS na saída; IRPJ/CSLL (adicional sobre "
                "a operação isolada vs. R$ 20k/mês). Interno exclui ICMS da base "
                "PIS/COFINS (Tema 69)."
            )
        else:
            lair = max(
                ZERO,
                quantize_brl(valor_liquido_cambio - custo_insumos - despesas_log + creditos),
            )
            adicional_irpj = (
                quantize_brl((lair - lp.adicional_irpj_limite_mensal) * lp.adicional_irpj_aliquota)
                if lair > lp.adicional_irpj_limite_mensal
                else ZERO
            )
            irpj = quantize_brl(lair * lp.aliquota_irpj) + adicional_irpj
            csll = quantize_brl(lair * lp.aliquota_csll)
            tributos_exp = quantize_brl(irpj + csll)
            dom_indirect = _compute_non_simples_indirect_tax(
                fob_brl,
                fase_efetiva,
                icms_uf_rate,
                cbs_rate,
                ibs_rate,
                _PIS_COFINS_LUCRO_REAL,
            )
            tributos_int_eq = quantize_brl(tributos_exp + dom_indirect)
            obs = (
                "Crédito amplo na cadeia (ICMS + PIS/COFINS Tema 69 ou IBS/CBS 'por fora'); "
                "IRPJ/CSLL sobre lucro efetivo da operação isolada."
            )

        receita_liq = quantize_brl(
            valor_liquido_cambio - custo_insumos - despesas_log - tributos_exp + creditos
        )
        margem_pct = quantize_brl((receita_liq * CEM) / fob_brl) if fob_brl > ZERO else ZERO
        carga_pct = quantize_brl((tributos_exp * CEM) / fob_brl) if fob_brl > ZERO else ZERO
        econ_vs_int = quantize_brl(tributos_int_eq - tributos_exp)

        comparativo.append(
            ComparativoRegimeExportacao(
                regime=reg,
                rotulo=_REGIME_LABELS[reg],
                tributos_exportacao_brl=tributos_exp,
                creditos_insumos_recuperaveis_brl=creditos,
                receita_liquida_operacao_brl=receita_liq,
                margem_liquida_operacao_pct=margem_pct,
                carga_tributaria_efetiva_pct=carga_pct,
                economia_vs_venda_interna_brl=econ_vs_int,
                observacao=obs,
            )
        )

    selected_comp = next(c for c in comparativo if c.regime == inp.regime_tributario)
    best_comp = max(comparativo, key=lambda c: c.receita_liquida_operacao_brl)
    selected_interno_eq = (
        das_mei
        if inp.regime_tributario == "mei"
        else quantize_brl(
            selected_comp.tributos_exportacao_brl + selected_comp.economia_vs_venda_interna_brl
        )
    )

    estimativa_reintegra = (
        quantize_brl(fob_brl * _REINTEGRA_ALIQUOTA)
        if inp.atividade == "industria_anexo_2"
        else ZERO
    )
    estimativa_drawback = (
        quantize_brl(custo_insumos_imp * _DRAWBACK_FATOR_ESTIMADO)
        if (inp.possui_insumos_importados and custo_insumos_imp > ZERO)
        else ZERO
    )
    lucro_unitario = quantize_brl(
        selected_comp.receita_liquida_operacao_brl / Decimal(inp.quantidade_unidades)
    )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): confira o salário mínimo "
            f"({format_brl(sm)}), teto MEI ({format_brl(mei.limite_anual_geral)}) e alíquotas "
            "de IBS/CBS antes do embarque."
        )
    if fase_efetiva == "transicao_2027" and not cfg.ibs_cbs_importacao_vigente:
        aliq_cbs_pct = quantize_brl(cbs_rate * CEM)
        alertas.append(
            f"TABELA {params.meta.version} PARA CENÁRIO 2027: simulação usou CBS de "
            f"{aliq_cbs_pct}%; altere a data de referência para 2027-01-15 para aplicar a "
            "alíquota de 10,40% (Res. Senado nº 61/2026)."
        )
    if inp.atividade == "industria_anexo_2" and fase_efetiva != "legado_2026":
        alertas.append(
            "NOTA ANEXO II (2027+): a tabela de faixas vigente mantém alíquotas nominais "
            "inclusivas de IPI; a repartição estatutária de IPI foi preservada para evitar "
            "distorção na segregação de exportação."
        )
    if modalidade_efetiva == "exporta_facil":
        if ef_modal_incompativel:
            alertas.append(
                "MODAL INCOMPATÍVEL COM EXPORTA FÁCIL: remessa simplificada (IN RFB nº 1.737/2017) "
                "vale apenas para Correios ou courier expresso. Carga marítima, aérea ou "
                "rodoviária exige DU-E formal (IN RFB nº 1.702/2017) e Radar Siscomex."
            )
        if ef_acima_teto:
            alertas.append(
                f"ACIMA DO TETO DO EXPORTA FÁCIL ({_format_usd(cfg.limite_exporta_facil_usd)}): "
                f"valor FOB estimado em {_format_usd(fob_usd)} exige migrar para DU-E formal no "
                "Portal Único Siscomex com Radar."
            )
        elif not ef_modal_incompativel:
            alertas.append(
                f"EXPORTA FÁCIL / REMESSA EXPRESSA (DISPENSA RADAR): até "
                f"{_format_usd(cfg.limite_exporta_facil_usd)} FOB via Correios ou courier "
                "expresso (IN RFB nº 1.737/2017), com registro simplificado de exportação."
            )
    else:
        alertas.append(
            "RADAR EXPORTAÇÃO SEM LIMITE DE VALOR (IN RFB nº 1.984/2020 art. 17): para DU-E "
            "formal (IN RFB nº 1.702/2017), a habilitação é GRATUITA no Portal Único Siscomex "
            "(.gov.br) e dispensa teto semestral para exportar mercadorias."
        )
    alertas.append(
        "IOF DE CÂMBIO COM ALÍQUOTA ZERO (Decreto nº 6.306/2007 art. 15-B, I): o recebimento "
        "de receitas de exportação de mercadorias no CNPJ tem IOF 0,00% — incide apenas o "
        "spread/tarifa da instituição de câmbio."
    )
    if user_credit_rate is not None and (
        inp.regime_tributario in ("mei", "me_simples_unificado")
        or (inp.regime_tributario == "me_simples_hibrido" and fase_efetiva == "legado_2026")
    ):
        alertas.append(
            "CRÉDITO PERSONALIZADO IGNORADO: MEI, Simples Unificado e Simples Híbrido (na "
            "tabela 2026) não aproveitam créditos de insumos na entrada."
        )
    if inp.regime_tributario == "mei":
        if excede_teto_mei:
            alertas.append(
                f"ALERTA TETO GLOBAL DO MEI: soma interno + exportação ({format_brl(fat_global)}) "
                f"supera o limite de {format_brl(mei.limite_anual_geral)}. O MEI NÃO tem teto "
                "adicional de R$ 4,8 milhões para exportação — planeje migração para ME."
            )
        else:
            alertas.append(
                "ATENÇÃO AO TETO DO MEI: diferentemente da ME no Simples Nacional, a exportação "
                "de mercadorias soma no limite anual global do MEI."
            )
        if excede_trava_80_mei:
            alertas.append(
                f"ALERTA TRAVA DE 80% DO MEI (Res. CGSN 140 art. 105, III): compras anuais "
                f"projetadas ({format_brl(compras_anuais_mei)}) superam 80% da receita global "
                f"({format_brl(teto_compras_80_mei)}), com risco de desenquadramento do SIMEI."
            )
    if inp.regime_tributario in _SIMPLES_REGIMES:
        if excede_teto_interno_simples:
            alertas.append(
                f"ACIMA DO TETO INTERNO DO SIMPLES (R$ 4,8 mi): receita no mercado interno "
                f"({format_brl(fat_interno)}) excede o limite de "
                f"{format_brl(sn.teto_anual_simples)}."
            )
        if excede_teto_exportacao_simples:
            alertas.append(
                f"ACIMA DO TETO ADICIONAL DE EXPORTAÇÃO DO SIMPLES (LC 123 art. 3º § 14): receita "
                f"de exportação projetada ({format_brl(receita_exp_anual)}) supera "
                f"{format_brl(sn.teto_exportacao_adicional_simples)}."
            )
    if orgaos_anuentes:
        orgaos_str = ", ".join(orgaos_anuentes)
        alertas.append(
            f"ANUÊNCIA / CERTIFICAÇÃO (LPCO — {orgaos_str}): verifique exigências fitossanitárias, "
            "técnicas ou sanitárias antes do embarque (e requisitos do país importador)."
        )
    if inp.atividade == "industria_anexo_2":
        mei_reint_note = (
            " (MEI/SIMEI exige conferir elegibilidade prática junto à Receita Federal)"
            if inp.regime_tributario == "mei"
            else ""
        )
        alertas.append(
            f"REINTEGRA (Decreto nº 9.393/2018): estimativa de {format_brl(estimativa_reintegra)} "
            "(0,1% vigente sobre FOB industrial). Verifique também o programa federal Acredita "
            f"Exportação para ME/EPP industriais elegíveis{mei_reint_note}."
        )
    if inp.possui_insumos_importados and estimativa_drawback > ZERO:
        alertas.append(
            f"DRAWBACK (Lei nº 11.945/2009): potencial estimado de economia de "
            f"{format_brl(estimativa_drawback)} (~35% sobre {format_brl(custo_insumos_imp)} em "
            "insumos importados) via suspensão ou isenção de tributos na entrada."
        )
    if best_comp.regime != inp.regime_tributario:
        diff_best = quantize_brl(
            best_comp.receita_liquida_operacao_brl - selected_comp.receita_liquida_operacao_brl
        )
        if diff_best > ZERO:
            alertas.append(
                f"COMPARATIVO DE REGIMES: no cenário simulado, {best_comp.rotulo} amplia o "
                f"resultado líquido em {format_brl(diff_best)} graças ao aproveitamento de "
                "créditos de insumos e menor tributação efetiva."
            )

    prazos = [
        StatutoryDeadline(
            descricao="Habilitação gratuita no Radar Siscomex (exportação formal DU-E)",
            prazo_quantidade=15,
            unidade="dias_corridos",
            base_legal="IN RFB nº 1.984/2020 art. 17 (dispensa teto semestral na exportação)",
        ),
        StatutoryDeadline(
            descricao="Guarda obrigatória da DU-E, NF-e de exportação (CFOP 7101/7102) e câmbio",
            prazo_quantidade=5,
            unidade="anos",
            base_legal="Decreto nº 6.759/2009 (Regulamento Aduaneiro) e CTN art. 195",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="SEFAZ / NF-e",
            acao=(
                "Confirmar a NCM de 8 dígitos e emitir a NF-e de exportação com CFOP 7101 "
                "(produção própria) ou 7102 (revenda) e imunidade de ICMS/IPI/PIS/COFINS."
            ),
            url_oficial="https://www.gov.br/siscomex/pt-br",
        ),
        ActionStep(
            ordem=2,
            canal="Correios / Portal Único Siscomex (.gov.br)",
            acao=(
                "Até US$ 50.000 via Correios/courier, utilize Exporta Fácil/remessa expressa; "
                "nos demais casos, habilite-se gratuitamente no Radar e registre a DU-E."
            ),
            url_oficial="https://portalunico.siscomex.gov.br/",
        ),
        ActionStep(
            ordem=3,
            canal="Banco / PGDAS-D",
            acao=(
                "Receba o pagamento em conta PJ com contrato de câmbio (IOF 0,00%) e separe a "
                "receita de exportação no PGDAS-D (ou apure créditos no regime normal)."
            ),
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
    ]

    referencias = [
        LegalCitation(
            norma="Constituição Federal de 1988",
            dispositivo="arts. 149 § 2º I, 153 § 3º III e 155 § 2º X 'a'",
            resumo="Imunidades constitucionais de PIS/COFINS, IPI e ICMS na exportação de bens.",
            url_oficial="https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm",
        ),
        LegalCitation(
            norma="LC nº 123/2006",
            dispositivo="art. 3º § 14 e art. 18 §§ 1º-A e 4º-A",
            resumo="Teto adicional de R$ 4,8 mi e segregação de exportação no Simples Nacional.",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
        ),
        LegalCitation(
            norma="IN RFB nº 1.737/2017, IN RFB nº 1.702/2017 e IN RFB nº 1.984/2020",
            dispositivo="Remessa expressa, DU-E e art. 17 (Radar Exportação)",
            resumo="Remessa simplificada postal/courier, DU-E e Radar sem teto para exportar.",
            url_oficial="https://www.gov.br/receitafederal/pt-br",
        ),
        LegalCitation(
            norma="LC nº 214/2025, Lei nº 11.945/2009 e Decreto nº 9.393/2018",
            dispositivo="IBS/CBS alíquota zero, Drawback e Reintegra",
            resumo="Alíquota zero e créditos de IBS/CBS, Drawback e Reintegra (0,1%).",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
        ),
    ]

    return ExportacaoProdutosResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        regime_tributario=inp.regime_tributario,
        atividade=inp.atividade,
        modalidade_efetiva=modalidade_efetiva,
        via_transporte=inp.via_transporte,
        moeda=inp.moeda,
        uf_origem=inp.uf_origem,
        fase_reforma_efetiva=fase_efetiva,
        ncm_encontrado=ncm_match,
        ncm_sugestoes=ncm_sugestoes,
        orgaos_anuentes=orgaos_anuentes,
        valor_fob_brl=fob_brl,
        valor_fob_usd=fob_usd,
        custo_spread_cambio_brl=custo_spread,
        custo_iof_cambio_brl=custo_iof,
        tarifa_fechamento_cambio_brl=tarifa_fx,
        custo_cambio_total_brl=custo_cambio,
        valor_liquido_cambio_brl=valor_liquido_cambio,
        tributos_venda_interna_equivalente_brl=selected_interno_eq,
        tributos_exportacao_brl=selected_comp.tributos_exportacao_brl,
        economia_imunidades_operacao_brl=selected_comp.economia_vs_venda_interna_brl,
        fracao_segregada_pgdas_pct=fracao_segregada_pct,
        creditos_insumos_recuperaveis_brl=selected_comp.creditos_insumos_recuperaveis_brl,
        estimativa_reintegra_brl=estimativa_reintegra,
        estimativa_economia_drawback_brl=estimativa_drawback,
        custo_mercadoria_insumos_brl=custo_insumos,
        despesas_exportacao_logistica_brl=despesas_log,
        lucro_operacional_liquido_brl=selected_comp.receita_liquida_operacao_brl,
        lucro_unitario_brl=lucro_unitario,
        margem_liquida_pct=selected_comp.margem_liquida_operacao_pct,
        carga_tributaria_efetiva_pct=selected_comp.carga_tributaria_efetiva_pct,
        radar_status=radar_status,
        exige_radar_siscomex=exige_radar,
        receita_exportacao_anual_projetada_brl=receita_exp_anual,
        faturamento_mercado_interno_12m_brl=fat_interno,
        faturamento_global_anual_projetado_brl=fat_global,
        teto_adicional_exportacao_simples_brl=sn.teto_exportacao_adicional_simples,
        excede_teto_mei=excede_teto_mei,
        excede_teto_interno_simples=excede_teto_interno_simples,
        excede_teto_exportacao_simples=excede_teto_exportacao_simples,
        comparativo_regimes=comparativo,
        regime_maior_margem=best_comp.regime,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=referencias,
        aviso_legal=AVISO_LEGAL_MEI,
    )
