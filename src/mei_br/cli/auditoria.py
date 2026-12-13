"""Comandos CLI de auditoria (Validador XML Offline & Raio-X Unificado MEI/ME)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import click

from mei_br.cli._common import (
    ATIVIDADE_RAIO_X_OPTIONS,
    ENQUADRAMENTO_RAIO_X_OPTIONS,
    REGIME_XML_OPTIONS,
    TIPO_DEST_XML_OPTIONS,
    TIPO_DOC_XML_OPTIONS,
    parse_choice,
    parse_date,
    parse_decimal,
    print_json,
)
from mei_br.core.money import format_brl
from mei_br.core.xml_sanitizer import sanitize_fiscal_xml
from mei_br.engine import run_raio_x, run_validador_xml
from mei_br.models import (
    ItemXmlNfeResumo,
    RaioXInput,
    RegimeEmitenteXml,
    TipoDestinatarioXml,
    ValidadorXmlInput,
)


@click.command(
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
    parsed_reg = parse_choice(regime, REGIME_XML_OPTIONS, "Regime") if regime is not None else None
    parsed_dest_opt = (
        parse_choice(destinatario, TIPO_DEST_XML_OPTIONS, "Destinatario")
        if destinatario is not None
        else None
    )

    san_stats: dict[str, int] | None = None
    if xml_path is not None:
        try:
            env = sanitize_fiscal_xml(xml_path.read_bytes())
        except ValueError as exc:
            raise click.ClickException(str(exc)) from exc
        san_stats = env.resumo_sanitizacao.to_dict()
        updates: dict[str, Any] = {}
        if parsed_reg is not None:
            updates["regime_emitente"] = parsed_reg
        if parsed_dest_opt is not None:
            updates["tipo_destinatario"] = parsed_dest_opt
        inp = env.entrada.model_copy(update=updates) if updates else env.entrada
    else:
        parsed_tipo = parse_choice(tipo, TIPO_DOC_XML_OPTIONS, "Tipo")
        parsed_regime: RegimeEmitenteXml = parsed_reg if parsed_reg is not None else "mei_das_fixo"
        parsed_dest: TipoDestinatarioXml = (
            parsed_dest_opt if parsed_dest_opt is not None else "pj_b2b"
        )
        val_dec = parse_decimal(valor, "valor")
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

    res = run_validador_xml(inp, reference_date=parse_date(ref_date_str))
    if as_json:
        payload = res.model_dump(mode="json")
        if san_stats is not None:
            payload["resumo_sanitizacao"] = san_stats
        print_json(payload)
        return
    san_msg = (
        f" | PII descartados={san_stats['pii_removidos_total']}" if san_stats is not None else ""
    )
    click.echo(
        f"XML ({res.tipo_documento}, {res.regime_emitente}): status={res.status_geral} | "
        f"Erros={res.total_erros} | Alertas={res.total_alertas} | OK={res.total_ok}"
        f"{san_msg}"
    )


@click.command(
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
    parsed_enq = parse_choice(enquadramento, ENQUADRAMENTO_RAIO_X_OPTIONS, "Enquadramento")
    parsed_atv = parse_choice(atividade_principal, ATIVIDADE_RAIO_X_OPTIONS, "Atividade")
    inp = RaioXInput(
        enquadramento=parsed_enq,
        atividade_principal=parsed_atv,
        consulta_cnae_ou_ocupacao=consulta_cnae,
        faturamento_12m=parse_decimal(faturamento_12m, "faturamento_12m"),
        meses_atividade_no_ano=meses_atividade,
        meses_decorridos=meses_decorridos,
        ano_abertura=ano_abertura,
        compras_mercadorias_ano=parse_decimal(compras, "compras"),
        despesas_operacionais_anuais=parse_decimal(despesas, "despesas"),
        quantidade_empregados=empregados,
        folha_empregados_mensal=parse_decimal(folha, "folha"),
        pro_labore_mensal=parse_decimal(pro_labore, "pro_labore"),
        possui_escrituracao_contabil=escrituracao_contabil,
        pct_vendas_b2b=parse_decimal(b2b_pct, "b2b_pct"),
        pct_receita_st_monofasico_ou_iss_retido=parse_decimal(st_mono_pct, "st_mono_pct"),
        possui_emprego_clt=possui_clt,
        salario_bruto_clt_mensal=parse_decimal(salario_clt, "salario_clt"),
        demitido_sem_justa_causa_ou_pedindo_seguro=seguro_desemprego,
        recebe_bolsa_familia=bolsa_familia,
        socio_outra_empresa_ou_servidor_federal=impedimento_societario,
        meses_das_atrasados_ou_perdoados_lc238=meses_perdoados,
        valor_divida_das_atraso=parse_decimal(divida_das, "divida_das"),
        recebeu_termo_exclusao=termo_exclusao,
        exporta_servicos=exporta,
        vende_para_governo=governo,
        contribuicoes_inss_em_dia_total=contribuicoes_inss,
        meses_sem_contribuir_recentes=meses_sem_inss,
        dependentes_irpf=dependentes,
    )
    res = run_raio_x(inp, reference_date=parse_date(ref_date_str))
    if as_json:
        print_json(res.model_dump(mode="json"))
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
