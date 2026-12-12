"""Ferramenta 16: Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido) + 5 Anos."""

from __future__ import annotations

from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import CEM, ZERO, format_brl, quantize_brl
from mei_br.models import (
    AnexoSimplesTodos,
    ParcelaSegregacaoPgdas,
    SegregacaoPgdasInput,
    SegregacaoPgdasResult,
)
from mei_br.params import SimplesFaixa, StatutoryParams

_ANEXO_LABELS: dict[AnexoSimplesTodos, str] = {
    "anexo_1": "Anexo I (Comércio)",
    "anexo_2": "Anexo II (Indústria)",
    "anexo_3": "Anexo III (Serviços)",
    "anexo_4": "Anexo IV (Serviços c/ CPP fora do DAS)",
    "anexo_5": "Anexo V (Serviços Fator R < 28%)",
}


def _select_simples_bracket_all(
    rbt12: Decimal,
    anexo: AnexoSimplesTodos,
    params: StatutoryParams,
) -> tuple[int, SimplesFaixa]:
    sn = params.simples_nacional
    brackets_map: dict[AnexoSimplesTodos, list[SimplesFaixa]] = {
        "anexo_1": sn.anexo_1_faixas,
        "anexo_2": sn.anexo_2_faixas,
        "anexo_3": sn.anexo_3_faixas,
        "anexo_4": sn.anexo_4_faixas,
        "anexo_5": sn.anexo_5_faixas,
    }
    brackets = brackets_map[anexo]
    for idx, faixa in enumerate(brackets, start=1):
        if rbt12 <= faixa.limite:
            return idx, faixa
    return len(brackets), brackets[-1]


def _fmt_pct_br(value: Decimal) -> str:
    return f"{quantize_brl(value)}".replace(".", ",") + "%"


