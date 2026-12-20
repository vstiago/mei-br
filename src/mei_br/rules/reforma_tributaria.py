"""Ferramenta 10: Reforma Tributária ME - Simples Unificado (DAS) vs. Regime Híbrido (IBS/CBS)."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesMe,
    CenarioReformaMe,
    RecomendacaoReformaMe,
    ReformaTributariaMeInput,
    ReformaTributariaMeResult,
)
from mei_br.params import SimplesFaixa, StatutoryParams


def _fmt_pct_1_half_up(valor: Decimal) -> str:
    q = (valor * CEM).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return f"{q:.1f}".replace(".", ",")


def _select_simples_bracket(
    rbt12: Decimal,
    anexo: AnexoSimplesMe,
    params: StatutoryParams,
) -> SimplesFaixa:
    sn = params.simples_nacional
    brackets_map: dict[AnexoSimplesMe, list[SimplesFaixa]] = {
        "anexo_1": sn.anexo_1_faixas,
        "anexo_2": sn.anexo_2_faixas,
        "anexo_3": sn.anexo_3_faixas,
        "anexo_5": sn.anexo_5_faixas,
    }
    brackets = brackets_map[anexo]
    for faixa in brackets:
        if rbt12 <= faixa.limite:
            return faixa
    return brackets[-1]


def evaluate_reforma_tributaria_me(
    inp: ReformaTributariaMeInput,
    params: StatutoryParams,
) -> ReformaTributariaMeResult:
    """Compara IBS/CBS dentro do DAS (Unificado) vs. por fora (Híbrido) para Microempresas."""
    sn = params.simples_nacional
    rt = params.reforma_tributaria

    fat_m = quantize_brl(inp.faturamento_mensal)
    rbt12 = (
        quantize_brl(inp.rbt12_atual)
        if inp.rbt12_atual is not None
        else quantize_brl(fat_m * Decimal("12"))
    )
    faixa = _select_simples_bracket(rbt12, inp.anexo, params)

    das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa.aliquota) - faixa.deducao)
    aliq_efetiva_das_pct = quantize_brl((das_anual_rbt12 * CEM) / rbt12)
    das_unificado = quantize_brl((fat_m * das_anual_rbt12) / rbt12)

    if inp.fase_reforma == "vigente_2027_2028":
        fracao_subst_pct = quantize_brl(faixa.pis_cofins_reparticao * CEM)
    else:
        fracao_subst_pct = quantize_brl(
            (faixa.pis_cofins_reparticao + faixa.icms_iss_reparticao) * CEM
        )

    if inp.aliquota_iva_personalizada_pct is not None:
        aliq_iva_pct = quantize_brl(inp.aliquota_iva_personalizada_pct)
    elif inp.fase_reforma == "vigente_2027_2028":
        aliq_iva_pct = quantize_brl((rt.cbs_aliquota_referencia + rt.ibs_aliquota_referencia) * CEM)
    else:
        aliq_iva_pct = quantize_brl((rt.cbs_aliquota_plena_2033 + rt.ibs_aliquota_plena_2033) * CEM)

    pct_b2b = quantize_brl(inp.percentual_vendas_b2b)
    pct_insumos = quantize_brl(inp.percentual_insumos_com_credito)
    receita_b2b = quantize_brl((fat_m * pct_b2b) / CEM)
    base_insumos = quantize_brl((fat_m * pct_insumos) / CEM)
    parcela_ibs_cbs_das = quantize_brl((das_unificado * fracao_subst_pct) / CEM)

    # Cenario 1: Simples Unificado (IBS/CBS dentro do DAS)
    carga_unif_pct = quantize_brl((das_unificado * CEM) / fat_m)
    aliq_cred_unif_pct = quantize_brl((parcela_ibs_cbs_das * CEM) / fat_m)
    cred_b2b_unif = quantize_brl((parcela_ibs_cbs_das * pct_b2b) / CEM)
    custo_liq_b2b_unif = max(ZERO, quantize_brl(receita_b2b - cred_b2b_unif))

    cen_unificado = CenarioReformaMe(
        regime="unificado_das",
        das_mensal=das_unificado,
        ibs_cbs_debito_mensal=ZERO,
        ibs_cbs_credito_insumos_mensal=ZERO,
        ibs_cbs_liquido_mensal=ZERO,
        custo_contabilidade_extra_mensal=ZERO,
        custo_total_empresa_mensal=das_unificado,
        custo_total_empresa_anual=quantize_brl(das_unificado * Decimal("12")),
        carga_efetiva_empresa_pct=carga_unif_pct,
        aliquota_credito_transferido_b2b_pct=aliq_cred_unif_pct,
        credito_gerado_cliente_b2b_mensal=cred_b2b_unif,
        custo_liquido_cliente_b2b_mensal=custo_liq_b2b_unif,
    )

    # Cenario 2: Simples Hibrido (IBS/CBS por fora no regime regular)
    das_residual = max(ZERO, quantize_brl(das_unificado - parcela_ibs_cbs_das))
    ibs_cbs_debito = quantize_brl((fat_m * aliq_iva_pct) / CEM)
    ibs_cbs_credito = quantize_brl((base_insumos * aliq_iva_pct) / CEM)
    ibs_cbs_liquido = max(ZERO, quantize_brl(ibs_cbs_debito - ibs_cbs_credito))
    contab_extra = quantize_brl(inp.custo_contabilidade_extra_hibrido_mensal)
    custo_total_hib = quantize_brl(das_residual + ibs_cbs_liquido + contab_extra)
    carga_hib_pct = quantize_brl((custo_total_hib * CEM) / fat_m)
    cred_b2b_hib = quantize_brl((ibs_cbs_debito * pct_b2b) / CEM)
    custo_liq_b2b_hib = max(ZERO, quantize_brl(receita_b2b - cred_b2b_hib))

    cen_hibrido = CenarioReformaMe(
        regime="hibrido_fora_das",
        das_mensal=das_residual,
        ibs_cbs_debito_mensal=ibs_cbs_debito,
        ibs_cbs_credito_insumos_mensal=ibs_cbs_credito,
        ibs_cbs_liquido_mensal=ibs_cbs_liquido,
        custo_contabilidade_extra_mensal=contab_extra,
        custo_total_empresa_mensal=custo_total_hib,
        custo_total_empresa_anual=quantize_brl(custo_total_hib * Decimal("12")),
        carga_efetiva_empresa_pct=carga_hib_pct,
        aliquota_credito_transferido_b2b_pct=aliq_iva_pct,
        credito_gerado_cliente_b2b_mensal=cred_b2b_hib,
        custo_liquido_cliente_b2b_mensal=custo_liq_b2b_hib,
    )

    dif_custo = quantize_brl(custo_total_hib - das_unificado)
    cred_extra_b2b = max(ZERO, quantize_brl(cred_b2b_hib - cred_b2b_unif))
    saldo_comp_m = quantize_brl(cred_extra_b2b - dif_custo)
    saldo_comp_a = quantize_brl(saldo_comp_m * Decimal("12"))
    acima_sublimite = rbt12 > sn.sublimite_iss_icms

    regime_rec: RecomendacaoReformaMe
    if custo_total_hib <= das_unificado:
        regime_rec = "simples_hibrido_fora_das"
    elif pct_b2b >= Decimal("50.00") and saldo_comp_m > ZERO:
        regime_rec = "avaliar_renegociacao_b2b"
    else:
        regime_rec = "simples_unificado_das"

    alertas: list[str] = []
    if not rt.hibrido_vigente:
        alertas.append(
            "ANO DE TESTE EM 2026: optantes pelo Simples Nacional e MEI estão dispensados do "
            "recolhimento teste de 0,9% CBS + 0,1% IBS em 2026 (LC nº 214/2025, art. 348). "
            "A opção pelo regime híbrido passa a produzir efeitos a partir de 2027 (simulação "
            "projeta a carga de 2027-2028 ou 2033+)."
        )
    if params.meta.provisional:
        cbs_str = _fmt_pct_1_half_up(rt.cbs_aliquota_referencia)
        ibs_str = _fmt_pct_1_half_up(rt.ibs_aliquota_referencia)
        plena_str = _fmt_pct_1_half_up(rt.cbs_aliquota_plena_2033 + rt.ibs_aliquota_plena_2033)
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): alíquotas de referência "
            f"(CBS {cbs_str}% / IBS {ibs_str}% em 2027-2028 ou {plena_str}% pleno em 2033) "
            "são estimativas oficiais editáveis até resolução definitiva do Senado Federal / "
            "Comitê Gestor."
        )
    if params.meta.version == "2027-01":
        alertas.append(
            "STATUS NO STF (19/12/2026): o Plenário manteve o início em 01/01/2027 "
            "(18/12/2026), mas Fazenda/AGU/CG-IBS propuseram acordo judicial para estender "
            "testes até 01/03/2027 (pendente de homologação). Até decisão do STF, 01/01/2027 "
            "segue vigente; eventual adiamento não altera NFS-e Nacional nem regras CGSN."
        )
    if rbt12 > sn.teto_anual_simples:
        alertas.append(
            f"ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada ({format_brl(rbt12)}) "
            f"ultrapassa o teto de {format_brl(sn.teto_anual_simples)}, gerando exclusão do "
            "Simples Nacional e migração obrigatória para Lucro Presumido ou Real."
        )
    elif acima_sublimite:
        alertas.append(
            f"SUBLIMITE ESTADUAL/MUNICIPAL ({format_brl(sn.sublimite_iss_icms)}): com RBT12 de "
            f"{format_brl(rbt12)}, ICMS/ISS/IBS já saem obrigatoriamente do DAS na 6ª faixa, "
            "reduzindo a fração unificada e aproximando os regimes."
        )
    if pct_b2b < Decimal("30.00"):
        alertas.append(
            f"CARTEIRA PREDOMINANTEMENTE B2C ({pct_b2b}% B2B): vendas ao consumidor final não "
            "exigem transferência de crédito de IBS/CBS. Permanecer no Simples Unificado (Dentro "
            "do DAS) evita elevar a alíquota na ponta final."
        )
    alertas.append(
        "Regra crítica de créditos na Reforma: folha de pagamento e pró-labore NÃO geram "
        "crédito de IBS/CBS. Empresas de serviços com poucos insumos tributados tendem a "
        "pagar mais no Regime Híbrido se não houver repasse ou exigência de crédito B2B."
    )
    if regime_rec == "avaliar_renegociacao_b2b":
        alertas.append(
            f"VANTAGEM COMPETITIVA B2B NO HÍBRIDO: embora o custo direto da ME suba "
            f"{format_brl(dif_custo)}/mês no Híbrido, seus clientes PJ (regime regular) "
            f"aproveitam {format_brl(cred_extra_b2b)}/mês de crédito extra (saldo competitivo "
            f"positivo de {format_brl(saldo_comp_m)}/mês). Avalie renegociar preço/contrato "
            "B2B antes da janela semestral."
        )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "1ª janela semestral de opção/desistência do Regime Híbrido "
                f"(efeitos no 1º semestre seguinte): {rt.janela_opcao_1_semestre}"
            ),
            prazo_quantidade=9,
            unidade="meses",
            base_legal="Res. CGSN nº 190/2026, art. 40-D e LC nº 214/2025, art. 41 § 3º",
        ),
        StatutoryDeadline(
            descricao=(
                "2ª janela semestral de opção/desistência do Regime Híbrido "
                f"(efeitos a partir de julho): {rt.janela_opcao_2_semestre}"
            ),
            prazo_quantidade=3,
            unidade="meses",
            base_legal="Res. CGSN nº 190/2026, art. 40-D (irretratável dentro do semestre)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal do Simples Nacional (Opção Híbrida IBS/CBS)",
            acao=(
                "Registrar ou cancelar a opção pelo recolhimento de IBS/CBS por fora do DAS "
                "exclusivamente dentro das janelas de março (para 2º semestre) ou setembro (para "
                "o 1º semestre do ano seguinte)."
            ),
            documentos_sugeridos=[
                "Levantamento % vendas B2B (clientes no Lucro Real/Presumido) vs. B2C",
                "Extrato de despesas/insumos com NF-e ou NFS-e que geram crédito",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=2,
            canal="ERP / Emissor de NF-e e NFS-e Nacional",
            acao=(
                "Caso opte pelo Regime Híbrido, parametrizar destaque em nota e apuração "
                "assistida de IBS/CBS no sistema e revisar cláusulas de preço bruto/líquido "
                "nos contratos B2B."
            ),
            documentos_sugeridos=["Leiaute NF-e / NFS-e com campos IBS e CBS"],
            url_oficial="https://www.nfse.gov.br/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC nº 214/2025 (Reforma Tributária do Consumo)",
            dispositivo="Arts. 41 § 3º, 343-347, 516-519 e Anexos XVIII-XXII",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
            resumo=(
                "Institui IBS e CBS, prevê a opção semestral pelo regime híbrido no Simples "
                "Nacional e limita a transferência de crédito no Simples Unificado ao efetivo "
                "embutido no DAS."
            ),
        ),
        LegalCitation(
            norma="Resolução CGSN nº 190/2026 e nº 196/2026",
            dispositivo="Art. 40-D (janelas semestrais) e segregação PGDAS-D",
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
            resumo=(
                "Regulamenta as janelas de março e setembro para exercer ou cancelar a apuração "
                "regular de IBS/CBS por fora do DAS."
            ),
        ),
        LegalCitation(
            norma="Resolução do Senado Federal nº 61/2026",
            dispositivo="DOU 11/12/2026 (alíquota de referência CBS 2027)",
            url_oficial="https://www12.senado.leg.br/",
            resumo=(
                "Fixa alíquota de referência da CBS em 10,5% para 2027; com o redutor de "
                "0,1 p.p. da LC nº 214/2025 art. 347 (compensando IBS 0,1%), resulta em "
                "CBS efetiva de 10,4% + IBS 0,1% = 10,5%."
            ),
        ),
        LegalCitation(
            norma="LC nº 123/2006 (Anexos I, II, III e V)",
            dispositivo="Art. 13-A (sublimite R$ 3,6M) e percentuais de repartição",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Define a partilha de PIS/COFINS e ICMS/ISS dentro de cada faixa do DAS para "
                "abatimento no regime híbrido."
            ),
        ),
    ]

    return ReformaTributariaMeResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        hibrido_vigente_na_data=rt.hibrido_vigente,
        fase_reforma=inp.fase_reforma,
        anexo=inp.anexo,
        faturamento_mensal=fat_m,
        rbt12_utilizada=rbt12,
        receita_b2b_mensal=receita_b2b,
        base_insumos_com_credito_mensal=base_insumos,
        aliquota_efetiva_das_cheio_pct=aliq_efetiva_das_pct,
        fracao_das_substituida_pct=fracao_subst_pct,
        aliquota_iva_externa_utilizada_pct=aliq_iva_pct,
        acima_sublimite_icms_iss=acima_sublimite,
        cenario_unificado_das=cen_unificado,
        cenario_hibrido_fora_das=cen_hibrido,
        diferenca_custo_empresa_mensal_hibrido_menos_unificado=dif_custo,
        credito_extra_b2b_hibrido_mensal=cred_extra_b2b,
        saldo_competitivo_b2b_mensal=saldo_comp_m,
        saldo_competitivo_b2b_anual=saldo_comp_a,
        regime_recomendado=regime_rec,
        janela_opcao_1_semestre=rt.janela_opcao_1_semestre,
        janela_opcao_2_semestre=rt.janela_opcao_2_semestre,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_reforma_tributaria_me"]
