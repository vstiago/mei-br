"""Ferramenta 17: Simples Nacional (incluindo Anexo IV) x Lucro Presumido."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesTodos,
    AtividadeSimplesVsPresumido,
    RegimeRecomendadoSp,
    ResumoLucroPresumidoSp,
    ResumoSimplesNacionalSp,
    SimplesVsPresumidoInput,
    SimplesVsPresumidoResult,
)
from mei_br.params import StatutoryParams
from mei_br.rules.segregacao_pgdas import _select_simples_bracket_all

_ATIVIDADE_LABELS: dict[AtividadeSimplesVsPresumido, str] = {
    "comercio": "Comércio (Anexo I)",
    "industria": "Indústria (Anexo II)",
    "servicos_anexo_3": "Serviços Gerais (Anexo III)",
    "servicos_anexo_4": "Serviços Anexo IV (construção, limpeza, vigilância, advocacia)",
    "servicos_anexo_5_fator_r": "Serviços Intelectuais / TI / Saúde (Anexo V ou III via Fator R)",
    "transporte_passageiros": "Transporte Municipal / Metropolitano de Passageiros",
}

_ANEXO_NAMES: dict[AnexoSimplesTodos, str] = {
    "anexo_1": "Anexo I",
    "anexo_2": "Anexo II",
    "anexo_3": "Anexo III",
    "anexo_4": "Anexo IV",
    "anexo_5": "Anexo V",
}


def _fmt_pct_br(value: Decimal) -> str:
    return f"{quantize_brl(value)}".replace(".", ",") + "%"


def evaluate_simples_vs_presumido(
    inp: SimplesVsPresumidoInput,
    params: StatutoryParams,
) -> SimplesVsPresumidoResult:
    """Compara Simples Nacional (Anexos I-V / Anexo IV c/ CPP fora do DAS) vs. Lucro Presumido."""
    sn = params.simples_nacional
    lp = params.lucro_presumido

    fat_m = quantize_brl(inp.faturamento_mensal)
    rbt12 = (
        quantize_brl(inp.rbt12_atual)
        if inp.rbt12_atual is not None
        else quantize_brl(fat_m * Decimal("12"))
    )
    folha_emp = quantize_brl(inp.folha_mensal_empregados)
    pro_labore = quantize_brl(inp.pro_labore_mensal)
    folha_total = quantize_brl(folha_emp + pro_labore)
    razao_folha_pct = quantize_brl((folha_total * CEM) / fat_m)

    iss_pct = quantize_brl(inp.aliquota_iss_municipal_pct)
    icms_pct = quantize_brl(inp.aliquota_icms_efetiva_pct)
    rat_pct = quantize_brl(inp.aliquota_rat_pct)
    contab_sn = quantize_brl(inp.custo_contabilidade_simples_mensal)
    contab_lp = quantize_brl(inp.custo_contabilidade_presumido_mensal)

    simples_elegivel = rbt12 <= sn.teto_anual_simples
    acima_sublimite = rbt12 > sn.sublimite_iss_icms

    fator_r_atingido = folha_total >= (fat_m * sn.fator_r_minimo)
    if inp.atividade == "comercio":
        anexo_aplicado: AnexoSimplesTodos = "anexo_1"
    elif inp.atividade == "industria":
        anexo_aplicado = "anexo_2"
    elif inp.atividade in ("servicos_anexo_3", "transporte_passageiros"):
        anexo_aplicado = "anexo_3"
    elif inp.atividade == "servicos_anexo_4":
        anexo_aplicado = "anexo_4"
    else:
        anexo_aplicado = "anexo_3" if fator_r_atingido else "anexo_5"

    faixa_num, faixa = _select_simples_bracket_all(rbt12, anexo_aplicado, params)
    das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa.aliquota) - faixa.deducao)
    aliq_nominal_pct = quantize_brl(faixa.aliquota * CEM)
    aliq_efetiva_das_pct = quantize_brl((das_anual_rbt12 * CEM) / rbt12)
    das_mensal = quantize_brl((fat_m * das_anual_rbt12) / rbt12)

    is_mercadoria = inp.atividade in ("comercio", "industria")
    tributo_indireto_tipo: Literal["ISS", "ICMS"] = "ICMS" if is_mercadoria else "ISS"
    taxa_indireta_pct = icms_pct if is_mercadoria else iss_pct
    tributo_indireto_fora_das = (
        quantize_brl((fat_m * taxa_indireta_pct) / CEM) if acima_sublimite else ZERO
    )

    if anexo_aplicado == "anexo_4":
        cpp_sn = quantize_brl(folha_total * sn.anexo_4_cpp_patronal_fora_das)
        rat_sn = quantize_brl((folha_emp * rat_pct) / CEM)
    else:
        cpp_sn = ZERO
        rat_sn = ZERO

    encargos_sn = quantize_brl(cpp_sn + rat_sn)
    carga_sn_m = quantize_brl(das_mensal + tributo_indireto_fora_das + encargos_sn)
    carga_sn_a = quantize_brl(carga_sn_m * Decimal("12"))
    aliq_carga_sn_pct = quantize_brl((carga_sn_m * CEM) / fat_m)
    custo_total_sn_m = quantize_brl(carga_sn_m + contab_sn)
    custo_total_sn_a = quantize_brl(custo_total_sn_m * Decimal("12"))

    resumo_sn = ResumoSimplesNacionalSp(
        elegivel=simples_elegivel,
        anexo_aplicado=anexo_aplicado,
        faixa_simples=faixa_num,
        acima_sublimite_iss_icms=acima_sublimite,
        aliquota_nominal_pct=aliq_nominal_pct,
        aliquota_efetiva_das_pct=aliq_efetiva_das_pct,
        das_mensal=das_mensal,
        tributo_indireto_fora_das_mensal=tributo_indireto_fora_das,
        cpp_patronal_fora_das_mensal=cpp_sn,
        rat_fora_das_mensal=rat_sn,
        encargos_folha_mensal=encargos_sn,
        carga_tributaria_mensal=carga_sn_m,
        carga_tributaria_anual=carga_sn_a,
        aliquota_carga_tributaria_efetiva_pct=aliq_carga_sn_pct,
        custo_contabilidade_mensal=contab_sn,
        custo_total_mensal=custo_total_sn_m,
        custo_total_anual=custo_total_sn_a,
    )

    # Lucro Presumido
    if is_mercadoria:
        pres_irpj = lp.presuncao_irpj_comercio
        pres_csll = lp.presuncao_csll_comercio
    elif inp.atividade == "transporte_passageiros":
        pres_irpj = lp.presuncao_irpj_transporte_passageiros
        pres_csll = lp.presuncao_csll_comercio
    else:
        pres_irpj = lp.presuncao_irpj_servicos
        pres_csll = lp.presuncao_csll_servicos

    pres_irpj_pct = quantize_brl(pres_irpj * CEM)
    pres_csll_pct = quantize_brl(pres_csll * CEM)
    base_irpj = quantize_brl(fat_m * pres_irpj)
    irpj_base = quantize_brl(base_irpj * lp.aliquota_irpj)
    excesso_adic = max(ZERO, quantize_brl(base_irpj - lp.adicional_irpj_limite_mensal))
    irpj_adic = quantize_brl(excesso_adic * lp.adicional_irpj_aliquota)
    base_csll = quantize_brl(fat_m * pres_csll)
    csll = quantize_brl(base_csll * lp.aliquota_csll)
    pis = quantize_brl(fat_m * lp.aliquota_pis)
    cofins = quantize_brl(fat_m * lp.aliquota_cofins)
    tributo_indireto_lp = quantize_brl((fat_m * taxa_indireta_pct) / CEM)
    tributos_receita_lp = quantize_brl(
        irpj_base + irpj_adic + csll + pis + cofins + tributo_indireto_lp
    )

    cpp_lp = quantize_brl(folha_total * lp.cpp_patronal_folha)
    rat_lp = quantize_brl((folha_emp * rat_pct) / CEM)
    terceiros_lp = quantize_brl(folha_emp * lp.terceiros_sistema_s_padrao)
    encargos_lp = quantize_brl(cpp_lp + rat_lp + terceiros_lp)
    carga_lp_m = quantize_brl(tributos_receita_lp + encargos_lp)
    carga_lp_a = quantize_brl(carga_lp_m * Decimal("12"))
    aliq_carga_lp_pct = quantize_brl((carga_lp_m * CEM) / fat_m)
    custo_total_lp_m = quantize_brl(carga_lp_m + contab_lp)
    custo_total_lp_a = quantize_brl(custo_total_lp_m * Decimal("12"))

    resumo_lp = ResumoLucroPresumidoSp(
        presuncao_irpj_pct=pres_irpj_pct,
        presuncao_csll_pct=pres_csll_pct,
        base_presumida_irpj_mensal=base_irpj,
        irpj_base_mensal=irpj_base,
        irpj_adicional_mensal=irpj_adic,
        csll_mensal=csll,
        pis_mensal=pis,
        cofins_mensal=cofins,
        tributo_indireto_tipo=tributo_indireto_tipo,
        tributo_indireto_mensal=tributo_indireto_lp,
        tributos_sobre_receita_mensal=tributos_receita_lp,
        cpp_patronal_mensal=cpp_lp,
        rat_mensal=rat_lp,
        terceiros_sistema_s_mensal=terceiros_lp,
        encargos_folha_mensal=encargos_lp,
        carga_tributaria_mensal=carga_lp_m,
        carga_tributaria_anual=carga_lp_a,
        aliquota_carga_tributaria_efetiva_pct=aliq_carga_lp_pct,
        custo_contabilidade_mensal=contab_lp,
        custo_total_mensal=custo_total_lp_m,
        custo_total_anual=custo_total_lp_a,
    )

    ponto_eq: Decimal | None
    if not simples_elegivel:
        regime_rec: RegimeRecomendadoSp = "lucro_presumido"
        econ_m = ZERO
        econ_a = ZERO
        ponto_eq = None
    else:
        if custo_total_sn_m < custo_total_lp_m:
            regime_rec = "simples_nacional"
            econ_m = quantize_brl(custo_total_lp_m - custo_total_sn_m)
        elif custo_total_lp_m < custo_total_sn_m:
            regime_rec = "lucro_presumido"
            econ_m = quantize_brl(custo_total_sn_m - custo_total_lp_m)
        else:
            regime_rec = "empate_tecnico"
            econ_m = ZERO
        econ_a = quantize_brl(econ_m * Decimal("12"))

        base_sn = quantize_brl(das_mensal + tributo_indireto_fora_das + contab_sn)
        base_lp = quantize_brl(tributos_receita_lp + contab_lp)
        diff_base = quantize_brl(base_sn - base_lp)
        if diff_base <= ZERO:
            ponto_eq = ZERO
        else:
            if anexo_aplicado == "anexo_4":
                delta_bp4 = int(lp.terceiros_sistema_s_padrao * Decimal("10000"))
            else:
                delta_bp4 = int(
                    (lp.cpp_patronal_folha + lp.terceiros_sistema_s_padrao) * Decimal("10000")
                ) + int(rat_pct * CEM)
            ponto_eq = quantize_brl((diff_base * Decimal("1000000")) / (fat_m * Decimal(delta_bp4)))

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisória ({params.meta.version}): alíquotas do Simples Nacional e do "
            "Lucro Presumido refletem a legislação vigente até consolidação da transição IBS/CBS."
        )
    if not simples_elegivel:
        alertas.append(
            f"FORA DO TETO DO SIMPLES NACIONAL ({format_brl(sn.teto_anual_simples)}): a RBT12 "
            f"de {format_brl(rbt12)} impede a opção pelo Simples Nacional, restando o Lucro "
            f"Presumido (teto de {format_brl(lp.teto_anual_faturamento)}/ano) ou Lucro Real."
        )
    elif acima_sublimite:
        alertas.append(
            f"ACIMA DO SUBLIMITE ESTADUAL/MUNICIPAL ({format_brl(sn.sublimite_iss_icms)}): no "
            f"Simples Nacional, o {tributo_indireto_tipo} deixa de integrar o DAS e passa a ser "
            "recolhido por fora conforme a alíquota municipal/estadual."
        )
    if inp.atividade == "servicos_anexo_4":
        alertas.append(
            "ANEXO IV (EX-MEI EM CONSTRUÇÃO, LIMPEZA, VIGILÂNCIA OU ADVOCACIA): diferente dos "
            "demais anexos do Simples, a empresa no Anexo IV recolhe 20% de CPP patronal + RAT "
            "por fora do DAS (LC 123 art. 18 § 5º-C), mas permanece ISENTA dos 5,8% de Terceiros "
            "/ Sistema S (LC 123 art. 13 § 3º), vantagem mantida frente ao Lucro Presumido."
        )
    if inp.atividade == "servicos_anexo_5_fator_r":
        if fator_r_atingido:
            alertas.append(
                f"FATOR R ATINGIDO ({_fmt_pct_br(razao_folha_pct)} >= 28,00%): a atividade foi "
                "enquadrada no Anexo III no Simples Nacional. Use a Ferramenta 8 (Fator R) para "
                "calibrar o pró-labore mínimo com isenção de IRRF da Lei nº 15.270/2025."
            )
        else:
            alertas.append(
                f"FATOR R ABAIXO DE 28% ({_fmt_pct_br(razao_folha_pct)}): sem atingir 28% de "
                "folha + pró-labore sobre o faturamento, o Simples aplica o Anexo V (mais caro). "
                "Simule o ajuste de pró-labore na Ferramenta 8 (Fator R) antes de migrar para o "
                "Lucro Presumido."
            )
    if irpj_adic > ZERO:
        alertas.append(
            f"ADICIONAL DE 10% DE IRPJ NO PRESUMIDO: a base presumida mensal "
            f"({format_brl(base_irpj)}) ultrapassou {format_brl(lp.adicional_irpj_limite_mensal)}, "
            f"gerando adicional de {format_brl(irpj_adic)}/mês (Lei nº 9.430/1996)."
        )
    if inp.atividade == "industria":
        alertas.append(
            "INDÚSTRIA NO LUCRO PRESUMIDO: considere separadamente eventual IPI sobre produtos "
            "industrializados e o efeito de créditos não cumulativos se o porte exigir Lucro Real."
        )

    alertas.append(
        "JANELA ANUAL DE OPÇÃO EM JANEIRO: a mudança de regime entre Simples Nacional e Lucro "
        "Presumido deve ser formalizada até o último dia útil de janeiro e vale de forma "
        "irretratável para todo o ano-calendário (LC nº 123/2006, art. 16 § 2º)."
    )
    alertas.append(
        "REFORMA TRIBUTÁRIA 2027+ (LC 214/2025): se seus clientes forem majoritariamente PJ "
        "(B2B), avalie na Ferramenta 10 (/reforma-tributaria-me/) o impacto do crédito de IBS/CBS "
        "no Simples Híbrido vs. Lucro Presumido."
    )
    if params.meta.version in ("2026-10", "2027-01"):
        alertas.append(
            "FIM DO REGIME DE CAIXA NO SIMPLES NACIONAL (Res. CGSN nº 196/2026, art. 144-C): "
            "ME/EPP que adotavam Regime de Caixa em 2026 devem reconhecer os recebíveis pendentes "
            "no fechamento de dezembro/2026; a partir de 2027 vigora apenas o Regime de "
            "Competência."
        )

    ativ_label = _ATIVIDADE_LABELS[inp.atividade]
    anexo_str = _ANEXO_NAMES[anexo_aplicado]
    rec_label = (
        "Simples Nacional"
        if regime_rec == "simples_nacional"
        else ("Lucro Presumido" if regime_rec == "lucro_presumido" else "Empate Técnico")
    )
    eq_str = (
        f"{_fmt_pct_br(ponto_eq)} da folha sobre o faturamento"
        if ponto_eq is not None
        else "N/A (RBT12 acima do teto de R$ 4,8 milhões)"
    )

    minuta_contador = "\n".join(
        [
            "ASSUNTO: Planejamento Tributário Anual - Simples Nacional vs. Lucro Presumido",
            "",
            "Ao(À) Contador(a) Responsável - [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
            "",
            f"Solicito validação do regime tributário para {ativ_label}:",
            f"- Faturamento mensal analisado: {format_brl(fat_m)} (RBT12: {format_brl(rbt12)})",
            f"- Folha empregados: {format_brl(folha_emp)} | Pró-labore: {format_brl(pro_labore)} "
            f"(Razão folha/receita: {_fmt_pct_br(razao_folha_pct)})",
            f"- Simples Nacional ({anexo_str}, faixa {faixa_num}): DAS {format_brl(das_mensal)} + "
            f"CPP/RAT fora DAS {format_brl(encargos_sn)} + contabilidade {format_brl(contab_sn)} "
            f"= {format_brl(custo_total_sn_m)}/mês ({format_brl(custo_total_sn_a)}/ano, "
            f"carga {_fmt_pct_br(aliq_carga_sn_pct)})",
            f"- Lucro Presumido ({tributo_indireto_tipo} {_fmt_pct_br(taxa_indireta_pct)}): "
            f"tributos s/ receita {format_brl(tributos_receita_lp)} + folha c/ Terceiros "
            f"{format_brl(encargos_lp)} + contabilidade {format_brl(contab_lp)} = "
            f"{format_brl(custo_total_lp_m)}/mês ({format_brl(custo_total_lp_a)}/ano, "
            f"carga {_fmt_pct_br(aliq_carga_lp_pct)})",
            f"- Regime indicado na simulação: {rec_label} (economia de {format_brl(econ_m)}/mês | "
            f"{format_brl(econ_a)}/ano)",
            f"- Ponto de equilíbrio estimado: {eq_str}",
            "",
            "Pedidos objetivos:",
            "1. Conferir eventual variação na alíquota de ISS municipal ou crédito real de ICMS;",
            "2. Confirmar se haverá transferência de crédito B2B ou retenções na fonte relevantes;",
            "3. Formalizar a opção definitiva até o último dia útil de janeiro, se vantajosa.",
        ]
    )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Prazo anual para opção ou exclusão voluntária do Simples Nacional "
                "(efeitos irretratáveis no ano-calendário)"
            ),
            prazo_quantidade=1,
            unidade="meses",
            base_legal="LC nº 123/2006, art. 16 § 2º e Res. CGSN nº 140/2018 (até 31 de janeiro)",
        ),
        StatutoryDeadline(
            descricao="Vencimento mensal do DAS (PGDAS-D) e das contribuições de folha (DCTFWeb)",
            prazo_quantidade=20,
            unidade="dias_corridos",
            base_legal="Resolução CGSN nº 140/2018, art. 40 e Lei nº 8.212/1991",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal do Simples Nacional / e-CAC",
            acao=(
                "Levantar RBT12 efetiva, folhas dos últimos 12 meses e margem real antes do fim "
                "de janeiro para decidir entre Simples Nacional e Lucro Presumido."
            ),
            documentos_sugeridos=[
                "Extrato PGDAS-D / RBT12",
                "Folha eSocial + guias DCTFWeb",
                "Alíquota exata de ISS ou regime estadual de ICMS",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=2,
            canal="Simulador de Fator R & Reforma Tributária (Ferramentas 8 e 10)",
            acao=(
                "Caso esteja no Anexo V ou atenda clientes PJ (B2B), simular pró-labore ótimo de "
                "28% e transferência de crédito IBS/CBS em 2027+ antes de alterar o regime."
            ),
            documentos_sugeridos=[
                "Projeção de faturamento B2B vs. B2C",
                "Contrato social e CNAEs cadastrados no CNPJ",
            ],
            url_oficial="https://vstiago.github.io/mei-br/reforma-tributaria-me/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 123/2006 (Simples Nacional)",
            dispositivo="Art. 13 § 3º (isenção Sistema S), art. 16 § 2º e art. 18 §§ 5º-C e 5º-J",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Fixa CPP patronal fora do DAS no Anexo IV com isenção de 5,8% de Terceiros, "
                "regra do Fator R (28%) e prazo de opção anual em janeiro."
            ),
        ),
        LegalCitation(
            norma="Leis nº 9.249/1995 (arts. 15 e 20), 9.430/1996 e 9.718/1998",
            dispositivo="Presunção 8%/12%/16%/32%, IRPJ 15% + adicional 10%, CSLL 9% e PIS/COFINS",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l9249.htm",
            resumo=(
                "Define bases presumidas e alíquotas do Lucro Presumido, além do adicional de "
                "10% de IRPJ sobre parcela mensal acima de R$ 20.000,00."
            ),
        ),
        LegalCitation(
            norma="Lei nº 8.212/1991 (art. 22) e LC nº 116/2003",
            dispositivo="CPP 20%, RAT, Terceiros (5,8%) e ISS municipal (2% a 5%)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
            resumo=(
                "Estabelece encargos previdenciários patronais sobre folha no Lucro Presumido e "
                "faixa legal do ISS municipal."
            ),
        ),
    ]

    return SimplesVsPresumidoResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        atividade=inp.atividade,
        faturamento_mensal=fat_m,
        rbt12_utilizada=rbt12,
        folha_total_mensal=folha_total,
        razao_folha_receita_pct=razao_folha_pct,
        simples_nacional=resumo_sn,
        lucro_presumido=resumo_lp,
        regime_recomendado=regime_rec,
        economia_mensal_melhor_regime=econ_m,
        economia_anual_melhor_regime=econ_a,
        ponto_equilibrio_folha_receita_pct=ponto_eq,
        minuta_contador=minuta_contador,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_simples_vs_presumido"]
