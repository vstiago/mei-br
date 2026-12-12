"""Ferramenta 20: Parcelamento de Dividas MEI/ME (PGFN vs. 60x) & Risco Exclusao."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    CapagPgfn,
    CodigoModalidadeParcelamento,
    ModalidadeParcelamento,
    ParcelamentoDividasInput,
    ParcelamentoDividasResult,
    SimplesVsPresumidoInput,
)
from mei_br.params import StatutoryParams
from mei_br.rules.simples_vs_presumido import evaluate_simples_vs_presumido

_CAPAG_LABELS: dict[CapagPgfn, str] = {
    "a_alta": "CAPAG A (Alta - sem desconto)",
    "b_media": "CAPAG B (Media - sem desconto)",
    "c_baixa": "CAPAG C (Baixa - ate 70% sobre juros/multa/encargos)",
    "d_irrecuperavel": "CAPAG D (Irrecuperavel - ate 70% sobre juros/multa/encargos)",
}


def evaluate_parcelamento_dividas(
    inp: ParcelamentoDividasInput,
    params: StatutoryParams,
) -> ParcelamentoDividasResult:
    """Atualiza DAS em atraso, compara quitacao PGFN vs. 60x e estima salto da exclusao."""
    pcfg = params.parcelamento
    sm_val = params.salario_minimo.valor

    principal = quantize_brl(inp.valor_principal_das)
    multa_rate = min(pcfg.multa_mora_max_pct, pcfg.multa_mora_diaria_pct * Decimal(inp.dias_atraso))
    multa_mora_pct = quantize_brl(multa_rate * CEM)
    multa_mora_valor = quantize_brl(principal * multa_rate)

    selic_anual = (
        quantize_brl(inp.selic_anual_pct)
        if inp.selic_anual_pct is not None
        else pcfg.selic_anual_mora_pct
    )
    juros_selic_pct = quantize_brl((selic_anual * Decimal(inp.dias_atraso)) / Decimal("360")) + (
        Decimal("1.00")
    )
    juros_selic_valor = quantize_brl((principal * juros_selic_pct) / CEM)

    subtotal_rfb = quantize_brl(principal + multa_mora_valor + juros_selic_valor)
    encargo_legal_pgfn_sim = quantize_brl(subtotal_rfb * Decimal("0.20"))
    encargo_legal_pgfn = encargo_legal_pgfn_sim if inp.inscrito_divida_ativa_pgfn else ZERO
    divida_consolidada = quantize_brl(subtotal_rfb + encargo_legal_pgfn)
    divida_pgfn_base = quantize_brl(subtotal_rfb + encargo_legal_pgfn_sim)
    acrescimos_pgfn = max(ZERO, quantize_brl(divida_pgfn_base - principal))

    parcela_min = pcfg.parcela_minima_mei if inp.porte == "mei" else pcfg.parcela_minima_me
    limite_pv = quantize_brl(Decimal(pcfg.pgfn_pequeno_valor_limite_sm) * sm_val)

    # 1. A Vista
    mod_a_vista = ModalidadeParcelamento(
        codigo="a_vista",
        nome="Quitacao Integral A Vista (DARF/DAS)",
        elegivel=True,
        disponivel_imediatamente=True,
        observacao_elegibilidade="Disponivel na hora no PGMEI/PGDAS-D ou portal Regularize.",
        divida_base_calculo=divida_consolidada,
        desconto_estimado=ZERO,
        valor_final_estimado=divida_consolidada,
        entrada_valor=divida_consolidada,
        numero_parcelas=1,
        valor_parcela_inicial=divida_consolidada,
        economia_vs_consolidado=ZERO,
    )

    # 2. Parcelamento Ordinario Simples Nacional / MEI (ate 60x na RFB)
    ord_elegivel = not inp.inscrito_divida_ativa_pgfn
    ord_parcelas = min(pcfg.ordinario_max_parcelas, max(1, int(divida_consolidada // parcela_min)))
    ord_parcela = quantize_brl(divida_consolidada / Decimal(ord_parcelas))
    mod_ordinario = ModalidadeParcelamento(
        codigo="ordinario_simples",
        nome=f"Parcelamento Ordinario Simples (ate {pcfg.ordinario_max_parcelas}x RFB)",
        elegivel=ord_elegivel,
        disponivel_imediatamente=ord_elegivel,
        observacao_elegibilidade=(
            "Ativo no e-CAC/PGMEI enquanto o debito ainda estiver na Receita Federal."
            if ord_elegivel
            else "Indisponivel: debito ja inscrito em Divida Ativa (migrou para a PGFN)."
        ),
        divida_base_calculo=divida_consolidada,
        desconto_estimado=ZERO,
        valor_final_estimado=divida_consolidada,
        entrada_valor=ZERO,
        numero_parcelas=ord_parcelas,
        valor_parcela_inicial=ord_parcela,
        economia_vs_consolidado=ZERO,
    )

    # 3. Transacao PGFN Pequeno Valor (<= 60 SM, ate 50% desconto total + 5% entrada + 55x)
    pv_elegivel = divida_pgfn_base <= limite_pv
    pv_disp = inp.inscrito_divida_ativa_pgfn and pv_elegivel
    pv_desconto = (
        quantize_brl(divida_pgfn_base * pcfg.pgfn_pequeno_valor_desconto_max_pct)
        if pv_elegivel
        else ZERO
    )
    pv_final = quantize_brl(divida_pgfn_base - pv_desconto)
    pv_entrada = (
        quantize_brl(divida_pgfn_base * pcfg.pgfn_pequeno_valor_entrada_pct)
        if pv_elegivel
        else ZERO
    )
    pv_saldo = max(ZERO, quantize_brl(pv_final - pv_entrada))
    pv_parcelas = (
        min(pcfg.pgfn_pequeno_valor_max_parcelas, max(1, int(pv_saldo // parcela_min)))
        if pv_saldo > ZERO
        else 1
    )
    pv_parcela = quantize_brl(pv_saldo / Decimal(pv_parcelas))
    pv_econ = max(ZERO, quantize_brl(divida_consolidada - pv_final)) if pv_elegivel else ZERO
    mod_pv = ModalidadeParcelamento(
        codigo="pgfn_pequeno_valor",
        nome="Transacao PGFN Pequeno Valor (ate 60 SM / ate 50% desc.)",
        elegivel=pv_elegivel,
        disponivel_imediatamente=pv_disp,
        observacao_elegibilidade=(
            "Elegivel no Regularize PGFN (teto <= 60 SM)."
            if pv_disp
            else (
                "Requer inscricao do debito em Divida Ativa da Uniao (PGFN) "
                "e respeitar teto <= 60 SM."
                if pv_elegivel
                else f"Inelegivel: saldo com encargo PGFN excede teto de {format_brl(limite_pv)}."
            )
        ),
        divida_base_calculo=divida_pgfn_base,
        desconto_estimado=pv_desconto,
        valor_final_estimado=pv_final,
        entrada_valor=pv_entrada,
        numero_parcelas=pv_parcelas,
        valor_parcela_inicial=pv_parcela,
        economia_vs_consolidado=pv_econ,
    )

    # 4. Transacao PGFN CAPAG ME/EPP/MEI (ate 120x e ate 70% sobre juros/multas/encargos)
    has_capag_disc = inp.capacidade_pagamento_pgfn in ("c_baixa", "d_irrecuperavel")
    capag_desc = (
        quantize_brl(acrescimos_pgfn * pcfg.pgfn_capag_desconto_max_encargos_pct)
        if has_capag_disc
        else ZERO
    )
    capag_final = quantize_brl(divida_pgfn_base - capag_desc)
    capag_parcelas = min(
        pcfg.pgfn_capag_max_parcelas_me_epp, max(1, int(capag_final // parcela_min))
    )
    capag_parcela = quantize_brl(capag_final / Decimal(capag_parcelas))
    capag_econ = max(ZERO, quantize_brl(divida_consolidada - capag_final))
    capag_disp = inp.inscrito_divida_ativa_pgfn
    mod_capag = ModalidadeParcelamento(
        codigo="pgfn_capag",
        nome=f"Transacao PGFN CAPAG ME/MEI (ate {pcfg.pgfn_capag_max_parcelas_me_epp}x)",
        elegivel=True,
        disponivel_imediatamente=capag_disp,
        observacao_elegibilidade=(
            "Disponivel no portal Regularize PGFN "
            f"({_CAPAG_LABELS[inp.capacidade_pagamento_pgfn]})."
            if capag_disp
            else "Aguardando inscricao em Divida Ativa da Uniao (PGFN) para adesao por edital."
        ),
        divida_base_calculo=divida_pgfn_base,
        desconto_estimado=capag_desc,
        valor_final_estimado=capag_final,
        entrada_valor=ZERO,
        numero_parcelas=capag_parcelas,
        valor_parcela_inicial=capag_parcela,
        economia_vs_consolidado=capag_econ,
    )

    modalidades = [mod_a_vista, mod_ordinario, mod_pv, mod_capag]
    by_code: dict[CodigoModalidadeParcelamento, ModalidadeParcelamento] = {
        m.codigo: m for m in modalidades
    }
    priority_order: tuple[CodigoModalidadeParcelamento, ...] = (
        "pgfn_pequeno_valor",
        "pgfn_capag",
        "ordinario_simples",
        "a_vista",
    )
    best_mod: ModalidadeParcelamento = mod_a_vista
    best_cost: Decimal | None = None
    for code in priority_order:
        candidate = by_code[code]
        if not candidate.disponivel_imediatamente:
            continue
        if best_cost is None or candidate.valor_final_estimado < best_cost:
            best_cost = candidate.valor_final_estimado
            best_mod = candidate

    economia_maxima = max(m.economia_vs_consolidado for m in modalidades)

    # Salto tributario da Exclusao do Simples / MEI -> Lucro Presumido
    fat_m = quantize_brl(inp.faturamento_mensal_atual)
    if fat_m > ZERO:
        aliq_local = quantize_brl(inp.aliquota_iss_ou_icms_pct)
        iss_clamped = min(Decimal("5.00"), max(Decimal("2.00"), aliq_local))
        folha_m = quantize_brl(inp.folha_mensal_total)
        sp = evaluate_simples_vs_presumido(
            SimplesVsPresumidoInput(
                atividade=inp.atividade_empresa,
                faturamento_mensal=fat_m,
                rbt12_atual=None,
                folha_mensal_empregados=ZERO,
                pro_labore_mensal=folha_m,
                aliquota_iss_municipal_pct=iss_clamped,
                aliquota_icms_efetiva_pct=aliq_local,
                aliquota_rat_pct=Decimal("2.00"),
                custo_contabilidade_simples_mensal=ZERO,
                custo_contabilidade_presumido_mensal=ZERO,
            ),
            params,
        )
        custo_lp_a = sp.lucro_presumido.carga_tributaria_anual
        if inp.porte == "me":
            custo_sn_a = sp.simples_nacional.carga_tributaria_anual
        else:
            inss_mei = quantize_brl(sm_val * params.mei.inss_aliquota_geral)
            local_mei = (
                params.mei.icms_fixo
                if inp.atividade_empresa in ("comercio", "industria")
                else params.mei.iss_fixo
            )
            custo_sn_a = quantize_brl((inss_mei + local_mei) * Decimal("12"))
        salto_a = max(ZERO, quantize_brl(custo_lp_a - custo_sn_a))
    else:
        custo_sn_a = ZERO
        custo_lp_a = ZERO
        salto_a = ZERO

    prazo_reg_dias = pcfg.prazo_regularizacao_exclusao_dias

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisoria ({params.meta.version}): Selic referencial de mora "
            f"({pcfg.selic_anual_mora_pct}% a.a.) e teto de 60 SM ({format_brl(limite_pv)}) "
            "seguem parametros vigentes/PLOA ate edital PGFN vigente na data."
        )
    if inp.recebeu_termo_exclusao:
        alertas.append(
            f"URGENTE - TERMO DE EXCLUSAO RECEBIDO: voce tem {prazo_reg_dias} dias corridos "
            "apos a ciencia no DTE-SN para pagar ou parcelar todas as dividas impeditivas; "
            "caso contrario o CNPJ e excluido em 1o de janeiro."
        )
    if inp.porte == "mei":
        alertas.append(
            "DEBITOS INSS MEI ATE 13/10/2026: verifique primeiro na Ferramenta 3 (Perdao LC 238) "
            "se suas guias antigas foram alcançadas pela remissao automatica antes de parcelar."
        )
    if not inp.inscrito_divida_ativa_pgfn:
        alertas.append(
            "DEBITO AINDA NA RECEITA FEDERAL (RFB): hoje estao disponiveis apenas Quitacao A Vista "
            "ou Parcelamento Ordinario 60x sem descontos; apos inscricao em Divida Ativa incide "
            "encargo legal PGFN de 20% (DL 1.025/1969), mas liberam editais PGFN com desconto."
        )
    if inp.capacidade_pagamento_pgfn in ("a_alta", "b_media"):
        alertas.append(
            "CAPAG A ou B NA PGFN: contribuintes com capacidade alta/media nao recebem descontos "
            "de juros/multa na modalidade CAPAG tradicional (use Transacao Pequeno Valor se "
            f"debito <= {format_brl(limite_pv)})."
        )
    if salto_a > ZERO:
        alertas.append(
            f"RISCO FINANCEIRO DA EXCLUSAO DO SIMPLES: sair para o Lucro Presumido eleva sua carga "
            f"tributaria estimada em +{format_brl(salto_a)}/ano (de {format_brl(custo_sn_a)} para "
            f"{format_brl(custo_lp_a)}/ano), fora obrigacoes acessorias adicionais."
        )

    minuta_lines = [
        "MINUTA PARA O CONTADOR / PORTAL REGULARIZE - REGULARIZACAO DE DIVIDAS (ZERO-PII)",
        f"- Porte: {inp.porte.upper()} | Principal: {format_brl(principal)} | "
        f"Atraso: {inp.dias_atraso} dias",
        f"- Multa de mora ({multa_mora_pct}%): {format_brl(multa_mora_valor)} | "
        f"Juros Selic ({juros_selic_pct}%): {format_brl(juros_selic_valor)}",
        f"- Divida consolidada atual ({'PGFN +20%' if inp.inscrito_divida_ativa_pgfn else 'RFB'}): "
        f"{format_brl(divida_consolidada)}",
        f"- Modalidade indicada hoje: {best_mod.nome} -> Total estimado "
        f"{format_brl(best_mod.valor_final_estimado)} ({best_mod.numero_parcelas}x de "
        f"{format_brl(best_mod.valor_parcela_inicial)})",
        "- Termo de Exclusao ativo: "
        f"{'SIM (prazo 30 dias)' if inp.recebeu_termo_exclusao else 'Nao'}"
        f" | Salto se excluido para Presumido: +{format_brl(salto_a)}/ano",
    ]
    minuta = "\n".join(minuta_lines)

    prazos = [
        StatutoryDeadline(
            descricao="Prazo legal para regularizar debitos apos ciencia do Termo de Exclusao",
            prazo_quantidade=prazo_reg_dias,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="LC nº 123/2006 art. 31 par. 2 (evita exclusao no dia 1o de janeiro)",
        ),
        StatutoryDeadline(
            descricao="Janela anual de reopcao pelo Simples Nacional (caso seja excluido em jan)",
            prazo_quantidade=1,
            unidade="meses",
            data_limite=None,
            base_legal="LC nº 123/2006 art. 16 par. 2 (ate ultimo dia util de janeiro)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal e-CAC / Simples Nacional (.gov.br)",
            acao=(
                "Emitir diagnostico completo de pendencias (PGDAS-D, DEFIS/DASN e debitos em "
                "cobranca RFB vs. ja inscritos em PGFN) e conferir se ha Termo de Exclusao no DTE."
            ),
            documentos_sugeridos=[
                "Relatorio de Situacao Fiscal (e-CAC)",
                "Caixa Postal DTE-SN (ciencia de eventuais Termos de Exclusao)",
            ],
            url_oficial="https://cav.receita.fazenda.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Portal Regularize PGFN (.gov.br)",
            acao=(
                "Para debitos ja inscritos em Divida Ativa, consultar CAPAG oficial e editais "
                "abertos (Pequeno Valor <= 60 SM ou Transacao por Capacidade de Pagamento)."
            ),
            documentos_sugeridos=[
                "Inscricoes em Divida Ativa da Uniao e demonstrativo CAPAG no Regularize",
            ],
            url_oficial="https://www.regularize.pgfn.gov.br/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 123/2006",
            dispositivo="Arts. 17 V, 21 pars. 15-24 e 29-31 (exclusao por debitos e parcelamento)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Impede permanencia no Simples com debitos exigiveis, concede 30 dias para "
                "regularizacao apos Termo de Exclusao e disciplina o parcelamento ordinario 60x."
            ),
        ),
        LegalCitation(
            norma="Lei nº 9.430/1996",
            dispositivo="Art. 61 (multa moratoria de 0,33%/dia limitada a 20% + juros Selic)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l9430.htm",
            resumo=(
                "Define a atualizacao padrao dos tributos federais e DAS em atraso (1% no mes "
                "do pagamento + Selic acumulada + multa diaria ate 20%)."
            ),
        ),
        LegalCitation(
            norma="Lei nº 13.988/2020 e Decreto-Lei nº 1.025/1969",
            dispositivo="Transacao Tributaria PGFN (Pequeno Valor / CAPAG) e encargo legal 20%",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13988.htm",
            resumo=(
                "Autoriza descontos em creditos inscritos em Divida Ativa da Uniao (ate 50% no "
                "pequeno valor <= 60 SM ou ate 70% sobre juros/multas/encargos conforme CAPAG)."
            ),
        ),
    ]

    return ParcelamentoDividasResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte=inp.porte,
        valor_principal=principal,
        dias_atraso=inp.dias_atraso,
        multa_mora_pct=multa_mora_pct,
        multa_mora_valor=multa_mora_valor,
        juros_selic_pct=juros_selic_pct,
        juros_selic_valor=juros_selic_valor,
        encargo_legal_pgfn_valor=encargo_legal_pgfn,
        divida_consolidada_total=divida_consolidada,
        limite_pgfn_pequeno_valor=limite_pv,
        parcela_minima_legal=parcela_min,
        modalidades=modalidades,
        modalidade_recomendada=best_mod.codigo,
        economia_maxima_estimada=economia_maxima,
        custo_anual_simples_atual=custo_sn_a,
        custo_anual_lucro_presumido_se_excluido=custo_lp_a,
        salto_tributario_anual_exclusao=salto_a,
        prazo_regularizacao_exclusao_dias=prazo_reg_dias,
        minuta_contador=minuta,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_parcelamento_dividas"]
