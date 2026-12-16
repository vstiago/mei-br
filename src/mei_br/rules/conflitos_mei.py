"""Ferramenta 12: Conflitos do MEI - CLT, Seguro-Desemprego, Bolsa Familia e Impedimentos."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO, format_brl, quantize_brl
from mei_br.models import (
    ConflitoItem,
    ConflitosMeiInput,
    ConflitosMeiResult,
    StatusBolsaFamiliaMei,
    StatusConflitoItem,
    StatusGeralConflitos,
    StatusSeguroDesempregoMei,
)
from mei_br.params import StatutoryParams

_LINKS_DIREITOS_BR: list[str] = [
    "https://vstiago.github.io/direitos-br/seguro-desemprego/",
    "https://vstiago.github.io/direitos-br/bolsa-familia/",
    "https://vstiago.github.io/direitos-br/salario-liquido/",
    "https://vstiago.github.io/direitos-br/rescisao/",
    "https://vstiago.github.io/direitos-br/inss/",
]


def evaluate_conflitos_mei(
    inp: ConflitosMeiInput,
    params: StatutoryParams,
) -> ConflitosMeiResult:
    """Analisa compatibilidade do MEI com CLT, INSS combinado, SD, Bolsa Familia e cargo."""
    sm = params.salario_minimo.valor
    mei = params.mei
    inss_cfg = params.inss
    assist = params.assistencia

    aliquota_das = (
        mei.inss_aliquota_caminhoneiro
        if inp.tipo_mei == "mei_caminhoneiro"
        else mei.inss_aliquota_geral
    )
    das_inss = quantize_brl(sm * aliquota_das)
    sal_clt = quantize_brl(inp.salario_bruto_clt_mensal) if inp.possui_emprego_clt else ZERO
    sal_combinado = quantize_brl(sal_clt + sm)
    teto_inss = inss_cfg.teto_mensal
    excede_teto = inp.possui_emprego_clt and sal_combinado > teto_inss
    excedente_teto = quantize_brl(sal_combinado - teto_inss) if excede_teto else ZERO

    pode_ser_mei = not (
        inp.socio_titular_outra_empresa or inp.possui_filial or inp.servidor_publico_federal
    )

    sd_status: StatusSeguroDesempregoMei
    checklist_sd: list[str]
    if not inp.demitido_sem_justa_causa_ou_pedindo_seguro:
        sd_status = "nao_aplicavel"
        checklist_sd = []
    elif not inp.mei_teve_faturamento_recente:
        sd_status = "provavel_bloqueio_com_recurso"
        checklist_sd = [
            (
                "1. Separar a última DASN-SIMEI entregue ZERADA (ou comprovante de baixa CCMEI) "
                "para comprovar ausência de renda própria no CNPJ."
            ),
            (
                "2. Reunir extratos bancários e demonstrar ausência de notas fiscais (NFS-e/NF-e) "
                "emitidas após a data de dispensa."
            ),
            (
                "3. Guardar o TRCT (Termo de Rescisão), o Requerimento de Seguro-Desemprego e a "
                "tela com o motivo de bloqueio (código 551)."
            ),
            (
                "4. Protocolar Recurso Administrativo pela Carteira de Trabalho Digital ou Portal "
                f"Gov.br em até {assist.seguro_desemprego_prazo_recurso_dias} dias da notificação "
                "(Res. CODEFAT nº 957/2022)."
            ),
            (
                "5. Acompanhar o resultado no aplicativo Carteira de Trabalho Digital / Emprega "
                "Brasil até a liberação das parcelas."
            ),
        ]
    else:
        sd_status = "inelegivel_renda_propria"
        checklist_sd = [
            (
                "1. A Lei nº 7.998/1990 (art. 3º, V) impede o Seguro-Desemprego a quem possui "
                "renda própria de qualquer natureza suficiente à manutenção."
            ),
            (
                "2. Com faturamento no MEI, o cruzamento automático bloqueia ou indefere o pedido "
                "por presunção de renda própria ativa."
            ),
            (
                "3. Se a receita foi eventual e comprovadamente insuficiente ao sustento, junte "
                "livro-caixa, extratos bancários e DASN-SIMEI em recurso administrativo."
            ),
            (
                "4. Prazo legal para recurso administrativo (Res. CODEFAT nº 957/2022): "
                f"{assist.seguro_desemprego_prazo_recurso_dias} dias contados da notificação."
            ),
            (
                "5. Se encerrou as atividades como autônomo antes da demissão, avalie formalizar a "
                "baixa gratuita do CNPJ MEI no Portal do Empreendedor (.gov.br)."
            ),
        ]

    renda_total_fam = quantize_brl(
        inp.renda_familiar_outras_fontes_mensal + inp.lucro_mensal_mei_estimado + sal_clt
    )
    renda_per_capita = quantize_brl(renda_total_fam / Decimal(inp.pessoas_na_familia))
    bf_lim = assist.bolsa_familia_limite_per_capita
    bf_prot = assist.bolsa_familia_regra_protecao_limite

    bf_status: StatusBolsaFamiliaMei
    if not inp.recebe_bolsa_familia:
        bf_status = "nao_aplicavel"
    elif renda_per_capita <= bf_lim:
        bf_status = "mantem_integral"
    elif renda_per_capita <= bf_prot:
        bf_status = "regra_protecao_50_pct"
    else:
        bf_status = "acima_limite_desligamento"

    # Matriz determinística (6 eixos fixos)
    matriz: list[ConflitoItem] = []

    if inp.socio_titular_outra_empresa or inp.possui_filial:
        partes = []
        if inp.socio_titular_outra_empresa:
            partes.append("sócio, titular ou administrador de outra empresa")
        if inp.possui_filial:
            partes.append("possui filial")
        soc_status: StatusConflitoItem = "bloqueado_ou_risco_alto"
        soc_resumo = (
            f"IMPEDIMENTO LEGAL NO SIMEI ({' e '.join(partes)}): a LC nº 123/2006 "
            "(art. 18-A, § 4º) proíbe que o MEI tenha filial ou participe de outro CNPJ como "
            "titular, sócio ou adm."
        )
        soc_acao = (
            "Regularize antes da opção ou migre para Microempresa (ME) no Simples Nacional para "
            "evitar desenquadramento retroativo."
        )
    else:
        soc_status = "compativel"
        soc_resumo = (
            "Sem impedimento societário ou filial: titular atua em estabelecimento único sem "
            "participação em outro CNPJ (LC nº 123/2006 art. 18-A, § 4º)."
        )
        soc_acao = "Manter cadastro sem filiais e sem ingresso no quadro societário de outras EPs."
    matriz.append(
        ConflitoItem(
            tema="Impedimentos Societários & Filial (LC 123 art. 18-A § 4º)",
            status=soc_status,
            resumo=soc_resumo,
            acao_recomendada=soc_acao,
            link_direitos_br=None,
        )
    )

    if inp.servidor_publico_federal:
        srv_status: StatusConflitoItem = "bloqueado_ou_risco_alto"
        srv_resumo = (
            "VEDAÇÃO PARA SERVIDOR FEDERAL: a Lei nº 8.112/1990 (art. 117, X) proíbe o servidor "
            "público federal da ativa de exercer comércio ou atuar como empresário individual MEI."
        )
        srv_acao = (
            "Não abra nem mantenha MEI enquanto estiver na ativa federal para não responder a "
            "Processo Administrativo Disciplinar (PAD)."
        )
    elif inp.servidor_estadual_ou_municipal:
        srv_status = "atencao"
        srv_resumo = (
            "ATENÇÃO AO ESTATUTO LOCAL: servidores estaduais ou municipais seguem regime próprio "
            "(muitos estatutos estaduais/municipais replicam a proibição do art. 117, X)."
        )
        srv_acao = (
            "Verifique o Estatuto dos Servidores do seu ente federativo e consulte o "
            "RH/Corregedoria antes de abrir ou movimentar CNPJ MEI."
        )
    else:
        srv_status = "compativel"
        srv_resumo = (
            "Sem restrição funcional informada por vínculo estatutário federal, estadual ou "
            "municipal."
        )
        srv_acao = "Nenhuma restrição de cargo público identificada para os parâmetros informados."
    matriz.append(
        ConflitoItem(
            tema="Servidor Público (Lei 8.112 art. 117, X / Estatuto Local)",
            status=srv_status,
            resumo=srv_resumo,
            acao_recomendada=srv_acao,
            link_direitos_br=None,
        )
    )

    if not inp.possui_emprego_clt:
        clt_status: StatusConflitoItem = "compativel"
        clt_resumo = (
            "A legislação permite acumular emprego com carteira assinada (CLT) e MEI sem perda "
            "automática do emprego nem impedimento cadastral."
        )
        clt_acao = (
            "Se vier a assinar carteira CLT, mantenha os DAS-MEI mensais em dia e verifique "
            "eventual cláusula contratual de não concorrência."
        )
    elif excede_teto:
        clt_status = "atencao"
        clt_resumo = (
            f"CLT + MEI é permitido, porém a soma das bases ({format_brl(sal_clt)} CLT + "
            f"{format_brl(sm)} MEI = {format_brl(sal_combinado)}) supera o teto do INSS "
            f"({format_brl(teto_inss)}) em {format_brl(excedente_teto)}/mês."
        )
        clt_acao = (
            "Como o INSS do MEI integra o DAS fixo, avalie pedido de restituição de excesso ao "
            "INSS (PER/DCOMP) e confira seu salário líquido no direitos-br."
        )
    else:
        clt_status = "compativel"
        clt_resumo = (
            f"CLT + MEI 100% compatíveis: soma das bases ({format_brl(sal_combinado)}) fica "
            f"dentro do teto do INSS ({format_brl(teto_inss)}), reforçando o histórico "
            "previdenciário."
        )
        clt_acao = (
            "Mantenha o DAS-MEI em dia mesmo nos meses de férias ou afastamentos e evite "
            "prestar serviço concorrente ao empregador."
        )
    matriz.append(
        ConflitoItem(
            tema="Emprego CLT + MEI & Teto do INSS (Portaria MPS/MF 13/2026)",
            status=clt_status,
            resumo=clt_resumo,
            acao_recomendada=clt_acao,
            link_direitos_br="https://vstiago.github.io/direitos-br/salario-liquido/",
        )
    )

    if sd_status == "nao_aplicavel":
        sd_item_status: StatusConflitoItem = "compativel"
        sd_resumo = (
            "Pedido de Seguro-Desemprego não marcado. Importante: manter CNPJ MEI ativo costuma "
            "gerar trava preventiva automática quando há dispensa sem justa causa."
        )
        sd_acao = (
            "Mantenha a DASN-SIMEI rigorosamente em dia e guardada caso precise comprovar "
            "inatividade em futuro recurso do Seguro-Desemprego."
        )
    elif sd_status == "provavel_bloqueio_com_recurso":
        sd_item_status = "atencao"
        sd_resumo = (
            "BLOQUEIO PREVENTIVO PROVÁVEL COM DIREITO A RECURSO: o sistema bloqueia pelo CNPJ "
            "ativo (motivo 551), mas o MEI SEM renda própria tem direito às parcelas provando "
            "inatividade."
        )
        sd_acao = (
            f"Protocole recurso em até {assist.seguro_desemprego_prazo_recurso_dias} dias na CTPS "
            "Digital anexando DASN-SIMEI zerada, extratos bancários e TRCT."
        )
    else:
        sd_item_status = "bloqueado_ou_risco_alto"
        sd_resumo = (
            "RISCO ALTO DE INDEFERIMENTO: havendo faturamento recente no MEI, presume-se renda "
            "própria ativa (Lei nº 7.998/1990 art. 3º, V), impedindo o Seguro-Desemprego."
        )
        sd_acao = (
            "Recorra apenas se a receita eventual tiver sido insuficientemente baixa e comprovada; "
            "não movimente o CNPJ nem receba parcelas sem documentação."
        )
    matriz.append(
        ConflitoItem(
            tema="Seguro-Desemprego (Lei nº 7.998/1990 & Res. CODEFAT 957)",
            status=sd_item_status,
            resumo=sd_resumo,
            acao_recomendada=sd_acao,
            link_direitos_br="https://vstiago.github.io/direitos-br/seguro-desemprego/",
        )
    )

    if bf_status == "nao_aplicavel":
        bf_item_status: StatusConflitoItem = "compativel"
        bf_resumo = (
            "Ter CNPJ MEI não impede Bolsa Família nem CadÚnico: o critério único é a renda "
            f"per capita familiar (calculada em {format_brl(renda_per_capita)}/pessoa)."
        )
        bf_acao = (
            "No CadÚnico, informe sempre o lucro líquido mensal real do negócio (não apenas o "
            "faturamento bruto) junto ao CRAS."
        )
    elif bf_status == "mantem_integral":
        bf_item_status = "compativel"
        bf_resumo = (
            f"BOLSA FAMÍLIA MANTIDO A 100%: renda per capita de {format_brl(renda_per_capita)} "
            f"permanece até o limite integral de {format_brl(bf_lim)} por pessoa."
        )
        bf_acao = "Manter CadÚnico atualizado no CRAS e condicionalidades escolares/vacinais."
    elif bf_status == "regra_protecao_50_pct":
        bf_item_status = "atencao"
        bf_resumo = (
            f"REGRA DE PROTEÇÃO (50%): renda per capita de {format_brl(renda_per_capita)} está "
            f"entre {format_brl(bf_lim)} e {format_brl(bf_prot)}; a família recebe metade do "
            f"benefício por até {assist.bolsa_familia_regra_protecao_meses} meses."
        )
        bf_acao = (
            "Atualize a renda no CadÚnico com transparência; se a renda cair depois, volta a 100%."
        )
    else:
        bf_item_status = "bloqueado_ou_risco_alto"
        bf_resumo = (
            f"ACIMA DO TETO DE PROTEÇÃO: renda per capita de {format_brl(renda_per_capita)} supera "
            f"o limite de {format_brl(bf_prot)} (Portaria MDS nº 1.084/2025), gerando desligamento."
        )
        bf_acao = (
            f"Se a renda voltar a cair até {format_brl(bf_lim)}, acione o Retorno Garantido no "
            "CRAS com prioridade por até 36 meses."
        )
    matriz.append(
        ConflitoItem(
            tema="Bolsa Família & CadÚnico (Portaria MDS nº 1.084/2025)",
            status=bf_item_status,
            resumo=bf_resumo,
            acao_recomendada=bf_acao,
            link_direitos_br="https://vstiago.github.io/direitos-br/bolsa-familia/",
        )
    )

    if inp.recebe_beneficio_inss_incapacidade_ou_bpc:
        inss_item_status: StatusConflitoItem = "bloqueado_ou_risco_alto"
        inss_resumo = (
            "RISCO CRÍTICO DE CESSAÇÃO/DEVOLUÇÃO: formalizar ou faturar no MEI durante auxílio-"
            "doença, aposentadoria por invalidez ou BPC-LOAS leva ao corte do benefício."
        )
        inss_acao = (
            "Suspenda a abertura ou dê baixa no MEI se não estiver apto ao trabalho; consulte o "
            "INSS antes de qualquer recolhimento."
        )
    elif inp.pensionista_ou_aposentado_idade:
        inss_item_status = "compativel"
        inss_resumo = (
            "Aposentado por idade/tempo ou pensionista pode ser MEI sem perder o benefício, mas "
            "continua obrigado a pagar o DAS-MEI normalmente."
        )
        inss_acao = (
            "Acompanhe apenas a soma dos rendimentos para verificar obrigatoriedade de IRPF na "
            "ferramenta 7."
        )
    else:
        inss_item_status = "compativel"
        inss_resumo = "Sem conflito com benefícios ativos por incapacidade ou BPC-LOAS informado."
        inss_acao = "Manter recolhimentos DAS em dia para preservar coberturas e carências."
    matriz.append(
        ConflitoItem(
            tema="Benefícios do INSS (Incapacidade, BPC-LOAS, Pensão & Aposentadoria)",
            status=inss_item_status,
            resumo=inss_resumo,
            acao_recomendada=inss_acao,
            link_direitos_br="https://vstiago.github.io/direitos-br/inss/",
        )
    )

    status_geral: StatusGeralConflitos
    if not pode_ser_mei:
        status_geral = "impedido"
    elif any(item.status != "compativel" for item in matriz):
        status_geral = "atencao"
    else:
        status_geral = "liberado"

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Parâmetros provisórios ({params.meta.version}): salário mínimo em {format_brl(sm)} "
            f"e teto INSS de referência em {format_brl(teto_inss)}."
        )
    if not pode_ser_mei:
        alertas.append(
            "IMPEDIMENTO FORMAL AO MEI: há vedação expressa para ingresso/permanência no SIMEI "
            "(outro CNPJ/filial na LC 123 art. 18-A § 4º ou cargo público federal na Lei 8.112)."
        )
    if inp.recebe_beneficio_inss_incapacidade_ou_bpc:
        alertas.append(
            "ALERTA INSS / BPC-LOAS: não atue como MEI enquanto recebe benefício por "
            "incapacidade ou BPC-LOAS, sob pena de cessação e cobrança de devolução."
        )
    if excede_teto:
        alertas.append(
            f"TETO DO INSS ULTRAPASSADO EM {format_brl(excedente_teto)}/mês: soma CLT "
            f"({format_brl(sal_clt)}) + SM do MEI ({format_brl(sm)}) excede "
            f"{format_brl(teto_inss)}."
        )
    if sd_status == "provavel_bloqueio_com_recurso":
        alertas.append(
            "SEGURO-DESEMPREGO BLOQUEADO PELO CNPJ INATIVO: é possível reverter via recurso "
            f"administrativo em até {assist.seguro_desemprego_prazo_recurso_dias} dias com "
            "DASN-SIMEI zerada."
        )
    elif sd_status == "inelegivel_renda_propria":
        alertas.append(
            "SEGURO-DESEMPREGO COM RENDA PRÓPRIA MEI: faturamento no CNPJ descaracteriza o "
            "requisito legal de hipossuficiência (Lei nº 7.998/1990 art. 3º, V)."
        )
    if bf_status == "regra_protecao_50_pct":
        alertas.append(
            f"BOLSA FAMÍLIA NA REGRA DE PROTEÇÃO (50%): renda per capita de "
            f"{format_brl(renda_per_capita)} garante metade do benefício por até "
            f"{assist.bolsa_familia_regra_protecao_meses} meses."
        )
    elif bf_status == "acima_limite_desligamento":
        alertas.append(
            f"BOLSA FAMÍLIA ACIMA DE {format_brl(bf_prot)}/PESSOA: haverá desligamento com "
            "direito ao Retorno Garantido prioritário por até 36 meses."
        )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Prazo máximo para recurso administrativo de Seguro-Desemprego bloqueado "
                "(motivo 551)"
            ),
            prazo_quantidade=assist.seguro_desemprego_prazo_recurso_dias,
            unidade="dias_corridos",
            base_legal="Resolução CODEFAT nº 957/2022 e Lei nº 7.998/1990",
        ),
        StatutoryDeadline(
            descricao="Permanência máxima na Regra de Proteção do Bolsa Família (50% do valor)",
            prazo_quantidade=assist.bolsa_familia_regra_protecao_meses,
            unidade="meses",
            base_legal="Portaria MDS nº 1.084/2025 e Lei nº 14.601/2023",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Carteira de Trabalho Digital / Emprega Brasil (Seguro-Desemprego)",
            acao=(
                "Se bloqueado por motivo de CNPJ MEI sem movimento, protocolar recurso "
                "administrativo anexando DASN-SIMEI zerada (ou CCMEI de baixa) e extratos."
            ),
            documentos_sugeridos=[
                "DASN-SIMEI zerada ou CCMEI de baixa",
                "TRCT + Requerimento SD",
                "Extratos bancários recentes",
            ],
            url_oficial="https://www.gov.br/pt-br/servicos/solicitar-o-seguro-desemprego",
        ),
        ActionStep(
            ordem=2,
            canal="CRAS / CadÚnico + Hub irmão direitos-br (Módulos CLT / Benefícios)",
            acao=(
                "Atualizar renda líquida no CadÚnico sem confundir faturamento bruto com lucro, "
                "e conferir cálculos trabalhistas/sociais complementares no direitos-br."
            ),
            documentos_sugeridos=[
                "Relatório Mensal de Receitas Brutas",
                "Comprovantes de despesas do negócio",
            ],
            url_oficial="https://vstiago.github.io/direitos-br/bolsa-familia/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC nº 123/2006 e Lei nº 8.112/1990",
            dispositivo="Art. 18-A § 4º (vedações SIMEI) e art. 117, X (servidor público federal)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Impede outro CNPJ/filial no MEI e veda comércio/gerência empresarial por "
                "servidor público federal civil da ativa."
            ),
        ),
        LegalCitation(
            norma="Lei nº 7.998/1990 & Resolução CODEFAT nº 957/2022",
            dispositivo="Art. 3º, inciso V e prazo de 120 dias para recurso administrativo",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l7998.htm",
            resumo=(
                "Proíbe cumulação de Seguro-Desemprego apenas quando há renda própria "
                "comprovada, assegurando recurso em 120 dias ao MEI inativo."
            ),
        ),
        LegalCitation(
            norma="Lei nº 14.601/2023 & Portaria MDS nº 1.191/2026",
            dispositivo=(
                "Bolsa Família e Regra de Proteção (R$ 218 / R$ 706 por "
                f"{assist.bolsa_familia_regra_protecao_meses} meses)"
            ),
            url_oficial="https://www.gov.br/mds/pt-br/acoes-e-programas/bolsa-familia",
            resumo=(
                "Permite ao MEI receber Bolsa Família pelo critério de renda per capita familiar "
                f"com transição de 50% por até {assist.bolsa_familia_regra_protecao_meses} meses."
            ),
        ),
    ]

    return ConflitosMeiResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        pode_ser_mei=pode_ser_mei,
        status_geral=status_geral,
        salario_contribuicao_mei_mensal=sm,
        salario_contribuicao_combinado_inss=sal_combinado,
        teto_inss_mensal=teto_inss,
        excede_teto_inss=excede_teto,
        excedente_teto_inss_mensal=excedente_teto,
        contribuicao_inss_das_mensal=das_inss,
        seguro_desemprego_status=sd_status,
        checklist_recurso_seguro_desemprego=checklist_sd,
        bolsa_familia_status=bf_status,
        renda_per_capita_familiar_mensal=renda_per_capita,
        limite_bolsa_familia_per_capita=bf_lim,
        limite_regra_protecao_per_capita=bf_prot,
        matriz_conflitos=matriz,
        links_direitos_br=list(_LINKS_DIREITOS_BR),
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_conflitos_mei"]
