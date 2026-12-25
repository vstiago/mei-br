"""Ferramenta 27: Importação de Produtos (RTS/Importa Fácil, DUIMP, NCM e 5 Regimes)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    ComparativoRegimeImportacao,
    FaseReformaImportacaoEfetiva,
    ImportacaoProdutosInput,
    ImportacaoProdutosResult,
    ModalidadeImportacaoEfetiva,
    NcmMatchResumo,
    RadarSiscomexModalidade,
    RegimeImportacao,
)
from mei_br.params import ComercioExteriorParams, NcmComexCatalog, NcmComexItem, StatutoryParams
from mei_br.rules.cnae_anexo_xi import normalize_search_text

_REGIME_SPECS: tuple[tuple[RegimeImportacao, str], ...] = (
    ("mei", "MEI (SIMEI)"),
    ("me_simples_unificado", "Simples Nacional (Unificado)"),
    ("me_simples_hibrido", "Simples Nacional (Híbrido LC 214)"),
    ("lucro_presumido", "Lucro Presumido"),
    ("lucro_real", "Lucro Real"),
)

_DEFAULT_II_PCT = Decimal("14.40")
_DEFAULT_IPI_PCT = Decimal("0.00")
_DEFAULT_USD_REF = Decimal("5.80")


def _to_match_resumo(item: NcmComexItem) -> NcmMatchResumo:
    return NcmMatchResumo(
        ncm=item.ncm,
        ncm_formatado=item.ncm_formatado,
        capitulo=item.capitulo,
        categoria=item.categoria,
        descricao=item.descricao,
        ii_pct=quantize_brl(item.ii_pct),
        ipi_pct=quantize_brl(item.ipi_pct),
        pis_imp_pct=quantize_brl(item.pis_imp_pct),
        cofins_imp_pct=quantize_brl(item.cofins_imp_pct),
        cofins_adicional_pct=quantize_brl(item.cofins_adicional_pct),
        imune_livros=item.imune_livros,
        orgaos_anuentes=list(item.orgaos_anuentes),
        observacao=item.observacao,
    )


def compute_taxa_siscomex(adicoes: int, cfg: ComercioExteriorParams) -> Decimal:
    """Calcula a Taxa de Utilização do Siscomex (DI/DUIMP) conforme Portaria ME nº 4.131/2021."""
    n = max(1, adicoes)
    total = cfg.taxa_siscomex_declaracao_brl
    t1 = min(n, 2)
    t2 = min(max(n - 2, 0), 3)
    t3 = min(max(n - 5, 0), 5)
    t4 = min(max(n - 10, 0), 10)
    t5 = min(max(n - 20, 0), 30)
    t6 = max(n - 50, 0)
    total += cfg.taxa_siscomex_adicao_1_2_brl * Decimal(t1)
    total += cfg.taxa_siscomex_adicao_3_5_brl * Decimal(t2)
    total += cfg.taxa_siscomex_adicao_6_10_brl * Decimal(t3)
    total += cfg.taxa_siscomex_adicao_11_20_brl * Decimal(t4)
    total += cfg.taxa_siscomex_adicao_21_50_brl * Decimal(t5)
    total += cfg.taxa_siscomex_adicao_51_plus_brl * Decimal(t6)
    return quantize_brl(total)


def lookup_ncm_comex(
    consulta: str,
    catalog: NcmComexCatalog,
    limit: int = 5,
) -> tuple[NcmMatchResumo | None, list[NcmMatchResumo]]:
    """Busca determinística por código NCM ou palavra-chave no catálogo offline `ncm_comex`."""
    query_norm = normalize_search_text(consulta)
    if not query_norm:
        return None, []
    query_digits = "".join(ch for ch in consulta if ch.isdigit())
    stop_words = {"a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "para", "com"}
    query_tokens = [
        tok for tok in query_norm.split(" ") if tok and (tok not in stop_words and len(tok) >= 2)
    ]

    scored: list[tuple[int, str, NcmComexItem]] = []
    for item in catalog.itens:
        score = 0
        if query_digits and query_digits == item.ncm:
            score = 1000
        elif query_digits and len(query_digits) >= 2 and item.ncm.startswith(query_digits):
            score = 600 + len(query_digits)
        else:
            aliases_norm = [normalize_search_text(a) for a in item.aliases]
            desc_norm = normalize_search_text(item.descricao)
            cat_norm = normalize_search_text(item.categoria)
            haystack = f"{desc_norm} {cat_norm} {' '.join(aliases_norm)}"
            if query_norm in aliases_norm:
                score = 450
            elif len(query_norm) >= 2 and any(query_norm in alias for alias in aliases_norm):
                score = 300
            elif len(query_norm) >= 2 and (query_norm in desc_norm or query_norm in cat_norm):
                score = 220
            elif query_tokens:
                hits = sum(1 for tok in query_tokens if tok in haystack)
                if hits == len(query_tokens):
                    score = 120 + hits * 10
                elif hits > 0:
                    score = 40 + hits * 10
        if score > 0:
            scored.append((score, item.ncm, item))

    scored.sort(key=lambda pair: (-pair[0], pair[1]))
    matches = [_to_match_resumo(pair[2]) for pair in scored[:limit]]
    return (matches[0] if matches else None), matches


def _regime_credit_summary(
    regime: RegimeImportacao,
    rotulo: str,
    destinacao: str,
    desembolso_total_brl: Decimal,
    qtd: Decimal,
    icms_brl: Decimal,
    ipi_brl: Decimal,
    pis_brl: Decimal,
    cofins_brl: Decimal,
    cbs_brl: Decimal,
    ibs_brl: Decimal,
    baseline_custo_efetivo: Decimal,
) -> ComparativoRegimeImportacao:
    comercial_ou_ind = destinacao != "uso_consumo_ativo"
    cred_icms = (
        icms_brl if (regime in ("lucro_presumido", "lucro_real") and comercial_ou_ind) else ZERO
    )
    cred_ipi = (
        ipi_brl if (regime in ("lucro_presumido", "lucro_real") and comercial_ou_ind) else ZERO
    )
    cred_pis_cofins = (
        quantize_brl(pis_brl + cofins_brl)
        if (regime == "lucro_real" and comercial_ou_ind)
        else ZERO
    )
    cred_ibs_cbs = (
        quantize_brl(cbs_brl + ibs_brl)
        if regime in ("me_simples_hibrido", "lucro_presumido", "lucro_real")
        else ZERO
    )
    creditos_totais = quantize_brl(cred_icms + cred_ipi + cred_pis_cofins + cred_ibs_cbs)
    custo_efetivo = max(ZERO, quantize_brl(desembolso_total_brl - creditos_totais))
    custo_unit = quantize_brl(custo_efetivo / qtd)
    economia_vs_su = quantize_brl(baseline_custo_efetivo - custo_efetivo)

    if regime == "mei":
        obs = "Sem créditos de entrada; atenção à trava anual de 80% de compras."
    elif regime == "me_simples_unificado":
        obs = "Tributos de entrada pagos fora do DAS sem crédito; base de comparação."
    elif regime == "me_simples_hibrido":
        obs = (
            "Recupera crédito de IBS/CBS na apuração por fora (LC 214/2025)."
            if cred_ibs_cbs > ZERO
            else "Sem crédito de IBS/CBS na fase legada (2026); ganho surge em 2027+."
        )
    elif regime == "lucro_presumido":
        obs = (
            "Credita ICMS, IPI (se revenda/insumo) e IBS/CBS; sem crédito de PIS/COFINS."
            if cred_icms + cred_ipi + cred_ibs_cbs > ZERO
            else "Uso/consumo ou ativo imobilizado restringe crédito de ICMS/IPI."
        )
    else:
        obs = (
            "Aproveita créditos de ICMS, IPI, PIS/COFINS (exclui adicional 1%) e IBS/CBS."
            if cred_pis_cofins + cred_ibs_cbs > ZERO
            else "Verifique aproveitamento de créditos conforme destinação do bem."
        )

    return ComparativoRegimeImportacao(
        regime=regime,
        rotulo=rotulo,
        desembolso_desembaraco_brl=desembolso_total_brl,
        credito_icms_brl=cred_icms,
        credito_ipi_brl=cred_ipi,
        credito_pis_cofins_brl=cred_pis_cofins,
        credito_ibs_cbs_brl=cred_ibs_cbs,
        creditos_totais_brl=creditos_totais,
        custo_efetivo_total_brl=custo_efetivo,
        custo_efetivo_unitario_brl=custo_unit,
        economia_vs_simples_unificado_brl=economia_vs_su,
        observacao=obs,
    )


def evaluate_importacao_produtos(
    inp: ImportacaoProdutosInput,
    params: StatutoryParams,
    catalog: NcmComexCatalog,
) -> ImportacaoProdutosResult:
    """Apura tributos, custo aterrissado, Radar, trava MEI 80% e comparativo em 5 regimes."""
    cfg = params.comercio_exterior
    dcfg = params.difal_icms
    rt = params.reforma_tributaria
    mei = params.mei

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
    frete_moeda = quantize_brl(inp.frete_internacional_moeda)
    seguro_moeda = quantize_brl(inp.seguro_internacional_moeda)

    fob_brl = quantize_brl(fob_moeda * cotacao)
    frete_brl = quantize_brl(frete_moeda * cotacao)
    seguro_brl = quantize_brl(seguro_moeda * cotacao)
    cif_brl = quantize_brl(fob_brl + frete_brl + seguro_brl)
    cif_usd = (
        quantize_brl(fob_moeda + frete_moeda + seguro_moeda)
        if inp.moeda == "USD"
        else (quantize_brl(cif_brl / cotacao_usd_efetiva) if cotacao_usd_efetiva > ZERO else ZERO)
    )

    spread_pct = quantize_brl(inp.spread_cambio_pct)
    iof_pct = quantize_brl(inp.iof_cambio_pct)
    custo_spread = quantize_brl((cif_brl * spread_pct) / CEM)
    custo_iof = quantize_brl((cif_brl * iof_pct) / CEM)
    custo_cambio = quantize_brl(custo_spread + custo_iof)

    ncm_match, ncm_sugestoes = lookup_ncm_comex(inp.ncm_consulta, catalog, limit=5)

    fase_efetiva: FaseReformaImportacaoEfetiva
    if inp.fase_reforma == "atual_vigente":
        fase_efetiva = "transicao_2027" if cfg.ibs_cbs_importacao_vigente else "legado_2026"
    else:
        fase_efetiva = inp.fase_reforma

    if inp.modalidade == "auto":
        modalidade_efetiva: ModalidadeImportacaoEfetiva = (
            "rts_importa_facil"
            if (
                inp.via_transporte in ("postal_correios", "courier_expresso")
                and cif_usd <= cfg.limite_importa_facil_usd
            )
            else "formal_duimp"
        )
    else:
        modalidade_efetiva = inp.modalidade

    base_ii_pct = ncm_match.ii_pct if ncm_match is not None else _DEFAULT_II_PCT
    base_ipi_pct = ncm_match.ipi_pct if ncm_match is not None else _DEFAULT_IPI_PCT
    base_pis_pct = (
        ncm_match.pis_imp_pct
        if ncm_match is not None
        else quantize_brl(cfg.aliquota_pis_importacao_padrao * CEM)
    )
    base_cofins_pct = (
        ncm_match.cofins_imp_pct
        if ncm_match is not None
        else quantize_brl(cfg.aliquota_cofins_importacao_padrao * CEM)
    )
    base_cofins_adic_pct = (
        ncm_match.cofins_adicional_pct if ncm_match is not None else Decimal("0.00")
    )

    aliq_ii_pct = (
        quantize_brl(inp.aliquota_ii_pct) if inp.aliquota_ii_pct is not None else base_ii_pct
    )
    ipi_zerado_ec132 = (
        modalidade_efetiva == "formal_duimp"
        and fase_efetiva in ("transicao_2027", "pleno_2033")
        and inp.aliquota_ipi_pct is None
    )
    aliq_ipi_pct = (
        quantize_brl(inp.aliquota_ipi_pct)
        if inp.aliquota_ipi_pct is not None
        else (ZERO if ipi_zerado_ec132 else base_ipi_pct)
    )
    aliq_pis_pct = (
        quantize_brl(inp.aliquota_pis_importacao_pct)
        if inp.aliquota_pis_importacao_pct is not None
        else base_pis_pct
    )
    aliq_cofins_pct = (
        quantize_brl(inp.aliquota_cofins_importacao_pct)
        if inp.aliquota_cofins_importacao_pct is not None
        else base_cofins_pct
    )
    aliq_cofins_adic_pct = (
        quantize_brl(inp.aliquota_cofins_adicional_pct)
        if inp.aliquota_cofins_adicional_pct is not None
        else base_cofins_adic_pct
    )

    imune_livros = bool(
        ncm_match is not None
        and ncm_match.imune_livros
        and not (
            modalidade_efetiva != "rts_importa_facil"
            and inp.aliquota_ii_pct is not None
            and quantize_brl(inp.aliquota_ii_pct) > ZERO
        )
    )
    orgaos_anuentes = list(ncm_match.orgaos_anuentes) if ncm_match is not None else []

    icms_interna_rate = dcfg.aliquotas_internas_uf[inp.uf_destino]
    fecp_rate = dcfg.fecp_padrao_uf.get(inp.uf_destino, ZERO) if inp.incluir_fecp_destino else ZERO
    icms_total_rate = icms_interna_rate + fecp_rate
    if icms_total_rate >= Decimal("1"):
        raise ValueError("Alíquota total de ICMS + FECP deve ser inferior a 100%.")

    aliq_icms_interna_pct = quantize_brl(icms_interna_rate * CEM)
    aliq_fecp_pct = quantize_brl(fecp_rate * CEM)
    aliq_icms_total_pct = quantize_brl(icms_total_rate * CEM)

    if fase_efetiva == "legado_2026":
        cbs_rate = ZERO
        ibs_rate = ZERO
    elif fase_efetiva == "transicao_2027":
        cbs_rate = rt.cbs_aliquota_referencia
        ibs_rate = rt.ibs_aliquota_referencia
    else:
        cbs_rate = rt.cbs_aliquota_plena_2033
        ibs_rate = rt.ibs_aliquota_plena_2033

    aliq_cbs_pct = quantize_brl(cbs_rate * CEM)
    aliq_ibs_pct = quantize_brl(ibs_rate * CEM)

    despesas_aduaneiras = quantize_brl(inp.despesas_aduaneiras_brl)
    honorarios = quantize_brl(inp.honorarios_despachante_frete_interno_brl)

    if modalidade_efetiva == "rts_importa_facil":
        ii_aplicado_pct = ZERO if imune_livros else quantize_brl(cfg.aliquota_ii_rts_pj * CEM)
        ipi_aplicado_pct = ZERO
        pis_aplicado_pct = ZERO
        cofins_aplicado_pct = ZERO
        cofins_adic_aplicado_pct = ZERO

        valor_ii = ZERO if imune_livros else quantize_brl(cif_brl * cfg.aliquota_ii_rts_pj)
        valor_ipi = ZERO
        valor_pis = ZERO
        valor_cofins = ZERO
        valor_cofins_adic = ZERO
        valor_afrmm = ZERO
        valor_tum = ZERO
        valor_siscomex = ZERO

        if fase_efetiva == "pleno_2033" or imune_livros:
            base_icms = ZERO
            valor_icms = ZERO
        else:
            soma_icms = quantize_brl(cif_brl + valor_ii + despesas_aduaneiras)
            base_icms = quantize_brl(soma_icms / (Decimal("1") - icms_total_rate))
            valor_icms = quantize_brl(base_icms * icms_total_rate)

        if fase_efetiva == "legado_2026" or imune_livros:
            base_ibs_cbs = ZERO
            valor_cbs = ZERO
            valor_ibs = ZERO
        else:
            base_ibs_cbs = quantize_brl(cif_brl + valor_ii + despesas_aduaneiras)
            valor_cbs = quantize_brl(base_ibs_cbs * cbs_rate)
            valor_ibs = quantize_brl(base_ibs_cbs * ibs_rate)
    else:
        ii_aplicado_pct = ZERO if imune_livros else aliq_ii_pct
        ipi_aplicado_pct = ZERO if imune_livros else aliq_ipi_pct
        valor_ii = ZERO if imune_livros else quantize_brl((cif_brl * aliq_ii_pct) / CEM)
        valor_ipi = (
            ZERO if imune_livros else quantize_brl(((cif_brl + valor_ii) * aliq_ipi_pct) / CEM)
        )
        valor_siscomex = compute_taxa_siscomex(inp.quantidade_adicoes_duimp, cfg)
        if inp.via_transporte == "maritimo":
            valor_afrmm = quantize_brl(frete_brl * cfg.aliquota_afrmm_longo_curso)
            valor_tum = quantize_brl(cfg.tum_mercante_brl)
        else:
            valor_afrmm = ZERO
            valor_tum = ZERO

        if fase_efetiva == "legado_2026":
            pis_aplicado_pct = ZERO if imune_livros else aliq_pis_pct
            cofins_aplicado_pct = ZERO if imune_livros else aliq_cofins_pct
            cofins_adic_aplicado_pct = ZERO if imune_livros else aliq_cofins_adic_pct
            valor_pis = ZERO if imune_livros else quantize_brl((cif_brl * aliq_pis_pct) / CEM)
            valor_cofins = ZERO if imune_livros else quantize_brl((cif_brl * aliq_cofins_pct) / CEM)
            valor_cofins_adic = (
                ZERO if imune_livros else quantize_brl((cif_brl * aliq_cofins_adic_pct) / CEM)
            )
            base_ibs_cbs = ZERO
            valor_cbs = ZERO
            valor_ibs = ZERO
        else:
            pis_aplicado_pct = ZERO
            cofins_aplicado_pct = ZERO
            cofins_adic_aplicado_pct = ZERO
            valor_pis = ZERO
            valor_cofins = ZERO
            valor_cofins_adic = ZERO
            if imune_livros:
                base_ibs_cbs = ZERO
                valor_cbs = ZERO
                valor_ibs = ZERO
            else:
                base_ibs_cbs = quantize_brl(
                    cif_brl
                    + valor_ii
                    + valor_siscomex
                    + valor_afrmm
                    + valor_tum
                    + despesas_aduaneiras
                )
                valor_cbs = quantize_brl(base_ibs_cbs * cbs_rate)
                valor_ibs = quantize_brl(base_ibs_cbs * ibs_rate)

        if fase_efetiva == "pleno_2033" or imune_livros:
            base_icms = ZERO
            valor_icms = ZERO
        else:
            soma_icms = quantize_brl(
                cif_brl
                + valor_ii
                + valor_ipi
                + valor_pis
                + valor_cofins
                + valor_cofins_adic
                + valor_siscomex
                + valor_afrmm
                + valor_tum
                + despesas_aduaneiras
            )
            base_icms = quantize_brl(soma_icms / (Decimal("1") - icms_total_rate))
            valor_icms = quantize_brl(base_icms * icms_total_rate)

    total_tributos = quantize_brl(
        valor_ii
        + valor_ipi
        + valor_pis
        + valor_cofins
        + valor_cofins_adic
        + valor_afrmm
        + valor_tum
        + valor_siscomex
        + valor_icms
        + valor_cbs
        + valor_ibs
    )
    desembolso_total = quantize_brl(
        cif_brl + custo_cambio + total_tributos + despesas_aduaneiras + honorarios
    )
    qtd_dec = Decimal(inp.quantidade_unidades)
    desembolso_unitario = quantize_brl(desembolso_total / qtd_dec)

    comparativo: list[ComparativoRegimeImportacao] = []
    for reg_key, reg_label in _REGIME_SPECS:
        comparativo.append(
            _regime_credit_summary(
                regime=reg_key,
                rotulo=reg_label,
                destinacao=inp.destinacao,
                desembolso_total_brl=desembolso_total,
                qtd=qtd_dec,
                icms_brl=valor_icms,
                ipi_brl=valor_ipi,
                pis_brl=valor_pis,
                cofins_brl=valor_cofins,
                cbs_brl=valor_cbs,
                ibs_brl=valor_ibs,
                baseline_custo_efetivo=desembolso_total,
            )
        )

    selected_comp = next(c for c in comparativo if c.regime == inp.regime_tributario)
    best_comp = min(comparativo, key=lambda c: c.custo_efetivo_total_brl)
    creditos_regime = selected_comp.creditos_totais_brl
    custo_efetivo_total = selected_comp.custo_efetivo_total_brl
    custo_efetivo_unitario = selected_comp.custo_efetivo_unitario_brl
    multiplicador = quantize_brl(custo_efetivo_total / fob_brl) if fob_brl > ZERO else ZERO
    carga_sobre_cif_pct = quantize_brl((total_tributos * CEM) / cif_brl) if cif_brl > ZERO else ZERO

    volume_semestral_usd = quantize_brl(cif_usd * Decimal(inp.operacoes_semestre_estimadas))
    rts_acima_teto = (
        modalidade_efetiva == "rts_importa_facil" and cif_usd > cfg.limite_importa_facil_usd
    )
    rts_modal_incompativel = (
        modalidade_efetiva == "rts_importa_facil"
        and inp.via_transporte
        not in (
            "postal_correios",
            "courier_expresso",
        )
    )
    if (
        modalidade_efetiva == "rts_importa_facil"
        and not rts_acima_teto
        and not rts_modal_incompativel
    ):
        radar_modalidade: RadarSiscomexModalidade = "dispensado_importa_facil"
        exige_radar = False
    elif volume_semestral_usd <= cfg.radar_limitada_1_usd:
        radar_modalidade = "limitada_50k"
        exige_radar = True
    elif volume_semestral_usd <= cfg.radar_limitada_2_usd:
        radar_modalidade = "limitada_150k"
        exige_radar = True
    else:
        radar_modalidade = "ilimitada"
        exige_radar = True

    fat_mei = (
        quantize_brl(inp.faturamento_anual_mei_estimado)
        if inp.faturamento_anual_mei_estimado is not None
        else mei.limite_anual_geral
    )
    compras_ja = quantize_brl(inp.compras_ano_ja_realizadas_brl)
    compras_projetadas = quantize_brl(compras_ja + desembolso_total)
    teto_80 = quantize_brl(fat_mei * mei.limite_compras_pct)
    pct_compras = quantize_brl((compras_projetadas * CEM) / fat_mei) if fat_mei > ZERO else ZERO
    excede_80 = compras_projetadas > teto_80

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): confira o salário mínimo "
            f"({format_brl(params.salario_minimo.valor)}), teto MEI "
            f"({format_brl(mei.limite_anual_geral)}) e alíquotas de IBS/CBS antes da operação."
        )
    if imune_livros:
        alertas.append(
            "IMUNIDADE CONSTITUCIONAL (CF art. 150, VI, 'd'): livros, jornais e periódicos "
            "são imunes a II, IPI, ICMS e IBS/CBS (e alíquota zero de PIS/COFINS-Imp., "
            "Lei nº 10.865/2004 art. 8º § 12, XII)."
        )
    if modalidade_efetiva == "rts_importa_facil":
        if rts_modal_incompativel:
            alertas.append(
                "MODAL INCOMPATÍVEL COM IMPORTA FÁCIL / RTS: remessa simplificada (DL 1.804/1980, "
                "IN RFB 1.737/2017) vale apenas para Correios ou courier expresso. Carga "
                "marítima, aérea ou rodoviária exige DUIMP formal e Radar Siscomex."
            )
        if rts_acima_teto:
            alertas.append(
                f"ACIMA DO TETO DO IMPORTA FÁCIL (US$ {cfg.limite_importa_facil_usd}): "
                f"valor aduaneiro estimado em US$ {cif_usd} exige migrar para importação formal "
                "(DUIMP no Portal Único Siscomex com Radar)."
            )
        elif not rts_modal_incompativel:
            alertas.append(
                "IMPORTA FÁCIL / RTS (ISENTO DE RADAR): até US$ 3.000,00 CIF via Correios/courier, "
                "o CNPJ dispensa habilitação no Radar Siscomex, mas paga II fixo de 60% sem a "
                "faixa de US$ 50 de sites certificados."
            )
        if any(
            v is not None
            for v in (
                inp.aliquota_ii_pct,
                inp.aliquota_ipi_pct,
                inp.aliquota_pis_importacao_pct,
                inp.aliquota_cofins_importacao_pct,
                inp.aliquota_cofins_adicional_pct,
            )
        ):
            alertas.append(
                "ALÍQUOTAS PERSONALIZADAS IGNORADAS NO RTS: a tributação simplificada aplica "
                "II fixo de 60% (ou 0% para livros imunes) sem IPI/PIS/COFINS."
            )
    else:
        alertas.append(
            f"RADAR SISCOMEX OBRIGATÓRIO ({radar_modalidade}): volume semestral estimado de "
            f"US$ {volume_semestral_usd}. Habilitação GRATUITA no Portal Único Siscomex (.gov.br)."
        )
        if ipi_zerado_ec132:
            alertas.append(
                "IPI ZERADO NA REFORMA (EC nº 132/2023, ADCT art. 126, III, 'a'): a partir de "
                "2027, o IPI cai a zero exceto para produtos com industrialização na Zona Franca "
                "de Manaus (informe uma alíquota de IPI personalizada caso aplicável)."
            )
        if fase_efetiva != "legado_2026" and any(
            v is not None
            for v in (
                inp.aliquota_pis_importacao_pct,
                inp.aliquota_cofins_importacao_pct,
                inp.aliquota_cofins_adicional_pct,
            )
        ):
            alertas.append(
                "PIS/COFINS-IMPORTAÇÃO IGNORADOS EM 2027+: nesta fase da reforma, PIS e COFINS "
                "foram substituídos pela CBS/IBS-Importação."
            )
    if fase_efetiva == "transicao_2027" and not cfg.ibs_cbs_importacao_vigente:
        alertas.append(
            f"TABELA {params.meta.version} PARA CENÁRIO 2027: simulação usou CBS de "
            f"{aliq_cbs_pct}%; altere a data de referência para 2027-01-15 para aplicar a "
            "alíquota de 10,40% (Res. Senado nº 61/2026)."
        )
    if inp.regime_tributario == "mei":
        alertas.append(
            "RISCO PF x PJ (DESCAMINHO): nunca importe no CPF para revender no MEI. Sem DI/DUIMP "
            "ou RTS no CNPJ não há nota fiscal de entrada regular, gerando risco de apreensão."
        )
        if excede_80:
            alertas.append(
                f"ALERTA TRAVA DE 80% DO MEI (Res. CGSN 140 art. 105, III): compras projetadas "
                f"({format_brl(compras_projetadas)}) superam 80% da receita "
                f"({format_brl(teto_80)}), causando desenquadramento do SIMEI."
            )
    if orgaos_anuentes:
        orgaos_str = ", ".join(orgaos_anuentes)
        alertas.append(
            f"ANUÊNCIA PRÉVIA OBRIGATÓRIA ({orgaos_str}): esta NCM exige licença/homologação "
            "(LPCO) antes do embarque ou desembaraço comercial."
        )
        if modalidade_efetiva == "rts_importa_facil":
            alertas.append(
                f"RESTRIÇÃO NO IMPORTA FÁCIL: mercadorias sujeitas a {orgaos_str} para revenda "
                "costumam ser vedadas na remessa simplificada pelos Correios."
            )
    if valor_cofins_adic > ZERO:
        alertas.append(
            "ADICIONAL DE 1% DA COFINS-IMPORTAÇÃO (Lei 10.865 art. 8º § 21): essa parcela entra "
            "no custo da mercadoria e NÃO gera crédito no Lucro Real."
        )
    if fase_efetiva == "transicao_2027":
        alertas.append(
            "REFORMA TRIBUTÁRIA 2027 (LC 214/2025 arts. 63-78): CBS e IBS incidem sobre a "
            "importação (base com II, Siscomex e AFRMM) — início operacional proposto em "
            "01/03/2027 (decisão STF pendente de confirmação definitiva)."
        )
    if inp.regime_tributario in ("mei", "me_simples_unificado"):
        alertas.append(
            "REVENDA INTERESTADUAL (4% IMPORTADOS): após o desembaraço, a venda interestadual "
            "de bem importado sem similar nacional segue 4% de ICMS (Res. Senado 13/2012) "
            "— use o atalho abaixo para simular o DIFAL e a margem nos marketplaces."
        )
    if best_comp.regime != inp.regime_tributario:
        diff_best = quantize_brl(custo_efetivo_total - best_comp.custo_efetivo_total_brl)
        if diff_best > ZERO:
            alertas.append(
                f"COMPARATIVO DE REGIMES: no cenário simulado, {best_comp.rotulo} reduz o custo "
                f"efetivo líquido em {format_brl(diff_best)} graças ao aproveitamento de créditos "
                "tributários na entrada."
            )

    prazos = [
        StatutoryDeadline(
            descricao="Habilitação gratuita no Radar Siscomex (importação formal DUIMP)",
            prazo_quantidade=15,
            unidade="dias_corridos",
            base_legal="IN RFB nº 1.984/2020 (Limitada/Ilimitada)",
        ),
        StatutoryDeadline(
            descricao="Guarda obrigatória da DI/DUIMP, Commercial Invoice, BL/AWB e comprovantes",
            prazo_quantidade=5,
            unidade="anos",
            base_legal="Decreto nº 6.759/2009 (Regulamento Aduaneiro) e CTN art. 195",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal Único Siscomex (.gov.br) — Habilitação Radar & Classif",
            acao=(
                "Se a operação for formal (> US$ 3.000 ou carga aérea/marítima), habilite o CNPJ "
                "gratuitamente no Radar e confirme a NCM exata, Ex-Tarifários e LPCO."
            ),
            documentos_sugeridos=[
                "Contrato social/CCMEI e procuração e-CAC",
                "Catálogo técnico do produto e Proforma Invoice",
            ],
            url_oficial="https://portalunico.siscomex.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Banco/Corretora de Câmbio Autorizada BACEN + Despacho",
            acao=(
                "Feche câmbio comercial no CNPJ vinculado à Invoice, registre a DUIMP ou "
                "Importa Fácil e emita a NF-e de entrada de importação (CFOP 3101/3102)."
            ),
            documentos_sugeridos=[
                "Commercial Invoice e Packing List",
                "BL/AWB e extrato da DUIMP ou DSI/DIR",
            ],
            url_oficial="https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Decreto-Lei nº 1.804/1980 & Portaria MF nº 156/1999",
            dispositivo="RTS — II de 60% até US$ 3.000,00 CIF (PJ sem faixa de US$ 50)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/decreto-lei/del1804.htm",
            resumo=(
                "Regula a tributação simplificada de remessas postais e expressas internacionais "
                "até US$ 3.000,00, sem exigência de Radar Siscomex."
            ),
        ),
        LegalCitation(
            norma="Lei nº 10.865/2004 & Portaria ME nº 4.131/2021",
            dispositivo="PIS/COFINS-Importação (art. 8º) e Taxa Siscomex por adição",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.865.htm",
            resumo=(
                "Define alíquotas de PIS/COFINS-Importação (incluindo adicional de 1% sem crédito) "
                "e os valores escalonados da Taxa de Utilização do Siscomex."
            ),
        ),
        LegalCitation(
            norma="Lei nº 10.893/2004 (red. Lei nº 14.301/2022)",
            dispositivo="Art. 6º, I (AFRMM 8% longo curso) e TUM R$ 20,00",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.893.htm",
            resumo="Fixa o AFRMM em 8% sobre o frete marítimo internacional e TUM por CE-Mercante.",
        ),
        LegalCitation(
            norma="LC nº 214/2025 (Reforma Tributária)",
            dispositivo="Arts. 63 a 78 (Base e créditos de IBS e CBS na importação)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
            resumo=(
                "Estabelece a base de cálculo de IBS/CBS na importação de bens materiais e o "
                "direito a crédito no Simples Híbrido, Lucro Presumido e Lucro Real."
            ),
        ),
    ]

    return ImportacaoProdutosResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        regime_tributario=inp.regime_tributario,
        modalidade_efetiva=modalidade_efetiva,
        via_transporte=inp.via_transporte,
        moeda=inp.moeda,
        uf_destino=inp.uf_destino,
        destinacao=inp.destinacao,
        fase_reforma_efetiva=fase_efetiva,
        ncm_encontrado=ncm_match,
        ncm_sugestoes=ncm_sugestoes,
        imune_livros=imune_livros,
        orgaos_anuentes=orgaos_anuentes,
        valor_fob_brl=fob_brl,
        frete_internacional_brl=frete_brl,
        seguro_internacional_brl=seguro_brl,
        valor_aduaneiro_brl=cif_brl,
        valor_aduaneiro_usd=cif_usd,
        custo_spread_cambio_brl=custo_spread,
        custo_iof_cambio_brl=custo_iof,
        custo_cambio_total_brl=custo_cambio,
        aliquota_ii_aplicada_pct=ii_aplicado_pct,
        aliquota_ipi_aplicada_pct=ipi_aplicado_pct,
        aliquota_pis_aplicada_pct=pis_aplicado_pct,
        aliquota_cofins_aplicada_pct=cofins_aplicado_pct,
        aliquota_cofins_adicional_aplicada_pct=cofins_adic_aplicado_pct,
        aliquota_icms_interna_uf_pct=aliq_icms_interna_pct,
        aliquota_fecp_uf_pct=aliq_fecp_pct,
        aliquota_icms_total_uf_pct=aliq_icms_total_pct,
        aliquota_cbs_aplicada_pct=aliq_cbs_pct,
        aliquota_ibs_aplicada_pct=aliq_ibs_pct,
        valor_ii_brl=valor_ii,
        valor_ipi_brl=valor_ipi,
        valor_pis_importacao_brl=valor_pis,
        valor_cofins_importacao_brl=valor_cofins,
        valor_cofins_adicional_brl=valor_cofins_adic,
        valor_afrmm_brl=valor_afrmm,
        valor_tum_mercante_brl=valor_tum,
        valor_taxa_siscomex_brl=valor_siscomex,
        base_calculo_icms_brl=base_icms,
        valor_icms_importacao_brl=valor_icms,
        base_calculo_ibs_cbs_brl=base_ibs_cbs,
        valor_cbs_importacao_brl=valor_cbs,
        valor_ibs_importacao_brl=valor_ibs,
        total_tributos_aduaneiros_brl=total_tributos,
        despesas_aduaneiras_brl=despesas_aduaneiras,
        honorarios_despachante_frete_interno_brl=honorarios,
        desembolso_total_brl=desembolso_total,
        desembolso_unitario_brl=desembolso_unitario,
        creditos_recuperaveis_regime_brl=creditos_regime,
        custo_efetivo_total_brl=custo_efetivo_total,
        custo_efetivo_unitario_brl=custo_efetivo_unitario,
        multiplicador_sobre_fob=multiplicador,
        carga_tributaria_sobre_cif_pct=carga_sobre_cif_pct,
        volume_semestral_usd=volume_semestral_usd,
        radar_modalidade=radar_modalidade,
        exige_radar_siscomex=exige_radar,
        compras_projetadas_ano_mei_brl=compras_projetadas,
        teto_compras_80_mei_brl=teto_80,
        percentual_compras_sobre_receita_mei_pct=pct_compras,
        excede_trava_80_mei=excede_80,
        comparativo_regimes=comparativo,
        regime_menor_custo_efetivo=best_comp.regime,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = [
    "compute_taxa_siscomex",
    "evaluate_importacao_produtos",
    "lookup_ncm_comex",
]
