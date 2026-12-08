"""Regra determinística: MEI no IRPF (Lucro Isento 8%/16%/32% vs. Tributável + Lei 15.270)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import IrpfAtividadeMei, IrpfMeiInput, IrpfMeiResult
from mei_br.params import IrpfParams, StatutoryParams


@dataclass(frozen=True)
class AnnualIrpfOutcome:
    modelo: Literal["simplificado", "completo"]
    deducao_aplicada: Decimal
    base_calculo: Decimal
    imposto_tabela: Decimal
    reducao_15270: Decimal
    imposto_devido: Decimal


def _presuncao_rate(atividade: IrpfAtividadeMei, irpf_cfg: IrpfParams) -> Decimal:
    if atividade == "comercio_industria_carga":
        return irpf_cfg.presuncao_comercio_industria_carga
    if atividade == "transporte_passageiros":
        return irpf_cfg.presuncao_transporte_passageiros
    return irpf_cfg.presuncao_servicos


def compute_annual_irpf(
    total_tributavel: Decimal,
    inss_dedutivel: Decimal,
    dependentes: int,
    outras_deducoes: Decimal,
    irpf_cfg: IrpfParams,
) -> AnnualIrpfOutcome:
    """Apura o IRPF anual comparando desconto simplificado vs. completo e redutor Lei 15.270."""
    trib = quantize_brl(total_tributavel)
    if trib <= ZERO:
        return AnnualIrpfOutcome(
            modelo="simplificado",
            deducao_aplicada=ZERO,
            base_calculo=ZERO,
            imposto_tabela=ZERO,
            reducao_15270=ZERO,
            imposto_devido=ZERO,
        )

    deducao_deps = quantize_brl(Decimal(dependentes) * irpf_cfg.deducao_anual_dependente)
    deducao_legal = quantize_brl(inss_dedutivel + deducao_deps + outras_deducoes)
    deducao_simp = min(
        irpf_cfg.desconto_simplificado_anual_max,
        quantize_brl(trib * irpf_cfg.desconto_simplificado_anual_pct),
    )

    if deducao_simp >= deducao_legal:
        modelo: Literal["simplificado", "completo"] = "simplificado"
        deducao_aplicada = deducao_simp
    else:
        modelo = "completo"
        deducao_aplicada = deducao_legal

    base = max(ZERO, trib - deducao_aplicada)

    selected_faixa = irpf_cfg.faixas_anuais[-1]
    for faixa in irpf_cfg.faixas_anuais:
        if base <= faixa.limite:
            selected_faixa = faixa
            break

    imposto_tabela = max(
        ZERO, quantize_brl(base * selected_faixa.aliquota) - selected_faixa.deducao
    )

    if trib <= irpf_cfg.reducao_anual_isencao_limite:
        reducao = min(imposto_tabela, irpf_cfg.reducao_anual_isencao_max)
    elif trib <= irpf_cfg.reducao_anual_transicao_limite:
        fator_red = irpf_cfg.reducao_anual_transicao_constante - quantize_brl(
            trib * irpf_cfg.reducao_anual_transicao_fator
        )
        reducao = max(ZERO, min(imposto_tabela, fator_red))
    else:
        reducao = ZERO

    imposto_devido = max(ZERO, imposto_tabela - reducao)
    return AnnualIrpfOutcome(
        modelo=modelo,
        deducao_aplicada=deducao_aplicada,
        base_calculo=base,
        imposto_tabela=imposto_tabela,
        reducao_15270=reducao,
        imposto_devido=imposto_devido,
    )


def evaluate_irpf_mei(inp: IrpfMeiInput, params: StatutoryParams) -> IrpfMeiResult:
    """Calcula parcela isenta vs. tributável do MEI e impacto da Lei 15.270/2025 no IRPF."""
    irpf_cfg = params.irpf
    receita = quantize_brl(inp.receita_bruta_anual)
    despesas = quantize_brl(inp.despesas_comprovadas_anuais)
    outros_trib = quantize_brl(inp.outros_rendimentos_tributaveis_anuais)
    inss_dedutivel = quantize_brl(inp.contribuicao_previdenciaria_anual)
    outras_deducoes = quantize_brl(inp.outras_deducoes_legais_anuais)
    custo_contador = quantize_brl(inp.custo_anual_contador_escrituracao)

    lucro_liquido = max(ZERO, receita - despesas)
    pct_presuncao = _presuncao_rate(inp.atividade, irpf_cfg)
    pct_presuncao_display = quantize_brl(pct_presuncao * CEM)
    teto_presuncao = quantize_brl(receita * pct_presuncao)

    isento_sem_escrit = min(lucro_liquido, teto_presuncao)
    tributavel_sem_escrit = lucro_liquido - isento_sem_escrit

    if inp.possui_escrituracao_contabil:
        parcela_isenta = lucro_liquido
        parcela_tributavel = ZERO
    else:
        parcela_isenta = isento_sem_escrit
        parcela_tributavel = tributavel_sem_escrit

    total_tributavel = outros_trib + parcela_tributavel
    total_trib_sem_escrit = outros_trib + tributavel_sem_escrit

    atual = compute_annual_irpf(
        total_tributavel,
        inss_dedutivel,
        inp.dependentes,
        outras_deducoes,
        irpf_cfg,
    )
    sem_escrit = compute_annual_irpf(
        total_trib_sem_escrit,
        inss_dedutivel,
        inp.dependentes,
        outras_deducoes,
        irpf_cfg,
    )
    com_escrit = compute_annual_irpf(
        outros_trib,
        inss_dedutivel,
        inp.dependentes,
        outras_deducoes,
        irpf_cfg,
    )

    economia_escrit = max(ZERO, sem_escrit.imposto_devido - com_escrit.imposto_devido)
    escrit_compensa = economia_escrit > custo_contador

    if total_tributavel > ZERO:
        aliquota_efetiva = quantize_brl((atual.imposto_devido * CEM) / total_tributavel)
    else:
        aliquota_efetiva = ZERO

    motivos: list[str] = []
    if total_tributavel > irpf_cfg.limite_obrigatoriedade_tributaveis:
        lim_obr_trib = format_brl(irpf_cfg.limite_obrigatoriedade_tributaveis)
        motivos.append(
            f"Rendimentos tributáveis totais ({format_brl(total_tributavel)}) superam o "
            f"limite anual de obrigatoriedade ({lim_obr_trib})."
        )
    if parcela_isenta > irpf_cfg.limite_obrigatoriedade_isentos:
        motivos.append(
            f"Rendimentos isentos apurados ({format_brl(parcela_isenta)}) superam o teto de "
            f"dispensa ({format_brl(irpf_cfg.limite_obrigatoriedade_isentos)}) — comum no MEI "
            "Caminhoneiro."
        )
    obrigado = len(motivos) > 0

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisória ({params.meta.version}): faixas do IRPF e limites de "
            "obrigatoriedade refletem a Lei nº 15.270/2025 e a IN RFB nº 2.312/2026 até "
            "eventual atualização anual."
        )
    if despesas > receita:
        alertas.append(
            "Despesas comprovadas excedem a receita bruta informada: lucro líquido do MEI foi "
            "considerado zerado (R$ 0,00) para distribuição ao CPF."
        )
    if obrigado and atual.imposto_devido == ZERO:
        alertas.append(
            "ISENTO DE PAGAR, MAS OBRIGADO A ENTREGAR A DIRPF: com a redução da Lei nº "
            "15.270/2025 (até R$ 60 mil anuais), o IR devido zerou, porém seus rendimentos "
            "ultrapassam o piso de obrigatoriedade — não deixe de entregar a declaração anual."
        )
    if atual.reducao_15270 > ZERO:
        alertas.append(
            f"Redução da Lei nº 15.270/2025 aplicada: abatimento de "
            f"{format_brl(atual.reducao_15270)} sobre o imposto da tabela progressiva."
        )
    if not inp.possui_escrituracao_contabil and escrit_compensa:
        alertas.append(
            f"ESCRITURAÇÃO CONTÁBIL COMPENSA: contratar contador "
            f"({format_brl(custo_contador)}/ano) "
            "torna 100% do lucro isento (LC 123 art. 14) e economiza "
            f"{format_brl(economia_escrit)} em IRPF no ano!"
        )
    elif inp.possui_escrituracao_contabil:
        alertas.append(
            f"Escrituração contábil regular ativa: 100% do lucro do MEI "
            f"({format_brl(lucro_liquido)}) "
            f"entra como rendimento isento no CPF "
            f"(economia de {format_brl(economia_escrit)} no IRPF)."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Entrega anual da DASN-SIMEI do CNPJ MEI (até 31 de maio)",
            prazo_quantidade=5,
            unidade="meses",
            base_legal=(
                "Resolução CGSN nº 140/2018, art. 109 (declaração do CNPJ, distinta do IRPF)"
            ),
        ),
        StatutoryDeadline(
            descricao="Entrega anual da Declaração de IRPF (DIRPF) quando aplicável",
            prazo_quantidade=5,
            unidade="meses",
            base_legal="IN RFB nº 2.312/2026 (regra geral até o último dia útil de maio)",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Programa IRPF / Meu Imposto de Renda (gov.br)",
            acao=(
                f"Lançar {format_brl(parcela_isenta)} na ficha 'Rendimentos Isentos e Não "
                "Tributáveis' (código 13 — Sócio/Titular ME ou EPP/MEI) e "
                f"{format_brl(parcela_tributavel)} na ficha 'Rendimentos Tributáveis Recebidos "
                "de Pessoa Jurídica' informando o CNPJ do próprio MEI."
            ),
            documentos_sugeridos=[
                "DASN-SIMEI transmitida",
                "Comprovantes de despesas do MEI",
                "Balancete/DRE (se houver escrituração contábil)",
            ],
            url_oficial="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda",
        ),
        ActionStep(
            ordem=2,
            canal="Portal do Empreendedor / DASN-SIMEI",
            acao=(
                "Separar claramente as duas obrigações anuais: entregar a DASN-SIMEI do CNPJ "
                "(obrigatória a todo MEI) e a DIRPF do CPF apenas se enquadrado nos critérios."
            ),
            documentos_sugeridos=["Relatório Mensal de Receitas Brutas"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/",
        ),
    ]

    return IrpfMeiResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        atividade=inp.atividade,
        receita_bruta_anual=receita,
        despesas_comprovadas_anuais=despesas,
        lucro_liquido_mei=lucro_liquido,
        percentual_presuncao_isenta_pct=pct_presuncao_display,
        teto_presuncao_isenta=teto_presuncao,
        parcela_isenta_mei=parcela_isenta,
        parcela_tributavel_mei=parcela_tributavel,
        total_rendimentos_tributaveis=total_tributavel,
        melhor_modelo_declaracao=atual.modelo,
        deducao_aplicada=atual.deducao_aplicada,
        base_calculo_irpf=atual.base_calculo,
        imposto_tabela_progressiva=atual.imposto_tabela,
        reducao_lei_15270=atual.reducao_15270,
        irpf_anual_devido=atual.imposto_devido,
        aliquota_efetiva_irpf_pct=aliquota_efetiva,
        irpf_sem_escrituracao_contabil=sem_escrit.imposto_devido,
        irpf_com_escrituracao_contabil=com_escrit.imposto_devido,
        economia_escrituracao_contabil=economia_escrit,
        escrituracao_contabil_compensa=escrit_compensa,
        obrigado_declarar_irpf=obrigado,
        motivos_obrigatoriedade=motivos,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="Lei nº 9.249/1995 e LC nº 123/2006",
                dispositivo="Art. 15 (presunção 8%/16%/32%) e art. 14 (escrituração contábil)",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
                resumo=(
                    "Define a parcela isenta do lucro distribuído sem contabilidade formal e a "
                    "isenção integral com escrituração contábil."
                ),
            ),
            LegalCitation(
                norma="Lei nº 15.270/2025 e Lei nº 15.191/2025",
                dispositivo="Tabelas progressivas e redução anual (até R$ 60 mil / R$ 88,2 mil)",
                url_oficial=(
                    "https://www.gov.br/receitafederal/pt-br/assuntos/"
                    "meu-imposto-de-renda/tabelas/2026"
                ),
                resumo=(
                    "Zera o IR para tributáveis anuais até R$ 60 mil e reduz progressivamente "
                    "até R$ 88,2 mil no ajuste."
                ),
            ),
            LegalCitation(
                norma="IN RFB nº 2.312/2026",
                dispositivo="Critérios anuais de obrigatoriedade da DIRPF",
                url_oficial="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/quem",
                resumo=(
                    "Estabelece obrigatoriedade de entrega quando tributáveis > R$ 35.584,00 ou "
                    "isentos > R$ 200.000,00."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["AnnualIrpfOutcome", "compute_annual_irpf", "evaluate_irpf_mei"]
