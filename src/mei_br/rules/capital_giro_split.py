"""Ferramenta 24: Simulador de Capital de Giro (Ciclo Financeiro) & Split Payment (LC 214/2025)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    CapitalGiroSplitInput,
    CapitalGiroSplitResult,
    ProjecaoMesSplit,
)
from mei_br.params import StatutoryParams

DIAS_MES = Decimal("30")
FLOAT_MEDIO_TRADICIONAL_DIAS = 35
URL_PORTAL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/"
URL_REFORMA_RFB = (
    "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/"
    "acoes-e-programas/reforma-tributaria"
)
URL_LC214 = "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm"


def _compute_split_components(
    fat_m: Decimal,
    cmv_m: Decimal,
    pct_pix: Decimal,
    pct_eletronico: Decimal,
    pmr_dias: int,
    pct_insumos_cred: Decimal,
    prazo_comp_dias: int,
    aliq_iva_pct: Decimal,
) -> tuple[Decimal, Decimal, Decimal, Decimal, Decimal, Decimal]:
    if aliq_iva_pct <= ZERO or pct_eletronico <= ZERO:
        return ZERO, ZERO, ZERO, ZERO, ZERO, ZERO

    fat_eletronico = quantize_brl((fat_m * pct_eletronico) / CEM)
    ibs_bruto = quantize_brl((fat_eletronico * aliq_iva_pct) / CEM)
    base_insumos = quantize_brl((cmv_m * pct_insumos_cred) / CEM)
    ibs_cred_raw = quantize_brl((base_insumos * aliq_iva_pct) / CEM)
    ibs_cred = min(ibs_bruto, ibs_cred_raw)
    ibs_liq = max(ZERO, quantize_brl(ibs_bruto - ibs_cred))

    ibs_liq_pix = quantize_brl((ibs_liq * pct_pix) / pct_eletronico)
    ibs_liq_prazo = quantize_brl(ibs_liq - ibs_liq_pix)
    dias_float_prazo = max(0, FLOAT_MEDIO_TRADICIONAL_DIAS - pmr_dias)
    perda_num = ibs_liq_pix * Decimal(FLOAT_MEDIO_TRADICIONAL_DIAS) + ibs_liq_prazo * Decimal(
        dias_float_prazo
    )
    perda_float = quantize_brl(perda_num / DIAS_MES)
    trava_cred = quantize_brl((ibs_cred * Decimal(prazo_comp_dias)) / DIAS_MES)
    impacto_ncg = quantize_brl(perda_float + trava_cred)
    return ibs_bruto, ibs_cred, ibs_liq, perda_float, trava_cred, impacto_ncg


def evaluate_capital_giro_split(
    inp: CapitalGiroSplitInput,
    params: StatutoryParams,
) -> CapitalGiroSplitResult:
    """Calcula ciclo operacional/financeiro, NCG classica e impacto de liquidez do Split Payment."""
    rt = params.reforma_tributaria

    fat_m = quantize_brl(inp.faturamento_mensal)
    margem_pct = quantize_brl(inp.margem_bruta_pct)
    desp_fixas = quantize_brl(inp.despesas_fixas_mensais)
    cmv_m = quantize_brl((fat_m * (CEM - margem_pct)) / CEM)

    pct_pix = quantize_brl(inp.pct_vendas_pix_avista)
    pct_cartao = quantize_brl(inp.pct_vendas_cartao_parcelado)
    pct_boleto = quantize_brl(inp.pct_vendas_boleto_prazo)
    pct_eletronico = quantize_brl(pct_pix + pct_cartao + pct_boleto)
    pct_dinheiro = quantize_brl(CEM - pct_eletronico)

    ciclo_operacional = inp.pme_dias + inp.pmr_dias
    ciclo_financeiro = inp.pme_dias + inp.pmr_dias - inp.pmp_dias

    contas_receber = quantize_brl((fat_m * Decimal(inp.pmr_dias)) / DIAS_MES)
    estoques = quantize_brl((cmv_m * Decimal(inp.pme_dias)) / DIAS_MES)
    fornecedores = quantize_brl((cmv_m * Decimal(inp.pmp_dias)) / DIAS_MES)
    ncg_antes = quantize_brl(contas_receber + estoques - fornecedores)

    if inp.aliquota_iva_personalizada_pct is not None:
        aliq_iva_fase_pct = quantize_brl(inp.aliquota_iva_personalizada_pct)
    elif inp.fase_reforma == "vigente_2027_2028":
        aliq_iva_fase_pct = quantize_brl(
            (rt.cbs_aliquota_referencia + rt.ibs_aliquota_referencia) * CEM
        )
    else:
        aliq_iva_fase_pct = quantize_brl(
            (rt.cbs_aliquota_plena_2033 + rt.ibs_aliquota_plena_2033) * CEM
        )

    (_, _, _, _, _, impacto_hibrido_ref) = _compute_split_components(
        fat_m=fat_m,
        cmv_m=cmv_m,
        pct_pix=pct_pix,
        pct_eletronico=pct_eletronico,
        pmr_dias=inp.pmr_dias,
        pct_insumos_cred=quantize_brl(inp.pct_insumos_com_credito),
        prazo_comp_dias=inp.prazo_compensacao_credito_dias,
        aliq_iva_pct=aliq_iva_fase_pct,
    )

    if inp.regime_tributario == "me_simples_hibrido":
        aliq_aplicada = aliq_iva_fase_pct
        (
            ibs_bruto,
            ibs_cred,
            ibs_liq,
            perda_float,
            trava_cred,
            impacto_ncg,
        ) = _compute_split_components(
            fat_m=fat_m,
            cmv_m=cmv_m,
            pct_pix=pct_pix,
            pct_eletronico=pct_eletronico,
            pmr_dias=inp.pmr_dias,
            pct_insumos_cred=quantize_brl(inp.pct_insumos_com_credito),
            prazo_comp_dias=inp.prazo_compensacao_credito_dias,
            aliq_iva_pct=aliq_aplicada,
        )
        das_cheio = quantize_brl((fat_m * quantize_brl(inp.aliquota_das_atual_pct)) / CEM)
        frac_sub = Decimal("0.16") if inp.fase_reforma == "vigente_2027_2028" else Decimal("0.50")
        das_residual = quantize_brl(das_cheio * (Decimal("1.00") - frac_sub))
        tributo_total = quantize_brl(das_residual + ibs_liq)
    elif inp.regime_tributario == "me_simples_unificado":
        aliq_aplicada = ZERO
        ibs_bruto = ZERO
        ibs_cred = ZERO
        ibs_liq = ZERO
        perda_float = ZERO
        trava_cred = ZERO
        impacto_ncg = ZERO
        tributo_total = quantize_brl((fat_m * quantize_brl(inp.aliquota_das_atual_pct)) / CEM)
    else:
        aliq_aplicada = ZERO
        ibs_bruto = ZERO
        ibs_cred = ZERO
        ibs_liq = ZERO
        perda_float = ZERO
        trava_cred = ZERO
        impacto_ncg = ZERO
        das_inss_mei = quantize_brl(params.salario_minimo.valor * params.mei.inss_aliquota_geral)
        tributo_total = quantize_brl(
            das_inss_mei + (params.mei.icms_fixo if inp.pme_dias > 0 else params.mei.iss_fixo)
        )

    ncg_apos = quantize_brl(ncg_antes + impacto_ncg)
    geracao_liq_mes = quantize_brl(fat_m - cmv_m - desp_fixas - tributo_total)
    caixa_init = quantize_brl(inp.caixa_atual_disponivel)

    cred_m1 = max(ZERO, quantize_brl(ibs_cred - trava_cred))
    pressao_m1 = impacto_ncg
    saldo_1 = quantize_brl(caixa_init + geracao_liq_mes - pressao_m1)
    saldo_2 = quantize_brl(saldo_1 + geracao_liq_mes)
    saldo_3 = quantize_brl(saldo_2 + geracao_liq_mes)

    projecao = [
        ProjecaoMesSplit(
            mes_numero=1,
            rotulo="Mes 1 (Virada Split)",
            retencao_split_mes=ibs_bruto,
            credito_fornecedor_compensado_mes=cred_m1,
            pressao_caixa_transicao_mes=pressao_m1,
            geracao_operacional_liquida_mes=geracao_liq_mes,
            saldo_caixa_final_mes=saldo_1,
        ),
        ProjecaoMesSplit(
            mes_numero=2,
            rotulo="Mes 2 (Estabilizacao)",
            retencao_split_mes=ibs_bruto,
            credito_fornecedor_compensado_mes=ibs_cred,
            pressao_caixa_transicao_mes=ZERO,
            geracao_operacional_liquida_mes=geracao_liq_mes,
            saldo_caixa_final_mes=saldo_2,
        ),
        ProjecaoMesSplit(
            mes_numero=3,
            rotulo="Mes 3 (Regime Continuo)",
            retencao_split_mes=ibs_bruto,
            credito_fornecedor_compensado_mes=ibs_cred,
            pressao_caixa_transicao_mes=ZERO,
            geracao_operacional_liquida_mes=geracao_liq_mes,
            saldo_caixa_final_mes=saldo_3,
        ),
    ]

    menor_saldo = min(saldo_1, saldo_2, saldo_3)
    reserva_min = quantize_brl(max(ZERO, ncg_apos) + desp_fixas)
    deficit_giro = max(ZERO, quantize_brl(reserva_min - caixa_init))
    possui_deficit = deficit_giro > ZERO or menor_saldo < ZERO
    sugerir_credito = possui_deficit
    valor_credito_sug = (
        max(deficit_giro, max(ZERO, quantize_brl(-menor_saldo))) if possui_deficit else ZERO
    )

    alertas: list[str] = []
    if ciclo_financeiro > 0:
        alertas.append(
            f"CICLO FINANCEIRO DE {ciclo_financeiro} DIAS: sua empresa financia clientes e "
            f"estoques por {ciclo_financeiro} dias antes de receber, exigindo NCG classica de "
            f"{format_brl(ncg_antes)}."
        )
    else:
        alertas.append(
            f"CICLO FINANCEIRO NEGATIVO ({ciclo_financeiro} dias): fornecedores financiam a "
            f"operacao antes do vencimento, gerando folga classica de {format_brl(ncg_antes)}."
        )

    if inp.regime_tributario == "me_simples_hibrido":
        alertas.append(
            f"IMPACTO SPLIT PAYMENT (LC 214/2025 arts. 31-35): a retencao automatica de "
            f"IBS/CBS na liquidacao eletronica ({pct_eletronico}%) reduz o float tributario "
            f"({format_brl(perda_float)}) e trava creditos por "
            f"{inp.prazo_compensacao_credito_dias}d "
            f"({format_brl(trava_cred)}), elevando a NCG em {format_brl(impacto_ncg)}."
        )
    else:
        alertas.append(
            "SEM RETENCAO DIRETA DE SPLIT NO REGIME ATUAL: no MEI e no Simples Unificado, a "
            f"guia continua no DAS mensal; caso migre para o regime hibrido nesta fase, o aperto "
            f"adicional de capital de giro estimado seria de {format_brl(impacto_hibrido_ref)}."
        )

    if geracao_liq_mes < ZERO:
        alertas.append(
            f"QUEIMA OPERACIONAL MENSAL: receita menos CMV, despesas fixas e tributos resulta "
            f"em {format_brl(geracao_liq_mes)}/mes. Revise precos e margem bruta na Ferramenta 5 "
            "ou Ferramenta 21."
        )

    if possui_deficit:
        alertas.append(
            f"DEFICIT / APERTO DE CAPITAL DE GIRO: falta {format_brl(valor_credito_sug)} entre "
            "caixa disponivel, transicao do Split e reserva recomendada. Avalie linhas oficiais "
            "(ProCred 360 / Pronampe) na Ferramenta 13."
        )

    if params.meta.provisional:
        alertas.append(
            f"Tabela {params.meta.version} [PROVISORIO]: aliquota de referencia IBS/CBS e "
            "cronograma de transicao seguem LC 214/2025 e aguardam regulamentacao operacional."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Prazo medio de recebimento das vendas (PMR)",
            prazo_quantidade=max(1, inp.pmr_dias),
            unidade="dias_corridos",
            data_limite=None,
            base_legal="Fluxo comercial (Pix, cartao parcelado e boleto)",
        ),
        StatutoryDeadline(
            descricao="Janela de compensacao / ressarcimento de creditos no Split Payment",
            prazo_quantidade=max(1, inp.prazo_compensacao_credito_dias),
            unidade="dias_corridos",
            data_limite=None,
            base_legal="LC no 214/2025 arts. 31-35 e 39 (Split Payment e ressarcimento)",
        ),
        StatutoryDeadline(
            descricao="Transicao integral do Split Payment e extincao gradual de ICMS/ISS",
            prazo_quantidade=6,
            unidade="anos",
            data_limite=None,
            base_legal="EC no 132/2023 e LC no 214/2025 (cronograma 2027-2033)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Gestao Financeira & Conciliacao Bancaria",
            acao=(
                f"Manter reserva minima de {format_brl(reserva_min)} em liquidez diaria e "
                "renegociar PMP com fornecedores ou antecipacao apenas abaixo do custo da "
                "Ferramenta 13."
            ),
            documentos_sugeridos=[
                "Demonstrativo de ciclo financeiro (PME, PMR e PMP)",
                "Relatorio de taxas de maquininha, Pix e boletos",
            ],
            url_oficial=URL_REFORMA_RFB,
        ),
        ActionStep(
            ordem=2,
            canal="PGDAS-D / Emissor Fiscal & Credito Oficial",
            acao=(
                "Exigir NFS-e/NF-e com destaque correto dos creditos de insumos de "
                "fornecedores e comparar ProCred 360 vs. Pronampe se houver deficit."
            ),
            documentos_sugeridos=[
                "XMLs de compras de fornecedores com direito a credito IBS/CBS",
                "Extrato de faturamento PGDAS-D (12 meses) para e-CAC / ProCred 360",
            ],
            url_oficial=URL_PORTAL_SIMPLES,
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC no 214/2025 arts. 31 a 35 e art. 47",
            dispositivo="Split Payment na liquidacao financeira de IBS e CBS",
            url_oficial=URL_LC214,
            resumo=(
                "Determina a segregacao e retencao automatica da parcela de IBS/CBS "
                "pelas instituicoes de pagamento (Pix, cartoes e boletos) no ato da liquidacao."
            ),
        ),
        LegalCitation(
            norma="EC no 132/2023 e Resolucao CGSN no 190/2026",
            dispositivo="Opcao hibrida semestral fora do DAS vs. Simples Unificado",
            url_oficial=URL_REFORMA_RFB,
            resumo=(
                "Regula a convivencia entre recolhimento unificado no DAS e apuracao "
                "regular de IBS/CBS sujeita a Split Payment e aproveitamento de creditos."
            ),
        ),
        LegalCitation(
            norma="Lei no 14.995/2024 e Lei no 13.999/2020",
            dispositivo="ProCred 360 (MEI/ME ate R$ 360 mil) e Pronampe",
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
            resumo=(
                "Linhas oficiais de credito com garantia publica e juros limitados para "
                "recomposicao de capital de giro quando o ciclo ou Split gera deficit."
            ),
        ),
    ]

    return CapitalGiroSplitResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        regime_tributario=inp.regime_tributario,
        fase_reforma=inp.fase_reforma,
        faturamento_mensal=fat_m,
        cmv_mensal=cmv_m,
        despesas_fixas_mensais=desp_fixas,
        pct_meios_eletronicos_split=pct_eletronico,
        pct_vendas_dinheiro_fora_split=pct_dinheiro,
        ciclo_operacional_dias=ciclo_operacional,
        ciclo_financeiro_dias=ciclo_financeiro,
        contas_a_receber_estimadas=contas_receber,
        estoques_estimados=estoques,
        fornecedores_a_pagar_estimados=fornecedores,
        ncg_antes_split=ncg_antes,
        aliquota_ibs_cbs_aplicada_pct=aliq_aplicada,
        ibs_cbs_bruto_retido_mensal=ibs_bruto,
        ibs_cbs_credito_fornecedores_mensal=ibs_cred,
        ibs_cbs_liquido_mensal=ibs_liq,
        tributo_mensal_total_estimado=tributo_total,
        perda_float_tributario_ncg=perda_float,
        trava_credito_fornecedores_ncg=trava_cred,
        impacto_split_na_ncg=impacto_ncg,
        ncg_apos_split=ncg_apos,
        impacto_split_se_hibrido_referencia=impacto_hibrido_ref,
        reserva_minima_recomendada=reserva_min,
        caixa_atual_disponivel=caixa_init,
        deficit_capital_giro=deficit_giro,
        menor_saldo_caixa_transicao=menor_saldo,
        possui_deficit_caixa=possui_deficit,
        sugerir_credito_oficial_tool13=sugerir_credito,
        valor_credito_sugerido_tool13=valor_credito_sug,
        projecao_transicao_3m=projecao,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_capital_giro_split"]
