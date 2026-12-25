"""Comandos meta da CLI (`params`, `demo`, `serve`)."""

from __future__ import annotations

import sys
from datetime import date
from decimal import Decimal

import click

from mei_br.cli._common import parse_date, print_json
from mei_br.core.money import format_brl
from mei_br.engine import (
    run_calendario_obrigacoes,
    run_capital_giro_split,
    run_cnae_mei,
    run_compras_publicas_mei,
    run_conflitos_mei,
    run_credito_oficial_mei,
    run_desenquadramento_mei,
    run_exportacao_produtos,
    run_exportacao_servicos,
    run_fator_r_me,
    run_funcionario_mei,
    run_guia_operacao_mei,
    run_importacao_produtos,
    run_irpf_mei,
    run_nanoempreendedor_mei_me,
    run_parcelamento_dividas,
    run_perdao_dividas_mei,
    run_preco_nfse_mei,
    run_previdencia_mei,
    run_raio_x,
    run_reforma_tributaria_me,
    run_rescisao_equipe,
    run_retirada_socios_me,
    run_segregacao_pgdas,
    run_simples_vs_presumido,
    run_unit_economics_difal,
    run_validador_xml,
)
from mei_br.mcp_server import run_stdio
from mei_br.models import (
    CalendarioObrigacoesInput,
    CapitalGiroSplitInput,
    CnaeLookupInput,
    ComprasPublicasInput,
    ConflitosMeiInput,
    CreditoOficialInput,
    DesenquadramentoInput,
    ExportacaoProdutosInput,
    ExportacaoServicosInput,
    FatorRInput,
    FuncionarioMeiInput,
    GuiaOperacaoMeiInput,
    ImportacaoProdutosInput,
    IrpfMeiInput,
    ItemXmlNfeResumo,
    NanoempreendedorInput,
    ParcelamentoDividasInput,
    PerdaoDividasInput,
    PrecoNfseInput,
    PrevidenciaMeiInput,
    RaioXInput,
    ReformaTributariaMeInput,
    RescisaoEquipeInput,
    RetiradaSociosMeInput,
    SegregacaoPgdasInput,
    SimplesVsPresumidoInput,
    UnitEconomicsDifalInput,
    ValidadorXmlInput,
)
from mei_br.params import list_parameter_versions, load_params


