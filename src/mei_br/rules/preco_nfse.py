"""Ferramenta 5: Formação de Preço, Equilíbrio, Nota Fiscal (CGSN 190/195/196) e MAED."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation
from mei_br.core.money import CEM, CENTAVOS, ZERO, format_brl, quantize_brl
from mei_br.models import (
    EstrategiaPfRecomendada,
    PrecoNfseInput,
    PrecoNfseResult,
    TipoOperacaoNf,
    VolumeVendasPf,
)
from mei_br.params import NfRegrasParams, StatutoryParams
from mei_br.rules.desenquadramento import compute_mei_monthly_das


def _join_pt(items: list[str], conjuncao: str = "ou") -> str:
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f"{items[0]} {conjuncao} {items[1]}"
    return ", ".join(items[:-1]) + f" {conjuncao} {items[-1]}"


def _build_opcoes_pf_2027(
    tipo_operacao: TipoOperacaoNf,
    nf_regras: NfRegrasParams,
) -> list[str]:
    dasn_nota = (
        "aplicável às operações de 2027+, declaradas a partir da DASN entregue em 2028; "
        "a DASN entregue em maio/2027 refere-se ao ano-base 2026, quando PF ainda era dispensada"
    )
    cons_escopo = (
        "até o último dia do próprio mês da operação sem identificar cada comprador PF — "
        "somente para vendas PF sem nota individual — NÃO incluir vendas PJ nem PF com nota "
        "individual"
    )
    opcoes: list[str] = []
    if tipo_operacao == "servicos_iss":
        opcoes.append(
            f"Opção {len(opcoes) + 1} (serviços ISS): emitir NFS-e individual no Emissor Nacional "
            "gratuito (gov.br Prata/Ouro) com cadastro de serviço favorito e revisão de "
            "cNBS/cTribNac/opSimpNac=2."
        )
        if nf_regras.permite_dasn_como_nf_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (serviços ISS): utilizar a própria DASN-SIMEI anual como "
                f"documento fiscal nas vendas a PF sem CNPJ (art. 106-C, Res. CGSN nº 195/2026 — "
                f"{dasn_nota})."
            )
        if nf_regras.permite_nf_consolidada_mensal_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (serviços ISS): emitir NFS-e consolidada mensal no "
                f"Emissor Nacional {cons_escopo} (art. 106-C, parágrafo único, "
                "Res. CGSN nº 196/2026)."
            )
    elif tipo_operacao == "comercio_industria_icms":
        opcoes.append(
            f"Opção {len(opcoes) + 1} (comércio/indústria ICMS): emitir NF-e / NFC-e / NFA-e "
            "individual na SEFAZ estadual para cada venda PF (obrigatório quando houver trânsito "
            "físico de mercadoria)."
        )
        if nf_regras.permite_dasn_como_nf_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (comércio/indústria ICMS): utilizar a própria DASN-SIMEI "
                "anual como documento fiscal apenas nas vendas presenciais sem trânsito físico de "
                f"mercadoria exigido pela SEFAZ (art. 106-C, Res. CGSN nº 195/2026 — {dasn_nota})."
            )
        if nf_regras.permite_nf_consolidada_mensal_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (comércio/indústria ICMS): emitir NF-e / NFA-e "
                f"consolidada mensal via SEFAZ estadual {cons_escopo}, nem remessas que exijam "
                "nota em trânsito (art. 106-C, parágrafo único, Res. CGSN nº 196/2026)."
            )
    else:
        opcoes.append(
            f"Opção {len(opcoes) + 1} (transporte intermunicipal de cargas): emitir CT-e / MDF-e "
            "/ NFA-e estadual individual para cada frete contratado por PF."
        )
        if nf_regras.permite_dasn_como_nf_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (transporte intermunicipal de cargas): utilizar a "
                "própria DASN-SIMEI anual como documento fiscal nas operações PF em que a SEFAZ "
                f"não exigir documento fiscal em trânsito (art. 106-C, Res. CGSN nº 195/2026 — "
                f"{dasn_nota})."
            )
        if nf_regras.permite_nf_consolidada_mensal_pf:
            opcoes.append(
                f"Opção {len(opcoes) + 1} (transporte intermunicipal de cargas): emitir documento "
                "fiscal consolidado mensal na SEFAZ estadual até o último dia do próprio mês da "
                "operação sem identificar cada contratante PF — somente para vendas PF sem nota "
                "individual — NÃO incluir vendas PJ nem PF com nota individual, respeitando "
                "exigências estaduais de CT-e/MDF-e em trânsito (art. 106-C, parágrafo único, "
                "Res. CGSN nº 196/2026)."
            )
    return opcoes


def _recommend_pf_strategy_2027(
    volume_vendas_pf: VolumeVendasPf,
    nf_regras: NfRegrasParams,
    *,
    is_misto: bool,
) -> EstrategiaPfRecomendada:
    if is_misto or volume_vendas_pf == "recorrente_alto":
        if nf_regras.permite_nf_consolidada_mensal_pf:
            return "consolidada_mensal"
        if nf_regras.permite_dasn_como_nf_pf:
            return "dasn_anual"
        return "individual_por_operacao"
    if nf_regras.permite_dasn_como_nf_pf:
        return "dasn_anual"
    if nf_regras.permite_nf_consolidada_mensal_pf:
        return "consolidada_mensal"
    return "individual_por_operacao"


def evaluate_preco_nfse_mei(
    inp: PrecoNfseInput,
    params: StatutoryParams,
) -> PrecoNfseResult:
    """Calcula preço mínimo de venda, ponto de equilíbrio, regras de NF-e/NFS-e e multa MAED."""
    das_mensal = compute_mei_monthly_das(inp.categoria_mei, params)
    das_anual = quantize_brl(das_mensal * Decimal("12"))
    cf_outros = quantize_brl(inp.custo_fixo_mensal_outros)
    cf_total = quantize_brl(cf_outros + das_mensal)
    cf_unit = quantize_brl(cf_total / Decimal(inp.volume_mensal_estimado))

    custo_direto = quantize_brl(inp.custo_direto_unitario)
    taxa_pgto = quantize_brl(inp.taxa_meio_pagamento_pct)
    taxa_mkt = quantize_brl(inp.taxa_marketplace_pct)
    margem = quantize_brl(inp.margem_lucro_desejada_pct)
    soma_pct = quantize_brl(taxa_pgto + taxa_mkt + margem)
    viavel = soma_pct <= Decimal("95.00")

    taxas_var_pct = quantize_brl(taxa_pgto + taxa_mkt)

    if viavel:
        divisor = Decimal("1") - (soma_pct / CEM)
        preco_sugerido = quantize_brl((custo_direto + cf_unit) / divisor)
        taxas_unit = quantize_brl((preco_sugerido * taxas_var_pct) / CEM)
        lucro_unit = quantize_brl(preco_sugerido - custo_direto - cf_unit - taxas_unit)
        receita_mensal = quantize_brl(preco_sugerido * Decimal(inp.volume_mensal_estimado))
        receita_anual = quantize_brl(receita_mensal * Decimal("12"))
        mc_unit = quantize_brl(preco_sugerido - custo_direto - taxas_unit)
        if mc_unit > ZERO:
            cf_cents = int((cf_total / CENTAVOS).to_integral_value())
            mc_cents = int((mc_unit / CENTAVOS).to_integral_value())
            ponto_eq: int | None = (cf_cents + mc_cents - 1) // mc_cents
        else:
            ponto_eq = None
    else:
        preco_sugerido = ZERO
        taxas_unit = ZERO
        lucro_unit = ZERO
        receita_mensal = ZERO
        receita_anual = ZERO
        mc_unit = ZERO
        ponto_eq = None

    teto_mei = (
        params.mei.limite_anual_caminhoneiro
        if inp.categoria_mei.startswith("caminhoneiro_")
        else params.mei.limite_anual_geral
    )
    estoura_teto = receita_anual > teto_mei

    if inp.tipo_operacao == "servicos_iss":
        doc_base = "NFS-e Padrão Nacional (Emissor Nacional do MEI)"
        portal_url = "https://www.nfse.gov.br/EmissorNacional"
    elif inp.tipo_operacao == "comercio_industria_icms":
        doc_base = "NF-e / NFA-e (Nota Fiscal Avulsa Eletrônica ou própria via SEFAZ estadual)"
        portal_url = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/nota-fiscal"
    else:
        doc_base = "CT-e / MDF-e ou NFA-e de transporte intermunicipal/interestadual (SEFAZ)"
        portal_url = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/mei-caminhoneiro"

    opcoes_pf_2027: list[str] = []
    modalidade_nf: Literal[
        "obrigatoria_individual",
        "obrigatoria_por_solicitacao",
        "dispensada_pf_2026",
        "obrigatoria_com_opcoes_simplificadas_2027",
        "mista_pj_individual_e_pf_dispensada_2026",
        "mista_pj_individual_e_pf_simplificada_2027",
    ]
    estrategia_pf_recomendada: EstrategiaPfRecomendada
    if inp.tipo_cliente in {"pessoa_juridica", "orgao_publico"}:
        emissao_obr = True
        modalidade_nf = "obrigatoria_individual"
        estrategia_pf_recomendada = "nao_aplicavel"
    elif inp.tipo_cliente == "misto_pf_pj":
        emissao_obr = True
        if params.nf_regras.obriga_nf_pf:
            modalidade_nf = "mista_pj_individual_e_pf_simplificada_2027"
            opcoes_pf_2027 = _build_opcoes_pf_2027(inp.tipo_operacao, params.nf_regras)
            if inp.cliente_pf_solicitou_nf:
                estrategia_pf_recomendada = "individual_por_operacao"
            else:
                estrategia_pf_recomendada = _recommend_pf_strategy_2027(
                    inp.volume_vendas_pf,
                    params.nf_regras,
                    is_misto=True,
                )
        else:
            modalidade_nf = "mista_pj_individual_e_pf_dispensada_2026"
            estrategia_pf_recomendada = (
                "individual_por_operacao" if inp.cliente_pf_solicitou_nf else "nao_aplicavel"
            )
    else:
        if inp.cliente_pf_solicitou_nf:
            emissao_obr = True
            modalidade_nf = "obrigatoria_por_solicitacao"
            estrategia_pf_recomendada = "individual_por_operacao"
            if params.nf_regras.obriga_nf_pf:
                opcoes_pf_2027 = _build_opcoes_pf_2027(inp.tipo_operacao, params.nf_regras)
        elif params.nf_regras.obriga_nf_pf:
            emissao_obr = True
            modalidade_nf = "obrigatoria_com_opcoes_simplificadas_2027"
            estrategia_pf_recomendada = _recommend_pf_strategy_2027(
                inp.volume_vendas_pf,
                params.nf_regras,
                is_misto=False,
            )
            opcoes_pf_2027 = _build_opcoes_pf_2027(inp.tipo_operacao, params.nf_regras)
        else:
            emissao_obr = False
            modalidade_nf = "dispensada_pf_2026"
            estrategia_pf_recomendada = "nao_aplicavel"

    if inp.meses_atraso_dasn > 0:
        pct_maed = min(
            params.mei.maed_max_pct,
            params.mei.maed_pct_mes * Decimal(inp.meses_atraso_dasn),
        )
        multa_maed_cheia = max(params.mei.maed_minimo, quantize_brl(das_anual * pct_maed))
        multa_maed_espontanea = quantize_brl(multa_maed_cheia * params.mei.maed_reducao_espontanea)
    else:
        multa_maed_cheia = ZERO
        multa_maed_espontanea = ZERO

    alertas: list[str] = []
    if not viavel:
        alertas.append(
            f"SOMA DE TAXAS + MARGEM INVÁLIDA ({soma_pct}%): a soma de meio de pagamento, "
            "marketplace e margem desejada ultrapassou o limite de 95,00% do preço de venda. "
            "Reduza taxas ou margem para viabilizar o cálculo."
        )
    if estoura_teto:
        alertas.append(
            f"Receita anual projetada ({format_brl(receita_anual)}) supera o teto da categoria "
            f"MEI ({format_brl(teto_mei)}). Avalie transição planejada para ME antes de escalar "
            "o volume."
        )
    if (
        inp.tipo_cliente == "pessoa_fisica"
        and params.nf_regras.obriga_nf_pf
        and inp.cliente_pf_solicitou_nf
    ):
        nao_somar: list[str] = []
        if params.nf_regras.permite_nf_consolidada_mensal_pf:
            nao_somar.append("na nota fiscal consolidada mensal")
        if params.nf_regras.permite_dasn_como_nf_pf:
            nao_somar.append("na apuração simplificada pela DASN-SIMEI")
        if nao_somar:
            alertas.append(
                "Atenção (anti-duplicidade — PF com nota solicitada em 2027+): a operação em que "
                "o cliente PF pediu nota exige emissão individual obrigatória. NÃO some essa venda "
                f"{_join_pt(nao_somar, 'nem')}, para evitar receita em duplicidade."
            )
        else:
            alertas.append(
                "Atenção (anti-duplicidade — PF com nota solicitada em 2027+): a operação em que "
                "o cliente PF pediu nota exige emissão individual obrigatória; registre apenas uma "
                "nota por operação para evitar receita em duplicidade."
            )
    elif modalidade_nf == "obrigatoria_com_opcoes_simplificadas_2027":
        alts_pf = ["nota individual"]
        if params.nf_regras.permite_nf_consolidada_mensal_pf:
            alts_pf.append("nota mensal consolidada sem CPF do comprador")
        if params.nf_regras.permite_dasn_como_nf_pf:
            alts_pf.append("uso da DASN-SIMEI")
        if len(alts_pf) == 1:
            alertas.append(
                "Regra 2027 para Pessoa Física (Res. CGSN nº 190/195/196/2026, arts. 106 e 106-C): "
                "passa a ser exigido documento fiscal em todas as operações, apenas via nota "
                "individual."
            )
        else:
            alertas.append(
                "Regra 2027 para Pessoa Física (Res. CGSN nº 190/195/196/2026, arts. 106 e 106-C): "
                "passa a ser exigido documento fiscal em todas as operações, porém o MEI pode "
                f"optar por {_join_pt(alts_pf)}."
            )
    elif modalidade_nf == "mista_pj_individual_e_pf_dispensada_2026":
        alertas.append(
            "Carteira mista PF + PJ (regra 2026): as vendas para Pessoa Jurídica (e PF que "
            "solicitar nota) exigem emissão individual obrigatória; as demais vendas para PF "
            "permanecem dispensadas de nota em 2026, mas devem ser somadas no Relatório Mensal "
            "de Receitas Brutas."
        )
    elif modalidade_nf == "mista_pj_individual_e_pf_simplificada_2027":
        if inp.tipo_operacao == "comercio_industria_icms":
            transito_mista = (
                " Remessas com trânsito físico (Correios/transportadora) exigem documento fiscal "
                "em trânsito mesmo sem pedido PF."
            )
        elif inp.tipo_operacao == "transporte_intermunicipal_cargas":
            transito_mista = (
                " Fretes com trânsito físico intermunicipal/interestadual exigem documento fiscal "
                "em trânsito (CT-e/MDF-e/NFA-e) mesmo sem pedido PF."
            )
        else:
            transito_mista = ""
        simplificadas: list[str] = []
        if params.nf_regras.permite_nf_consolidada_mensal_pf:
            simplificadas.append("nota consolidada mensal")
        if params.nf_regras.permite_dasn_como_nf_pf:
            simplificadas.append("DASN-SIMEI")
        if inp.cliente_pf_solicitou_nf:
            if simplificadas:
                alertas.append(
                    "Atenção (carteira mista PF + PJ 2027+, anti-duplicidade): operações PJ e "
                    "vendas PF em que o cliente pediu nota exigem emissão individual obrigatória; "
                    f"as demais vendas PF sem pedido podem usar {_join_pt(simplificadas)}, "
                    f"SEM somar/duplicar o que já teve nota individual.{transito_mista}"
                )
            else:
                alertas.append(
                    "Atenção (carteira mista PF + PJ 2027+, anti-duplicidade): operações PJ e "
                    "vendas PF em que o cliente pediu nota exigem emissão individual obrigatória; "
                    "sem opções simplificadas ativas, demais vendas PF também seguem nota "
                    f"individual, SEM duplicar emissões.{transito_mista}"
                )
        else:
            if params.nf_regras.permite_nf_consolidada_mensal_pf:
                alertas.append(
                    "Carteira mista PF + PJ (2027+): operações PJ exigem nota individual "
                    "obrigatória; para as vendas PF sem pedido, recomenda-se fechar por nota "
                    "consolidada mensal junto ao extrato para separar claramente PJ x PF no "
                    f"próprio mês e evitar duplicidade.{transito_mista}"
                )
            elif params.nf_regras.permite_dasn_como_nf_pf:
                alertas.append(
                    "Carteira mista PF + PJ (2027+): operações PJ exigem nota individual "
                    "obrigatória; sem nota consolidada mensal disponível, use a DASN-SIMEI para "
                    "as vendas PF sem pedido (sem duplicar o que já teve nota individual)."
                    f"{transito_mista}"
                )
            else:
                alertas.append(
                    "Carteira mista PF + PJ (2027+): operações PJ exigem nota individual "
                    "obrigatória; sem opções simplificadas ativas, as vendas PF também exigem "
                    f"nota individual por operação (sem duplicar emissões).{transito_mista}"
                )
    if params.nf_regras.obriga_nf_pf and inp.tipo_cliente in {"pessoa_fisica", "misto_pf_pj"}:
        pendencias_manuais: list[str] = []
        if params.nf_regras.permite_dasn_como_nf_pf:
            pendencias_manuais.append("usar a DASN-SIMEI como DF-e")
        if params.nf_regras.permite_nf_consolidada_mensal_pf:
            pendencias_manuais.append("emitir a nota fiscal consolidada mensal")
        if pendencias_manuais:
            escopo_ressalva = f"o passo a passo exato para {_join_pt(pendencias_manuais, 'e')} "
        else:
            escopo_ressalva = "o passo a passo operacional de emissão obrigatória para PF "
        alertas.append(
            f"Atenção (ressalva operacional pendente): {escopo_ressalva}"
            "nos portais (Emissor Nacional NFS-e e SEFAZs estaduais) ainda depende da publicação "
            "dos manuais e notas técnicas oficiais da RFB, do CGSN e dos estados."
        )
        alertas.append(
            "MEI vs. Nanoempreendedor (LC nº 214/2025, Ferramenta 18): não confunda os dois "
            "enquadramentos — o Nanoempreendedor atua no CPF (sem CNPJ), fica dispensado de DF-e "
            "de IBS/CBS e segue sujeito às regras de IRPF/INSS de pessoa física."
        )
    if inp.cliente_pj_regime_regular_ibs_cbs:
        alertas.append(
            "Fricção B2B na Reforma Tributária (LC nº 214/2025): como o MEI recolhe valor fixo no "
            "SIMEI sem destaque de IBS/CBS, suas notas não geram crédito padrão de IBS/CBS ao "
            "comprador no regime regular (Lucro Presumido/Real). Considere esse impacto ao "
            "negociar margem B2B."
        )
    if inp.meses_atraso_dasn > 0:
        alertas.append(
            f"Multa MAED por atraso de {inp.meses_atraso_dasn} mês(es) na DASN-SIMEI: "
            f"{format_brl(multa_maed_cheia)} cheia (ou {format_brl(multa_maed_espontanea)} à vista "
            "com redução de 50% até o vencimento da notificação; DARF código 1506)."
        )
    if inp.tipo_operacao == "servicos_iss":
        alertas.append(
            "Layout NFS-e Padrão Nacional (NT 009, 07/12/2026): falhas de emissão ocorrem "
            "quando ERP/portal municipal envia cNBS, cTribNac ou opSimpNac divergentes "
            "(MEI = 2). Até 31/12/2026 notas sem IBS/CBS não são rejeitadas; operação plena "
            "do Simples inicia em 01/01/2027. No Emissor Nacional gratuito (gov.br Prata/Ouro), "
            "cadastre um serviço favorito para agilizar emissões."
        )
    elif inp.tipo_operacao == "comercio_industria_icms":
        alertas.append(
            "Trânsito físico de mercadoria (ICMS/SEFAZ): remessas enviadas via Correios ou "
            "transportadora seguem a exigência estadual de documento fiscal acompanhando o "
            "transporte (NF-e / NFA-e); nesses casos a DASN-SIMEI anual não substitui a nota "
            "fiscal em trânsito."
        )
    else:
        alertas.append(
            "Transporte intermunicipal/interestadual de cargas (SEFAZ): verifique na SEFAZ "
            "estadual a obrigatoriedade de CT-e, MDF-e ou NFA-e em trânsito antes da viagem — a "
            "DASN-SIMEI anual não substitui documentos exigidos na fiscalização rodoviária."
        )

    passos = [
        ActionStep(
            ordem=1,
            canal="Emissor Nacional / SEFAZ Estadual",
            acao=(
                f"Emitir {doc_base} sempre que vender/prestar serviço para PJ, órgão público ou "
                "PF que solicitar nota (e observar as simplificações de PF sem pedido em 2027+)."
            ),
            documentos_sugeridos=["Conta gov.br Prata/Ouro ou Certificado Digital A1"],
            url_oficial=portal_url,
        ),
        ActionStep(
            ordem=2,
            canal="Controle Mensal (Res. CGSN nº 140/2018, art. 106)",
            acao=(
                "Preencher até o dia 20 do mês seguinte o Relatório Mensal de Receitas Brutas "
                "(mesmo prazo do DAS; diferente do prazo da nota consolidada PF, que vence no "
                "último dia do próprio mês da operação), separando comércio/indústria de serviços "
                "e arquivando as notas por 5 anos."
            ),
            documentos_sugeridos=[
                "Relatório Mensal de Receitas Brutas",
                "Extratos e XML/PDF das notas",
            ],
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei",
        ),
    ]
    if inp.tipo_operacao == "servicos_iss":
        passos.append(
            ActionStep(
                ordem=3,
                canal="Emissor Nacional NFS-e — Erros e Cancelamento",
                acao=(
                    "Se houver erro de emissão pós-07/12/2026, emita pelo portal nacional "
                    "(calcula IBS/CBS automaticamente) e revise cNBS/cTribNac/opSimpNac=2. "
                    "Para cancelar: Notas Emitidas > Cancelar NFS-e com motivo (fora do prazo "
                    "municipal, peça cancelamento por substituição à prefeitura)."
                ),
                documentos_sugeridos=["Número/chave da NFS-e", "Justificativa de cancelamento"],
                url_oficial="https://www.nfse.gov.br/EmissorNacional",
            )
        )

    return PrecoNfseResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        viavel=viavel,
        das_mensal=das_mensal,
        das_anual=das_anual,
        custo_fixo_total_mensal=cf_total,
        custo_fixo_unitario=cf_unit,
        soma_percentuais_pct=soma_pct,
        preco_venda_sugerido=preco_sugerido,
        taxas_por_unidade=taxas_unit,
        lucro_liquido_unitario=lucro_unit,
        margem_contribuicao_unitaria=mc_unit,
        ponto_equilibrio_unidades=ponto_eq,
        receita_mensal_projetada=receita_mensal,
        receita_anual_projetada=receita_anual,
        teto_mei_categoria=teto_mei,
        estoura_teto_mei=estoura_teto,
        emissao_nf_obrigatoria=emissao_obr,
        modalidade_nf=modalidade_nf,
        estrategia_pf_recomendada=estrategia_pf_recomendada,
        documento_fiscal_indicado=doc_base,
        portal_emissao_url=portal_url,
        opcoes_pf_2027=opcoes_pf_2027,
        multa_maed_cheia=multa_maed_cheia,
        multa_maed_espontanea=multa_maed_espontanea,
        alertas=alertas,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="Resolução CGSN nº 140/2018 (redação CGSN nº 190, 195 e 196/2026)",
                dispositivo="Arts. 106, 106-C e 118",
                url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
                resumo="Obrigações de nota fiscal para PJ/PF, nota mensal consolidada e MAED.",
            ),
            LegalCitation(
                norma="LC nº 123/2006 (alterada pela LC nº 214/2025)",
                dispositivo="Art. 26, § 6º, II",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
                resumo=(
                    "Dispensa de emissão de documento fiscal para PF até 2026 e regras de 2027+."
                ),
            ),
            LegalCitation(
                norma="LC nº 214/2025",
                dispositivo=(
                    "Arts. 41, 516 e 517 (e alteração do art. 26, § 6º, II da LC nº 123/2006)"
                ),
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
                resumo=(
                    "Preservação do SIMEI e efeitos na tomada de crédito IBS/CBS em operações B2B."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_preco_nfse_mei"]
