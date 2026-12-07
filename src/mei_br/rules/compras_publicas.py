"""Ferramenta 6: Vender para o Governo como MEI/ME (Contrata+Brasil, LC 238 art. 8º, CGSN 196)."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    ChecklistHabilitacaoItem,
    ComprasPublicasInput,
    ComprasPublicasResult,
)
from mei_br.params import StatutoryParams


def evaluate_compras_publicas_mei(
    inp: ComprasPublicasInput,
    params: StatutoryParams,
) -> ComprasPublicasResult:
    """Enquadra contrato público nos regimes da Lei 14.133, LC 123/238 e Contrata+Brasil."""
    cp = params.compras_publicas
    mei = params.mei
    valor = quantize_brl(inp.valor_estimado_item_ou_contrato)
    is_mei = inp.porte_empresa in {"mei", "mei_caminhoneiro"}

    elegivel_contratamais = (
        is_mei and inp.objeto != "obras_engenharia" and valor <= cp.limite_contratamais_brasil
    )
    enquadra_excl_mei = (
        cp.limite_exclusivo_mei_art48_iv > ZERO and valor <= cp.limite_exclusivo_mei_art48_iv
    )
    enquadra_excl_me_epp = valor <= cp.limite_exclusivo_me_epp_art48_i
    enquadra_cota_25 = (not enquadra_excl_me_epp) and inp.objeto_divisivel_bens

    margem_empate = quantize_brl(
        (
            cp.empate_ficto_pregao_pct
            if inp.modalidade in {"pregao_eletronico", "nao_sei"}
            else cp.empate_ficto_outras_pct
        )
        * CEM
    )

    limite_dispensa = (
        cp.limite_dispensa_obras_art75_i
        if inp.objeto == "obras_engenharia"
        else cp.limite_dispensa_bens_servicos_art75_ii
    )
    enquadra_dispensa = valor <= limite_dispensa
    hab_simplificada = valor < cp.limite_habilitacao_simplificada_art70_iii

    if is_mei and inp.objeto == "servicos_art_18b":
        valor_comp = quantize_brl(valor * (Decimal("1") + mei.art_18b_inss_tomador))
    else:
        valor_comp = valor
    acrescimo_18b = quantize_brl(valor_comp - valor)

    impacto_teto: Literal[
        "nao_aplicavel_me_epp",
        "dentro_teto",
        "excede_ate_20_porcento",
        "desenquadramento_retroativo",
    ]
    if is_mei:
        if inp.porte_empresa == "mei_caminhoneiro":
            teto_base = mei.limite_anual_caminhoneiro
            if inp.meses_atividade_no_ano < 12:
                teto_prop = quantize_brl(
                    mei.limite_mensal_caminhoneiro * Decimal(inp.meses_atividade_no_ano)
                )
            else:
                teto_prop = teto_base
        else:
            teto_prop = quantize_brl(
                (mei.limite_anual_geral * Decimal(inp.meses_atividade_no_ano)) / Decimal("12")
            )
        teto_tol20 = quantize_brl(teto_prop * (Decimal("1") + mei.tolerancia_excesso_pct))
        fat_pos = quantize_brl(inp.faturamento_acumulado_ano + valor)
        if fat_pos <= teto_prop:
            impacto_teto = "dentro_teto"
        elif fat_pos <= teto_tol20:
            impacto_teto = "excede_ate_20_porcento"
        else:
            impacto_teto = "desenquadramento_retroativo"
    else:
        teto_prop = None
        fat_pos = None
        impacto_teto = "nao_aplicavel_me_epp"

    custo = quantize_brl(inp.custo_execucao_estimado)
    margem_bruta = quantize_brl(valor - custo) if custo > ZERO else None
    exige_cgsn_196 = (not is_mei) and cp.cgsn_196_segregacao_pgdas_vigente

    if elegivel_contratamais:
        rota = (
            f"Contrata+Brasil + Dispensa/Simplificada: item de {format_brl(valor)} cabe no "
            f"teto de {format_brl(cp.limite_contratamais_brasil)} (art. 95, § 2º, Lei 14.133) "
            "para contratação direta simplificada de MEI com alertas gratuitos no WhatsApp."
        )
    elif enquadra_excl_mei:
        rota = (
            f"Exclusividade facultativa para MEI (LC nº 123 art. 48, IV — LC nº 238/2026) + "
            f"Dispensa/Exclusiva ME/EPP até {format_brl(cp.limite_exclusivo_me_epp_art48_i)}."
        )
    elif enquadra_excl_me_epp:
        rota = (
            f"Licitação/item exclusivo para MEI, ME e EPP (LC nº 123 art. 48, I até "
            f"{format_brl(cp.limite_exclusivo_me_epp_art48_i)})"
            + (" — também elegível à Dispensa por Valor (art. 75)." if enquadra_dispensa else ".")
        )
    elif enquadra_cota_25:
        rota = (
            "Ampla concorrência com Cota Reservada de até 25% para MEI/ME/EPP (art. 48, III) "
            f"e empate ficto de {margem_empate}%."
        )
    else:
        rota = (
            f"Ampla concorrência com benefício de empate ficto ({margem_empate}% sobre o lance "
            "de média/grande empresa, LC nº 123 art. 44) e regularidade fiscal tardia (art. 43)."
        )

    obs_art70: Literal["obrigatorio", "dispensavel_ate_quarto_art75_ii", "recomendado"] = (
        "dispensavel_ate_quarto_art75_ii" if hab_simplificada else "obrigatorio"
    )
    checklist = [
        ChecklistHabilitacaoItem(
            item=(
                "Cadastro no Contrata+Brasil (prioritário para MEI até "
                f"{format_brl(cp.limite_contratamais_brasil)})"
            ),
            orgao_sistema="MGI / Gov.br",
            obrigatoriedade="recomendado" if is_mei else "obrigatorio",
            url_oficial="https://www.gov.br/contratamaisbrasil",
        ),
        ChecklistHabilitacaoItem(
            item="Credenciamento no SICAF / Compras.gov.br (para dispensas e pregões)",
            orgao_sistema="Compras.gov.br (MGI)",
            obrigatoriedade="obrigatorio",
            url_oficial="https://www.gov.br/compras/pt-br/sistemas/sicaf-1",
        ),
        ChecklistHabilitacaoItem(
            item=(
                "Certidão Negativa Federal (PGFN/RFB) + Regularidade FGTS (CRF/Caixa) + CNDT (TST)"
            ),
            orgao_sistema="RFB / Caixa / TST",
            obrigatoriedade=obs_art70,
            url_oficial=(
                "https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PJ/Emitir"
            ),
        ),
        ChecklistHabilitacaoItem(
            item="Certidão Estadual (SEFAZ) e Municipal (Prefeitura) do domicílio do CNPJ",
            orgao_sistema="SEFAZ / Prefeitura",
            obrigatoriedade=obs_art70,
            url_oficial=None,
        ),
        ChecklistHabilitacaoItem(
            item=(
                "CCMEI (Certificado da Condição de MEI) ou Contrato Social + Declarações Lei 14.133"
            ),
            orgao_sistema="Portal do Empreendedor / Junta Comercial",
            obrigatoriedade="obrigatorio",
            url_oficial=(
                "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/"
                "servicos-para-mei/emissao-de-comprovante-ccmei"
            ),
        ),
    ]

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisória ({params.meta.version}): valores de art. 75 e art. 95 § 2º "
            "mantidos com base no Decreto nº 12.807/2025 aguardando atualização anual via "
            "Portaria MGI."
        )

    if impacto_teto == "excede_ate_20_porcento":
        alertas.append(
            f"IMPACTO NO TETO MEI: vencer este contrato eleva o faturamento anual para "
            f"{format_brl(fat_pos or ZERO)}, excedendo o teto em até 20% — haverá DAS do excesso "
            "e transição conforme regra vigente."
        )
    elif impacto_teto == "desenquadramento_retroativo":
        alertas.append(
            f"RISCO DE DESENQUADRAMENTO RETROATIVO: somado ao acumulado, este contrato leva a "
            f"{format_brl(fat_pos or ZERO)} (> 120% do teto de {format_brl(teto_prop or ZERO)}), "
            "podendo desenquadrar o MEI desde janeiro! Considere migrar antes ou fracionar "
            "entregas."
        )

    if acrescimo_18b > ZERO:
        alertas.append(
            f"DESVANTAGEM COMPARATIVA ART. 18-B: em serviços de hidráulica, eletricidade, "
            f"pintura, alvenaria, carpintaria ou manutenção de veículos, o órgão público adiciona "
            f"20% de INSS patronal à sua proposta para julgamento (lance de {format_brl(valor)} "
            f"compete como {format_brl(valor_comp)})."
        )

    if exige_cgsn_196:
        alertas.append(
            "Resolução CGSN nº 196/2026 (vigente em 2027+): ME/EPP optante pelo Simples Nacional "
            "deve segregar as receitas de vendas/serviços para a Administração Pública no PGDAS-D "
            "para destinação correta de IBS/CBS."
        )
    elif is_mei and cp.cgsn_196_segregacao_pgdas_vigente:
        alertas.append(
            "Resolução CGSN nº 196/2026: enquanto enquadrado no SIMEI, o MEI mantém DAS mensal "
            "fixo e não faz apuração no PGDAS-D; caso desenquadre para ME, segregue "
            "receitas públicas."
        )

    if margens_baixas := (margem_bruta is not None and margem_bruta <= ZERO):
        _ = margens_baixas
        alertas.append(
            f"Margem bruta zerada ou negativa ({format_brl(margem_bruta or ZERO)}): verifique "
            "custos de entrega, frete e capital de giro antes de enviar lance (o pagamento público "
            "pode levar 30 dias após o ateste da nota fiscal)."
        )

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal Nacional de Contratações Públicas (PNCP) & Contrata+Brasil",
            acao=(
                "Monitorar oportunidades pelo CNAE/município no Contrata+Brasil (se MEI e item <= "
                f"{format_brl(cp.limite_contratamais_brasil)}) ou nos avisos de dispensa/pregão "
                "do PNCP."
            ),
            documentos_sugeridos=["Conta gov.br Prata/Ouro", "CCMEI / Cartão CNPJ"],
            url_oficial="https://pncp.gov.br/app/editais",
        ),
        ActionStep(
            ordem=2,
            canal="Compras.gov.br / SICAF",
            acao=(
                "Manter certidões (RFB/PGFN, FGTS, CNDT, Estadual e Municipal) válidas no SICAF — "
                "MEI/ME/EPP têm prazo adicional de 5 dias úteis se houver restrição fiscal "
                "apenas na adjudicação (LC nº 123, art. 43, § 1º)."
            ),
            documentos_sugeridos=["CND Federal", "CRF FGTS", "CNDT", "Certidão Municipal/Estadual"],
            url_oficial="https://www.gov.br/compras/pt-br/sistemas/sicaf-1",
        ),
    ]

    return ComprasPublicasResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte_empresa=inp.porte_empresa,
        valor_estimado_item_ou_contrato=valor,
        elegivel_contratamais_brasil=elegivel_contratamais,
        enquadra_exclusivo_mei_art48_iv=enquadra_excl_mei,
        enquadra_exclusivo_me_epp_art48_i=enquadra_excl_me_epp,
        enquadra_cota_reservada_25_art48_iii=enquadra_cota_25,
        margem_empate_ficto_pct=margem_empate,
        enquadra_dispensa_por_valor_art75=enquadra_dispensa,
        habilitacao_simplificada_art70_iii=hab_simplificada,
        valor_comparativo_orgao=valor_comp,
        acrescimo_art_18b_inss=acrescimo_18b,
        teto_mei_proporcional=teto_prop,
        faturamento_pos_contrato=fat_pos,
        impacto_teto_mei=impacto_teto,
        margem_bruta_estimada=margem_bruta,
        exige_segregacao_pgdas_cgsn_196=exige_cgsn_196,
        rota_recomendada=rota,
        checklist_habilitacao=checklist,
        alertas=alertas,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="LC nº 123/2006 (redação LC nº 238/2026 art. 8º)",
                dispositivo="Arts. 43, 44, 47 e 48 (I, III e IV)",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
                resumo=(
                    "Licitações exclusivas ME/EPP (art. 75, I) e exclusividade facultativa "
                    "MEI (1/2 art. 75, II)."
                ),
            ),
            LegalCitation(
                norma="Lei nº 14.133/2021 e Decreto nº 12.807/2025",
                dispositivo="Arts. 70 (III), 75 (I e II) e 95 (§ 2º)",
                url_oficial=(
                    "https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm"
                ),
                resumo=(
                    "Dispensa por valor, habilitação simplificada (<1/4 art. 75 II) e "
                    "contrato verbal/Contrata+Brasil."
                ),
            ),
            LegalCitation(
                norma="Resolução CGSN nº 196/2026",
                dispositivo="Segregação de contratos públicos no PGDAS-D",
                url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
                resumo=(
                    "Obrigação de segregar receitas com Administração Pública para IBS/CBS "
                    "em ME/EPP a partir de 2027."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_compras_publicas_mei"]
