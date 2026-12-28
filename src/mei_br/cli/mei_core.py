"""Comandos CLI das Ferramentas 1 a 6 (CNAE, Desenquadramento, Perdão, Folha, NF, Gov)."""

from __future__ import annotations

import click

from mei_br.cli._common import (
    ANEXO_ME_OPTIONS,
    BOLETO_SUSPEITO_OPTIONS,
    CATEGORIA_MEI_OPTIONS,
    MODALIDADE_LICITACAO_OPTIONS,
    OBJETO_LICITACAO_OPTIONS,
    PORTE_COMPRAS_OPTIONS,
    SITUACAO_MEI_OPTIONS,
    TIPO_CLIENTE_NF_OPTIONS,
    TIPO_OPERACAO_NF_OPTIONS,
    VOLUME_VENDAS_PF_OPTIONS,
    parse_choice,
    parse_date,
    parse_decimal,
    print_json,
)
from mei_br.core.money import format_brl
from mei_br.engine import (
    run_cnae_mei,
    run_compras_publicas_mei,
    run_desenquadramento_mei,
    run_funcionario_mei,
    run_perdao_dividas_mei,
    run_preco_nfse_mei,
)
from mei_br.models import (
    CnaeLookupInput,
    ComprasPublicasInput,
    DesenquadramentoInput,
    FuncionarioMeiInput,
    PerdaoDividasInput,
    PrecoNfseInput,
)


