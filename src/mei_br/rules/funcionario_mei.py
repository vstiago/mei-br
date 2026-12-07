"""Ferramenta 4: Custo Real de 1 ou 2 Funcionários no MEI (LC nº 238/2026 art. 18-C)."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import FuncionarioMeiInput, FuncionarioMeiResult
from mei_br.params import StatutoryParams


def evaluate_funcionario_mei(
    inp: FuncionarioMeiInput,
    params: StatutoryParams,
) -> FuncionarioMeiResult:
    """Calcula encargos (3% INSS + 8% FGTS), provisões de 13º/férias/40% e teto art. 18-C."""
    mei = params.mei
    sm = params.salario_minimo.valor

    limite_qtd = mei.max_empregados
    excede_qtd = inp.quantidade_empregados > limite_qtd

    piso = quantize_brl(inp.piso_salarial_categoria) if inp.piso_salarial_categoria else ZERO
    teto_salarial = max(sm, piso)
    salario_base = quantize_brl(inp.salario_base_por_empregado)

    abaixo_sm = salario_base < sm
    violacao_teto = salario_base > teto_salarial

    inss_unit = quantize_brl(salario_base * mei.empregado_inss_patronal)
    fgts_unit = quantize_brl(salario_base * mei.empregado_fgts)

    vt_bruto = quantize_brl(inp.vale_transporte_mensal_por_empregado)
    vt_desc_unit = quantize_brl(salario_base * mei.empregado_vt_desconto_max)
    vt_emp_unit = max(ZERO, quantize_brl(vt_bruto - vt_desc_unit))
    outros_ben = quantize_brl(inp.outros_beneficios_mensais_por_empregado)

    caixa_unit = quantize_brl(salario_base + inss_unit + fgts_unit + vt_emp_unit + outros_ben)

    encargos_soma = mei.empregado_inss_patronal + mei.empregado_fgts
    base_13 = quantize_brl(salario_base / Decimal("12"))
    encargos_13 = quantize_brl(base_13 * encargos_soma)
    prov_13_unit = quantize_brl(base_13 + encargos_13)

    base_terco = quantize_brl(salario_base / Decimal("36"))
    encargos_terco = quantize_brl(base_terco * encargos_soma)
    prov_terco_unit = quantize_brl(base_terco + encargos_terco)

    if inp.incluir_provisao_rescisoria_40_fgts:
        fgts_mensal_com_prov = quantize_brl(
            (salario_base + base_13 + base_terco) * mei.empregado_fgts
        )
        prov_40_unit = quantize_brl(fgts_mensal_com_prov * mei.empregado_multa_fgts_rescisao)
    else:
        prov_40_unit = ZERO

    custo_real_unit = quantize_brl(caixa_unit + prov_13_unit + prov_terco_unit + prov_40_unit)

    qtd = Decimal(inp.quantidade_empregados)
    caixa_total = quantize_brl(caixa_unit * qtd)
    custo_real_mensal_total = quantize_brl(custo_real_unit * qtd)
    custo_real_anual_total = quantize_brl(custo_real_mensal_total * Decimal("12"))

    fat_mensal = quantize_brl(inp.faturamento_mensal_estimado)
    pct_folha = (
        quantize_brl((custo_real_mensal_total * CEM) / fat_mensal) if fat_mensal > ZERO else None
    )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela provisória ({params.meta.version}): salário mínimo estimado em "
            f"{format_brl(sm)} e permissão de até {limite_qtd} empregados a partir de 01/01/2027 "
            "(LC nº 238/2026 e Res. CGSN nº 198/2026)."
        )

    if excede_qtd:
        alertas.append(
            f"DESENQUADRAMENTO OBRIGATÓRIO: na vigência {params.meta.version}, o MEI pode ter no "
            f"máximo {limite_qtd} empregado(s) (LC nº 123/2006 art. 18-C). Contratar "
            f"{inp.quantidade_empregados} empregados exige migração para Microempresa (ME)."
        )

    if abaixo_sm:
        alertas.append(
            f"Salário base ({format_brl(salario_base)}) inferior ao salário mínimo vigente "
            f"({format_brl(sm)}): salvo jornada parcial proporcional permitida em convenção, "
            "verifique conformidade trabalhista."
        )

    if violacao_teto:
        alertas.append(
            f"VIOLAÇÃO DO ART. 18-C (DESENQUADRAMENTO): o empregado do MEI só pode receber "
            f"exclusivamente 1 salário mínimo ({format_brl(sm)}) ou o piso salarial da categoria "
            f"(teto aplicável aqui: {format_brl(teto_salarial)}). Pagar acima obriga sair do MEI "
            "(obs.: horas extras e adicionais legais sobre o piso são admitidos à parte)."
        )

    if pct_folha is not None and pct_folha > Decimal("60.00"):
        alertas.append(
            f"Peso elevado da folha: o custo real mensal provisionado "
            f"({format_brl(custo_real_mensal_total)}) consome {pct_folha}% do faturamento "
            f"mensal informado ({format_brl(fat_mensal)})."
        )

    passos = [
        ActionStep(
            ordem=1,
            canal="eSocial Simplificado — Módulo Empregador MEI",
            acao=(
                "Realizar o registro prévio da admissão (até o dia anterior ao início do "
                "trabalho), exame admissional (ASO) e fechamento mensal da folha para emissão "
                "da guia DAE."
            ),
            documentos_sugeridos=[
                "Conta gov.br Prata/Ouro",
                "ASO admissional",
                "Dados contratuais do empregado",
            ],
            url_oficial="https://www.gov.br/esocial/pt-br/empresas/microempreendedor-individual",
        ),
        ActionStep(
            ordem=2,
            canal="Convenção Coletiva do Sindicato (CCT) & Caixa FGTS Digital",
            acao=(
                "Confirmar o piso salarial da categoria no sindicato local e conferir vencimento "
                "da guia DAE mensal (3% INSS patronal + 8% FGTS + INSS retido do empregado)."
            ),
            documentos_sugeridos=["CCT vigente da categoria"],
            url_oficial="https://fgtsdigital.sistema.gov.br/",
        ),
    ]

    return FuncionarioMeiResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        quantidade_empregados=inp.quantidade_empregados,
        limite_empregados_vigente=limite_qtd,
        excede_limite_empregados=excede_qtd,
        salario_minimo_vigente=sm,
        teto_salarial_permitido=teto_salarial,
        salario_base_por_empregado=salario_base,
        abaixo_salario_minimo=abaixo_sm,
        violacao_teto_salarial=violacao_teto,
        inss_patronal_unitario=inss_unit,
        fgts_unitario=fgts_unit,
        vt_desconto_empregado_unitario=vt_desc_unit,
        vt_custo_empregador_unitario=vt_emp_unit,
        desembolso_mensal_caixa_unitario=caixa_unit,
        provisao_13_mensal_unitario=prov_13_unit,
        provisao_terco_ferias_mensal_unitario=prov_terco_unit,
        provisao_multa_fgts_mensal_unitario=prov_40_unit,
        custo_real_mensal_unitario=custo_real_unit,
        desembolso_mensal_caixa_total=caixa_total,
        custo_real_mensal_total=custo_real_mensal_total,
        custo_real_anual_total=custo_real_anual_total,
        percentual_folha_sobre_faturamento=pct_folha,
        alertas=alertas,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="LC nº 123/2006 (redação LC nº 238/2026)",
                dispositivo="Art. 18-C (caput e §§ 1º a 3º)",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
                resumo=(
                    "1 empregado até 31/12/2026 e até 2 empregados a partir de 01/01/2027 com "
                    "3% INSS + 8% FGTS."
                ),
            ),
            LegalCitation(
                norma="Resolução CGSN nº 140/2018 (redação Res. CGSN nº 198/2026)",
                dispositivo="Art. 105",
                url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
                resumo=(
                    "Regulamentação da contratação de até 2 empregados e substituição em "
                    "afastamentos."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_funcionario_mei"]
