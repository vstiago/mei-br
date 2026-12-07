"""Ferramenta 2: Termômetro de Desenquadramento, Trava 80% de Compras e Transição MEI -> ME."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, CENTAVOS, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesMe,
    CategoriaMei,
    ComparativoMeiVsMe,
    DesenquadramentoInput,
    DesenquadramentoResult,
)
from mei_br.params import SimplesFaixa, StatutoryParams


def compute_mei_monthly_das(
    categoria: CategoriaMei,
    params: StatutoryParams,
) -> Decimal:
    """Calcula o DAS-MEI mensal exato para a categoria e vigência informadas."""
    is_cam = categoria.startswith("caminhoneiro_")
    inss_rate = params.mei.inss_aliquota_caminhoneiro if is_cam else params.mei.inss_aliquota_geral
    inss = quantize_brl(params.salario_minimo.valor * inss_rate)
    has_icms = categoria in {
        "comercio_industria",
        "comercio_e_servicos",
        "caminhoneiro_icms",
        "caminhoneiro_ambos",
    }
    has_iss = categoria in {
        "servicos",
        "comercio_e_servicos",
        "caminhoneiro_iss",
        "caminhoneiro_ambos",
    }
    icms = params.mei.icms_fixo if has_icms else ZERO
    iss = params.mei.iss_fixo if has_iss else ZERO
    return quantize_brl(inss + icms + iss)


def _select_simples_bracket(
    rbt12: Decimal,
    anexo: AnexoSimplesMe,
    params: StatutoryParams,
) -> SimplesFaixa:
    sn = params.simples_nacional
    mapping = {
        "anexo_1": sn.anexo_1_faixas,
        "anexo_2": sn.anexo_2_faixas,
        "anexo_3": sn.anexo_3_faixas,
        "anexo_5": sn.anexo_5_faixas,
    }
    brackets = mapping[anexo]
    for faixa in brackets:
        if rbt12 <= faixa.limite:
            return faixa
    return brackets[-1]


def _compute_das_excesso(
    excedente: Decimal,
    categoria: CategoriaMei,
    params: StatutoryParams,
) -> Decimal:
    if excedente <= ZERO:
        return ZERO
    mei = params.mei
    if categoria == "sem_icms_iss":
        return quantize_brl(excedente * mei.das_excesso_geral_sem_icms_iss)
    if categoria == "comercio_industria":
        return quantize_brl(excedente * mei.das_excesso_geral_icms)
    if categoria == "servicos":
        return quantize_brl(excedente * mei.das_excesso_geral_iss)
    if categoria == "comercio_e_servicos":
        half = quantize_brl(excedente / Decimal("2"))
        rem = excedente - half
        p_icms = quantize_brl(half * mei.das_excesso_geral_icms)
        p_iss = quantize_brl(rem * mei.das_excesso_geral_iss)
        return quantize_brl(p_icms + p_iss)
    if categoria == "caminhoneiro_icms":
        return quantize_brl(excedente * mei.das_excesso_caminhoneiro_icms)
    if categoria == "caminhoneiro_iss":
        return quantize_brl(excedente * mei.das_excesso_caminhoneiro_iss)
    half = quantize_brl(excedente / Decimal("2"))
    rem = excedente - half
    p_icms = quantize_brl(half * mei.das_excesso_caminhoneiro_icms)
    p_iss = quantize_brl(rem * mei.das_excesso_caminhoneiro_iss)
    return quantize_brl(p_icms + p_iss)


def _first_exceed_month(cap: Decimal, monthly_pace: Decimal, max_months: int) -> int | None:
    if monthly_pace <= ZERO:
        return None
    cap_cents = int((cap / CENTAVOS).to_integral_value())
    pace_cents = int((monthly_pace / CENTAVOS).to_integral_value())
    if pace_cents <= 0:
        return None
    months = (cap_cents // pace_cents) + 1
    return months if months <= max_months else None


def evaluate_desenquadramento_mei(
    inp: DesenquadramentoInput,
    params: StatutoryParams,
    reference_date: date | None = None,
) -> DesenquadramentoResult:
    """Simula teto proporcional, tolerância 20%, regra dos 80% de compras e MEI -> ME."""
    ref_date = reference_date if reference_date is not None else date.today()
    mei = params.mei
    sn = params.simples_nacional
    sm = params.salario_minimo.valor

    is_cam = inp.categoria.startswith("caminhoneiro_")
    if is_cam:
        limite_integral = mei.limite_anual_caminhoneiro
        if inp.ano_abertura and inp.meses_atividade_no_ano < 12:
            limite_prop = quantize_brl(
                mei.limite_mensal_caminhoneiro * Decimal(inp.meses_atividade_no_ano)
            )
        else:
            limite_prop = limite_integral
    else:
        limite_integral = mei.limite_anual_geral
        limite_prop = quantize_brl(
            (limite_integral * Decimal(inp.meses_atividade_no_ano)) / Decimal("12")
        )

    limite_tol20 = quantize_brl(limite_prop * (Decimal("1") + mei.tolerancia_excesso_pct))

    fat = quantize_brl(inp.faturamento_acumulado_ano)
    compras = quantize_brl(inp.compras_mercadorias_ano)
    despesas = quantize_brl(inp.despesas_operacionais_anuais)

    meses_decorridos_efetivos = min(inp.meses_decorridos, inp.meses_atividade_no_ano)
    ritmo_mensal = quantize_brl(fat / Decimal(meses_decorridos_efetivos))
    fat_proj = quantize_brl(
        (fat * Decimal(inp.meses_atividade_no_ano)) / Decimal(meses_decorridos_efetivos)
    )
    perc_limite = quantize_brl((fat * CEM) / limite_prop) if limite_prop > ZERO else ZERO
    excedente = max(ZERO, quantize_brl(fat - limite_prop))

    mes_100 = _first_exceed_month(limite_prop, ritmo_mensal, inp.meses_atividade_no_ano)
    mes_120 = _first_exceed_month(limite_tol20, ritmo_mensal, inp.meses_atividade_no_ano)

    das_mensal = compute_mei_monthly_das(inp.categoria, params)
    das_anual = quantize_brl(das_mensal * Decimal(inp.meses_atividade_no_ano))

    status: Literal["regular", "excesso_ate_20_porcento", "desenquadramento_retroativo"]
    if fat <= limite_prop:
        status = "regular"
        das_excesso = ZERO
    elif fat <= limite_tol20:
        status = "excesso_ate_20_porcento"
        das_excesso = _compute_das_excesso(excedente, inp.categoria, params)
    else:
        status = "desenquadramento_retroativo"
        das_excesso = ZERO

    anexo_efetivo: AnexoSimplesMe = (
        "anexo_3"
        if inp.anexo_me_destino == "anexo_5" and inp.fator_r_atingivel
        else inp.anexo_me_destino
    )

    if status == "desenquadramento_retroativo" and fat > ZERO:
        faixa_retro = _select_simples_bracket(fat, anexo_efetivo, params)
        est_retro = max(
            ZERO, quantize_brl(quantize_brl(fat * faixa_retro.aliquota) - faixa_retro.deducao)
        )
    else:
        est_retro = ZERO

    transicao_cgsn_198: Literal[
        "nao_aplicavel",
        "regular",
        "permanece_mei_2027_automatico",
        "desenquadra_2026_pode_reoptar_jan_2027",
        "desenquadra_2026_segue_me_2027",
    ]
    if ref_date.year == 2026 and not is_cam:
        if fat <= limite_prop:
            transicao_cgsn_198 = "regular"
        elif fat <= limite_tol20:
            transicao_cgsn_198 = "permanece_mei_2027_automatico"
        elif fat <= mei.transicao_cgsn_198_teto_2027:
            transicao_cgsn_198 = "desenquadra_2026_pode_reoptar_jan_2027"
        else:
            transicao_cgsn_198 = "desenquadra_2026_segue_me_2027"
    else:
        transicao_cgsn_198 = "nao_aplicavel"

    limite_compras_valor = quantize_brl(fat * mei.limite_compras_pct)
    perc_compras = quantize_brl((compras * CEM) / fat) if fat > ZERO else None
    trava_80_violada = (not inp.ano_abertura) and (
        (fat > ZERO and compras > limite_compras_valor) or (fat == ZERO and compras > ZERO)
    )

    # Comparativo MEI vs ME na base projetada (ou acumulada, a maior)
    base_comp = max(fat, fat_proj)
    faixa_me = _select_simples_bracket(base_comp, anexo_efetivo, params)
    das_simples_me = (
        max(
            ZERO,
            quantize_brl(quantize_brl(base_comp * faixa_me.aliquota) - faixa_me.deducao),
        )
        if base_comp > ZERO
        else ZERO
    )
    aliq_efetiva_pct = (
        quantize_brl((das_simples_me * CEM) / base_comp) if base_comp > ZERO else ZERO
    )

    if inp.anexo_me_destino == "anexo_5" and inp.fator_r_atingivel and base_comp > ZERO:
        fator_r_mensal = quantize_brl(quantize_brl(base_comp / Decimal("12")) * sn.fator_r_minimo)
        pro_labore_mensal = max(sm, fator_r_mensal)
    else:
        pro_labore_mensal = sm

    pro_labore_anual = quantize_brl(pro_labore_mensal * Decimal("12"))
    inss_pro_labore_anual = quantize_brl(pro_labore_anual * sn.inss_pro_labore_aliquota)
    contabilidade_anual = quantize_brl(inp.custo_contabilidade_mensal_me * Decimal("12"))

    custo_mei_total = quantize_brl(das_anual + das_excesso)
    custo_me_total = quantize_brl(das_simples_me + inss_pro_labore_anual + contabilidade_anual)

    lucro_mei = quantize_brl(base_comp - compras - despesas - custo_mei_total)
    lucro_me = quantize_brl(base_comp - compras - despesas - custo_me_total)
    dif_me_menos_mei = quantize_brl(lucro_me - lucro_mei)

    comparativo = ComparativoMeiVsMe(
        base_faturamento_anual=base_comp,
        anexo_simples_efetivo=anexo_efetivo,
        aliquota_efetiva_simples_pct=aliq_efetiva_pct,
        das_anual_mei=das_anual,
        das_simples_anual_me=das_simples_me,
        pro_labore_anual_me=pro_labore_anual,
        inss_pro_labore_anual_me=inss_pro_labore_anual,
        contabilidade_anual_me=contabilidade_anual,
        custo_tributario_total_mei=custo_mei_total,
        custo_tributario_burocratico_total_me=custo_me_total,
        lucro_liquido_estimado_mei=lucro_mei,
        lucro_liquido_estimado_me=lucro_me,
        diferenca_anual_me_menos_mei=dif_me_menos_mei,
    )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): a ampliação para "
            f"{format_brl(limite_integral)} prevista na LC nº 238/2026 depende de previsão na "
            "LOA federal (art. 3º da LC 238 / LRF)."
        )

    if status == "excesso_ate_20_porcento":
        alertas.append(
            f"Excesso de até 20% ({format_brl(excedente)} acima de {format_brl(limite_prop)}): "
            f"DAS complementar estimado em {format_brl(das_excesso)} (Manual DASN-SIMEI 4.7.1)."
        )
    elif status == "desenquadramento_retroativo":
        alertas.append(
            f"ALERTA CRÍTICO: faturamento acima de 120% do teto ({format_brl(limite_tol20)}) gera "
            "desenquadramento retroativo ao início do ano (ou à data de abertura), recalculando "
            f"todo o período no Simples Nacional (estimativa base de DAS Simples: "
            f"{format_brl(est_retro)}, sem contar juros SELIC/INSS pró-labore)."
        )

    if transicao_cgsn_198 == "permanece_mei_2027_automatico":
        alertas.append(
            "Regra de transição 2026->2027 (Res. CGSN nº 198/2026, art. 144-G, I): com o novo "
            "teto de R$ 110.000,00 em 2027, quem excedeu em até 20% em 2026 paga o DAS do excesso "
            "e PERMANECE automaticamente no MEI em 2027."
        )
    elif transicao_cgsn_198 == "desenquadra_2026_pode_reoptar_jan_2027":
        alertas.append(
            "Regra de transição 2026->2027 (Res. CGSN nº 198/2026, art. 144-G, II): acima de "
            "R$ 97.200,00 em 2026 há desenquadramento retroativo em 2026, mas quem ficou até "
            "R$ 110.000,00 pode solicitar nova opção pelo SIMEI em janeiro de 2027."
        )

    if trava_80_violada:
        alertas.append(
            "ARMADILHA DOS 80% DE COMPRAS (Res. CGSN nº 140/2018, art. 105, III): as compras de "
            f"mercadorias ({format_brl(compras)}) ultrapassaram 80% do faturamento no ano "
            "(exceção apenas no ano de abertura), gerando desenquadramento obrigatório do MEI!"
        )

    if fat_proj > limite_prop and status == "regular":
        alertas.append(
            f"Ritmo mensal atual ({format_brl(ritmo_mensal)}/mês) projeta "
            f"{format_brl(fat_proj)} no ano e tende a atingir 100% do teto no mês "
            f"{mes_100 or 12}."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Comunicação obrigatória de desenquadramento do SIMEI (quando aplicável)",
            prazo_quantidade=1,
            unidade="meses",
            base_legal=(
                "Resolução CGSN nº 140/2018, art. 115, § 2º (último dia útil do mês seguinte)"
            ),
        ),
        StatutoryDeadline(
            descricao="Entrega anual da DASN-SIMEI do exercício anterior (até 31 de maio)",
            prazo_quantidade=5,
            unidade="meses",
            base_legal="Resolução CGSN nº 140/2018, art. 109",
        ),
        StatutoryDeadline(
            descricao=(
                "Janela de opção/reingresso anual no SIMEI (até o último dia útil de janeiro)"
            ),
            prazo_quantidade=31,
            unidade="dias_corridos",
            base_legal="LC nº 123/2006, art. 18-A, § 1º; Res. CGSN nº 140/2018, arts. 102 e 144-G",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal do Simples Nacional — SIMEI",
            acao=(
                "Acompanhar mensalmente o Relatório Mensal de Receitas Brutas, NF-es emitidas e "
                "entradas de mercadorias (para não infringir o teto de 80% de compras)."
            ),
            documentos_sugeridos=[
                "Relatório Mensal de Receitas Brutas",
                "Notas Fiscais emitidas e de entrada",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=2,
            canal="DASN-SIMEI / Comunicação SIMEI",
            acao=(
                "Caso exceda até 20%, declarar na DASN-SIMEI e quitar o DAS de excesso no "
                "vencimento de janeiro; acima de 20%, providenciar apuração no PGDAS-D como ME."
            ),
            documentos_sugeridos=[
                "Conta gov.br Prata/Ouro",
                "Apuração mensal PGDAS-D se desenquadrado",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/Servicos/Grupo.aspx?grp=t&area=2",
        ),
    ]

    return DesenquadramentoResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        categoria=inp.categoria,
        limite_anual_integral=limite_integral,
        limite_proporcional_ano=limite_prop,
        limite_tolerancia_20=limite_tol20,
        faturamento_acumulado_ano=fat,
        ritmo_mensal_atual=ritmo_mensal,
        faturamento_projetado_ano=fat_proj,
        percentual_limite_atingido=perc_limite,
        excedente_sobre_limite=excedente,
        mes_previsto_estouro_100=mes_100,
        mes_previsto_estouro_120=mes_120,
        das_mensal_mei=das_mensal,
        das_anual_mei=das_anual,
        das_excesso_estimado=das_excesso,
        estimativa_simples_retroativo=est_retro,
        status=status,
        transicao_cgsn_198=transicao_cgsn_198,
        percentual_compras_sobre_receita=perc_compras,
        trava_80_compras_violada=trava_80_violada,
        comparativo_mei_vs_me=comparativo,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="Lei Complementar nº 238/2026",
                dispositivo="Arts. 1º, 2º, 3º e 10",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
                resumo=(
                    "Fixa teto do MEI em R$ 110 mil (2027) e R$ 140 mil (2028+), "
                    "condicionado à LOA."
                ),
            ),
            LegalCitation(
                norma="Resolução CGSN nº 140/2018 (redação Res. CGSN nº 198/2026)",
                dispositivo="Arts. 100, 105 (III), 115 e 144-G",
                url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
                resumo=(
                    "Regra dos 80% de compras, efeitos do excesso de até/acima de 20% e "
                    "transição 2026->2027."
                ),
            ),
            LegalCitation(
                norma="Manual da DASN-SIMEI (RFB, set/2024)",
                dispositivo="Item 4.7.1",
                url_oficial=(
                    "https://www8.receita.fazenda.gov.br/simplesnacional/"
                    "arquivos/manual/manual_dasn-simei.pdf"
                ),
                resumo=(
                    "Alíquotas exatas do DAS de excesso (1,66%, 3,02%, 4,61% e tabela "
                    "Caminhoneiro)."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["compute_mei_monthly_das", "evaluate_desenquadramento_mei"]
