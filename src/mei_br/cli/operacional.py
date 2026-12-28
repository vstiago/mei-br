"""Comandos CLI operacionais, previdenciários, trabalhistas e financeiros."""

from __future__ import annotations

import click

from mei_br.cli._common import (
    ATIVIDADE_EXPORTACAO_PRODUTOS_OPTIONS,
    BASE_DIFAL_OPTIONS,
    DESTINACAO_IMPORTACAO_OPTIONS,
    ESTRATEGIA_NF_PF_OPTIONS,
    FASE_REFORMA_EXPORTACAO_OPTIONS,
    FASE_REFORMA_IMPORTACAO_OPTIONS,
    FASE_REFORMA_OPTIONS,
    MODALIDADE_EXPORTACAO_OPTIONS,
    MODALIDADE_IMPORTACAO_OPTIONS,
    MOEDA_EXPORTACAO_PRODUTOS_OPTIONS,
    MOEDA_IMPORTACAO_OPTIONS,
    OPERACAO_GUIA_OPTIONS,
    PORTE_CALENDARIO_OPTIONS,
    PORTE_CREDITO_OPTIONS,
    PORTE_UE_OPTIONS,
    REGIME_EMPREGADOR_OPTIONS,
    REGIME_EXPORTACAO_PRODUTOS_OPTIONS,
    REGIME_IMPORTACAO_OPTIONS,
    REGIME_SPLIT_OPTIONS,
    SEXO_PREV_OPTIONS,
    SISTEMA_AMORTIZACAO_OPTIONS,
    TIPO_DESLIGAMENTO_OPTIONS,
    TIPO_MEI_PREV_OPTIONS,
    UF_BRASIL_OPTIONS,
    VIA_EXPORTACAO_OPTIONS,
    VIA_IMPORTACAO_OPTIONS,
    parse_choice,
    parse_date,
    parse_decimal,
    print_json,
)
from mei_br.core.money import format_brl
from mei_br.engine import (
    run_calendario_obrigacoes,
    run_capital_giro_split,
    run_conflitos_mei,
    run_credito_oficial_mei,
    run_exportacao_produtos,
    run_guia_operacao_mei,
    run_importacao_produtos,
    run_previdencia_mei,
    run_rescisao_equipe,
    run_unit_economics_difal,
)
from mei_br.models import (
    CalendarioObrigacoesInput,
    CapitalGiroSplitInput,
    ConflitosMeiInput,
    CreditoOficialInput,
    ExportacaoProdutosInput,
    GuiaOperacaoMeiInput,
    ImportacaoProdutosInput,
    PrevidenciaMeiInput,
    RescisaoEquipeInput,
    UnitEconomicsDifalInput,
)


