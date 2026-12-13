"""Comandos CLI tributários e societários de MEI e ME."""

from __future__ import annotations

import click

from mei_br.cli._common import (
    ANEXO_ME_OPTIONS,
    ANEXO_TODOS_OPTIONS,
    ATIVIDADE_NANO_OPTIONS,
    ATIVIDADE_SVP_OPTIONS,
    CAPAG_PGFN_OPTIONS,
    FASE_REFORMA_OPTIONS,
    IRPF_ATIVIDADE_OPTIONS,
    MOEDA_EXPORTACAO_OPTIONS,
    PERIODICIDADE_DIST_OPTIONS,
    PLANO_INSS_AUTONOMO_OPTIONS,
    PORTE_EXPORTACAO_OPTIONS,
    PORTE_PARCELAMENTO_OPTIONS,
    parse_choice,
    parse_date,
    parse_decimal,
    print_json,
)
from mei_br.core.money import format_brl
from mei_br.engine import (
    run_exportacao_servicos,
    run_fator_r_me,
    run_irpf_mei,
    run_nanoempreendedor_mei_me,
    run_parcelamento_dividas,
    run_reforma_tributaria_me,
    run_retirada_socios_me,
    run_segregacao_pgdas,
    run_simples_vs_presumido,
)
from mei_br.models import (
    ExportacaoServicosInput,
    FatorRInput,
    IrpfMeiInput,
    NanoempreendedorInput,
    ParcelamentoDividasInput,
    ReformaTributariaMeInput,
    RetiradaSociosMeInput,
    SegregacaoPgdasInput,
    SimplesVsPresumidoInput,
)


