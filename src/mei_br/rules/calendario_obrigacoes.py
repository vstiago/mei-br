"""Ferramenta 23: Calendario Fiscal & Trabalhista Personalizado (.ics) + DET & NFS-e."""

from __future__ import annotations

import calendar
from datetime import date, timedelta

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import (
    ZERO,
    format_brl,
    next_business_day_weekend_only,
    prev_business_day_weekend_only,
    quantize_brl,
)
from mei_br.models import (
    CalendarioObrigacoesInput,
    CalendarioObrigacoesResult,
    ChecklistObrigacaoItem,
    ObrigacaoCalendarioItem,
)
from mei_br.params import StatutoryParams

DTSTAMP_FIXO = "20261212T120000Z"

URL_PGMEI = (
    "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao"
)
URL_DASN = "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao"
URL_SIMPLES = "https://www8.receita.fazenda.gov.br/SimplesNacional/"
URL_DET = "https://det.sit.trabalho.gov.br/"
URL_NFSE = "https://www.nfse.gov.br/EmissorNacional"
URL_FGTS_DIGITAL = "https://fgtsdigital.sistema.gov.br/"
URL_ESOCIAL = "https://www.gov.br/esocial/"
URL_RECEITA_IRPF = "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda"
URL_CONTRATA = "https://www.gov.br/compras/pt-br/contratamaisbrasil"
URL_PORTAL_MEI = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor"


def _last_business_day_of_month(year: int, month: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    return prev_business_day_weekend_only(date(year, month, last_day))


def _escape_ics_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _build_ics_content(
    porte_label: str,
    ano: int,
    eventos: list[ObrigacaoCalendarioItem],
    dias_antecedencia: int,
    incluir_vespera: bool,
) -> str:
    alarm_days: list[int] = []
    if dias_antecedencia > 0:
        alarm_days.append(dias_antecedencia)
    if incluir_vespera and 1 not in alarm_days:
        alarm_days.append(1)

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//mei-br//Calendario Fiscal e Trabalhista Zero-PII//PT-BR",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_escape_ics_text(f'mei-br {porte_label} {ano} (Zero-PII)')}",
    ]

    for ev in eventos:
        start_compact = ev.data_limite.strftime("%Y%m%d")
        end_compact = (ev.data_limite + timedelta(days=1)).strftime("%Y%m%d")
        desc_full = (
            f"{ev.descricao} | Competencia: {ev.competencia} | "
            f"Multa/Risco: {ev.multa_atraso_resumo} | Base legal: {ev.base_legal} | "
            f"Canal oficial: {ev.url_oficial}"
        )
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:mei-br-{ev.codigo}@vstiago.github.io",
                f"DTSTAMP:{DTSTAMP_FIXO}",
                f"DTSTART;VALUE=DATE:{start_compact}",
                f"DTEND;VALUE=DATE:{end_compact}",
                f"SUMMARY:{_escape_ics_text(ev.titulo)}",
                f"DESCRIPTION:{_escape_ics_text(desc_full)}",
                f"CATEGORIES:{ev.categoria.upper()}",
                f"URL:{ev.url_oficial}",
            ]
        )
        for d in alarm_days:
            lines.extend(
                [
                    "BEGIN:VALARM",
                    f"TRIGGER:-P{d}D",
                    "ACTION:DISPLAY",
                    f"DESCRIPTION:{_escape_ics_text(ev.titulo)}",
                    "END:VALARM",
                ]
            )
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    lines.append("")
    return "\r\n".join(lines)


