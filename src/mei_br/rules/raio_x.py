"""Ferramenta 26: Orquestrador Raio-X Completo MEI/ME — Diagnóstico Unificado em 1 Tela."""

from __future__ import annotations

import base64
import json
from datetime import date
from decimal import Decimal
from typing import Any, Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesMe,
    AnexoSimplesTodos,
    AtividadeNanoMeiMe,
    AtividadeSimplesVsPresumido,
    CalendarioObrigacoesInput,
    CalendarioObrigacoesResult,
    CategoriaMei,
    CnaeLookupInput,
    CnaeLookupResult,
    ComprasPublicasInput,
    ComprasPublicasResult,
    ConflitosMeiInput,
    ConflitosMeiResult,
    DesenquadramentoInput,
    DesenquadramentoResult,
    ExportacaoServicosInput,
    ExportacaoServicosResult,
    FatorRInput,
    FatorRResult,
    IrpfAtividadeMei,
    IrpfMeiInput,
    IrpfMeiResult,
    NanoempreendedorInput,
    NanoempreendedorResult,
    ParcelamentoDividasInput,
    ParcelamentoDividasResult,
    PorteExportacao,
    PrevidenciaMeiInput,
    PrevidenciaMeiResult,
    RaioXInput,
    RaioXItemAcao,
    RaioXModuloResumo,
    RaioXResult,
    ReformaTributariaMeInput,
    ReformaTributariaMeResult,
    SaudeGeralRaioX,
    SegregacaoPgdasInput,
    SegregacaoPgdasResult,
    SeveridadeRaioX,
    SimplesVsPresumidoInput,
    SimplesVsPresumidoResult,
    StatusModuloRaioX,
    TipoMeiPrevidencia,
)
from mei_br.params import AnexoXICatalog, StatutoryParams
from mei_br.rules.calendario_obrigacoes import evaluate_calendario_obrigacoes
from mei_br.rules.cnae_anexo_xi import evaluate_cnae_mei
from mei_br.rules.compras_publicas import evaluate_compras_publicas_mei
from mei_br.rules.conflitos_mei import evaluate_conflitos_mei
from mei_br.rules.desenquadramento import evaluate_desenquadramento_mei
from mei_br.rules.exportacao_servicos import evaluate_exportacao_servicos
from mei_br.rules.fator_r import evaluate_fator_r_me
from mei_br.rules.irpf_mei import evaluate_irpf_mei
from mei_br.rules.nanoempreendedor import evaluate_nanoempreendedor_mei_me
from mei_br.rules.parcelamento import evaluate_parcelamento_dividas
from mei_br.rules.previdencia_mei import evaluate_previdencia_mei
from mei_br.rules.reforma_tributaria import evaluate_reforma_tributaria_me
from mei_br.rules.segregacao_pgdas import evaluate_segregacao_pgdas
from mei_br.rules.simples_vs_presumido import evaluate_simples_vs_presumido

_VERSION_DEFAULT_DATE_ISO: dict[str, str] = {
    "2026-10": "2026-10-25",
    "2027-01": "2027-01-15",
    "2028-01": "2028-01-15",
}

_SEVERIDADE_RANK: dict[SeveridadeRaioX, int] = {
    "critico": 4,
    "alto": 3,
    "moderado": 2,
    "baixo": 1,
}

_SEVERIDADE_DEDUCTION: dict[SeveridadeRaioX, int] = {
    "critico": 25,
    "alto": 15,
    "moderado": 7,
    "baixo": 3,
}

_ENQUADRAMENTO_LABELS: dict[str, str] = {
    "mei_geral": "MEI Geral",
    "mei_caminhoneiro": "MEI Caminhoneiro",
    "me_simples": "Microempresa (Simples Nacional)",
}

_ATIVIDADE_LABELS: dict[str, str] = {
    "comercio": "Comércio (Anexo I)",
    "industria": "Indústria (Anexo II)",
    "servicos_anexo_3": "Serviços Gerais (Anexo III)",
    "servicos_anexo_4": "Serviços c/ CPP fora DAS (Anexo IV)",
    "servicos_anexo_5_fator_r": "Serviços Intelectuais (Anexo V / Fator R)",
    "transporte_passageiros": "Transporte de Passageiros (16% IRPF)",
    "transporte_cargas": "Transporte de Cargas",
}


def _dstr(value: Decimal) -> str:
    return str(quantize_brl(value))


def _centavos(value: Decimal) -> int:
    return int(quantize_brl(value) * 100)


def _fmt_pct_br(value: Decimal) -> str:
    return str(quantize_brl(value)).replace(".", ",") + "%"


