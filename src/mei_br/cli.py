"""Interface CLI (`mei-br`) construída com Click e saída opcional em JSON."""

from __future__ import annotations

import json
import sys
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import click

from mei_br import __version__
from mei_br.core.money import format_brl
from mei_br.core.xml_sanitizer import sanitize_fiscal_xml
from mei_br.engine import (
    run_calendario_obrigacoes,
    run_capital_giro_split,
    run_cnae_mei,
    run_compras_publicas_mei,
    run_conflitos_mei,
    run_credito_oficial_mei,
    run_desenquadramento_mei,
    run_exportacao_servicos,
    run_fator_r_me,
    run_funcionario_mei,
    run_guia_operacao_mei,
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
    AnexoSimplesMe,
    AnexoSimplesTodos,
    AtividadeNanoMeiMe,
    AtividadeRaioX,
    AtividadeSimplesVsPresumido,
    BaseDifalTipo,
    BoletoSuspeitoTipo,
    CalendarioObrigacoesInput,
    CapagPgfn,
    CapitalGiroSplitInput,
    CategoriaMei,
    CnaeLookupInput,
    ComprasPublicasInput,
    ConflitosMeiInput,
    CreditoOficialInput,
    DesenquadramentoInput,
    EnquadramentoRaioX,
    ExportacaoServicosInput,
    FaseReformaTributaria,
    FatorRInput,
    FuncionarioMeiInput,
    GuiaOperacaoMeiInput,
    IrpfAtividadeMei,
    IrpfMeiInput,
    ItemXmlNfeResumo,
    ModalidadeLicitacao,
    MoedaExportacao,
    NanoempreendedorInput,
    ObjetoLicitacao,
    OperacaoGuiaMei,
    ParcelamentoDividasInput,
    PerdaoDividasInput,
    PeriodicidadeDistribuicao,
    PlanoInssAutonomo,
    PorteCalendario,
    PorteCredito,
    PorteExportacao,
    PorteParcelamento,
    PorteUnitEconomics,
    PrecoNfseInput,
    PrevidenciaMeiInput,
    RaioXInput,
    ReformaTributariaMeInput,
    RegimeEmitenteXml,
    RegimeEmpregadorEquipe,
    RegimeSplitPayment,
    RescisaoEquipeInput,
    RetiradaSociosMeInput,
    SegregacaoPgdasInput,
    SexoPrevidencia,
    SimplesVsPresumidoInput,
    SistemaAmortizacao,
    SituacaoCnpjMei,
    TipoClienteNf,
    TipoDesligamentoTrct,
    TipoDestinatarioXml,
    TipoDocumentoXml,
    TipoMeiPrevidencia,
    TipoOperacaoNf,
    UfBrasil,
    UnitEconomicsDifalInput,
    ValidadorXmlInput,
)
from mei_br.params import list_parameter_versions, load_params


def _parse_date(raw: str | None) -> date | None:
    if raw is None:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise click.BadParameter(f"Data inválida '{raw}'. Use o formato YYYY-MM-DD.") from exc


def _parse_decimal(raw: str, label: str = "valor") -> Decimal:
    try:
        return Decimal(raw.replace(",", "."))
    except InvalidOperation as exc:
        raise click.BadParameter(f"Valor decimal inválido para {label}: '{raw}'.") from exc


def _print_json(payload: Any) -> None:
    click.echo(json.dumps(payload, ensure_ascii=False, indent=2))


@click.group(help="Motor determinístico, offline e zero-PII para MEI e ME no Brasil.")
@click.version_option(version=__version__, prog_name="mei-br")
def main() -> None:
    """Grupo principal da CLI `mei-br`."""


@main.command(help="Lista ou inspeciona as tabelas normativas versionadas (2026-2028).")
@click.option("--list", "list_all", is_flag=True, help="Lista todas as versões disponíveis.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
def params(list_all: bool, ref_date_str: str | None, as_json: bool) -> None:
    if list_all:
        versions = [m.model_dump(mode="json") for m in list_parameter_versions()]
        if as_json:
            _print_json({"versoes": versions})
            return
        for item in versions:
            prov = " [PROVISÓRIO]" if item["provisional"] else ""
            click.echo(
                f"{item['version']} (vigência: {item['effective_from']}){prov} — "
                f"{item['description']}"
            )
        return

    ref_date = _parse_date(ref_date_str)
    active = load_params(ref_date)
    if as_json:
        _print_json(active.model_dump(mode="json"))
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


@main.command(help="Executa cenários demonstrativos anônimos nas ferramentas do hub.")
@click.option("--date", "ref_date_str", default="2027-01-15", help="Data de referência.")
@click.option("--json", "as_json", is_flag=True, help="Saída estruturada em JSON.")
def demo(ref_date_str: str, as_json: bool) -> None:
    ref_date = _parse_date(ref_date_str)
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
    }
    if as_json:
        _print_json(payload)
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
        f"tributavel={format_brl(irpf_res.parcela_tributavel_mei)}, "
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
        f"economia max.={format_brl(credito_res.economia_maxima_vs_mercado_brl)}"
    )
    click.echo(
        f"14) Guia .gov.br ({guia_res.operacao}): "
        f"custo={format_brl(guia_res.custo_oficial_portal_brl)}, "
        f"golpe={guia_res.alerta_golpe_ativo}"
    )
    click.echo(
        f"15) Segregação PGDAS-D ({seg_res.anexo}): "
        f"economia={format_brl(seg_res.economia_mensal)}/mês, "
        f"5 anos liq={format_brl(seg_res.recuperacao_liquida_estimada)}"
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
        f"21) Rescisao & Equipe ({rescisao_res.regime_empregador}): "
        f"TRCT={format_brl(rescisao_res.trct.desembolso_imediato_caixa_total)}, "
        f"13o Dez={format_brl(rescisao_res.calendario_picos.pico_caixa_13_dezembro_equipe)}, "
        f"Fator R destravado={rescisao_res.destrava_fator_r_anexo_iii}"
    )
    click.echo(
        f"22) Calendario .ics ({cal_res.porte_perfil} {cal_res.ano_calendario}): "
        f"eventos={cal_res.total_eventos} ({cal_res.eventos_criticos} criticos), "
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
        f"({raiox_res.saude_geral}), modulos={raiox_res.total_modulos_executados}, "
        f"riscos={raiox_res.total_riscos_identificados}, "
        f"economias={raiox_res.total_economias_identificadas}"
    )


