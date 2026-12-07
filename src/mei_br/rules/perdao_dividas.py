"""Ferramenta 3: Perdão de Dívidas MEI (LC 238/2026 + Portaria 740/2026) & Detector Anti-Golpe."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO, format_brl, next_business_day_weekend_only, quantize_brl
from mei_br.models import (
    CronogramaAdimplenciaItem,
    PerdaoDividasInput,
    PerdaoDividasResult,
)
from mei_br.params import StatutoryParams


def evaluate_perdao_dividas_mei(
    inp: PerdaoDividasInput,
    params: StatutoryParams,
) -> PerdaoDividasResult:
    """Avalia remissão federal da LC 238/2026, pendências PGMEI, 6 meses de 2027 e golpes."""
    p_cfg = params.perdao_lc238
    elegivel = inp.era_mei_no_vencimento and inp.valor_divida_inss_ate_corte > ZERO
    valor_perdoado = quantize_brl(inp.valor_divida_inss_ate_corte) if elegivel else ZERO

    residual_unitario = (params.mei.icms_fixo if inp.possui_icms_no_das else ZERO) + (
        params.mei.iss_fixo if inp.possui_iss_no_das else ZERO
    )
    valor_residual_icms_iss = quantize_brl(
        Decimal(inp.meses_em_atraso_ate_corte) * residual_unitario
    )
    valor_fora = quantize_brl(inp.valor_divida_apos_corte + valor_residual_icms_iss)

    pendencias_pre = inp.possui_meses_nao_apurados_pgmei or inp.possui_dasn_pendente

    modalidade: Literal[
        "inelegivel",
        "automatica",
        "automatica_apos_apuracao_pgmei",
        "requer_desistencia_acao_judicial",
    ]
    if not elegivel:
        modalidade = "inelegivel"
    elif inp.possui_acao_judicial_divida:
        modalidade = "requer_desistencia_acao_judicial"
    elif pendencias_pre:
        modalidade = "automatica_apos_apuracao_pgmei"
    else:
        modalidade = "automatica"

    exige_6_meses = elegivel and inp.situacao_atual_cnpj == "mei_ativo"

    cronograma: list[CronogramaAdimplenciaItem] = []
    for mes_comp in range(1, p_cfg.meses_adimplencia_obrigatoria + 1):
        due_month = mes_comp + 1  # jan/2027 vence em fev/2027 ... jun/2027 vence em jul/2027
        nominal_due = date(2027, due_month, 20)
        due_dt = next_business_day_weekend_only(nominal_due)
        cronograma.append(
            CronogramaAdimplenciaItem(
                competencia=f"2027-{mes_comp:02d}",
                data_vencimento=due_dt,
                obrigatorio=exige_6_meses,
            )
        )

    risco_golpe: Literal["nenhum", "golpe_provavel", "atencao_cobranca_devida"] = "nenhum"
    alerta_golpe: str | None = None
    if inp.cobranca_suspeita == "taxa_associativa_sindical":
        risco_golpe = "golpe_provavel"
        alerta_golpe = (
            "GOLPE/BOLETO FACULTATIVO: entidades privadas enviam boletos simulando guias oficiais "
            "(ex.: 'Taxa Associativa', 'Contribuição Sindical/Cadastral MEI'). O pagamento NÃO é "
            "obrigatório. O MEI paga apenas o DAS oficial no PGMEI (gov.br/mei)."
        )
    elif inp.cobranca_suspeita == "renovacao_cnpj":
        risco_golpe = "golpe_provavel"
        alerta_golpe = (
            "GOLPE PROVÁVEL: não existe taxa anual de 'Renovação ou Manutenção de CNPJ' do MEI. "
            "Nunca pague boletos ou Pix cobrando revalidação de cadastro."
        )
    elif inp.cobranca_suspeita == "site_pago_abertura_dasn":
        risco_golpe = "golpe_provavel"
        alerta_golpe = (
            "COBRANÇA INDEVIDA / SITE PRIVADO: abertura de MEI, alteração cadastral, emissão de "
            "DAS e entrega da DASN-SIMEI são 100% GRATUITOS nos portais oficiais `.gov.br`."
        )
    elif inp.cobranca_suspeita == "divida_municipal_estadual":
        risco_golpe = "atencao_cobranca_devida"
        alerta_golpe = (
            "ATENÇÃO (NÃO ENTRA NO PERDÃO FEDERAL): a LC nº 238/2026 perdoa apenas a parcela do "
            "INSS federal no DAS-MEI. Parcelas de ICMS (R$ 1,00/mês) e ISS (R$ 5,00/mês), bem "
            "como taxas municipais ou débitos estaduais legítimos na prefeitura/SEFAZ, continuam "
            "devidos — confira o boleto diretamente no portal oficial da prefeitura ou Fazenda "
            "estadual."
        )

    alertas: list[str] = []
    if not inp.era_mei_no_vencimento:
        alertas.append(
            "A remissão da LC nº 238/2026 (art. 5º) abrange somente débitos de competências em que "
            "o empreendedor estava regularmente enquadrado como MEI na data do vencimento (ME, EPP "
            "e demais empresas ficam fora)."
        )

    if elegivel:
        if pendencias_pre:
            alertas.append(
                "URGENTE ANTES DE 31/12/2026: meses com 'Apurado = Não' no PGMEI ou anos sem "
                "DASN-SIMEI ainda NÃO viraram dívida lançada na Receita Federal! Entregue as "
                "DASN-SIMEI pendentes e clique em 'Apurar/Gerar DAS' no PGMEI para os meses até "
                "13/10/2026 passarem a 'Apurado = Sim'."
            )
        if inp.possui_acao_judicial_divida:
            alertas.append(
                "Ação judicial em andamento: a baixa NÃO é automática — é obrigatório protocolar "
                "pedido com desistência da ação e renúncia ao direito sobre o débito remitido no "
                "Portal da RFB ou Regularize/PGFN (sem honorários advocatícios, art. 6º LC 238)."
            )
        if inp.possui_parcelamento_ativo:
            alertas.append(
                "Parcelamentos/acordos contendo apenas INSS MEI vencido até 13/10/2026 serão "
                "encerrados em 01/01/2027 (o já pago é abatido, sem restituição); acordos mistos "
                "serão revisados automaticamente pela RFB/PGFN."
            )
        if exige_6_meses:
            alertas.append(
                "ARMADILHA DOS 6 MESES (LC 238/2026 art. 5º, § 4º e Portaria 740/2026 art. 10): "
                "o MEI ativo deve pagar rigorosamente EM DIA todos os 6 DAS de janeiro a junho de "
                "2027 (vencimentos de fevereiro a julho/2027). Atrasar qualquer guia cancela "
                "integralmente o perdão e restaura a dívida!"
            )
        else:
            alertas.append(
                "CNPJ baixado ou desenquadrado após o vencimento: segundo o guia da PGFN/Sebrae, "
                "mantém direito ao perdão sobre competências MEI até 13/10/2026 (desde que não "
                "haja desenquadramento retroativo) e NÃO precisa cumprir a condição dos 6 DAS de "
                "2027."
            )
        if valor_residual_icms_iss > ZERO:
            alertas.append(
                f"Parcelas não perdoadas: o perdão NÃO alcança ICMS (R$ 1,00) e ISS (R$ 5,00) do "
                f"DAS — saldo residual estimado de {format_brl(valor_residual_icms_iss)} sobre os "
                f"{inp.meses_em_atraso_ate_corte} meses informados segue devido."
            )
        alertas.append(
            "Impacto previdenciário (INSS): a PGFN/RFB informarão ao INSS as competências "
            "perdoadas; cabe ao INSS definir eventual reflexo na contagem de tempo de contribuição "
            "e carência antes da aposentadoria."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Data de corte das dívidas federais do MEI abrangidas pela remissão",
            prazo_quantidade=0,
            unidade="dias_corridos",
            data_limite=p_cfg.data_corte_vencimento,
            base_legal="LC nº 238/2026, art. 5º; Portaria Conjunta RFB/PGFN nº 740/2026",
        ),
        StatutoryDeadline(
            descricao=(
                "Prazo recomendado para entregar DASN-SIMEI atrasadas e apurar meses no PGMEI"
            ),
            prazo_quantidade=0,
            unidade="dias_corridos",
            data_limite=date(2026, 12, 31),
            base_legal="Orientação Sebrae/PGFN antes da baixa automática de 01/01/2027",
        ),
        StatutoryDeadline(
            descricao="Início do cancelamento automático nos sistemas da RFB e da PGFN",
            prazo_quantidade=0,
            unidade="dias_corridos",
            data_limite=p_cfg.data_inicio_baixa_automatica,
            base_legal="Portaria Conjunta RFB/PGFN nº 740/2026",
        ),
        StatutoryDeadline(
            descricao="Manutenção dos 6 DAS mensais em dia em 2027 (competências 01 a 06/2027)",
            prazo_quantidade=p_cfg.meses_adimplencia_obrigatoria,
            unidade="meses",
            data_limite=cronograma[-1].data_vencimento,
            base_legal=(
                "LC nº 238/2026, art. 5º, § 4º; Portaria Conjunta RFB/PGFN nº 740/2026, art. 10"
            ),
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal do Empreendedor / PGMEI",
            acao=(
                "Consultar todas as competências até 13/10/2026: entregar DASN-SIMEI de anos em "
                "aberto e marcar 'Apurar/Gerar DAS' em qualquer mês com 'Apurado = Não'."
            ),
            documentos_sugeridos=["Conta gov.br Prata ou Ouro"],
            url_oficial="https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao",
        ),
        ActionStep(
            ordem=2,
            canal="Portal Regularize — PGFN (se inscrito em Dívida Ativa)",
            acao=(
                "Conferir débitos inscritos em Dívida Ativa da União e protocolar desistência de "
                "eventual ação judicial sobre os créditos remitidos."
            ),
            documentos_sugeridos=["Conta gov.br", "Número do processo judicial se houver"],
            url_oficial="https://www.regularize.pgfn.gov.br/",
        ),
        ActionStep(
            ordem=3,
            canal="PGMEI / App MEI (Janeiro a Junho de 2027)",
            acao=(
                "Ativar lembretes no calendário para pagar pontualmente os 6 DAS de 2027 "
                "(vencimentos em 22/02, 22/03, 20/04, 20/05, 21/06 e 20/07) e quitar eventuais "
                "saldos residuais de ICMS/ISS."
            ),
            documentos_sugeridos=["Guias DAS mensais emitidas exclusivamente em gov.br/mei"],
            url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei",
        ),
    ]

    return PerdaoDividasResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        data_corte_vencimento=p_cfg.data_corte_vencimento,
        data_inicio_baixa_automatica=p_cfg.data_inicio_baixa_automatica,
        elegivel_remissao=elegivel,
        modalidade_remissao=modalidade,
        pendencias_pre_31_12_2026=pendencias_pre,
        exige_6_meses_em_dia_2027=exige_6_meses,
        valor_estimado_perdoado=valor_perdoado,
        valor_residual_icms_iss_nao_perdoado=valor_residual_icms_iss,
        valor_fora_do_perdao=valor_fora,
        cronograma_6_meses_2027=cronograma,
        risco_golpe=risco_golpe,
        alerta_golpe=alerta_golpe,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=[
            LegalCitation(
                norma="Lei Complementar nº 238/2026",
                dispositivo="Arts. 5º e 6º",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp238.htm",
                resumo=(
                    "Remissão integral dos créditos federais do MEI até 13/10/2026 e "
                    "condição de 6 meses."
                ),
            ),
            LegalCitation(
                norma="Portaria Conjunta RFB/PGFN nº 740/2026",
                dispositivo="Regulamentação integral (22/10/2026)",
                url_oficial=(
                    "https://www.gov.br/pgfn/pt-br/servicos/perguntas-frequentes/"
                    "perguntas-frequentes-perdao-do-mei"
                ),
                resumo=(
                    "Baixa automática a partir de 01/01/2027, exclusão de ICMS/ISS e regra "
                    "dos 6 DAS."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_perdao_dividas_mei"]