@click.command(help="Ferramenta 1: Consulta ocupações permitidas (Anexo XI) e vedadas.")
@click.argument("consulta")
@click.option("--limite", default=10, type=int, help="Quantidade máxima de resultados (1-50).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def cnae(consulta: str, limite: int, ref_date_str: str | None, as_json: bool) -> None:
    res = run_cnae_mei(
        CnaeLookupInput(consulta=consulta, limite_resultados=limite),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(f"Consulta: '{res.consulta}' | Encontrados: {res.total_encontrados}")
    for item in res.resultados:
        flag18b = " [ART. 18-B: 20% INSS TOMADOR]" if item.art_18b_inss_20 else ""
        click.echo(
            f"- {item.ocupacao} ({item.cnae}) | {item.tabela.upper()} | "
            f"DAS {format_brl(item.das_mensal_estimado)}{flag18b}"
        )
    if res.provavel_vedado and res.vedadas_relacionadas:
        click.echo(f"VEDADO AO MEI: {res.vedadas_relacionadas[0].termo}")
        click.echo(f"Motivo: {res.vedadas_relacionadas[0].motivo_vedacao}")


@click.command(help="Ferramenta 2: Termômetro de desenquadramento, 80% de compras e MEI -> ME.")
@click.option("--categoria", default="servicos", help="Categoria tributária MEI.")
@click.option("--faturamento", required=True, help="Faturamento acumulado no ano (R$).")
@click.option("--compras", default="0.00", help="Compras de mercadorias no ano (R$).")
@click.option("--meses-atividade", default=12, type=int, help="Meses ativos no ano (1-12).")
@click.option("--meses-decorridos", default=12, type=int, help="Meses já decorridos (1-12).")
@click.option("--ano-abertura", is_flag=True, help="Marca ano de abertura do CNPJ.")
@click.option("--anexo-me", default="anexo_3", help="Anexo destino no Simples (anexo_1/2/3/5).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def desenquadramento(
    categoria: str,
    faturamento: str,
    compras: str,
    meses_atividade: int,
    meses_decorridos: int,
    ano_abertura: bool,
    anexo_me: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_cat = parse_choice(categoria, CATEGORIA_MEI_OPTIONS, "Categoria")
    parsed_anexo = parse_choice(anexo_me, ANEXO_ME_OPTIONS, "Anexo ME")
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria=parsed_cat,
            faturamento_acumulado_ano=parse_decimal(faturamento, "faturamento"),
            compras_mercadorias_ano=parse_decimal(compras, "compras"),
            meses_atividade_no_ano=meses_atividade,
            meses_decorridos=meses_decorridos,
            ano_abertura=ano_abertura,
            anexo_me_destino=parsed_anexo,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Status: {res.status} | Limite prop.: {format_brl(res.limite_proporcional_ano)} | "
        f"Uso: {res.percentual_limite_atingido}%"
    )
    click.echo(
        f"DAS excesso: {format_brl(res.das_excesso_estimado)} | "
        f"Trava 80% compras: {res.trava_80_compras_violada} | "
        f"Transição CGSN 198: {res.transicao_cgsn_198}"
    )


@click.command(help="Ferramenta 3: Perdão de dívidas MEI (LC 238/2026) & detector anti-golpe.")
@click.option("--divida-inss", default="0.00", help="Dívida de INSS vencida até 13/10/2026 (R$).")
@click.option("--meses-atraso", default=0, type=int, help="Meses em atraso até 13/10/2026.")
@click.option("--situacao", default="mei_ativo", help="mei_ativo | cnpj_baixado | desenquadrado_me")
@click.option("--nao-apurado", is_flag=True, help="Possui meses com Apurado = Não no PGMEI.")
@click.option("--acao-judicial", is_flag=True, help="Possui ação judicial sobre a dívida.")
@click.option("--golpe", default="nenhum", help="Tipo de boleto/cobrança suspeita.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def perdao(
    divida_inss: str,
    meses_atraso: int,
    situacao: str,
    nao_apurado: bool,
    acao_judicial: bool,
    golpe: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_sit = parse_choice(situacao, SITUACAO_MEI_OPTIONS, "Situação CNPJ")
    parsed_golpe = parse_choice(golpe, BOLETO_SUSPEITO_OPTIONS, "Tipo de cobrança suspeita")
    res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            situacao_atual_cnpj=parsed_sit,
            valor_divida_inss_ate_corte=parse_decimal(divida_inss, "divida_inss"),
            meses_em_atraso_ate_corte=meses_atraso,
            possui_meses_nao_apurados_pgmei=nao_apurado,
            possui_acao_judicial_divida=acao_judicial,
            cobranca_suspeita=parsed_golpe,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Elegível: {res.elegivel_remissao} | Modalidade: {res.modalidade_remissao} | "
        f"Perdoado: {format_brl(res.valor_estimado_perdoado)}"
    )
    click.echo(f"Exige 6 DAS em dia em 2027: {res.exige_6_meses_em_dia_2027}")


@click.command(help="Ferramenta 4: Custo real de 1 ou 2 empregados no MEI (art. 18-C).")
@click.option("--qtd", default=1, type=int, help="Quantidade de empregados (1-5).")
@click.option("--salario", default="1743.00", help="Salário base por empregado (R$).")
@click.option("--piso", default=None, help="Piso salarial da categoria opcional (R$).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def funcionario(
    qtd: int,
    salario: str,
    piso: str | None,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    res = run_funcionario_mei(
        FuncionarioMeiInput(
            quantidade_empregados=qtd,
            salario_base_por_empregado=parse_decimal(salario, "salario"),
            piso_salarial_categoria=parse_decimal(piso, "piso") if piso else None,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Empregados: {res.quantidade_empregados}/{res.limite_empregados_vigente} "
        f"(excede={res.excede_limite_empregados}) | Caixa total: "
        f"{format_brl(res.desembolso_mensal_caixa_total)} | Custo real total: "
        f"{format_brl(res.custo_real_mensal_total)}/mês"
    )


@click.command(name="preco-nfse", help="Ferramenta 5: Formação de preço, NF-e/NFS-e e MAED.")
@click.option("--categoria", default="servicos", help="Categoria MEI.")
@click.option(
    "--operacao",
    default="servicos_iss",
    help="servicos_iss | comercio_industria_icms | transporte_intermunicipal_cargas",
)
@click.option(
    "--cliente",
    "--tipo-cliente",
    "cliente",
    default="pessoa_juridica",
    help="pessoa_fisica | pessoa_juridica | orgao_publico | misto_pf_pj",
)
@click.option(
    "--volume-vendas-pf",
    default="nao_informado",
    help="nao_informado | baixo_esporadico | recorrente_alto",
)
@click.option("--custo-direto", default="50.00", help="Custo direto por unidade (R$).")
@click.option("--volume", default=30, type=int, help="Volume mensal estimado.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def preco_nfse(
    categoria: str,
    operacao: str,
    cliente: str,
    volume_vendas_pf: str,
    custo_direto: str,
    volume: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_cat = parse_choice(categoria, CATEGORIA_MEI_OPTIONS, "Categoria MEI")
    parsed_op = parse_choice(operacao, TIPO_OPERACAO_NF_OPTIONS, "Operação NF")
    parsed_cliente = parse_choice(cliente, TIPO_CLIENTE_NF_OPTIONS, "Tipo cliente")
    parsed_volume_pf = parse_choice(
        volume_vendas_pf, VOLUME_VENDAS_PF_OPTIONS, "Volume vendas PF"
    )
    res = run_preco_nfse_mei(
        PrecoNfseInput(
            categoria_mei=parsed_cat,
            tipo_operacao=parsed_op,
            tipo_cliente=parsed_cliente,
            volume_vendas_pf=parsed_volume_pf,
            custo_direto_unitario=parse_decimal(custo_direto, "custo_direto"),
            volume_mensal_estimado=volume,
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    estrategia_suffix = (
        f" | Estratégia PF: {res.estrategia_pf_recomendada}"
        if res.estrategia_pf_recomendada != "nao_aplicavel"
        else ""
    )
    click.echo(
        f"Preço sugerido: {format_brl(res.preco_venda_sugerido)} | "
        f"NF obrigatória: {res.emissao_nf_obrigatoria} ({res.modalidade_nf}){estrategia_suffix}"
    )


@click.command(name="compras-publicas", help="Ferramenta 6: Vender para o governo como MEI/ME.")
@click.option("--porte", default="mei", help="mei | mei_caminhoneiro | me | epp")
@click.option(
    "--objeto",
    default="servicos_comuns",
    help="bens_comuns | servicos_comuns | servicos_art_18b | obras_engenharia",
)
@click.option(
    "--modalidade",
    default="nao_sei",
    help="dispensa_eletronica | pregao_eletronico | concorrencia | contratamais_brasil | nao_sei",
)
@click.option("--valor", default="25000.00", help="Valor do item/contrato (R$).")
@click.option("--acumulado", default="0.00", help="Faturamento acumulado no ano (R$).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def compras_publicas(
    porte: str,
    objeto: str,
    modalidade: str,
    valor: str,
    acumulado: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_porte = parse_choice(porte, PORTE_COMPRAS_OPTIONS, "Porte")
    parsed_obj = parse_choice(objeto, OBJETO_LICITACAO_OPTIONS, "Objeto")
    parsed_mod = parse_choice(modalidade, MODALIDADE_LICITACAO_OPTIONS, "Modalidade")
    res = run_compras_publicas_mei(
        ComprasPublicasInput(
            porte_empresa=parsed_porte,
            objeto=parsed_obj,
            modalidade=parsed_mod,
            valor_estimado_item_ou_contrato=parse_decimal(valor, "valor"),
            faturamento_acumulado_ano=parse_decimal(acumulado, "acumulado"),
        ),
        reference_date=parse_date(ref_date_str),
    )
    if as_json:
        print_json(res.model_dump(mode="json"))
        return
    click.echo(f"Rota: {res.rota_recomendada}")
    click.echo(
        f"Contrata+Brasil={res.elegivel_contratamais_brasil} | "
        f"Excl.MEI={res.enquadra_exclusivo_mei_art48_iv} | "
        f"Excl.ME/EPP={res.enquadra_exclusivo_me_epp_art48_i} | "
        f"Teto MEI={res.impacto_teto_mei}"
    )
