"""Ferramenta 21: Unit Economics por Canal & DIFAL Interestadual (MEI e ME)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    CanalVendaInput,
    CanalVendaResultado,
    CodigoCanalVenda,
    UnitEconomicsDifalInput,
    UnitEconomicsDifalResult,
)
from mei_br.params import StatutoryParams

_CANAL_DEFAULT_NAMES: dict[CodigoCanalVenda, str] = {
    "pix_balcao": "Pix / Dinheiro (Balcao)",
    "maquininha_debito": "Maquininha (Debito)",
    "maquininha_credito_antecipado": "Maquininha (Credito c/ Antecip.)",
    "ifood": "iFood (Entrega + Pagto Online)",
    "shopee": "Shopee (Frete Gratis Extra)",
    "mercado_livre": "Mercado Livre (Classico + Tarifa)",
    "amazon": "Amazon Brasil (Profissional + Env.)",
    "personalizado": "Canal Personalizado",
}

DEFAULT_CANAIS_VENDA: tuple[CanalVendaInput, ...] = (
    CanalVendaInput(
        codigo="pix_balcao",
        comissao_pct=Decimal("0.00"),
        taxa_fixa_por_item=Decimal("0.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("0.00"),
    ),
    CanalVendaInput(
        codigo="maquininha_debito",
        comissao_pct=Decimal("1.49"),
        taxa_fixa_por_item=Decimal("0.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("0.00"),
    ),
    CanalVendaInput(
        codigo="maquininha_credito_antecipado",
        comissao_pct=Decimal("3.49"),
        taxa_fixa_por_item=Decimal("0.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("4.50"),
    ),
    CanalVendaInput(
        codigo="ifood",
        comissao_pct=Decimal("26.20"),
        taxa_fixa_por_item=Decimal("0.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("1.59"),
    ),
    CanalVendaInput(
        codigo="shopee",
        comissao_pct=Decimal("20.00"),
        taxa_fixa_por_item=Decimal("4.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("0.00"),
    ),
    CanalVendaInput(
        codigo="mercado_livre",
        comissao_pct=Decimal("14.00"),
        taxa_fixa_por_item=Decimal("6.00"),
        frete_subsidiado_unitario=Decimal("0.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("0.00"),
    ),
    CanalVendaInput(
        codigo="amazon",
        comissao_pct=Decimal("15.00"),
        taxa_fixa_por_item=Decimal("0.00"),
        frete_subsidiado_unitario=Decimal("12.00"),
        cupom_desconto_pct=Decimal("0.00"),
        taxa_antecipacao_pct=Decimal("0.00"),
    ),
)


def _fmt_pct_br(value: Decimal) -> str:
    return f"{quantize_brl(value)}".replace(".", ",") + "%"


def evaluate_unit_economics_difal(
    inp: UnitEconomicsDifalInput,
    params: StatutoryParams,
) -> UnitEconomicsDifalResult:
    """Compara unit economics canal a canal e calcula DIFAL (base simples vs. dupla)."""
    dcfg = params.difal_icms

    preco = quantize_brl(inp.preco_venda_unitario)
    custo_nf = quantize_brl(inp.custo_mercadoria_nf_unitario)
    frete_compra = quantize_brl(inp.frete_compra_unitario)
    embalagem = quantize_brl(inp.custo_embalagem_envio_unitario)
    margem_alvo = quantize_brl(inp.margem_alvo_pct)
    base_entrada = quantize_brl(custo_nf + frete_compra)

    aliq_int_base = dcfg.aliquotas_internas_uf[inp.uf_destino]
    fecp = dcfg.fecp_padrao_uf.get(inp.uf_destino, ZERO) if inp.incluir_fecp_destino else ZERO
    aliq_int_total = aliq_int_base + fecp
    operacao_interestadual = inp.uf_origem != inp.uf_destino

    if not operacao_interestadual:
        aliq_inter = ZERO
        difal_simples = ZERO
        difal_dupla = ZERO
    else:
        if inp.mercadoria_importada_4pct:
            aliq_inter = dcfg.aliquota_interestadual_importados
        elif (
            inp.uf_origem in dcfg.origens_aliquota_reduzida
            and inp.uf_destino not in dcfg.origens_aliquota_reduzida
        ):
            aliq_inter = dcfg.aliquota_interestadual_reduzida
        else:
            aliq_inter = dcfg.aliquota_interestadual_padrao

        if base_entrada > ZERO and aliq_int_total > aliq_inter:
            difal_simples = quantize_brl(base_entrada * (aliq_int_total - aliq_inter))
            icms_origem = quantize_brl(base_entrada * aliq_inter)
            valor_sem_icms = quantize_brl(base_entrada - icms_origem)
            base_dupla = quantize_brl(valor_sem_icms / (Decimal("1") - aliq_int_total))
            icms_dest = quantize_brl(base_dupla * aliq_int_total)
            difal_dupla = max(ZERO, quantize_brl(icms_dest - icms_origem))
        else:
            difal_simples = ZERO
            difal_dupla = ZERO

    difal_aplicado = (
        (difal_dupla if inp.base_difal_tipo == "base_dupla" else difal_simples)
        if inp.aplicar_difal_no_cmv
        else ZERO
    )
    cmv_efetivo = quantize_brl(base_entrada + difal_aplicado)

    faturamento_anual = quantize_brl(preco * Decimal(inp.volume_mensal_estimado) * Decimal("12"))
    compras_anuais = quantize_brl(cmv_efetivo * Decimal(inp.volume_mensal_estimado) * Decimal("12"))
    razao_compras_pct = quantize_brl((cmv_efetivo * CEM) / preco)
    limite_compras_pct_val = quantize_brl(params.mei.limite_compras_pct * CEM)
    trava_80 = inp.porte == "mei" and razao_compras_pct > limite_compras_pct_val
    estoura_teto = inp.porte == "mei" and faturamento_anual > params.mei.limite_anual_geral

    das_pct = ZERO if inp.porte == "mei" else quantize_brl(inp.aliquota_das_me_pct)
    canais_inp = list(inp.canais) if inp.canais is not None else list(DEFAULT_CANAIS_VENDA)

    canais_res: list[CanalVendaResultado] = []
    for c in canais_inp:
        rotulo_limpo = (c.rotulo or "").strip()
        nome_canal = rotulo_limpo if rotulo_limpo else _CANAL_DEFAULT_NAMES[c.codigo]

        com_pct = quantize_brl(c.comissao_pct)
        fixa = quantize_brl(c.taxa_fixa_por_item)
        frete_sub = quantize_brl(c.frete_subsidiado_unitario)
        cupom_pct = quantize_brl(c.cupom_desconto_pct)
        antec_pct = quantize_brl(c.taxa_antecipacao_pct)

        com_val = quantize_brl((preco * com_pct) / CEM)
        cup_val = quantize_brl((preco * cupom_pct) / CEM)
        ant_val = quantize_brl((preco * antec_pct) / CEM)
        das_val = quantize_brl((preco * das_pct) / CEM)

        taxas_var = quantize_brl(com_val + cup_val + ant_val + fixa + frete_sub)
        custo_total = quantize_brl(cmv_efetivo + embalagem + das_val + taxas_var)
        margem_u = quantize_brl(preco - custo_total)
        margem_pct = quantize_brl((margem_u * CEM) / preco)
        lucro_m = quantize_brl(margem_u * Decimal(inp.volume_mensal_estimado))

        carga_empate = quantize_brl(com_pct + cupom_pct + antec_pct + das_pct)
        custo_fixo_canal = quantize_brl(cmv_efetivo + embalagem + fixa + frete_sub)
        preco_empate = (
            quantize_brl((custo_fixo_canal * CEM) / (CEM - carga_empate))
            if carga_empate < Decimal("99.00")
            else ZERO
        )
        carga_alvo = quantize_brl(carga_empate + margem_alvo)
        meta_viavel = carga_alvo <= Decimal("95.00")
        preco_alvo = (
            quantize_brl((custo_fixo_canal * CEM) / (CEM - carga_alvo)) if meta_viavel else ZERO
        )

        canais_res.append(
            CanalVendaResultado(
                codigo=c.codigo,
                nome=nome_canal,
                comissao_pct=com_pct,
                comissao_valor=com_val,
                taxa_fixa_por_item=fixa,
                frete_subsidiado_unitario=frete_sub,
                cupom_desconto_pct=cupom_pct,
                cupom_valor=cup_val,
                taxa_antecipacao_pct=antec_pct,
                antecipacao_valor=ant_val,
                imposto_das_valor=das_val,
                taxas_variaveis_totais=taxas_var,
                custo_total_unitario=custo_total,
                margem_liquida_unitaria=margem_u,
                margem_liquida_pct=margem_pct,
                lucro_mensal_estimado=lucro_m,
                venda_no_prejuizo=margem_u < ZERO,
                abaixo_margem_alvo=margem_pct < margem_alvo,
                preco_minimo_empate=preco_empate,
                preco_sugerido_margem_alvo=preco_alvo,
                meta_viavel=meta_viavel,
            )
        )

    melhor = canais_res[0]
    pior = canais_res[0]
    for ch in canais_res[1:]:
        if ch.margem_liquida_unitaria > melhor.margem_liquida_unitaria:
            melhor = ch
        if ch.margem_liquida_unitaria < pior.margem_liquida_unitaria:
            pior = ch

    qtd_prejuizo = sum(1 for ch in canais_res if ch.venda_no_prejuizo)

    aliq_inter_pct = quantize_brl(aliq_inter * CEM)
    aliq_int_base_pct = quantize_brl(aliq_int_base * CEM)
    fecp_pct = quantize_brl(fecp * CEM)

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisoria ({params.meta.version}): aliquotas modais estaduais "
            f"de ICMS e teto MEI ({format_brl(params.mei.limite_anual_geral)}) seguem "
            "base vigente/LC 238 ate eventuais alteracoes nas leis estaduais de destino."
        )
    if qtd_prejuizo > 0:
        alertas.append(
            f"ALERTA DE VENDA NO PREJUIZO: {qtd_prejuizo} canal(is) operam com margem "
            f"negativa ao preco de {format_brl(preco)} (pior canal: {pior.nome} com "
            f"{format_brl(pior.margem_liquida_unitaria)}/un.). Ajuste o preco para "
            f"{format_brl(pior.preco_sugerido_margem_alvo)} ou revise as taxas do canal."
        )
    if operacao_interestadual and difal_simples > ZERO:
        msg_difal = (
            f"DIFAL INTERESTADUAL ({inp.uf_origem} -> {inp.uf_destino}): STF Tema 517 "
            f"autoriza cobranca na entrada do Simples Nacional. Base simples = "
            f"{format_brl(difal_simples)}/un. vs. base dupla (por dentro) = "
            f"{format_brl(difal_dupla)}/un."
        )
        if inp.porte == "mei":
            msg_difal += (
                " Para MEI, confira na SEFAZ de destino se ha dispensa estadual "
                "especifica de antecipacao/DIFAL antes de recompor o preco."
            )
        alertas.append(msg_difal)
    if trava_80:
        alertas.append(
            f"RISCO TRAVA 80% DE COMPRAS MEI (Res. CGSN 140 art. 105 III): seu CMV "
            f"efetivo ({format_brl(cmv_efetivo)}) representa "
            f"{_fmt_pct_br(razao_compras_pct)} do preco de venda (compras anuais de "
            f"{format_brl(compras_anuais)} vs. receita de {format_brl(faturamento_anual)}), "
            "acima do limite de 80% para compras sobre receita bruta no ano."
        )
    if estoura_teto:
        alertas.append(
            f"ESTOURO DE TETO ANUAL MEI: faturamento anual estimado de "
            f"{format_brl(faturamento_anual)} ultrapassa o teto de "
            f"{format_brl(params.mei.limite_anual_geral)} da LC 238/2026 — simule "
            "migracao para ME na Ferramenta 2 (Desenquadramento)."
        )

    passos = [
        ActionStep(
            ordem=1,
            canal="SEFAZ Estadual de Destino / Contabilidade",
            acao=(
                f"Conferir na legislacao do ICMS de {inp.uf_destino} se a entrada "
                "interestadual adota base simples ou base dupla, eventual MVA/ICMS-ST "
                "e guia GNRE/DAE de recolhimento."
            ),
            documentos_sugeridos=[
                "DANFE de compra interestadual (CFOP/CST/NCM e UF de origem)",
                "Tabela estadual vigente de aliquota interna e FECP",
            ],
            url_oficial="https://www.confaz.fazenda.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Painel Financeiro dos Marketplaces / Maquininhas",
            acao=(
                "Ajustar tabelas de preco por canal ou separar SKU com frete/comissao "
                "maior para evitar prejuizo liquido ou bloqueio na trava de 80% do MEI."
            ),
            documentos_sugeridos=[
                "Extrato de repasses e taxas efetivas (comissao, tarifa fixa e antecipacao)",
            ],
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="LC nº 123/2006 e STF Tema 517 (RE 970.821)",
            dispositivo="Art. 13 par. 1 XIII 'h' (DIFAL na entrada de optantes pelo Simples)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Reconhece a constitucionalidade da cobranca de diferenca de aliquota de "
                "ICMS nas aquisicoes interestaduais para revenda por empresas do Simples."
            ),
        ),
        LegalCitation(
            norma="Resolucoes Senado Federal nº 22/1989 e nº 13/2012",
            dispositivo="Aliquotas interestaduais de ICMS (7%, 12% e 4% importados)",
            url_oficial="https://www25.senado.leg.br/",
            resumo=(
                "Fixa 7% nas saidas de Sul/Sudeste (exceto ES) para Norte/Nordeste/"
                "Centro-Oeste/ES, 12% nos demais casos e 4% para importados."
            ),
        ),
        LegalCitation(
            norma="Resolucao CGSN nº 140/2018",
            dispositivo="Art. 105 III (desenquadramento por compras superiores a 80% da receita)",
            url_oficial="https://normasinternet2.receita.fazenda.gov.br/",
            resumo=(
                "Determina exclusao de oficio do SIMEI quando as aquisicoes de mercadorias "
                "para revenda superarem 80% da receita bruta no ano-calendario."
            ),
        ),
    ]

    return UnitEconomicsDifalResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte=inp.porte,
        uf_origem=inp.uf_origem,
        uf_destino=inp.uf_destino,
        operacao_interestadual=operacao_interestadual,
        aliquota_interestadual_pct=aliq_inter_pct,
        aliquota_interna_destino_pct=aliq_int_base_pct,
        fecp_destino_pct=fecp_pct,
        base_difal_tipo=inp.base_difal_tipo,
        aplicar_difal_no_cmv=inp.aplicar_difal_no_cmv,
        difal_base_simples_unitario=difal_simples,
        difal_base_dupla_unitario=difal_dupla,
        difal_aplicado_unitario=difal_aplicado,
        cmv_efetivo_unitario=cmv_efetivo,
        preco_venda_unitario=preco,
        volume_mensal_estimado=inp.volume_mensal_estimado,
        faturamento_anual_estimado=faturamento_anual,
        compras_anuais_estimadas=compras_anuais,
        razao_compras_faturamento_pct=razao_compras_pct,
        trava_80_compras_violada=trava_80,
        estoura_teto_mei=estoura_teto,
        canais=canais_res,
        melhor_canal_codigo=melhor.codigo,
        melhor_canal_nome=melhor.nome,
        melhor_margem_unitaria=melhor.margem_liquida_unitaria,
        pior_canal_codigo=pior.codigo,
        pior_canal_nome=pior.nome,
        pior_margem_unitaria=pior.margem_liquida_unitaria,
        quantidade_canais_prejuizo=qtd_prejuizo,
        alertas=alertas,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["DEFAULT_CANAIS_VENDA", "evaluate_unit_economics_difal"]