def _encode_share_fragment(tool_id: str, ref_date_iso: str, form_state: dict[str, Any]) -> str:
    raw = json.dumps(
        {"t": tool_id, "d": ref_date_iso, "f": form_state},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    encoded = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    return f"#s={encoded}"


def _resolve_ref_date(reference_date: date | None, params: StatutoryParams) -> tuple[date, str]:
    if reference_date is not None:
        return reference_date, reference_date.isoformat()
    mapped = _VERSION_DEFAULT_DATE_ISO.get(params.meta.version)
    if mapped is not None:
        return date.fromisoformat(mapped), mapped
    iso = params.meta.effective_from.isoformat()
    return params.meta.effective_from, iso


def _economy_severity(impact_brl: Decimal) -> SeveridadeRaioX:
    if impact_brl >= Decimal("3000.00"):
        return "alto"
    if impact_brl >= Decimal("800.00"):
        return "moderado"
    return "baixo"


def _add_risk(
    items: list[RaioXItemAcao],
    *,
    codigo: str,
    severidade: SeveridadeRaioX,
    titulo: str,
    resumo: str,
    impacto_brl: Decimal,
    modulo_origem: str,
    deep_link_fragment: str,
    base_legal: str,
) -> None:
    items.append(
        RaioXItemAcao(
            codigo=codigo,
            tipo="risco",
            severidade=severidade,
            titulo=titulo,
            resumo=resumo,
            impacto_financeiro_anual_brl=max(ZERO, quantize_brl(impacto_brl)),
            modulo_origem=modulo_origem,
            deep_link_fragment=deep_link_fragment,
            base_legal=base_legal,
        )
    )


def _add_economy(
    items: list[RaioXItemAcao],
    *,
    codigo: str,
    titulo: str,
    resumo: str,
    impacto_brl: Decimal,
    modulo_origem: str,
    deep_link_fragment: str,
    base_legal: str,
) -> None:
    impact = max(ZERO, quantize_brl(impacto_brl))
    items.append(
        RaioXItemAcao(
            codigo=codigo,
            tipo="economia",
            severidade=_economy_severity(impact),
            titulo=titulo,
            resumo=resumo,
            impacto_financeiro_anual_brl=impact,
            modulo_origem=modulo_origem,
            deep_link_fragment=deep_link_fragment,
            base_legal=base_legal,
        )
    )


def _map_profiles(
    inp: RaioXInput,
) -> tuple[
    CategoriaMei,
    AnexoSimplesMe,
    AnexoSimplesTodos,
    IrpfAtividadeMei,
    AtividadeSimplesVsPresumido,
    AtividadeNanoMeiMe,
]:
    if inp.enquadramento == "mei_caminhoneiro":
        if inp.atividade_principal in ("comercio", "industria", "transporte_cargas"):
            cat_mei: CategoriaMei = "caminhoneiro_icms"
        elif inp.atividade_principal == "transporte_passageiros":
            cat_mei = "caminhoneiro_iss"
        else:
            cat_mei = "caminhoneiro_ambos"
    elif inp.atividade_principal in ("comercio", "industria", "transporte_cargas"):
        cat_mei = "comercio_industria"
    else:
        cat_mei = "servicos"

    if inp.atividade_principal in ("comercio", "transporte_cargas"):
        anexo_me_dest: AnexoSimplesMe = "anexo_1"
        anexo_all: AnexoSimplesTodos = "anexo_1"
        atv_irpf: IrpfAtividadeMei = "comercio_industria_carga"
        atv_nano: AtividadeNanoMeiMe = "comercio"
    elif inp.atividade_principal == "industria":
        anexo_me_dest = "anexo_2"
        anexo_all = "anexo_2"
        atv_irpf = "comercio_industria_carga"
        atv_nano = "comercio"
    elif inp.atividade_principal == "servicos_anexo_4":
        anexo_me_dest = "anexo_3"
        anexo_all = "anexo_4"
        atv_irpf = "servicos"
        atv_nano = "servicos"
    elif inp.atividade_principal == "servicos_anexo_5_fator_r":
        anexo_me_dest = "anexo_5"
        anexo_all = "anexo_5"
        atv_irpf = "servicos"
        atv_nano = "servicos"
    elif inp.atividade_principal == "transporte_passageiros":
        anexo_me_dest = "anexo_3"
        anexo_all = "anexo_3"
        atv_irpf = "transporte_passageiros"
        atv_nano = "servicos"
    else:
        anexo_me_dest = "anexo_3"
        anexo_all = "anexo_3"
        atv_irpf = "servicos"
        atv_nano = "servicos"

    atv_svp: AtividadeSimplesVsPresumido = (
        "comercio" if inp.atividade_principal == "transporte_cargas" else inp.atividade_principal
    )
    return cat_mei, anexo_me_dest, anexo_all, atv_irpf, atv_svp, atv_nano


def evaluate_raio_x(
    inp: RaioXInput,
    params: StatutoryParams,
    catalog: AnexoXICatalog,
    reference_date: date | None = None,
) -> RaioXResult:
    """Executa o orquestrador determinístico Raio-X Completo MEI/ME (Tool 26)."""
    ref_date_obj, ref_date_iso = _resolve_ref_date(reference_date, params)
    is_mei = inp.enquadramento in ("mei_geral", "mei_caminhoneiro")
    tipo_mei_prev: TipoMeiPrevidencia = (
        "mei_caminhoneiro" if inp.enquadramento == "mei_caminhoneiro" else "mei_geral"
    )
    meses_dec = min(inp.meses_decorridos, inp.meses_atividade_no_ano)
    fat_12m = quantize_brl(inp.faturamento_12m)
    fat_mensal = quantize_brl(fat_12m / Decimal("12"))
    compras = quantize_brl(inp.compras_mercadorias_ano)
    despesas_anual = quantize_brl(inp.despesas_operacionais_anuais)
    folha_emp = quantize_brl(inp.folha_empregados_mensal)
    pro_labore = quantize_brl(inp.pro_labore_mensal)
    sal_clt = quantize_brl(inp.salario_bruto_clt_mensal)
    divida_das = quantize_brl(inp.valor_divida_das_atraso)
    ano_cal = max(2026, min(2028, int(ref_date_iso[:4])))

    cat_mei, anexo_me_dest, anexo_all, atv_irpf, atv_svp, atv_nano = _map_profiles(inp)

    modulos: list[RaioXModuloResumo] = []
    riscos: list[RaioXItemAcao] = []
    economias: list[RaioXItemAcao] = []

    sub_prazos: list[StatutoryDeadline] = []
    sub_citations: list[LegalCitation] = []
    sub_steps: list[ActionStep] = []

    def _collect_meta(res: Any) -> None:
        for p in getattr(res, "prazos", []) or []:
            sub_prazos.append(p)
        for c in getattr(res, "fundamento_legal", []) or []:
            sub_citations.append(c)
        for s in getattr(res, "passos_praticos", []) or []:
            sub_steps.append(s)

    # M1: CNAE Anexo XI
    cnae_res: CnaeLookupResult | None = None
    cnae_query = inp.consulta_cnae_ou_ocupacao.strip()
    if cnae_query:
        cnae_payload: dict[str, Any] = {
            "consulta": cnae_query,
            "limite_resultados": 5,
        }
        cnae_frag = _encode_share_fragment("cnae", ref_date_iso, cnae_payload)
        cnae_res = evaluate_cnae_mei(CnaeLookupInput.model_validate(cnae_payload), params, catalog)
        _collect_meta(cnae_res)
        top_match = cnae_res.resultados[0] if cnae_res.resultados else None
        top_perm_score = top_match.relevancia_score if top_match is not None else 0
        top_ved_score = (
            cnae_res.vedadas_relacionadas[0].relevancia_score
            if cnae_res.vedadas_relacionadas
            else 0
        )
        is_vedada = (cnae_res.total_encontrados == 0 and bool(cnae_res.vedadas_relacionadas)) or (
            cnae_res.provavel_vedado and (top_perm_score < 600 or top_ved_score >= 800)
        )
        cnae_status: StatusModuloRaioX = "ok"
        if is_mei and is_vedada:
            cnae_status = "critico"
            _add_risk(
                riscos,
                codigo="RISCO_CNAE_VEDADO_MEI",
                severidade="critico",
                titulo="Ocupação consultada pode ser vedada ao MEI",
                resumo=(
                    f"A busca '{cnae_query}' aponta vedação no Anexo XI; atuar como MEI em "
                    "atividade impeditiva gera desenquadramento retroativo para Simples/Presumido."
                ),
                impacto_brl=quantize_brl(fat_12m * Decimal("0.06")),
                modulo_origem="cnae",
                deep_link_fragment=cnae_frag,
                base_legal="Resolução CGSN nº 140/2018 Anexo XI e LC nº 123/2006 art. 18-A § 4º",
            )
        elif is_mei and top_match is not None and top_match.art_18b_inss_20:
            cnae_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_ART_18B_INSS_20",
                severidade="moderado",
                titulo="Atividade sujeita ao art. 18-B (20% INSS ao tomador PJ)",
                resumo=(
                    f"A ocupação '{top_match.ocupacao}' exige recolhimento de 20% INSS patronal "
                    "pelo contratante PJ quando prestada a empresas "
                    "(impacto no preço B2B/licitação)."
                ),
                impacto_brl=quantize_brl(fat_12m * params.mei.art_18b_inss_tomador),
                modulo_origem="cnae",
                deep_link_fragment=cnae_frag,
                base_legal="LC nº 123/2006 art. 18-B e Resolução CGSN nº 140/2018 art. 113",
            )
        elif top_match is None:
            cnae_status = "atencao"
        ind_cnae = (
            f"{top_match.cnae} · DAS {format_brl(top_match.das_mensal_estimado)}"
            if top_match is not None
            else ("Vedação identificada" if is_vedada else "Sem correspondência exata")
        )
        resumo_cnae = (
            f"Top match: {top_match.ocupacao} ({top_match.cnae})"
            if top_match is not None
            else "Nenhuma ocupação permitida encontrada no Anexo XI para a busca."
        )
        modulos.append(
            RaioXModuloResumo(
                tool_id="cnae",
                titulo="1. CNAE & Anexo XI",
                aplicavel=True,
                status=cnae_status,
                indicador_chave=ind_cnae,
                resumo=resumo_cnae,
                deep_link_fragment=cnae_frag,
            )
        )

    # M2: Desenquadramento & MEI -> ME
    desenq_res: DesenquadramentoResult | None = None
    desenq_frag = ""
    if is_mei:
        fator_r_alcancavel = inp.atividade_principal != "servicos_anexo_5_fator_r"
        desenq_payload: dict[str, Any] = {
            "categoria": cat_mei,
            "faturamento_acumulado_ano": _dstr(fat_12m),
            "compras_mercadorias_ano": _dstr(compras),
            "meses_atividade_no_ano": inp.meses_atividade_no_ano,
            "meses_decorridos": meses_dec,
            "despesas_operacionais_anuais": _dstr(despesas_anual),
            "anexo_me_destino": anexo_me_dest,
            "custo_contabilidade_mensal_me": "350.00",
            "ano_abertura": inp.ano_abertura,
            "fator_r_atingivel": fator_r_alcancavel,
        }
        desenq_frag = _encode_share_fragment("desenquadramento", ref_date_iso, desenq_payload)
        desenq_res = evaluate_desenquadramento_mei(
            DesenquadramentoInput.model_validate(desenq_payload),
            params,
            reference_date=ref_date_obj,
        )
        _collect_meta(desenq_res)

        desenq_status: StatusModuloRaioX = "ok"
        if desenq_res.status == "desenquadramento_retroativo":
            desenq_status = "critico"
            _add_risk(
                riscos,
                codigo="RISCO_DESENQUADRAMENTO_RETROATIVO",
                severidade="critico",
                titulo="Desenquadramento retroativo do MEI (> 120% do teto)",
                resumo=(
                    f"Receita de {format_brl(fat_12m)} ultrapassa o limite com tolerância de 20% "
                    f"({format_brl(desenq_res.limite_tolerancia_20)}), gerando cobrança retroativa "
                    f"estimada de {format_brl(desenq_res.estimativa_simples_retroativo)} "
                    "no Simples."
                ),
                impacto_brl=desenq_res.estimativa_simples_retroativo,
                modulo_origem="desenquadramento",
                deep_link_fragment=desenq_frag,
                base_legal="LC nº 123/2006 art. 18-A §§ 16-18 e Res. CGSN nº 140/2018 art. 115",
            )
        elif desenq_res.status == "excesso_ate_20_porcento":
            desenq_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_EXCESSO_TETO_MEI_20",
                severidade="alto",
                titulo="Excesso do teto MEI na faixa de até 20%",
                resumo=(
                    f"Faturamento em {_fmt_pct_br(desenq_res.percentual_limite_atingido)} do teto "
                    f"({format_brl(desenq_res.limite_proporcional_ano)}): exige DAS complementar "
                    f"estimado de {format_brl(desenq_res.das_excesso_estimado)} e migração em jan."
                ),
                impacto_brl=desenq_res.das_excesso_estimado,
                modulo_origem="desenquadramento",
                deep_link_fragment=desenq_frag,
                base_legal="LC nº 123/2006 art. 18-A § 16 e Res. CGSN nº 198/2026",
            )
        elif desenq_res.percentual_limite_atingido >= Decimal("80.00"):
            desenq_status = "atencao"
            custo_salto = max(
                ZERO,
                desenq_res.comparativo_mei_vs_me.custo_tributario_burocratico_total_me
                - desenq_res.comparativo_mei_vs_me.custo_tributario_total_mei,
            )
            _add_risk(
                riscos,
                codigo="RISCO_PROXIMIDADE_TETO_MEI",
                severidade="moderado",
                titulo="Faturamento acima de 80% do teto anual do MEI",
                resumo=(
                    f"Consumo atual em {_fmt_pct_br(desenq_res.percentual_limite_atingido)} do "
                    f"teto ({format_brl(desenq_res.limite_proporcional_ano)}). Planeje notas e "
                    "eventual transição para evitar estouro abrupto."
                ),
                impacto_brl=custo_salto,
                modulo_origem="desenquadramento",
                deep_link_fragment=desenq_frag,
                base_legal="LC nº 123/2006 art. 18-A e LC nº 238/2026",
            )

        if desenq_res.trava_80_compras_violada:
            desenq_status = "critico"
            pct_comp_str = (
                _fmt_pct_br(desenq_res.percentual_compras_sobre_receita)
                if desenq_res.percentual_compras_sobre_receita is not None
                else "> 80%"
            )
            _add_risk(
                riscos,
                codigo="RISCO_TRAVA_80_COMPRAS",
                severidade="critico",
                titulo="Violação da trava de 80% de compras de mercadorias",
                resumo=(
                    f"Compras representam {pct_comp_str} da receita bruta, acima do limite "
                    "legal de 80%, sujeitando o CNPJ a exclusão de ofício do SIMEI."
                ),
                impacto_brl=desenq_res.estimativa_simples_retroativo,
                modulo_origem="desenquadramento",
                deep_link_fragment=desenq_frag,
                base_legal="Resolução CGSN nº 140/2018 art. 105 III e LC nº 123/2006 art. 29 X",
            )

        if (
            desenq_res.status == "regular"
            and desenq_res.comparativo_mei_vs_me.diferenca_anual_me_menos_mei < ZERO
        ):
            econ_manter_mei = -desenq_res.comparativo_mei_vs_me.diferenca_anual_me_menos_mei
            _add_economy(
                economias,
                codigo="ECON_MANTER_ENQUADRAMENTO_MEI",
                titulo="Economia ao preservar o enquadramento no MEI",
                resumo=(
                    f"Permanecer como MEI economiza {format_brl(econ_manter_mei)}/ano em DAS "
                    "e contabilidade frente à migração antecipada para ME do Simples."
                ),
                impacto_brl=econ_manter_mei,
                modulo_origem="desenquadramento",
                deep_link_fragment=desenq_frag,
                base_legal="LC nº 123/2006 art. 18-A vs. art. 18",
            )

        modulos.append(
            RaioXModuloResumo(
                tool_id="desenquadramento",
                titulo="2. Teto, 80% Compras & MEI → ME",
                aplicavel=True,
                status=desenq_status,
                indicador_chave=(
                    f"{_fmt_pct_br(desenq_res.percentual_limite_atingido)} do teto "
                    f"({format_brl(desenq_res.limite_proporcional_ano)})"
                ),
                resumo=(
                    f"Status: {desenq_res.status} · DAS excesso "
                    f"{format_brl(desenq_res.das_excesso_estimado)}"
                ),
                deep_link_fragment=desenq_frag,
            )
        )

    # M_FUNC: Checagem de limite de empregados no MEI (art. 18-C)
    if is_mei and inp.quantidade_empregados > params.mei.max_empregados:
        func_payload: dict[str, Any] = {
            "quantidade_empregados": min(inp.quantidade_empregados, 5),
            "salario_base_por_empregado": _dstr(params.salario_minimo.valor),
            "piso_salarial_categoria": None,
            "vale_transporte_mensal_por_empregado": "0.00",
            "outros_beneficios_mensais_por_empregado": "0.00",
            "faturamento_mensal_estimado": _dstr(fat_mensal),
            "incluir_provisao_rescisoria_40_fgts": True,
        }
        func_frag = _encode_share_fragment("funcionario", ref_date_iso, func_payload)
        impact_emp = (
            max(
                ZERO,
                desenq_res.comparativo_mei_vs_me.custo_tributario_burocratico_total_me
                - desenq_res.comparativo_mei_vs_me.custo_tributario_total_mei,
            )
            if desenq_res is not None
            else quantize_brl(fat_12m * Decimal("0.06"))
        )
        _add_risk(
            riscos,
            codigo="RISCO_MEI_LIMITE_EMPREGADOS",
            severidade="critico",
            titulo=(
                f"Excesso de empregados para MEI ({inp.quantidade_empregados} > "
                f"{params.mei.max_empregados} permitido em {params.meta.version})"
            ),
            resumo=(
                f"Na tabela {params.meta.version}, o MEI suporta no máximo "
                f"{params.mei.max_empregados} empregado(s). Manter {inp.quantidade_empregados} "
                "exige migração para ME."
            ),
            impacto_brl=impact_emp,
            modulo_origem="funcionario",
            deep_link_fragment=func_frag,
            base_legal="LC nº 123/2006 art. 18-C e LC nº 238/2026",
        )

    # M3: IRPF do MEI no CPF (Lei 15.270/2025)
    irpf_res: IrpfMeiResult | None = None
    if is_mei:
        outros_trib = quantize_brl(sal_clt * Decimal("12")) if inp.possui_emprego_clt else ZERO
        irpf_payload: dict[str, Any] = {
            "atividade": atv_irpf,
            "receita_bruta_anual": _dstr(fat_12m),
            "despesas_comprovadas_anuais": _dstr(despesas_anual),
            "possui_escrituracao_contabil": inp.possui_escrituracao_contabil,
            "outros_rendimentos_tributaveis_anuais": _dstr(outros_trib),
            "contribuicao_previdenciaria_anual": "0.00",
            "dependentes": inp.dependentes_irpf,
            "outras_deducoes_legais_anuais": "0.00",
            "custo_anual_contador_escrituracao": "2400.00",
        }
        irpf_frag = _encode_share_fragment("irpf-mei", ref_date_iso, irpf_payload)
        irpf_res = evaluate_irpf_mei(IrpfMeiInput.model_validate(irpf_payload), params)
        _collect_meta(irpf_res)

        irpf_status: StatusModuloRaioX = "ok"
        if irpf_res.irpf_anual_devido > ZERO:
            sev_irpf: SeveridadeRaioX = (
                "alto" if irpf_res.irpf_anual_devido >= Decimal("3000.00") else "moderado"
            )
            irpf_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_IRPF_MEI_TRIBUTAVEL",
                severidade=sev_irpf,
                titulo="IRPF anual devido sobre lucro tributável no CPF",
                resumo=(
                    f"Parcela tributável do MEI em {format_brl(irpf_res.parcela_tributavel_mei)} "
                    f"gera imposto estimado de {format_brl(irpf_res.irpf_anual_devido)}/ano."
                ),
                impacto_brl=irpf_res.irpf_anual_devido,
                modulo_origem="irpf-mei",
                deep_link_fragment=irpf_frag,
                base_legal="Lei nº 9.249/1995 art. 15, LC nº 123/2006 art. 14 e Lei nº 15.270/2025",
            )
        if (
            irpf_res.escrituracao_contabil_compensa
            and irpf_res.economia_escrituracao_contabil > ZERO
        ):
            _add_economy(
                economias,
                codigo="ECON_IRPF_ESCRITURACAO_CONTABIL",
                titulo="Economia no IRPF com escrituração contábil (DRE)",
                resumo=(
                    "Com escrituração contábil regular, todo o lucro líquido contábil fica isento, "
                    "gerando economia líquida de "
                    f"{format_brl(irpf_res.economia_escrituracao_contabil)}/ano."
                ),
                impacto_brl=irpf_res.economia_escrituracao_contabil,
                modulo_origem="irpf-mei",
                deep_link_fragment=irpf_frag,
                base_legal="Resolução CGSN nº 140/2018 art. 145 § 1º e LC nº 123/2006 art. 14",
            )
        modulos.append(
            RaioXModuloResumo(
                tool_id="irpf-mei",
                titulo="7. MEI no IRPF (CPF)",
                aplicavel=True,
                status=irpf_status,
                indicador_chave=f"IRPF {format_brl(irpf_res.irpf_anual_devido)}",
                resumo=(
                    f"Lucro isento: {format_brl(irpf_res.parcela_isenta_mei)} · "
                    f"Tributável: {format_brl(irpf_res.parcela_tributavel_mei)}"
                ),
                deep_link_fragment=irpf_frag,
            )
        )

    # M4: Conflitos CLT, Seguro-Desemprego & Bolsa Família
    conflitos_res: ConflitosMeiResult | None = None
    if is_mei:
        lucro_mensal_cap = min(
            Decimal("50000.00"),
            max(ZERO, quantize_brl((fat_12m - compras - despesas_anual) / Decimal("12"))),
        )
        renda_outras_fam = _dstr(sal_clt if inp.possui_emprego_clt else ZERO)
        conf_payload: dict[str, Any] = {
            "possui_emprego_clt": inp.possui_emprego_clt,
            "salario_bruto_clt_mensal": _dstr(sal_clt),
            "tipo_mei": tipo_mei_prev,
            "demitido_sem_justa_causa_ou_pedindo_seguro": (
                inp.demitido_sem_justa_causa_ou_pedindo_seguro
            ),
            "mei_teve_faturamento_recente": fat_12m > ZERO,
            "recebe_bolsa_familia": inp.recebe_bolsa_familia,
            "pessoas_na_familia": 3,
            "renda_familiar_outras_fontes_mensal": renda_outras_fam,
            "lucro_mensal_mei_estimado": _dstr(lucro_mensal_cap),
            "socio_titular_outra_empresa": inp.socio_outra_empresa_ou_servidor_federal,
            "possui_filial": False,
            "servidor_publico_federal": False,
            "servidor_estadual_ou_municipal": False,
            "recebe_beneficio_inss_incapacidade_ou_bpc": False,
            "pensionista_ou_aposentado_idade": False,
        }
        conf_frag = _encode_share_fragment("conflitos-mei", ref_date_iso, conf_payload)
        conflitos_res = evaluate_conflitos_mei(
            ConflitosMeiInput.model_validate(conf_payload), params
        )
        _collect_meta(conflitos_res)

        conf_status: StatusModuloRaioX = "ok"
        if not conflitos_res.pode_ser_mei:
            conf_status = "critico"
            impact_imp = (
                desenq_res.estimativa_simples_retroativo
                if desenq_res is not None and desenq_res.estimativa_simples_retroativo > ZERO
                else quantize_brl(fat_12m * Decimal("0.06"))
            )
            _add_risk(
                riscos,
                codigo="RISCO_CONFLITO_IMPEDIMENTO_MEI",
                severidade="critico",
                titulo="Impedimento legal para permanência como MEI",
                resumo=(
                    "Participação societária em outra empresa ou cargo vedado impede opção pelo "
                    "SIMEI, exigindo desenquadramento e apuração no Simples/Presumido."
                ),
                impacto_brl=impact_imp,
                modulo_origem="conflitos-mei",
                deep_link_fragment=conf_frag,
                base_legal="LC nº 123/2006 art. 18-A § 4º e Lei nº 8.112/1990 art. 117",
            )
        if conflitos_res.seguro_desemprego_status != "nao_aplicavel" or (
            conflitos_res.bolsa_familia_status
            in ("regra_protecao_50_pct", "acima_limite_desligamento")
        ):
            if conf_status == "ok":
                conf_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_SEGURO_DESEMPREGO_BOLSA",
                severidade="alto",
                titulo="Risco em benefício assistencial ou Seguro-Desemprego",
                resumo=(
                    "CNPJ MEI ativo pode bloquear Seguro-Desemprego "
                    "(exigindo recurso administrativo com comprovante de inatividade/renda) "
                    "ou reduzir o Bolsa Família."
                ),
                impacto_brl=quantize_brl(params.salario_minimo.valor * Decimal("5")),
                modulo_origem="conflitos-mei",
                deep_link_fragment=conf_frag,
                base_legal="Lei nº 7.998/1990 art. 3º e Res. CODEFAT / Lei nº 14.601/2023",
            )
        elif conflitos_res.status_geral == "atencao" and conf_status == "ok":
            conf_status = "atencao"

        modulos.append(
            RaioXModuloResumo(
                tool_id="conflitos-mei",
                titulo="12. Conflitos CLT & Benefícios",
                aplicavel=True,
                status=conf_status,
                indicador_chave=f"Status: {conflitos_res.status_geral}",
                resumo=(
                    f"Pode ser MEI: {'Sim' if conflitos_res.pode_ser_mei else 'Não'} · "
                    f"SD: {conflitos_res.seguro_desemprego_status}"
                ),
                deep_link_fragment=conf_frag,
            )
        )

    # M5: Previdência MEI & GPS 1910
    prev_res: PrevidenciaMeiResult | None = None
    if is_mei:
        prev_payload: dict[str, Any] = {
            "tipo_mei": tipo_mei_prev,
            "sexo": "feminino",
            "idade_atual": 35,
            "filiado_antes_ec103_2019": True,
            "contribuicoes_em_dia_total": inp.contribuicoes_inss_em_dia_total,
            "meses_sem_contribuir_recentes": inp.meses_sem_contribuir_recentes,
            "meses_das_atrasados_ou_perdoados_lc238": inp.meses_das_atrasados_ou_perdoados_lc238,
            "meses_a_complementar_gps_1910": 12,
            "possui_outra_contribuicao_inss": inp.possui_emprego_clt,
            "salario_contribuicao_externo_mensal": _dstr(sal_clt),
        }
        prev_frag = _encode_share_fragment("previdencia-mei", ref_date_iso, prev_payload)
        prev_res = evaluate_previdencia_mei(
            PrevidenciaMeiInput.model_validate(prev_payload), params
        )
        _collect_meta(prev_res)

        prev_status: StatusModuloRaioX = "ok"
        if prev_res.status_qualidade_segurado in (
            "perda_qualidade_segurado",
            "sem_contribuicoes_validas",
        ):
            prev_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_PERDA_QUALIDADE_SEGURADO_INSS",
                severidade="alto",
                titulo="Risco de perda da qualidade de segurado no INSS",
                resumo=(
                    f"Status '{prev_res.status_qualidade_segurado}' compromete auxílio-doença, "
                    "salário-maternidade e pensão até recomposição da carência em dia."
                ),
                impacto_brl=quantize_brl(params.salario_minimo.valor * Decimal("12")),
                modulo_origem="previdencia-mei",
                deep_link_fragment=prev_frag,
                base_legal="Lei nº 8.213/1991 arts. 15 e 25 e IN PRES/INSS nº 188/2025",
            )
        if inp.meses_das_atrasados_ou_perdoados_lc238 > 0:
            if prev_status == "ok":
                prev_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_MESES_PERDOADOS_NAO_CONTAM_INSS",
                severidade="moderado",
                titulo="Meses atrasados ou perdoados na LC 238 não contam para INSS",
                resumo=(
                    f"{inp.meses_das_atrasados_ou_perdoados_lc238} mês(es) em atraso/remidos "
                    "exigem regularização de contribuição previdenciária para compor carência."
                ),
                impacto_brl=quantize_brl(
                    Decimal(inp.meses_das_atrasados_ou_perdoados_lc238)
                    * params.salario_minimo.valor
                    * Decimal("0.20")
                ),
                modulo_origem="previdencia-mei",
                deep_link_fragment=prev_frag,
                base_legal="LC nº 238/2026 art. 5º e Lei nº 8.212/1991 art. 21 §§ 2º-3º",
            )

        modulos.append(
            RaioXModuloResumo(
                tool_id="previdencia-mei",
                titulo="9. Previdência & INSS MEI",
                aplicavel=True,
                status=prev_status,
                indicador_chave=f"Qualidade: {prev_res.status_qualidade_segurado}",
                resumo=(
                    f"INSS no DAS: {format_brl(prev_res.inss_das_mensal)}/mês · "
                    f"GPS 1910: {format_brl(prev_res.gps_1910_mensal)}/mês"
                ),
                deep_link_fragment=prev_frag,
            )
        )

    # M6: Nanoempreendedor (LC 214/2025) x MEI x ME
    nano_res: NanoempreendedorResult | None = None
    if inp.enquadramento == "mei_geral" and ZERO < fat_12m <= Decimal("81000.00"):
        nano_payload: dict[str, Any] = {
            "atividade": atv_nano,
            "receita_bruta_anual": _dstr(fat_12m),
            "despesas_comprovadas_anuais": _dstr(despesas_anual),
            "precisa_emitir_nf_pj_b2b": inp.pct_vendas_b2b >= Decimal("50.00"),
            "profissao_regulamentada_ou_socio_pj": inp.socio_outra_empresa_ou_servidor_federal,
            "plano_inss_autonomo": "simplificado_11",
            "anexo_me": anexo_all,
            "custo_contabilidade_me_mensal": "250.00",
            "dependentes_irpf": inp.dependentes_irpf,
        }
        nano_frag = _encode_share_fragment("nanoempreendedor", ref_date_iso, nano_payload)
        nano_res = evaluate_nanoempreendedor_mei_me(
            NanoempreendedorInput.model_validate(nano_payload), params
        )
        _collect_meta(nano_res)
        if (
            nano_res.enquadramento_recomendado == "nanoempreendedor_cpf"
            and nano_res.economia_anual_vs_melhor_alternativa_elegivel > ZERO
        ):
            _add_economy(
                economias,
                codigo="ECON_NANOEMPREENDEDOR_2027",
                titulo="Nanoempreendedor (CPF — LC 214/2025) supera MEI na faixa atual",
                resumo=(
                    "Pela receita anual <= 50% do teto MEI e perfil sem exigência B2B, o regime "
                    "Nanoempreendedor gera ganho líquido estimado de "
                    f"{format_brl(nano_res.economia_anual_vs_melhor_alternativa_elegivel)}/ano."
                ),
                impacto_brl=nano_res.economia_anual_vs_melhor_alternativa_elegivel,
                modulo_origem="nanoempreendedor",
                deep_link_fragment=nano_frag,
                base_legal="LC nº 214/2025 art. 9º § 1º",
            )
        modulos.append(
            RaioXModuloResumo(
                tool_id="nanoempreendedor",
                titulo="18. Nanoempreendedor x MEI x ME",
                aplicavel=True,
                status="ok",
                indicador_chave=f"Recomendado: {nano_res.enquadramento_recomendado}",
                resumo=(
                    f"Renda líquida anual: {format_brl(nano_res.renda_liquida_recomendada_anual)}"
                ),
                deep_link_fragment=nano_frag,
            )
        )

    # M7: Otimizador Fator R (>= 28%)
    fator_r_res: FatorRResult | None = None
    if inp.atividade_principal == "servicos_anexo_5_fator_r" and fat_mensal > ZERO:
        folha_12m_est = quantize_brl((folha_emp + pro_labore) * Decimal("12"))
        fr_payload: dict[str, Any] = {
            "faturamento_mensal": _dstr(fat_mensal),
            "rbt12_atual": _dstr(fat_12m),
            "folha_12m_atual": _dstr(folha_12m_est),
            "folha_empregados_mensal": _dstr(folha_emp),
            "pro_labore_atual_mensal": _dstr(pro_labore) if pro_labore > ZERO else None,
            "dependentes_irpf": inp.dependentes_irpf,
        }
        fr_frag = _encode_share_fragment("fator-r", ref_date_iso, fr_payload)
        fator_r_res = evaluate_fator_r_me(FatorRInput.model_validate(fr_payload), params)
        _collect_meta(fator_r_res)

        fr_status: StatusModuloRaioX = "ok"
        if not fator_r_res.ja_atinge_fator_r_atual and fator_r_res.fator_r_compensa:
            fr_status = "atencao"
            _add_risk(
                riscos,
                codigo="RISCO_FATOR_R_ABAIXO_28",
                severidade="alto",
                titulo="Fator R abaixo de 28% mantém tributação no Anexo V (15,5%+)",
                resumo=(
                    f"Folha atual em {_fmt_pct_br(fator_r_res.fator_r_atual_pct)} da receita "
                    "mantém o DAS no Anexo V; ajustar pró-labore ótimo de "
                    f"{format_brl(fator_r_res.pro_labore_otimo_mensal)}/mês destrava Anexo III."
                ),
                impacto_brl=fator_r_res.economia_anual_fator_r,
                modulo_origem="fator-r",
                deep_link_fragment=fr_frag,
                base_legal="LC nº 123/2006 art. 18 § 5º-J e Lei nº 15.270/2025",
            )
            _add_economy(
                economias,
                codigo="ECON_FATOR_R_ANEXO_III",
                titulo="Economia anual com Fator R (Anexo V → Anexo III)",
                resumo=(
                    f"Elevar pró-labore para {format_brl(fator_r_res.pro_labore_otimo_mensal)}/mês "
                    "reduz a carga combinada em "
                    f"{format_brl(fator_r_res.economia_anual_fator_r)}/ano."
                ),
                impacto_brl=fator_r_res.economia_anual_fator_r,
                modulo_origem="fator-r",
                deep_link_fragment=fr_frag,
                base_legal="LC nº 123/2006 art. 18 § 5º-J e Resolução CGSN nº 140/2018",
            )

        modulos.append(
            RaioXModuloResumo(
                tool_id="fator-r",
                titulo="8. Fator R (Anexo V → III)",
                aplicavel=True,
                status=fr_status,
                indicador_chave=f"Fator R: {_fmt_pct_br(fator_r_res.fator_r_atual_pct)}",
                resumo=(
                    f"Anexo recomendado: {fator_r_res.anexo_recomendado} · "
                    f"Economia {format_brl(fator_r_res.economia_anual_fator_r)}/ano"
                ),
                deep_link_fragment=fr_frag,
            )
        )

    me_ou_estouro = (not is_mei) or (desenq_res is not None and desenq_res.status != "regular")

    # M8: Segregação PGDAS-D (Monofásico / ICMS-ST / ISS Retido)
    seg_res: SegregacaoPgdasResult | None = None
    if me_ou_estouro and inp.pct_receita_st_monofasico_ou_iss_retido > ZERO and fat_mensal > ZERO:
        rec_seg = quantize_brl((fat_mensal * inp.pct_receita_st_monofasico_ou_iss_retido) / CEM)
        rec_norm = max(ZERO, quantize_brl(fat_mensal - rec_seg))
        is_com_ind = anexo_all in ("anexo_1", "anexo_2")
        seg_payload: dict[str, Any] = {
            "anexo": anexo_all,
            "rbt12_atual": _dstr(fat_12m),
            "receita_tributacao_normal_mensal": _dstr(rec_norm),
            "receita_monofasico_pis_cofins_mensal": "0.00",
            "receita_icms_st_mensal": _dstr(rec_seg) if is_com_ind else "0.00",
            "receita_monofasico_e_icms_st_mensal": "0.00",
            "receita_iss_retido_mensal": "0.00" if is_com_ind else _dstr(rec_seg),
            "meses_retroativos_recuperacao": 60,
            "taxa_honorarios_recuperacao_pct": "0.00",
        }
        seg_frag = _encode_share_fragment("segregacao-pgdas", ref_date_iso, seg_payload)
        seg_res = evaluate_segregacao_pgdas(
            SegregacaoPgdasInput.model_validate(seg_payload), params
        )
        _collect_meta(seg_res)

        if seg_res.economia_anual > ZERO:
            _add_economy(
                economias,
                codigo="ECON_SEGREGACAO_PGDAS",
                titulo="Segregação PGDAS-D (ST/Monofásico/ISS Retido) + 5 anos",
                resumo=(
                    f"Reduz o DAS em {format_brl(seg_res.economia_anual)}/ano e permite pedir "
                    "restituição retroativa de até "
                    f"{format_brl(seg_res.recuperacao_liquida_estimada)} (60 meses)."
                ),
                impacto_brl=seg_res.economia_anual,
                modulo_origem="segregacao-pgdas",
                deep_link_fragment=seg_frag,
                base_legal=(
                    "LC nº 123/2006 art. 18 § 4º-A I, Res. CGSN 140 art. 25-A e CTN art. 168"
                ),
            )
        modulos.append(
            RaioXModuloResumo(
                tool_id="segregacao-pgdas",
                titulo="16. Segregação PGDAS-D",
                aplicavel=True,
                status="ok",
                indicador_chave=f"Economia {format_brl(seg_res.economia_mensal)}/mês",
                resumo=(f"Recuperação 60m: {format_brl(seg_res.recuperacao_liquida_estimada)}"),
                deep_link_fragment=seg_frag,
            )
        )

    # M9: Simples Nacional vs Lucro Presumido
    svp_res: SimplesVsPresumidoResult | None = None
    if me_ou_estouro and fat_mensal > ZERO:
        pl_svp = pro_labore if pro_labore > ZERO else params.salario_minimo.valor
        svp_payload: dict[str, Any] = {
            "atividade": atv_svp,
            "faturamento_mensal": _dstr(fat_mensal),
            "rbt12_atual": _dstr(fat_12m),
            "folha_mensal_empregados": _dstr(folha_emp),
            "pro_labore_mensal": _dstr(pl_svp),
            "aliquota_iss_municipal_pct": "5.00",
            "aliquota_icms_efetiva_pct": "4.00",
            "aliquota_rat_pct": "2.00",
            "custo_contabilidade_simples_mensal": "250.00",
            "custo_contabilidade_presumido_mensal": "600.00",
        }
        svp_frag = _encode_share_fragment("simples-vs-presumido", ref_date_iso, svp_payload)
        svp_res = evaluate_simples_vs_presumido(
            SimplesVsPresumidoInput.model_validate(svp_payload), params
        )
        _collect_meta(svp_res)

        if svp_res.regime_recomendado == "lucro_presumido" and (
            svp_res.economia_anual_melhor_regime > ZERO
        ):
            _add_economy(
                economias,
                codigo="ECON_MIGRAR_LUCRO_PRESUMIDO",
                titulo="Lucro Presumido supera Simples Nacional no perfil atual",
                resumo=(
                    f"Considerando folha/CPP e alíquotas efetivas, o Lucro Presumido economiza "
                    f"{format_brl(svp_res.economia_anual_melhor_regime)}/ano frente ao Simples."
                ),
                impacto_brl=svp_res.economia_anual_melhor_regime,
                modulo_origem="simples-vs-presumido",
                deep_link_fragment=svp_frag,
                base_legal="Leis nº 9.249/1995, 9.430/1996 e 9.718/1998 vs. LC nº 123/2006",
            )
        elif svp_res.regime_recomendado == "simples_nacional" and (
            svp_res.economia_anual_melhor_regime > ZERO
        ):
            _add_economy(
                economias,
                codigo="ECON_REGIME_ME_DESTINO_OTIMO",
                titulo="Permanecer no Simples Nacional é mais econômico que Presumido",
                resumo=(
                    f"O {svp_res.simples_nacional.anexo_aplicado} economiza "
                    f"{format_brl(svp_res.economia_anual_melhor_regime)}/ano comparado ao Lucro "
                    "Presumido."
                ),
                impacto_brl=svp_res.economia_anual_melhor_regime,
                modulo_origem="simples-vs-presumido",
                deep_link_fragment=svp_frag,
                base_legal="LC nº 123/2006 art. 18 e Anexo aplicável",
            )

        modulos.append(
            RaioXModuloResumo(
                tool_id="simples-vs-presumido",
                titulo="17. Simples x Lucro Presumido",
                aplicavel=True,
                status="ok",
                indicador_chave=f"Melhor: {svp_res.regime_recomendado}",
                resumo=(
                    f"Simples {format_brl(svp_res.simples_nacional.custo_total_mensal)}/mês "
                    f"x Presumido {format_brl(svp_res.lucro_presumido.custo_total_mensal)}/mês"
                ),
                deep_link_fragment=svp_frag,
            )
        )

    # M10: Reforma Tributária ME (DAS vs Híbrido IBS/CBS)
    reforma_res: ReformaTributariaMeResult | None = None
    if me_ou_estouro and fat_mensal > ZERO:
        ref_payload: dict[str, Any] = {
            "anexo": anexo_me_dest,
            "faturamento_mensal": _dstr(fat_mensal),
            "rbt12_atual": _dstr(fat_12m),
            "percentual_vendas_b2b": _dstr(inp.pct_vendas_b2b),
            "percentual_insumos_com_credito": "25.00",
            "fase_reforma": "vigente_2027_2028",
            "aliquota_iva_personalizada_pct": None,
            "custo_contabilidade_extra_hibrido_mensal": "350.00",
        }
        ref_frag = _encode_share_fragment("reforma-tributaria", ref_date_iso, ref_payload)
        reforma_res = evaluate_reforma_tributaria_me(
            ReformaTributariaMeInput.model_validate(ref_payload), params
        )
        _collect_meta(reforma_res)

        if (
            reforma_res.regime_recomendado == "simples_hibrido_fora_das"
            and reforma_res.saldo_competitivo_b2b_anual > ZERO
        ):
            _add_economy(
                economias,
                codigo="ECON_REFORMA_HIBRIDO_B2B",
                titulo="Opção Híbrida IBS/CBS melhora competitividade B2B",
                resumo=(
                    f"Com {_fmt_pct_br(inp.pct_vendas_b2b)} B2B, recolher IBS/CBS por fora gera "
                    "saldo competitivo de "
                    f"{format_brl(reforma_res.saldo_competitivo_b2b_anual)}/ano."
                ),
                impacto_brl=reforma_res.saldo_competitivo_b2b_anual,
                modulo_origem="reforma-tributaria",
                deep_link_fragment=ref_frag,
                base_legal="EC nº 132/2023, LC nº 214/2025 e Res. CGSN nº 190/2026",
            )
        modulos.append(
            RaioXModuloResumo(
                tool_id="reforma-tributaria",
                titulo="10. Reforma 2027 (IBS/CBS)",
                aplicavel=True,
                status="ok",
                indicador_chave=f"Recomendado: {reforma_res.regime_recomendado}",
                resumo=(
                    f"Saldo competitivo B2B: "
                    f"{format_brl(reforma_res.saldo_competitivo_b2b_anual)}/ano"
                ),
                deep_link_fragment=ref_frag,
            )
        )

    # M11: Exportação de Serviços MEI & ME
    exp_res: ExportacaoServicosResult | None = None
    if inp.exporta_servicos and fat_mensal >= Decimal("1.00"):
        porte_exp: PorteExportacao = (
            "mei"
            if is_mei
            else (
                "me_anexo_5"
                if inp.atividade_principal == "servicos_anexo_5_fator_r"
                else "me_anexo_3"
            )
        )
        valor_usd = quantize_brl(fat_mensal / Decimal("5.80"))
        exp_payload: dict[str, Any] = {
            "porte": porte_exp,
            "ocupacao_consulta": cnae_query,
            "moeda": "USD",
            "valor_mensal_moeda_estrangeira": _dstr(valor_usd),
            "cotacao_cambio": "5.80",
            "spread_cambio_pct": "1.00",
            "tarifa_fixa_remessa_brl": "0.00",
            "iof_cambio_pct": "0.00",
            "resultado_verificado_no_exterior": True,
            "rbt12_atual": _dstr(fat_12m),
            "pro_labore_mensal": _dstr(pro_labore) if pro_labore > ZERO else None,
            "custo_contabilidade_mensal": "0.00" if is_mei else "350.00",
        }
        exp_frag = _encode_share_fragment("exportacao-servicos", ref_date_iso, exp_payload)
        exp_res = evaluate_exportacao_servicos(
            ExportacaoServicosInput.model_validate(exp_payload), params, catalog
        )
        _collect_meta(exp_res)

        if exp_res.economia_tributaria_exportacao_anual > ZERO:
            _add_economy(
                economias,
                codigo="ECON_EXPORTACAO_ISENCAO_DAS",
                titulo="Segregação de exportação de serviços (ISENTO ISS/PIS/COFINS)",
                resumo=(
                    f"Aplicando imunidade/isenção para resultado no exterior, a economia no DAS é "
                    f"de {format_brl(exp_res.economia_tributaria_exportacao_anual)}/ano."
                ),
                impacto_brl=exp_res.economia_tributaria_exportacao_anual,
                modulo_origem="exportacao-servicos",
                deep_link_fragment=exp_frag,
                base_legal="LC nº 116/2003 art. 2º e LC nº 123/2006 art. 18 § 14",
            )
        modulos.append(
            RaioXModuloResumo(
                tool_id="exportacao-servicos",
                titulo="11. Exportação de Serviços",
                aplicavel=True,
                status="atencao" if exp_res.ocupacao_vedada_mei else "ok",
                indicador_chave=(
                    f"Economia {format_brl(exp_res.economia_tributaria_exportacao_anual)}/ano"
                ),
                resumo=(
                    f"Alíquota exportação: {_fmt_pct_br(exp_res.aliquota_efetiva_exportacao_pct)}"
                ),
                deep_link_fragment=exp_frag,
            )
        )

    # M12: Vender para o Governo (Compras Públicas / Contrata+Brasil)
    gov_res: ComprasPublicasResult | None = None
    if inp.vende_para_governo:
        porte_gov: Literal["mei", "mei_caminhoneiro", "me", "epp"] = (
            "mei_caminhoneiro"
            if inp.enquadramento == "mei_caminhoneiro"
            else ("mei" if is_mei else "me")
        )
        obj_gov = (
            "bens_comuns"
            if inp.atividade_principal in ("comercio", "industria", "transporte_cargas")
            else "servicos_comuns"
        )
        gov_payload: dict[str, Any] = {
            "porte_empresa": porte_gov,
            "categoria_mei": cat_mei,
            "objeto": obj_gov,
            "modalidade": "nao_sei",
            "valor_estimado_item_ou_contrato": "30000.00",
            "faturamento_acumulado_ano": _dstr(fat_12m),
            "meses_atividade_no_ano": inp.meses_atividade_no_ano,
            "custo_execucao_estimado": "0.00",
            "objeto_divisivel_bens": False,
        }
        gov_frag = _encode_share_fragment("compras-publicas", ref_date_iso, gov_payload)
        gov_res = evaluate_compras_publicas_mei(
            ComprasPublicasInput.model_validate(gov_payload), params
        )
        _collect_meta(gov_res)

        if gov_res.enquadra_exclusivo_mei_art48_iv or gov_res.enquadra_exclusivo_me_epp_art48_i:
            _add_economy(
                economias,
                codigo="ECON_COMPRAS_PUBLICAS_EXCLUSIVO",
                titulo="Elegibilidade a editais exclusivos e Contrata+Brasil",
                resumo=(
                    "Perfil habilitado às faixas exclusivas do art. 48 LC 123/2006 e "
                    "Contrata+Brasil (referência R$ 4.500,00 de margem sobre contrato de R$ 30k)."
                ),
                impacto_brl=Decimal("4500.00"),
                modulo_origem="compras-publicas",
                deep_link_fragment=gov_frag,
                base_legal="Lei nº 14.133/2021 e LC nº 123/2006 art. 48 I/IV (LC 238/2026)",
            )
        gov_status: StatusModuloRaioX = (
            "atencao"
            if gov_res.impacto_teto_mei in ("excede_ate_20_porcento", "desenquadramento_retroativo")
            else "ok"
        )
        ind_gov = f"Contrata+Brasil: {'Sim' if gov_res.elegivel_contratamais_brasil else 'Não'}"
        modulos.append(
            RaioXModuloResumo(
                tool_id="compras-publicas",
                titulo="6. Compras Públicas & PNCP",
                aplicavel=True,
                status=gov_status,
                indicador_chave=ind_gov,
                resumo=gov_res.rota_recomendada,
                deep_link_fragment=gov_frag,
            )
        )

    # M13: Parcelamento de Dívidas & Exclusão
    parc_res: ParcelamentoDividasResult | None = None
    if divida_das > ZERO:
        folha_parc_cap = min(Decimal("200000.00"), quantize_brl(folha_emp + pro_labore))
        fat_parc_est = fat_mensal if fat_mensal > ZERO else Decimal("10000.00")
        parc_payload: dict[str, Any] = {
            "porte": "mei" if is_mei else "me",
            "valor_principal_das": _dstr(divida_das),
            "dias_atraso": 180,
            "selic_anual_pct": None,
            "inscrito_divida_ativa_pgfn": False,
            "capacidade_pagamento_pgfn": "c_baixa",
            "recebeu_termo_exclusao": inp.recebeu_termo_exclusao,
            "faturamento_mensal_atual": _dstr(fat_parc_est),
            "atividade_empresa": atv_svp,
            "folha_mensal_total": _dstr(folha_parc_cap),
            "aliquota_iss_ou_icms_pct": "5.00",
        }
        parc_frag = _encode_share_fragment("parcelamento-dividas", ref_date_iso, parc_payload)
        parc_res = evaluate_parcelamento_dividas(
            ParcelamentoDividasInput.model_validate(parc_payload), params
        )
        _collect_meta(parc_res)

        if inp.recebeu_termo_exclusao:
            _add_risk(
                riscos,
                codigo="RISCO_TERMO_EXCLUSAO_SIMPLES",
                severidade="critico",
                titulo="Termo de Exclusão do Simples Nacional (prazo de 30 dias)",
                resumo=(
                    "A não regularização no prazo legal provoca exclusão de ofício com salto "
                    "tributário anual estimado de "
                    f"{format_brl(parc_res.salto_tributario_anual_exclusao)}."
                ),
                impacto_brl=parc_res.salto_tributario_anual_exclusao,
                modulo_origem="parcelamento-dividas",
                deep_link_fragment=parc_frag,
                base_legal="LC nº 123/2006 arts. 17 V e 29-31",
            )
            parc_status: StatusModuloRaioX = "critico"
        else:
            _add_risk(
                riscos,
                codigo="RISCO_DIVIDA_DAS_ATRASO",
                severidade="alto",
                titulo="Débitos de DAS em atraso expõem CNPJ a exclusão futura",
                resumo=(
                    "Dívida consolidada estimada em "
                    f"{format_brl(parc_res.divida_consolidada_total)}; "
                    "inadimplência recorrente bloqueia CND e motiva Termo de Exclusão."
                ),
                impacto_brl=parc_res.salto_tributario_anual_exclusao,
                modulo_origem="parcelamento-dividas",
                deep_link_fragment=parc_frag,
                base_legal="LC nº 123/2006 art. 21 §§ 15-24 e Lei nº 9.430/1996 art. 61",
            )
            parc_status = "atencao"

        if parc_res.economia_maxima_estimada > ZERO:
            _add_economy(
                economias,
                codigo="ECON_PARCELAMENTO_TRANSACAO_PGFN",
                titulo="Desconto em transação/parcelamento PGFN frente à cobrança cheia",
                resumo=(
                    f"Modalidade recomendada ({parc_res.modalidade_recomendada}) pode abater até "
                    f"{format_brl(parc_res.economia_maxima_estimada)} em multas/juros."
                ),
                impacto_brl=parc_res.economia_maxima_estimada,
                modulo_origem="parcelamento-dividas",
                deep_link_fragment=parc_frag,
                base_legal="Lei nº 13.988/2020 (Transação Tributária PGFN)",
            )

        modulos.append(
            RaioXModuloResumo(
                tool_id="parcelamento-dividas",
                titulo="20. Dívidas DAS & Exclusão",
                aplicavel=True,
                status=parc_status,
                indicador_chave=f"Consolidado: {format_brl(parc_res.divida_consolidada_total)}",
                resumo=f"Recomendado: {parc_res.modalidade_recomendada}",
                deep_link_fragment=parc_frag,
            )
        )

    # M14: Calendário de Obrigações (sempre executado)
    cal_payload: dict[str, Any] = {
        "porte_perfil": inp.enquadramento,
        "ano_calendario": ano_cal,
        "possui_empregado": inp.quantidade_empregados > 0,
        "atividade_comercio_icms": inp.atividade_principal
        in ("comercio", "industria", "transporte_cargas"),
        "atividade_servicos_iss": inp.atividade_principal
        not in ("comercio", "industria", "transporte_cargas"),
        "optante_hibrido_ibs_cbs": False,
        "vende_para_governo": inp.vende_para_governo,
        "sujeito_fator_r": inp.atividade_principal == "servicos_anexo_5_fator_r",
        "possui_perdao_lc238": is_mei and inp.meses_das_atrasados_ou_perdoados_lc238 > 0,
        "dias_antecedencia_alerta": 3,
        "incluir_alerta_vespera": True,
    }
    cal_frag = _encode_share_fragment("calendario-obrigacoes", ref_date_iso, cal_payload)
    cal_res: CalendarioObrigacoesResult = evaluate_calendario_obrigacoes(
        CalendarioObrigacoesInput.model_validate(cal_payload), params
    )
    _collect_meta(cal_res)

    if cal_res.eventos_criticos > 0:
        _add_risk(
            riscos,
            codigo="RISCO_OBRIGACOES_DET_NFSE_2027",
            severidade="baixo",
            titulo="Agenda de obrigações críticas (DAS, DASN/DEFIS, DET & NFS-e)",
            resumo=(
                f"{cal_res.eventos_criticos} marco(s) crítico(s) em {cal_res.ano_calendario} "
                "(multa mínima por atraso na declaração: "
                f"{format_brl(cal_res.multa_minima_declaracao_atraso)})."
            ),
            impacto_brl=cal_res.multa_minima_declaracao_atraso,
            modulo_origem="calendario-obrigacoes",
            deep_link_fragment=cal_frag,
            base_legal="Res. CGSN nº 140/2018 e Decreto nº 11.905/2024 (DET)",
        )
    ind_cal = f"{cal_res.total_eventos} eventos ({cal_res.eventos_criticos} críticos)"
    modulos.append(
        RaioXModuloResumo(
            tool_id="calendario-obrigacoes",
            titulo="23. Calendário .ics, DET & NFS-e",
            aplicavel=True,
            status="ok",
            indicador_chave=ind_cal,
            resumo=f"DAS-MEI ref.: {format_brl(cal_res.das_mensal_estimado_mei)}/mês",
            deep_link_fragment=cal_frag,
        )
    )

    # Ranqueamento determinístico
    todos_riscos = sorted(
        riscos,
        key=lambda x: (
            -_SEVERIDADE_RANK[x.severidade],
            -_centavos(x.impacto_financeiro_anual_brl),
            x.codigo,
        ),
    )
    todas_economias = sorted(
        economias,
        key=lambda x: (
            -_centavos(x.impacto_financeiro_anual_brl),
            -_SEVERIDADE_RANK[x.severidade],
            x.codigo,
        ),
    )

    top_3_riscos = todos_riscos[:3]
    top_3_economias = todas_economias[:3]

    risco_top3_brl = quantize_brl(sum((r.impacto_financeiro_anual_brl for r in top_3_riscos), ZERO))
    econ_top3_brl = quantize_brl(
        sum((e.impacto_financeiro_anual_brl for e in top_3_economias), ZERO)
    )

    score = 100
    for r in todos_riscos:
        score -= _SEVERIDADE_DEDUCTION[r.severidade]
    score = max(0, min(100, score))

    has_crit = any(r.severidade == "critico" for r in todos_riscos)
    has_alto = any(r.severidade == "alto" for r in todos_riscos)
    if has_crit or score < 50:
        saude_geral: SaudeGeralRaioX = "critico"
    elif has_alto or score < 80:
        saude_geral = "atencao"
    else:
        saude_geral = "saudavel"

    # Prazos deduplicados
    seen_prazos: set[tuple[str, str]] = set()
    prazos_unicos: list[StatutoryDeadline] = []
    for p in sub_prazos:
        key = (p.descricao, p.data_limite.isoformat() if p.data_limite else "")
        if key not in seen_prazos:
            seen_prazos.add(key)
            prazos_unicos.append(p)
    proximos_prazos = prazos_unicos[:6]

    # Citações deduplicadas (baseline + módulos)
    base_cits = [
        LegalCitation(
            norma="LC nº 123/2006",
            dispositivo="arts. 18, 18-A, 18-B, 18-C, 29-31 e 48",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo="Estatuto Nacional da Microempresa, EPP e Microempreendedor Individual.",
        ),
        LegalCitation(
            norma="LC nº 238/2026 e Res. CGSN nº 190/195/196/198/2026",
            dispositivo="Transição 2026-2028 e reforma tributária do Simples/MEI",
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
            resumo=(
                "Parâmetros versionados de teto, 2 empregados, perdão federal e opções híbridas."
            ),
        ),
    ]
    seen_cits: set[tuple[str, str]] = set()
    fundamento_legal: list[LegalCitation] = []
    for cit in [*base_cits, *sub_citations]:
        ck = (cit.norma, cit.dispositivo)
        if ck not in seen_cits:
            seen_cits.add(ck)
            fundamento_legal.append(cit)
        if len(fundamento_legal) >= 12:
            break

    # Passos práticos consolidados
    seen_acoes: set[str] = set()
    passos_praticos: list[ActionStep] = []
    if top_3_riscos:
        for r in top_3_riscos:
            passos_praticos.append(
                ActionStep(
                    ordem=len(passos_praticos) + 1,
                    canal=f"Módulo mei-br ({r.modulo_origem})",
                    acao=f"Tratar risco [{r.severidade.upper()}]: {r.titulo}",
                    documentos_sugeridos=[r.base_legal],
                    url_oficial=f"https://vstiago.github.io/mei-br/{r.deep_link_fragment}",
                )
            )
    if top_3_economias:
        for e in top_3_economias:
            passos_praticos.append(
                ActionStep(
                    ordem=len(passos_praticos) + 1,
                    canal=f"Módulo mei-br ({e.modulo_origem})",
                    acao=(
                        f"Capturar economia de {format_brl(e.impacto_financeiro_anual_brl)}/ano: "
                        f"{e.titulo}"
                    ),
                    documentos_sugeridos=[e.base_legal],
                    url_oficial=f"https://vstiago.github.io/mei-br/{e.deep_link_fragment}",
                )
            )
    for st in sub_steps:
        if len(passos_praticos) >= 10:
            break
        if st.acao not in seen_acoes:
            seen_acoes.add(st.acao)
            passos_praticos.append(
                ActionStep(
                    ordem=len(passos_praticos) + 1,
                    canal=st.canal,
                    acao=st.acao,
                    documentos_sugeridos=st.documentos_sugeridos,
                    url_oficial=st.url_oficial,
                )
            )

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Diagnóstico calculado com parâmetros provisórios ({params.meta.version}, vigência "
            f"{ref_date_iso}). Confirme sanção/vigência final antes de alterar enquadramento."
        )
    if saude_geral == "critico":
        alertas.append(
            f"ATENÇÃO CRÍTICA: Score {score}/100 com {len(todos_riscos)} risco(s) apontado(s). "
            "Priorize os Top 3 Riscos Urgentes para evitar exclusão retroativa ou multas."
        )
    elif saude_geral == "atencao":
        alertas.append(
            f"Estado de atenção (Score {score}/100): acompanhe prazos fiscais e avalie as "
            "economias identificadas antes do próximo fechamento de competência."
        )
    else:
        alertas.append(
            f"Saúde fiscal regular (Score {score}/100): mantenha DAS, DET e Relatório Mensal "
            "em dia e monitore periodicamente os limites anuais."
        )
    if (
        inp.pct_receita_st_monofasico_ou_iss_retido > ZERO
        and is_mei
        and desenq_res is not None
        and desenq_res.status == "regular"
    ):
        alertas.append(
            "No MEI regular o DAS é fixo, portanto a segregação PGDAS-D passa a gerar "
            "economia direta apenas em caso de migração ou desenquadramento para ME."
        )

    linhas_minuta = [
        "DOSSIE UNIFICADO RAIO-X MEI/ME (ZERO-PII) — ENCAMINHAMENTO AO CONTADOR",
        "Identificacao: [PREENCHER NOME/RAZAO SOCIAL E CNPJ APENAS FORA DA FERRAMENTA]",
        (
            f"Tabela normativa: {params.meta.version} (ref. {ref_date_iso}) | "
            f"Perfil: {_ENQUADRAMENTO_LABELS[inp.enquadramento]} | "
            f"Atividade: {_ATIVIDADE_LABELS[inp.atividade_principal]}"
        ),
        (
            f"Receita bruta 12m: {format_brl(fat_12m)} ({format_brl(fat_mensal)}/mes) | "
            f"Compras/ano: {format_brl(compras)} | Despesas/ano: {format_brl(despesas_anual)}"
        ),
        (
            f"Score Saude Fiscal: {score}/100 ({saude_geral.upper()}) | "
            f"Modulos executados: {len(modulos)} | Riscos: {len(todos_riscos)} | "
            f"Economias: {len(todas_economias)}"
        ),
        "",
        "TOP 3 RISCOS URGENTES:",
    ]
    if top_3_riscos:
        for idx, r in enumerate(top_3_riscos, start=1):
            linhas_minuta.append(
                f"{idx}. [{r.severidade.upper()}] {r.titulo} — Impacto est.: "
                f"{format_brl(r.impacto_financeiro_anual_brl)} ({r.base_legal})"
            )
    else:
        linhas_minuta.append("1. Nenhum risco critico ou alto identificado nos dados informados.")

    linhas_minuta.append("")
    linhas_minuta.append("TOP 3 ECONOMIAS IMEDIATAS EM R$:")
    if top_3_economias:
        for idx, e in enumerate(top_3_economias, start=1):
            linhas_minuta.append(
                f"{idx}. {e.titulo} — Ganho est.: "
                f"{format_brl(e.impacto_financeiro_anual_brl)}/ano ({e.base_legal})"
            )
    else:
        linhas_minuta.append(
            "1. Nenhuma economia tributaria adicional identificada para os parametros atuais."
        )

    linhas_minuta.append("")
    linhas_minuta.append(
        "AVISO: Dossie sintetico gerado offline sem envio ou coleta de PII. "
        "Conferir no e-CAC/PGMEI."
    )

    return RaioXResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        data_referencia_utilizada=ref_date_iso,
        enquadramento=inp.enquadramento,
        atividade_principal=inp.atividade_principal,
        faturamento_12m=fat_12m,
        faturamento_mensal_medio=fat_mensal,
        score_saude_fiscal=score,
        saude_geral=saude_geral,
        total_modulos_executados=len(modulos),
        total_riscos_identificados=len(todos_riscos),
        total_economias_identificadas=len(todas_economias),
        risco_financeiro_anual_top3=risco_top3_brl,
        economia_potencial_anual_top3=econ_top3_brl,
        top_3_riscos=top_3_riscos,
        top_3_economias=top_3_economias,
        todos_riscos=todos_riscos,
        todas_economias=todas_economias,
        modulos=modulos,
        proximos_prazos_criticos=proximos_prazos,
        minuta_dossie_contador="\n".join(linhas_minuta),
        alertas=alertas,
        prazos=prazos_unicos[:12],
        passos_praticos=passos_praticos,
        fundamento_legal=fundamento_legal,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_raio_x"]
