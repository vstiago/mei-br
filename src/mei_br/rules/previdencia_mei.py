"""Ferramenta 9: Previdência do MEI, Carências, Benefícios & Complementação GPS 1910."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, format_brl, quantize_brl
from mei_br.models import (
    BeneficioCarenciaItem,
    PrevidenciaMeiInput,
    PrevidenciaMeiResult,
    StatusBeneficioInss,
    StatusQualidadeSegurado,
)
from mei_br.params import StatutoryParams


def _eval_carencia_benefit(
    status_qualidade: StatusQualidadeSegurado,
    contrib: int,
    carencia_req: int,
) -> tuple[StatusBeneficioInss, int]:
    if status_qualidade == "sem_contribuicoes_validas":
        return "sem_qualidade_segurado", carencia_req
    if status_qualidade == "perda_qualidade_segurado":
        if carencia_req == 0:
            return "sem_qualidade_segurado", 0
        # Lei 8.213/1991 art. 27-A (regra de metade da carência ao perder qualidade)
        # No salário-maternidade (IN 188/2025, 1 contribuição), exige-se ao menos 1 contribuição
        return "sem_qualidade_segurado", max(1, carencia_req // 2)
    faltam = max(0, carencia_req - contrib)
    return ("elegivel" if faltam == 0 else "em_carencia"), faltam


def evaluate_previdencia_mei(
    inp: PrevidenciaMeiInput,
    params: StatutoryParams,
) -> PrevidenciaMeiResult:
    """Avalia direitos previdenciários do MEI, qualidade de segurado e GPS 1910."""
    sm = params.salario_minimo.valor
    mei = params.mei
    inss_cfg = params.inss

    is_cam = inp.tipo_mei == "mei_caminhoneiro"
    aliq_das = mei.inss_aliquota_caminhoneiro if is_cam else mei.inss_aliquota_geral
    aliq_gps = (
        inss_cfg.complementacao_aliquota_caminhoneiro
        if is_cam
        else inss_cfg.complementacao_aliquota_geral
    )

    aliq_das_pct = quantize_brl(aliq_das * CEM)
    aliq_gps_pct = quantize_brl(aliq_gps * CEM)
    inss_das_m = quantize_brl(sm * aliq_das)
    gps_1910_m = quantize_brl(sm * aliq_gps)
    inss_total_m = quantize_brl(inss_das_m + gps_1910_m)
    gps_total_est = quantize_brl(gps_1910_m * Decimal(inp.meses_a_complementar_gps_1910))

    contrib = inp.contribuicoes_em_dia_total
    sem_contrib = inp.meses_sem_contribuir_recentes
    periodo_graca_max = 24 if contrib >= 120 else 12

    status_qualidade: StatusQualidadeSegurado
    if contrib == 0:
        status_qualidade = "sem_contribuicoes_validas"
    elif sem_contrib == 0:
        status_qualidade = "ativo_em_dia"
    elif sem_contrib <= periodo_graca_max:
        status_qualidade = "periodo_de_graca"
    else:
        status_qualidade = "perda_qualidade_segurado"

    possui_qualidade = status_qualidade in {"ativo_em_dia", "periodo_de_graca"}
    meses_restantes_graca = max(0, periodo_graca_max - sem_contrib) if contrib >= 1 else 0

    idade_min = (
        inss_cfg.idade_minima_aposentadoria_mulher
        if inp.sexo == "feminino"
        else inss_cfg.idade_minima_aposentadoria_homem
    )
    if inp.sexo == "feminino" or inp.filiado_antes_ec103_2019:
        carencia_apos = inss_cfg.carencia_aposentadoria_idade_meses
    else:
        carencia_apos = inss_cfg.carencia_aposentadoria_idade_homem_pos_ec103_meses

    anos_faltantes = max(0, idade_min - inp.idade_atual)
    meses_faltantes_apos = max(0, carencia_apos - contrib)

    sal_ext = (
        quantize_brl(inp.salario_contribuicao_externo_mensal)
        if inp.possui_outra_contribuicao_inss
        else quantize_brl(Decimal("0.00"))
    )
    sal_combinado = quantize_brl(sm + sal_ext)
    excede_teto = inp.possui_outra_contribuicao_inss and (sal_combinado > inss_cfg.teto_mensal)

    st_mat, falt_mat = _eval_carencia_benefit(
        status_qualidade, contrib, inss_cfg.carencia_salario_maternidade_meses
    )
    st_inc, falt_inc = _eval_carencia_benefit(
        status_qualidade, contrib, inss_cfg.carencia_incapacidade_meses
    )
    st_pen, falt_pen = _eval_carencia_benefit(status_qualidade, contrib, 0)
    st_rec, falt_rec = _eval_carencia_benefit(
        status_qualidade, contrib, inss_cfg.carencia_auxilio_reclusao_meses
    )
    st_apos: StatusBeneficioInss = (
        "elegivel"
        if (anos_faltantes == 0 and meses_faltantes_apos == 0)
        else "requer_idade_e_ou_carencia"
    )
    falt_tempo_ctc = max(0, inss_cfg.carencia_aposentadoria_idade_meses - contrib)

    teto_baixa_renda_fmt = format_brl(inss_cfg.teto_baixa_renda_auxilio_reclusao)
    beneficios = [
        BeneficioCarenciaItem(
            codigo="salario_maternidade",
            nome="Salário-Maternidade (120 dias)",
            carencia_exigida_meses=inss_cfg.carencia_salario_maternidade_meses,
            meses_faltantes_carencia=falt_mat,
            status=st_mat,
            observacao=(
                "ADIs 2.110/2.111 (STF) e IN PRES/INSS nº 188/2025: basta 1 contribuição "
                "válida + qualidade de segurada. Internação pós-parto > 2 semanas prorroga "
                "o início dos 120 dias após a alta (Lei nº 15.222/2025)."
            ),
        ),
        BeneficioCarenciaItem(
            codigo="incapacidade_temporaria",
            nome="Auxílio por Incapacidade Temporária / Aposentadoria por Incapacidade",
            carencia_exigida_meses=inss_cfg.carencia_incapacidade_meses,
            meses_faltantes_carencia=falt_inc,
            status=st_inc,
            observacao=(
                "Exige 12 contribuições em dia + qualidade de segurado. Carência dispensada em "
                "acidente de qualquer natureza ou doenças graves do art. 151 da Lei 8.213."
            ),
        ),
        BeneficioCarenciaItem(
            codigo="pensao_por_morte",
            nome="Pensão por Morte aos Dependentes",
            carencia_exigida_meses=0,
            meses_faltantes_carencia=falt_pen,
            status=st_pen,
            observacao=(
                "Sem carência (depende apenas de qualidade de segurado na data do óbito); "
                "duração maior que 4 meses para cônjuge exige >= 18 contribuições e >= 2 anos "
                "de união (Lei 8.213, art. 77, § 2º, V)."
            ),
        ),
        BeneficioCarenciaItem(
            codigo="auxilio_reclusao",
            nome="Auxílio-Reclusão (Baixa Renda)",
            carencia_exigida_meses=inss_cfg.carencia_auxilio_reclusao_meses,
            meses_faltantes_carencia=falt_rec,
            status=st_rec,
            observacao=(
                "Exige 24 contribuições + regime fechado + média dos últimos 12 salários "
                f"<= {teto_baixa_renda_fmt} (Portaria MPS/MF nº 13/2026)."
            ),
        ),
        BeneficioCarenciaItem(
            codigo="aposentadoria_idade",
            nome=f"Aposentadoria por Idade ({idade_min} anos)",
            carencia_exigida_meses=carencia_apos,
            meses_faltantes_carencia=meses_faltantes_apos,
            status=st_apos,
            observacao=(
                "Não exige qualidade de segurado na data do pedido (Lei nº 10.666/2003). "
                "Inclusa no DAS-MEI normal (5% ou 12%), no piso de 1 salário mínimo."
            ),
        ),
        BeneficioCarenciaItem(
            codigo="aposentadoria_tempo_ctc",
            nome="Aposentadoria por Tempo de Contribuição / CTC (via GPS 1910)",
            carencia_exigida_meses=inss_cfg.carencia_aposentadoria_idade_meses,
            meses_faltantes_carencia=falt_tempo_ctc,
            status="requer_complementacao_gps_1910",
            observacao=(
                f"DAS-MEI sem GPS {inss_cfg.gps_codigo_complementacao} NÃO conta para regras "
                "de transição por tempo de contribuição nem gera CTC para concurso/RPPS."
            ),
        ),
    ]

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): piso de benefícios e base de "
            f"cálculo em {format_brl(sm)}."
        )
    if status_qualidade == "perda_qualidade_segurado":
        alertas.append(
            f"PERDA DA QUALIDADE DE SEGURADO: {sem_contrib} meses sem contribuir superam o "
            f"período de graça máximo de {periodo_graca_max} meses (Lei 8.213 art. 15). Auxílios "
            "por incapacidade/maternidade e pensão ficam bloqueados até cumprir metade da "
            "carência em novos DAS em dia (aposentadoria por idade segue preservada pela "
            "Lei nº 10.666/2003)."
        )
    elif status_qualidade == "periodo_de_graca":
        alertas.append(
            f"Período de graça ativo: restam {meses_restantes_graca} mês(es) de cobertura "
            f"(limite de {periodo_graca_max} meses). Retome o DAS no vencimento para não perder "
            "a qualidade de segurado."
        )
    elif status_qualidade == "sem_contribuicoes_validas":
        alertas.append(
            "Nenhuma contribuição válida em dia informada: regularize o pagamento pontual no "
            "PGMEI para ativar a cobertura previdenciária."
        )

    if contrib <= 10:
        alertas.append(
            "Atenção ao Salário-Maternidade (STF Tema 1.502 / dez-2026): embora a IN "
            "PRES/INSS nº 188/2025 dispense carência de 10 meses, o STF analisa casos com "
            "pouquíssimas contribuições próximas ao parto. Mantenha comprovação real da "
            "atividade MEI (CCMEI, notas fiscais, recibos e extratos)."
        )

    if inp.meses_das_atrasados_ou_perdoados_lc238 > 0:
        alertas.append(
            f"ARMADILHA DOS {inp.meses_das_atrasados_ou_perdoados_lc238} MESES EM ATRASO / "
            "PERDÃO LC 238: DAS pago em atraso após perda de qualidade NÃO conta para carência "
            "(LC 123 art. 18-A § 15 e IN PRES/INSS 128 art. 191); competências remitidas pela "
            "LC nº 238/2026 (Portaria 740/2026) são comunicadas ao INSS e não contam "
            "automaticamente como tempo contribuído sem recolhimento."
        )

    if inp.meses_a_complementar_gps_1910 > 0:
        alertas.append(
            f"ANTI-MITO DA GPS {inss_cfg.gps_codigo_complementacao} (+{aliq_gps_pct}% = "
            f"{format_brl(gps_1910_m)}/mês): complementar a alíquota para 20% NÃO aumenta o "
            f"valor dos benefícios pagos pelo MEI acima de 1 salário mínimo ({format_brl(sm)}); "
            "serve apenas para somar tempo de contribuição (regras de transição EC 103) ou "
            "averbar CTC no serviço público."
        )
        if not inp.filiado_antes_ec103_2019:
            alertas.append(
                "Filiado após 13/11/2019 (EC nº 103/2019): a Reforma da Previdência extinguiu a "
                "aposentadoria pura por tempo de contribuição para novos filiados; pagar GPS "
                f"{inss_cfg.gps_codigo_complementacao} só costuma compensar se você precisar de "
                "Certidão de Tempo de Contribuição (CTC) para RPPS."
            )
        alertas.append(
            f"Principal acumulado estimado da GPS {inss_cfg.gps_codigo_complementacao}: "
            f"{format_brl(gps_total_est)} ({inp.meses_a_complementar_gps_1910} meses). Para "
            "competências passadas, calcule multa/SELIC atualizadas no Sistema de Acréscimos "
            "Legais (SAL) da Receita Federal antes de emitir."
        )

    if excede_teto:
        alertas.append(
            f"SOBREPOSIÇÃO ACIMA DO TETO DO INSS ({format_brl(inss_cfg.teto_mensal)}): a soma "
            f"do salário-base MEI ({format_brl(sm)}) com a contribuição externa "
            f"({format_brl(sal_ext)}) totaliza {format_brl(sal_combinado)}. Conforme a "
            "IN RFB nº 2.110/2022, informe os recolhimentos simultâneos para respeitar o teto "
            "e evitar contribuição sem retorno no benefício."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Vencimento mensal do DAS-MEI e prazo normal da GPS 1910 da competência",
            prazo_quantidade=20,
            unidade="dias_corridos",
            base_legal="Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991, art. 21 § 3º",
        ),
        StatutoryDeadline(
            descricao="Requerimento do Salário-Maternidade MEI (parto ou adoção)",
            prazo_quantidade=60,
            unidade="meses",
            base_legal="Decreto nº 3.048/1999, art. 93 / prazo prescricional de 5 anos no Meu INSS",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Meu INSS (Extrato CNIS)",
            acao=(
                "Baixar o Extrato de Contribuições (CNIS) e conferir se todas as competências do "
                "DAS-MEI aparecem com o indicador regular (sem marcação de pendência por atraso)."
            ),
            documentos_sugeridos=["Conta gov.br", "CNIS completo (Meu INSS)"],
            url_oficial="https://meu.inss.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Sistema SAL — Receita Federal (se for complementar GPS 1910)",
            acao=(
                f"Gerar guia no código {inss_cfg.gps_codigo_complementacao} ({aliq_gps_pct}% sobre "
                f"{format_brl(sm)} = {format_brl(gps_1910_m)}/mês + SELIC se retroativo) apenas "
                "após confirmar no simulador do Meu INSS se há regra de transição ou CTC vantajosa."
            ),
            documentos_sugeridos=[
                "NIT/PIS e competências a complementar",
                "Simulação de aposentadoria no Meu INSS",
            ],
            url_oficial="https://sal.rfb.gov.br/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei nº 8.212/1991 & IN PRES/INSS nº 128/2022 (redação IN 212/2026)",
            dispositivo="Art. 21, §§ 2º e 3º (alíquota 5%/12% e complementação código 1910)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
            resumo=(
                "Define o recolhimento simplificado do MEI sem tempo de contribuição e a "
                "complementação para 20% via código 1910 mantendo 1 salário mínimo."
            ),
        ),
        LegalCitation(
            norma="STF ADIs 2.110 e 2.111, IN PRES/INSS nº 188/2025 & Lei nº 15.222/2025",
            dispositivo="Dispensa da carência de 10 meses no salário-maternidade e prazo pós-alta",
            url_oficial="https://www.gov.br/inss/pt-br",
            resumo=(
                "Exige 1 contribuição válida + qualidade de segurada para o salário-maternidade "
                "do MEI, observando acompanhamento do Tema 1.502/STF."
            ),
        ),
        LegalCitation(
            norma="EC nº 103/2019 & Portaria Interministerial MPS/MF nº 13/2026",
            dispositivo="Arts. 18-19 (62/65 anos e 180/240 meses) e teto INSS R$ 8.475,55",
            url_oficial="https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc103.htm",
            resumo=(
                "Estabelece idades/carências da aposentadoria e piso/teto previdenciário 2026."
            ),
        ),
    ]

    return PrevidenciaMeiResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        tipo_mei=inp.tipo_mei,
        sexo=inp.sexo,
        salario_minimo_vigente=sm,
        teto_inss_vigente=inss_cfg.teto_mensal,
        aliquota_das_inss_pct=aliq_das_pct,
        inss_das_mensal=inss_das_m,
        codigo_gps_complementacao=inss_cfg.gps_codigo_complementacao,
        aliquota_gps_complementacao_pct=aliq_gps_pct,
        gps_1910_mensal=gps_1910_m,
        inss_total_mensal_com_complementacao=inss_total_m,
        meses_a_complementar_gps_1910=inp.meses_a_complementar_gps_1910,
        gps_1910_total_principal_estimado=gps_total_est,
        valor_beneficio_base_somente_mei=sm,
        status_qualidade_segurado=status_qualidade,
        possui_qualidade_segurado=possui_qualidade,
        periodo_graca_max_meses=periodo_graca_max,
        meses_restantes_periodo_graca=meses_restantes_graca,
        idade_minima_aposentadoria=idade_min,
        carencia_aposentadoria_idade_meses=carencia_apos,
        anos_faltantes_idade_aposentadoria=anos_faltantes,
        meses_faltantes_carencia_aposentadoria=meses_faltantes_apos,
        salario_contribuicao_combinado=sal_combinado,
        excede_teto_inss_combinado=excede_teto,
        beneficios=beneficios,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_previdencia_mei"]