@click.command(
    name="previdencia",
    help="Ferramenta 9: Carências, qualidade de segurado e GPS 1910 do MEI.",
)
@click.option("--tipo-mei", default="mei_geral", help="mei_geral | mei_caminhoneiro")
@click.option("--sexo", default="feminino", help="feminino | masculino")
@click.option("--idade", default=35, type=int, help="Idade atual em anos (16-100).")
@click.option(
    "--filiado-antes-2019/--filiado-apos-2019",
    default=True,
    help="Informa se filiou ao RGPS até 13/11/2019 (EC 103/2019).",
)
@click.option(
    "--contribuicoes",
    default=24,
    type=int,
    help="Total de contribuições mensais em dia no INSS (0-600).",
)
@click.option(
    "--meses-sem-contribuir",
    default=0,
    type=int,
    help="Meses consecutivos recentes sem pagar o DAS-MEI.",
)
@click.option(
    "--meses-atrasados-lc238",
    default=0,
    type=int,
    help="Meses pagos em atraso após perda de qualidade ou perdoados pela LC 238/2026.",
)
@click.option(
    "--meses-gps-1910",
    default=12,
    type=int,
    help="Quantidade de competências a complementar via GPS código 1910.",
)
@click.option(
    "--outra-contribuicao",
    is_flag=True,
    help="Marca se possui vínculo CLT/autônomo concomitante.",
)
@click.option(
    "--salario-externo",
    default="0.00",
    help="Salário de contribuição externo mensal (se possuir outro vínculo).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def previdencia(
    tipo_mei: str,
    sexo: str,
    idade: int,
    filiado_antes_2019: bool,
    contribuicoes: int,
    meses_sem_contribuir: int,
    meses_atrasados_lc238: int,
    meses_gps_1910: int,
    outra_contribuicao: bool,
    salario_externo: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_tipo = parse_choice(tipo_mei, TIPO_MEI_PREV_OPTIONS, "Tipo MEI")
    parsed_sexo = parse_choice(sexo, SEXO_PREV_OPTIONS, "Sexo")
    res = run_previdencia_mei(
        PrevidenciaMeiInput(
            tipo_mei=parsed_tipo,
            sexo=parsed_sexo,
            idade_atual=idade,
            filiado_antes_ec103_2019=filiado_antes_2019,
            contribuicoes_em_dia_total=contribuicoes,
            meses_sem_contribuir_recentes=meses_sem_contribuir,
            meses_das_atrasados_ou_perdoados_lc238=meses_atrasados_lc238,
            meses_a_complementar_gps_1910=meses_gps_1910,
            possui_outra_contribuicao_inss=outra_contribuicao,
            salario_contribuicao_externo_mensal=parse_decimal(salario_externo, "salario_externo"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"INSS DAS={format_brl(res.inss_das_mensal)} ({res.aliquota_das_inss_pct}%) | "
        f"GPS 1910={format_brl(res.gps_1910_mensal)}/mês | "
        f"Qualidade={res.status_qualidade_segurado}"
    )


@click.command(
    name="conflitos",
    help=(
        "Ferramenta 12: Diagnostica conflitos CLT, Seguro-Desemprego, Bolsa Família e impedimentos."
    ),
)
@click.option("--clt", is_flag=True, help="Possui emprego formal com carteira assinada (CLT).")
@click.option("--salario-clt", default="0.00", help="Salário bruto mensal na CLT (R$).")
@click.option("--tipo-mei", default="mei_geral", help="mei_geral | mei_caminhoneiro")
@click.option(
    "--seguro-desemprego",
    is_flag=True,
    help="Foi demitido sem justa causa ou está requerendo Seguro-Desemprego.",
)
@click.option(
    "--mei-faturou",
    is_flag=True,
    help="Marca se o MEI teve faturamento recente (descaracteriza hipossuficiência).",
)
@click.option("--bolsa-familia", is_flag=True, help="Família recebe ou pleiteia Bolsa Família.")
@click.option("--pessoas-familia", default=3, type=int, help="Qtd. de pessoas na família (1-20).")
@click.option("--renda-familia", default="0.00", help="Outras rendas mensais da família (R$).")
@click.option("--lucro-mei", default="0.00", help="Lucro líquido mensal estimado no MEI (R$).")
@click.option("--socio-outra", is_flag=True, help="É sócio, titular ou adm. de outra empresa.")
@click.option("--filial", is_flag=True, help="Possui filial vinculada ao MEI.")
@click.option("--servidor-federal", is_flag=True, help="É servidor público federal da ativa.")
@click.option(
    "--servidor-local",
    is_flag=True,
    help="É servidor estadual ou municipal.",
)
@click.option(
    "--beneficio-inss-incap",
    is_flag=True,
    help="Recebe auxílio-doença, aposentadoria por invalidez ou BPC-LOAS.",
)
@click.option(
    "--aposentado-pensionista",
    is_flag=True,
    help="É aposentado por idade/tempo ou pensionista por morte.",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def conflitos(
    clt: bool,
    salario_clt: str,
    tipo_mei: str,
    seguro_desemprego: bool,
    mei_faturou: bool,
    bolsa_familia: bool,
    pessoas_familia: int,
    renda_familia: str,
    lucro_mei: str,
    socio_outra: bool,
    filial: bool,
    servidor_federal: bool,
    servidor_local: bool,
    beneficio_inss_incap: bool,
    aposentado_pensionista: bool,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_tipo = parse_choice(tipo_mei, TIPO_MEI_PREV_OPTIONS, "Tipo MEI")
    res = run_conflitos_mei(
        ConflitosMeiInput(
            possui_emprego_clt=clt,
            salario_bruto_clt_mensal=parse_decimal(salario_clt, "salario_clt"),
            tipo_mei=parsed_tipo,
            demitido_sem_justa_causa_ou_pedindo_seguro=seguro_desemprego,
            mei_teve_faturamento_recente=mei_faturou,
            recebe_bolsa_familia=bolsa_familia,
            pessoas_na_familia=pessoas_familia,
            renda_familiar_outras_fontes_mensal=parse_decimal(renda_familia, "renda_familia"),
            lucro_mensal_mei_estimado=parse_decimal(lucro_mei, "lucro_mei"),
            socio_titular_outra_empresa=socio_outra,
            possui_filial=filial,
            servidor_publico_federal=servidor_federal,
            servidor_estadual_ou_municipal=servidor_local,
            recebe_beneficio_inss_incapacidade_ou_bpc=beneficio_inss_incap,
            pensionista_ou_aposentado_idade=aposentado_pensionista,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Pode ser MEI={res.pode_ser_mei} | Status={res.status_geral} | "
        f"INSS comb.={format_brl(res.salario_contribuicao_combinado_inss)} "
        f"(excede={res.excede_teto_inss}) | SD={res.seguro_desemprego_status} | "
        f"BF={res.bolsa_familia_status}"
    )


@click.command(
    name="credito",
    help="Ferramenta 13: Compara ProCred 360 vs. Pronampe vs. Capital de Giro (CET & Price/SAC).",
)
@click.option("--porte", default="mei", help="mei | me_ate_360k | me_geral")
@click.option("--faturamento", default="80000.00", help="Faturamento anual declarado (R$).")
@click.option("--valor", default="20000.00", help="Valor desejado do crédito (R$).")
@click.option("--prazo", default=36, type=int, help="Prazo de amortização em meses (6-60).")
@click.option("--carencia", default=3, type=int, help="Carência inicial em meses (0-12).")
@click.option("--sistema", default="price", help="Sistema de amortização: price | sac")
@click.option(
    "--lideranca-feminina",
    is_flag=True,
    help="Mulher empreendedora / Selo Mulher Emprega Mais (teto 50% no ProCred).",
)
@click.option(
    "--saldo-pronampe",
    default="0.00",
    help="Saldo devedor Pronampe ativo em contratos anteriores (R$).",
)
@click.option("--selic", default=None, help="Taxa Selic anual personalizada opcional (%).")
@click.option(
    "--taxa-mercado",
    default=None,
    help="Taxa mensal de referência de capital de giro comum (%).",
)
@click.option(
    "--taxa-antecipada",
    is_flag=True,
    help="Marca se houve cobrança prévia/Pix antecipado de intermediário (alerta golpe).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def credito(
    porte: str,
    faturamento: str,
    valor: str,
    prazo: int,
    carencia: int,
    sistema: str,
    lideranca_feminina: bool,
    saldo_pronampe: str,
    selic: str | None,
    taxa_mercado: str | None,
    taxa_antecipada: bool,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_CREDITO_OPTIONS, "Porte")
    parsed_sis = parse_choice(sistema, SISTEMA_AMORTIZACAO_OPTIONS, "Sistema")
    res = run_credito_oficial_mei(
        CreditoOficialInput(
            porte=parsed_porte,
            faturamento_anual_declarado=parse_decimal(faturamento, "faturamento"),
            valor_desejado=parse_decimal(valor, "valor"),
            prazo_meses=prazo,
            carencia_meses=carencia,
            sistema=parsed_sis,
            lideranca_feminina_ou_selo_mulher=lideranca_feminina,
            saldo_devedor_pronampe_ativo=parse_decimal(saldo_pronampe, "saldo_pronampe"),
            taxa_selic_anual_pct=parse_decimal(selic, "selic") if selic is not None else None,
            taxa_mercado_mensal_pct=(
                parse_decimal(taxa_mercado, "taxa_mercado") if taxa_mercado is not None else None
            ),
            pedido_taxa_antecipada_intermediario=taxa_antecipada,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Melhor linha={res.melhor_linha_nome} | Economia vs. mercado="
        f"{format_brl(res.economia_maxima_vs_mercado_brl)}"
    )
    for linha in res.linhas:
        click.echo(
            f"- {linha.nome}: elegível={linha.elegivel} | CET={linha.cet_anual_aproximado_pct}% | "
            f"1ª parc={format_brl(linha.primeira_parcela)} | total={format_brl(linha.total_pago)}"
        )


@click.command(
    name="guia",
    help="Ferramenta 15: Guia oficial .gov.br anti-golpe (Abrir, Alterar, Migrar ou Baixar).",
)
@click.option(
    "--operacao",
    default="abrir_mei",
    help="abrir_mei | alterar_mei | migrar_mei_para_me | baixar_mei",
)
@click.option("--empregado", is_flag=True, help="Possui empregado ativo registrado no eSocial.")
@click.option("--dividas", is_flag=True, help="Possui débitos DAS pendentes no PGMEI/PGFN.")
@click.option(
    "--inscricao",
    is_flag=True,
    help="Possui inscrição municipal (prefeitura) ou estadual (SEFAZ) ativa.",
)
@click.option(
    "--cobranca-taxa",
    is_flag=True,
    help="Recebeu boleto, Pix ou cobrança privada para abrir, alterar ou baixar MEI.",
)
@click.option(
    "--valor-taxa",
    default="0.00",
    help="Valor da taxa cobrada pelo intermediário/site suspeito (R$).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def guia(
    operacao: str,
    empregado: bool,
    dividas: bool,
    inscricao: bool,
    cobranca_taxa: bool,
    valor_taxa: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_op = parse_choice(operacao, OPERACAO_GUIA_OPTIONS, "Operação")
    res = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(
            operacao=parsed_op,
            possui_empregado=empregado,
            possui_dividas_das=dividas,
            possui_inscricao_municipal_ou_estadual=inscricao,
            recebeu_cobranca_taxa_abertura_ou_baixa=cobranca_taxa,
            valor_taxa_cobrada_brl=parse_decimal(valor_taxa, "valor_taxa"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Operação={res.titulo_fluxo} | Custo oficial={format_brl(res.custo_oficial_portal_brl)} "
        f"| Golpe={res.alerta_golpe_ativo}"
    )
    click.echo(f"Portal oficial: {res.portal_principal_url}")
    click.echo(f"Anti-golpe: {res.mensagem_antigolpe}")
    for passo in res.passos_praticos:
        click.echo(f"- Passo {passo.ordem} ({passo.canal}): {passo.url_oficial}")


@click.command(
    name="canais",
    help="Ferramenta 21: Unit Economics por canal (iFood, ML, Shopee, Maquininha) e DIFAL.",
)
@click.option("--porte", default="mei", help="mei | me")
@click.option("--preco", default="100.00", help="Preço de venda unitário (R$).")
@click.option("--custo-nf", default="50.00", help="Custo de mercadoria na NF (R$).")
@click.option("--frete-compra", default="0.00", help="Frete/seguro da compra por unidade (R$).")
@click.option("--embalagem", default="2.00", help="Custo de embalagem/envio por unidade (R$).")
@click.option("--volume", default=100, type=int, help="Volume mensal estimado em unidades.")
@click.option("--margem-alvo", default="20.00", help="Margem líquida desejada (%).")
@click.option("--das-me", default="6.00", help="Alíquota efetiva do DAS caso seja ME (%).")
@click.option("--uf-origem", default="SP", help="UF de origem da compra (2 letras).")
@click.option("--uf-destino", default="BA", help="UF de destino do negócio (2 letras).")
@click.option(
    "--importada-4pct",
    is_flag=True,
    help="Usa alíquota interestadual de 4% (importados).",
)
@click.option(
    "--base-difal",
    default="base_simples",
    help="base_simples | base_dupla",
)
@click.option("--fecp/--sem-fecp", default=True, help="Inclui FECP estadual do destino no DIFAL.")
@click.option(
    "--aplicar-difal/--sem-difal",
    default=True,
    help="Incorpora o DIFAL ao CMV efetivo unitário.",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def canais(
    porte: str,
    preco: str,
    custo_nf: str,
    frete_compra: str,
    embalagem: str,
    volume: int,
    margem_alvo: str,
    das_me: str,
    uf_origem: str,
    uf_destino: str,
    importada_4pct: bool,
    base_difal: str,
    fecp: bool,
    aplicar_difal: bool,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_UE_OPTIONS, "Porte")
    parsed_base = parse_choice(base_difal, BASE_DIFAL_OPTIONS, "Base DIFAL")
    parsed_uf_o = parse_choice(uf_origem.strip().upper(), UF_BRASIL_OPTIONS, "UF origem")
    parsed_uf_d = parse_choice(uf_destino.strip().upper(), UF_BRASIL_OPTIONS, "UF destino")
    res = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte=parsed_porte,
            preco_venda_unitario=parse_decimal(preco, "preco"),
            custo_mercadoria_nf_unitario=parse_decimal(custo_nf, "custo_nf"),
            frete_compra_unitario=parse_decimal(frete_compra, "frete_compra"),
            custo_embalagem_envio_unitario=parse_decimal(embalagem, "embalagem"),
            volume_mensal_estimado=volume,
            margem_alvo_pct=parse_decimal(margem_alvo, "margem_alvo"),
            aliquota_das_me_pct=parse_decimal(das_me, "das_me"),
            uf_origem=parsed_uf_o,
            uf_destino=parsed_uf_d,
            mercadoria_importada_4pct=importada_4pct,
            base_difal_tipo=parsed_base,
            incluir_fecp_destino=fecp,
            aplicar_difal_no_cmv=aplicar_difal,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"DIFAL ({res.uf_origem}->{res.uf_destino})="
        f"{format_brl(res.difal_aplicado_unitario)}/un. | "
        f"CMV efetivo={format_brl(res.cmv_efetivo_unitario)} | "
        f"Melhor={res.melhor_canal_nome} ({format_brl(res.melhor_margem_unitaria)}/un.) | "
        f"Canais prejuízo={res.quantidade_canais_prejuizo}"
    )


@click.command(
    name="rescisao",
    help="Ferramenta 22: Simula TRCT, picos de férias/13º, custo de equipe MEI/ME e Fator R.",
)
@click.option("--regime", default="me_anexo_1_2_3_5", help="mei | me_anexo_1_2_3_5 | me_anexo_4")
@click.option("--salario", default="2200.00", help="Salário mensal por empregado (R$).")
@click.option("--qtd", default=2, type=int, help="Quantidade de empregados na equipe (1 a 10).")
@click.option("--rat", default="2.00", help="Alíquota RAT do Anexo IV (% de 1,00 a 3,00).")
@click.option("--faturamento", default="25000.00", help="Faturamento mensal da empresa (R$).")
@click.option("--pro-labore", default="3000.00", help="Pró-labore mensal dos sócios (R$).")
@click.option(
    "--fator-r/--sem-fator-r",
    default=False,
    help="Atividade sujeita ao Fator R (Anexo V para Anexo III).",
)
@click.option(
    "--tipo-desligamento",
    default="sem_justa_causa",
    help=(
        "sem_justa_causa | pedido_demissao | acordo_484a | "
        "termino_experiencia | rescisao_antecipada_experiencia_empregador"
    ),
)
@click.option("--meses-total", default=14, type=int, help="Meses trabalhados no contrato.")
@click.option("--dias-mes", default=15, type=int, help="Dias trabalhados no mês da rescisão.")
@click.option("--meses-13", default=6, type=int, help="Avos proporcionais de 13º no ano.")
@click.option("--meses-ferias", default=6, type=int, help="Avos proporcionais de férias.")
@click.option(
    "--ferias-vencidas/--sem-ferias-vencidas",
    default=False,
    help="Inclui 1 período de férias vencidas com terço.",
)
@click.option(
    "--aviso-indenizado/--aviso-trabalhado",
    default=True,
    help="Define se o aviso prévio é indenizado ou trabalhado.",
)
@click.option("--dias-exp", default=30, type=int, help="Dias restantes do contrato experiência.")
@click.option("--saldo-fgts", default=None, help="Saldo acumulado informado de FGTS (R$).")
@click.option("--abono-dias", default=0, type=int, help="Dias vendidos de férias (0 a 10).")
@click.option("--fracionamento", default=1, type=int, help="Parcelas de férias (1 a 3).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def rescisao(
    regime: str,
    salario: str,
    qtd: int,
    rat: str,
    faturamento: str,
    pro_labore: str,
    fator_r: bool,
    tipo_desligamento: str,
    meses_total: int,
    dias_mes: int,
    meses_13: int,
    meses_ferias: int,
    ferias_vencidas: bool,
    aviso_indenizado: bool,
    dias_exp: int,
    saldo_fgts: str | None,
    abono_dias: int,
    fracionamento: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_regime = parse_choice(regime, REGIME_EMPREGADOR_OPTIONS, "Regime")
    parsed_tipo = parse_choice(tipo_desligamento, TIPO_DESLIGAMENTO_OPTIONS, "Tipo de desligamento")
    res = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador=parsed_regime,
            salario_mensal_empregado=parse_decimal(salario, "salario"),
            quantidade_empregados_equipe=qtd,
            aliquota_rat_anexo4_pct=parse_decimal(rat, "rat"),
            faturamento_mensal_empresa=parse_decimal(faturamento, "faturamento"),
            pro_labore_mensal_socios=parse_decimal(pro_labore, "pro_labore"),
            atividade_sujeita_fator_r=fator_r,
            tipo_desligamento=parsed_tipo,
            meses_trabalhados_total=meses_total,
            dias_trabalhados_no_mes_rescisao=dias_mes,
            meses_13_proporcional_ano=meses_13,
            meses_ferias_proporcionais=meses_ferias,
            possui_ferias_vencidas=ferias_vencidas,
            aviso_previo_indenizado=aviso_indenizado,
            dias_restantes_experiencia=dias_exp,
            saldo_fgts_informado=(
                parse_decimal(saldo_fgts, "saldo_fgts") if saldo_fgts is not None else None
            ),
            dias_abono_pecuniario_ferias=abono_dias,
            fracionamento_ferias_periodos=fracionamento,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"TRCT ({res.trct.tipo_desligamento})="
        f"{format_brl(res.trct.desembolso_imediato_caixa_total)} | "
        f"Férias eq.={format_brl(res.calendario_picos.desembolso_ferias_equipe)} | "
        f"13º Dez eq.={format_brl(res.calendario_picos.pico_caixa_13_dezembro_equipe)} | "
        f"Reserva/mês={format_brl(res.calendario_picos.reserva_mensal_recomendada_equipe)}"
    )


@click.command(
    name="calendario",
    help="Ferramenta 23: Gera calendário anual fiscal/trabalhista, checklists DET/NFS-e e .ics.",
)
@click.option("--porte", default="mei_geral", help="mei_geral | mei_caminhoneiro | me_simples")
@click.option("--ano", default=2027, type=int, help="Ano-calendário (2026 a 2030).")
@click.option("--empregado/--sem-empregado", default=False, help="Possui empregado CLT registrado.")
@click.option("--comercio/--sem-comercio", default=False, help="Exerce atividade de comércio/ICMS.")
@click.option("--servicos/--sem-servicos", default=True, help="Exerce prestação de serviços/ISS.")
@click.option("--ibs-cbs/--sem-ibs-cbs", default=False, help="Optante híbrido IBS/CBS fora DAS.")
@click.option("--governo/--sem-governo", default=False, help="Participa de vendas ao governo.")
@click.option("--fator-r/--sem-fator-r", default=False, help="Sujeito ao Fator R >= 28% (ME).")
@click.option(
    "--perdao-lc238/--sem-perdao-lc238",
    default=False,
    help="Possui perdão LC 238/2026 (6 DAS 01-06/2027).",
)
@click.option("--antecedencia", default=3, type=int, help="Dias de antecedência do alarme (0-30).")
@click.option(
    "--vespera/--sem-vespera",
    default=True,
    help="Inclui lembrete adicional na véspera (1 dia antes).",
)
@click.option(
    "--estrategia-nf-pf",
    default="nao_informada",
    help="nao_informada | dasn_anual | consolidada_mensal | individual_por_operacao",
)
@click.option(
    "--dia-fechamento-nf-consolidada",
    default=None,
    type=click.IntRange(1, 28),
    help="Dia alvo de fechamento mensal da NF consolidada PF (1-28, padrão 26).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
@click.option("--ics", "as_ics", is_flag=True, help="Emite apenas o conteúdo bruto .ics RFC 5545.")
def calendario(
    porte: str,
    ano: int,
    empregado: bool,
    comercio: bool,
    servicos: bool,
    ibs_cbs: bool,
    governo: bool,
    fator_r: bool,
    perdao_lc238: bool,
    antecedencia: int,
    vespera: bool,
    estrategia_nf_pf: str,
    dia_fechamento_nf_consolidada: int | None,
    ref_date_str: str | None,
    as_json: bool,
    as_ics: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_CALENDARIO_OPTIONS, "Porte")
    parsed_estrategia = parse_choice(
        estrategia_nf_pf, ESTRATEGIA_NF_PF_OPTIONS, "Estratégia NF PF 2027"
    )
    res = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil=parsed_porte,
            ano_calendario=ano,
            possui_empregado=empregado,
            atividade_comercio_icms=comercio,
            atividade_servicos_iss=servicos,
            optante_hibrido_ibs_cbs=ibs_cbs,
            vende_para_governo=governo,
            sujeito_fator_r=fator_r,
            possui_perdao_lc238=perdao_lc238,
            dias_antecedencia_alerta=antecedencia,
            incluir_alerta_vespera=vespera,
            estrategia_nf_pf_2027=parsed_estrategia,
            dia_fechamento_nf_consolidada=dia_fechamento_nf_consolidada,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_ics:
        click.echo(res.ics_conteudo, nl=False)
        return
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Calendário {res.porte_perfil} ({res.ano_calendario}): "
        f"{res.total_eventos} eventos ({res.eventos_criticos} críticos) | "
        f"Arquivo={res.ics_nome_arquivo}"
    )


@click.command(
    name="capital-giro",
    help=(
        "Ferramenta 24: Simula ciclo financeiro (NCG) e impacto de caixa "
        "do Split Payment LC 214/2025."
    ),
)
@click.option(
    "--regime",
    default="me_simples_hibrido",
    help="mei_das_fixo | me_simples_unificado | me_simples_hibrido",
)
@click.option("--fase", default="vigente_2027_2028", help="vigente_2027_2028 | pleno_2033")
@click.option("--faturamento", default="40000.00", help="Faturamento bruto mensal (R$).")
@click.option("--margem-bruta", default="45.00", help="Margem bruta operacional (%).")
@click.option("--despesas-fixas", default="8000.00", help="Despesas fixas mensais (R$).")
@click.option("--das-pct", default="6.00", help="Alíquota efetiva atual do DAS (%).")
@click.option("--pix-pct", default="40.00", help="Participação de vendas Pix/débito (%).")
@click.option("--cartao-pct", default="35.00", help="Participação de cartão parcelado (%).")
@click.option("--boleto-pct", default="25.00", help="Participação de boleto/prazo (%).")
@click.option("--pme", default=30, type=int, help="Prazo Médio de Estoque (dias).")
@click.option("--pmr", default=35, type=int, help="Prazo Médio de Recebimento (dias).")
@click.option("--pmp", default=25, type=int, help="Prazo Médio de Pagamento (dias).")
@click.option("--insumos-cred", default="70.00", help="% do CMV com crédito de IBS/CBS.")
@click.option(
    "--prazo-cred",
    default=15,
    type=int,
    help="Janela de compensação/ressarcimento de créditos (dias).",
)
@click.option("--caixa", default="15000.00", help="Caixa disponível atual (R$).")
@click.option(
    "--iva-pct",
    default=None,
    help="Alíquota IBS/CBS personalizada (%) em vez da referência.",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
def capital_giro(
    regime: str,
    fase: str,
    faturamento: str,
    margem_bruta: str,
    despesas_fixas: str,
    das_pct: str,
    pix_pct: str,
    cartao_pct: str,
    boleto_pct: str,
    pme: int,
    pmr: int,
    pmp: int,
    insumos_cred: str,
    prazo_cred: int,
    caixa: str,
    iva_pct: str | None,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_regime = parse_choice(regime, REGIME_SPLIT_OPTIONS, "Regime")
    parsed_fase = parse_choice(fase, FASE_REFORMA_OPTIONS, "Fase")
    res = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario=parsed_regime,
            fase_reforma=parsed_fase,
            faturamento_mensal=parse_decimal(faturamento, "faturamento"),
            margem_bruta_pct=parse_decimal(margem_bruta, "margem_bruta"),
            despesas_fixas_mensais=parse_decimal(despesas_fixas, "despesas_fixas"),
            aliquota_das_atual_pct=parse_decimal(das_pct, "das_pct"),
            pct_vendas_pix_avista=parse_decimal(pix_pct, "pix_pct"),
            pct_vendas_cartao_parcelado=parse_decimal(cartao_pct, "cartao_pct"),
            pct_vendas_boleto_prazo=parse_decimal(boleto_pct, "boleto_pct"),
            pme_dias=pme,
            pmr_dias=pmr,
            pmp_dias=pmp,
            pct_insumos_com_credito=parse_decimal(insumos_cred, "insumos_cred"),
            prazo_compensacao_credito_dias=prazo_cred,
            caixa_atual_disponivel=parse_decimal(caixa, "caixa"),
            aliquota_iva_personalizada_pct=(
                parse_decimal(iva_pct, "iva_pct") if iva_pct is not None else None
            ),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Ciclo={res.ciclo_financeiro_dias}d | "
        f"NCG Antes={format_brl(res.ncg_antes_split)} | "
        f"Split (+NCG)={format_brl(res.impacto_split_na_ncg)} | "
        f"NCG Após={format_brl(res.ncg_apos_split)} | "
        f"Déficit={format_brl(res.deficit_capital_giro)}"
    )


@click.command(
    name="importar",
    help="Ferramenta 27: Importação de produtos (RTS/DUIMP, NCM offline, Radar e 5 regimes).",
)
@click.option(
    "--regime",
    default="me_simples_unificado",
    help="mei | me_simples_unificado | me_simples_hibrido | lucro_presumido | lucro_real",
)
@click.option("--modalidade", default="auto", help="auto | rts_importa_facil | formal_duimp")
@click.option(
    "--via",
    default="aereo",
    help="aereo | maritimo | courier_expresso | postal_correios | rodoviario",
)
@click.option("--moeda", default="USD", help="USD | EUR | CNY | GBP")
@click.option("--cotacao", default="5.80", help="Cotação da moeda estrangeira (R$).")
@click.option("--cotacao-usd", default=None, help="Cotação USD de referência (se moeda != USD).")
@click.option("--fob", default="2000.00", help="Valor FOB na moeda estrangeira.")
@click.option("--frete", default="300.00", help="Frete internacional na moeda estrangeira.")
@click.option("--seguro", default="20.00", help="Seguro internacional na moeda estrangeira.")
@click.option("--qtd", default=100, type=int, help="Quantidade de unidades importadas.")
@click.option("--uf", default="SP", help="Sigla da UF de destino (ex: SP, SC, RJ).")
@click.option("--incluir-fecp/--sem-fecp", default=True, help="Incluir FECP padrão da UF destino.")
@click.option("--ncm", default="", help="Código NCM (8 dígitos) ou palavra-chave do produto.")
@click.option("--ii", default=None, help="Alíquota II personalizada (%).")
@click.option("--ipi", default=None, help="Alíquota IPI personalizada (%).")
@click.option("--pis", default=None, help="Alíquota PIS-Importação personalizada (%).")
@click.option("--cofins", default=None, help="Alíquota COFINS-Importação personalizada (%).")
@click.option("--cofins-adic", default=None, help="Adicional COFINS-Importação (%).")
@click.option("--iof", default="0.38", help="IOF de câmbio (%).")
@click.option("--spread", default="1.50", help="Spread bancário de câmbio (%).")
@click.option("--fase", default="atual_vigente", help="atual_vigente | transicao_2027 | pleno_2033")
@click.option("--adicoes", default=1, type=int, help="Quantidade de adições na DI/DUIMP.")
@click.option("--despesas", default="0.00", help="Despesas aduaneiras / armazenagem (R$).")
@click.option("--honorarios", default="0.00", help="Honorários despachante + frete interno (R$).")
@click.option("--faturamento-mei", default=None, help="Faturamento anual estimado do MEI (R$).")
@click.option("--compras-mei", default="0.00", help="Compras já realizadas no ano pelo MEI (R$).")
@click.option("--operacoes-semestre", default=1, type=int, help="Operações estimadas no semestre.")
@click.option(
    "--destinacao",
    default="revenda",
    help="revenda | insumo_industrializacao | uso_consumo_ativo",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referência YYYY-MM-DD.")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON estruturado.")
def importar(
    regime: str,
    modalidade: str,
    via: str,
    moeda: str,
    cotacao: str,
    cotacao_usd: str | None,
    fob: str,
    frete: str,
    seguro: str,
    qtd: int,
    uf: str,
    incluir_fecp: bool,
    ncm: str,
    ii: str | None,
    ipi: str | None,
    pis: str | None,
    cofins: str | None,
    cofins_adic: str | None,
    iof: str,
    spread: str,
    fase: str,
    adicoes: int,
    despesas: str,
    honorarios: str,
    faturamento_mei: str | None,
    compras_mei: str,
    operacoes_semestre: int,
    destinacao: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_regime = parse_choice(regime, REGIME_IMPORTACAO_OPTIONS, "Regime")
    parsed_mod = parse_choice(modalidade, MODALIDADE_IMPORTACAO_OPTIONS, "Modalidade")
    parsed_via = parse_choice(via, VIA_IMPORTACAO_OPTIONS, "Via")
    parsed_moeda = parse_choice(moeda.upper(), MOEDA_IMPORTACAO_OPTIONS, "Moeda")
    parsed_uf = parse_choice(uf.upper(), UF_BRASIL_OPTIONS, "UF")
    parsed_fase = parse_choice(fase, FASE_REFORMA_IMPORTACAO_OPTIONS, "Fase")
    parsed_dest = parse_choice(destinacao, DESTINACAO_IMPORTACAO_OPTIONS, "Destinação")
    res = run_importacao_produtos(
        ImportacaoProdutosInput(
            regime_tributario=parsed_regime,
            modalidade=parsed_mod,
            via_transporte=parsed_via,
            moeda=parsed_moeda,
            cotacao_cambio=parse_decimal(cotacao, "cotacao"),
            cotacao_usd_referencia=(
                parse_decimal(cotacao_usd, "cotacao_usd") if cotacao_usd is not None else None
            ),
            valor_fob_moeda=parse_decimal(fob, "fob"),
            frete_internacional_moeda=parse_decimal(frete, "frete"),
            seguro_internacional_moeda=parse_decimal(seguro, "seguro"),
            quantidade_unidades=qtd,
            uf_destino=parsed_uf,
            incluir_fecp_destino=incluir_fecp,
            ncm_consulta=ncm,
            aliquota_ii_pct=parse_decimal(ii, "ii") if ii is not None else None,
            aliquota_ipi_pct=parse_decimal(ipi, "ipi") if ipi is not None else None,
            aliquota_pis_importacao_pct=parse_decimal(pis, "pis") if pis is not None else None,
            aliquota_cofins_importacao_pct=(
                parse_decimal(cofins, "cofins") if cofins is not None else None
            ),
            aliquota_cofins_adicional_pct=(
                parse_decimal(cofins_adic, "cofins_adic") if cofins_adic is not None else None
            ),
            iof_cambio_pct=parse_decimal(iof, "iof"),
            spread_cambio_pct=parse_decimal(spread, "spread"),
            fase_reforma=parsed_fase,
            quantidade_adicoes_duimp=adicoes,
            despesas_aduaneiras_brl=parse_decimal(despesas, "despesas"),
            honorarios_despachante_frete_interno_brl=parse_decimal(honorarios, "honorarios"),
            faturamento_anual_mei_estimado=(
                parse_decimal(faturamento_mei, "faturamento_mei")
                if faturamento_mei is not None
                else None
            ),
            compras_ano_ja_realizadas_brl=parse_decimal(compras_mei, "compras_mei"),
            operacoes_semestre_estimadas=operacoes_semestre,
            destinacao=parsed_dest,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Modalidade={res.modalidade_efetiva} | Radar={res.radar_modalidade} | "
        f"CIF={format_brl(res.valor_aduaneiro_brl)} | "
        f"Tributos={format_brl(res.total_tributos_aduaneiros_brl)} | "
        f"Desembolso={format_brl(res.desembolso_total_brl)} | "
        f"Custo Efetivo={format_brl(res.custo_efetivo_total_brl)} "
        f"({format_brl(res.custo_efetivo_unitario_brl)}/un.) | "
        f"Melhor={res.regime_menor_custo_efetivo}"
    )


@click.command(
    name="exportar-produtos",
    help=(
        "Exportação de produtos (Exporta Fácil / DU-E, NCM, imunidades, "
        "teto adicional Simples, Drawback e Reintegra)."
    ),
)
@click.option(
    "--regime",
    default="me_simples_unificado",
    help="mei | me_simples_unificado | me_simples_hibrido | lucro_presumido | lucro_real",
)
@click.option(
    "--atividade", default="comercio_anexo_1", help="comercio_anexo_1 | industria_anexo_2"
)
@click.option("--modalidade", default="auto", help="auto | exporta_facil | formal_due")
@click.option(
    "--via",
    default="courier_expresso",
    help="aereo | maritimo | courier_expresso | postal_correios | rodoviario",
)
@click.option("--moeda", default="USD", help="USD | EUR | GBP | CNY")
@click.option("--cotacao", default="5.80", help="Cotação da moeda estrangeira (R$).")
@click.option("--cotacao-usd", default=None, help="Cotação USD de referência (se moeda != USD).")
@click.option("--fob", default="5000.00", help="Valor FOB na moeda estrangeira.")
@click.option("--qtd", default=100, type=int, help="Quantidade de unidades exportadas.")
@click.option("--uf", default="SP", help="Sigla da UF de origem (ex: SP, SC, RJ).")
@click.option("--ncm", default="", help="Código NCM (8 dígitos) ou palavra-chave do produto.")
@click.option("--custo-insumos", default="12000.00", help="Custo mercadoria/insumos (R$).")
@click.option("--despesas", default="1200.00", help="Despesas de exportação/logística (R$).")
@click.option("--spread", default="1.00", help="Spread bancário de câmbio (%).")
@click.option("--tarifa-cambio", default="0.00", help="Tarifa fixa fechamento de câmbio (R$).")
@click.option("--operacoes-ano", default=6, type=int, help="Operações estimadas no ano.")
@click.option("--fat-interno", default="120000.00", help="Faturamento interno 12m (R$).")
@click.option("--rbt12-exp", default=None, help="RBT12 de exportação atual (R$).")
@click.option(
    "--insumos-importados/--sem-insumos-importados",
    default=False,
    help="Usa insumos importados elegíveis ao Drawback.",
)
@click.option("--custo-insumos-imp", default="0.00", help="Custo dos insumos importados (R$).")
@click.option("--credito-insumos", default=None, help="Alíquota crédito insumos personalizada (%).")
@click.option("--fase", default="atual_vigente", help="atual_vigente | transicao_2027 | pleno_2033")
@click.option("--date", "ref_date_str", default=None, help="Data de referência YYYY-MM-DD.")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON estruturado.")
def exportar_produtos(
    regime: str,
    atividade: str,
    modalidade: str,
    via: str,
    moeda: str,
    cotacao: str,
    cotacao_usd: str | None,
    fob: str,
    qtd: int,
    uf: str,
    ncm: str,
    custo_insumos: str,
    despesas: str,
    spread: str,
    tarifa_cambio: str,
    operacoes_ano: int,
    fat_interno: str,
    rbt12_exp: str | None,
    insumos_importados: bool,
    custo_insumos_imp: str,
    credito_insumos: str | None,
    fase: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_regime = parse_choice(regime, REGIME_EXPORTACAO_PRODUTOS_OPTIONS, "Regime")
    parsed_ativ = parse_choice(atividade, ATIVIDADE_EXPORTACAO_PRODUTOS_OPTIONS, "Atividade")
    parsed_mod = parse_choice(modalidade, MODALIDADE_EXPORTACAO_OPTIONS, "Modalidade")
    parsed_via = parse_choice(via, VIA_EXPORTACAO_OPTIONS, "Via")
    parsed_moeda = parse_choice(moeda.upper(), MOEDA_EXPORTACAO_PRODUTOS_OPTIONS, "Moeda")
    parsed_uf = parse_choice(uf.upper(), UF_BRASIL_OPTIONS, "UF")
    parsed_fase = parse_choice(fase, FASE_REFORMA_EXPORTACAO_OPTIONS, "Fase")
    res = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario=parsed_regime,
            atividade=parsed_ativ,
            modalidade=parsed_mod,
            via_transporte=parsed_via,
            moeda=parsed_moeda,
            cotacao_cambio=parse_decimal(cotacao, "cotacao"),
            cotacao_usd_referencia=(
                parse_decimal(cotacao_usd, "cotacao_usd") if cotacao_usd is not None else None
            ),
            valor_fob_moeda=parse_decimal(fob, "fob"),
            quantidade_unidades=qtd,
            uf_origem=parsed_uf,
            ncm_consulta=ncm,
            custo_mercadoria_insumos_brl=parse_decimal(custo_insumos, "custo_insumos"),
            despesas_exportacao_logistica_brl=parse_decimal(despesas, "despesas"),
            spread_cambio_pct=parse_decimal(spread, "spread"),
            tarifa_fechamento_cambio_brl=parse_decimal(tarifa_cambio, "tarifa_cambio"),
            operacoes_ano_estimadas=operacoes_ano,
            faturamento_mercado_interno_12m=parse_decimal(fat_interno, "fat_interno"),
            rbt12_exportacao_atual=(
                parse_decimal(rbt12_exp, "rbt12_exp") if rbt12_exp is not None else None
            ),
            possui_insumos_importados=insumos_importados,
            custo_insumos_importados_brl=parse_decimal(custo_insumos_imp, "custo_insumos_imp"),
            aliquota_credito_insumos_pct=(
                parse_decimal(credito_insumos, "credito_insumos")
                if credito_insumos is not None
                else None
            ),
            fase_reforma=parsed_fase,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Modalidade={res.modalidade_efetiva} | Radar={res.radar_status} | "
        f"FOB={format_brl(res.valor_fob_brl)} | "
        f"Tributos={format_brl(res.tributos_exportacao_brl)} | "
        f"Lucro Líq.={format_brl(res.lucro_operacional_liquido_brl)} "
        f"({res.margem_liquida_pct}%) | "
        f"Melhor={res.regime_maior_margem}"
    )
