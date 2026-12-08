"""Ferramenta 8: Otimizador de Fator R & Pró-Labore para ME (Anexo V -> Anexo III)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, CENTAVOS, ZERO, format_brl, quantize_brl
from mei_br.models import CenarioFatorR, FatorRInput, FatorRResult
from mei_br.params import IrpfParams, SimplesFaixa, StatutoryParams


@dataclass(frozen=True)
class MonthlyIrrfOutcome:
    modelo: Literal["simplificado", "legal"]
    deducao_aplicada: Decimal
    base_calculo: Decimal
    imposto_tabela: Decimal
    reducao_15270: Decimal
    irrf_devido: Decimal


def _ceil_mul_rate(valor: Decimal, rate: Decimal) -> Decimal:
    exact = valor * rate
    raw = quantize_brl(exact)
    return quantize_brl(raw + CENTAVOS) if raw < exact else raw


def _select_anexo_bracket(
    rbt12: Decimal,
    anexo: Literal["anexo_3", "anexo_5"],
    params: StatutoryParams,
) -> SimplesFaixa:
    sn = params.simples_nacional
    brackets = sn.anexo_3_faixas if anexo == "anexo_3" else sn.anexo_5_faixas
    for faixa in brackets:
        if rbt12 <= faixa.limite:
            return faixa
    return brackets[-1]


def compute_monthly_irrf(
    rendimento_bruto: Decimal,
    inss_retido: Decimal,
    dependentes: int,
    irpf_cfg: IrpfParams,
) -> MonthlyIrrfOutcome:
    """Apura o IRRF mensal comparando desconto simplificado vs. deduções legais + Lei 15.270."""
    bruto = quantize_brl(rendimento_bruto)
    if bruto <= ZERO:
        return MonthlyIrrfOutcome(
            modelo="simplificado",
            deducao_aplicada=ZERO,
            base_calculo=ZERO,
            imposto_tabela=ZERO,
            reducao_15270=ZERO,
            irrf_devido=ZERO,
        )

    deducao_deps = quantize_brl(Decimal(dependentes) * irpf_cfg.deducao_mensal_dependente)
    deducao_legal = quantize_brl(quantize_brl(inss_retido) + deducao_deps)
    deducao_simp = irpf_cfg.desconto_simplificado_mensal

    if deducao_simp >= deducao_legal:
        modelo: Literal["simplificado", "legal"] = "simplificado"
        deducao_aplicada = deducao_simp
    else:
        modelo = "legal"
        deducao_aplicada = deducao_legal

    base = max(ZERO, bruto - deducao_aplicada)

    selected_faixa = irpf_cfg.faixas_mensais[-1]
    for faixa in irpf_cfg.faixas_mensais:
        if base <= faixa.limite:
            selected_faixa = faixa
            break

    imposto_tabela = max(
        ZERO, quantize_brl(base * selected_faixa.aliquota) - selected_faixa.deducao
    )

    if bruto <= irpf_cfg.reducao_mensal_isencao_limite:
        reducao = min(imposto_tabela, irpf_cfg.reducao_mensal_isencao_max)
    elif bruto <= irpf_cfg.reducao_mensal_transicao_limite:
        fator_red = irpf_cfg.reducao_mensal_transicao_constante - quantize_brl(
            bruto * irpf_cfg.reducao_mensal_transicao_fator
        )
        reducao = max(ZERO, min(imposto_tabela, fator_red))
    else:
        reducao = ZERO

    irrf_devido = max(ZERO, imposto_tabela - reducao)
    return MonthlyIrrfOutcome(
        modelo=modelo,
        deducao_aplicada=deducao_aplicada,
        base_calculo=base,
        imposto_tabela=imposto_tabela,
        reducao_15270=reducao,
        irrf_devido=irrf_devido,
    )


def _build_cenario(
    anexo: Literal["anexo_3", "anexo_5"],
    fat_m: Decimal,
    rbt12: Decimal,
    folha_emp_m: Decimal,
    pro_labore_m: Decimal,
    dependentes: int,
    params: StatutoryParams,
) -> CenarioFatorR:
    sn = params.simples_nacional
    irpf_cfg = params.irpf
    teto_inss = params.inss.teto_mensal

    faixa_sn = _select_anexo_bracket(rbt12, anexo, params)
    das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa_sn.aliquota) - faixa_sn.deducao)
    aliq_nominal_pct = quantize_brl(faixa_sn.aliquota * CEM)
    aliq_efetiva_simples_pct = quantize_brl((das_anual_rbt12 * CEM) / rbt12)
    das_mensal = quantize_brl((fat_m * das_anual_rbt12) / rbt12)

    folha_total_m = quantize_brl(folha_emp_m + pro_labore_m)
    base_inss = min(pro_labore_m, teto_inss)
    inss_m = quantize_brl(base_inss * sn.inss_pro_labore_aliquota)

    irrf = compute_monthly_irrf(pro_labore_m, inss_m, dependentes, irpf_cfg)
    carga_mensal = quantize_brl(das_mensal + inss_m + irrf.irrf_devido)
    carga_anual = quantize_brl(carga_mensal * Decimal("12"))
    aliq_carga_total_pct = quantize_brl((carga_mensal * CEM) / fat_m)
    liquido_socio = quantize_brl(fat_m - folha_emp_m - carga_mensal)

    return CenarioFatorR(
        anexo=anexo,
        aliquota_nominal_pct=aliq_nominal_pct,
        parcela_deduzir_simples=faixa_sn.deducao,
        aliquota_efetiva_simples_pct=aliq_efetiva_simples_pct,
        das_mensal=das_mensal,
        pro_labore_mensal=pro_labore_m,
        folha_total_mensal=folha_total_m,
        inss_pro_labore_mensal=inss_m,
        modelo_irrf=irrf.modelo,
        imposto_irrf_tabela_mensal=irrf.imposto_tabela,
        reducao_irrf_lei_15270=irrf.reducao_15270,
        irrf_mensal=irrf.irrf_devido,
        carga_tributaria_total_mensal=carga_mensal,
        carga_tributaria_total_anual=carga_anual,
        aliquota_carga_total_efetiva_pct=aliq_carga_total_pct,
        liquido_disponivel_socio_mensal=liquido_socio,
    )


def evaluate_fator_r_me(inp: FatorRInput, params: StatutoryParams) -> FatorRResult:
    """Calcula pró-labore mínimo para atingir Fator R >= 28% e compara Anexo V vs. Anexo III."""
    sn = params.simples_nacional
    sm = params.salario_minimo.valor
    teto_inss = params.inss.teto_mensal

    fat_m = quantize_brl(inp.faturamento_mensal)
    rbt12 = (
        quantize_brl(inp.rbt12_atual)
        if inp.rbt12_atual is not None
        else quantize_brl(fat_m * Decimal("12"))
    )
    folha_emp_m = quantize_brl(inp.folha_empregados_mensal)
    pro_labore_base_m = (
        quantize_brl(inp.pro_labore_atual_mensal) if inp.pro_labore_atual_mensal is not None else sm
    )
    fs12_atual = (
        quantize_brl(inp.folha_12m_atual)
        if inp.folha_12m_atual is not None
        else quantize_brl((folha_emp_m + pro_labore_base_m) * Decimal("12"))
    )

    folha_12m_minima_28 = _ceil_mul_rate(rbt12, sn.fator_r_minimo)
    gap_folha_12m = max(ZERO, quantize_brl(folha_12m_minima_28 - fs12_atual))
    fator_r_atual_pct = quantize_brl((fs12_atual * CEM) / rbt12)
    ja_atinge_fator_r = fs12_atual >= (rbt12 * sn.fator_r_minimo)

    folha_mensal_alvo_28 = _ceil_mul_rate(fat_m, sn.fator_r_minimo)
    pro_labore_otimo_m = max(sm, quantize_brl(folha_mensal_alvo_28 - folha_emp_m))

    cen_v = _build_cenario(
        "anexo_5",
        fat_m,
        rbt12,
        folha_emp_m,
        pro_labore_base_m,
        inp.dependentes_irpf,
        params,
    )
    cen_iii = _build_cenario(
        "anexo_3",
        fat_m,
        rbt12,
        folha_emp_m,
        pro_labore_otimo_m,
        inp.dependentes_irpf,
        params,
    )

    dif_iii_menos_v = quantize_brl(
        cen_iii.carga_tributaria_total_mensal - cen_v.carga_tributaria_total_mensal
    )
    fator_r_compensa = cen_iii.carga_tributaria_total_mensal < cen_v.carga_tributaria_total_mensal
    anexo_recomendado: Literal["anexo_3", "anexo_5"] = "anexo_3" if fator_r_compensa else "anexo_5"
    economia_mensal = max(ZERO, quantize_brl(-dif_iii_menos_v))
    economia_anual = quantize_brl(economia_mensal * Decimal("12"))

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): salário mínimo de referência em "
            f"{format_brl(sm)}."
        )
    if rbt12 > sn.teto_anual_simples:
        alertas.append(
            f"ATENÇÃO (TETO DO SIMPLES NACIONAL): a RBT12 informada ({format_brl(rbt12)}) "
            f"ultrapassa o teto legal de {format_brl(sn.teto_anual_simples)}, gerando "
            "exclusão do Simples Nacional."
        )
    elif rbt12 > sn.sublimite_iss_icms:
        alertas.append(
            f"SUBLIMITE ESTADUAL/MUNICIPAL: a RBT12 ({format_brl(rbt12)}) supera o sublimite "
            f"de {format_brl(sn.sublimite_iss_icms)}; o ISS passa a ser recolhido por fora "
            "do DAS diretamente na prefeitura."
        )
    if gap_folha_12m > ZERO:
        alertas.append(
            f"Gap na janela móvel (FS12): sua folha dos últimos 12 meses "
            f"({format_brl(fs12_atual)}) está {format_brl(gap_folha_12m)} abaixo do piso de "
            f"28% ({format_brl(folha_12m_minima_28)}). Ajuste o pró-labore nos próximos meses "
            "para garantir o Anexo III no PGDAS-D."
        )
    if pro_labore_otimo_m > teto_inss:
        alertas.append(
            f"Teto do INSS aplicado: o pró-labore ótimo ({format_brl(pro_labore_otimo_m)}) "
            f"supera o teto previdenciário vigente ({format_brl(teto_inss)}), limitando o "
            f"INSS individual de 11% a {format_brl(cen_iii.inss_pro_labore_mensal)}/mês."
        )
    if cen_iii.reducao_irrf_lei_15270 > ZERO:
        if cen_iii.irrf_mensal == ZERO:
            alertas.append(
                "Benefício da Lei nº 15.270/2025 no pró-labore: com a redução mensal para "
                f"rendimentos até R$ 5.000,00, o IRRF sobre o pró-labore ótimo de "
                f"{format_brl(pro_labore_otimo_m)} ZEROU (economia adicional de "
                f"{format_brl(cen_iii.reducao_irrf_lei_15270)}/mês), turbinando a migração "
                "para o Anexo III."
            )
        else:
            alertas.append(
                "Redutor da Lei nº 15.270/2025 aplicado (faixa de transição): abatimento de "
                f"{format_brl(cen_iii.reducao_irrf_lei_15270)}/mês no IRRF sobre o pró-labore "
                "ótimo."
            )
    if not fator_r_compensa:
        alertas.append(
            f"FATOR R NÃO REDUZ A CARGA NESTA FAIXA: elevar o pró-labore de "
            f"{format_brl(cen_v.pro_labore_mensal)} para "
            f"{format_brl(cen_iii.pro_labore_mensal)} não gerou ganho líquido frente ao "
            f"Anexo V (diferença de {format_brl(dif_iii_menos_v)}/mês em INSS/IRRF vs. DAS)."
        )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Fechamento da folha/pró-labore no eSocial e vencimento do DARF DCTFWeb "
                "(INSS 11% + IRRF)"
            ),
            prazo_quantidade=15,
            unidade="dias_corridos",
            base_legal="Lei nº 8.212/1991, art. 30 e Lei nº 11.196/2005 (até o dia 15/20)",
        ),
        StatutoryDeadline(
            descricao="Transmissão mensal do PGDAS-D e vencimento do DAS do Simples Nacional",
            prazo_quantidade=20,
            unidade="dias_corridos",
            base_legal="Resolução CGSN nº 140/2018, art. 40 (até o dia 20 do mês seguinte)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="PGDAS-D / Portal do Simples Nacional",
            acao=(
                f"Informar a folha de salários + pró-labore acumulada dos últimos 12 meses "
                f"(FS12 >= {format_brl(folha_12m_minima_28)}) para que o sistema aplique a "
                "tributação pelo Anexo III na competência."
            ),
            documentos_sugeridos=[
                "RBT12 dos 12 meses anteriores",
                "Recibos de pró-labore e extratos de folha/FGTS (últimos 12 meses)",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=2,
            canal="eSocial Web / DCTFWeb / Portal e-CAC",
            acao=(
                f"Emitir recibo de pró-labore no valor sugerido de "
                f"{format_brl(pro_labore_otimo_m)}, fechar a folha no eSocial e recolher o "
                "DARF previdenciário unificado (e eventual IRRF) via DCTFWeb."
            ),
            documentos_sugeridos=[
                "Evento S-1200 / S-1210 no eSocial",
                "Guia DARF gerada na DCTFWeb",
            ],
            url_oficial="https://www.gov.br/esocial/pt-br",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC nº 123/2006 e Resolução CGSN nº 140/2018",
            dispositivo="Art. 13 (VI), art. 18 (§§ 1º-A, 5º-J e 24) e Anexos III e V",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Define o Fator R >= 28% (FS12/RBT12) para migrar serviços do Anexo V para o "
                "Anexo III com CPP inclusa no DAS."
            ),
        ),
        LegalCitation(
            norma="Lei nº 15.270/2025 e Lei nº 15.191/2025",
            dispositivo="Tabela progressiva mensal de IRRF e redução até R$ 5.000 / R$ 7.350",
            url_oficial=(
                "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026"
            ),
            resumo=(
                "Zera o IRRF mensal para rendimentos até R$ 5.000,00 e reduz na faixa até "
                "R$ 7.350,00, diminuindo o custo tributário do pró-labore."
            ),
        ),
        LegalCitation(
            norma="Portaria Interministerial MPS/MF nº 13/2026 & Cosit nº 120/2016",
            dispositivo="Teto previdenciário R$ 8.475,55 e incidência de 11% sobre pró-labore",
            url_oficial="https://www.gov.br/inss/pt-br",
            resumo=(
                "Limita o INSS retido (11%) do sócio-administrador no Simples Nacional ao teto "
                "do RGPS e exige pró-labore ao sócio que trabalha na empresa."
            ),
        ),
    ]

    return FatorRResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        faturamento_mensal=fat_m,
        rbt12_utilizada=rbt12,
        folha_12m_atual=fs12_atual,
        folha_12m_minima_28=folha_12m_minima_28,
        gap_folha_12m=gap_folha_12m,
        fator_r_atual_pct=fator_r_atual_pct,
        ja_atinge_fator_r_atual=ja_atinge_fator_r,
        folha_mensal_alvo_28=folha_mensal_alvo_28,
        folha_empregados_mensal=folha_emp_m,
        pro_labore_otimo_mensal=pro_labore_otimo_m,
        cenario_anexo_v=cen_v,
        cenario_anexo_iii_otimo=cen_iii,
        anexo_recomendado=anexo_recomendado,
        fator_r_compensa=fator_r_compensa,
        economia_mensal_fator_r=economia_mensal,
        economia_anual_fator_r=economia_anual,
        diferenca_carga_mensal_iii_menos_v=dif_iii_menos_v,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["MonthlyIrrfOutcome", "compute_monthly_irrf", "evaluate_fator_r_me"]
