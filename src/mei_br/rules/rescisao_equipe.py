"""Ferramenta 22: Rescisao (TRCT), Ferias, 13o & Custo de Equipe MEI e ME."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    CalendarioFeriasDecimoTerceiro,
    ComparativoRegimeEquipe,
    RegimeEmpregadorEquipe,
    RescisaoEquipeInput,
    RescisaoEquipeResult,
    ResumoTrctRescisao,
)
from mei_br.params import StatutoryParams
from mei_br.rules.segregacao_pgdas import _select_simples_bracket_all


def _fmt_pct_br(value: Decimal) -> str:
    return f"{quantize_brl(value)}".replace(".", ",") + "%"


def _inss_patronal_pct(
    regime: RegimeEmpregadorEquipe,
    rat_pct: Decimal,
    params: StatutoryParams,
) -> Decimal:
    if regime == "mei":
        return quantize_brl(params.mei.empregado_inss_patronal * CEM)
    if regime == "me_anexo_4":
        cpp_pct = quantize_brl(params.simples_nacional.anexo_4_cpp_patronal_fora_das * CEM)
        return quantize_brl(cpp_pct + quantize_brl(rat_pct))
    return ZERO


def evaluate_rescisao_equipe(
    inp: RescisaoEquipeInput,
    params: StatutoryParams,
) -> RescisaoEquipeResult:
    """Calcula TRCT completo, picos de caixa (Ferias/13o) e comparativo MEI x ME."""
    sal = quantize_brl(inp.salario_mensal_empregado)
    qtd = inp.quantidade_empregados_equipe
    rat_pct = quantize_brl(inp.aliquota_rat_anexo4_pct)
    fgts_rate = params.mei.empregado_fgts
    fgts_pct = quantize_brl(fgts_rate * CEM)
    inss_pct_ativo = _inss_patronal_pct(inp.regime_empregador, rat_pct, params)

    # Pilar A: TRCT Rescisao
    anos_completos = inp.meses_trabalhados_total // 12
    dias_aviso = min(90, 30 + 3 * anos_completos)

    if inp.tipo_desligamento == "sem_justa_causa" and inp.aviso_previo_indenizado:
        aviso_val = quantize_brl((sal * Decimal(dias_aviso)) / Decimal("30"))
    elif inp.tipo_desligamento == "acordo_484a" and inp.aviso_previo_indenizado:
        aviso_val = quantize_brl((sal * Decimal(dias_aviso)) / Decimal("60"))
    elif inp.tipo_desligamento == "rescisao_antecipada_experiencia_empregador":
        aviso_val = quantize_brl((sal * Decimal(inp.dias_restantes_experiencia)) / Decimal("60"))
    else:
        aviso_val = ZERO

    projeta_aviso = (
        inp.tipo_desligamento in ("sem_justa_causa", "acordo_484a") and inp.aviso_previo_indenizado
    )
    avos_proj = (dias_aviso + 15) // 30 if projeta_aviso else 0

    saldo_sal = quantize_brl((sal * Decimal(inp.dias_trabalhados_no_mes_rescisao)) / Decimal("30"))
    avos_13 = min(12, inp.meses_13_proporcional_ano + avos_proj)
    dec13_prop = quantize_brl((sal * Decimal(avos_13)) / Decimal("12"))

    fer_venc = sal if inp.possui_ferias_vencidas else ZERO
    terco_venc = quantize_brl(fer_venc / Decimal("3")) if inp.possui_ferias_vencidas else ZERO
    fer_venc_total = quantize_brl(fer_venc + terco_venc)

    avos_fer = min(12, inp.meses_ferias_proporcionais + avos_proj)
    fer_prop = quantize_brl((sal * Decimal(avos_fer)) / Decimal("12"))
    terco_prop = quantize_brl(fer_prop / Decimal("3"))
    fer_prop_total = quantize_brl(fer_prop + terco_prop)

    total_bruto_trct = quantize_brl(
        saldo_sal + aviso_val + dec13_prop + fer_venc_total + fer_prop_total
    )

    aviso_fgts = aviso_val if inp.tipo_desligamento in ("sem_justa_causa", "acordo_484a") else ZERO
    base_fgts_resc = quantize_brl(saldo_sal + dec13_prop + aviso_fgts)
    fgts_resc = quantize_brl(base_fgts_resc * fgts_rate)

    if inp.saldo_fgts_informado is not None:
        saldo_fgts_base = quantize_brl(inp.saldo_fgts_informado)
    else:
        fgts_m = quantize_brl(sal * fgts_rate)
        dep_13 = quantize_brl((fgts_m * Decimal(inp.meses_trabalhados_total)) / Decimal("12"))
        saldo_fgts_base = quantize_brl(fgts_m * Decimal(inp.meses_trabalhados_total) + dep_13)

    if inp.tipo_desligamento in (
        "sem_justa_causa",
        "rescisao_antecipada_experiencia_empregador",
    ):
        multa_pct = Decimal("40.00")
    elif inp.tipo_desligamento == "acordo_484a":
        multa_pct = Decimal("20.00")
    else:
        multa_pct = ZERO

    multa_fgts_val = quantize_brl(((saldo_fgts_base + fgts_resc) * multa_pct) / CEM)
    inss_pat_resc = quantize_brl(((saldo_sal + dec13_prop) * inss_pct_ativo) / CEM)
    desembolso_trct = quantize_brl(total_bruto_trct + fgts_resc + multa_fgts_val + inss_pat_resc)

    prov_13_acum = quantize_brl((sal * Decimal(inp.meses_13_proporcional_ano)) / Decimal("12"))
    meses_fer_acum = inp.meses_ferias_proporcionais + (12 if inp.possui_ferias_vencidas else 0)
    fer_acum_base = quantize_brl((sal * Decimal(meses_fer_acum)) / Decimal("12"))
    terco_acum_base = quantize_brl(fer_acum_base / Decimal("3"))
    prov_multa_acum = quantize_brl(saldo_fgts_base * params.mei.empregado_multa_fgts_rescisao)
    valor_prov = quantize_brl(prov_13_acum + fer_acum_base + terco_acum_base + prov_multa_acum)
    impacto_alem_prov = quantize_brl(desembolso_trct - valor_prov)

    trct = ResumoTrctRescisao(
        tipo_desligamento=inp.tipo_desligamento,
        dias_aviso_previo_legal=dias_aviso,
        avos_projecao_aviso=avos_proj,
        saldo_salario=saldo_sal,
        aviso_previo_valor=aviso_val,
        decimo_terceiro_proporcional=dec13_prop,
        ferias_vencidas_com_terco=fer_venc_total,
        ferias_proporcionais_com_terco=fer_prop_total,
        total_bruto_verbas_trct=total_bruto_trct,
        saldo_fgts_base_utilizado=saldo_fgts_base,
        fgts_sobre_verbas_rescisao=fgts_resc,
        multa_fgts_pct=multa_pct,
        multa_fgts_valor=multa_fgts_val,
        inss_patronal_rescisao=inss_pat_resc,
        desembolso_imediato_caixa_total=desembolso_trct,
        valor_provisionado_estimado=valor_prov,
        impacto_liquido_alem_provisao=impacto_alem_prov,
        prazo_pagamento_dias_corridos=10,
    )

    # Pilar B: Picos de Ferias e 13o Salario
    dias_abono = inp.dias_abono_pecuniario_ferias
    dias_gozo = 30 - dias_abono
    fer_gozo = quantize_brl((sal * Decimal(dias_gozo)) / Decimal("30"))
    terco_gozo = quantize_brl(fer_gozo / Decimal("3"))
    fer_gozo_total = quantize_brl(fer_gozo + terco_gozo)

    abono_v = quantize_brl((sal * Decimal(dias_abono)) / Decimal("30"))
    terco_abono = quantize_brl(abono_v / Decimal("3"))
    abono_total = quantize_brl(abono_v + terco_abono)

    enc_fer_pct = quantize_brl(inss_pct_ativo + fgts_pct)
    enc_fer_unit = quantize_brl((fer_gozo_total * enc_fer_pct) / CEM)
    desemb_fer_unit = quantize_brl(fer_gozo_total + abono_total + enc_fer_unit)
    desemb_fer_equipe = quantize_brl(desemb_fer_unit * Decimal(qtd))

    if inp.fracionamento_ferias_periodos == 1:
        regra_frac = (
            "Periodo unico de gozo integral (pagamento ate 2 dias antes do inicio - CLT art. 145)."
        )
    elif inp.fracionamento_ferias_periodos == 2:
        regra_frac = (
            "Fracionamento em 2 periodos "
            "(CLT art. 134 par. 1: um periodo >= 14 dias e o outro >= 5 dias)."
        )
    else:
        regra_frac = (
            "Fracionamento em 3 periodos "
            "(CLT art. 134 par. 1: um periodo >= 14 dias e demais >= 5 dias)."
        )

    p1_13 = quantize_brl(sal / Decimal("2"))
    fgts_p1 = quantize_brl(p1_13 * fgts_rate)
    pico_nov_eq = quantize_brl((p1_13 + fgts_p1) * Decimal(qtd))

    p2_13 = quantize_brl(sal - p1_13)
    fgts_p2 = quantize_brl(p2_13 * fgts_rate)
    inss_13 = quantize_brl((sal * inss_pct_ativo) / CEM)
    pico_dez_eq = quantize_brl((p2_13 + fgts_p2 + inss_13) * Decimal(qtd))

    reserva_m_eq = quantize_brl((desemb_fer_equipe + pico_nov_eq + pico_dez_eq) / Decimal("12"))

    calendario = CalendarioFeriasDecimoTerceiro(
        dias_gozo_ferias=dias_gozo,
        dias_abono_pecuniario=dias_abono,
        fracionamento_periodos=inp.fracionamento_ferias_periodos,
        regra_fracionamento_resumo=regra_frac,
        ferias_gozo_com_terco_unitario=fer_gozo_total,
        abono_pecuniario_com_terco_unitario=abono_total,
        encargos_ferias_unitario=enc_fer_unit,
        desembolso_ferias_unitario=desemb_fer_unit,
        desembolso_ferias_equipe=desemb_fer_equipe,
        pico_caixa_13_novembro_equipe=pico_nov_eq,
        pico_caixa_13_dezembro_equipe=pico_dez_eq,
        reserva_mensal_recomendada_equipe=reserva_m_eq,
    )

    # Pilar C: Comparativo MEI vs. ME Anexos I/II/III/V vs. ME Anexo IV
    regimes_spec: list[tuple[RegimeEmpregadorEquipe, str]] = [
        ("mei", "MEI (Art. 18-C: 3% INSS + 8% FGTS)"),
        ("me_anexo_1_2_3_5", "ME Simples Anexos I/II/III/V (0% CPP fora + 8% FGTS)"),
        ("me_anexo_4", f"ME Simples Anexo IV (20% CPP + RAT {_fmt_pct_br(rat_pct)} + 8% FGTS)"),
    ]
    comp_regimes: list[ComparativoRegimeEquipe] = []
    for r_code, r_nome in regimes_spec:
        r_inss_pct = _inss_patronal_pct(r_code, rat_pct, params)
        if r_code == "mei":
            max_emp = params.mei.max_empregados
            eleg = qtd <= max_emp
            if not eleg:
                motivo = (
                    f"Inelegivel na vigencia {params.meta.version}: teto art. 18-C e de "
                    f"{max_emp} empregado(s) (equipe informada: {qtd})."
                )
            elif sal > params.salario_minimo.valor:
                motivo = (
                    f"Permitido ate {max_emp} empregado(s) SOMENTE se {format_brl(sal)} "
                    f"corresponder ao piso sindical/CCT (caso contrario teto MEI e "
                    f"{format_brl(params.salario_minimo.valor)})."
                )
            else:
                motivo = (
                    f"Elegivel no MEI (ate {max_emp} empregado(s) em "
                    f"{params.meta.version}; 3% INSS + 8% FGTS)."
                )
        elif r_code == "me_anexo_1_2_3_5":
            eleg = True
            motivo = "CPP patronal substituida dentro do DAS; folha ajuda a bater Fator R >= 28%."
        else:
            eleg = True
            motivo = (
                "Anexo IV (obras, limpeza, vigilancia, advocacia): recolhe 20% CPP + RAT "
                "em DARF previdenciario fora do DAS."
            )

        inss_u = quantize_brl((sal * r_inss_pct) / CEM)
        fgts_u = quantize_brl(sal * fgts_rate)
        caixa_u = quantize_brl(sal + inss_u + fgts_u)

        enc_soma_pct = quantize_brl(r_inss_pct + fgts_pct)
        base_13 = quantize_brl(sal / Decimal("12"))
        prov_13 = quantize_brl(base_13 + quantize_brl((base_13 * enc_soma_pct) / CEM))
        base_terco = quantize_brl(sal / Decimal("36"))
        prov_terco = quantize_brl(base_terco + quantize_brl((base_terco * enc_soma_pct) / CEM))
        fgts_com_prov = quantize_brl((sal + base_13 + base_terco) * fgts_rate)
        prov_40 = quantize_brl(fgts_com_prov * params.mei.empregado_multa_fgts_rescisao)
        provisoes_u = quantize_brl(prov_13 + prov_terco + prov_40)

        real_u = quantize_brl(caixa_u + provisoes_u)
        real_m_eq = quantize_brl(real_u * Decimal(qtd))
        real_a_eq = quantize_brl(real_m_eq * Decimal("12"))
        mult = quantize_brl(real_u / sal)

        comp_regimes.append(
            ComparativoRegimeEquipe(
                regime=r_code,
                nome=r_nome,
                elegivel=eleg,
                motivo_elegibilidade=motivo,
                inss_patronal_pct=r_inss_pct,
                fgts_pct=fgts_pct,
                desembolso_mensal_caixa_unitario=caixa_u,
                provisoes_mensais_unitario=provisoes_u,
                custo_real_mensal_unitario=real_u,
                custo_real_mensal_equipe=real_m_eq,
                custo_real_anual_equipe=real_a_eq,
                fator_multiplicador_salario=mult,
            )
        )

    # Ganho Fator R (Anexo V -> Anexo III) pela folha da equipe
    fat_m = quantize_brl(inp.faturamento_mensal_empresa)
    pro_lab = quantize_brl(inp.pro_labore_mensal_socios)
    sal_eq = quantize_brl(sal * Decimal(qtd))
    fgts_eq = quantize_brl(sal_eq * fgts_rate)
    folha_fr_com_eq = quantize_brl(sal_eq + fgts_eq + pro_lab)

    if fat_m > ZERO:
        fr_sem = quantize_brl((pro_lab * CEM) / fat_m)
        fr_com = quantize_brl((folha_fr_com_eq * CEM) / fat_m)
        destrava_fr = (
            inp.atividade_sujeita_fator_r
            and fr_sem < Decimal("28.00")
            and fr_com >= Decimal("28.00")
        )
        if destrava_fr:
            rbt12 = quantize_brl(fat_m * Decimal("12"))
            _, f5 = _select_simples_bracket_all(rbt12, "anexo_5", params)
            _, f3 = _select_simples_bracket_all(rbt12, "anexo_3", params)
            das_anual_5 = max(ZERO, quantize_brl(rbt12 * f5.aliquota) - f5.deducao)
            das_5 = quantize_brl((fat_m * das_anual_5) / rbt12)
            das_anual_3 = max(ZERO, quantize_brl(rbt12 * f3.aliquota) - f3.deducao)
            das_3 = quantize_brl((fat_m * das_anual_3) / rbt12)
            econ_das_fr = max(ZERO, quantize_brl(das_5 - das_3))
        else:
            econ_das_fr = ZERO
    else:
        fr_sem = ZERO
        fr_com = ZERO
        destrava_fr = False
        econ_das_fr = ZERO

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisoria ({params.meta.version}): limite MEI de "
            f"{params.mei.max_empregados} empregado(s) e piso de "
            f"{format_brl(params.salario_minimo.valor)} seguem LC 238/2026 e PLOA 2027."
        )
    if inp.regime_empregador == "mei" and qtd > params.mei.max_empregados:
        alertas.append(
            f"EXCEDE LIMITE DE EMPREGADOS MEI: a equipe ({qtd}) ultrapassa o teto de "
            f"{params.mei.max_empregados} empregado(s) do art. 18-C na vigencia "
            f"{params.meta.version}, exigindo migracao para ME."
        )
    if inp.regime_empregador == "mei" and sal > params.salario_minimo.valor:
        alertas.append(
            f"ATENCÃO ART. 18-C MEI: salario acima de {format_brl(params.salario_minimo.valor)} "
            f"({format_brl(sal)}) so e valido no MEI se previsto como piso salarial em "
            "CCT/sindicato."
        )
    if inp.tipo_desligamento == "acordo_484a":
        alertas.append(
            "ACORDO TRABALHISTA (CLT art. 484-A): exige mutuo consentimento formal, "
            "paga 50% do aviso indenizado + 20% da multa do FGTS e permite saque de 80% do FGTS "
            "pelo empregado (sem seguro-desemprego)."
        )
    if destrava_fr and econ_das_fr > ZERO:
        alertas.append(
            f"DESTRAVAMENTO DE FATOR R (Anexo V -> Anexo III): a folha da equipe eleva o "
            f"Fator R de {_fmt_pct_br(fr_sem)} para {_fmt_pct_br(fr_com)} (>= 28%), gerando "
            f"economia estimada de {format_brl(econ_das_fr)}/mes no DAS do Simples."
        )
    if dias_abono > 0:
        alertas.append(
            f"ABONO PECUNIARIO ({dias_abono} dias): venda de ate 1/3 das ferias e direito do "
            "empregado se requerida ate 15 dias antes do periodo aquisitivo e nao sofre "
            "incidencia de INSS ou FGTS (CLT art. 143 e Lei 8.212 art. 28 par. 9 'e')."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Prazo legal para quitacao integral do TRCT e entrega das guias rescisorias",
            prazo_quantidade=10,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="CLT art. 477 par. 6 (contados a partir do termino do contrato)",
        ),
        StatutoryDeadline(
            descricao="Pagamento da 1a parcela do 13o salario (50% sem descontos) ate 30 de nov",
            prazo_quantidade=11,
            unidade="meses",
            data_limite=None,
            base_legal="Lei nº 4.090/1962 e Lei nº 4.749/1965 art. 2 (ate dia 30/11)",
        ),
        StatutoryDeadline(
            descricao="Pagamento da 2a parcela do 13o salario e encargos patronais ate 20 de dez",
            prazo_quantidade=12,
            unidade="meses",
            data_limite=None,
            base_legal="Lei nº 4.749/1965 art. 1 (ate dia 20/12 de cada ano)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="eSocial & FGTS Digital (.gov.br)",
            acao=(
                "Lancar evento S-2299 (Desligamento), exame demissional (ASO), calcular guia "
                "rescisoria no FGTS Digital e transmitir DAE/DCTFWeb dentro dos 10 dias."
            ),
            documentos_sugeridos=[
                "ASO demissional (NR-7)",
                "TRCT assinado + Termo de Quitacao",
                "Guia FGTS Digital (GRF) e comprovante de deposito",
            ],
            url_oficial="https://fgtsdigital.sistema.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Sindicato / Contabilidade & Provisionamento",
            acao=(
                f"Provisionar {format_brl(reserva_m_eq)}/mes em conta separada para absorver "
                "ferias e 13o da equipe e conferir piso/estabilidade em CCT."
            ),
            documentos_sugeridos=[
                "Convencao Coletiva de Trabalho (CCT)",
                "Controle de periodos aquisitivos de ferias",
            ],
            url_oficial="https://www.gov.br/esocial/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="CLT arts. 129-149, 477, 479 e 484-A; Lei nº 12.506/2011",
            dispositivo=(
                "Ferias (+1/3 e abono), TRCT em 10 dias, acordo 50%/20% e aviso proporcional"
            ),
            url_oficial="https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
            resumo=(
                "Define verbas rescisorias por modalidade de desligamento, 3 dias extras por ano "
                "no aviso previo (max. 90 dias) e fracionamento de ferias em ate 3 periodos."
            ),
        ),
        LegalCitation(
            norma="Lei nº 4.090/1962 e Lei nº 8.036/1990",
            dispositivo="13o salario (nov/dez) e FGTS 8% + multa rescisoria 40%/20%",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l8036consol.htm",
            resumo=(
                "Obriga deposito mensal de 8% sobre remuneracoes + 13o e multa rescisoria na "
                "dispensa sem justa causa ou acordo trabalhista."
            ),
        ),
        LegalCitation(
            norma="LC nº 123/2006 arts. 13 par. 3, 18 par. 5-C/5-J e 18-C",
            dispositivo="Encargos MEI (3% INSS), Anexos I/II/III/V (CPP no DAS) e Anexo IV",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Dispoe que empresas do Simples nos Anexos I, II, III e V nao pagam 20% CPP "
                "na folha (diferente do Anexo IV) e a folha compoe o Fator R >= 28%."
            ),
        ),
    ]

    return RescisaoEquipeResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        regime_empregador=inp.regime_empregador,
        salario_mensal_empregado=sal,
        quantidade_empregados_equipe=qtd,
        trct=trct,
        calendario_picos=calendario,
        comparativo_regimes=comp_regimes,
        fator_r_sem_equipe_pct=fr_sem,
        fator_r_com_equipe_pct=fr_com,
        destrava_fator_r_anexo_iii=destrava_fr,
        economia_mensal_das_fator_r_estimada=econ_das_fr,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_rescisao_equipe"]
