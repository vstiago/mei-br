"""Testes das tabelas normativas TOML (2026-10, 2027-01, 2028-01) e do catálogo Anexo XI."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from mei_br.params import (
    list_parameter_versions,
    load_anexo_xi_catalog,
    load_ncm_comex_catalog,
    load_params,
)


def test_list_parameter_versions_order() -> None:
    versions = list_parameter_versions()
    assert [v.version for v in versions] == ["2026-10", "2027-01", "2028-01"]
    assert versions[0].provisional is False
    assert versions[1].provisional is True
    assert versions[2].provisional is True


def test_load_params_by_reference_date() -> None:
    p26 = load_params(date(2026, 11, 15))
    assert p26.meta.version == "2026-10"
    assert p26.salario_minimo.valor == Decimal("1621.00")
    assert p26.mei.limite_anual_geral == Decimal("81000.00")
    assert p26.mei.max_empregados == 1
    assert p26.nf_regras.obriga_nf_pf is False
    assert p26.compras_publicas.limite_exclusivo_mei_art48_iv == Decimal("0.00")
    assert p26.irpf.presuncao_servicos == Decimal("0.32")
    assert p26.irpf.reducao_mensal_isencao_limite == Decimal("5000.00")
    assert p26.irpf.reducao_mensal_isencao_max == Decimal("312.89")
    assert p26.irpf.reducao_mensal_transicao_limite == Decimal("7350.00")
    assert p26.irpf.reducao_mensal_transicao_constante == Decimal("978.62")
    assert p26.irpf.reducao_mensal_transicao_fator == Decimal("0.133145")
    assert p26.irpf.reducao_anual_isencao_limite == Decimal("60000.00")
    assert p26.irpf.reducao_anual_isencao_max == Decimal("2694.15")
    assert p26.irpf.reducao_anual_transicao_limite == Decimal("88200.00")
    assert p26.irpf.reducao_anual_transicao_constante == Decimal("8429.73")
    assert p26.irpf.reducao_anual_transicao_fator == Decimal("0.095575")
    assert p26.irpf.limite_obrigatoriedade_tributaveis == Decimal("35584.00")
    assert p26.irpf.limite_obrigatoriedade_isentos == Decimal("200000.00")
    assert p26.inss.teto_mensal == Decimal("8475.55")
    assert p26.inss.gps_codigo_complementacao == "1910"
    assert p26.inss.carencia_salario_maternidade_meses == 1
    assert p26.inss.carencia_auxilio_reclusao_meses == 24
    assert p26.inss.carencia_aposentadoria_idade_homem_pos_ec103_meses == 240
    assert p26.inss.teto_baixa_renda_auxilio_reclusao == Decimal("1980.38")
    assert p26.simples_nacional.teto_exportacao_adicional_simples == Decimal("4800000.00")
    assert p26.simples_nacional.anexo_3_faixas[0].pis_cofins_reparticao == Decimal("0.1560")
    assert p26.simples_nacional.anexo_3_faixas[0].icms_iss_reparticao == Decimal("0.3350")
    assert len(p26.simples_nacional.anexo_4_faixas) == 6
    assert p26.simples_nacional.anexo_4_cpp_patronal_fora_das == Decimal("0.20")
    assert p26.simples_nacional.anexo_4_faixas[0].icms_iss_reparticao == Decimal("0.4450")
    assert p26.simples_nacional.anexo_4_faixas[-1].deducao == Decimal("828000.00")
    assert p26.reforma_tributaria.hibrido_vigente is False
    assert p26.reforma_tributaria.cbs_aliquota_referencia == Decimal("0.088")
    assert p26.assistencia.bolsa_familia_limite_per_capita == Decimal("218.00")
    assert p26.assistencia.bolsa_familia_regra_protecao_limite == Decimal("706.00")
    assert p26.credito_oficial.procred_teto_operacao == Decimal("150000.00")
    assert p26.lucro_presumido.aliquota_irpj == Decimal("0.15")
    assert p26.lucro_presumido.adicional_irpj_limite_mensal == Decimal("20000.00")
    assert p26.nanoempreendedor.vigente is False
    assert p26.nanoempreendedor.limite_anual_referencia == Decimal("40500.00")
    assert p26.dividendos_me.irrf_aliquota_excesso == Decimal("0.10")
    assert p26.dividendos_me.limite_mensal_isento_por_pj == Decimal("50000.00")
    assert p26.parcelamento.ordinario_max_parcelas == 60
    assert p26.parcelamento.parcela_minima_me == Decimal("300.00")
    assert len(p26.difal_icms.aliquotas_internas_uf) == 27
    assert p26.difal_icms.aliquotas_internas_uf["AL"] == Decimal("0.205")
    assert p26.difal_icms.aliquotas_internas_uf["MA"] == Decimal("0.230")
    assert p26.difal_icms.fecp_padrao_uf["RJ"] == Decimal("0.020")
    assert p26.comercio_exterior.ibs_cbs_importacao_vigente is False
    assert p26.comercio_exterior.aliquota_afrmm_longo_curso == Decimal("0.08")
    assert p26.comercio_exterior.taxa_siscomex_declaracao_brl == Decimal("115.67")
    assert p26.comercio_exterior.limite_importa_facil_usd == Decimal("3000.00")

    p27 = load_params(date(2027, 3, 1))
    assert p27.meta.version == "2027-01"
    assert p27.salario_minimo.valor == Decimal("1743.00")
    assert p27.mei.limite_anual_geral == Decimal("110000.00")
    assert p27.mei.max_empregados == 2
    assert p27.nf_regras.obriga_nf_pf is True
    assert p27.compras_publicas.limite_exclusivo_me_epp_art48_i == Decimal("130984.20")
    assert p27.compras_publicas.limite_exclusivo_mei_art48_iv == Decimal("32746.05")
    assert p27.compras_publicas.cgsn_196_segregacao_pgdas_vigente is True
    assert p27.simples_nacional.anexo_1_faixas[-1].aliquota == Decimal("0.189")
    assert p27.simples_nacional.anexo_2_faixas[-1].aliquota == Decimal("0.299")
    assert p27.simples_nacional.anexo_3_faixas[-1].aliquota == Decimal("0.329")
    assert p27.simples_nacional.anexo_4_faixas[-1].aliquota == Decimal("0.329")
    assert p27.simples_nacional.anexo_5_faixas[-1].aliquota == Decimal("0.304")
    assert len(p27.irpf.faixas_anuais) == 5
    assert p27.inss.complementacao_aliquota_geral == Decimal("0.15")
    assert p27.inss.carencia_salario_maternidade_meses == 1
    assert p27.reforma_tributaria.hibrido_vigente is True
    assert p27.reforma_tributaria.cbs_aliquota_referencia == Decimal("0.104")
    assert p27.reforma_tributaria.ibs_aliquota_plena_2033 == Decimal("0.177")
    assert p27.assistencia.bolsa_familia_regra_protecao_meses == 18
    assert p27.credito_oficial.procred_spread_anual_max_pct == Decimal("5.00")
    assert p27.credito_oficial.pronampe_spread_anual_max_pct == Decimal("6.00")
    assert p27.nanoempreendedor.vigente is True
    assert p27.nanoempreendedor.limite_anual_referencia == Decimal("55000.00")
    assert len(p27.difal_icms.aliquotas_internas_uf) == 27
    assert p27.comercio_exterior.ibs_cbs_importacao_vigente is True

    p28 = load_params(date(2028, 2, 1))
    assert p28.meta.version == "2028-01"
    assert p28.mei.limite_anual_geral == Decimal("140000.00")
    assert p28.mei.max_empregados == 2
    assert p28.inss.complementacao_aliquota_caminhoneiro == Decimal("0.08")
    assert p28.inss.carencia_salario_maternidade_meses == 1
    assert p28.reforma_tributaria.hibrido_vigente is True
    assert p28.nanoempreendedor.vigente is True
    assert p28.nanoempreendedor.limite_anual_referencia == Decimal("70000.00")
    assert len(p28.difal_icms.aliquotas_internas_uf) == 27
    assert p28.comercio_exterior.ibs_cbs_importacao_vigente is True


def test_anexo_xi_catalog_exact_official_counts() -> None:
    cat = load_anexo_xi_catalog()
    assert cat.total_ocupacoes == 471
    assert cat.total_tabela_a == 467
    assert cat.total_tabela_b == 4
    assert len(cat.ocupacoes) == 471
    assert sum(1 for o in cat.ocupacoes if o.tabela == "tabela_a") == 467
    assert sum(1 for o in cat.ocupacoes if o.tabela == "tabela_b") == 4
    assert len(cat.ocupacoes_vedadas) >= 20
    assert all(o.ocupacao and o.descricao_cnae and o.cnae for o in cat.ocupacoes)


def test_ncm_comex_catalog_counts() -> None:
    cat = load_ncm_comex_catalog()
    assert len(cat.itens) == 50
    assert len({item.categoria for item in cat.itens}) == 11
    assert any(item.ncm == "85171300" for item in cat.itens)
    assert any(item.ncm == "49019900" and item.imune_livros for item in cat.itens)


def test_normativa_and_icms_uf_parity_with_ecobr_core() -> None:
    from ecobr_core.normativa import load_federal_normativa, load_icms_uf

    p26 = load_params(date(2026, 11, 15))
    c26 = load_federal_normativa("2026-10")
    assert p26.salario_minimo.valor == c26.salario_minimo.valor
    assert p26.inss.teto_mensal == c26.inss.teto
    assert p26.inss.teto_baixa_renda_auxilio_reclusao == c26.inss.teto_baixa_renda_auxilio_reclusao
    assert p26.irpf.deducao_mensal_dependente == c26.irpf.deducao_mensal_dependente
    assert p26.irpf.desconto_simplificado_mensal == c26.irpf.desconto_simplificado_mensal
    assert p26.irpf.reducao_mensal_isencao_limite == c26.irpf.reducao_mensal_isencao_limite
    assert p26.irpf.reducao_anual_transicao_limite == c26.irpf.reducao_anual_transicao_limite
    assert [(f.limite, f.aliquota, f.deducao) for f in p26.irpf.faixas_mensais] == [
        (f.limite, f.aliquota, f.deducao) for f in c26.irpf.faixas_mensais
    ]
    assert [(f.limite, f.aliquota, f.deducao) for f in p26.irpf.faixas_anuais] == [
        (f.limite, f.aliquota, f.deducao) for f in c26.irpf.faixas_anuais
    ]

    p27 = load_params(date(2027, 3, 1))
    c27 = load_federal_normativa("2027-01")
    assert p27.salario_minimo.valor == c27.salario_minimo.valor

    core_icms = load_icms_uf().ufs
    assert set(p26.difal_icms.aliquotas_internas_uf.keys()) == set(core_icms.keys())
    for uf, entry in core_icms.items():
        assert p26.difal_icms.aliquotas_internas_uf[uf] == entry.aliquota_modal_decimal, uf
        local_fecp = p26.difal_icms.fecp_padrao_uf.get(uf, Decimal("0.0"))
        assert local_fecp == entry.fecp_decimal, uf