@main.command(help="Ferramenta 1: Consulta ocupações permitidas (Anexo XI) e vedadas.")
@click.argument("consulta")
@click.option("--limite", default=10, type=int, help="Quantidade máxima de resultados (1-50).")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def cnae(consulta: str, limite: int, ref_date_str: str | None, as_json: bool) -> None:
    res = run_cnae_mei(
        CnaeLookupInput(consulta=consulta, limite_resultados=limite),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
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


@main.command(help="Ferramenta 2: Termômetro de desenquadramento, 80% de compras e MEI -> ME.")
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
    categoria: CategoriaMei,
    faturamento: str,
    compras: str,
    meses_atividade: int,
    meses_decorridos: int,
    ano_abertura: bool,
    anexo_me: AnexoSimplesMe,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    res = run_desenquadramento_mei(
        DesenquadramentoInput(
            categoria=categoria,
            faturamento_acumulado_ano=_parse_decimal(faturamento, "faturamento"),
            compras_mercadorias_ano=_parse_decimal(compras, "compras"),
            meses_atividade_no_ano=meses_atividade,
            meses_decorridos=meses_decorridos,
            ano_abertura=ano_abertura,
            anexo_me_destino=anexo_me,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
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


@main.command(help="Ferramenta 3: Perdão de dívidas MEI (LC 238/2026) & detector anti-golpe.")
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
    situacao: SituacaoCnpjMei,
    nao_apurado: bool,
    acao_judicial: bool,
    golpe: BoletoSuspeitoTipo,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    res = run_perdao_dividas_mei(
        PerdaoDividasInput(
            situacao_atual_cnpj=situacao,
            valor_divida_inss_ate_corte=_parse_decimal(divida_inss, "divida_inss"),
            meses_em_atraso_ate_corte=meses_atraso,
            possui_meses_nao_apurados_pgmei=nao_apurado,
            possui_acao_judicial_divida=acao_judicial,
            cobranca_suspeita=golpe,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Elegível: {res.elegivel_remissao} | Modalidade: {res.modalidade_remissao} | "
        f"Perdoado: {format_brl(res.valor_estimado_perdoado)}"
    )
    click.echo(f"Exige 6 DAS em dia em 2027: {res.exige_6_meses_em_dia_2027}")


@main.command(help="Ferramenta 4: Custo real de 1 ou 2 empregados no MEI (art. 18-C).")
@click.option("--qtd", default=1, type=int, help="Quantidade de empregados (1-5).")
@click.option("--salario", default="1744.00", help="Salário base por empregado (R$).")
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
            salario_base_por_empregado=_parse_decimal(salario, "salario"),
            piso_salarial_categoria=_parse_decimal(piso, "piso") if piso else None,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Empregados: {res.quantidade_empregados}/{res.limite_empregados_vigente} "
        f"(excede={res.excede_limite_empregados}) | Caixa total: "
        f"{format_brl(res.desembolso_mensal_caixa_total)} | Custo real total: "
        f"{format_brl(res.custo_real_mensal_total)}/mês"
    )


@main.command(name="preco-nfse", help="Ferramenta 5: Formação de preço, NF-e/NFS-e e MAED.")
@click.option("--categoria", default="servicos", help="Categoria MEI.")
@click.option(
    "--operacao",
    default="servicos_iss",
    help="servicos_iss | comercio_industria_icms | transporte_intermunicipal_cargas",
)
@click.option(
    "--cliente", default="pessoa_juridica", help="pessoa_fisica | pessoa_juridica | orgao_publico"
)
@click.option("--custo-direto", default="50.00", help="Custo direto por unidade (R$).")
@click.option("--volume", default=30, type=int, help="Volume mensal estimado.")
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def preco_nfse(
    categoria: CategoriaMei,
    operacao: TipoOperacaoNf,
    cliente: TipoClienteNf,
    custo_direto: str,
    volume: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    res = run_preco_nfse_mei(
        PrecoNfseInput(
            categoria_mei=categoria,
            tipo_operacao=operacao,
            tipo_cliente=cliente,
            custo_direto_unitario=_parse_decimal(custo_direto, "custo_direto"),
            volume_mensal_estimado=volume,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Preço sugerido: {format_brl(res.preco_venda_sugerido)} | "
        f"NF obrigatória: {res.emissao_nf_obrigatoria} ({res.modalidade_nf})"
    )


@main.command(name="compras-publicas", help="Ferramenta 6: Vender para o governo como MEI/ME.")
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
    objeto: ObjetoLicitacao,
    modalidade: ModalidadeLicitacao,
    valor: str,
    acumulado: str,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    if porte not in {"mei", "mei_caminhoneiro", "me", "epp"}:
        raise click.BadParameter(f"Porte inválido: {porte}")
    res = run_compras_publicas_mei(
        ComprasPublicasInput(
            porte_empresa=porte,  # type: ignore[arg-type]
            objeto=objeto,
            modalidade=modalidade,
            valor_estimado_item_ou_contrato=_parse_decimal(valor, "valor"),
            faturamento_acumulado_ano=_parse_decimal(acumulado, "acumulado"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(f"Rota: {res.rota_recomendada}")
    click.echo(
        f"Contrata+Brasil={res.elegivel_contratamais_brasil} | "
        f"Excl.MEI={res.enquadra_exclusivo_mei_art48_iv} | "
        f"Excl.ME/EPP={res.enquadra_exclusivo_me_epp_art48_i} | "
        f"Teto MEI={res.impacto_teto_mei}"
    )


@main.command(help="Ferramenta 7: Apura lucro isento vs. tributável do MEI no IRPF (Lei 15.270).")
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
    if atividade not in {"comercio_industria_carga", "transporte_passageiros", "servicos"}:
        raise click.BadParameter(f"Atividade inválida: {atividade}")
    parsed_ativ: IrpfAtividadeMei = atividade  # type: ignore[assignment]
    res = run_irpf_mei(
        IrpfMeiInput(
            atividade=parsed_ativ,
            receita_bruta_anual=_parse_decimal(receita, "receita"),
            despesas_comprovadas_anuais=_parse_decimal(despesas, "despesas"),
            possui_escrituracao_contabil=escrituracao,
            outros_rendimentos_tributaveis_anuais=_parse_decimal(
                outros_rendimentos, "outros_rendimentos"
            ),
            contribuicao_previdenciaria_anual=_parse_decimal(inss_pago, "inss_pago"),
            dependentes=dependentes,
            outras_deducoes_legais_anuais=_parse_decimal(outras_deducoes, "outras_deducoes"),
            custo_anual_contador_escrituracao=_parse_decimal(custo_contador, "custo_contador"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Lucro={format_brl(res.lucro_liquido_mei)} | "
        f"Isento={format_brl(res.parcela_isenta_mei)} | "
        f"Tributavel={format_brl(res.parcela_tributavel_mei)} | "
        f"IRPF={format_brl(res.irpf_anual_devido)} (Obrigatório={res.obrigado_declarar_irpf})"
    )


@main.command(name="fator-r", help="Ferramenta 8: Otimiza Fator R >= 28% e pró-labore na ME.")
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
            faturamento_mensal=_parse_decimal(faturamento, "faturamento"),
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            folha_12m_atual=(
                _parse_decimal(folha_12m, "folha_12m") if folha_12m is not None else None
            ),
            folha_empregados_mensal=_parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_atual_mensal=(
                _parse_decimal(pro_labore_atual, "pro_labore_atual")
                if pro_labore_atual is not None
                else None
            ),
            dependentes_irpf=dependentes,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Pró-labore ótimo={format_brl(res.pro_labore_otimo_mensal)} | "
        f"Recomendado={res.anexo_recomendado} | "
        f"Economia={format_brl(res.economia_mensal_fator_r)}/mês "
        f"({format_brl(res.economia_anual_fator_r)}/ano)"
    )


@main.command(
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
    if tipo_mei not in {"mei_geral", "mei_caminhoneiro"}:
        raise click.BadParameter(f"Tipo MEI inválido: {tipo_mei}")
    if sexo not in {"feminino", "masculino"}:
        raise click.BadParameter(f"Sexo inválido: {sexo}")
    parsed_tipo: TipoMeiPrevidencia = tipo_mei  # type: ignore[assignment]
    parsed_sexo: SexoPrevidencia = sexo  # type: ignore[assignment]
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
            salario_contribuicao_externo_mensal=_parse_decimal(salario_externo, "salario_externo"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"INSS DAS={format_brl(res.inss_das_mensal)} ({res.aliquota_das_inss_pct}%) | "
        f"GPS 1910={format_brl(res.gps_1910_mensal)}/mês | "
        f"Qualidade={res.status_qualidade_segurado}"
    )


@main.command(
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
    if anexo not in {"anexo_1", "anexo_2", "anexo_3", "anexo_5"}:
        raise click.BadParameter(f"Anexo inválido: {anexo}")
    if fase not in {"vigente_2027_2028", "pleno_2033"}:
        raise click.BadParameter(f"Fase inválida: {fase}")
    parsed_anexo: AnexoSimplesMe = anexo  # type: ignore[assignment]
    parsed_fase: FaseReformaTributaria = fase  # type: ignore[assignment]
    res = run_reforma_tributaria_me(
        ReformaTributariaMeInput(
            anexo=parsed_anexo,
            faturamento_mensal=_parse_decimal(faturamento, "faturamento"),
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            percentual_vendas_b2b=_parse_decimal(b2b, "b2b"),
            percentual_insumos_com_credito=_parse_decimal(insumos, "insumos"),
            fase_reforma=parsed_fase,
            aliquota_iva_personalizada_pct=_parse_decimal(iva, "iva") if iva is not None else None,
            custo_contabilidade_extra_hibrido_mensal=_parse_decimal(contab_extra, "contab_extra"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Unificado DAS={format_brl(res.cenario_unificado_das.custo_total_empresa_mensal)} | "
        f"Híbrido={format_brl(res.cenario_hibrido_fora_das.custo_total_empresa_mensal)} | "
        f"Crédito extra B2B={format_brl(res.credito_extra_b2b_hibrido_mensal)} | "
        f"Recomendação={res.regime_recomendado}"
    )


@main.command(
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
    if porte not in {"mei", "me_anexo_3", "me_anexo_5"}:
        raise click.BadParameter(f"Porte inválido: {porte}")
    if moeda not in {"USD", "EUR", "GBP"}:
        raise click.BadParameter(f"Moeda inválida: {moeda}")
    parsed_porte: PorteExportacao = porte  # type: ignore[assignment]
    parsed_moeda: MoedaExportacao = moeda  # type: ignore[assignment]
    res = run_exportacao_servicos(
        ExportacaoServicosInput(
            porte=parsed_porte,
            ocupacao_consulta=ocupacao,
            moeda=parsed_moeda,
            valor_mensal_moeda_estrangeira=_parse_decimal(valor, "valor"),
            cotacao_cambio=_parse_decimal(cotacao, "cotacao"),
            spread_cambio_pct=_parse_decimal(spread, "spread"),
            tarifa_fixa_remessa_brl=_parse_decimal(tarifa, "tarifa"),
            iof_cambio_pct=_parse_decimal(iof, "iof"),
            resultado_verificado_no_exterior=not resultado_brasil,
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            pro_labore_mensal=_parse_decimal(pro_labore, "pro_labore")
            if pro_labore is not None
            else None,
            custo_contabilidade_mensal=_parse_decimal(contab, "contab"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Bruto={format_brl(res.receita_bruta_mensal_brl)} | "
        f"DAS exp.={format_brl(res.das_com_isencao_exportacao_mensal)} "
        f"({res.aliquota_efetiva_exportacao_pct}%) | "
        f"Economia={format_brl(res.economia_tributaria_exportacao_mensal)}/mês | "
        f"Líquido={format_brl(res.valor_liquido_mensal_brl)}/mês"
    )


@main.command(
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
    if tipo_mei not in {"mei_geral", "mei_caminhoneiro"}:
        raise click.BadParameter(f"Tipo MEI inválido: {tipo_mei}")
    parsed_tipo: TipoMeiPrevidencia = tipo_mei  # type: ignore[assignment]
    res = run_conflitos_mei(
        ConflitosMeiInput(
            possui_emprego_clt=clt,
            salario_bruto_clt_mensal=_parse_decimal(salario_clt, "salario_clt"),
            tipo_mei=parsed_tipo,
            demitido_sem_justa_causa_ou_pedindo_seguro=seguro_desemprego,
            mei_teve_faturamento_recente=mei_faturou,
            recebe_bolsa_familia=bolsa_familia,
            pessoas_na_familia=pessoas_familia,
            renda_familiar_outras_fontes_mensal=_parse_decimal(renda_familia, "renda_familia"),
            lucro_mensal_mei_estimado=_parse_decimal(lucro_mei, "lucro_mei"),
            socio_titular_outra_empresa=socio_outra,
            possui_filial=filial,
            servidor_publico_federal=servidor_federal,
            servidor_estadual_ou_municipal=servidor_local,
            recebe_beneficio_inss_incapacidade_ou_bpc=beneficio_inss_incap,
            pensionista_ou_aposentado_idade=aposentado_pensionista,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Pode ser MEI={res.pode_ser_mei} | Status={res.status_geral} | "
        f"INSS comb.={format_brl(res.salario_contribuicao_combinado_inss)} "
        f"(excede={res.excede_teto_inss}) | SD={res.seguro_desemprego_status} | "
        f"BF={res.bolsa_familia_status}"
    )


@main.command(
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
    if porte not in {"mei", "me_ate_360k", "me_geral"}:
        raise click.BadParameter(f"Porte inválido: {porte}")
    if sistema not in {"price", "sac"}:
        raise click.BadParameter(f"Sistema inválido: {sistema}")
    parsed_porte: PorteCredito = porte  # type: ignore[assignment]
    parsed_sis: SistemaAmortizacao = sistema  # type: ignore[assignment]
    res = run_credito_oficial_mei(
        CreditoOficialInput(
            porte=parsed_porte,
            faturamento_anual_declarado=_parse_decimal(faturamento, "faturamento"),
            valor_desejado=_parse_decimal(valor, "valor"),
            prazo_meses=prazo,
            carencia_meses=carencia,
            sistema=parsed_sis,
            lideranca_feminina_ou_selo_mulher=lideranca_feminina,
            saldo_devedor_pronampe_ativo=_parse_decimal(saldo_pronampe, "saldo_pronampe"),
            taxa_selic_anual_pct=_parse_decimal(selic, "selic") if selic is not None else None,
            taxa_mercado_mensal_pct=(
                _parse_decimal(taxa_mercado, "taxa_mercado") if taxa_mercado is not None else None
            ),
            pedido_taxa_antecipada_intermediario=taxa_antecipada,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Melhor linha={res.melhor_linha_nome} | Economia vs. mercado="
        f"{format_brl(res.economia_maxima_vs_mercado_brl)}"
    )
    for linha in res.linhas:
        click.echo(
            f"- {linha.nome}: elegivel={linha.elegivel} | CET={linha.cet_anual_aproximado_pct}% | "
            f"1ª parc={format_brl(linha.primeira_parcela)} | total={format_brl(linha.total_pago)}"
        )


@main.command(
    name="guia",
    help="Ferramenta 15: Guia oficial .gov.br anti-golpe (Abrir, Alterar, Migrar ou Baixar).",
)
@click.option(
    "--operacao",
    default="abrir_mei",
    help="abrir_mei | alterar_mei | migrar_mei_para_me | baixar_mei",
)
@click.option("--empregado", is_flag=True, help="Possui empregado ativo registrado no eSocial.")
@click.option("--dividas", is_flag=True, help="Possui debitos DAS pendentes no PGMEI/PGFN.")
@click.option(
    "--inscricao",
    is_flag=True,
    help="Possui inscricao municipal (prefeitura) ou estadual (SEFAZ) ativa.",
)
@click.option(
    "--cobranca-taxa",
    is_flag=True,
    help="Recebeu boleto, Pix ou cobranca privada para abrir, alterar ou baixar MEI.",
)
@click.option(
    "--valor-taxa",
    default="0.00",
    help="Valor da taxa cobrada pelo intermediario/site suspeito (R$).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referencia (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saida em JSON.")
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
    if operacao not in {"abrir_mei", "alterar_mei", "migrar_mei_para_me", "baixar_mei"}:
        raise click.BadParameter(f"Operacao invalida: {operacao}")
    parsed_op: OperacaoGuiaMei = operacao  # type: ignore[assignment]
    res = run_guia_operacao_mei(
        GuiaOperacaoMeiInput(
            operacao=parsed_op,
            possui_empregado=empregado,
            possui_dividas_das=dividas,
            possui_inscricao_municipal_ou_estadual=inscricao,
            recebeu_cobranca_taxa_abertura_ou_baixa=cobranca_taxa,
            valor_taxa_cobrada_brl=_parse_decimal(valor_taxa, "valor_taxa"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Operacao={res.titulo_fluxo} | Custo oficial={format_brl(res.custo_oficial_portal_brl)} "
        f"| Golpe={res.alerta_golpe_ativo}"
    )
    click.echo(f"Portal oficial: {res.portal_principal_url}")
    click.echo(f"Anti-golpe: {res.mensagem_antigolpe}")
    for passo in res.passos_praticos:
        click.echo(f"- Passo {passo.ordem} ({passo.canal}): {passo.url_oficial}")


@main.command(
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
    if anexo not in {"anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"}:
        raise click.BadParameter(f"Anexo inválido: {anexo}")
    parsed_anexo: AnexoSimplesTodos = anexo  # type: ignore[assignment]
    res = run_segregacao_pgdas(
        SegregacaoPgdasInput(
            anexo=parsed_anexo,
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            receita_tributacao_normal_mensal=_parse_decimal(normal, "normal"),
            receita_monofasico_pis_cofins_mensal=_parse_decimal(monofasico, "monofasico"),
            receita_icms_st_mensal=_parse_decimal(icms_st, "icms_st"),
            receita_monofasico_e_icms_st_mensal=_parse_decimal(monofasico_st, "monofasico_st"),
            receita_iss_retido_mensal=_parse_decimal(iss_retido, "iss_retido"),
            meses_retroativos_recuperacao=meses_retroativos,
            taxa_honorarios_recuperacao_pct=_parse_decimal(honorarios_pct, "honorarios_pct"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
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


@main.command(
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
    valid_atividades = {
        "comercio",
        "industria",
        "servicos_anexo_3",
        "servicos_anexo_4",
        "servicos_anexo_5_fator_r",
        "transporte_passageiros",
    }
    if atividade not in valid_atividades:
        raise click.BadParameter(f"Atividade inválida: {atividade}")
    parsed_atv: AtividadeSimplesVsPresumido = atividade  # type: ignore[assignment]
    res = run_simples_vs_presumido(
        SimplesVsPresumidoInput(
            atividade=parsed_atv,
            faturamento_mensal=_parse_decimal(faturamento, "faturamento"),
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            folha_mensal_empregados=_parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_mensal=_parse_decimal(pro_labore, "pro_labore"),
            aliquota_iss_municipal_pct=_parse_decimal(iss_pct, "iss_pct"),
            aliquota_icms_efetiva_pct=_parse_decimal(icms_pct, "icms_pct"),
            aliquota_rat_pct=_parse_decimal(rat_pct, "rat_pct"),
            custo_contabilidade_simples_mensal=_parse_decimal(contab_simples, "contab_simples"),
            custo_contabilidade_presumido_mensal=_parse_decimal(
                contab_presumido, "contab_presumido"
            ),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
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


@main.command(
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
    if atividade not in {"servicos", "comercio", "motorista_entregador_app"}:
        raise click.BadParameter(f"Atividade inválida: {atividade}")
    if inss_autonomo not in {"simplificado_11", "normal_20", "nenhum"}:
        raise click.BadParameter(f"Plano INSS inválido: {inss_autonomo}")
    if anexo_me not in {"anexo_1", "anexo_2", "anexo_3", "anexo_4", "anexo_5"}:
        raise click.BadParameter(f"Anexo ME inválido: {anexo_me}")
    parsed_atv: AtividadeNanoMeiMe = atividade  # type: ignore[assignment]
    parsed_inss: PlanoInssAutonomo = inss_autonomo  # type: ignore[assignment]
    parsed_anexo: AnexoSimplesTodos = anexo_me  # type: ignore[assignment]
    res = run_nanoempreendedor_mei_me(
        NanoempreendedorInput(
            atividade=parsed_atv,
            receita_bruta_anual=_parse_decimal(receita, "receita"),
            despesas_comprovadas_anuais=_parse_decimal(despesas, "despesas"),
            precisa_emitir_nf_pj_b2b=nf_b2b,
            profissao_regulamentada_ou_socio_pj=regulamentada_ou_socio,
            plano_inss_autonomo=parsed_inss,
            anexo_me=parsed_anexo,
            custo_contabilidade_me_mensal=_parse_decimal(contab_me, "contab_me"),
            dependentes_irpf=dependentes,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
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


@main.command(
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
    valid_atv = {
        "comercio",
        "industria",
        "servicos_anexo_3",
        "servicos_anexo_4",
        "servicos_anexo_5_fator_r",
        "transporte_passageiros",
    }
    if atividade not in valid_atv:
        raise click.BadParameter(f"Atividade inválida: {atividade}")
    if periodicidade not in {"mensal", "trimestral", "semestral", "anual_unica"}:
        raise click.BadParameter(f"Periodicidade inválida: {periodicidade}")
    parsed_atv: AtividadeSimplesVsPresumido = atividade  # type: ignore[assignment]
    parsed_per: PeriodicidadeDistribuicao = periodicidade  # type: ignore[assignment]
    res = run_retirada_socios_me(
        RetiradaSociosMeInput(
            atividade=parsed_atv,
            faturamento_mensal=_parse_decimal(faturamento, "faturamento"),
            rbt12_atual=_parse_decimal(rbt12, "rbt12") if rbt12 is not None else None,
            despesas_operacionais_mensais=_parse_decimal(despesas, "despesas"),
            folha_mensal_empregados=_parse_decimal(folha_empregados, "folha_empregados"),
            pro_labore_total_mensal=(
                _parse_decimal(pro_labore, "pro_labore") if pro_labore is not None else None
            ),
            quantidade_socios=socios,
            participacao_socio_principal_pct=(
                _parse_decimal(cota_principal, "cota_principal")
                if cota_principal is not None
                else None
            ),
            possui_escrituracao_contabil=contabilidade,
            periodicidade_distribuicao=parsed_per,
            dependentes_socio_principal=dependentes,
            outras_rendas_pf_anuais_socio_principal=_parse_decimal(outras_rendas, "outras_rendas"),
            migrando_do_mei=migrando_mei,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Anexo={res.anexo_aplicado} | "
        f"Pró-labore={format_brl(res.pro_labore_aplicado_total_mensal)} | "
        f"Lucro isento={format_brl(res.lucro_isento_total_mensal)}/mês | "
        f"Trava 50k={res.qualquer_socio_aciona_trava_50k} | "
        f"Tipo={res.natureza_juridica_recomendada.upper()}"
    )


@main.command(
    name="parcelamento",
    help="Ferramenta 20: Parcelamento MEI/ME (PGFN vs. 60x) e Risco de Exclusao Simples.",
)
@click.option("--porte", default="me", help="mei | me")
@click.option("--principal", default="18000.00", help="Principal de DAS em atraso (R$).")
@click.option("--dias-atraso", default=180, type=int, help="Dias medios de atraso (1-1825).")
@click.option("--selic", default=None, help="Taxa Selic anual (% - opcional, padrao tabela).")
@click.option("--pgfn", is_flag=True, help="Marca debito ja inscrito em Divida Ativa (PGFN).")
@click.option(
    "--capag",
    default="c_baixa",
    help="a_alta | b_media | c_baixa | d_irrecuperavel",
)
@click.option(
    "--termo-exclusao",
    is_flag=True,
    help="Indica recebimento de Termo de Exclusao no DTE-SN.",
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
@click.option("--folha-mensal", default="3000.00", help="Pro-labore / folha mensal (R$).")
@click.option("--aliquota-local", default="5.00", help="Aliquota efetiva de ISS ou ICMS (%).")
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
    if porte not in {"mei", "me"}:
        raise click.BadParameter(f"Porte inválido: {porte}")
    if capag not in {"a_alta", "b_media", "c_baixa", "d_irrecuperavel"}:
        raise click.BadParameter(f"CAPAG inválida: {capag}")
    valid_atv = {
        "comercio",
        "industria",
        "servicos_anexo_3",
        "servicos_anexo_4",
        "servicos_anexo_5_fator_r",
        "transporte_passageiros",
    }
    if atividade not in valid_atv:
        raise click.BadParameter(f"Atividade inválida: {atividade}")
    parsed_porte: PorteParcelamento = porte  # type: ignore[assignment]
    parsed_capag: CapagPgfn = capag  # type: ignore[assignment]
    parsed_atv: AtividadeSimplesVsPresumido = atividade  # type: ignore[assignment]
    res = run_parcelamento_dividas(
        ParcelamentoDividasInput(
            porte=parsed_porte,
            valor_principal_das=_parse_decimal(principal, "principal"),
            dias_atraso=dias_atraso,
            selic_anual_pct=_parse_decimal(selic, "selic") if selic is not None else None,
            inscrito_divida_ativa_pgfn=pgfn,
            capacidade_pagamento_pgfn=parsed_capag,
            recebeu_termo_exclusao=termo_exclusao,
            faturamento_mensal_atual=_parse_decimal(faturamento_mensal, "faturamento_mensal"),
            atividade_empresa=parsed_atv,
            folha_mensal_total=_parse_decimal(folha_mensal, "folha_mensal"),
            aliquota_iss_ou_icms_pct=_parse_decimal(aliquota_local, "aliquota_local"),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Consolidado={format_brl(res.divida_consolidada_total)} | "
        f"Indicada={res.modalidade_recomendada} | "
        f"Economia max={format_brl(res.economia_maxima_estimada)} | "
        f"Salto exclusão={format_brl(res.salto_tributario_anual_exclusao)}/ano"
    )


@main.command(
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
    if porte not in {"mei", "me"}:
        raise click.BadParameter(f"Porte inválido: {porte}")
    if base_difal not in {"base_simples", "base_dupla"}:
        raise click.BadParameter(f"Base DIFAL inválida: {base_difal}")
    uf_o_norm = uf_origem.strip().upper()
    uf_d_norm = uf_destino.strip().upper()
    valid_ufs = {
        "AC",
        "AL",
        "AM",
        "AP",
        "BA",
        "CE",
        "DF",
        "ES",
        "GO",
        "MA",
        "MG",
        "MS",
        "MT",
        "PA",
        "PB",
        "PE",
        "PI",
        "PR",
        "RJ",
        "RN",
        "RO",
        "RR",
        "RS",
        "SC",
        "SE",
        "SP",
        "TO",
    }
    if uf_o_norm not in valid_ufs:
        raise click.BadParameter(f"UF origem inválida: {uf_origem}")
    if uf_d_norm not in valid_ufs:
        raise click.BadParameter(f"UF destino inválida: {uf_destino}")
    parsed_porte: PorteUnitEconomics = porte  # type: ignore[assignment]
    parsed_base: BaseDifalTipo = base_difal  # type: ignore[assignment]
    parsed_uf_o: UfBrasil = uf_o_norm  # type: ignore[assignment]
    parsed_uf_d: UfBrasil = uf_d_norm  # type: ignore[assignment]
    res = run_unit_economics_difal(
        UnitEconomicsDifalInput(
            porte=parsed_porte,
            preco_venda_unitario=_parse_decimal(preco, "preco"),
            custo_mercadoria_nf_unitario=_parse_decimal(custo_nf, "custo_nf"),
            frete_compra_unitario=_parse_decimal(frete_compra, "frete_compra"),
            custo_embalagem_envio_unitario=_parse_decimal(embalagem, "embalagem"),
            volume_mensal_estimado=volume,
            margem_alvo_pct=_parse_decimal(margem_alvo, "margem_alvo"),
            aliquota_das_me_pct=_parse_decimal(das_me, "das_me"),
            uf_origem=parsed_uf_o,
            uf_destino=parsed_uf_d,
            mercadoria_importada_4pct=importada_4pct,
            base_difal_tipo=parsed_base,
            incluir_fecp_destino=fecp,
            aplicar_difal_no_cmv=aplicar_difal,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"DIFAL ({res.uf_origem}->{res.uf_destino})="
        f"{format_brl(res.difal_aplicado_unitario)}/un. | "
        f"CMV efetivo={format_brl(res.cmv_efetivo_unitario)} | "
        f"Melhor={res.melhor_canal_nome} ({format_brl(res.melhor_margem_unitaria)}/un.) | "
        f"Canais prejuízo={res.quantidade_canais_prejuizo}"
    )


@main.command(
    name="rescisao",
    help="Ferramenta 22: Simula TRCT, picos de ferias/13o, custo de equipe MEI/ME e Fator R.",
)
@click.option("--regime", default="me_anexo_1_2_3_5", help="mei | me_anexo_1_2_3_5 | me_anexo_4")
@click.option("--salario", default="2200.00", help="Salario mensal por empregado (R$).")
@click.option("--qtd", default=2, type=int, help="Quantidade de empregados na equipe (1 a 10).")
@click.option("--rat", default="2.00", help="Aliquota RAT do Anexo IV (% de 1,00 a 3,00).")
@click.option("--faturamento", default="25000.00", help="Faturamento mensal da empresa (R$).")
@click.option("--pro-labore", default="3000.00", help="Pro-labore mensal dos socios (R$).")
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
@click.option("--dias-mes", default=15, type=int, help="Dias trabalhados no mes da rescisao.")
@click.option("--meses-13", default=6, type=int, help="Avos proporcionais de 13o no ano.")
@click.option("--meses-ferias", default=6, type=int, help="Avos proporcionais de ferias.")
@click.option(
    "--ferias-vencidas/--sem-ferias-vencidas",
    default=False,
    help="Inclui 1 periodo de ferias vencidas com terco.",
)
@click.option(
    "--aviso-indenizado/--aviso-trabalhado",
    default=True,
    help="Define se o aviso previo e indenizado ou trabalhado.",
)
@click.option("--dias-exp", default=30, type=int, help="Dias restantes do contrato experiencia.")
@click.option("--saldo-fgts", default=None, help="Saldo acumulado informado de FGTS (R$).")
@click.option("--abono-dias", default=0, type=int, help="Dias vendidos de ferias (0 a 10).")
@click.option("--fracionamento", default=1, type=int, help="Parcelas de ferias (1 a 3).")
@click.option("--date", "ref_date_str", default=None, help="Data de referencia (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saida em JSON.")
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
    if regime not in {"mei", "me_anexo_1_2_3_5", "me_anexo_4"}:
        raise click.BadParameter(f"Regime invalido: {regime}")
    valid_tipos = {
        "sem_justa_causa",
        "pedido_demissao",
        "acordo_484a",
        "termino_experiencia",
        "rescisao_antecipada_experiencia_empregador",
    }
    if tipo_desligamento not in valid_tipos:
        raise click.BadParameter(f"Tipo de desligamento invalido: {tipo_desligamento}")
    parsed_regime: RegimeEmpregadorEquipe = regime  # type: ignore[assignment]
    parsed_tipo: TipoDesligamentoTrct = tipo_desligamento  # type: ignore[assignment]
    res = run_rescisao_equipe(
        RescisaoEquipeInput(
            regime_empregador=parsed_regime,
            salario_mensal_empregado=_parse_decimal(salario, "salario"),
            quantidade_empregados_equipe=qtd,
            aliquota_rat_anexo4_pct=_parse_decimal(rat, "rat"),
            faturamento_mensal_empresa=_parse_decimal(faturamento, "faturamento"),
            pro_labore_mensal_socios=_parse_decimal(pro_labore, "pro_labore"),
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
                _parse_decimal(saldo_fgts, "saldo_fgts") if saldo_fgts is not None else None
            ),
            dias_abono_pecuniario_ferias=abono_dias,
            fracionamento_ferias_periodos=fracionamento,
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"TRCT ({res.trct.tipo_desligamento})="
        f"{format_brl(res.trct.desembolso_imediato_caixa_total)} | "
        f"Ferias eq.={format_brl(res.calendario_picos.desembolso_ferias_equipe)} | "
        f"13o Dez eq.={format_brl(res.calendario_picos.pico_caixa_13_dezembro_equipe)} | "
        f"Reserva/mes={format_brl(res.calendario_picos.reserva_mensal_recomendada_equipe)}"
    )


@main.command(
    name="calendario",
    help="Ferramenta 23: Gera calendario anual fiscal/trabalhista, checklists DET/NFS-e e .ics.",
)
@click.option("--porte", default="mei_geral", help="mei_geral | mei_caminhoneiro | me_simples")
@click.option("--ano", default=2027, type=int, help="Ano-calendario (2026 a 2030).")
@click.option("--empregado/--sem-empregado", default=False, help="Possui empregado CLT registrado.")
@click.option("--comercio/--sem-comercio", default=False, help="Exerce atividade de comercio/ICMS.")
@click.option("--servicos/--sem-servicos", default=True, help="Exerce prestacao de servicos/ISS.")
@click.option("--ibs-cbs/--sem-ibs-cbs", default=False, help="Optante hibrido IBS/CBS fora DAS.")
@click.option("--governo/--sem-governo", default=False, help="Participa de vendas ao governo.")
@click.option("--fator-r/--sem-fator-r", default=False, help="Sujeito ao Fator R >= 28% (ME).")
@click.option(
    "--perdao-lc238/--sem-perdao-lc238",
    default=False,
    help="Possui perdao LC 238/2026 (6 DAS 01-06/2027).",
)
@click.option("--antecedencia", default=3, type=int, help="Dias de antecedencia do alarme (0-30).")
@click.option(
    "--vespera/--sem-vespera",
    default=True,
    help="Inclui lembrete adicional na vespera (1 dia antes).",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referencia (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saida estruturada em JSON.")
@click.option("--ics", "as_ics", is_flag=True, help="Emite apenas o conteudo bruto .ics RFC 5545.")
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
    ref_date_str: str | None,
    as_json: bool,
    as_ics: bool,
) -> None:
    if porte not in {"mei_geral", "mei_caminhoneiro", "me_simples"}:
        raise click.BadParameter(f"Porte invalido: {porte}")
    parsed_porte: PorteCalendario = porte  # type: ignore[assignment]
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
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_ics:
        click.echo(res.ics_conteudo, nl=False)
        return
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Calendario {res.porte_perfil} ({res.ano_calendario}): "
        f"{res.total_eventos} eventos ({res.eventos_criticos} criticos) | "
        f"Arquivo={res.ics_nome_arquivo}"
    )


@main.command(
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
@click.option("--das-pct", default="6.00", help="Aliquota efetiva atual do DAS (%).")
@click.option("--pix-pct", default="40.00", help="Participacao de vendas Pix/debito (%).")
@click.option("--cartao-pct", default="35.00", help="Participacao de cartao parcelado (%).")
@click.option("--boleto-pct", default="25.00", help="Participacao de boleto/prazo (%).")
@click.option("--pme", default=30, type=int, help="Prazo Medio de Estoque (dias).")
@click.option("--pmr", default=35, type=int, help="Prazo Medio de Recebimento (dias).")
@click.option("--pmp", default=25, type=int, help="Prazo Medio de Pagamento (dias).")
@click.option("--insumos-cred", default="70.00", help="% do CMV com credito de IBS/CBS.")
@click.option(
    "--prazo-cred",
    default=15,
    type=int,
    help="Janela de compensacao/ressarcimento de creditos (dias).",
)
@click.option("--caixa", default="15000.00", help="Caixa disponivel atual (R$).")
@click.option(
    "--iva-pct",
    default=None,
    help="Aliquota IBS/CBS personalizada (%) em vez da referencia.",
)
@click.option("--date", "ref_date_str", default=None, help="Data de referencia (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saida estruturada em JSON.")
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
    if regime not in {"mei_das_fixo", "me_simples_unificado", "me_simples_hibrido"}:
        raise click.BadParameter(f"Regime invalido: {regime}")
    if fase not in {"vigente_2027_2028", "pleno_2033"}:
        raise click.BadParameter(f"Fase invalida: {fase}")
    parsed_regime: RegimeSplitPayment = regime  # type: ignore[assignment]
    parsed_fase: FaseReformaTributaria = fase  # type: ignore[assignment]
    res = run_capital_giro_split(
        CapitalGiroSplitInput(
            regime_tributario=parsed_regime,
            fase_reforma=parsed_fase,
            faturamento_mensal=_parse_decimal(faturamento, "faturamento"),
            margem_bruta_pct=_parse_decimal(margem_bruta, "margem_bruta"),
            despesas_fixas_mensais=_parse_decimal(despesas_fixas, "despesas_fixas"),
            aliquota_das_atual_pct=_parse_decimal(das_pct, "das_pct"),
            pct_vendas_pix_avista=_parse_decimal(pix_pct, "pix_pct"),
            pct_vendas_cartao_parcelado=_parse_decimal(cartao_pct, "cartao_pct"),
            pct_vendas_boleto_prazo=_parse_decimal(boleto_pct, "boleto_pct"),
            pme_dias=pme,
            pmr_dias=pmr,
            pmp_dias=pmp,
            pct_insumos_com_credito=_parse_decimal(insumos_cred, "insumos_cred"),
            prazo_compensacao_credito_dias=prazo_cred,
            caixa_atual_disponivel=_parse_decimal(caixa, "caixa"),
            aliquota_iva_personalizada_pct=(
                _parse_decimal(iva_pct, "iva_pct") if iva_pct is not None else None
            ),
        ),
        reference_date=_parse_date(ref_date_str),
    )
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Ciclo={res.ciclo_financeiro_dias}d | "
        f"NCG Antes={format_brl(res.ncg_antes_split)} | "
        f"Split (+NCG)={format_brl(res.impacto_split_na_ncg)} | "
        f"NCG Apos={format_brl(res.ncg_apos_split)} | "
        f"Deficit={format_brl(res.deficit_capital_giro)}"
    )


@main.command(
    "validar-xml",
    help="Ferramenta 25: Audita XML local (NFS-e Nacional/NF-e 2027) com sanitizacao zero-PII.",
)
@click.option(
    "--xml",
    "xml_path",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    default=None,
    help="Arquivo XML local (sanitizado em memoria; nenhuma PII sai do disco).",
)
@click.option("--tipo", default="nfe", help="nfe | nfce | nfse_nacional")
@click.option(
    "--regime",
    default=None,
    help="mei_das_fixo | me_simples_unificado | me_simples_hibrido | regime_normal",
)
@click.option(
    "--destinatario",
    default=None,
    help="pf_consumidor | pj_b2b | orgao_publico | exterior",
)
@click.option("--ano", default=2027, type=int, help="Ano de competencia (2025-2033).")
@click.option("--crt", default=4, type=int, help="CRT NF-e/NFC-e (1, 2, 3 ou 4=MEI).")
@click.option("--op-simp-nac", default=None, type=int, help="opSimpNac NFS-e (1, 2=MEI, 3=ME).")
@click.option("--ncm", default="61091000", help="NCM do item (2, 4 ou 8 digitos).")
@click.option("--cfop", default="5102", help="CFOP de 4 digitos.")
@click.option("--csosn", default="102", help="CSOSN de 3 digitos (Simples/MEI).")
@click.option("--cst-icms", default=None, help="CST ICMS de 2 digitos (Regime Normal).")
@click.option("--cst-pis", default="49", help="CST PIS/COFINS de 2 digitos (04=monofasico).")
@click.option("--valor", default="1000.00", help="Valor do item/documento (R$).")
@click.option("--c-trib-nac", default=None, help="Codigo cTribNac (6 digitos, NFS-e).")
@click.option("--nbs", default=None, help="Codigo cNBS (9 digitos, NFS-e).")
@click.option("--iss-retido", is_flag=True, help="ISS retido na fonte pelo tomador.")
@click.option("--exportacao", is_flag=True, help="Exportacao de servicos/mercadorias.")
@click.option("--bloco-ibs-cbs", is_flag=True, help="Presenca do grupo <IBSCBS>.")
@click.option("--cst-ibs", default=None, help="CST IBS/CBS (3 digitos).")
@click.option("--cclass-trib", default=None, help="Codigo cClassTrib IBS/CBS (6 digitos).")
@click.option("--date", "ref_date_str", default=None, help="Data de referencia (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saida estruturada em JSON.")
def validar_xml(
    xml_path: Path | None,
    tipo: str,
    regime: str | None,
    destinatario: str | None,
    ano: int,
    crt: int,
    op_simp_nac: int | None,
    ncm: str,
    cfop: str,
    csosn: str | None,
    cst_icms: str | None,
    cst_pis: str | None,
    valor: str,
    c_trib_nac: str | None,
    nbs: str | None,
    iss_retido: bool,
    exportacao: bool,
    bloco_ibs_cbs: bool,
    cst_ibs: str | None,
    cclass_trib: str | None,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    valid_regimes = {
        "mei_das_fixo",
        "me_simples_unificado",
        "me_simples_hibrido",
        "regime_normal",
    }
    valid_dest = {"pf_consumidor", "pj_b2b", "orgao_publico", "exterior"}
    if regime is not None and regime not in valid_regimes:
        raise click.BadParameter(f"Regime invalido: {regime}")
    if destinatario is not None and destinatario not in valid_dest:
        raise click.BadParameter(f"Destinatario invalido: {destinatario}")

    san_stats: dict[str, int] | None = None
    if xml_path is not None:
        try:
            env = sanitize_fiscal_xml(xml_path.read_bytes())
        except ValueError as exc:
            raise click.ClickException(str(exc)) from exc
        san_stats = env.resumo_sanitizacao.to_dict()
        updates: dict[str, Any] = {}
        if regime is not None:
            updates["regime_emitente"] = regime
        if destinatario is not None:
            updates["tipo_destinatario"] = destinatario
        inp = env.entrada.model_copy(update=updates) if updates else env.entrada
    else:
        if tipo not in {"nfe", "nfce", "nfse_nacional"}:
            raise click.BadParameter(f"Tipo invalido: {tipo}")
        parsed_tipo: TipoDocumentoXml = tipo  # type: ignore[assignment]
        eff_regime = regime if regime is not None else "mei_das_fixo"
        eff_dest = destinatario if destinatario is not None else "pj_b2b"
        parsed_regime: RegimeEmitenteXml = eff_regime  # type: ignore[assignment]
        parsed_dest: TipoDestinatarioXml = eff_dest  # type: ignore[assignment]
        val_dec = _parse_decimal(valor, "valor")
        itens = (
            [
                ItemXmlNfeResumo(
                    numero_item=1,
                    ncm=ncm,
                    cfop=cfop,
                    csosn=csosn,
                    cst_icms=cst_icms,
                    cst_pis_cofins=cst_pis,
                    valor_item=val_dec,
                    possui_icms_st=(csosn in {"201", "202", "203", "500"}),
                    possui_grupo_ibs_cbs=bloco_ibs_cbs,
                )
            ]
            if parsed_tipo in ("nfe", "nfce")
            else []
        )
        inp = ValidadorXmlInput(
            tipo_documento=parsed_tipo,
            regime_emitente=parsed_regime,
            tipo_destinatario=parsed_dest,
            ano_competencia=ano,
            crt_informado=(crt if parsed_tipo in ("nfe", "nfce") else None),
            op_simp_nac=op_simp_nac,
            valor_total_documento=val_dec,
            c_trib_nac=c_trib_nac,
            nbs=nbs,
            iss_retido=iss_retido,
            exportacao_servico=exportacao,
            possui_bloco_ibs_cbs=bloco_ibs_cbs,
            cst_ibs_cbs=cst_ibs,
            cclass_trib=cclass_trib,
            itens=itens,
        )

    res = run_validador_xml(inp, reference_date=_parse_date(ref_date_str))
    if as_json:
        payload = res.model_dump(mode="json")
        if san_stats is not None:
            payload["resumo_sanitizacao"] = san_stats
        _print_json(payload)
        return
    san_msg = (
        f" | PII descartados={san_stats['pii_removidos_total']}" if san_stats is not None else ""
    )
    click.echo(
        f"XML ({res.tipo_documento}, {res.regime_emitente}): status={res.status_geral} | "
        f"Erros={res.total_erros} | Alertas={res.total_alertas} | OK={res.total_ok}"
        f"{san_msg}"
    )


@main.command(
    name="raio-x",
    help="Ferramenta 26: Diagnostico Unificado Raio-X MEI/ME (Top 3 Riscos & Economias).",
)
@click.option(
    "--enquadramento",
    type=click.Choice(["mei_geral", "mei_caminhoneiro", "me_simples"]),
    default="mei_geral",
    show_default=True,
)
@click.option(
    "--atividade",
    "atividade_principal",
    type=click.Choice(
        [
            "comercio",
            "industria",
            "servicos_anexo_3",
            "servicos_anexo_4",
            "servicos_anexo_5_fator_r",
            "transporte_passageiros",
            "transporte_cargas",
        ]
    ),
    default="servicos_anexo_3",
    show_default=True,
)
@click.option("--cnae", "consulta_cnae", default="", help="CNAE ou ocupacao (sem PII).")
@click.option("--faturamento-12m", default="90000.00", show_default=True)
@click.option("--meses-atividade", default=12, type=int, show_default=True)
@click.option("--meses-decorridos", default=12, type=int, show_default=True)
@click.option("--ano-abertura", is_flag=True, help="CNPJ aberto no ano corrente.")
@click.option("--compras", default="0.00", show_default=True)
@click.option("--despesas", default="12000.00", show_default=True)
@click.option("--empregados", default=0, type=int, show_default=True)
@click.option("--folha", default="0.00", show_default=True)
@click.option("--pro-labore", default="0.00", show_default=True)
@click.option("--escrituracao-contabil", is_flag=True, help="Possui escrituracao contabil (DRE).")
@click.option("--b2b-pct", default="50.00", show_default=True)
@click.option("--st-mono-pct", default="0.00", show_default=True)
@click.option("--clt", "possui_clt", is_flag=True, help="Tambem possui emprego CLT.")
@click.option("--salario-clt", default="0.00", show_default=True)
@click.option("--seguro-desemprego", is_flag=True, help="Sol./recebendo Seguro-Desemprego.")
@click.option("--bolsa-familia", is_flag=True, help="Recebe Bolsa Familia.")
@click.option("--impedimento-societario", is_flag=True, help="Socio de outra PJ/impeditivo.")
@click.option("--meses-perdoados", default=0, type=int, show_default=True)
@click.option("--divida-das", default="0.00", show_default=True)
@click.option("--termo-exclusao", is_flag=True, help="Recebeu Termo de Exclusao.")
@click.option("--exporta", is_flag=True, help="Exporta servicos para o exterior.")
@click.option("--governo", is_flag=True, help="Vende ou planeja vender para o governo.")
@click.option("--contribuicoes-inss", default=24, type=int, show_default=True)
@click.option("--meses-sem-inss", default=0, type=int, show_default=True)
@click.option("--dependentes", default=0, type=int, show_default=True)
@click.option("--date", "ref_date_str", default=None, help="Data de referência (YYYY-MM-DD).")
@click.option("--json", "as_json", is_flag=True, help="Saída em JSON.")
def raio_x(
    enquadramento: str,
    atividade_principal: str,
    consulta_cnae: str,
    faturamento_12m: str,
    meses_atividade: int,
    meses_decorridos: int,
    ano_abertura: bool,
    compras: str,
    despesas: str,
    empregados: int,
    folha: str,
    pro_labore: str,
    escrituracao_contabil: bool,
    b2b_pct: str,
    st_mono_pct: str,
    possui_clt: bool,
    salario_clt: str,
    seguro_desemprego: bool,
    bolsa_familia: bool,
    impedimento_societario: bool,
    meses_perdoados: int,
    divida_das: str,
    termo_exclusao: bool,
    exporta: bool,
    governo: bool,
    contribuicoes_inss: int,
    meses_sem_inss: int,
    dependentes: int,
    ref_date_str: str | None,
    as_json: bool,
) -> None:
    parsed_enq: EnquadramentoRaioX = enquadramento  # type: ignore[assignment]
    parsed_atv: AtividadeRaioX = atividade_principal  # type: ignore[assignment]
    inp = RaioXInput(
        enquadramento=parsed_enq,
        atividade_principal=parsed_atv,
        consulta_cnae_ou_ocupacao=consulta_cnae,
        faturamento_12m=_parse_decimal(faturamento_12m, "faturamento_12m"),
        meses_atividade_no_ano=meses_atividade,
        meses_decorridos=meses_decorridos,
        ano_abertura=ano_abertura,
        compras_mercadorias_ano=_parse_decimal(compras, "compras"),
        despesas_operacionais_anuais=_parse_decimal(despesas, "despesas"),
        quantidade_empregados=empregados,
        folha_empregados_mensal=_parse_decimal(folha, "folha"),
        pro_labore_mensal=_parse_decimal(pro_labore, "pro_labore"),
        possui_escrituracao_contabil=escrituracao_contabil,
        pct_vendas_b2b=_parse_decimal(b2b_pct, "b2b_pct"),
        pct_receita_st_monofasico_ou_iss_retido=_parse_decimal(st_mono_pct, "st_mono_pct"),
        possui_emprego_clt=possui_clt,
        salario_bruto_clt_mensal=_parse_decimal(salario_clt, "salario_clt"),
        demitido_sem_justa_causa_ou_pedindo_seguro=seguro_desemprego,
        recebe_bolsa_familia=bolsa_familia,
        socio_outra_empresa_ou_servidor_federal=impedimento_societario,
        meses_das_atrasados_ou_perdoados_lc238=meses_perdoados,
        valor_divida_das_atraso=_parse_decimal(divida_das, "divida_das"),
        recebeu_termo_exclusao=termo_exclusao,
        exporta_servicos=exporta,
        vende_para_governo=governo,
        contribuicoes_inss_em_dia_total=contribuicoes_inss,
        meses_sem_contribuir_recentes=meses_sem_inss,
        dependentes_irpf=dependentes,
    )
    res = run_raio_x(inp, reference_date=_parse_date(ref_date_str))
    if as_json:
        _print_json(res.model_dump(mode="json"))
        return
    click.echo(
        f"Raio-X ({res.enquadramento} / {res.atividade_principal} · {res.versao_tabela}): "
        f"Score={res.score_saude_fiscal}/100 ({res.saude_geral}) | "
        f"Modulos={res.total_modulos_executados} | Riscos={res.total_riscos_identificados} | "
        f"Economias={res.total_economias_identificadas}"
    )
    for idx, r in enumerate(res.top_3_riscos, start=1):
        click.echo(
            f"  Risco {idx} [{r.severidade}]: {r.titulo} "
            f"({format_brl(r.impacto_financeiro_anual_brl)})"
        )
    for idx, e in enumerate(res.top_3_economias, start=1):
        click.echo(
            f"  Economia {idx}: {e.titulo} ({format_brl(e.impacto_financeiro_anual_brl)}/ano)"
        )


@main.command(help="Inicia o servidor MCP sobre stdio.")
def serve() -> None:
    """Inicia o servidor MCP `mei-br` sobre stdio."""
    if sys.stdin.isatty():
        click.echo("Iniciando servidor MCP mei-br sobre stdio...", err=True)
    run_stdio()


__all__ = ["main"]