@click.command(help="Lista ou inspeciona as tabelas normativas versionadas (2026-2028).")
@click.option("--list", "list_all", is_flag=True, help="Lista todas as versões disponíveis.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
def params(list_all: bool, ref_date_str: str | None, as_json: bool) -> None:
    if list_all:
        versions = [m.model_dump(mode="json") for m in list_parameter_versions()]
        if as_json:
            print_json({"versoes": versions})
            return
        for item in versions:
            prov = " [PROVISÓRIO]" if item["provisional"] else ""
            click.echo(
                f"{item['version']} (vigência: {item['effective_from']}){prov} — "
                f"{item['description']}"
            )
        return

    ref_date = parse_date(ref_date_str)
    active = load_params(ref_date)
    if as_json:
        print_json(active.model_dump(mode="json"))
        return
    click.echo(
        f"Vigência: {active.meta.version} (desde {active.meta.effective_from}"
        + (", PROVISÓRIO" if active.meta.provisional else "")
        + ")"
    )
    click.echo(f"Salário mínimo: {format_brl(active.salario_minimo.valor)}")
    click.echo(
        f"Teto MEI geral: {format_brl(active.mei.limite_anual_geral)} | "
        f"Caminhoneiro: {format_brl(active.mei.limite_anual_caminhoneiro)} | "
        f"Máx. empregados: {active.mei.max_empregados}"
    )


@click.command(help="Executa cenários demonstrativos anônimos nas ferramentas do hub.")
@click.option("--date", "ref_date_str", default="2027-01-15", help="Data de referência.")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
def demo(ref_date_str: str, as_json: bool) -> None:
    ref_date = parse_date(ref_date_str)
    cnae_res = run_cnae_mei(CnaeLookupInput(consulta="eletricista", limite_resultados=3), ref_date)
    desenq_res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria="servicos",
            faturamento_acumulado_ano=Decimal("88500.00"),
            meses_decorridos=12,
        ),
        reference_date=date(2026, 12, 1) if ref_date is None else ref_date,
    )
    perdao_res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            valor_divida_inss_ate_corte=Decimal("3200.00"),
            meses_em_atraso_ate_corte=24,
            possui_meses_nao_apurados_pgmei=True,
        ),
        ref_date,
    )
    func_res = run_funcionario_mei(
        FuncionarioMeiInput(
            quantidade_empregados=2,
            salario_base_por_empregado=load_params(ref_date).salario_minimo.valor,
        ),
        ref_date,
    )
    preco_res = run_preco_nfse_mei(
        PrecoNfseInput(
            categoria_mei="servicos",
            tipo_operacao="servicos_iss",
            tipo_cliente="pessoa_fisica",
        ),
        ref_date,
    )
    gov_res = run_compras_publicas_mei(
        ComprasPublicasInput(
            porte_empresa="mei",
            objeto="servicos_art_18b",
            valor_estimado_item_ou_contrato=Decimal("28000.00"),
        ),
        ref_date,
    )
    irpf_res = run_irpf_mei(
        IrpfMeiInput(
            atividade="servicos",
            receita_bruta_anual=Decimal("80000.00"),
            despesas_comprovadas_anuais=Decimal("10000.00"),
        ),
        ref_date,
    )
    fator_r_res = run_fator_r_me(
        FatorRInput(faturamento_mensal=Decimal("15000.00")),
        ref_date,
    )
    prev_res = run_previdencia_mei(
        PrevidenciaMeiInput(
            tipo_mei="mei_geral",
            sexo="feminino",
            idade_atual=35,
            contribuicoes_em_dia_total=24,
            meses_a_complementar_gps_1910=12,
        ),
        ref_date,
    )
    ref_res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo="anexo_3",
            faturamento_mensal=Decimal("30000.00"),
            percentual_vendas_b2b=Decimal("80.00"),
            percentual_insumos_com_credito=Decimal("25.00"),
        ),
        ref_date,
    )
    exp_res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte="me_anexo_3",
            ocupacao_consulta="programador",
            moeda="USD",
            valor_mensal_moeda_estrangeira=Decimal("3000.00"),
            cotacao_cambio=Decimal("5.80"),
        ),
        ref_date,
    )
    conflitos_res = run_conflitos_mei(
        ConflitosMeiInput(
            possui_emprego_clt=True,
            salario_bruto_clt_mensal=Decimal("7500.00"),
            demitido_sem_justa_causa_ou_pedindo_seguro=True,
            mei_teve_faturamento_recente=False,
        ),
        ref_date,
    )
    credito_res = run_credito_oficial_mei(
        CreditoOficialInput(
            porte="mei",
            faturamento_anual_declarado=Decimal("80000.00"),
            valor_desejado=Decimal("20000.00"),
            prazo_meses=36,
            carencia_meses=3,
            lideranca_feminina_ou_selo_mulher=True,
        ),
        ref_date,
    )
    guia_res = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(
            operacao="baixar_mei",
            possui_dividas_das=True,
            recebeu_cobranca_taxa_abertura_ou_baixa=True,
            valor_taxa_cobrada_brl=Decimal("380.00"),
        ),
        ref_date,
    )
    seg_res = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo="anexo_1",
            receita_tributacao_normal_mensal=Decimal("10000.00"),
            receita_monofasico_e_icms_st_mensal=Decimal("8000.00"),
            receita_icms_st_mensal=Decimal("7000.00"),
        ),
        ref_date,
    )
    sp_res = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade="servicos_anexo_4",
            faturamento_mensal=Decimal("30000.00"),
            folha_mensal_empregados=Decimal("6000.00"),
            pro_labore_mensal=Decimal("3000.00"),
        ),
        ref_date,
    )
    nano_res = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade="motorista_entregador_app",
            receita_bruta_anual=Decimal("120000.00"),
            despesas_comprovadas_anuais=Decimal("36000.00"),
        ),
        ref_date,
    )
    ret_res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade="servicos_anexo_3",
            faturamento_mensal=Decimal("40000.00"),
            despesas_operacionais_mensais=Decimal("5000.00"),
            quantidade_socios=1,
            periodicidade_distribuicao="anual_unica",
            migrando_do_mei=True,
        ),
        ref_date,
    )
    parc_res = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte="me",
            valor_principal_das=Decimal("18000.00"),
            dias_atraso=180,
            inscrito_divida_ativa_pgfn=True,
            capacidade_pagamento_pgfn="c_baixa",
            recebeu_termo_exclusao=True,
        ),
        ref_date,
    )
    ue_res = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte="mei",
            preco_venda_unitario=Decimal("100.00"),
            custo_mercadoria_nf_unitario=Decimal("50.00"),
            frete_compra_unitario=Decimal("4.00"),
            uf_origem="SP",
            uf_destino="BA",
        ),
        ref_date,
    )
    rescisao_res = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador="me_anexo_1_2_3_5",
            salario_mensal_empregado=Decimal("2200.00"),
            quantidade_empregados_equipe=2,
            faturamento_mensal_empresa=Decimal("25000.00"),
            pro_labore_mensal_socios=Decimal("3000.00"),
            atividade_sujeita_fator_r=True,
            tipo_desligamento="acordo_484a",
        ),
        ref_date,
    )
    cal_res = run_calendario_obrigacoes(
        CalendarioObrigacoesInput(
            porte_perfil="mei_geral",
            ano_calendario=2027,
            possui_perdao_lc238=True,
            atividade_servicos_iss=True,
        ),
        ref_date,
    )
    capital_res = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario="me_simples_hibrido",
            fase_reforma="pleno_2033",
            faturamento_mensal=Decimal("40000.00"),
        ),
        ref_date,
    )
    xml_res = run_validador_xml(
        ValidadorXmlInput(
            tipo_documento="nfe",
            regime_emitente="me_simples_unificado",
            crt_informado=1,
            itens=[
                ItemXmlNfeResumo(
                    numero_item=1,
                    ncm="22021000",
                    cfop="5405",
                    csosn="102",
                    cst_pis_cofins="01",
                    valor_item=Decimal("5000.00"),
                )
            ],
        ),
        ref_date,
    )
    raiox_res = run_raio_x(
        RaioXInput(
            enquadramento="mei_geral",
            atividade_principal="servicos_anexo_5_fator_r",
            consulta_cnae_ou_ocupacao="eletricista",
            faturamento_12m=Decimal("105000.00"),
            vende_para_governo=True,
        ),
        ref_date,
    )
    import_res = run_importacao_produtos(
        ImportacaoProdutosInput(
            regime_tributario="me_simples_unificado",
            via_transporte="aereo",
            ncm_consulta="85171300",
            valor_fob_moeda=Decimal("2000.00"),
            frete_internacional_moeda=Decimal("300.00"),
            seguro_internacional_moeda=Decimal("20.00"),
            quantidade_unidades=20,
            uf_destino="SP",
        ),
        ref_date,
    )
    export_prod_res = run_exportacao_produtos(
        ExportacaoProdutosInput(
            regime_tributario="me_simples_unificado",
            atividade="industria_anexo_2",
            via_transporte="courier_expresso",
            ncm_consulta="61091000",
            uf_origem="SP",
        ),
        ref_date,
    )
    payload = {
        "cnae_eletricista": cnae_res.model_dump(mode="json"),
        "desenquadramento": desenq_res.model_dump(mode="json"),
        "perdao_dividas": perdao_res.model_dump(mode="json"),
        "funcionario_mei": func_res.model_dump(mode="json"),
        "preco_nfse": preco_res.model_dump(mode="json"),
        "compras_publicas": gov_res.model_dump(mode="json"),
        "irpf_mei": irpf_res.model_dump(mode="json"),
        "fator_r_me": fator_r_res.model_dump(mode="json"),
        "previdencia_mei": prev_res.model_dump(mode="json"),
        "reforma_tributaria_me": ref_res.model_dump(mode="json"),
        "exportacao_servicos": exp_res.model_dump(mode="json"),
        "conflitos_mei": conflitos_res.model_dump(mode="json"),
        "credito_oficial": credito_res.model_dump(mode="json"),
        "guia_operacao_mei": guia_res.model_dump(mode="json"),
        "segregacao_pgdas": seg_res.model_dump(mode="json"),
        "simples_vs_presumido": sp_res.model_dump(mode="json"),
        "nanoempreendedor": nano_res.model_dump(mode="json"),
        "retirada_socios_me": ret_res.model_dump(mode="json"),
        "parcelamento_dividas": parc_res.model_dump(mode="json"),
        "unit_economics_difal": ue_res.model_dump(mode="json"),
        "rescisao_equipe": rescisao_res.model_dump(mode="json"),
        "calendario_obrigacoes": cal_res.model_dump(mode="json"),
        "capital_de_giro_split": capital_res.model_dump(mode="json"),
        "validador_xml": xml_res.model_dump(mode="json"),
        "raio_x": raiox_res.model_dump(mode="json"),
        "importacao_produtos": import_res.model_dump(mode="json"),
        "exportacao_produtos": export_prod_res.model_dump(mode="json"),
    }
    if as_json:
        print_json(payload)
        return
    click.echo(f"== mei-br demo ({desenq_res.versao_tabela}) ==")
    click.echo(
        f"1) CNAE 'eletricista': {cnae_res.total_encontrados} resultados "
        f"(top DAS={format_brl(cnae_res.resultados[0].das_mensal_estimado)}, "
        f"art. 18-B={cnae_res.resultados[0].art_18b_inss_20})"
    )
    click.echo(
        f"2) Desenquadramento R$ 88,5 mil: status={desenq_res.status}, "
        f"teto={format_brl(desenq_res.limite_proporcional_ano)}"
    )
    click.echo(
        f"3) Perdão LC 238: modalidade={perdao_res.modalidade_remissao}, "
        f"perdoado={format_brl(perdao_res.valor_estimado_perdoado)}"
    )
    click.echo(
        f"4) Funcionários ({func_res.quantidade_empregados}): "
        f"custo real total={format_brl(func_res.custo_real_mensal_total)}/mês "
        f"(excede={func_res.excede_limite_empregados})"
    )
    click.echo(
        f"5) Preço & NF: sugerido={format_brl(preco_res.preco_venda_sugerido)}, "
        f"modalidade_nf={preco_res.modalidade_nf}"
    )
    click.echo(
        f"6) Vender para o Governo R$ 28 mil: excl_MEI={gov_res.enquadra_exclusivo_mei_art48_iv}, "
        f"comp_art18B={format_brl(gov_res.valor_comparativo_orgao)}"
    )
    click.echo(
        f"7) MEI no IRPF R$ 80 mil: isento={format_brl(irpf_res.parcela_isenta_mei)}, "
        f"tributável={format_brl(irpf_res.parcela_tributavel_mei)}, "
        f"IR={format_brl(irpf_res.irpf_anual_devido)}"
    )
    click.echo(
        f"8) Fator R ME R$ 15 mil/mês: pró-labore="
        f"{format_brl(fator_r_res.pro_labore_otimo_mensal)}, "
        f"economia anual={format_brl(fator_r_res.economia_anual_fator_r)} "
        f"({fator_r_res.anexo_recomendado})"
    )
    click.echo(
        f"9) Previdência MEI: INSS DAS={format_brl(prev_res.inss_das_mensal)}, "
        f"GPS 1910={format_brl(prev_res.gps_1910_mensal)}/mês, "
        f"qualidade={prev_res.status_qualidade_segurado}"
    )
    click.echo(
        f"10) Reforma ME R$ 30 mil/mês (80% B2B): unificado="
        f"{format_brl(ref_res.cenario_unificado_das.custo_total_empresa_mensal)}, "
        f"híbrido={format_brl(ref_res.cenario_hibrido_fora_das.custo_total_empresa_mensal)} "
        f"({ref_res.regime_recomendado})"
    )
    click.echo(
        f"11) Exportação USD 3.000 ({exp_res.porte}): "
        f"DAS exp.={format_brl(exp_res.das_com_isencao_exportacao_mensal)} "
        f"({exp_res.aliquota_efetiva_exportacao_pct}%), "
        f"líquido={format_brl(exp_res.valor_liquido_mensal_brl)}/mês"
    )
    click.echo(
        f"12) Conflitos MEI (CLT R$ 7,5 mil + SD): status={conflitos_res.status_geral}, "
        f"teto_INSS_exc={conflitos_res.excede_teto_inss}, "
        f"SD={conflitos_res.seguro_desemprego_status}"
    )
    click.echo(
        f"13) Crédito Oficial R$ 20 mil: melhor={credito_res.melhor_linha_codigo}, "
        f"economia máx.={format_brl(credito_res.economia_maxima_vs_mercado_brl)}"
    )
    click.echo(
        f"14) Guia .gov.br ({guia_res.operacao}): "
        f"custo={format_brl(guia_res.custo_oficial_portal_brl)}, "
        f"golpe={guia_res.alerta_golpe_ativo}"
    )
    click.echo(
        f"15) Segregação PGDAS-D ({seg_res.anexo}): "
        f"economia={format_brl(seg_res.economia_mensal)}/mês, "
        f"5 anos líq.={format_brl(seg_res.recuperacao_liquida_estimada)}"
    )
    click.echo(
        f"16) Simples ({sp_res.simples_nacional.anexo_aplicado}) vs. Presumido: "
        f"recomendado={sp_res.regime_recomendado}, "
        f"economia={format_brl(sp_res.economia_mensal_melhor_regime)}/mês"
    )
    click.echo(
        f"17) Nanoempreendedor vs. MEI vs. ME: "
        f"recomendado={nano_res.enquadramento_recomendado}, "
        f"renda líquida={format_brl(nano_res.renda_liquida_recomendada_anual)}/ano"
    )
    click.echo(
        f"18) Retirada Sócios ME: tipo={ret_res.natureza_juridica_recomendada.upper()}, "
        f"trava 50k={ret_res.qualquer_socio_aciona_trava_50k}, "
        f"economia calendário={format_brl(ret_res.economia_anual_calendario_total)}/ano"
    )
    click.echo(
        f"19) Parcelamento MEI/ME ({parc_res.porte.upper()}): "
        f"consolidado={format_brl(parc_res.divida_consolidada_total)}, "
        f"modalidade={parc_res.modalidade_recomendada}, "
        f"salto exclusão={format_brl(parc_res.salto_tributario_anual_exclusao)}/ano"
    )
    click.echo(
        f"20) Canais & DIFAL ({ue_res.uf_origem}->{ue_res.uf_destino}): "
        f"DIFAL={format_brl(ue_res.difal_aplicado_unitario)}/un., "
        f"melhor={ue_res.melhor_canal_codigo} ({format_brl(ue_res.melhor_margem_unitaria)}/un.)"
    )
    click.echo(
        f"21) Rescisão & Equipe ({rescisao_res.regime_empregador}): "
        f"TRCT={format_brl(rescisao_res.trct.desembolso_imediato_caixa_total)}, "
        f"13º Dez={format_brl(rescisao_res.calendario_picos.pico_caixa_13_dezembro_equipe)}, "
        f"Fator R destravado={rescisao_res.destrava_fator_r_anexo_iii}"
    )
    click.echo(
        f"22) Calendário .ics ({cal_res.porte_perfil} {cal_res.ano_calendario}): "
        f"eventos={cal_res.total_eventos} ({cal_res.eventos_criticos} críticos), "
        f"arquivo={cal_res.ics_nome_arquivo}"
    )
    click.echo(
        f"23) Capital de Giro & Split ({capital_res.fase_reforma}): "
        f"ciclo={capital_res.ciclo_financeiro_dias}d, "
        f"NCG={format_brl(capital_res.ncg_apos_split)} "
        f"(+{format_brl(capital_res.impacto_split_na_ncg)} Split)"
    )
    click.echo(
        f"24) Validador XML Offline ({xml_res.tipo_documento}): "
        f"status={xml_res.status_geral}, "
        f"erros={xml_res.total_erros}, alertas={xml_res.total_alertas}"
    )
    click.echo(
        f"25) Raio-X Completo MEI/ME: score={raiox_res.score_saude_fiscal}/100 "
        f"({raiox_res.saude_geral}), módulos={raiox_res.total_modulos_executados}, "
        f"riscos={raiox_res.total_riscos_identificados}, "
        f"economias={raiox_res.total_economias_identificadas}"
    )
    click.echo(
        f"26) Importação de Produtos ({import_res.modalidade_efetiva}): "
        f"CIF={format_brl(import_res.valor_aduaneiro_brl)}, "
        f"tributos={format_brl(import_res.total_tributos_aduaneiros_brl)}, "
        f"unit.={format_brl(import_res.custo_efetivo_unitario_brl)}/un."
    )
    click.echo(
        f"27) Exportação de Produtos ({export_prod_res.modalidade_efetiva}): "
        f"FOB={format_brl(export_prod_res.valor_fob_brl)}, "
        f"tributos={format_brl(export_prod_res.tributos_exportacao_brl)}, "
        f"lucro={format_brl(export_prod_res.lucro_operacional_liquido_brl)} "
        f"({export_prod_res.margem_liquida_pct}%)"
    )


@click.command(help="Inicia o servidor MCP sobre stdio.")
def serve() -> None:
    """Inicia o servidor MCP `mei-br` sobre stdio."""
    if sys.stdin.isatty():
        click.echo("Iniciando servidor MCP mei-br sobre stdio...", err=True)
    run_stdio()