def evaluate_calendario_obrigacoes(
    inp: CalendarioObrigacoesInput,
    params: StatutoryParams,
) -> CalendarioObrigacoesResult:
    """Gera calendario anual de obrigacoes fiscais/trabalhistas, DET, NFS-e e arquivo .ics."""
    ano = inp.ano_calendario
    is_mei = inp.porte_perfil in ("mei_geral", "mei_caminhoneiro")

    if is_mei:
        inss_aliq = (
            params.mei.inss_aliquota_caminhoneiro
            if inp.porte_perfil == "mei_caminhoneiro"
            else params.mei.inss_aliquota_geral
        )
        das_inss = quantize_brl(params.salario_minimo.valor * inss_aliq)
        das_mei = quantize_brl(
            das_inss
            + (params.mei.icms_fixo if inp.atividade_comercio_icms else ZERO)
            + (params.mei.iss_fixo if inp.atividade_servicos_iss else ZERO)
        )
    else:
        das_mei = ZERO

    maed_min = quantize_brl(params.mei.maed_minimo)
    maed_esp = quantize_brl(maed_min * params.mei.maed_reducao_espontanea)
    das_str = format_brl(das_mei)
    maed_min_str = format_brl(maed_min)
    maed_esp_str = format_brl(maed_esp)

    eventos: list[ObrigacaoCalendarioItem] = []
    mensais_count = 0
    nf_pf_ativo = is_mei and ano >= 2027
    estrategia_pf = inp.estrategia_nf_pf_2027 if nf_pf_ativo else "nao_informada"
    dia_nf_cons = inp.dia_fechamento_nf_consolidada or 26
    dasn_rel_suffix = ""
    if estrategia_pf == "dasn_anual":
        if inp.atividade_comercio_icms:
            dasn_rel_suffix = (
                " Separar no Relatorio Mensal vendas PJ / PF c/ NF individual x PF s/ NF "
                "individual. Comercio/carga com transito fisico exige nota fiscal em transito "
                "(ressalva: manuais/NTs operacionais pendentes)."
            )
        else:
            dasn_rel_suffix = (
                " Separar no Relatorio Mensal vendas PJ / PF c/ NF individual x PF s/ NF "
                "individual (ressalva: manuais/NTs operacionais da DASN como DF-e ainda pendentes)."
            )

    # A. 12 vencimentos mensais (DAS-MEI ou PGDAS-D/DAS ME)
    for m in range(1, 13):
        due_dt = next_business_day_weekend_only(date(ano, m, 20))
        comp_m = 12 if m == 1 else m - 1
        comp_y = ano - 1 if m == 1 else ano
        comp_str = f"{comp_y}-{comp_m:02d}"
        dasn_rel_aplica = dasn_rel_suffix if comp_y >= 2027 else ""
        is_perdao_month = (
            is_mei
            and inp.possui_perdao_lc238
            and comp_y == 2027
            and 1 <= comp_m <= params.perdao_lc238.meses_adimplencia_obrigatoria
        )
        if is_mei and is_perdao_month:
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"das-perdao-lc238-{ano}-{m:02d}",
                    data_limite=due_dt,
                    competencia=comp_str,
                    titulo=(
                        f"DAS-MEI {comp_m:02d}/{comp_y} (PERDAO LC 238 {comp_m}/6) + "
                        "Relatorio Mensal"
                    ),
                    categoria="perdao_lc238",
                    criticidade="critica",
                    descricao=(
                        f"Pagamento IMPRESCINDIVEL em dia ({das_str} estimado) no PGMEI oficial "
                        "e atualizacao do Relatorio Mensal Anexo X ate dia 20 do mes seguinte."
                        f"{dasn_rel_aplica}"
                    ),
                    multa_atraso_resumo=(
                        "PERDA INTEGRAL DO PERDAO LC 238/2026 + multa 0,33%/dia (max. 20%) + Selic"
                    ),
                    base_legal=(
                        "LC no 238/2026 art. 5 par. 4; Portaria Conjunta RFB/PGFN no 740/2026"
                    ),
                    url_oficial=URL_PGMEI,
                )
            )
        elif is_mei:
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"das-mei-{ano}-{m:02d}",
                    data_limite=due_dt,
                    competencia=comp_str,
                    titulo=f"Vencimento DAS-MEI ({comp_m:02d}/{comp_y}) + Relatorio Mensal",
                    categoria="tributaria",
                    criticidade="alta",
                    descricao=(
                        f"Emitir guia oficial no PGMEI ({das_str} estimado; sem taxas extras) e "
                        "preencher Relatorio Mensal de Receitas Brutas (Anexo X)."
                        f"{dasn_rel_aplica}"
                    ),
                    multa_atraso_resumo=(
                        "Multa de 0,33%/dia (teto 20%) + Selic e risco de exclusao do SIMEI"
                    ),
                    base_legal="Res. CGSN no 140/2018 arts. 40 e 106 par. 1",
                    url_oficial=URL_PGMEI,
                )
            )
        else:
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"pgdas-das-me-{ano}-{m:02d}",
                    data_limite=due_dt,
                    competencia=comp_str,
                    titulo=f"PGDAS-D e Vencimento DAS Simples ({comp_m:02d}/{comp_y})",
                    categoria="tributaria",
                    criticidade="alta",
                    descricao=(
                        "Transmitir apuracao mensal no PGDAS-D (segregando monofasicos/ST/ISS "
                        "retido) e quitar DAS dentro do prazo legal."
                    ),
                    multa_atraso_resumo=(
                        "Multa mora 0,33%/dia (teto 20%) + Selic; MAED na omissao do PGDAS-D"
                    ),
                    base_legal="LC no 123/2006 art. 21 III; Res. CGSN no 140/2018 arts. 38 e 40",
                    url_oficial=URL_SIMPLES,
                )
            )
        mensais_count += 1

    # B. Declaracoes anuais e janela de opcao
    eventos.append(
        ObrigacaoCalendarioItem(
            codigo=f"janela-opcao-simples-simei-{ano}",
            data_limite=_last_business_day_of_month(ano, 1),
            competencia=f"Exercicio {ano}",
            titulo=f"Fim da janela de opcao/reingresso Simples & SIMEI ({ano})",
            categoria="declaracao",
            criticidade="critica",
            descricao=(
                "Ultimo dia util de janeiro para solicitar opcao ou regularizar pendencias "
                "fiscais e evitar permanencia no Lucro Presumido durante todo o ano."
            ),
            multa_atraso_resumo=(
                "Exclusao durante todo o ano-calendario e salto tributario ao Presumido"
            ),
            base_legal="LC no 123/2006 art. 16 par. 2; Res. CGSN no 140/2018 arts. 6 e 102",
            url_oficial=URL_SIMPLES,
        )
    )

    if is_mei:
        dasn_desc = (
            "Declarar gratuitamente o faturamento bruto total (comercio e servicos) "
            "em gov.br/mei e informar se houve empregado no ano anterior."
        )
        dasn_base_legal = "Res. CGSN no 140/2018 arts. 107 e 109 (MAED)"
        if estrategia_pf == "dasn_anual" and ano >= 2028:
            dasn_desc += (
                f" Estrategia DASN anual PF (Res. CGSN 195/2026): cobre vendas PF sem CNPJ "
                f"do ano-base {ano - 1} sem duplicar notas individuais ja emitidas "
                "(ressalva: manuais/NTs operacionais pendentes)."
            )
            dasn_base_legal = (
                "Res. CGSN no 140/2018 arts. 106-C (Res. CGSN 195/2026), 107 e 109 (MAED)"
            )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"dasn-simei-{ano}",
                data_limite=date(ano, 5, 31),
                competencia=f"Ano-base {ano - 1}",
                titulo=f"Entrega da DASN-SIMEI anual (ano-calendario {ano - 1})",
                categoria="declaracao",
                criticidade="critica",
                descricao=dasn_desc,
                multa_atraso_resumo=(
                    f"MAED 2%/mes (teto 20%), minimo {maed_min_str} "
                    f"({maed_esp_str} se entrega espontanea) + inaptidao do CNPJ"
                ),
                base_legal=dasn_base_legal,
                url_oficial=URL_DASN,
            )
        )
    else:
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"informes-rendimentos-me-{ano}",
                data_limite=_last_business_day_of_month(ano, 2),
                competencia=f"Ano-base {ano - 1}",
                titulo=(
                    "Fechamento eSocial/EFD-Reinf e Informes de Rendimentos (Socios/Empregados)"
                ),
                categoria="declaracao",
                criticidade="alta",
                descricao=(
                    "Disponibilizar comprovantes anuais de pro-labore, lucros distribuidos "
                    "(atencao a trava de R$ 50 mil/mes da Lei 15.270/2025) e salarios."
                ),
                multa_atraso_resumo=(
                    "Multa por falta de entrega do informe e divergencia na malha IRPF"
                ),
                base_legal="IN RFB no 2.060/2021; Lei no 15.270/2025",
                url_oficial=URL_ESOCIAL,
            )
        )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"defis-me-{ano}",
                data_limite=date(ano, 3, 31),
                competencia=f"Ano-base {ano - 1}",
                titulo=f"Entrega da DEFIS — Simples Nacional (ano-base {ano - 1})",
                categoria="declaracao",
                criticidade="critica",
                descricao=(
                    "Transmitir no Portal do Simples Nacional os dados economicos, estoque, "
                    "despesas e lucros distribuidos isentos aos socios no ano anterior."
                ),
                multa_atraso_resumo=(
                    "Bloqueio da apuracao PGDAS-D a partir de marco ate transmissao da DEFIS"
                ),
                base_legal="LC no 123/2006 art. 25; Res. CGSN no 140/2018 art. 72",
                url_oficial=URL_SIMPLES,
            )
        )

    eventos.append(
        ObrigacaoCalendarioItem(
            codigo=f"dirpf-titular-{ano}",
            data_limite=_last_business_day_of_month(ano, 5),
            competencia=f"Ano-base {ano - 1}",
            titulo=f"Prazo DIRPF Pessoa Fisica (Titular MEI/Socios ME - {ano})",
            categoria="declaracao",
            criticidade="alta",
            descricao=(
                "Verificar obrigatoriedade pelos rendimentos tributaveis e isentos "
                "(regra 8%/16%/32% no MEI ou lucro contabil/DRE) do ano anterior."
            ),
            multa_atraso_resumo=("Multa 1%/mes sobre imposto devido (minimo R$ 165,74, teto 20%)"),
            base_legal="Lei no 9.249/1995 art. 15; Lei no 15.270/2025",
            url_oficial=URL_RECEITA_IRPF,
        )
    )

    # C. DET - Domicilio Eletronico Trabalhista (SEMPRE incluso, inclusive MEI sem empregado)
    eventos.append(
        ObrigacaoCalendarioItem(
            codigo=f"det-verificacao-sem1-{ano}",
            data_limite=prev_business_day_weekend_only(date(ano, 2, 10)),
            competencia=f"1o Semestre {ano}",
            titulo="Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 1",
            categoria="trabalhista",
            criticidade="critica",
            descricao=(
                "Acessar caixa postal no DET com Gov.br prata/ouro e checar e-mail de alerta "
                "(obrigatorio inclusive para MEI sem empregados)."
            ),
            multa_atraso_resumo=(
                "Ciencia tacita automatica em 15 dias + risco de auto de infracao MTE"
            ),
            base_legal="Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
            url_oficial=URL_DET,
        )
    )
    eventos.append(
        ObrigacaoCalendarioItem(
            codigo=f"det-verificacao-sem2-{ano}",
            data_limite=prev_business_day_weekend_only(date(ano, 8, 10)),
            competencia=f"2o Semestre {ano}",
            titulo="Conferencia Obrigatoria DET (Domicilio Eletronico Trabalhista) - Sem. 2",
            categoria="trabalhista",
            criticidade="alta",
            descricao=(
                "Validar contatos atualizados, procuracoes e eventuais notificacoes da "
                "Inspecao do Trabalho na plataforma DET."
            ),
            multa_atraso_resumo=(
                "Ciencia tacita automatica apos 15 dias corridos do envio no portal DET"
            ),
            base_legal="Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
            url_oficial=URL_DET,
        )
    )

    # D. NFS-e Padrao Nacional & Regra NF PF 2027
    if inp.atividade_servicos_iss or is_mei:
        pf_vigente = ano >= 2027 or params.nf_regras.obriga_nf_pf
        titulo_nfse = (
            f"Revisao NFS-e Padrao Nacional & Regra NF Pessoa Fisica ({ano})"
            if pf_vigente
            else f"Adequacao Emissor Nacional NFS-e ({ano} -> pre-2027)"
        )
        desc_nfse = (
            "Conferir cadastro gov.br no Emissor Nacional NFS-e, codigos NBS/tributacao "
            "IBS/CBS e politica para vendas a Pessoa Fisica (CGSN 190/195/196)."
            if pf_vigente
            else "Testar cadastro no Emissor Nacional NFS-e e preparar rotinas antes de 2027."
        )
        if estrategia_pf == "consolidada_mensal":
            desc_nfse += (
                " Estrategia consolidada mensal PF: conferir fechamento ate ultimo dia do "
                "proprio mes da operacao (anti-duplicidade com notas individuais PJ/PF)."
            )
        elif estrategia_pf == "dasn_anual":
            desc_nfse += (
                " Estrategia DASN anual PF (Res. CGSN 195/2026): manter separacao PJ/PF c/ NF "
                "indiv. vs. PF s/ NF indiv. no Relatorio Mensal (ano-base 2027 entregue em "
                "2028+; ressalva: manuais/NTs pendentes)."
            )
            if inp.atividade_comercio_icms:
                desc_nfse += (
                    " Comercio/carga com transito fisico segue exigencia SEFAZ de nota em transito."
                )
        elif estrategia_pf == "individual_por_operacao":
            desc_nfse += (
                " Estrategia individual por operacao: emitir nota individual para todas as "
                "vendas PJ e PF, sem consolidacao mensal."
            )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"nfse-padrao-nacional-check-{ano}",
                data_limite=next_business_day_weekend_only(date(ano, 1, 15)),
                competencia=f"Exercicio {ano}",
                titulo=titulo_nfse,
                categoria="reforma_nfse",
                criticidade="alta",
                descricao=desc_nfse,
                multa_atraso_resumo=(
                    "Bloqueio de faturamento PJ/prefeitura e perda de competitividade em licitacoes"
                ),
                base_legal="Res. CGSN no 140/2018 arts. 106 e 106-C (CGSN 190/195/196/2026)",
                url_oficial=URL_NFSE,
            )
        )

    # D2. 12 lembretes mensais da NF Consolidada Mensal PF (art. 106-C par. unico, CGSN 196/2026)
    if estrategia_pf == "consolidada_mensal":
        if inp.atividade_servicos_iss and inp.atividade_comercio_icms:
            canal_cons_nota = (
                "Separar Servicos (Emissor Nacional NFS-e) de Comercio/Industria "
                "(SEFAZ estadual; remessas com transito fisico exigem NF-e/NFA-e mesmo sem "
                "pedido PF)."
            )
        elif inp.atividade_comercio_icms:
            canal_cons_nota = (
                "Emitir via SEFAZ estadual para vendas presenciais elegiveis "
                "(remessas com transito fisico exigem NF-e/NFA-e mesmo sem pedido PF)."
            )
        else:
            canal_cons_nota = (
                "Emitir via Emissor Nacional NFS-e (gov.br Prata/Ouro) para servicos "
                "prestados a PF sem pedido."
            )
        url_cons = URL_NFSE if inp.atividade_servicos_iss else URL_PORTAL_MEI
        for m in range(1, 13):
            dt_cons = prev_business_day_weekend_only(date(ano, m, dia_nf_cons))
            if dt_cons.month != m:
                dt_cons = next_business_day_weekend_only(date(ano, m, dia_nf_cons))
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"nf-consolidada-pf-{ano}-{m:02d}",
                    data_limite=dt_cons,
                    competencia=f"{ano}-{m:02d}",
                    titulo=(
                        f"Emissao NF Consolidada Mensal PF ({m:02d}/{ano}) "
                        "— Prazo: ultimo dia do mes"
                    ),
                    categoria="reforma_nfse",
                    criticidade="alta",
                    descricao=(
                        f"Prazo legal: ultimo dia do proprio mes da operacao ({m:02d}/{ano}) "
                        "— art. 106-C, par. unico, Res. CGSN no 196/2026 (nao prorroga para o "
                        "mes seguinte; nao confundir com dia 20 do DAS/Relatorio Mensal). "
                        "NAO incluir/duplicar vendas PJ nem PF com nota individual. "
                        f"{canal_cons_nota} "
                        "Ressalva: manuais/NTs operacionais de emissao consolidada ainda pendentes."
                    ),
                    multa_atraso_resumo=(
                        "Risco de autuacao por descumprimento de obrigacao acessoria fiscal 2027+ "
                        "(LC 123 art. 26 par. 6 II)"
                    ),
                    base_legal=(
                        "LC 123/2006 art. 26 par. 6 II (LC 214/2025); "
                        "Res. CGSN 140/2018 art. 106-C par. unico (CGSN 196/2026)"
                    ),
                    url_oficial=url_cons,
                )
            )
            mensais_count += 1

    # E. Janelas semestrais IBS/CBS (optante hibrido)
    if inp.optante_hibrido_ibs_cbs:
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"janela-ibs-cbs-marco-{ano}",
                data_limite=_last_business_day_of_month(ano, 3),
                competencia=f"1a Janela {ano}",
                titulo="Janela Semestral IBS/CBS Fora do DAS - Marco (efeitos Julho)",
                categoria="reforma_nfse",
                criticidade="critica",
                descricao=(
                    "Ultimo dia util de marco para optar ou desistir da apuracao hibrida de "
                    "IBS/CBS fora do DAS com efeito a partir de 01/07."
                ),
                multa_atraso_resumo=(
                    "Perda da janela vincula a empresa ao regime atual por todo o 2o semestre"
                ),
                base_legal="LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
                url_oficial=URL_SIMPLES,
            )
        )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"janela-ibs-cbs-setembro-{ano}",
                data_limite=_last_business_day_of_month(ano, 9),
                competencia=f"2a Janela {ano}",
                titulo=f"Janela Semestral IBS/CBS Fora do DAS - Setembro (efeitos Jan/{ano + 1})",
                categoria="reforma_nfse",
                criticidade="critica",
                descricao=(
                    f"Ultimo dia util de setembro para definir apuracao hibrida de IBS/CBS "
                    f"para o inicio do ano-calendario de {ano + 1}."
                ),
                multa_atraso_resumo=(
                    "Perda da janela vincula a empresa ao regime atual no semestre seguinte"
                ),
                base_legal="LC no 214/2025 art. 41 par. 3; Res. CGSN no 190/2026 art. 40-D",
                url_oficial=URL_SIMPLES,
            )
        )

    # F. Pre-check 2026 Perdao LC 238
    if is_mei and inp.possui_perdao_lc238 and ano == 2026:
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo="perdao-lc238-precheck-2026",
                data_limite=prev_business_day_weekend_only(date(2026, 12, 18)),
                competencia="2026-12",
                titulo="Pre-check Perdao LC 238: Apurar PGMEI/DASN antes de 01/01/2027",
                categoria="perdao_lc238",
                criticidade="critica",
                descricao=(
                    "Conferir e apurar meses nao apurados no PGMEI e DASN-SIMEI pendentes para "
                    "habilitar a baixa automatica dos debitos ate 13/10/2026 em 01/01/2027."
                ),
                multa_atraso_resumo=(
                    "Sem apuracao previa no PGMEI, a baixa automatica fica pendente na Receita"
                ),
                base_legal="LC no 238/2026 arts. 5 e 6; Portaria Conjunta RFB/PGFN no 740/2026",
                url_oficial=URL_PGMEI,
            )
        )

    # G. Obrigacoes trabalhistas com empregado CLT
    if inp.possui_empregado:
        for m in range(1, 13):
            due_fgts = prev_business_day_weekend_only(date(ano, m, 20))
            comp_m = 12 if m == 1 else m - 1
            comp_y = ano - 1 if m == 1 else ano
            comp_str = f"{comp_y}-{comp_m:02d}"
            if is_mei:
                eventos.append(
                    ObrigacaoCalendarioItem(
                        codigo=f"esocial-dae-mei-{ano}-{m:02d}",
                        data_limite=due_fgts,
                        competencia=comp_str,
                        titulo=f"eSocial + FGTS Digital + DAE MEI ({comp_m:02d}/{comp_y})",
                        categoria="trabalhista",
                        criticidade="critica",
                        descricao=(
                            "Fechar folha no eSocial Simplificado, emitir DAE (8% FGTS + 3% INSS "
                            "patronal + INSS retido) e pagar ate dia 20 (antecipa se fds)."
                        ),
                        multa_atraso_resumo=(
                            "Encargos FGTS Digital + multa administrativa CLT / art. 47 eSocial"
                        ),
                        base_legal="Lei no 14.438/2022; LC no 123/2006 art. 18-C; Manual eSocial",
                        url_oficial=URL_FGTS_DIGITAL,
                    )
                )
            else:
                eventos.append(
                    ObrigacaoCalendarioItem(
                        codigo=f"esocial-fgts-dctfweb-me-{ano}-{m:02d}",
                        data_limite=due_fgts,
                        competencia=comp_str,
                        titulo=f"eSocial, FGTS Digital & DCTFWeb ({comp_m:02d}/{comp_y})",
                        categoria="trabalhista",
                        criticidade="critica",
                        descricao=(
                            "Transmitir eventos de folha no eSocial/EFD-Reinf, pagar guia GFD "
                            "(FGTS Digital, antecipa para sexta se fds) e quitar DCTFWeb."
                        ),
                        multa_atraso_resumo=(
                            "Multa DCTFWeb minima R$ 200/R$ 500 + juros Selic no FGTS Digital"
                        ),
                        base_legal="Lei no 8.036/1990 art. 15 (Lei 14.438/2022); IN RFB 2.005/2021",
                        url_oficial=URL_FGTS_DIGITAL,
                    )
                )
            mensais_count += 1

        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"decimo-terceiro-1p-{ano}",
                data_limite=prev_business_day_weekend_only(date(ano, 11, 30)),
                competencia=f"{ano}-11",
                titulo=f"Pagamento 1a Parcela do 13o Salario da Equipe ({ano})",
                categoria="trabalhista",
                criticidade="critica",
                descricao=(
                    "Pagar 50% do salario bruto ao(s) empregado(s) sem descontos de INSS/IRRF "
                    "ate 30 de novembro (antecipado para ultimo dia util se fim de semana)."
                ),
                multa_atraso_resumo="Multa administrativa MTE por empregado prejudicado",
                base_legal="Lei no 4.090/1962; Lei no 4.749/1965 art. 2",
                url_oficial=URL_ESOCIAL,
            )
        )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"decimo-terceiro-2p-{ano}",
                data_limite=prev_business_day_weekend_only(date(ano, 12, 20)),
                competencia=f"{ano}-12",
                titulo=f"Pagamento 2a Parcela do 13o Salario & eSocial 13o ({ano})",
                categoria="trabalhista",
                criticidade="critica",
                descricao=(
                    "Pagar 2a parcela do 13o salario com descontos de INSS/IRRF ate 20/12 "
                    "e fechar folha anual S-1299 de 13o no eSocial + FGTS Digital."
                ),
                multa_atraso_resumo="Multa MTE + juros FGTS/INSS por atraso na guia do 13o",
                base_legal="Lei no 4.749/1965 art. 1; Portaria MTP no 671/2021",
                url_oficial=URL_FGTS_DIGITAL,
            )
        )

    # H. Comercio / ICMS / Trava 80% / DIFAL / Inventario
    if inp.atividade_comercio_icms:
        desc_com = (
            "Conferir razao compras/faturamento (trava 80% do art. 18-A) e recolhimento "
            "de DIFAL / antecipacao ICMS interestadual."
            if is_mei
            else "Conferir inventario de estoque, segregacao PGDAS-D (monofasicos/ICMS-ST) "
            "e guias de DIFAL interestadual."
        )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"comercio-icms-sem1-{ano}",
                data_limite=_last_business_day_of_month(ano, 6),
                competencia=f"1o Semestre {ano}",
                titulo="Auditoria Semestral Comercio: Trava 80% MEI, ST/Monofasico & DIFAL",
                categoria="tributaria",
                criticidade="media",
                descricao=desc_com,
                multa_atraso_resumo=(
                    "Desenquadramento retroativo MEI ou pagamento a maior no Simples"
                ),
                base_legal="LC no 123/2006 art. 18-A par. 4 III e art. 13 par. 1 XIII",
                url_oficial=URL_PORTAL_MEI if is_mei else URL_SIMPLES,
            )
        )
        eventos.append(
            ObrigacaoCalendarioItem(
                codigo=f"comercio-icms-sem2-{ano}",
                data_limite=prev_business_day_weekend_only(date(ano, 12, 15)),
                competencia=f"Fechamento {ano}",
                titulo="Fechamento Anual Comercio: Estoque, Notas Entrada & DIFAL",
                categoria="tributaria",
                criticidade="media",
                descricao=desc_com,
                multa_atraso_resumo=(
                    "Risco de desenquadramento na trava 80% ou omissao no inventario da DEFIS"
                ),
                base_legal="Res. CGSN no 140/2018 arts. 72 e 115",
                url_oficial=URL_PORTAL_MEI if is_mei else URL_SIMPLES,
            )
        )

    # I. Fator R (ME sujeita a Anexo V vs III)
    if inp.sujeito_fator_r and not is_mei:
        for q, month in ((1, 3), (2, 6), (3, 9), (4, 11)):
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"fator-r-revisao-q{q}-{ano}",
                    data_limite=_last_business_day_of_month(ano, month),
                    competencia=f"T{q}/{ano}",
                    titulo=f"Revisao Trimestral Fator R >= 28% (Q{q}/{ano})",
                    categoria="tributaria",
                    criticidade="alta",
                    descricao=(
                        "Conferir folha + pro-labore dos ultimos 12 meses (FS12/RBT12 >= 28%) "
                        "antes do fechamento do PGDAS-D para tributar no Anexo III (6%) em vez "
                        "do Anexo V (15,5%)."
                    ),
                    multa_atraso_resumo=(
                        "Cair no Anexo V eleva a aliquota inicial de 6% para 15,5% (+9,5 p.p.)"
                    ),
                    base_legal="LC no 123/2006 art. 18 par. 5-J e par. 5-M",
                    url_oficial=URL_SIMPLES,
                )
            )

    # J. Vendas ao Governo (Contrata+Brasil / PNCP / CNDs)
    if inp.vende_para_governo:
        for q, month in ((1, 3), (2, 6), (3, 9), (4, 12)):
            eventos.append(
                ObrigacaoCalendarioItem(
                    codigo=f"governo-cnd-sicaf-q{q}-{ano}",
                    data_limite=prev_business_day_weekend_only(date(ano, month, 15)),
                    competencia=f"T{q}/{ano}",
                    titulo=f"Renovacao CNDs, FGTS & SICAF / Contrata+Brasil (T{q}/{ano})",
                    categoria="governo",
                    criticidade="media",
                    descricao=(
                        "Verificar regularidade de CND Federal/PGFN, CRF-FGTS, CNDT e baliza "
                        "do art. 48 LC 123 para manter habilitacao no Contrata+Brasil e PNCP."
                    ),
                    multa_atraso_resumo=(
                        "Inabilitacao em dispensas eletronicas e retencao de pagamento publico"
                    ),
                    base_legal="Lei no 14.133/2021 art. 68; LC no 238/2026 art. 8",
                    url_oficial=URL_CONTRATA,
                )
            )

    eventos.sort(key=lambda e: (e.data_limite.isoformat(), e.codigo))

    total_eventos = len(eventos)
    eventos_criticos = sum(1 for e in eventos if e.criticidade == "critica")
    anuais_count = total_eventos - mensais_count

    checklist_det = [
        ChecklistObrigacaoItem(
            codigo="det-acesso-govbr",
            titulo="Primeiro acesso e atualizacao cadastral no DET (.gov.br)",
            obrigatorio_para_perfil=True,
            prazo_referencia="Obrigatorio para 100% dos CNPJs (inclusive MEI sem empregado)",
            acao_pratica=(
                "Entrar em det.sit.trabalho.gov.br com conta Gov.br nivel Prata ou Ouro, "
                "cadastrar palavra-chave e ate 3 e-mails de notificacao ativos."
            ),
            risco_ou_multa="Sem e-mail valido, intimacoes correm sem aviso em sua caixa postal",
            url_oficial=URL_DET,
        ),
        ChecklistObrigacaoItem(
            codigo="det-procuracao-spe",
            titulo="Procuracao eletronica no SPE para contador ou responsavel",
            obrigatorio_para_perfil=not is_mei or inp.possui_empregado,
            prazo_referencia="Imediato ao contratar ou constituir ME",
            acao_pratica=(
                "Cadastrar procuracao especifica no Sistema de Procuracoes Eletronicas (SPE) "
                "para monitoramento continuo de alertas trabalhistas."
            ),
            risco_ou_multa="Perda de prazo de defesa administrativa perante a Auditoria Fiscal",
            url_oficial=URL_DET,
        ),
        ChecklistObrigacaoItem(
            codigo="det-rotina-15d",
            titulo="Rotina quinzenal/semestral da caixa postal DET",
            obrigatorio_para_perfil=True,
            prazo_referencia="Ciencia tacita ocorre em 15 dias corridos apos postagem",
            acao_pratica=(
                "Checar a caixa postal no DET sempre que houver disparo de e-mail ou nas datas "
                "semestrais do calendario."
            ),
            risco_ou_multa=(
                "Decisao definitiva por revelia e multa trabalhista (CLT art. 630 par. 6)"
            ),
            url_oficial=URL_DET,
        ),
        ChecklistObrigacaoItem(
            codigo="det-esocial-fgts",
            titulo="Integracao DET + FGTS Digital + eSocial (empregador)",
            obrigatorio_para_perfil=inp.possui_empregado,
            prazo_referencia="Mensal ate dia 20 (antecipado se sabado/domingo)",
            acao_pratica=(
                "Manter cadastro de empregados e eventos S-2200/S-1200 consistentes com "
                "guias do FGTS Digital e DAE."
            ),
            risco_ou_multa="Bloqueio de CRF-FGTS e notificacao direta via caixa postal DET",
            url_oficial=URL_FGTS_DIGITAL,
        ),
    ]

    op_simp_label = "opSimpNac=2 (MEI)" if is_mei else "opSimpNac=3 (ME/EPP Simples Nacional)"
    checklist_nfse = [
        ChecklistObrigacaoItem(
            codigo="nfse-credenciamento",
            titulo="Habilitacao no Emissor Nacional NFS-e (.gov.br)",
            obrigatorio_para_perfil=inp.atividade_servicos_iss or is_mei,
            prazo_referencia="Continuo (obrigatorio nacionalmente para prestadores MEI/ME)",
            acao_pratica=(
                "Acessar nfse.gov.br/EmissorNacional com Gov.br Prata/Ouro ou certificado, "
                f"cadastrar servico favorito, serie padrao (zero taxa) e revisar {op_simp_label}, "
                "cTribNac e cNBS (NT 009)."
            ),
            risco_ou_multa="Impossibilidade de faturar tomadores PJ ou orgaos publicos",
            url_oficial=URL_NFSE,
        ),
        ChecklistObrigacaoItem(
            codigo="nfse-regra-pf-2027",
            titulo="Regra de emissao para Pessoa Fisica (Res. CGSN 190/195/196)",
            obrigatorio_para_perfil=is_mei,
            prazo_referencia=(
                "Consolidada: ultimo dia do proprio mes da operacao | "
                "DASN: ano-base 2027 entregue em 2028+"
            ),
            acao_pratica=(
                "A partir de 2027, PF sem pedido aceita nota individual, consolidada mensal "
                "(ate ultimo dia do proprio mes; NAO incluir PJ nem PF c/ nota indiv.) ou "
                "DASN-SIMEI anual (operacoes 2027+, entregues em 2028+). "
                "Se o cliente PF solicitar nota individual, ela e obrigatoria (no Livro-Caixa, "
                "nao mover 'PF s/ NF indiv.' para 'com NF indiv.'). "
                "Ressalva: manuais/NTs oficiais pendentes."
            ),
            risco_ou_multa="Autuacao por falta de documento fiscal em fiscalizacao 2027+",
            url_oficial=URL_NFSE,
        ),
        ChecklistObrigacaoItem(
            codigo="nfse-padrao-nbs-ibs",
            titulo="Adequacao do layout NFS-e ao NBS e tags IBS/CBS (LC 214/2025)",
            obrigatorio_para_perfil=not is_mei and inp.atividade_servicos_iss,
            prazo_referencia="Transicao 2026-2027 (obrigatorio para MEs em servicos)",
            acao_pratica=(
                "Conferir com o ERP/contador o mapeamento do codigo NBS e campos informativos "
                "de IBS/CBS na NFS-e padrao nacional ou padrao convenio."
            ),
            risco_ou_multa="Rejeicao de notas por prefeituras integradas ao ADN em 2027+",
            url_oficial=URL_NFSE,
        ),
        ChecklistObrigacaoItem(
            codigo="nfse-comercio-nfe-nfce",
            titulo="NF-e / NFC-e estadual para vendas de mercadorias (Comercio)",
            obrigatorio_para_perfil=inp.atividade_comercio_icms,
            prazo_referencia="Por operacao para PJ, interestadual ou quando exigido pela UF",
            acao_pratica=(
                "Validar credenciamento na SEFAZ estadual (NF-e / NFC-e / NFA-e), exigencia "
                "de documento fiscal em transito fisico (Correios/transportadora) e CSOSN "
                "102/500 sem destaque indevido de ICMS."
            ),
            risco_ou_multa="Apreensao de mercadoria em transito e perda de enquadramento",
            url_oficial=URL_PORTAL_MEI if is_mei else URL_SIMPLES,
        ),
    ]

    porte_slug = inp.porte_perfil.replace("_", "-")
    porte_titulo_map = {
        "mei_geral": "MEI Geral",
        "mei_caminhoneiro": "MEI Caminhoneiro",
        "me_simples": "ME Simples Nacional",
    }
    porte_titulo = porte_titulo_map[inp.porte_perfil]
    ics_nome = f"calendario-{porte_slug}-{ano}.ics"
    ics_conteudo = _build_ics_content(
        porte_label=porte_titulo,
        ano=ano,
        eventos=eventos,
        dias_antecedencia=inp.dias_antecedencia_alerta,
        incluir_vespera=inp.incluir_alerta_vespera,
    )

    alertas = [
        (
            "DET OBRIGATORIO INCLUSIVE PARA MEI SEM EMPREGADO (Decreto 11.905/2024): "
            "todos os CNPJs devem manter e-mail ativo em det.sit.trabalho.gov.br; "
            "intimacoes tem ciencia tacita em 15 dias corridos mesmo sem abertura."
        )
    ]
    if is_mei and inp.possui_perdao_lc238 and ano == 2027:
        alertas.append(
            "PERDAO LC 238/2026 (ALERTA MAXIMO 01-06/2027): atraso de 1 unico dia em qualquer "
            "dos 6 DAS de janeiro a junho de 2027 cancela integralmente a remissao federal."
        )
    if not is_mei and inp.possui_perdao_lc238:
        alertas.append(
            "OBSERVACAO LC 238/2026: o perdao de 6 meses aplica-se a debitos do SIMEI (MEI) "
            "vencidos ate 13/10/2026; empresas no Simples Nacional (ME) seguem PGFN/60x."
        )
    if is_mei and inp.sujeito_fator_r:
        alertas.append(
            "OBSERVACAO FATOR R: o Fator R (28%) aplica-se a ME no Simples Nacional; enquanto "
            "enquadrado no MEI o valor do DAS mensal permanece fixo."
        )
    if inp.possui_empregado:
        alertas.append(
            "REGRA DE FIM DE SEMANA OPOSTA (Lei 14.438/2022 vs. CGSN 140): quando dia 20 cai "
            "no sabado/domingo, o FGTS Digital / DAE ANTECIPA para sexta-feira, enquanto o "
            "DAS-MEI / DAS Simples PRORROGA para segunda-feira."
        )
    if inp.optante_hibrido_ibs_cbs:
        alertas.append(
            "JANELAS IBS/CBS (Res. CGSN 190/2026): a escolha pelo regime hibrido fora do DAS "
            "e irretratavel para o semestre seguinte, com prazo rigoroso em marco e setembro."
        )
    if not is_mei and ano in (2026, 2027):
        alertas.append(
            "FIM DO REGIME DE CAIXA (Res. CGSN 196/2026, art. 144-C): ME/EPP optantes em 2026 "
            "devem reconhecer recebiveis pendentes no fechamento de dez/2026; a partir de 2027 "
            "vigora apenas o Regime de Competencia no Simples Nacional."
        )
    if estrategia_pf == "consolidada_mensal":
        alertas.append(
            f"ESTRATEGIA NF CONSOLIDADA MENSAL PF ({ano}): 12 lembretes gerados "
            f"(fechamento alvo dia {dia_nf_cons}, antecipado se fds). Prazo legal e o ultimo "
            "dia do proprio mes da operacao (CGSN 196/2026) — diferente do dia 20 do "
            "DAS/Relatorio Mensal. Anti-duplicidade: NAO incluir vendas PJ nem PF com nota "
            "individual."
        )
    elif estrategia_pf == "dasn_anual":
        if ano == 2027:
            alertas.append(
                "ESTRATEGIA DASN ANUAL PF (ANO-BASE 2026 vs. 2027): a DASN-SIMEI entregue em "
                "maio/2027 refere-se ao ano-base 2026 (quando PF ainda era dispensada). As "
                "vendas PF de 2027 so entram como DF-e na DASN entregue em 2028; mantenha "
                "separacao PJ/PF no Relatorio Mensal."
            )
        else:
            alertas.append(
                f"ESTRATEGIA DASN ANUAL PF ({ano}): a DASN-SIMEI entregue ate 31/05/{ano} "
                f"abrange o ano-base {ano - 1} (operacoes PF sem nota individual; "
                "anti-duplicidade com notas PJ/PF ja emitidas). Ressalva: manuais/NTs "
                "operacionais pendentes."
            )
    elif estrategia_pf == "individual_por_operacao":
        alertas.append(
            f"ESTRATEGIA NF INDIVIDUAL POR OPERACAO ({ano}): todas as vendas PJ e PF exigem "
            "emissao individual por operacao, sem consolidacao mensal."
        )
    if params.meta.provisional:
        alertas.append(
            f"Tabela {params.meta.version} [PROVISORIO]: confira confirmacao de decreto do "
            "Salario Minimo e feriados locais (datas acima ajustam apenas sabados e domingos)."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Vencimento mensal DAS-MEI e PGDAS-D (dia 20, prorroga se fds)",
            prazo_quantidade=20,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="Res. CGSN no 140/2018 art. 40 par. 3",
        ),
        StatutoryDeadline(
            descricao="Prazo anual DEFIS (ME em 31/03) e DASN-SIMEI (MEI em 31/05)",
            prazo_quantidade=3 if not is_mei else 5,
            unidade="meses",
            data_limite=date(ano, 3, 31) if not is_mei else date(ano, 5, 31),
            base_legal="Res. CGSN no 140/2018 arts. 72 e 107",
        ),
        StatutoryDeadline(
            descricao="Ciencia tacita de notificacoes no DET (Domicilio Eletronico Trabalhista)",
            prazo_quantidade=15,
            unidade="dias_corridos",
            data_limite=None,
            base_legal="Decreto no 11.905/2024; Portaria MTE no 3.869/2023",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Agenda Google / Apple / Outlook (.ics)",
            acao=(
                f"Baixar o arquivo `{ics_nome}` com {total_eventos} eventos personalizados e "
                "importar em sua agenda principal com lembretes automaticos."
            ),
            documentos_sugeridos=[
                f"Arquivo `{ics_nome}` gerado localmente (100% Zero-PII)",
            ],
            url_oficial=URL_PORTAL_MEI if is_mei else URL_SIMPLES,
        ),
        ActionStep(
            ordem=2,
            canal="DET & Emissor Nacional NFS-e (.gov.br)",
            acao=(
                "Validar e-mail de alerta ativo no DET e credenciamento gratuito no Emissor "
                "Nacional NFS-e antes de iniciar faturamento ou contratacao."
            ),
            documentos_sugeridos=[
                "Conta Gov.br nivel Prata ou Ouro",
                "E-mails ativos de notificacao para caixa postal DET",
            ],
            url_oficial=URL_DET,
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Resolucao CGSN no 140/2018 (arts. 38, 40, 72, 102, 106-109)",
            dispositivo="Vencimento DAS dia 20, janela janeiro, DEFIS 31/03 e DASN 31/05",
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
            resumo=(
                "Estabelece prazos mensais do PGMEI/PGDAS-D com prorrogacao no fim de semana "
                "e penalidades MAED de 2%/mes (minimo R$ 50,00) na DASN-SIMEI em atraso."
            ),
        ),
        LegalCitation(
            norma="Decreto no 11.905/2024 e Portaria MTE no 3.869/2023",
            dispositivo="Domicilio Eletronico Trabalhista (DET) e ciencia tacita em 15 dias",
            url_oficial="https://det.sit.trabalho.gov.br/",
            resumo=(
                "Obriga MEI (com ou sem empregado) e demais empresas a acompanhar notificacoes "
                "eletronicas da Inspecao do Trabalho, com ciencia presumida em 15 dias corridos."
            ),
        ),
        LegalCitation(
            norma=(
                "LC no 123/2006 art. 26 par. 6 II (LC 214/2025); "
                "Res. CGSN no 190/195/196/2026; LC no 238/2026; Lei no 14.438/2022"
            ),
            dispositivo="Janelas IBS/CBS mar/set, NFS-e PF 2027, Perdao LC 238 e FGTS dia 20",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/lei/lcp238.htm",
            resumo=(
                "Regula a transicao da NFS-e 2027, opcoes semestrais do regime hibrido, os 6 "
                "meses em dia do perdao federal e a antecipacao do FGTS no fim de semana."
            ),
        ),
    ]

    return CalendarioObrigacoesResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte_perfil=inp.porte_perfil,
        ano_calendario=ano,
        total_eventos=total_eventos,
        eventos_criticos=eventos_criticos,
        total_eventos_mensais=mensais_count,
        total_eventos_anuais_periodicos=anuais_count,
        dias_antecedencia_alerta=inp.dias_antecedencia_alerta,
        incluir_alerta_vespera=inp.incluir_alerta_vespera,
        das_mensal_estimado_mei=das_mei,
        multa_minima_declaracao_atraso=maed_min,
        eventos=eventos,
        checklist_det=checklist_det,
        checklist_nfse_nacional=checklist_nfse,
        ics_nome_arquivo=ics_nome,
        ics_conteudo=ics_conteudo,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_calendario_obrigacoes"]
