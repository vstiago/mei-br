"""Testes de paridade exata (Python Decimal <-> Node.js BigInt) nas ferramentas do hub."""

from __future__ import annotations

import json
import shutil
import subprocess
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from mei_br.core.xml_sanitizer import (
    SAMPLE_XML_NFE_ME_BITRIBUTACAO,
    SAMPLE_XML_NFE_MEI_2027,
    SAMPLE_XML_NFSE_NACIONAL_2027,
    sanitize_fiscal_xml,
)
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

ROOT_DIR = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT_DIR / "web"


PARITY_CASES: list[dict[str, Any]] = [
    # Tool 1: CNAE & Anexo XI (4 cases across 2026/2027/2028)
    {
        "tool": "cnae",
        "date": "2026-10-25",
        "input": {"consulta": "4321-5/00", "limite_resultados": 5},
    },
    {
        "tool": "cnae",
        "date": "2027-01-15",
        "input": {"consulta": "cabeleireiro", "limite_resultados": 10},
    },
    {
        "tool": "cnae",
        "date": "2027-01-15",
        "input": {"consulta": "4930-2/02", "limite_resultados": 5},
    },
    {
        "tool": "cnae",
        "date": "2028-01-15",
        "input": {"consulta": "programador software", "limite_resultados": 5},
    },
    # Tool 2: Desenquadramento & MEI -> ME (5 cases)
    {
        "tool": "desenquadramento",
        "date": "2026-12-01",
        "input": {
            "categoria": "servicos",
            "faturamento_acumulado_ano": "88500.00",
            "compras_mercadorias_ano": "5000.00",
            "meses_atividade_no_ano": 12,
            "meses_decorridos": 12,
        },
    },
    {
        "tool": "desenquadramento",
        "date": "2026-12-01",
        "input": {
            "categoria": "comercio_e_servicos",
            "faturamento_acumulado_ano": "92345.67",
            "compras_mercadorias_ano": "80000.00",
            "meses_atividade_no_ano": 12,
            "meses_decorridos": 12,
            "anexo_me_destino": "anexo_5",
            "fator_r_atingivel": True,
        },
    },
    {
        "tool": "desenquadramento",
        "date": "2027-06-15",
        "input": {
            "categoria": "caminhoneiro_ambos",
            "meses_atividade_no_ano": 5,
            "ano_abertura": True,
            "faturamento_acumulado_ano": "115000.55",
            "meses_decorridos": 12,
            "compras_mercadorias_ano": "100000.00",
        },
    },
    {
        "tool": "desenquadramento",
        "date": "2027-09-01",
        "input": {
            "categoria": "sem_icms_iss",
            "faturamento_acumulado_ano": "120000.00",
            "meses_decorridos": 9,
            "anexo_me_destino": "anexo_5",
            "fator_r_atingivel": False,
        },
    },
    {
        "tool": "desenquadramento",
        "date": "2028-03-10",
        "input": {
            "categoria": "comercio_industria",
            "faturamento_acumulado_ano": "35000.00",
            "meses_decorridos": 3,
            "compras_mercadorias_ano": "20000.00",
            "anexo_me_destino": "anexo_1",
        },
    },
    # Tool 3: Perdão de dívidas (4 cases)
    {
        "tool": "perdao",
        "date": "2026-11-25",
        "input": {
            "situacao_atual_cnpj": "mei_ativo",
            "era_mei_no_vencimento": True,
            "valor_divida_inss_ate_corte": "3845.17",
            "meses_em_atraso_ate_corte": 27,
            "possui_icms_no_das": True,
            "possui_iss_no_das": True,
            "valor_divida_apos_corte": "190.40",
            "possui_meses_nao_apurados_pgmei": True,
            "cobranca_suspeita": "nenhum",
        },
    },
    {
        "tool": "perdao",
        "date": "2027-01-15",
        "input": {
            "situacao_atual_cnpj": "cnpj_baixado",
            "era_mei_no_vencimento": True,
            "valor_divida_inss_ate_corte": "1500.00",
            "meses_em_atraso_ate_corte": 10,
            "possui_acao_judicial_divida": True,
            "possui_parcelamento_ativo": True,
            "cobranca_suspeita": "taxa_associativa_sindical",
        },
    },
    {
        "tool": "perdao",
        "date": "2027-02-01",
        "input": {
            "situacao_atual_cnpj": "desenquadrado_me",
            "era_mei_no_vencimento": False,
            "valor_divida_inss_ate_corte": "5000.00",
            "cobranca_suspeita": "divida_municipal_estadual",
        },
    },
    {
        "tool": "perdao",
        "date": "2028-01-15",
        "input": {
            "situacao_atual_cnpj": "mei_ativo",
            "era_mei_no_vencimento": True,
            "valor_divida_inss_ate_corte": "900.00",
            "cobranca_suspeita": "renovacao_cnpj",
        },
    },
    # Tool 4: Funcionário MEI (4 cases)
    {
        "tool": "funcionario",
        "date": "2026-11-01",
        "input": {
            "quantidade_empregados": 2,
            "salario_base_por_empregado": "1621.00",
            "vale_transporte_mensal_por_empregado": "220.00",
            "faturamento_mensal_estimado": "6000.00",
        },
    },
    {
        "tool": "funcionario",
        "date": "2027-01-15",
        "input": {
            "quantidade_empregados": 2,
            "salario_base_por_empregado": "1743.00",
            "outros_beneficios_mensais_por_empregado": "150.00",
            "faturamento_mensal_estimado": "8500.00",
            "incluir_provisao_rescisoria_40_fgts": True,
        },
    },
    {
        "tool": "funcionario",
        "date": "2027-05-01",
        "input": {
            "quantidade_empregados": 1,
            "salario_base_por_empregado": "2150.75",
            "piso_salarial_categoria": "2100.00",
            "incluir_provisao_rescisoria_40_fgts": False,
        },
    },
    {
        "tool": "funcionario",
        "date": "2028-01-15",
        "input": {
            "quantidade_empregados": 3,
            "salario_base_por_empregado": "1743.00",
        },
    },
    # Tool 5: Preço & Nota Fiscal (4 cases)
    {
        "tool": "preco-nfse",
        "date": "2026-10-25",
        "input": {
            "categoria_mei": "servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "pessoa_fisica",
            "custo_direto_unitario": "65.30",
            "custo_fixo_mensal_outros": "190.00",
            "volume_mensal_estimado": 25,
            "taxa_meio_pagamento_pct": "3.49",
            "taxa_marketplace_pct": "12.00",
            "margem_lucro_desejada_pct": "28.50",
            "meses_atraso_dasn": 5,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-01-15",
        "input": {
            "categoria_mei": "comercio_e_servicos",
            "tipo_operacao": "comercio_industria_icms",
            "tipo_cliente": "pessoa_fisica",
            "cliente_pj_regime_regular_ibs_cbs": True,
            "custo_direto_unitario": "120.00",
            "volume_mensal_estimado": 80,
            "meses_atraso_dasn": 14,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-04-01",
        "input": {
            "categoria_mei": "caminhoneiro_icms",
            "tipo_operacao": "transporte_intermunicipal_cargas",
            "tipo_cliente": "pessoa_juridica",
            "taxa_meio_pagamento_pct": "40.00",
            "taxa_marketplace_pct": "30.00",
            "margem_lucro_desejada_pct": "30.00",
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2028-01-15",
        "input": {
            "categoria_mei": "servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "orgao_publico",
            "custo_direto_unitario": "80.00",
            "volume_mensal_estimado": 15,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2026-11-10",
        "input": {
            "categoria_mei": "servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "pessoa_fisica",
            "cliente_pf_solicitou_nf": True,
            "volume_vendas_pf": "baixo_esporadico",
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-02-01",
        "input": {
            "categoria_mei": "servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "pessoa_fisica",
            "cliente_pf_solicitou_nf": True,
            "volume_vendas_pf": "recorrente_alto",
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-03-01",
        "input": {
            "categoria_mei": "comercio_industria",
            "tipo_operacao": "comercio_industria_icms",
            "tipo_cliente": "pessoa_fisica",
            "volume_vendas_pf": "recorrente_alto",
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2026-11-15",
        "input": {
            "categoria_mei": "comercio_e_servicos",
            "tipo_operacao": "comercio_industria_icms",
            "tipo_cliente": "misto_pf_pj",
            "cliente_pf_solicitou_nf": False,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-05-10",
        "input": {
            "categoria_mei": "servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "misto_pf_pj",
            "cliente_pf_solicitou_nf": False,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-06-10",
        "input": {
            "categoria_mei": "caminhoneiro_icms",
            "tipo_operacao": "transporte_intermunicipal_cargas",
            "tipo_cliente": "misto_pf_pj",
            "cliente_pf_solicitou_nf": True,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-07-01",
        "input": {
            "categoria_mei": "comercio_industria",
            "tipo_operacao": "comercio_industria_icms",
            "tipo_cliente": "misto_pf_pj",
            "cliente_pf_solicitou_nf": True,
            "cliente_pj_regime_regular_ibs_cbs": True,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2026-12-01",
        "input": {
            "categoria_mei": "comercio_e_servicos",
            "tipo_operacao": "servicos_iss",
            "tipo_cliente": "misto_pf_pj",
            "cliente_pf_solicitou_nf": True,
        },
    },
    {
        "tool": "preco-nfse",
        "date": "2027-08-01",
        "input": {
            "categoria_mei": "caminhoneiro_icms",
            "tipo_operacao": "transporte_intermunicipal_cargas",
            "tipo_cliente": "pessoa_fisica",
            "volume_vendas_pf": "baixo_esporadico",
        },
    },
    # Tool 6: Compras Públicas (4 cases)
    {
        "tool": "compras-publicas",
        "date": "2026-10-25",
        "input": {
            "porte_empresa": "mei",
            "objeto": "bens_comuns",
            "modalidade": "contratamais_brasil",
            "valor_estimado_item_ou_contrato": "12500.00",
            "faturamento_acumulado_ano": "60000.00",
        },
    },
    {
        "tool": "compras-publicas",
        "date": "2027-01-15",
        "input": {
            "porte_empresa": "mei",
            "objeto": "servicos_art_18b",
            "modalidade": "dispensa_eletronica",
            "valor_estimado_item_ou_contrato": "31234.56",
            "faturamento_acumulado_ano": "95000.00",
            "meses_atividade_no_ano": 12,
            "custo_execucao_estimado": "19800.00",
        },
    },
    {
        "tool": "compras-publicas",
        "date": "2027-03-01",
        "input": {
            "porte_empresa": "me",
            "objeto": "obras_engenharia",
            "modalidade": "concorrencia",
            "valor_estimado_item_ou_contrato": "185000.00",
            "objeto_divisivel_bens": True,
            "custo_execucao_estimado": "190000.00",
        },
    },
    {
        "tool": "compras-publicas",
        "date": "2028-01-15",
        "input": {
            "porte_empresa": "mei_caminhoneiro",
            "objeto": "servicos_comuns",
            "modalidade": "pregao_eletronico",
            "valor_estimado_item_ou_contrato": "45000.00",
            "faturamento_acumulado_ano": "180000.00",
            "meses_atividade_no_ano": 10,
        },
    },
    # Tool 7: MEI no IRPF (5 cases across presumption rates, transition & bookkeeping)
    {
        "tool": "irpf-mei",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "80000.00",
            "despesas_comprovadas_anuais": "10000.00",
        },
    },
    {
        "tool": "irpf-mei",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "100000.00",
            "despesas_comprovadas_anuais": "10000.00",
            "outros_rendimentos_tributaveis_anuais": "15000.00",
            "custo_anual_contador_escrituracao": "2400.00",
        },
    },
    {
        "tool": "irpf-mei",
        "date": "2026-10-25",
        "input": {
            "atividade": "transporte_passageiros",
            "receita_bruta_anual": "100000.00",
            "despesas_comprovadas_anuais": "10000.00",
            "contribuicao_previdenciaria_anual": "12000.00",
            "dependentes": 2,
            "outras_deducoes_legais_anuais": "6000.00",
        },
    },
    {
        "tool": "irpf-mei",
        "date": "2027-01-15",
        "input": {
            "atividade": "comercio_industria_carga",
            "receita_bruta_anual": "250000.00",
            "despesas_comprovadas_anuais": "40000.00",
            "possui_escrituracao_contabil": True,
        },
    },
    {
        "tool": "irpf-mei",
        "date": "2028-01-15",
        "input": {
            "atividade": "comercio_industria_carga",
            "receita_bruta_anual": "120000.00",
            "despesas_comprovadas_anuais": "150000.00",
            "outros_rendimentos_tributaveis_anuais": "92000.00",
        },
    },
    # Tool 8: Otimizador Fator R & Pró-Labore ME (5 cases across 2026/2027/2028)
    {
        "tool": "fator-r",
        "date": "2027-01-15",
        "input": {"faturamento_mensal": "15000.00"},
    },
    {
        "tool": "fator-r",
        "date": "2026-10-25",
        "input": {
            "faturamento_mensal": "100.01",
            "rbt12_atual": "100.01",
            "folha_12m_atual": "28.00",
            "pro_labore_atual_mensal": "0.00",
        },
    },
    {
        "tool": "fator-r",
        "date": "2027-01-15",
        "input": {
            "faturamento_mensal": "22000.00",
            "rbt12_atual": "264000.00",
            "folha_12m_atual": "40000.00",
            "dependentes_irpf": 1,
        },
    },
    {
        "tool": "fator-r",
        "date": "2027-01-15",
        "input": {
            "faturamento_mensal": "35000.00",
            "dependentes_irpf": 2,
        },
    },
    {
        "tool": "fator-r",
        "date": "2028-01-15",
        "input": {
            "faturamento_mensal": "20000.00",
            "rbt12_atual": "240000.00",
            "folha_12m_atual": "80000.00",
            "folha_empregados_mensal": "6000.00",
        },
    },
    # Tool 9: Previdência do MEI & GPS 1910 (5 cases across 2026/2027/2028)
    {
        "tool": "previdencia-mei",
        "date": "2026-10-25",
        "input": {
            "tipo_mei": "mei_geral",
            "sexo": "feminino",
            "idade_atual": 35,
            "contribuicoes_em_dia_total": 1,
            "meses_a_complementar_gps_1910": 12,
        },
    },
    {
        "tool": "previdencia-mei",
        "date": "2026-10-25",
        "input": {
            "tipo_mei": "mei_caminhoneiro",
            "sexo": "masculino",
            "idade_atual": 45,
            "filiado_antes_ec103_2019": False,
            "contribuicoes_em_dia_total": 60,
            "meses_a_complementar_gps_1910": 6,
        },
    },
    {
        "tool": "previdencia-mei",
        "date": "2027-01-15",
        "input": {
            "contribuicoes_em_dia_total": 130,
            "meses_sem_contribuir_recentes": 18,
            "meses_das_atrasados_ou_perdoados_lc238": 8,
            "meses_a_complementar_gps_1910": 0,
        },
    },
    {
        "tool": "previdencia-mei",
        "date": "2027-01-15",
        "input": {
            "sexo": "feminino",
            "idade_atual": 63,
            "contribuicoes_em_dia_total": 190,
            "meses_sem_contribuir_recentes": 30,
            "possui_outra_contribuicao_inss": True,
            "salario_contribuicao_externo_mensal": "7200.00",
        },
    },
    {
        "tool": "previdencia-mei",
        "date": "2028-01-15",
        "input": {
            "tipo_mei": "mei_geral",
            "contribuicoes_em_dia_total": 0,
            "meses_sem_contribuir_recentes": 0,
            "meses_a_complementar_gps_1910": 24,
        },
    },
    # Tool 10: Reforma Tributária ME (5 cases across 2026/2027/2028)
    {
        "tool": "reforma-tributaria",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_3",
            "faturamento_mensal": "30000.00",
            "percentual_vendas_b2b": "80.00",
            "percentual_insumos_com_credito": "25.00",
        },
    },
    {
        "tool": "reforma-tributaria",
        "date": "2028-01-15",
        "input": {
            "anexo": "anexo_1",
            "faturamento_mensal": "50000.00",
            "percentual_vendas_b2b": "90.00",
            "percentual_insumos_com_credito": "70.00",
            "fase_reforma": "pleno_2033",
            "custo_contabilidade_extra_hibrido_mensal": "300.00",
        },
    },
    {
        "tool": "reforma-tributaria",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_1",
            "faturamento_mensal": "100000.00",
            "percentual_vendas_b2b": "50.00",
            "percentual_insumos_com_credito": "90.00",
            "fase_reforma": "pleno_2033",
            "custo_contabilidade_extra_hibrido_mensal": "0.00",
        },
    },
    {
        "tool": "reforma-tributaria",
        "date": "2026-10-25",
        "input": {
            "anexo": "anexo_5",
            "faturamento_mensal": "20000.00",
            "percentual_vendas_b2b": "10.00",
            "aliquota_iva_personalizada_pct": "25.00",
        },
    },
    {
        "tool": "reforma-tributaria",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_3",
            "faturamento_mensal": "350000.00",
            "rbt12_atual": "4200000.00",
            "fase_reforma": "pleno_2033",
        },
    },
    # Tool 11: Exportação de Serviços MEI & ME (5 cases across 2026/2027/2028)
    {
        "tool": "exportacao-servicos",
        "date": "2027-01-15",
        "input": {
            "porte": "me_anexo_3",
            "ocupacao_consulta": "programador",
            "moeda": "USD",
            "valor_mensal_moeda_estrangeira": "3000.00",
            "cotacao_cambio": "5.80",
            "spread_cambio_pct": "1.00",
            "iof_cambio_pct": "0.00",
        },
    },
    {
        "tool": "exportacao-servicos",
        "date": "2026-10-25",
        "input": {
            "porte": "me_anexo_3",
            "valor_mensal_moeda_estrangeira": "2000.00",
            "cotacao_cambio": "5.00",
        },
    },
    {
        "tool": "exportacao-servicos",
        "date": "2026-10-25",
        "input": {
            "porte": "mei",
            "ocupacao_consulta": "programador",
            "moeda": "USD",
            "valor_mensal_moeda_estrangeira": "2000.00",
            "cotacao_cambio": "5.00",
            "iof_cambio_pct": "0.38",
        },
    },
    {
        "tool": "exportacao-servicos",
        "date": "2027-01-15",
        "input": {
            "porte": "me_anexo_5",
            "moeda": "GBP",
            "valor_mensal_moeda_estrangeira": "4000.00",
            "cotacao_cambio": "7.20",
            "tarifa_fixa_remessa_brl": "50.00",
            "resultado_verificado_no_exterior": False,
        },
    },
    {
        "tool": "exportacao-servicos",
        "date": "2028-01-15",
        "input": {
            "porte": "me_anexo_3",
            "moeda": "EUR",
            "valor_mensal_moeda_estrangeira": "70000.00",
            "cotacao_cambio": "6.20",
            "pro_labore_mensal": "10000.00",
        },
    },
    # Tool 12: Conflitos do MEI (5 cases across 2026/2027/2028)
    {
        "tool": "conflitos-mei",
        "date": "2027-01-15",
        "input": {
            "possui_emprego_clt": True,
            "salario_bruto_clt_mensal": "7500.00",
            "demitido_sem_justa_causa_ou_pedindo_seguro": True,
            "mei_teve_faturamento_recente": False,
        },
    },
    {
        "tool": "conflitos-mei",
        "date": "2026-10-25",
        "input": {
            "socio_titular_outra_empresa": True,
            "possui_filial": True,
            "servidor_publico_federal": True,
        },
    },
    {
        "tool": "conflitos-mei",
        "date": "2027-01-15",
        "input": {
            "recebe_bolsa_familia": True,
            "pessoas_na_familia": 3,
            "lucro_mensal_mei_estimado": "1500.00",
        },
    },
    {
        "tool": "conflitos-mei",
        "date": "2027-01-15",
        "input": {
            "recebe_bolsa_familia": True,
            "pessoas_na_familia": 3,
            "lucro_mensal_mei_estimado": "2400.00",
            "servidor_estadual_ou_municipal": True,
            "demitido_sem_justa_causa_ou_pedindo_seguro": True,
            "mei_teve_faturamento_recente": True,
        },
    },
    {
        "tool": "conflitos-mei",
        "date": "2028-01-15",
        "input": {
            "possui_emprego_clt": True,
            "salario_bruto_clt_mensal": "3000.00",
            "tipo_mei": "mei_caminhoneiro",
            "recebe_beneficio_inss_incapacidade_ou_bpc": True,
        },
    },
    # Tool 13: Crédito Oficial MEI/ME (5 cases covering ProCred, Pronampe, SAC, Price, carência)
    {
        "tool": "credito-mei",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "faturamento_anual_declarado": "80000.00",
            "valor_desejado": "45000.00",
            "prazo_meses": 36,
            "carencia_meses": 3,
            "sistema": "price",
            "lideranca_feminina_ou_selo_mulher": True,
        },
    },
    {
        "tool": "credito-mei",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "faturamento_anual_declarado": "80000.00",
            "valor_desejado": "20000.00",
            "prazo_meses": 24,
            "carencia_meses": 0,
            "sistema": "sac",
        },
    },
    {
        "tool": "credito-mei",
        "date": "2027-01-15",
        "input": {
            "porte": "me_geral",
            "faturamento_anual_declarado": "800000.00",
            "valor_desejado": "250000.00",
            "prazo_meses": 48,
            "carencia_meses": 6,
            "saldo_devedor_pronampe_ativo": "40000.00",
        },
    },
    {
        "tool": "credito-mei",
        "date": "2026-10-25",
        "input": {
            "porte": "me_ate_360k",
            "faturamento_anual_declarado": "300000.00",
            "valor_desejado": "100000.00",
            "prazo_meses": 60,
            "carencia_meses": 12,
            "sistema": "price",
            "taxa_selic_anual_pct": "12.50",
            "taxa_mercado_mensal_pct": "2.80",
            "pedido_taxa_antecipada_intermediario": True,
        },
    },
    {
        "tool": "credito-mei",
        "date": "2028-01-15",
        "input": {
            "porte": "me_geral",
            "faturamento_anual_declarado": "500000.00",
            "valor_desejado": "100000.00",
            "prazo_meses": 36,
            "carencia_meses": 0,
            "sistema": "sac",
            "saldo_devedor_pronampe_ativo": "150000.00",
        },
    },
    # Tool 15: Guia Oficial .gov.br Anti-Golpe (4 cases covering all operations & flags)
    {
        "tool": "guia-mei",
        "date": "2027-01-15",
        "input": {
            "operacao": "abrir_mei",
            "possui_dividas_das": True,
            "recebeu_cobranca_taxa_abertura_ou_baixa": False,
            "valor_taxa_cobrada_brl": "0.00",
        },
    },
    {
        "tool": "guia-mei",
        "date": "2027-01-15",
        "input": {
            "operacao": "alterar_mei",
            "possui_inscricao_municipal_ou_estadual": True,
            "possui_dividas_das": True,
            "recebeu_cobranca_taxa_abertura_ou_baixa": True,
            "valor_taxa_cobrada_brl": "0.00",
        },
    },
    {
        "tool": "guia-mei",
        "date": "2027-01-15",
        "input": {
            "operacao": "migrar_mei_para_me",
            "possui_empregado": True,
            "possui_dividas_das": True,
        },
    },
    {
        "tool": "guia-mei",
        "date": "2027-01-15",
        "input": {
            "operacao": "baixar_mei",
            "possui_empregado": True,
            "possui_dividas_das": True,
            "possui_inscricao_municipal_ou_estadual": True,
            "recebeu_cobranca_taxa_abertura_ou_baixa": True,
            "valor_taxa_cobrada_brl": "380.00",
        },
    },
    # Tool 16: Segregação PGDAS-D (6 cases covering Anexos I-V, sublimite 6a faixa)
    {
        "tool": "segregacao-pgdas",
        "date": "2026-10-25",
        "input": {
            "anexo": "anexo_1",
            "receita_tributacao_normal_mensal": "10000.00",
            "receita_monofasico_pis_cofins_mensal": "4000.00",
            "receita_icms_st_mensal": "7000.00",
            "receita_monofasico_e_icms_st_mensal": "8000.00",
            "meses_retroativos_recuperacao": 60,
            "taxa_honorarios_recuperacao_pct": "20.00",
        },
    },
    {
        "tool": "segregacao-pgdas",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_2",
            "rbt12_atual": "480000.00",
            "receita_tributacao_normal_mensal": "20000.00",
            "receita_monofasico_pis_cofins_mensal": "15000.00",
            "receita_icms_st_mensal": "5000.00",
            "meses_retroativos_recuperacao": 36,
            "taxa_honorarios_recuperacao_pct": "15.00",
        },
    },
    {
        "tool": "segregacao-pgdas",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_3",
            "receita_tributacao_normal_mensal": "8000.00",
            "receita_iss_retido_mensal": "12000.00",
            "meses_retroativos_recuperacao": 60,
        },
    },
    {
        "tool": "segregacao-pgdas",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_4",
            "rbt12_atual": "300000.00",
            "receita_tributacao_normal_mensal": "10000.00",
            "receita_iss_retido_mensal": "15000.00",
        },
    },
    {
        "tool": "segregacao-pgdas",
        "date": "2028-01-15",
        "input": {
            "anexo": "anexo_1",
            "rbt12_atual": "4000000.00",
            "receita_monofasico_pis_cofins_mensal": "100000.00",
            "receita_icms_st_mensal": "100000.00",
        },
    },
    {
        "tool": "segregacao-pgdas",
        "date": "2027-01-15",
        "input": {
            "anexo": "anexo_1",
            "receita_iss_retido_mensal": "10000.00",
        },
    },
    # Tool 17: Simples Nacional (Anexo IV) vs Lucro Presumido (6 cases)
    {
        "tool": "simples-vs-presumido",
        "date": "2026-10-25",
        "input": {
            "atividade": "servicos_anexo_4",
            "faturamento_mensal": "30000.00",
            "folha_mensal_empregados": "6000.00",
            "pro_labore_mensal": "3000.00",
            "aliquota_iss_municipal_pct": "5.00",
            "aliquota_rat_pct": "2.00",
        },
    },
    {
        "tool": "simples-vs-presumido",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_5_fator_r",
            "faturamento_mensal": "80000.00",
            "folha_mensal_empregados": "0.00",
            "pro_labore_mensal": "3000.00",
            "aliquota_iss_municipal_pct": "2.50",
        },
    },
    {
        "tool": "simples-vs-presumido",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_5_fator_r",
            "faturamento_mensal": "80000.00",
            "folha_mensal_empregados": "10000.00",
            "pro_labore_mensal": "13000.00",
            "aliquota_iss_municipal_pct": "5.00",
        },
    },
    {
        "tool": "simples-vs-presumido",
        "date": "2027-01-15",
        "input": {
            "atividade": "comercio",
            "faturamento_mensal": "150000.00",
            "rbt12_atual": "4000000.00",
            "folha_mensal_empregados": "18000.00",
            "pro_labore_mensal": "4000.00",
            "aliquota_icms_efetiva_pct": "4.00",
        },
    },
    {
        "tool": "simples-vs-presumido",
        "date": "2027-01-15",
        "input": {
            "atividade": "transporte_passageiros",
            "faturamento_mensal": "25000.00",
            "folha_mensal_empregados": "2000.00",
            "pro_labore_mensal": "2000.00",
        },
    },
    {
        "tool": "simples-vs-presumido",
        "date": "2028-01-15",
        "input": {
            "atividade": "servicos_anexo_3",
            "faturamento_mensal": "450000.00",
            "rbt12_atual": "5400000.00",
            "folha_mensal_empregados": "30000.00",
            "pro_labore_mensal": "10000.00",
        },
    },
    # Nanoempreendedor LC 214/2025 x MEI x ME (Tool 18)
    {
        "tool": "nanoempreendedor",
        "date": "2026-10-25",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "40500.00",
            "despesas_comprovadas_anuais": "0.00",
        },
    },
    {
        "tool": "nanoempreendedor",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "54999.99",
            "despesas_comprovadas_anuais": "5000.00",
        },
    },
    {
        "tool": "nanoempreendedor",
        "date": "2027-01-15",
        "input": {
            "atividade": "motorista_entregador_app",
            "receita_bruta_anual": "120000.00",
            "despesas_comprovadas_anuais": "36000.00",
        },
    },
    {
        "tool": "nanoempreendedor",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "42000.00",
            "despesas_comprovadas_anuais": "0.00",
            "precisa_emitir_nf_pj_b2b": True,
            "plano_inss_autonomo": "nenhum",
        },
    },
    {
        "tool": "nanoempreendedor",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos",
            "receita_bruta_anual": "90000.00",
            "despesas_comprovadas_anuais": "10000.00",
            "profissao_regulamentada_ou_socio_pj": True,
            "anexo_me": "anexo_4",
        },
    },
    {
        "tool": "nanoempreendedor",
        "date": "2028-01-15",
        "input": {
            "atividade": "comercio",
            "receita_bruta_anual": "65000.00",
            "despesas_comprovadas_anuais": "15000.00",
            "plano_inss_autonomo": "normal_20",
            "anexo_me": "anexo_1",
            "dependentes_irpf": 2,
        },
    },
    # Retirada de Socios ME & EI/SLU/LTDA (Tool 19)
    {
        "tool": "retirada-socios-me",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_3",
            "faturamento_mensal": "55000.00",
            "despesas_operacionais_mensais": "5000.00",
            "quantidade_socios": 1,
            "periodicidade_distribuicao": "anual_unica",
            "outras_rendas_pf_anuais_socio_principal": "100000.00",
        },
    },
    {
        "tool": "retirada-socios-me",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_5_fator_r",
            "faturamento_mensal": "40000.00",
            "despesas_operacionais_mensais": "4000.00",
            "quantidade_socios": 2,
            "participacao_socio_principal_pct": "70.00",
        },
    },
    {
        "tool": "retirada-socios-me",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_3",
            "faturamento_mensal": "45000.00",
            "despesas_operacionais_mensais": "3000.00",
            "quantidade_socios": 1,
            "possui_escrituracao_contabil": False,
            "migrando_do_mei": True,
        },
    },
    {
        "tool": "retirada-socios-me",
        "date": "2027-01-15",
        "input": {
            "atividade": "servicos_anexo_4",
            "faturamento_mensal": "30000.00",
            "despesas_operacionais_mensais": "5000.00",
            "pro_labore_total_mensal": "1000.00",
            "quantidade_socios": 1,
        },
    },
    {
        "tool": "retirada-socios-me",
        "date": "2026-10-25",
        "input": {
            "atividade": "comercio",
            "faturamento_mensal": "60000.00",
            "despesas_operacionais_mensais": "20000.00",
            "quantidade_socios": 3,
            "periodicidade_distribuicao": "trimestral",
        },
    },
    {
        "tool": "retirada-socios-me",
        "date": "2028-01-15",
        "input": {
            "atividade": "transporte_passageiros",
            "faturamento_mensal": "90000.00",
            "rbt12_atual": "1200000.00",
            "despesas_operacionais_mensais": "15000.00",
            "folha_mensal_empregados": "8000.00",
            "quantidade_socios": 2,
            "periodicidade_distribuicao": "semestral",
            "dependentes_socio_principal": 2,
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "valor_principal_das": "2000.00",
            "dias_atraso": 30,
            "inscrito_divida_ativa_pgfn": False,
            "faturamento_mensal_atual": "4000.00",
            "atividade_empresa": "servicos_anexo_3",
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2027-01-15",
        "input": {
            "porte": "me",
            "valor_principal_das": "18000.00",
            "dias_atraso": 180,
            "inscrito_divida_ativa_pgfn": True,
            "capacidade_pagamento_pgfn": "c_baixa",
            "recebeu_termo_exclusao": True,
            "faturamento_mensal_atual": "25000.00",
            "atividade_empresa": "servicos_anexo_3",
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2027-01-15",
        "input": {
            "porte": "me",
            "valor_principal_das": "250000.00",
            "dias_atraso": 360,
            "selic_anual_pct": "12.50",
            "inscrito_divida_ativa_pgfn": True,
            "capacidade_pagamento_pgfn": "a_alta",
            "faturamento_mensal_atual": "80000.00",
            "atividade_empresa": "servicos_anexo_5_fator_r",
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "valor_principal_das": "30000.00",
            "dias_atraso": 90,
            "inscrito_divida_ativa_pgfn": True,
            "capacidade_pagamento_pgfn": "d_irrecuperavel",
            "faturamento_mensal_atual": "40000.00",
            "atividade_empresa": "comercio",
            "aliquota_iss_ou_icms_pct": "18.00",
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2026-10-25",
        "input": {
            "porte": "me",
            "valor_principal_das": "10000.00",
            "dias_atraso": 45,
            "inscrito_divida_ativa_pgfn": False,
            "faturamento_mensal_atual": "0.00",
        },
    },
    {
        "tool": "parcelamento-dividas",
        "date": "2028-01-15",
        "input": {
            "porte": "me",
            "valor_principal_das": "50000.00",
            "dias_atraso": 210,
            "inscrito_divida_ativa_pgfn": True,
            "capacidade_pagamento_pgfn": "b_media",
            "atividade_empresa": "servicos_anexo_4",
            "folha_mensal_total": "6000.00",
            "faturamento_mensal_atual": "35000.00",
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "preco_venda_unitario": "100.00",
            "custo_mercadoria_nf_unitario": "50.00",
            "frete_compra_unitario": "4.00",
            "uf_origem": "SP",
            "uf_destino": "BA",
            "base_difal_tipo": "base_simples",
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2027-01-15",
        "input": {
            "porte": "me",
            "preco_venda_unitario": "149.90",
            "custo_mercadoria_nf_unitario": "60.00",
            "frete_compra_unitario": "5.00",
            "uf_origem": "SP",
            "uf_destino": "RJ",
            "mercadoria_importada_4pct": True,
            "base_difal_tipo": "base_dupla",
            "incluir_fecp_destino": True,
            "aliquota_das_me_pct": "7.30",
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "preco_venda_unitario": "40.00",
            "custo_mercadoria_nf_unitario": "33.00",
            "custo_embalagem_envio_unitario": "3.00",
            "uf_origem": "SP",
            "uf_destino": "SP",
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2027-01-15",
        "input": {
            "porte": "mei",
            "preco_venda_unitario": "120.00",
            "custo_mercadoria_nf_unitario": "45.00",
            "uf_origem": "SC",
            "uf_destino": "PE",
            "canais": [
                {
                    "codigo": "personalizado",
                    "rotulo": "Loja Propria Pix + Cupom",
                    "comissao_pct": "1.99",
                    "taxa_fixa_por_item": "1.50",
                    "frete_subsidiado_unitario": "5.00",
                    "cupom_desconto_pct": "5.00",
                    "taxa_antecipacao_pct": "2.10",
                }
            ],
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2026-10-25",
        "input": {
            "porte": "mei",
            "preco_venda_unitario": "200.00",
            "custo_mercadoria_nf_unitario": "90.00",
            "volume_mensal_estimado": 40,
            "uf_origem": "SP",
            "uf_destino": "MG",
        },
    },
    {
        "tool": "unit-economics-difal",
        "date": "2028-01-15",
        "input": {
            "porte": "me",
            "preco_venda_unitario": "100.00",
            "custo_mercadoria_nf_unitario": "40.00",
            "uf_origem": "SP",
            "uf_destino": "MA",
            "aplicar_difal_no_cmv": False,
            "margem_alvo_pct": "65.00",
            "aliquota_das_me_pct": "10.00",
        },
    },
    # Tool 22: Rescisao TRCT, Ferias, 13o & Custo de Equipe MEI/ME (6 cases across 2026/2027/2028)
    {
        "tool": "rescisao-equipe",
        "date": "2027-01-15",
        "input": {
            "regime_empregador": "me_anexo_1_2_3_5",
            "salario_mensal_empregado": "2200.00",
            "quantidade_empregados_equipe": 2,
            "tipo_desligamento": "sem_justa_causa",
            "meses_trabalhados_total": 14,
            "dias_trabalhados_no_mes_rescisao": 15,
            "meses_13_proporcional_ano": 6,
            "meses_ferias_proporcionais": 6,
            "aviso_previo_indenizado": True,
        },
    },
    {
        "tool": "rescisao-equipe",
        "date": "2027-01-15",
        "input": {
            "regime_empregador": "me_anexo_1_2_3_5",
            "salario_mensal_empregado": "2200.00",
            "quantidade_empregados_equipe": 2,
            "faturamento_mensal_empresa": "25000.00",
            "pro_labore_mensal_socios": "3000.00",
            "atividade_sujeita_fator_r": True,
            "tipo_desligamento": "acordo_484a",
            "meses_trabalhados_total": 26,
            "dias_trabalhados_no_mes_rescisao": 20,
            "meses_13_proporcional_ano": 8,
            "meses_ferias_proporcionais": 7,
            "aviso_previo_indenizado": True,
        },
    },
    {
        "tool": "rescisao-equipe",
        "date": "2027-01-15",
        "input": {
            "regime_empregador": "me_anexo_4",
            "salario_mensal_empregado": "3000.00",
            "quantidade_empregados_equipe": 3,
            "aliquota_rat_anexo4_pct": "3.00",
            "faturamento_mensal_empresa": "45000.00",
            "tipo_desligamento": "sem_justa_causa",
            "meses_trabalhados_total": 36,
            "dias_abono_pecuniario_ferias": 10,
            "fracionamento_ferias_periodos": 3,
        },
    },
    {
        "tool": "rescisao-equipe",
        "date": "2026-10-25",
        "input": {
            "regime_empregador": "mei",
            "salario_mensal_empregado": "1743.00",
            "quantidade_empregados_equipe": 1,
            "tipo_desligamento": "pedido_demissao",
            "meses_trabalhados_total": 18,
            "dias_trabalhados_no_mes_rescisao": 12,
            "meses_13_proporcional_ano": 10,
            "meses_ferias_proporcionais": 5,
            "possui_ferias_vencidas": True,
            "aviso_previo_indenizado": False,
            "saldo_fgts_informado": "4500.00",
        },
    },
    {
        "tool": "rescisao-equipe",
        "date": "2028-01-15",
        "input": {
            "regime_empregador": "me_anexo_1_2_3_5",
            "salario_mensal_empregado": "2500.00",
            "quantidade_empregados_equipe": 2,
            "tipo_desligamento": "rescisao_antecipada_experiencia_empregador",
            "meses_trabalhados_total": 2,
            "dias_trabalhados_no_mes_rescisao": 15,
            "meses_13_proporcional_ano": 2,
            "meses_ferias_proporcionais": 2,
            "dias_restantes_experiencia": 44,
        },
    },
    {
        "tool": "rescisao-equipe",
        "date": "2028-01-15",
        "input": {
            "regime_empregador": "mei",
            "salario_mensal_empregado": "1900.00",
            "quantidade_empregados_equipe": 1,
            "tipo_desligamento": "termino_experiencia",
            "meses_trabalhados_total": 3,
            "dias_trabalhados_no_mes_rescisao": 30,
            "meses_13_proporcional_ano": 3,
            "meses_ferias_proporcionais": 3,
        },
    },
    # Tool 23: Calendario Fiscal & Trabalhista Personalizado (.ics) (6 cases across 2026/2027/2028)
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2027,
            "possui_empregado": False,
            "atividade_comercio_icms": False,
            "atividade_servicos_iss": True,
            "possui_perdao_lc238": True,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_caminhoneiro",
            "ano_calendario": 2027,
            "possui_empregado": True,
            "atividade_comercio_icms": True,
            "atividade_servicos_iss": True,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "me_simples",
            "ano_calendario": 2027,
            "possui_empregado": True,
            "atividade_comercio_icms": True,
            "atividade_servicos_iss": True,
            "optante_hibrido_ibs_cbs": True,
            "vende_para_governo": True,
            "sujeito_fator_r": True,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2026-10-25",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2026,
            "possui_perdao_lc238": True,
            "sujeito_fator_r": True,
            "dias_antecedencia_alerta": 5,
            "incluir_alerta_vespera": False,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2028-01-15",
        "input": {
            "porte_perfil": "me_simples",
            "ano_calendario": 2028,
            "possui_empregado": True,
            "optante_hibrido_ibs_cbs": True,
            "possui_perdao_lc238": True,
            "dias_antecedencia_alerta": 7,
            "incluir_alerta_vespera": True,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2028-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2028,
            "atividade_comercio_icms": True,
            "atividade_servicos_iss": False,
            "dias_antecedencia_alerta": 0,
            "incluir_alerta_vespera": False,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2027,
            "atividade_servicos_iss": True,
            "estrategia_nf_pf_2027": "consolidada_mensal",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2027,
            "atividade_comercio_icms": True,
            "atividade_servicos_iss": True,
            "estrategia_nf_pf_2027": "consolidada_mensal",
            "dia_fechamento_nf_consolidada": 28,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2027,
            "atividade_comercio_icms": True,
            "estrategia_nf_pf_2027": "dasn_anual",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2028-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2028,
            "estrategia_nf_pf_2027": "dasn_anual",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2027,
            "estrategia_nf_pf_2027": "individual_por_operacao",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "me_simples",
            "ano_calendario": 2027,
            "estrategia_nf_pf_2027": "consolidada_mensal",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2028-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2028,
            "estrategia_nf_pf_2027": "consolidada_mensal",
            "dia_fechamento_nf_consolidada": 1,
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2028-01-15",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2028,
            "estrategia_nf_pf_2027": "consolidada_mensal",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2026-10-25",
        "input": {
            "porte_perfil": "mei_geral",
            "ano_calendario": 2026,
            "estrategia_nf_pf_2027": "consolidada_mensal",
        },
    },
    {
        "tool": "calendario-obrigacoes",
        "date": "2027-01-15",
        "input": {
            "porte_perfil": "mei_caminhoneiro",
            "ano_calendario": 2027,
            "possui_empregado": True,
            "atividade_comercio_icms": True,
            "atividade_servicos_iss": False,
            "estrategia_nf_pf_2027": "consolidada_mensal",
        },
    },
    # Tool 24: Capital de Giro & Split Payment LC 214/2025 (6 cases across 2026/2027/2028)
    {
        "tool": "capital-de-giro-split",
        "date": "2027-01-15",
        "input": {
            "regime_tributario": "me_simples_hibrido",
            "fase_reforma": "vigente_2027_2028",
            "faturamento_mensal": "40000.00",
            "margem_bruta_pct": "45.00",
            "despesas_fixas_mensais": "8000.00",
            "aliquota_das_atual_pct": "6.00",
            "pct_vendas_pix_avista": "40.00",
            "pct_vendas_cartao_parcelado": "35.00",
            "pct_vendas_boleto_prazo": "25.00",
            "pme_dias": 30,
            "pmr_dias": 35,
            "pmp_dias": 25,
            "pct_insumos_com_credito": "70.00",
            "prazo_compensacao_credito_dias": 15,
            "caixa_atual_disponivel": "15000.00",
        },
    },
    {
        "tool": "capital-de-giro-split",
        "date": "2027-01-15",
        "input": {
            "regime_tributario": "me_simples_hibrido",
            "fase_reforma": "pleno_2033",
            "faturamento_mensal": "55333.33",
            "margem_bruta_pct": "38.50",
            "despesas_fixas_mensais": "11000.00",
            "aliquota_das_atual_pct": "8.25",
            "pct_vendas_pix_avista": "50.00",
            "pct_vendas_cartao_parcelado": "20.00",
            "pct_vendas_boleto_prazo": "10.00",
            "pme_dias": 25,
            "pmr_dias": 5,
            "pmp_dias": 10,
            "pct_insumos_com_credito": "65.00",
            "prazo_compensacao_credito_dias": 20,
            "caixa_atual_disponivel": "4000.00",
        },
    },
    {
        "tool": "capital-de-giro-split",
        "date": "2028-01-15",
        "input": {
            "regime_tributario": "me_simples_hibrido",
            "fase_reforma": "vigente_2027_2028",
            "faturamento_mensal": "62000.00",
            "margem_bruta_pct": "52.00",
            "despesas_fixas_mensais": "9000.00",
            "aliquota_das_atual_pct": "7.50",
            "pct_vendas_pix_avista": "30.00",
            "pct_vendas_cartao_parcelado": "40.00",
            "pct_vendas_boleto_prazo": "30.00",
            "pme_dias": 5,
            "pmr_dias": 45,
            "pmp_dias": 30,
            "pct_insumos_com_credito": "80.00",
            "prazo_compensacao_credito_dias": 10,
            "caixa_atual_disponivel": "60000.00",
            "aliquota_iva_personalizada_pct": "12.50",
        },
    },
    {
        "tool": "capital-de-giro-split",
        "date": "2027-01-15",
        "input": {
            "regime_tributario": "me_simples_unificado",
            "fase_reforma": "vigente_2027_2028",
            "faturamento_mensal": "25000.00",
            "margem_bruta_pct": "15.00",
            "despesas_fixas_mensais": "12000.00",
            "aliquota_das_atual_pct": "6.00",
            "pct_vendas_pix_avista": "40.00",
            "pct_vendas_cartao_parcelado": "35.00",
            "pct_vendas_boleto_prazo": "25.00",
            "pme_dias": 15,
            "pmr_dias": 20,
            "pmp_dias": 20,
            "pct_insumos_com_credito": "50.00",
            "prazo_compensacao_credito_dias": 15,
            "caixa_atual_disponivel": "2000.00",
        },
    },
    {
        "tool": "capital-de-giro-split",
        "date": "2026-10-25",
        "input": {
            "regime_tributario": "mei_das_fixo",
            "fase_reforma": "vigente_2027_2028",
            "faturamento_mensal": "6500.00",
            "margem_bruta_pct": "35.00",
            "despesas_fixas_mensais": "1200.00",
            "pme_dias": 20,
            "pmr_dias": 15,
            "pmp_dias": 10,
            "caixa_atual_disponivel": "8000.00",
        },
    },
    {
        "tool": "capital-de-giro-split",
        "date": "2028-01-15",
        "input": {
            "regime_tributario": "mei_das_fixo",
            "fase_reforma": "pleno_2033",
            "faturamento_mensal": "9500.00",
            "margem_bruta_pct": "65.00",
            "despesas_fixas_mensais": "1500.00",
            "pct_vendas_pix_avista": "0.00",
            "pct_vendas_cartao_parcelado": "0.00",
            "pct_vendas_boleto_prazo": "0.00",
            "pme_dias": 0,
            "pmr_dias": 10,
            "pmp_dias": 25,
            "caixa_atual_disponivel": "5000.00",
        },
    },
    # Tool 25: Validador Offline de XML (6 cases across 2026/2027/2028)
    {
        "tool": "validador-xml",
        "date": "2026-10-25",
        "input": {
            "tipo_documento": "nfe",
            "regime_emitente": "mei_das_fixo",
            "tipo_destinatario": "pj_b2b",
            "ano_competencia": 2026,
            "crt_informado": 1,
            "itens": [
                {
                    "numero_item": 1,
                    "ncm": "22021000",
                    "cfop": "5405",
                    "csosn": "102",
                    "cst_pis_cofins": "49",
                    "valor_item": "1800.00",
                    "possui_icms_st": True,
                }
            ],
        },
    },
    {
        "tool": "validador-xml",
        "date": "2027-01-15",
        "input": {
            "tipo_documento": "nfe",
            "regime_emitente": "me_simples_unificado",
            "tipo_destinatario": "pj_b2b",
            "ano_competencia": 2027,
            "crt_informado": 1,
            "valor_total_documento": "4000.00",
            "possui_bloco_ibs_cbs": True,
            "itens": [
                {
                    "numero_item": 1,
                    "ncm": "22021000",
                    "cfop": "5102",
                    "csosn": "102",
                    "cst_pis_cofins": "01",
                    "valor_item": "2500.00",
                },
                {
                    "numero_item": 2,
                    "ncm": "87089990",
                    "cfop": "5405",
                    "csosn": "500",
                    "cst_pis_cofins": "04",
                    "valor_item": "1500.00",
                    "possui_icms_st": True,
                },
            ],
        },
    },
    {
        "tool": "validador-xml",
        "date": "2027-01-15",
        "input": {
            "tipo_documento": "nfce",
            "regime_emitente": "mei_das_fixo",
            "tipo_destinatario": "pf_consumidor",
            "ano_competencia": 2027,
            "crt_informado": 4,
            "itens": [
                {
                    "numero_item": 1,
                    "ncm": "61091000",
                    "cfop": "6102",
                    "csosn": "101",
                    "cst_pis_cofins": "49",
                    "valor_item": "500.00",
                }
            ],
        },
    },
    {
        "tool": "validador-xml",
        "date": "2027-01-15",
        "input": {
            "tipo_documento": "nfse_nacional",
            "regime_emitente": "mei_das_fixo",
            "tipo_destinatario": "pj_b2b",
            "ano_competencia": 2027,
            "crt_informado": None,
            "op_simp_nac": 2,
            "valor_total_documento": "3200.00",
            "c_trib_nac": "010701",
            "nbs": "115022000",
            "iss_retido": True,
            "possui_bloco_ibs_cbs": True,
            "cst_ibs_cbs": "000",
            "cclass_trib": "000001",
            "itens": [],
        },
    },
    {
        "tool": "validador-xml",
        "date": "2028-01-15",
        "input": {
            "tipo_documento": "nfse_nacional",
            "regime_emitente": "me_simples_hibrido",
            "tipo_destinatario": "pj_b2b",
            "ano_competencia": 2028,
            "crt_informado": None,
            "op_simp_nac": 3,
            "valor_total_documento": "12500.00",
            "c_trib_nac": "010701",
            "nbs": "115022000",
            "iss_retido": True,
            "possui_bloco_ibs_cbs": True,
            "cst_ibs_cbs": "000",
            "cclass_trib": "000001",
            "itens": [],
        },
    },
    {
        "tool": "validador-xml",
        "date": "2028-01-15",
        "input": {
            "tipo_documento": "nfe",
            "regime_emitente": "regime_normal",
            "tipo_destinatario": "pj_b2b",
            "ano_competencia": 2028,
            "crt_informado": 1,
            "possui_bloco_ibs_cbs": False,
            "itens": [
                {
                    "numero_item": 1,
                    "ncm": "61091000",
                    "cfop": "5102",
                    "csosn": "102",
                    "cst_icms": None,
                    "cst_pis_cofins": "01",
                    "valor_item": "8000.00",
                }
            ],
        },
    },
    # Tool 26: Raio-X Completo MEI/ME (12 cases covering 2026/2027/2028, MEI & ME)
    {
        "tool": "raio-x",
        "date": "2026-10-25",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "servicos_anexo_3",
            "consulta_cnae_ou_ocupacao": "eletricista",
            "faturamento_12m": "60000.00",
            "despesas_operacionais_anuais": "8000.00",
            "contribuicoes_inss_em_dia_total": 36,
        },
    },
    {
        "tool": "raio-x",
        "date": "2026-10-25",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "comercio",
            "consulta_cnae_ou_ocupacao": "eletricista",
            "faturamento_12m": "138000.00",
            "compras_mercadorias_ano": "116000.00",
            "despesas_operacionais_anuais": "10000.00",
            "possui_escrituracao_contabil": False,
            "possui_emprego_clt": True,
            "salario_bruto_clt_mensal": "4000.00",
            "demitido_sem_justa_causa_ou_pedindo_seguro": True,
            "contribuicoes_inss_em_dia_total": 6,
            "meses_sem_contribuir_recentes": 14,
            "valor_divida_das_atraso": "4500.00",
            "meses_das_atrasados_ou_perdoados_lc238": 10,
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_caminhoneiro",
            "atividade_principal": "transporte_cargas",
            "consulta_cnae_ou_ocupacao": "4930-2/02",
            "faturamento_12m": "210000.00",
            "compras_mercadorias_ano": "30000.00",
            "despesas_operacionais_anuais": "65000.00",
            "vende_para_governo": True,
            "contribuicoes_inss_em_dia_total": 24,
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "me_simples",
            "atividade_principal": "servicos_anexo_5_fator_r",
            "faturamento_12m": "360000.00",
            "despesas_operacionais_anuais": "90000.00",
            "pro_labore_mensal": "1621.00",
            "folha_empregados_mensal": "3000.00",
            "quantidade_empregados": 1,
            "pct_vendas_b2b": "85.00",
            "pct_receita_st_monofasico_ou_iss_retido": "35.00",
            "exporta_servicos": True,
            "vende_para_governo": True,
        },
    },
    {
        "tool": "raio-x",
        "date": "2028-01-15",
        "input": {
            "enquadramento": "me_simples",
            "atividade_principal": "servicos_anexo_4",
            "faturamento_12m": "480000.00",
            "despesas_operacionais_anuais": "80000.00",
            "quantidade_empregados": 3,
            "folha_empregados_mensal": "7500.00",
            "pro_labore_mensal": "5000.00",
            "pct_vendas_b2b": "90.00",
            "recebeu_termo_exclusao": True,
            "valor_divida_das_atraso": "24000.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "servicos_anexo_3",
            "consulta_cnae_ou_ocupacao": "programador",
            "faturamento_12m": "95000.00",
            "quantidade_empregados": 2,
            "folha_empregados_mensal": "3400.00",
            "recebe_bolsa_familia": True,
            "socio_outra_empresa_ou_servidor_federal": False,
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "servicos_anexo_3",
            "faturamento_12m": "60000.00",
            "pct_vendas_b2b": "0.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "comercio",
            "faturamento_12m": "60000.00",
            "pct_vendas_b2b": "50.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "servicos_anexo_3",
            "faturamento_12m": "60000.00",
            "pct_vendas_b2b": "100.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_caminhoneiro",
            "atividade_principal": "transporte_cargas",
            "faturamento_12m": "120000.00",
            "pct_vendas_b2b": "40.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2026-10-25",
        "input": {
            "enquadramento": "mei_geral",
            "atividade_principal": "comercio",
            "faturamento_12m": "60000.00",
            "pct_vendas_b2b": "0.00",
        },
    },
    {
        "tool": "raio-x",
        "date": "2027-01-15",
        "input": {
            "enquadramento": "mei_caminhoneiro",
            "atividade_principal": "transporte_passageiros",
            "faturamento_12m": "120000.00",
            "pct_vendas_b2b": "20.00",
        },
    },
]


def _run_python_case(case: dict[str, Any]) -> dict[str, Any]:
    ref = date.fromisoformat(case["date"])
    tool = case["tool"]
    inp = case["input"]
    if tool == "cnae":
        return run_cnae_mei(CnaeLookupInput.model_validate(inp), reference_date=ref).model_dump(
            mode="json"
        )
    if tool == "desenquadramento":
        return run_desenquadramento_mei(
            DesenquadramentoInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "perdao":
        return run_perdao_dividas_mei(
            PerdaoDividasInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "funcionario":
        return run_funcionario_mei(
            FuncionarioMeiInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "preco-nfse":
        return run_preco_nfse_mei(
            PrecoNfseInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "compras-publicas":
        return run_compras_publicas_mei(
            ComprasPublicasInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "irpf-mei":
        return run_irpf_mei(IrpfMeiInput.model_validate(inp), reference_date=ref).model_dump(
            mode="json"
        )
    if tool == "fator-r":
        return run_fator_r_me(FatorRInput.model_validate(inp), reference_date=ref).model_dump(
            mode="json"
        )
    if tool == "previdencia-mei":
        return run_previdencia_mei(
            PrevidenciaMeiInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "reforma-tributaria":
        return run_reforma_tributaria_me(
            ReformaTributariaMeInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "exportacao-servicos":
        return run_exportacao_servicos(
            ExportacaoServicosInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "conflitos-mei":
        return run_conflitos_mei(
            ConflitosMeiInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "credito-mei":
        return run_credito_oficial_mei(
            CreditoOficialInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "guia-mei":
        return run_guia_operacao_mei(
            GuiaOperacaoMeiInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "segregacao-pgdas":
        return run_segregacao_pgdas(
            SegregacaoPgdasInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "simples-vs-presumido":
        return run_simples_vs_presumido(
            SimplesVsPresumidoInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "nanoempreendedor":
        return run_nanoempreendedor_mei_me(
            NanoempreendedorInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "retirada-socios-me":
        return run_retirada_socios_me(
            RetiradaSociosMeInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "parcelamento-dividas":
        return run_parcelamento_dividas(
            ParcelamentoDividasInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "unit-economics-difal":
        return run_unit_economics_difal(
            UnitEconomicsDifalInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "rescisao-equipe":
        return run_rescisao_equipe(
            RescisaoEquipeInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "calendario-obrigacoes":
        return run_calendario_obrigacoes(
            CalendarioObrigacoesInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "capital-de-giro-split":
        return run_capital_giro_split(
            CapitalGiroSplitInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "validador-xml":
        return run_validador_xml(
            ValidadorXmlInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "raio-x":
        return run_raio_x(RaioXInput.model_validate(inp), reference_date=ref).model_dump(
            mode="json"
        )
    if tool == "importacao-produtos":
        return run_importacao_produtos(
            ImportacaoProdutosInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    if tool == "exportacao-produtos":
        return run_exportacao_produtos(
            ExportacaoProdutosInput.model_validate(inp), reference_date=ref
        ).model_dump(mode="json")
    raise ValueError(f"Ferramenta desconhecida: {tool}")


def test_python_and_js_engine_exact_centavo_parity() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação de paridade JS.")

    import_cases: list[dict[str, Any]] = [
        {
            "tool": "importacao-produtos",
            "date": "2026-11-15",
            "input": {
                "regime_tributario": "mei",
                "via_transporte": "postal_correios",
                "moeda": "USD",
                "cotacao_cambio": "5.45",
                "valor_fob_moeda": "1200.00",
                "frete_internacional_moeda": "180.00",
                "seguro_internacional_moeda": "15.50",
                "quantidade_unidades": 50,
                "uf_destino": "RJ",
                "ncm_consulta": "39269090",
                "faturamento_anual_mei_estimado": "81000.00",
                "compras_ano_ja_realizadas_brl": "55000.00",
            },
        },
        {
            "tool": "importacao-produtos",
            "date": "2026-11-15",
            "input": {
                "regime_tributario": "lucro_real",
                "modalidade": "formal_duimp",
                "via_transporte": "maritimo",
                "moeda": "USD",
                "cotacao_cambio": "5.73",
                "valor_fob_moeda": "10000.00",
                "frete_internacional_moeda": "1234.56",
                "seguro_internacional_moeda": "98.76",
                "quantidade_unidades": 500,
                "uf_destino": "SC",
                "ncm_consulta": "61091000",
                "quantidade_adicoes_duimp": 7,
                "despesas_aduaneiras_brl": "890.45",
                "honorarios_despachante_frete_interno_brl": "2100.00",
            },
        },
        {
            "tool": "importacao-produtos",
            "date": "2027-03-01",
            "input": {
                "regime_tributario": "me_simples_hibrido",
                "via_transporte": "aereo",
                "moeda": "EUR",
                "cotacao_cambio": "6.15",
                "cotacao_usd_referencia": "5.60",
                "valor_fob_moeda": "4500.00",
                "frete_internacional_moeda": "420.00",
                "seguro_internacional_moeda": "35.00",
                "quantidade_unidades": 120,
                "uf_destino": "SP",
                "ncm_consulta": "cosmetico",
                "quantidade_adicoes_duimp": 2,
                "despesas_aduaneiras_brl": "350.00",
            },
        },
        {
            "tool": "importacao-produtos",
            "date": "2027-01-15",
            "input": {
                "regime_tributario": "me_simples_unificado",
                "via_transporte": "postal_correios",
                "ncm_consulta": "49019900",
                "valor_fob_moeda": "800.00",
                "frete_internacional_moeda": "120.00",
                "seguro_internacional_moeda": "0.00",
                "quantidade_unidades": 40,
            },
        },
        {
            "tool": "importacao-produtos",
            "date": "2027-06-15",
            "input": {
                "regime_tributario": "lucro_presumido",
                "modalidade": "rts_importa_facil",
                "via_transporte": "courier_expresso",
                "valor_fob_moeda": "3500.00",
                "frete_internacional_moeda": "250.00",
                "seguro_internacional_moeda": "0.00",
                "quantidade_unidades": 25,
                "uf_destino": "BA",
                "ncm_consulta": "85171300",
            },
        },
        {
            "tool": "importacao-produtos",
            "date": "2028-02-01",
            "input": {
                "regime_tributario": "lucro_real",
                "via_transporte": "aereo",
                "fase_reforma": "pleno_2033",
                "destinacao": "uso_consumo_ativo",
                "aliquota_ii_pct": "12.50",
                "aliquota_ipi_pct": "6.50",
                "valor_fob_moeda": "25000.00",
                "frete_internacional_moeda": "1800.00",
                "seguro_internacional_moeda": "250.00",
                "quantidade_unidades": 10,
                "operacoes_semestre_estimadas": 4,
            },
        },
    ]
    export_cases: list[dict[str, Any]] = [
        {
            "tool": "exportacao-produtos",
            "date": "2026-10-25",
            "input": {
                "regime_tributario": "mei",
                "atividade": "comercio_anexo_1",
                "via_transporte": "postal_correios",
                "valor_fob_moeda": "5000.00",
                "cotacao_cambio": "5.50",
                "operacoes_ano_estimadas": 4,
                "faturamento_mercado_interno_12m": "30000.00",
                "ncm_consulta": "61091000",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2026-10-25",
            "input": {
                "regime_tributario": "me_simples_unificado",
                "atividade": "industria_anexo_2",
                "via_transporte": "maritimo",
                "valor_fob_moeda": "45000.00",
                "cotacao_cambio": "5.73",
                "custo_mercadoria_insumos_brl": "95000.00",
                "despesas_exportacao_logistica_brl": "12500.00",
                "rbt12_exportacao_atual": "4200000.00",
                "possui_insumos_importados": True,
                "custo_insumos_importados_brl": "32000.00",
                "uf_origem": "SC",
                "ncm_consulta": "09012100",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2026-10-25",
            "input": {
                "regime_tributario": "me_simples_hibrido",
                "atividade": "industria_anexo_2",
                "fase_reforma": "transicao_2027",
                "moeda": "EUR",
                "cotacao_cambio": "6.15",
                "cotacao_usd_referencia": "5.60",
                "valor_fob_moeda": "22000.00",
                "via_transporte": "courier_expresso",
                "aliquota_credito_insumos_pct": "18.50",
                "tarifa_fechamento_cambio_brl": "120.00",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2027-01-15",
            "input": {
                "regime_tributario": "lucro_presumido",
                "atividade": "comercio_anexo_1",
                "via_transporte": "aereo",
                "moeda": "GBP",
                "cotacao_cambio": "7.25",
                "valor_fob_moeda": "60000.00",
                "custo_mercadoria_insumos_brl": "180000.00",
                "despesas_exportacao_logistica_brl": "18000.00",
                "spread_cambio_pct": "0.80",
                "uf_origem": "MG",
                "operacoes_ano_estimadas": 12,
                "faturamento_mercado_interno_12m": "4900000.00",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2027-06-15",
            "input": {
                "regime_tributario": "lucro_real",
                "atividade": "industria_anexo_2",
                "modalidade": "exporta_facil",
                "via_transporte": "maritimo",
                "moeda": "CNY",
                "cotacao_cambio": "0.79",
                "valor_fob_moeda": "450000.00",
                "custo_mercadoria_insumos_brl": "160000.00",
                "despesas_exportacao_logistica_brl": "25000.00",
                "quantidade_unidades": 2500,
                "ncm_consulta": "calcado",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2028-02-01",
            "input": {
                "regime_tributario": "me_simples_hibrido",
                "atividade": "industria_anexo_2",
                "fase_reforma": "pleno_2033",
                "via_transporte": "postal_correios",
                "valor_fob_moeda": "50000.00",
                "cotacao_cambio": "5.80",
                "rbt12_exportacao_atual": "180000.00",
                "custo_mercadoria_insumos_brl": "110000.00",
                "despesas_exportacao_logistica_brl": "9500.00",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2026-10-25",
            "input": {
                "regime_tributario": "me_simples_unificado",
                "atividade": "comercio_anexo_1",
                "rbt12_exportacao_atual": "0.00",
                "valor_fob_moeda": "100.00",
                "cotacao_cambio": "5.00",
                "aliquota_credito_insumos_pct": "15.00",
                "spread_cambio_pct": "0.00",
                "possui_insumos_importados": True,
                "custo_insumos_importados_brl": "0.00",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2027-01-15",
            "input": {
                "regime_tributario": "lucro_real",
                "atividade": "comercio_anexo_1",
                "valor_fob_moeda": "1000.00",
                "cotacao_cambio": "5.00",
                "custo_mercadoria_insumos_brl": "12000.00",
                "despesas_exportacao_logistica_brl": "2500.00",
                "spread_cambio_pct": "20.00",
                "tarifa_fechamento_cambio_brl": "6000.00",
                "aliquota_credito_insumos_pct": "40.00",
            },
        },
        {
            "tool": "exportacao-produtos",
            "date": "2027-01-15",
            "input": {
                "valor_fob_moeda": "0.015",
                "cotacao_cambio": "0.250",
            },
        },
    ]
    all_cases = [*PARITY_CASES, *import_cases, *export_cases]
    assert len(all_cases) >= 144

    node_script = """
import fs from "node:fs";
import path from "node:path";
import {
  evaluateCnaeMei,
  evaluateDesenquadramentoMei,
  evaluatePerdaoDividasMei,
  evaluateFuncionarioMei,
  evaluatePrecoNfseMei,
  evaluateComprasPublicasMei,
  evaluateIrpfMei,
  evaluateFatorRMe,
  evaluatePrevidenciaMei,
  evaluateReformaTributariaMe,
  evaluateExportacaoServicos,
  evaluateConflitosMei,
  evaluateCreditoOficialMei,
  evaluateGuiaOperacaoMei,
  evaluateSegregacaoPgdas,
  evaluateSimplesVsPresumido,
  evaluateNanoempreendedor,
  evaluateRetiradaSociosMe,
  evaluateParcelamentoDividas,
  evaluateUnitEconomicsDifal,
  evaluateRescisaoEquipe,
  evaluateCalendarioObrigacoes,
  evaluateCapitalGiroSplit,
  evaluateValidadorXml,
  evaluateRaioX,
  evaluateImportacaoProdutos,
  evaluateExportacaoProdutos,
} from "./engine.js";

const webDir = process.cwd();
const paramsPayload = JSON.parse(fs.readFileSync(path.join(webDir, "data/params.json"), "utf8"));
const catalog = JSON.parse(fs.readFileSync(path.join(webDir, "data/anexo_xi.json"), "utf8"));
const ncmCatalog = JSON.parse(fs.readFileSync(path.join(webDir, "data/ncm_comex.json"), "utf8"));
const cases = JSON.parse(fs.readFileSync(0, "utf8"));

const outputs = cases.map((c) => {
  if (c.tool === "cnae") return evaluateCnaeMei(c.input, paramsPayload, catalog, c.date);
  if (c.tool === "desenquadramento") {
    return evaluateDesenquadramentoMei(c.input, paramsPayload, c.date);
  }
  if (c.tool === "perdao") return evaluatePerdaoDividasMei(c.input, paramsPayload, c.date);
  if (c.tool === "funcionario") return evaluateFuncionarioMei(c.input, paramsPayload, c.date);
  if (c.tool === "preco-nfse") return evaluatePrecoNfseMei(c.input, paramsPayload, c.date);
  if (c.tool === "compras-publicas") {
    return evaluateComprasPublicasMei(c.input, paramsPayload, c.date);
  }
  if (c.tool === "irpf-mei") return evaluateIrpfMei(c.input, paramsPayload, c.date);
  if (c.tool === "fator-r") return evaluateFatorRMe(c.input, paramsPayload, c.date);
  if (c.tool === "previdencia-mei") return evaluatePrevidenciaMei(c.input, paramsPayload, c.date);
  if (c.tool === "reforma-tributaria") {
    return evaluateReformaTributariaMe(c.input, paramsPayload, c.date);
  }
  if (c.tool === "exportacao-servicos") {
    return evaluateExportacaoServicos(c.input, paramsPayload, catalog, c.date);
  }
  if (c.tool === "conflitos-mei") {
    return evaluateConflitosMei(c.input, paramsPayload, c.date);
  }
  if (c.tool === "credito-mei") {
    return evaluateCreditoOficialMei(c.input, paramsPayload, c.date);
  }
  if (c.tool === "guia-mei") {
    return evaluateGuiaOperacaoMei(c.input, paramsPayload, c.date);
  }
  if (c.tool === "segregacao-pgdas") {
    return evaluateSegregacaoPgdas(c.input, paramsPayload, c.date);
  }
  if (c.tool === "simples-vs-presumido") {
    return evaluateSimplesVsPresumido(c.input, paramsPayload, c.date);
  }
  if (c.tool === "nanoempreendedor") {
    return evaluateNanoempreendedor(c.input, paramsPayload, c.date);
  }
  if (c.tool === "retirada-socios-me") {
    return evaluateRetiradaSociosMe(c.input, paramsPayload, c.date);
  }
  if (c.tool === "parcelamento-dividas") {
    return evaluateParcelamentoDividas(c.input, paramsPayload, c.date);
  }
  if (c.tool === "unit-economics-difal") {
    return evaluateUnitEconomicsDifal(c.input, paramsPayload, c.date);
  }
  if (c.tool === "rescisao-equipe") {
    return evaluateRescisaoEquipe(c.input, paramsPayload, c.date);
  }
  if (c.tool === "calendario-obrigacoes") {
    return evaluateCalendarioObrigacoes(c.input, paramsPayload, c.date);
  }
  if (c.tool === "capital-de-giro-split") {
    return evaluateCapitalGiroSplit(c.input, paramsPayload, c.date);
  }
  if (c.tool === "validador-xml") {
    return evaluateValidadorXml(c.input, paramsPayload, c.date);
  }
  if (c.tool === "raio-x") {
    return evaluateRaioX(c.input, paramsPayload, catalog, c.date);
  }
  if (c.tool === "importacao-produtos") {
    return evaluateImportacaoProdutos(c.input, paramsPayload, ncmCatalog, c.date);
  }
  if (c.tool === "exportacao-produtos") {
    return evaluateExportacaoProdutos(c.input, paramsPayload, ncmCatalog, c.date);
  }
  throw new Error("Unknown tool: " + c.tool);
});
process.stdout.write(JSON.stringify(outputs));
"""

    proc = subprocess.run(
        [node, "--input-type=module", "-e", node_script],
        input=json.dumps(all_cases),
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    js_results: list[dict[str, Any]] = json.loads(proc.stdout)
    assert len(js_results) == len(all_cases)

    for idx, (case, js_res) in enumerate(zip(all_cases, js_results, strict=True)):
        py_res = _run_python_case(case)
        assert js_res == py_res, (
            f"Divergência de paridade no cenário {idx} ({case['tool']} / {case['date']})"
        )


def test_python_and_js_xml_sanitizer_exact_parity() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js não disponível para validação de paridade JS.")

    samples = [
        SAMPLE_XML_NFE_MEI_2027,
        SAMPLE_XML_NFE_ME_BITRIBUTACAO,
        SAMPLE_XML_NFSE_NACIONAL_2027,
    ]
    node_script = """
import assert from "node:assert/strict";
import fs from "node:fs";
import { sanitizeFiscalXml } from "./xml-sanitizer.js";

const xmlList = JSON.parse(fs.readFileSync(0, "utf8"));
const results = xmlList.map((raw) => sanitizeFiscalXml(raw));
assert.throws(
  () => sanitizeFiscalXml('<?xml version="1.0"?><!DOCTYPE foo><NFe/>'),
  /DOCTYPE|ENTITY|XXE/i,
);
process.stdout.write(JSON.stringify(results));
"""
    proc = subprocess.run(
        [node, "--input-type=module", "-e", node_script],
        input=json.dumps(samples),
        capture_output=True,
        text=True,
        cwd=str(WEB_DIR),
        check=True,
    )
    js_envelopes: list[dict[str, Any]] = json.loads(proc.stdout)
    assert len(js_envelopes) == len(samples)

    for idx, (xml_raw, js_env) in enumerate(zip(samples, js_envelopes, strict=True)):
        py_env = sanitize_fiscal_xml(xml_raw)
        assert js_env["entrada"] == py_env.entrada.model_dump(mode="json"), (
            f"Divergência de sanitização XML (entrada) na fixture {idx}"
        )
        assert js_env["resumo_sanitizacao"] == py_env.resumo_sanitizacao.to_dict(), (
            f"Divergência de contagem PII na fixture {idx}"
        )
