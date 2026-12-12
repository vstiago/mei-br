"""Ferramenta 18: Nanoempreendedor (LC 214/2025) x MEI x ME (Virada 2027)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    CenarioNanoMeiMe,
    EnquadramentoNanoMeiMe,
    NanoempreendedorInput,
    NanoempreendedorResult,
)
from mei_br.params import StatutoryParams
from mei_br.rules.irpf_mei import compute_annual_irpf
from mei_br.rules.segregacao_pgdas import _select_simples_bracket_all

_PRIORITY_MAP: dict[EnquadramentoNanoMeiMe, int] = {
    "mei": 0,
    "nanoempreendedor_cpf": 1,
    "me_simples": 2,
}


def evaluate_nanoempreendedor_mei_me(
    inp: NanoempreendedorInput,
    params: StatutoryParams,
) -> NanoempreendedorResult:
    """Compara Nanoempreendedor (LC 214/2025), MEI e ME (Simples) considerando INSS e IRPF."""
    sm = params.salario_minimo.valor
    teto_inss = params.inss.teto_mensal
    nano = params.nanoempreendedor
    mei = params.mei
    sn = params.simples_nacional
    irpf_cfg = params.irpf

    receita = quantize_brl(inp.receita_bruta_anual)
    despesas = quantize_brl(inp.despesas_comprovadas_anuais)
    lucro_op = max(ZERO, quantize_brl(receita - despesas))

    limite_nano = nano.limite_anual_referencia
    limite_mei = mei.limite_anual_geral

    if inp.atividade == "motorista_entregador_app":
        receita_considerada_nano = quantize_brl(receita * nano.fator_receita_app)
        teto_bruto_efetivo_nano = quantize_brl(limite_nano / nano.fator_receita_app)
    else:
        receita_considerada_nano = receita
        teto_bruto_efetivo_nano = limite_nano

    # 1. Nanoempreendedor / CPF Autonomo
    motivos_nano: list[str] = []
    if receita_considerada_nano >= limite_nano:
        if inp.atividade == "motorista_entregador_app":
            motivos_nano.append(
                f"Receita considerada de 25% ({format_brl(receita_considerada_nano)}) não é "
                f"estritamente inferior ao teto do Nanoempreendedor ({format_brl(limite_nano)}, "
                f"bruto efetivo {format_brl(teto_bruto_efetivo_nano)}): exige inscrição no CNPJ "
                "Técnico IBS/CBS."
            )
        else:
            motivos_nano.append(
                f"Receita bruta anual ({format_brl(receita)}) não é estritamente inferior a "
                f"{format_brl(limite_nano)} (50% do teto MEI): exige inscrição no CNPJ Técnico "
                "IBS/CBS ou abertura de MEI."
            )
    if inp.profissao_regulamentada_ou_socio_pj:
        motivos_nano.append(
            "Atividade intelectual regulamentada ou participação societária veda o enquadramento "
            "como Nanoempreendedor (LC nº 214/2025 art. 26 c/c LC 123 art. 18-A §§ 4º e 4º-B)."
        )
    if inp.precisa_emitir_nf_pj_b2b:
        motivos_nano.append(
            "Necessidade de CNPJ/NF PJ para clientes B2B incompatível com dispensa de CNPJ do "
            "Nanoempreendedor (Ato Conjunto RFB/CGIBS nº 6/2026)."
        )

    if inp.plano_inss_autonomo == "nenhum":
        inss_nano = ZERO
    elif inp.plano_inss_autonomo == "simplificado_11":
        inss_nano_m = quantize_brl(sm * nano.inss_autonomo_aliquota_simplificada)
        inss_nano = quantize_brl(inss_nano_m * Decimal("12"))
    else:
        lucro_m = quantize_brl(lucro_op / Decimal("12"))
        base_inss_m = min(teto_inss, max(sm, lucro_m))
        inss_nano_m = quantize_brl(base_inss_m * nano.inss_autonomo_aliquota_normal)
        inss_nano = quantize_brl(inss_nano_m * Decimal("12"))

    irpf_nano = compute_annual_irpf(
        lucro_op,
        inss_nano,
        inp.dependentes_irpf,
        ZERO,
        irpf_cfg,
    ).imposto_devido
    custo_total_nano = quantize_brl(inss_nano + irpf_nano)
    renda_liq_nano = quantize_brl(lucro_op - custo_total_nano)
    carga_nano_pct = quantize_brl((custo_total_nano * CEM) / receita)

    cen_nano = CenarioNanoMeiMe(
        enquadramento="nanoempreendedor_cpf",
        titulo="CPF Autônomo / Nanoempreendedor (LC 214/2025)",
        elegivel=len(motivos_nano) == 0,
        motivos_inelegibilidade=motivos_nano,
        receita_bruta_anual=receita,
        despesas_anuais=despesas,
        tributos_pj_anual=ZERO,
        inss_anual=inss_nano,
        irpf_anual=irpf_nano,
        custo_contabilidade_anual=ZERO,
        custo_total_anual=custo_total_nano,
        renda_liquida_anual=renda_liq_nano,
        carga_total_pct=carga_nano_pct,
        cobertura_inss_inclusa=inp.plano_inss_autonomo != "nenhum",
    )

    # 2. MEI (SIMEI)
    motivos_mei: list[str] = []
    if inp.profissao_regulamentada_ou_socio_pj:
        motivos_mei.append(
            "Ocupação intelectual regulamentada ou condição de sócio/administrador em outra "
            "empresa é vedada no SIMEI (LC nº 123/2006 art. 18-A § 4º)."
        )
    if receita > limite_mei:
        motivos_mei.append(
            f"Receita bruta anual ({format_brl(receita)}) excede o teto do MEI na vigência "
            f"({format_brl(limite_mei)})."
        )

    inss_mei_m = quantize_brl(sm * mei.inss_aliquota_geral)
    inss_mei = quantize_brl(inss_mei_m * Decimal("12"))
    tributo_fixo_m = mei.icms_fixo if inp.atividade == "comercio" else mei.iss_fixo
    tributos_pj_mei = quantize_brl(tributo_fixo_m * Decimal("12"))

    if inp.atividade == "comercio":
        pres_rate = irpf_cfg.presuncao_comercio_industria_carga
    elif inp.atividade == "motorista_entregador_app":
        pres_rate = irpf_cfg.presuncao_transporte_passageiros
    else:
        pres_rate = irpf_cfg.presuncao_servicos

    isento_mei = min(lucro_op, quantize_brl(receita * pres_rate))
    trib_mei = max(ZERO, quantize_brl(lucro_op - isento_mei))
    irpf_mei = compute_annual_irpf(
        trib_mei,
        ZERO,
        inp.dependentes_irpf,
        ZERO,
        irpf_cfg,
    ).imposto_devido
    custo_total_mei = quantize_brl(tributos_pj_mei + inss_mei + irpf_mei)
    renda_liq_mei = quantize_brl(lucro_op - custo_total_mei)
    carga_mei_pct = quantize_brl((custo_total_mei * CEM) / receita)

    cen_mei = CenarioNanoMeiMe(
        enquadramento="mei",
        titulo="MEI (Simples SIMEI)",
        elegivel=len(motivos_mei) == 0,
        motivos_inelegibilidade=motivos_mei,
        receita_bruta_anual=receita,
        despesas_anuais=despesas,
        tributos_pj_anual=tributos_pj_mei,
        inss_anual=inss_mei,
        irpf_anual=irpf_mei,
        custo_contabilidade_anual=ZERO,
        custo_total_anual=custo_total_mei,
        renda_liquida_anual=renda_liq_mei,
        carga_total_pct=carga_mei_pct,
        cobertura_inss_inclusa=True,
    )

    # 3. ME (Simples Nacional)
    _, faixa_me = _select_simples_bracket_all(receita, inp.anexo_me, params)
    das_anual_me = max(ZERO, quantize_brl(receita * faixa_me.aliquota) - faixa_me.deducao)
    pro_labore_m = sm
    pro_labore_a = quantize_brl(pro_labore_m * Decimal("12"))
    inss_me_m = quantize_brl(pro_labore_m * sn.inss_pro_labore_aliquota)
    inss_me = quantize_brl(inss_me_m * Decimal("12"))
    cpp_me = (
        quantize_brl(quantize_brl(pro_labore_m * sn.anexo_4_cpp_patronal_fora_das) * Decimal("12"))
        if inp.anexo_me == "anexo_4"
        else ZERO
    )
    tributos_pj_me = quantize_brl(das_anual_me + cpp_me)
    irpf_me = compute_annual_irpf(
        pro_labore_a,
        inss_me,
        inp.dependentes_irpf,
        ZERO,
        irpf_cfg,
    ).imposto_devido
    contab_me = quantize_brl(quantize_brl(inp.custo_contabilidade_me_mensal) * Decimal("12"))
    custo_total_me = quantize_brl(tributos_pj_me + inss_me + irpf_me + contab_me)
    renda_liq_me = quantize_brl(lucro_op - custo_total_me)
    carga_me_pct = quantize_brl((custo_total_me * CEM) / receita)

    cen_me = CenarioNanoMeiMe(
        enquadramento="me_simples",
        titulo="ME (Simples Nacional)",
        elegivel=True,
        motivos_inelegibilidade=[],
        receita_bruta_anual=receita,
        despesas_anuais=despesas,
        tributos_pj_anual=tributos_pj_me,
        inss_anual=inss_me,
        irpf_anual=irpf_me,
        custo_contabilidade_anual=contab_me,
        custo_total_anual=custo_total_me,
        renda_liquida_anual=renda_liq_me,
        carga_total_pct=carga_me_pct,
        cobertura_inss_inclusa=True,
    )

    cenarios = [cen_nano, cen_mei, cen_me]
    elegiveis = [c for c in cenarios if c.elegivel]
    ordered_elig = sorted(elegiveis, key=lambda c: _PRIORITY_MAP[c.enquadramento])
    best = ordered_elig[0]
    for cand in ordered_elig[1:]:
        if cand.renda_liquida_anual > best.renda_liquida_anual:
            best = cand

    other_liquids = [
        c.renda_liquida_anual for c in elegiveis if c.enquadramento != best.enquadramento
    ]
    economia_vs_alt = (
        max(ZERO, quantize_brl(best.renda_liquida_anual - max(other_liquids)))
        if other_liquids
        else ZERO
    )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisória ({params.meta.version}): projeta teto MEI de "
            f"{format_brl(limite_mei)}/ano (LC nº 238/2026) e limite do Nanoempreendedor em 50% "
            f"({format_brl(limite_nano)}/ano) frente à base vigente de R$ 40.500,00 sobre "
            "R$ 81 mil."
        )
    if not nano.vigente:
        alertas.append(
            "TRANSICÃO IBS/CBS INICIA EM 2027: em 2026 ainda não há cobrança efetiva de IBS/CBS "
            "para PF, mas o Ato Conjunto RFB/CGIBS nº 6/2026 já dispensa o Nanoempreendedor do "
            "CNPJ Técnico IBS/CBS até 31/12/2028."
        )
    if inp.atividade == "motorista_entregador_app":
        alertas.append(
            f"REGRA DOS 25% PARA MOTORISTA/ENTREGADOR DE APP (LC 214 art. 26 § 10): para o teto do "
            f"Nanoempreendedor conta apenas 25% do valor bruto (elevando o teto bruto efetivo "
            f"para {format_brl(teto_bruto_efetivo_nano)}/ano). ATENÇÃO: esse fator de 25% NÃO se "
            "aplica ao IRPF/Carnê-Leão, onde transporte de passageiros/carga possui presunção "
            "própria (Lei nº 7.713/1988 art. 9º) ou livro-caixa de despesas."
        )
    if inp.plano_inss_autonomo == "nenhum":
        alertas.append(
            "NANOEMPREENDEDOR SEM COBERTURA DO INSS: ao contrário do MEI (que recolhe 5% no DAS e "
            "garante aposentadoria por idade, incapacidade e salário-maternidade), atuar apenas "
            "como Nanoempreendedor no CPF sem guia GPS própria deixa você descoberto no INSS."
        )
    if receita_considerada_nano == limite_nano:
        alertas.append(
            "REGRA ESTRITA (< 50%): a receita considerada "
            f"({format_brl(receita_considerada_nano)}) "
            f"é exatamente igual ao limite ({format_brl(limite_nano)}). A lei exige receita "
            "ESTRITAMENTE INFERIOR ao teto - atingindo o valor exato, perde-se o enquadramento "
            "como Nanoempreendedor."
        )
    if inp.precisa_emitir_nf_pj_b2b:
        alertas.append(
            "EXIGÊNCIA B2B DE CNPJ / NOTA FISCAL: clientes Pessoa Jurídica geralmente exigem NFS-e "
            "ou NF-e vinculada a CNPJ ativo; nesse caso o MEI ou a ME supera a atuação no CPF."
        )
    alertas.append(
        "OBRIGAÇÕES DE PESSOA FÍSICA NO CPF: a isenção de IBS/CBS do Nanoempreendedor não afasta "
        "o Carnê-Leão/DIRPF (Lei nº 15.270/2025 isenta até R$ 5.000/mês), eventual Receita Saúde "
        "para profissionais liberais e a verificação de ISS autônomo na prefeitura."
    )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Dispensa temporária de inscrição no CNPJ Técnico e emissão de documentos "
                "fiscais do IBS/CBS para o Nanoempreendedor"
            ),
            prazo_quantidade=2028,
            unidade="anos",
            base_legal="Ato Conjunto RFB/CGIBS nº 6/2026 (efeitos até 31/12/2028)",
        ),
        StatutoryDeadline(
            descricao="Entrega anual da DASN-SIMEI (MEI) e DIRPF (CPF) quando obrigado",
            prazo_quantidade=5,
            unidade="meses",
            base_legal="Resolução CGSN nº 140/2018 art. 109 e IN RFB nº 2.312/2026 (até 31/05)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Calculadora / Meu Imposto de Renda & Portal do Empreendedor (.gov.br)",
            acao=(
                "Monitorar receita bruta mensal no CPF (incluindo todas as plataformas digitais) "
                "para verificar se permanece estritamente abaixo de 50% do teto MEI ou se compensa "
                "formalizar MEI gratuito com INSS de 5% e CNPJ."
            ),
            documentos_sugeridos=[
                "Informes anuais ou extratos de plataformas digitais",
                "Comprovantes de despesas dedutíveis no livro-caixa PF",
                "Recibos de clientes PJ / PF",
            ],
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
        ),
        ActionStep(
            ordem=2,
            canal="Meu INSS / Guia da Previdência Social (GPS 1163 ou 1007)",
            acao=(
                "Se optar por atuar como autônomo/Nanoempreendedor sem MEI, manter recolhimento "
                "mensal via GPS (código 1163 de 11% ou 1007 de 20%) para não perder qualidade de "
                "segurado."
            ),
            documentos_sugeridos=["Comprovantes mensais de pagamento da GPS ou DAS-MEI"],
            url_oficial="https://meu.inss.gov.br/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 214/2025 e Ato Conjunto RFB/CGIBS nº 6/2026",
            dispositivo="Art. 26, IV, §§ 1º e 10 e dispensa de CNPJ Técnico até 31/12/2028",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
            resumo=(
                "Define o Nanoempreendedor (receita bruta inferior a 50% do teto MEI, sem adesão "
                "ao SIMEI e considerando 25% em apps de transporte/entrega) como não contribuinte "
                "de IBS e CBS."
            ),
        ),
        LegalCitation(
            norma="Lei Complementar nº 123/2006 (art. 18-A) e Lei nº 15.270/2025",
            dispositivo="Enquadramento SIMEI (5% INSS) e tabela anual IRPF (isenção R$ 60 mil)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Regula limites/impedimentos do MEI e aplica redução de IRPF até R$ 60 mil anuais "
                "(transição até R$ 88,2 mil) na comparação CPF vs. PJ."
            ),
        ),
        LegalCitation(
            norma="Lei nº 8.212/1991 (art. 21)",
            dispositivo="Contribuinte individual (20% padrão / 11% plano simplificado s/ 1 SM)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm",
            resumo=(
                "Estabelece alíquotas previdenciárias do autônomo no CPF em contraste com a "
                "alíquota reduzida de 5% do MEI no DAS."
            ),
        ),
    ]

    return NanoempreendedorResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        atividade=inp.atividade,
        nanoempreendedor_vigente_na_data=nano.vigente,
        limite_nanoempreendedor_anual=limite_nano,
        teto_bruto_efetivo_nano_anual=teto_bruto_efetivo_nano,
        receita_considerada_nano_anual=receita_considerada_nano,
        limite_mei_anual=limite_mei,
        cenarios=cenarios,
        enquadramento_recomendado=best.enquadramento,
        renda_liquida_recomendada_anual=best.renda_liquida_anual,
        economia_anual_vs_melhor_alternativa_elegivel=economia_vs_alt,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_nanoempreendedor_mei_me"]