def evaluate_segregacao_pgdas(
    inp: SegregacaoPgdasInput,
    params: StatutoryParams,
) -> SegregacaoPgdasResult:
    """Calcula a economia de segregação PGDAS-D (monofásicos, ICMS-ST, ISS retido) e 60 meses."""
    sn = params.simples_nacional

    rec_normal = quantize_brl(inp.receita_tributacao_normal_mensal)
    rec_mono = quantize_brl(inp.receita_monofasico_pis_cofins_mensal)
    rec_st = quantize_brl(inp.receita_icms_st_mensal)
    rec_ambos = quantize_brl(inp.receita_monofasico_e_icms_st_mensal)
    rec_iss_ret = quantize_brl(inp.receita_iss_retido_mensal)

    fat_total = quantize_brl(rec_normal + rec_mono + rec_st + rec_ambos + rec_iss_ret)
    rbt12 = (
        quantize_brl(inp.rbt12_atual)
        if inp.rbt12_atual is not None
        else quantize_brl(fat_total * Decimal("12"))
    )

    faixa_num, faixa = _select_simples_bracket_all(rbt12, inp.anexo, params)
    acima_sublimite = rbt12 > sn.sublimite_iss_icms

    das_anual_rbt12 = max(ZERO, quantize_brl(rbt12 * faixa.aliquota) - faixa.deducao)
    aliq_efetiva_sem_pct = quantize_brl((das_anual_rbt12 * CEM) / rbt12)
    das_sem_total = quantize_brl((fat_total * das_anual_rbt12) / rbt12)

    is_comercio_ind = inp.anexo in ("anexo_1", "anexo_2")
    is_servicos = not is_comercio_ind

    rep_pis = faixa.pis_cofins_reparticao
    rep_icms_iss = faixa.icms_iss_reparticao
    rep_ambos = rep_pis + rep_icms_iss

    rep_pis_pct = quantize_brl(rep_pis * CEM)
    rep_icms_iss_pct = quantize_brl(rep_icms_iss * CEM)

    zero_rep = Decimal("0.0000")
    specs: list[
        tuple[
            str,
            str,
            Decimal,
            bool,
            Decimal,
        ]
    ] = [
        ("normal", "Tributação normal integral", rec_normal, True, zero_rep),
        (
            "monofasico_pis_cofins",
            "Monofásico PIS/COFINS",
            rec_mono,
            is_comercio_ind,
            rep_pis if is_comercio_ind else zero_rep,
        ),
        (
            "icms_st",
            "Substituição Tributária (ICMS-ST)",
            rec_st,
            is_comercio_ind,
            rep_icms_iss if is_comercio_ind else zero_rep,
        ),
        (
            "monofasico_e_icms_st",
            "Monofásico PIS/COFINS + ICMS-ST",
            rec_ambos,
            is_comercio_ind,
            rep_ambos if is_comercio_ind else zero_rep,
        ),
        (
            "iss_retido",
            "Serviços com ISS retido na fonte",
            rec_iss_ret,
            is_servicos,
            rep_icms_iss if is_servicos else zero_rep,
        ),
    ]

    parcelas: list[ParcelaSegregacaoPgdas] = []
    economia_mensal = ZERO

    for codigo, desc, rec, aplicavel, reducao in specs:
        if rec <= ZERO:
            continue
        das_bruto_p = quantize_brl((rec * das_anual_rbt12) / rbt12)
        econ_p = quantize_brl(das_bruto_p * reducao)
        das_seg_p = max(ZERO, quantize_brl(das_bruto_p - econ_p))
        aliq_p_pct = quantize_brl((das_seg_p * CEM) / rec)
        red_pct = quantize_brl(reducao * CEM)
        economia_mensal = quantize_brl(economia_mensal + econ_p)
        parcelas.append(
            ParcelaSegregacaoPgdas(
                codigo=codigo,  # type: ignore[arg-type]
                descricao=desc,
                receita_mensal=rec,
                aplicavel_ao_anexo=aplicavel,
                reducao_reparticao_pct=red_pct,
                das_sem_segregacao_mensal=das_bruto_p,
                das_com_segregacao_mensal=das_seg_p,
                economia_mensal=econ_p,
                aliquota_efetiva_parcela_pct=aliq_p_pct,
            )
        )

    das_com_total = max(ZERO, quantize_brl(das_sem_total - economia_mensal))
    aliq_efetiva_com_pct = quantize_brl((das_com_total * CEM) / fat_total)
    reducao_carga_pct = (
        quantize_brl((economia_mensal * CEM) / das_sem_total) if das_sem_total > ZERO else ZERO
    )
    economia_anual = quantize_brl(economia_mensal * Decimal("12"))
    recup_bruta = quantize_brl(economia_mensal * Decimal(inp.meses_retroativos_recuperacao))
    taxa_hon = quantize_brl(inp.taxa_honorarios_recuperacao_pct)
    honorarios = quantize_brl((recup_bruta * taxa_hon) / CEM)
    recup_liq = max(ZERO, quantize_brl(recup_bruta - honorarios))

    alertas: list[str] = []
    if not is_comercio_ind and (rec_mono > ZERO or rec_st > ZERO or rec_ambos > ZERO):
        alertas.append(
            "PARCELA INCOMPATÍVEL COM O ANEXO DE SERVIÇOS: receitas de PIS/COFINS monofásico "
            "e ICMS-ST aplicam-se apenas a revenda/indústria (Anexos I e II). Essas parcelas foram "
            "mantidas com tributação integral nesta simulação."
        )
    if not is_servicos and rec_iss_ret > ZERO:
        alertas.append(
            "ISS RETIDO EM ANEXO DE COMÉRCIO/INDÚSTRIA: segregação de ISS retido na fonte "
            "aplica-se apenas a serviços (Anexos III, IV e V). Para mercadorias sujeitas a ST, "
            "utilize o campo ICMS-ST."
        )
    if inp.anexo == "anexo_4":
        alertas.append(
            "ANEXO IV (CPP FORA DO DAS): além do DAS apurado no PGDAS-D, o Anexo IV exige "
            "recolhimento à parte de 20% de INSS patronal + RAT sobre pró-labore e folha "
            "(LC nº 123/2006, art. 18 § 5º-C). A segregação de ISS retido reduz apenas a parcela "
            "de ISS dentro do DAS."
        )
    if acima_sublimite:
        alertas.append(
            f"SUBLIMITE ESTADUAL/MUNICIPAL ({format_brl(sn.sublimite_iss_icms)}): acima da "
            "5ª faixa, ICMS e ISS já são apurados fora do DAS (repartição ICMS/ISS = 0% dentro do "
            "PGDAS-D), restando apenas a segregação de PIS/COFINS monofásico."
        )
    if economia_mensal == ZERO:
        alertas.append(
            "NENHUMA REDUÇÃO APLICÁVEL NO CENÁRIO INFORMADO: verifique o Anexo selecionado e "
            "os campos de receita segregada (monofásico, ICMS-ST ou ISS retido)."
        )

    if is_comercio_ind:
        alertas.append(
            "Auditoria de NCM e CSOSN: garanta que apenas mercadorias classificadas com NCM "
            "monofásico (ex.: bebidas frias, autopeças, farmácia/perfumaria, pet/ração) ou "
            "ICMS-ST (CSOSN 500 na NF-e/NFC-e) sejam segregadas no PGDAS-D."
        )
    else:
        alertas.append(
            "Comprovação de ISS Retido: a dedução do ISS no PGDAS-D exige que o tomador do "
            "serviço tenha retido o ISS na NFS-e/contrato conforme art. 6º da LC nº 116/2003."
        )

    alertas.append(
        f"Estimativa retroativa ({inp.meses_retroativos_recuperacao} meses): projeta a economia "
        "mensal atual para trás; na prática exige conferência NCM/NFS-e e retificação mensal no "
        "PGDAS-D competência a competência (CTN art. 168 — janela de 5 anos)."
    )

    anexo_label = _ANEXO_LABELS[inp.anexo]
    minuta_contador = "\n".join(
        [
            "ASSUNTO: Auditoria de Segregação PGDAS-D (Monofásicos / ICMS-ST / ISS Retido) e "
            "Recuperação de 5 Anos",
            "",
            "Ao(À) Contador(a) Responsável — [NOME DO RESPONSÁVEL] / CNPJ [CNPJ DA EMPRESA]",
            "",
            f"Solicito revisão do enquadramento no PGDAS-D para o {anexo_label} (faixa {faixa_num},"
            f" RBT12 de {format_brl(rbt12)}, alíquota efetiva cheia "
            f"{_fmt_pct_br(aliq_efetiva_sem_pct)}):",
            f"- Faturamento mensal analisado: {format_brl(fat_total)}",
            f"- Receita normal tributada integralmente: {format_brl(rec_normal)}",
            f"- Monofásico PIS/COFINS: {format_brl(rec_mono)} | ICMS-ST: {format_brl(rec_st)} | "
            f"Ambos: {format_brl(rec_ambos)} | ISS retido: {format_brl(rec_iss_ret)}",
            f"- DAS mensal estimado sem segregação: {format_brl(das_sem_total)} -> com segregação: "
            f"{format_brl(das_com_total)} (alíquota média {_fmt_pct_br(aliq_efetiva_com_pct)})",
            f"- Economia mensal estimada: {format_brl(economia_mensal)} "
            f"({format_brl(economia_anual)}/ano)",
            f"- Potencial retroativo em {inp.meses_retroativos_recuperacao} meses: bruto "
            f"{format_brl(recup_bruta)} / líquido estimado {format_brl(recup_liq)}",
            "",
            "Pedidos objetivos:",
            "1. Auditar cadastro de NCMs (revenda monofásica PIS/COFINS e ICMS-ST CSOSN 500) ou "
            "NFS-e com ISS retido na fonte;",
            "2. Parametrizar a segregação correta nas próximas apurações mensais do PGDAS-D;",
            "3. Verificar competências pagas a maior nos últimos 60 meses para retificação do "
            "PGDAS-D e Pedido Eletrônico de Restituição/Compensação no Portal do Simples Nacional.",
        ]
    )

    prazos = [
        StatutoryDeadline(
            descricao=(
                "Prazo decadencial de 5 anos (60 meses) para retificar o PGDAS-D e pleitear "
                "restituição ou compensação de tributos pagos a maior no Simples Nacional."
            ),
            prazo_quantidade=60,
            unidade="meses",
            base_legal="Código Tributário Nacional (Lei nº 5.172/1966), art. 168",
        ),
        StatutoryDeadline(
            descricao=(
                "Apuração e vencimento mensal do DAS segregado no PGDAS-D até o dia 20 do mês "
                "subsequente à competência."
            ),
            prazo_quantidade=20,
            unidade="dias_corridos",
            base_legal="Resolução CGSN nº 140/2018, art. 40",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Cadastro de Produtos / ERP e Notas Fiscais (NF-e / NFC-e / NFS-e)",
            acao=(
                "Auditar tabela de NCMs monofásicos de PIS/COFINS, itens com CSOSN 500 (ICMS-ST) "
                "ou notas de serviço com retenção confirmada de ISS pelo tomador."
            ),
            documentos_sugeridos=[
                "XMLs de entradas e saídas (NF-e / NFC-e / NFS-e)",
                "Relatório de faturamento mensal por NCM / CST / CSOSN",
            ],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=2,
            canal="Portal do Simples Nacional — PGDAS-D",
            acao=(
                "Informar separadamente no PGDAS-D as parcelas sujeitas à tributação concentrada "
                "(monofásica), substituição tributária de ICMS ou retenção de ISS nas apurações "
                "mensais correntes."
            ),
            documentos_sugeridos=["Memória de cálculo mensal segregada"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=3,
            canal="Portal do Simples Nacional — Retificação PGDAS-D (60 meses)",
            acao=(
                "Para períodos passados não prescritos (últimos 5 anos), transmitir PGDAS-D "
                "retificadores competência a competência antes de protocolar restituição."
            ),
            documentos_sugeridos=["Recibos PGDAS-D originais e extratos DAS quitados"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
        ),
        ActionStep(
            ordem=4,
            canal="Portal do Simples Nacional / e-CAC — Pedido Eletrônico de Restituição",
            acao=(
                "Solicitar restituição ou compensação dos valores pagos a maior via módulo "
                "específico do Simples Nacional (não utilizar PER/DCOMP comum para tributos "
                "dentro do DAS)."
            ),
            documentos_sugeridos=["Demonstrativo de créditos por competência e NCM"],
            url_oficial="https://cav.receita.fazenda.gov.br/",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei Complementar nº 123/2006 (Estatuto do Simples Nacional)",
            dispositivo="Art. 18, §§ 4º, 4º-A (inciso I) e 14",
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
            resumo=(
                "Determina a segregação de receitas com incidência monofásica, substituição "
                "tributária de ICMS e ISS retido para exclusão da respectiva fração no DAS."
            ),
        ),
        LegalCitation(
            norma="Resolução CGSN nº 140/2018",
            dispositivo="Art. 25, art. 25-A e arts. 129-133 (segregação e restituição)",
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/",
            resumo=(
                "Regulamenta a segregação no PGDAS-D e o pedido eletrônico de restituição ou "
                "compensação de pagamentos indevidos ou a maior no Simples Nacional."
            ),
        ),
        LegalCitation(
            norma="Código Tributário Nacional (Lei nº 5.172/1966)",
            dispositivo=(
                "Art. 168 (prazo quinquenal de extinção do direito de pleitear restituição)"
            ),
            url_oficial="https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm",
            resumo="Limita o pedido administrativo de restituição aos últimos 5 anos (60 meses).",
        ),
    ]

    return SegregacaoPgdasResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        anexo=inp.anexo,
        faixa_simples=faixa_num,
        acima_sublimite_iss_icms=acima_sublimite,
        faturamento_mensal_total=fat_total,
        rbt12_utilizada=rbt12,
        aliquota_efetiva_sem_segregacao_pct=aliq_efetiva_sem_pct,
        aliquota_efetiva_com_segregacao_pct=aliq_efetiva_com_pct,
        reparticao_pis_cofins_pct=rep_pis_pct,
        reparticao_icms_iss_pct=rep_icms_iss_pct,
        das_sem_segregacao_mensal=das_sem_total,
        das_com_segregacao_mensal=das_com_total,
        economia_mensal=economia_mensal,
        economia_anual=economia_anual,
        reducao_carga_pct=reducao_carga_pct,
        meses_retroativos_recuperacao=inp.meses_retroativos_recuperacao,
        recuperacao_bruta_retroativa=recup_bruta,
        honorarios_recuperacao_estimados=honorarios,
        recuperacao_liquida_estimada=recup_liq,
        parcelas=parcelas,
        minuta_contador=minuta_contador,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_segregacao_pgdas"]