@click.command(help="Ferramenta 7: Apura lucro isento vs. tributável do MEI no IRPF (Lei 15.270).")
@click.option(
    "--atividade",
    default="servicos",
    help="comercio_industria_carga | transporte_passageiros | servicos",
)
@click.option("--receita", default="80000.00", help="Receita bruta anual do MEI (R$).")
@click.option("--despesas", default="10000.00", help="Despesas comprovadas anuais do MEI (R$).")
@click.option(
    "--escrituracao/--sem-escrituracao",
    default=False,
    help="Informa se há escrituração contábil formal.",
)
@click.option(
    "--outros-rendimentos",
    default="0.00",
    help="Outros rendimentos tributáveis no CPF no ano (CLT, aluguel etc.).",
)
@click.option("--inss-pago", default="0.00", help="INSS oficial dedutível pago no ano (R$).")
@click.option("--dependentes", default=0, type=int, help="Número de dependentes no IRPF.")
@click.option(
    "--outras-deducoes",
    default="0.00",
    help="Outras deduções legais no modelo completo (saúde/educação).",
)
@click.option(
    "--custo-contador",
    default="2400.00",
    help="Custo anual estimado de contador para escrituração contábil (R$).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def irpf(
    atividade: str,
    receita: str,
    despesas: str,
    escrituracao: bool,
    outros_rendimentos: str,
    inss_pago: str,
    dependentes: int,
    outras_deducoes: str,
    custo_contador: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_ativ = parse_choice(atividade, IRPF_ATIVIDADE_OPTIONS, "Atividade")
    res = run_irpf_mei(
        IrpfMeiInput(
            atividade=parsed_ativ,
            receita_bruta_anual=parse_decimal(receita, "receita"),
            despesas_comprovadas_anuais=parse_decimal(despesas, "despesas"),
            possui_escrituracao_contabil=escrituracao,
            outros_rendimentos_tributaveis_anuais=parse_decimal(
                outros_rendimentos, "outros_rendimentos"
            ),
            contribuicao_previdenciaria_anual=parse_decimal(inss_pago, "inss_pago"),
            dependentes=dependentes,
            outras_deducoes_legais_anuais=parse_decimal(outras_deducoes, "outras_deducoes"),
            custo_anual_contador_escrituracao=parse_decimal(custo_contador, "custo_contador"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Lucro={format_brl(res.lucro_liquido_mei)} | "
        f"Isento={format_brl(res.parcela_isenta_mei)} | "
        f"Tributável={format_brl(res.parcela_tributavel_mei)} | "
        f"IRPF={format_brl(res.irpf_anual_devido)} (Obrigatório={res.obrigado_declarar_irpf})"
    )


@click.command(name="fator-r", help="Ferramenta 8: Otimiza Fator R >= 28% e pró-labore na ME.")
@click.option("--faturamento", default="15000.00", help="Faturamento mensal estimado (R$).")
@click.option(
    "--rbt12",
    default=None,
    help="Receita Bruta acumulada dos últimos 12 meses (padrão: 12x faturamento).",
)
@click.option(
    "--folha-12m",
    default=None,
    help="Folha de salários acumulada nos últimos 12 meses FS12 (R$).",
)
@click.option(
    "--folha-empregados",
    default="0.00",
    help="Folha mensal atual de empregados CLT (sem sócio) (R$).",
)
@click.option(
    "--pro-labore-atual",
    default=None,
    help="Pró-labore mensal base atual para comparar no Anexo V (padrão: 1 SM).",
)
@click.option("--dependentes", default=0, type=int, help="Dependentes legais no IRRF mensal.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def fator_r(
    faturamento: str,
    rbt12: str | None,
    folha_12m: str | None,
    folha_empregados: str,
    pro_labore_atual: str | None,
    dependentes: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    res = run_fator_r_me(
        FatorRInput(
            faturamento_mensal=parse_decimal(faturamento, "faturamento"),
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            folha_12m_atual=(
                parse_decimal(folha_12m, "folha_12m") if folha_12m is not None else None
            ),
            folha_empregados_mensal=parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_atual_mensal=(
                parse_decimal(pro_labore_atual, "pro_labore_atual")
                if pro_labore_atual is not None
                else None
            ),
            dependentes_irpf=dependentes,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Pró-labore ótimo={format_brl(res.pro_labore_otimo_mensal)} | "
        f"Recomendado={res.anexo_recomendado} | "
        f"Economia={format_brl(res.economia_mensal_fator_r)}/mês "
        f"({format_brl(res.economia_anual_fator_r)}/ano)"
    )


@click.command(
    name="reforma-me",
    help="Ferramenta 10: Compara Simples Unificado (DAS) vs. Híbrido (IBS/CBS por fora) na ME.",
)
@click.option("--anexo", default="anexo_3", help="anexo_1 | anexo_2 | anexo_3 | anexo_5")
@click.option("--faturamento", default="30000.00", help="Faturamento mensal estimado (R$).")
@click.option("--rbt12", default=None, help="RBT12 dos últimos 12 meses (padrão: 12x faturamento).")
@click.option("--b2b", default="80.00", help="Percentual de vendas para clientes PJ B2B (0-100).")
@click.option("--insumos", default="25.00", help="Insumos/despesas com crédito IBS/CBS (%).")
@click.option(
    "--fase",
    default="vigente_2027_2028",
    help="vigente_2027_2028 | pleno_2033",
)
@click.option("--iva", default=None, help="Alíquota IBS+CBS externa personalizada (%) (opcional).")
@click.option(
    "--contab-extra",
    default="350.00",
    help="Custo mensal adicional contábil/ERP no Regime Híbrido (R$).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def reforma_me(
    anexo: str,
    faturamento: str,
    rbt12: str | None,
    b2b: str,
    insumos: str,
    fase: str,
    iva: str | None,
    contab_extra: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_anexo = parse_choice(anexo, ANEXO_ME_OPTIONS, "Anexo")
    parsed_fase = parse_choice(fase, FASE_REFORMA_OPTIONS, "Fase")
    res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo=parsed_anexo,
            faturamento_mensal=parse_decimal(faturamento, "faturamento"),
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            percentual_vendas_b2b=parse_decimal(b2b, "b2b"),
            percentual_insumos_com_credito=parse_decimal(insumos, "insumos"),
            fase_reforma=parsed_fase,
            aliquota_iva_personalizada_pct=parse_decimal(iva, "iva") if iva is not None else None,
            custo_contabilidade_extra_hibrido_mensal=parse_decimal(contab_extra, "contab_extra"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Unificado DAS={format_brl(res.cenario_unificado_das.custo_total_empresa_mensal)} | "
        f"Híbrido={format_brl(res.cenario_hibrido_fora_das.custo_total_empresa_mensal)} | "
        f"Crédito extra B2B={format_brl(res.credito_extra_b2b_hibrido_mensal)} | "
        f"Recomendação={res.regime_recomendado}"
    )


@click.command(
    name="exportacao",
    help="Ferramenta 11: Simula exportação de serviços (MEI vs. ME), isenções PGDAS-D e IOF 0%.",
)
@click.option("--porte", default="me_anexo_3", help="mei | me_anexo_3 | me_anexo_5")
@click.option(
    "--ocupacao",
    default="",
    help="Ocupação/CNAE opcional para checar vedação do MEI no Anexo XI (ex.: programador).",
)
@click.option("--moeda", default="USD", help="USD | EUR | GBP")
@click.option("--valor", default="3000.00", help="Faturamento mensal em moeda estrangeira.")
@click.option("--cotacao", default="5.80", help="Taxa de câmbio (R$ por 1 unidade de moeda).")
@click.option("--spread", default="1.00", help="Spread cambial cobrado pelo banco/plataforma (%).")
@click.option("--tarifa", default="0.00", help="Tarifa fixa por remessa (R$).")
@click.option("--iof", default="0.00", help="IOF informado (padrão oficial exportação = 0,00%).")
@click.option(
    "--resultado-brasil",
    is_flag=True,
    help="Marca se o resultado do serviço se verifica no Brasil (perde isenções).",
)
@click.option("--rbt12", default=None, help="RBT12 dos últimos 12 meses (padrão: 12x receita BRL).")
@click.option("--pro-labore", default=None, help="Pró-labore mensal usado na ME (padrão: 1 SM).")
@click.option("--contab", default="350.00", help="Custo mensal de contabilidade na ME (R$).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def exportacao(
    porte: str,
    ocupacao: str,
    moeda: str,
    valor: str,
    cotacao: str,
    spread: str,
    tarifa: str,
    iof: str,
    resultado_brasil: bool,
    rbt12: str | None,
    pro_labore: str | None,
    contab: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_EXPORTACAO_OPTIONS, "Porte")
    parsed_moeda = parse_choice(moeda, MOEDA_EXPORTACAO_OPTIONS, "Moeda")
    res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte=parsed_porte,
            ocupacao_consulta=ocupacao,
            moeda=parsed_moeda,
            valor_mensal_moeda_estrangeira=parse_decimal(valor, "valor"),
            cotacao_cambio=parse_decimal(cotacao, "cotacao"),
            spread_cambio_pct=parse_decimal(spread, "spread"),
            tarifa_fixa_remessa_brl=parse_decimal(tarifa, "tarifa"),
            iof_cambio_pct=parse_decimal(iof, "iof"),
            resultado_verificado_no_exterior=not resultado_brasil,
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            pro_labore_mensal=(
                parse_decimal(pro_labore, "pro_labore") if pro_labore is not None else None
            ),
            custo_contabilidade_mensal=parse_decimal(contab, "contab"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Bruto={format_brl(res.receita_bruta_mensal_brl)} | "
        f"DAS exp.={format_brl(res.das_com_isencao_exportacao_mensal)} "
        f"({res.aliquota_efetiva_exportacao_pct}%) | "
        f"Economia={format_brl(res.economia_tributaria_exportacao_mensal)}/mês | "
        f"Líquido={format_brl(res.valor_liquido_mensal_brl)}/mês"
    )


@click.command(
    name="segregacao-pgdas",
    help="Ferramenta 16: Segregação PGDAS-D (Monofásicos, ICMS-ST & ISS Retido) + 5 anos.",
)
@click.option(
    "--anexo",
    default="anexo_1",
    help="anexo_1 | anexo_2 | anexo_3 | anexo_4 | anexo_5",
)
@click.option("--rbt12", default=None, help="RBT12 anual opcional (R$).")
@click.option("--normal", default="0.00", help="Receita mensal com tributação normal (R$).")
@click.option("--monofasico", default="0.00", help="Receita mensal PIS/COFINS monofásico (R$).")
@click.option("--icms-st", "icms_st", default="0.00", help="Receita mensal com ICMS-ST (R$).")
@click.option(
    "--monofasico-st",
    "monofasico_st",
    default="0.00",
    help="Receita mensal monofásico + ICMS-ST (R$).",
)
@click.option(
    "--iss-retido",
    "iss_retido",
    default="0.00",
    help="Receita mensal de serviços com ISS retido (R$).",
)
@click.option(
    "--meses-retroativos",
    default=60,
    type=int,
    help="Janela retroativa em meses (1 a 60).",
)
@click.option(
    "--honorarios-pct",
    default="0.00",
    help="Percentual estimado de honorários sobre recuperação (0 a 50).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def segregacao_pgdas(
    anexo: str,
    rbt12: str | None,
    normal: str,
    monofasico: str,
    icms_st: str,
    monofasico_st: str,
    iss_retido: str,
    meses_retroativos: int,
    honorarios_pct: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_anexo = parse_choice(anexo, ANEXO_TODOS_OPTIONS, "Anexo")
    res = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo=parsed_anexo,
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            receita_tributacao_normal_mensal=parse_decimal(normal, "normal"),
            receita_monofasico_pis_cofins_mensal=parse_decimal(monofasico, "monofasico"),
            receita_icms_st_mensal=parse_decimal(icms_st, "icms_st"),
            receita_monofasico_e_icms_st_mensal=parse_decimal(monofasico_st, "monofasico_st"),
            receita_iss_retido_mensal=parse_decimal(iss_retido, "iss_retido"),
            meses_retroativos_recuperacao=meses_retroativos,
            taxa_honorarios_recuperacao_pct=parse_decimal(honorarios_pct, "honorarios_pct"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Anexo={res.anexo} (Faixa {res.faixa_simples}) | "
        f"DAS sem segregação={format_brl(res.das_sem_segregacao_mensal)} -> "
        f"com segregação={format_brl(res.das_com_segregacao_mensal)}"
    )
    click.echo(
        f"Economia={format_brl(res.economia_mensal)}/mês "
        f"({format_brl(res.economia_anual)}/ano, -{res.reducao_carga_pct}%) | "
        f"Recuperação {res.meses_retroativos_recuperacao}m liq="
        f"{format_brl(res.recuperacao_liquida_estimada)}"
    )
    for parcela in res.parcelas:
        click.echo(
            f"- {parcela.descricao}: {format_brl(parcela.receita_mensal)} | "
            f"DAS={format_brl(parcela.das_com_segregacao_mensal)} | "
            f"economia={format_brl(parcela.economia_mensal)}"
        )


@click.command(
    name="simples-presumido",
    help="Ferramenta 17: Compara Simples Nacional (incluindo Anexo IV) vs. Lucro Presumido.",
)
@click.option(
    "--atividade",
    default="servicos_anexo_4",
    help=(
        "comercio | industria | servicos_anexo_3 | servicos_anexo_4 | "
        "servicos_anexo_5_fator_r | transporte_passageiros"
    ),
)
@click.option("--faturamento", default="30000.00", help="Faturamento mensal (R$).")
@click.option("--rbt12", default=None, help="RBT12 anual opcional (R$).")
@click.option(
    "--folha-empregados",
    default="6000.00",
    help="Folha mensal de empregados CLT (R$).",
)
@click.option("--pro-labore", default="3000.00", help="Pró-labore mensal dos sócios (R$).")
@click.option("--iss-pct", default="5.00", help="Alíquota de ISS municipal (2.00 a 5.00%).")
@click.option("--icms-pct", default="4.00", help="Alíquota efetiva de ICMS para comércio (%).")
@click.option("--rat-pct", default="2.00", help="Alíquota RAT/FAP (0.50 a 6.00%).")
@click.option(
    "--contab-simples",
    default="250.00",
    help="Custo mensal de contabilidade no Simples (R$).",
)
@click.option(
    "--contab-presumido",
    default="600.00",
    help="Custo mensal de contabilidade no Lucro Presumido (R$).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def simples_presumido(
    atividade: str,
    faturamento: str,
    rbt12: str | None,
    folha_empregados: str,
    pro_labore: str,
    iss_pct: str,
    icms_pct: str,
    rat_pct: str,
    contab_simples: str,
    contab_presumido: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_atv = parse_choice(atividade, ATIVIDADE_SVP_OPTIONS, "Atividade")
    res = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade=parsed_atv,
            faturamento_mensal=parse_decimal(faturamento, "faturamento"),
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            folha_mensal_empregados=parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_mensal=parse_decimal(pro_labore, "pro_labore"),
            aliquota_iss_municipal_pct=parse_decimal(iss_pct, "iss_pct"),
            aliquota_icms_efetiva_pct=parse_decimal(icms_pct, "icms_pct"),
            aliquota_rat_pct=parse_decimal(rat_pct, "rat_pct"),
            custo_contabilidade_simples_mensal=parse_decimal(contab_simples, "contab_simples"),
            custo_contabilidade_presumido_mensal=parse_decimal(
                contab_presumido, "contab_presumido"
            ),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Atividade={res.atividade} | Simples ({res.simples_nacional.anexo_aplicado}): "
        f"{format_brl(res.simples_nacional.custo_total_mensal)}/mês | Presumido: "
        f"{format_brl(res.lucro_presumido.custo_total_mensal)}/mês"
    )
    click.echo(
        f"Recomendado={res.regime_recomendado} | "
        f"Economia={format_brl(res.economia_mensal_melhor_regime)}/mês "
        f"({format_brl(res.economia_anual_melhor_regime)}/ano) | "
        f"Ponto equilíbrio folha={res.ponto_equilibrio_folha_receita_pct}%"
    )


@click.command(
    name="nanoempreendedor",
    help="Ferramenta 18: Compara Nanoempreendedor (LC 214/2025) vs. MEI vs. ME (Virada 2027).",
)
@click.option(
    "--atividade",
    default="servicos",
    help="servicos | comercio | motorista_entregador_app",
)
@click.option("--receita", default="42000.00", help="Receita bruta anual (R$).")
@click.option("--despesas", default="6000.00", help="Despesas comprovadas anuais (R$).")
@click.option(
    "--nf-b2b",
    is_flag=True,
    help="Indica necessidade de emitir NF PJ/CNPJ para clientes B2B.",
)
@click.option(
    "--regulamentada-ou-socio",
    is_flag=True,
    help="Marca profissão intelectual regulamentada ou participação societária.",
)
@click.option(
    "--inss-autonomo",
    default="simplificado_11",
    help="simplificado_11 | normal_20 | nenhum",
)
@click.option(
    "--anexo-me",
    default="anexo_3",
    help="anexo_1 | anexo_2 | anexo_3 | anexo_4 | anexo_5",
)
@click.option(
    "--contab-me",
    default="250.00",
    help="Custo mensal estimado de contabilidade para ME (R$).",
)
@click.option("--dependentes", default=0, type=int, help="Dependentes legais no IRPF.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def nanoempreendedor(
    atividade: str,
    receita: str,
    despesas: str,
    nf_b2b: bool,
    regulamentada_ou_socio: bool,
    inss_autonomo: str,
    anexo_me: str,
    contab_me: str,
    dependentes: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_atv = parse_choice(atividade, ATIVIDADE_NANO_OPTIONS, "Atividade")
    parsed_inss = parse_choice(inss_autonomo, PLANO_INSS_AUTONOMO_OPTIONS, "Plano INSS")
    parsed_anexo = parse_choice(anexo_me, ANEXO_TODOS_OPTIONS, "Anexo ME")
    res = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade=parsed_atv,
            receita_bruta_anual=parse_decimal(receita, "receita"),
            despesas_comprovadas_anuais=parse_decimal(despesas, "despesas"),
            precisa_emitir_nf_pj_b2b=nf_b2b,
            profissao_regulamentada_ou_socio_pj=regulamentada_ou_socio,
            plano_inss_autonomo=parsed_inss,
            anexo_me=parsed_anexo,
            custo_contabilidade_me_mensal=parse_decimal(contab_me, "contab_me"),
            dependentes_irpf=dependentes,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Atividade={res.atividade} | Recomendado={res.enquadramento_recomendado} | "
        f"Renda líquida={format_brl(res.renda_liquida_recomendada_anual)}/ano | "
        f"Economia vs. alt={format_brl(res.economia_anual_vs_melhor_alternativa_elegivel)}"
    )
    for cen in res.cenarios:
        click.echo(
            f"- {cen.titulo}: elegível={cen.elegivel} | INSS={format_brl(cen.inss_anual)} | "
            f"IRPF={format_brl(cen.irpf_anual)} | líquido={format_brl(cen.renda_liquida_anual)}"
        )


@click.command(
    name="retirada-socios",
    help="Ferramenta 19: Planeja retirada de sócios ME (pró-labore x lucros) e EI/SLU/LTDA.",
)
@click.option(
    "--atividade",
    default="servicos_anexo_3",
    help=(
        "comercio | industria | servicos_anexo_3 | servicos_anexo_4 | "
        "servicos_anexo_5_fator_r | transporte_passageiros"
    ),
)
@click.option("--faturamento", default="35000.00", help="Faturamento mensal (R$).")
@click.option("--rbt12", default=None, help="RBT12 opcional (padrão 12x faturamento).")
@click.option("--despesas", default="5000.00", help="Despesas operacionais mensais (R$).")
@click.option("--folha-empregados", default="0.00", help="Folha mensal de empregados CLT (R$).")
@click.option("--pro-labore", default=None, help="Pró-labore total mensal (padrão calculado).")
@click.option("--socios", default=1, type=int, help="Quantidade de sócios (1-10).")
@click.option("--cota-principal", default=None, help="Participação % do sócio 1 (opcional).")
@click.option(
    "--contabilidade/--sem-contabilidade",
    default=True,
    help="Possui escrituração contábil regular (DRE/Balanço)?",
)
@click.option(
    "--periodicidade",
    default="mensal",
    help="mensal | trimestral | semestral | anual_unica",
)
@click.option("--dependentes", default=0, type=int, help="Dependentes do sócio principal.")
@click.option("--outras-rendas", default="0.00", help="Outras rendas PF anuais (IRPFM).")
@click.option("--migrando-mei", is_flag=True, help="Marca transição recente de MEI para ME.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def retirada_socios(
    atividade: str,
    faturamento: str,
    rbt12: str | None,
    despesas: str,
    folha_empregados: str,
    pro_labore: str | None,
    socios: int,
    cota_principal: str | None,
    contabilidade: bool,
    periodicidade: str,
    dependentes: int,
    outras_rendas: str,
    migrando_mei: bool,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_atv = parse_choice(atividade, ATIVIDADE_SVP_OPTIONS, "Atividade")
    parsed_per = parse_choice(periodicidade, PERIODICIDADE_DIST_OPTIONS, "Periodicidade")
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade=parsed_atv,
            faturamento_mensal=parse_decimal(faturamento, "faturamento"),
            rbt12_atual=parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            despesas_operacionais_mensais=parse_decimal(despesas, "despesas"),
            folha_mensal_empregados=parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_total_mensal=(
                parse_decimal(pro_labore, "pro_labore") if pro_labore is not None else None
            ),
            quantidade_socios=socios,
            participacao_socio_principal_pct=(
                parse_decimal(cota_principal, "cota_principal")
                if cota_principal is not None
                else None
            ),
            possui_escrituracao_contabil=contabilidade,
            periodicidade_distribuicao=parsed_per,
            dependentes_socio_principal=dependentes,
            outras_rendas_pf_anuais_socio_principal=parse_decimal(outras_rendas, "outras_rendas"),
            migrando_do_mei=migrando_mei,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Anexo={res.anexo_aplicado} | "
        f"Pró-labore={format_brl(res.pro_labore_aplicado_total_mensal)} | "
        f"Lucro isento={format_brl(res.lucro_isento_total_mensal)}/mês | "
        f"Trava 50k={res.qualquer_socio_aciona_trava_50k} | "
        f"Tipo={res.natureza_juridica_recomendada.upper()}"
    )


@click.command(
    name="parcelamento",
    help="Ferramenta 20: Parcelamento MEI/ME (PGFN vs. 60x) e Risco de Exclusão Simples.",
)
@click.option("--porte", default="me", help="mei | me")
@click.option("--principal", default="18000.00", help="Principal de DAS em atraso (R$).")
@click.option("--dias-atraso", default=180, type=int, help="Dias médios de atraso (1-1825).")
@click.option("--selic", default=None, help="Taxa Selic anual (% - opcional, padrão tabela).")
@click.option("--pgfn", is_flag=True, help="Marca débito já inscrito em Dívida Ativa (PGFN).")
@click.option(
    "--capag",
    default="c_baixa",
    help="a_alta | b_media | c_baixa | d_irrecuperavel",
)
@click.option(
    "--termo-exclusao",
    is_flag=True,
    help="Indica recebimento de Termo de Exclusão no DTE-SN.",
)
@click.option("--faturamento-mensal", default="25000.00", help="Faturamento mensal atual (R$).")
@click.option(
    "--atividade",
    default="servicos_anexo_3",
    help=(
        "comercio | industria | servicos_anexo_3 | servicos_anexo_4 | "
        "servicos_anexo_5_fator_r | transporte_passageiros"
    ),
)
@click.option("--folha-mensal", default="3000.00", help="Pró-labore / folha mensal (R$).")
@click.option("--aliquota-local", default="5.00", help="Alíquota efetiva de ISS ou ICMS (%).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def parcelamento(
    porte: str,
    principal: str,
    dias_atraso: int,
    selic: str | None,
    pgfn: bool,
    capag: str,
    termo_exclusao: bool,
    faturamento_mensal: str,
    atividade: str,
    folha_mensal: str,
    aliquota_local: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_PARCELAMENTO_OPTIONS, "Porte")
    parsed_capag = parse_choice(capag, CAPAG_PGFN_OPTIONS, "CAPAG")
    parsed_atv = parse_choice(atividade, ATIVIDADE_SVP_OPTIONS, "Atividade")
    res = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte=parsed_porte,
            valor_principal_das=parse_decimal(principal, "principal"),
            dias_atraso=dias_atraso,
            selic_anual_pct=parse_decimal(selic, "selic") if selic is not None else None,
            inscrito_divida_ativa_pgfn=pgfn,
            capacidade_pagamento_pgfn=parsed_capag,
            recebeu_termo_exclusao=termo_exclusao,
            faturamento_mensal_atual=parse_decimal(faturamento_mensal, "faturamento_mensal"),
            atividade_empresa=parsed_atv,
            folha_mensal_total=parse_decimal(folha_mensal, "folha_mensal"),
            aliquota_iss_ou_icms_pct=parse_decimal(aliquota_local, "aliquota_local"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Consolidado={format_brl(res.divida_consolidada_total)} | "
        f"Indicada={res.modalidade_recomendada} | "
        f"Economia máx.={format_brl(res.economia_maxima_estimada)} | "
        f"Salto exclusão={format_brl(res.salto_tributario_anual_exclusao)}/ano"
    )
