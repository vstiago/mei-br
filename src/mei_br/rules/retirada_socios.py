"""Ferramenta 19: Planejador de Retirada de Socios ME & Decisor EI vs. SLU vs. LTDA."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesTodos,
    ComparativoNaturezaJuridica,
    NaturezaJuridicaMe,
    PeriodicidadeDistribuicao,
    ResumoSocioRetirada,
    RetiradaSociosMeInput,
    RetiradaSociosMeResult,
)
from mei_br.params import StatutoryParams
from mei_br.rules.fator_r import _ceil_mul_rate, compute_monthly_irrf
from mei_br.rules.segregacao_pgdas import _select_simples_bracket_all

_CADENCE_MAP: dict[PeriodicidadeDistribuicao, tuple[int, int, str]] = {
    "mensal": (1, 12, "Mensal (12x/ano)"),
    "trimestral": (3, 4, "Trimestral (4x/ano)"),
    "semestral": (6, 2, "Semestral (2x/ano)"),
    "anual_unica": (12, 1, "Parcela unica anual (1x/ano)"),
}

_ANEXO_LABELS: dict[AnexoSimplesTodos, str] = {
    "anexo_1": "Anexo I",
    "anexo_2": "Anexo II",
    "anexo_3": "Anexo III",
    "anexo_4": "Anexo IV",
    "anexo_5": "Anexo V",
}


def _compute_quotas_bp(n: int, principal_pct: Decimal | None) -> list[int]:
    if n == 1:
        return [10000]
    if principal_pct is not None and principal_pct < CEM:
        raw_bp = int(quantize_brl(principal_pct) * CEM)
        p1_bp = min(10000 - (n - 1), max(1, raw_bp))
        rest = 10000 - p1_bp
        q = rest // (n - 1)
        rem = rest - q * (n - 1)
        return [p1_bp, q + rem] + [q] * (n - 2)
    q = 10000 // n
    rem = 10000 - q * n
    return [q + rem] + [q] * (n - 1)


def _select_anexo(
    atividade: str,
    fator_r_atingido: bool,
) -> AnexoSimplesTodos:
    if atividade == "comercio":
        return "anexo_1"
    if atividade == "industria":
        return "anexo_2"
    if atividade in ("servicos_anexo_3", "transporte_passageiros"):
        return "anexo_3"
    if atividade == "servicos_anexo_4":
        return "anexo_4"
    return "anexo_3" if fator_r_atingido else "anexo_5"


def evaluate_retirada_socios_me(
    inp: RetiradaSociosMeInput,
    params: StatutoryParams,
) -> RetiradaSociosMeResult:
    """Planeja pro-labore, lucros isentos, trava R$ 50k/mes e tipo societario EI/SLU/LTDA."""
    sn = params.simples_nacional
    irpf_cfg = params.irpf
    div_cfg = params.dividendos_me
    sm_val = params.salario_minimo.valor

    fat_m = quantize_brl(inp.faturamento_mensal)
    rbt12 = (
        quantize_brl(inp.rbt12_atual)
        if inp.rbt12_atual is not None
        else quantize_brl(fat_m * Decimal("12"))
    )
    desp_m = quantize_brl(inp.despesas_operacionais_mensais)
    folha_emp_m = quantize_brl(inp.folha_mensal_empregados)
    n_socios = inp.quantidade_socios

    min_pl_sm = quantize_brl(sm_val * Decimal(n_socios))
    fator_r_aplicavel = inp.atividade == "servicos_anexo_5_fator_r"
    if fator_r_aplicavel:
        folha_alvo_28 = _ceil_mul_rate(fat_m, sn.fator_r_minimo)
        gap_folha = max(ZERO, quantize_brl(folha_alvo_28 - folha_emp_m))
        pro_labore_rec = max(min_pl_sm, gap_folha)
    else:
        pro_labore_rec = min_pl_sm

    pro_labore_total = (
        quantize_brl(inp.pro_labore_total_mensal)
        if inp.pro_labore_total_mensal is not None
        else pro_labore_rec
    )
    folha_total = quantize_brl(folha_emp_m + pro_labore_total)
    fator_r_atingido = folha_total >= (fat_m * sn.fator_r_minimo)
    anexo_aplicado = _select_anexo(inp.atividade, fator_r_atingido)

    faixa_num, faixa = _select_simples_bracket_all(rbt12, anexo_aplicado, params)
    das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa.aliquota) - faixa.deducao)
    das_mensal = quantize_brl((fat_m * das_anual_rbt12) / rbt12)

    cpp_anexo4_m = (
        quantize_brl(folha_total * sn.anexo_4_cpp_patronal_fora_das)
        if anexo_aplicado == "anexo_4"
        else ZERO
    )

    lucro_contabil_m = max(
        ZERO,
        quantize_brl(fat_m - desp_m - folha_emp_m - pro_labore_total - das_mensal - cpp_anexo4_m),
    )

    if inp.atividade in ("comercio", "industria"):
        pres_rate = irpf_cfg.presuncao_comercio_industria_carga
    elif inp.atividade == "transporte_passageiros":
        pres_rate = irpf_cfg.presuncao_transporte_passageiros
    else:
        pres_rate = irpf_cfg.presuncao_servicos

    teto_sem_contab = quantize_brl(fat_m * pres_rate)
    isento_sem_contab_total = min(lucro_contabil_m, teto_sem_contab)
    trib_sem_contab_total = max(ZERO, quantize_brl(lucro_contabil_m - isento_sem_contab_total))

    if inp.possui_escrituracao_contabil:
        isento_total = lucro_contabil_m
        trib_total = ZERO
    else:
        isento_total = isento_sem_contab_total
        trib_total = trib_sem_contab_total

    quotas_bp = _compute_quotas_bp(n_socios, inp.participacao_socio_principal_pct)
    meses_evento, eventos_ano, label_cadence = _CADENCE_MAP[inp.periodicidade_distribuicao]

    socios: list[ResumoSocioRetirada] = []
    econ_escrit_anual = ZERO
    irrf_div_total_esc = ZERO
    irrf_div_total_otimo = ZERO
    econ_cal_total = ZERO
    qualquer_trava_50k = False
    qualquer_irpfm_600k = False

    for idx, bp in enumerate(quotas_bp, start=1):
        bp_dec = Decimal(bp)
        part_pct = quantize_brl(bp_dec / CEM)
        pl_m = quantize_brl((pro_labore_total * bp_dec) / Decimal("10000"))
        base_inss = min(pl_m, params.inss.teto_mensal)
        inss_m = quantize_brl(base_inss * sn.inss_pro_labore_aliquota)
        lucro_isento_m = quantize_brl((isento_total * bp_dec) / Decimal("10000"))
        lucro_trib_m = quantize_brl((trib_total * bp_dec) / Decimal("10000"))

        deps = inp.dependentes_socio_principal if idx == 1 else 0
        irrf_pl_m = compute_monthly_irrf(
            quantize_brl(pl_m + lucro_trib_m), inss_m, deps, irpf_cfg
        ).irrf_devido

        irrf_com_c = compute_monthly_irrf(pl_m, inss_m, deps, irpf_cfg).irrf_devido
        trib_sem_c_m = quantize_brl((trib_sem_contab_total * bp_dec) / Decimal("10000"))
        irrf_sem_c = compute_monthly_irrf(
            quantize_brl(pl_m + trib_sem_c_m), inss_m, deps, irpf_cfg
        ).irrf_devido
        econ_escrit_anual = quantize_brl(
            econ_escrit_anual
            + max(ZERO, quantize_brl(irrf_sem_c - irrf_pl_zero_check(irrf_com_c))) * Decimal("12")
        )

        parcela_evento = quantize_brl(lucro_isento_m * Decimal(meses_evento))
        aciona_50k = parcela_evento > div_cfg.limite_mensal_isento_por_pj
        if aciona_50k:
            base_degrau = (
                parcela_evento
                if div_cfg.incide_sobre_total_efeito_degrau
                else quantize_brl(parcela_evento - div_cfg.limite_mensal_isento_por_pj)
            )
            irrf_div_esc_anual = quantize_brl(
                quantize_brl(base_degrau * div_cfg.irrf_aliquota_excesso) * Decimal(eventos_ano)
            )
        else:
            irrf_div_esc_anual = ZERO

        aciona_50k_mensal = lucro_isento_m > div_cfg.limite_mensal_isento_por_pj
        if aciona_50k_mensal:
            base_mensal_degrau = (
                lucro_isento_m
                if div_cfg.incide_sobre_total_efeito_degrau
                else quantize_brl(lucro_isento_m - div_cfg.limite_mensal_isento_por_pj)
            )
            irrf_div_otimo_anual = quantize_brl(
                quantize_brl(base_mensal_degrau * div_cfg.irrf_aliquota_excesso) * Decimal("12")
            )
        else:
            irrf_div_otimo_anual = ZERO

        econ_cal = max(ZERO, quantize_brl(irrf_div_esc_anual - irrf_div_otimo_anual))
        outras_pf = quantize_brl(inp.outras_rendas_pf_anuais_socio_principal) if idx == 1 else ZERO
        renda_total_a = quantize_brl(
            (pl_m + lucro_isento_m + lucro_trib_m) * Decimal("12") + outras_pf
        )
        aciona_irpfm = renda_total_a > div_cfg.irpfm_limite_anual_renda_total
        liquido_a = quantize_brl(
            (pl_m + lucro_isento_m + lucro_trib_m - inss_m - irrf_pl_m) * Decimal("12")
            - irrf_div_esc_anual
        )

        irrf_div_total_esc = quantize_brl(irrf_div_total_esc + irrf_div_esc_anual)
        irrf_div_total_otimo = quantize_brl(irrf_div_total_otimo + irrf_div_otimo_anual)
        econ_cal_total = quantize_brl(econ_cal_total + econ_cal)
        if aciona_50k:
            qualquer_trava_50k = True
        if aciona_irpfm:
            qualquer_irpfm_600k = True

        socios.append(
            ResumoSocioRetirada(
                indice_socio=idx,
                participacao_pct=part_pct,
                pro_labore_mensal=pl_m,
                inss_mensal=inss_m,
                irrf_pro_labore_mensal=irrf_pl_m,
                lucro_isento_mensal=lucro_isento_m,
                lucro_tributavel_sem_contab_mensal=lucro_trib_m,
                parcela_distribuicao_evento=parcela_evento,
                irrf_dividendos_anual_escolhida=irrf_div_esc_anual,
                irrf_dividendos_anual_otimo_mensal=irrf_div_otimo_anual,
                economia_anual_calendario=econ_cal,
                renda_total_anual_irpfm=renda_total_a,
                aciona_trava_50k_mes=aciona_50k,
                aciona_alerta_irpfm_600k=aciona_irpfm,
                liquido_anual_socio=liquido_a,
            )
        )

    nat_rec: NaturezaJuridicaMe = "slu" if n_socios == 1 else "ltda"
    matriz = [
        ComparativoNaturezaJuridica(
            codigo="ei",
            nome="Empresario Individual (EI)",
            elegivel=n_socios == 1,
            recomendada=False,
            protecao_patrimonial=(
                "Nenhuma (responsabilidade ilimitada: patrimonio pessoal responde por dividas)"
            ),
            capital_minimo_legal="Sem minimo legal",
            exige_socio=False,
            observacao_migracao_mei=(
                "Evite permanecer em EI por padrao ao desenquadrar do MEI: ha confusao patrimonial "
                "sem protecao ao patrimônio privado."
            ),
        ),
        ComparativoNaturezaJuridica(
            codigo="slu",
            nome="Sociedade Limitada Unipessoal (SLU)",
            elegivel=n_socios == 1,
            recomendada=n_socios == 1,
            protecao_patrimonial=(
                "Limitada ao capital social integralizado "
                "(Codigo Civil art. 1.052 paragrafos 1 e 2)"
            ),
            capital_minimo_legal="Sem minimo legal (dispensa 100 SM da extinta EIRELI)",
            exige_socio=False,
            observacao_migracao_mei=(
                "Opcao ideal para titular individual migrando do MEI via Redesim/Junta Comercial "
                "sem precisar de socio figurante."
            ),
        ),
        ComparativoNaturezaJuridica(
            codigo="ltda",
            nome="Sociedade Empresaria Limitada (LTDA)",
            elegivel=n_socios >= 2,
            recomendada=n_socios >= 2,
            protecao_patrimonial=(
                "Limitada ao capital social integralizado entre os socios (CC art. 1.052)"
            ),
            capital_minimo_legal="Sem minimo legal (cotas conforme contrato social)",
            exige_socio=True,
            observacao_migracao_mei=(
                "Obrigatoria quando houver 2 ou mais socios dividindo capital e retiradas."
            ),
        ),
    ]

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisoria ({params.meta.version}): faixas de IRPF, teto INSS e trava de "
            "dividendos (Lei 15.270/2025) seguem os parametros normativos provisorios."
        )
    if pro_labore_total < min_pl_sm:
        alertas.append(
            f"PRO-LABORE ABAIXO DE 1 SALARIO MINIMO/SOCIO ({format_brl(min_pl_sm)}): para socio "
            "administrador com retirada remunerada, a RFB (COSIT 120/2016) exige pro-labore "
            "minimo tributado ao INSS (11%) sob risco de descaracterizacao da isencao dos lucros."
        )
    if qualquer_trava_50k:
        alertas.append(
            f"ARMADILHA DA TRAVA R$ 50 MIL/MES (LEI 15.270/2025): com periodicidade "
            f"'{label_cadence}', ao menos um socio recebe mais de "
            f"{format_brl(div_cfg.limite_mensal_isento_por_pj)} em um unico mes pela mesma PJ, "
            f"acionando IRRF de 10% sobre O TOTAL da parcela no mes "
            f"({format_brl(irrf_div_total_esc)}/ano). Distribuir mensalmente economiza "
            f"{format_brl(econ_cal_total)}/ano em IRRF na fonte!"
        )
    if qualquer_irpfm_600k:
        alertas.append(
            f"ALERTA IRPFM (> {format_brl(div_cfg.irpfm_limite_anual_renda_total)}/ano): a soma de "
            "pro-labore, lucros e outras rendas de ao menos um socio ultrapassa o piso anual do "
            "imposto minimo da Lei 15.270/2025 (apuracao na DIRPF, respeitado o limite global "
            "conjugado PJ+PF)."
        )
    if not inp.possui_escrituracao_contabil and trib_total > ZERO:
        alertas.append(
            f"SEM CONTABILIDADE FORMAL (LC 123 art. 14): apenas {format_brl(teto_sem_contab)}/mes "
            f"sai isento por presuncao; {format_brl(trib_total)}/mes torna-se tributavel no IRPF. "
            f"Manter DRE/Balanco economizaria {format_brl(econ_escrit_anual)}/ano em IRRF."
        )
    if inp.migrando_do_mei or n_socios == 1:
        alertas.append(
            "ARMADILHA NA MIGRACAO MEI -> ME: o portal muitas vezes transforma o CNPJ em EI "
            "(Empresario Individual) automaticamente. Para proteger bens pessoais, formalize a "
            "transformacao para SLU (Sociedade Limitada Unipessoal) na Junta Comercial/Redesim."
        )

    anexo_lbl = _ANEXO_LABELS[anexo_aplicado]
    escrit_flag = "Sim" if inp.possui_escrituracao_contabil else "Nao"
    minuta_lines = [
        "MINUTA PARA O CONTADOR - PLANEJAMENTO DE RETIRADAS ME & NATUREZA JURIDICA (ZERO-PII)",
        f"- Enquadramento Simples: {anexo_lbl} (Faixa {faixa_num}) | Fator R aplicavel: "
        f"{'Sim' if fator_r_aplicavel else 'Nao'} | Fator R >= 28%: "
        f"{'Sim' if fator_r_atingido else 'Nao'}",
        f"- Pro-labore total sugerido/aplicado: {format_brl(pro_labore_total)}/mes "
        f"(recomendado minimo: {format_brl(pro_labore_rec)}/mes) | Socios: {n_socios}",
        f"- DAS estimado: {format_brl(das_mensal)}/mes | Lucro contabil disponivel: "
        f"{format_brl(lucro_contabil_m)}/mes",
        f"- Escrituracao contabil (DRE/Balanco): {escrit_flag} "
        f"| Isento distribuido: {format_brl(isento_total)}/mes | Excedente tributavel: "
        f"{format_brl(trib_total)}/mes",
        f"- Calendario simulado: {label_cadence} | IRRF dividendos (> R$ 50k/mes): "
        f"{format_brl(irrf_div_total_esc)}/ano (mensal otimizado: "
        f"{format_brl(irrf_div_total_otimo)}/ano)",
        f"- Tipo societario recomendado: {nat_rec.upper()} (evitar EI por protecao patrimonial).",
    ]
    minuta = "\n".join(minuta_lines)

    prazos = [
        StatutoryDeadline(
            descricao="Recolhimento DARF IRRF 10% se ultrapassar R$ 50 mil/mes em lucros",
            prazo_quantidade=20,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="Lei nº 15.270/2025 (vencimento padrao ate o dia 20 do mes subsequente)",
        ),
        StatutoryDeadline(
            descricao="Fechamento de Balanco Patrimonial / DRE para isencao integral de lucros",
            prazo_quantidade=12,
            unidade="meses",
            data_limite=None,
            base_legal="LC nº 123/2006 art. 14 par. 2 e Codigo Civil art. 1.078",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Contabilidade / eSocial / DCTFWeb",
            acao=(
                "Transmitir pro-labore mensal via eSocial ate o dia 15 do mes seguinte para gerar "
                "INSS (11%) e compor a folha dos ultimos 12 meses (Fator R) sem falhas."
            ),
            documentos_sugeridos=[
                "Definicao mensal do pro-labore por socio conforme contrato social",
                "Extratos bancarios conciliados para escrituracao contabil mensal",
            ],
            url_oficial="https://www.gov.br/esocial/pt-br",
        ),
        ActionStep(
            ordem=2,
            canal="Redesim / Junta Comercial Estadual (.gov.br)",
            acao=(
                "Na migracao de MEI ou abertura de ME, selecionar Natureza Juridica SLU (1 socio) "
                "ou LTDA (2+ socios) para garantir separacao entre patrimonio pessoal e da PJ."
            ),
            documentos_sugeridos=[
                "Ato constitutivo de SLU ou Contrato Social LTDA via DBE Redesim",
            ],
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/redesim",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 123/2006",
            dispositivo=(
                "Art. 14 (distribuicao de lucros isenta ate presuncao ou total com contabilidade)"
            ),
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Limita isencao de lucros na ME ao percentual de presuncao menos impostos devidos, "
                "liberando 100% do lucro real apurado quando houver escrituracao contabil regular."
            ),
        ),
        LegalCitation(
            norma="Lei nº 15.270/2025",
            dispositivo="Reducao IRRF R$ 5 mil/mes e retencao de 10% em dividendos > R$ 50 mil/mes",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15270.htm",
            resumo=(
                "Tributa na fonte em 10% o total de lucros e dividendos pagos acima de "
                "R$ 50.000,00 no mesmo mes pela mesma PJ ao mesmo socio PF, alem do piso anual "
                "de IRPFM."
            ),
        ),
        LegalCitation(
            norma="Codigo Civil (Lei nº 10.406/2002) alterada pela Lei nº 13.874/2019",
            dispositivo="Art. 1.052 paragrafos 1 e 2 (Sociedade Limitada Unipessoal - SLU)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm",
            resumo=(
                "Permite constituir sociedade limitada com apenas 1 socio sem capital minimo, "
                "protegendo o patrimonio particular frente ao Empresario Individual (EI)."
            ),
        ),
    ]

    return RetiradaSociosMeResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        anexo_aplicado=anexo_aplicado,
        faixa_simples=faixa_num,
        fator_r_aplicavel=fator_r_aplicavel,
        fator_r_atingido=fator_r_atingido,
        pro_labore_minimo_recomendado_total_mensal=pro_labore_rec,
        pro_labore_aplicado_total_mensal=pro_labore_total,
        das_mensal=das_mensal,
        cpp_anexo4_fora_das_mensal=cpp_anexo4_m,
        lucro_contabil_mensal=lucro_contabil_m,
        teto_lucro_isento_sem_contab_mensal=teto_sem_contab,
        lucro_isento_total_mensal=isento_total,
        lucro_excedente_tributavel_mensal=trib_total,
        economia_anual_escrituracao_contabil=econ_escrit_anual,
        irrf_dividendos_anual_total_escolhida=irrf_div_total_esc,
        irrf_dividendos_anual_total_otimo_mensal=irrf_div_total_otimo,
        economia_anual_calendario_total=econ_cal_total,
        qualquer_socio_aciona_trava_50k=qualquer_trava_50k,
        qualquer_socio_aciona_irpfm_600k=qualquer_irpfm_600k,
        socios=socios,
        natureza_juridica_recomendada=nat_rec,
        matriz_natureza_juridica=matriz,
        minuta_contador=minuta,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


def irrf_pl_zero_check(val: Decimal) -> Decimal:
    """Mantem comparacao explicita em centavos quantizados."""
    return quantize_brl(val)


__all__ = ["evaluate_retirada_socios_me"]
