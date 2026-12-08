"""Ferramenta 13: Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Capital de Giro)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from mei_br.core.citations import AVISO_LEGAL_MEI, ActionStep, LegalCitation, StatutoryDeadline
from mei_br.core.money import ZERO, format_brl, quantize_brl
from mei_br.models import (
    CodigoLinhaCredito,
    CreditoOficialInput,
    CreditoOficialResult,
    LinhaCreditoResumo,
    ParcelaResumo,
    SistemaAmortizacao,
)
from mei_br.params import StatutoryParams

_SCALE = 1_000_000_000_000  # 10^12
_PPM_BASE = 1_000_000  # 10^6

_CHECKLIST_ECAC: list[str] = [
    (
        "1. Acessar o Portal e-CAC oficial (cav.receita.fazenda.gov.br) com conta Gov.br "
        "Prata ou Ouro vinculada ao perfil do responsável legal."
    ),
    (
        "2. Abrir o menu 'Pronampe / ProCred 360' -> 'Autorizar Compartilhamento de Dados' e "
        "selecionar o banco público/privado ou cooperativa desejada."
    ),
    (
        "3. Conferir o valor do faturamento autorizado (DASN-SIMEI ou PGDAS-D) antes de "
        "solicitar a operação no aplicativo oficial do banco."
    ),
    (
        "4. Nunca pagar boleto ou Pix antecipado a 'consultores/correspondentes': os bancos "
        "habilitados debitam eventuais encargos apenas na própria operação contratada."
    ),
]


def _div_half_up_int(num: int, den: int) -> int:
    if num <= 0:
        return 0
    return (num * 2 + den) // (2 * den)


def _cents_from_decimal(val: Decimal) -> int:
    return int((quantize_brl(val) * 100).to_integral_value())


def _decimal_from_cents(cents: int) -> Decimal:
    return (Decimal(cents) / Decimal(100)).quantize(Decimal("0.01"))


def _pow12(x: int) -> int:
    x2 = (x * x) // _SCALE
    x4 = (x2 * x2) // _SCALE
    x8 = (x4 * x4) // _SCALE
    return (x8 * x4) // _SCALE


def _annual_pct_cents_to_monthly_ppm(annual_pct_cents: int) -> int:
    if annual_pct_cents <= 0:
        return 0
    target = (10_000 + annual_pct_cents) * 100_000_000
    lo = _SCALE
    hi = 2 * _SCALE
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if _pow12(mid) <= target:
            lo = mid
        else:
            hi = mid - 1
    return _div_half_up_int(lo - _SCALE, _PPM_BASE)


def _monthly_ppm_to_annual_pct_cents(monthly_ppm: int) -> int:
    if monthly_ppm <= 0:
        return 0
    x = _SCALE + monthly_ppm * _PPM_BASE
    x12 = _pow12(x)
    return _div_half_up_int(x12 - _SCALE, 100_000_000)


def _compute_iof_credito_cents(
    valor_cents: int,
    prazo_total_meses: int,
    is_simples_ate_30k: bool,
) -> int:
    if valor_cents <= 0:
        return 0
    dias = min(prazo_total_meses * 30, 365)
    iof_adic = _div_half_up_int(valor_cents * 38, 10_000)
    taxa_diaria_num = 137 if (is_simples_ate_30k and valor_cents <= 3_000_000) else 410
    iof_diario = _div_half_up_int(valor_cents * taxa_diaria_num * dias, 10_000_000)
    return iof_adic + iof_diario


def _compute_cet_monthly_ppm(
    valor_cents: int,
    carencia_meses: int,
    parcelas: list[int],
) -> int:
    if valor_cents <= 0 or not parcelas:
        return 0
    lo = 0
    hi = 300_000
    for _ in range(20):
        mid = (lo + hi + 1) // 2
        factor = _SCALE + mid * _PPM_BASE
        disc = _SCALE
        for _ in range(carencia_meses):
            disc = (disc * factor) // _SCALE
        pv = 0
        for p in parcelas:
            disc = (disc * factor) // _SCALE
            if disc <= 0:
                break
            pv += (p * _SCALE) // disc
        if pv >= valor_cents:
            lo = mid
        else:
            hi = mid - 1
    return lo


@dataclass(frozen=True)
class _AmortizationSim:
    iof_cents: int
    juros_carencia_cents: int
    saldo_pos_carencia_cents: int
    primeira_parcela_cents: int
    ultima_parcela_cents: int
    total_juros_cents: int
    total_pago_cents: int
    cet_anual_cents: int
    resumo: list[ParcelaResumo]


def _simulate_amortization(
    valor_cents: int,
    monthly_ppm: int,
    prazo_meses: int,
    carencia_meses: int,
    sistema: SistemaAmortizacao,
    is_simples_ate_30k: bool,
) -> _AmortizationSim:
    iof_cents = _compute_iof_credito_cents(
        valor_cents, prazo_meses + carencia_meses, is_simples_ate_30k
    )
    saldo = valor_cents + iof_cents
    for _ in range(carencia_meses):
        saldo += _div_half_up_int(saldo * monthly_ppm, _PPM_BASE)
    juros_carencia_cents = saldo - (valor_cents + iof_cents)
    saldo_pos_carencia = saldo

    schedule: list[tuple[int, int, int, int, int, int]] = []
    parcelas: list[int] = []
    total_juros = juros_carencia_cents

    pmt = 0
    if sistema == "price":
        if monthly_ppm == 0:
            pmt = _div_half_up_int(saldo_pos_carencia, prazo_meses)
        else:
            b_pow = _PPM_BASE**prazo_meses
            a_pow = (_PPM_BASE + monthly_ppm) ** prazo_meses
            pmt = _div_half_up_int(
                saldo_pos_carencia * monthly_ppm * a_pow,
                _PPM_BASE * (a_pow - b_pow),
            )
    amort_sac_base = _div_half_up_int(saldo_pos_carencia, prazo_meses)

    for k in range(1, prazo_meses + 1):
        saldo_ini = saldo
        juros_k = _div_half_up_int(saldo_ini * monthly_ppm, _PPM_BASE)
        if sistema == "sac":
            amort_k = saldo_ini if k == prazo_meses else min(saldo_ini, amort_sac_base)
            parcela_k = amort_k + juros_k
        else:
            if k == prazo_meses:
                amort_k = saldo_ini
                parcela_k = amort_k + juros_k
            else:
                parcela_k = pmt
                amort_k = min(saldo_ini, max(0, parcela_k - juros_k))
        saldo = saldo_ini - amort_k
        total_juros += juros_k
        parcelas.append(parcela_k)
        schedule.append((k, saldo_ini, amort_k, juros_k, parcela_k, saldo))

    total_pago = sum(parcelas)
    cet_monthly_ppm = _compute_cet_monthly_ppm(valor_cents, carencia_meses, parcelas)
    cet_anual_cents = _monthly_ppm_to_annual_pct_cents(cet_monthly_ppm)

    raw_ckpts = [1, max(1, prazo_meses // 3), max(1, (2 * prazo_meses) // 3), prazo_meses]
    unique_ckpts: list[int] = []
    for c in raw_ckpts:
        if c not in unique_ckpts:
            unique_ckpts.append(c)

    resumo = [
        ParcelaResumo(
            mes=row[0],
            saldo_inicial=_decimal_from_cents(row[1]),
            amortizacao=_decimal_from_cents(row[2]),
            juros=_decimal_from_cents(row[3]),
            valor_parcela=_decimal_from_cents(row[4]),
            saldo_devedor_final=_decimal_from_cents(row[5]),
        )
        for row in schedule
        if row[0] in unique_ckpts
    ]

    return _AmortizationSim(
        iof_cents=iof_cents,
        juros_carencia_cents=juros_carencia_cents,
        saldo_pos_carencia_cents=saldo_pos_carencia,
        primeira_parcela_cents=parcelas[0],
        ultima_parcela_cents=parcelas[-1],
        total_juros_cents=total_juros,
        total_pago_cents=total_pago,
        cet_anual_cents=cet_anual_cents,
        resumo=resumo,
    )


def evaluate_credito_oficial_mei(
    inp: CreditoOficialInput,
    params: StatutoryParams,
) -> CreditoOficialResult:
    """Compara ProCred 360 (Lei 14.995), Pronampe (Lei 13.999) e Capital de Giro."""
    cred = params.credito_oficial
    selic = (
        quantize_brl(inp.taxa_selic_anual_pct)
        if inp.taxa_selic_anual_pct is not None
        else cred.selic_anual_referencia_pct
    )
    mercado_am = (
        quantize_brl(inp.taxa_mercado_mensal_pct)
        if inp.taxa_mercado_mensal_pct is not None
        else cred.mercado_taxa_mensal_referencia_pct
    )

    fat_cents = _cents_from_decimal(inp.faturamento_anual_declarado)
    desejado_cents = _cents_from_decimal(inp.valor_desejado)
    saldo_pronampe_cents = _cents_from_decimal(inp.saldo_devedor_pronampe_ativo)

    selic_cents = _cents_from_decimal(selic)
    mercado_am_cents = _cents_from_decimal(mercado_am)
    mercado_monthly_ppm = mercado_am_cents * 100  # 3.20% -> 320 cents -> 32000 ppm (0.032)
    mercado_anual_cents = _monthly_ppm_to_annual_pct_cents(mercado_monthly_ppm)

    is_simples_line = True

    def _build_line(
        codigo: CodigoLinhaCredito,
        nome: str,
        elegivel: bool,
        motivo_ineleg: str | None,
        limite_cents: int,
        anual_nominal_cents: int,
        monthly_ppm: int,
        prazo_max: int,
        carencia_max: int,
        compare_with_market: bool,
    ) -> LinhaCreditoResumo:
        prazo_ap = min(inp.prazo_meses, prazo_max)
        car_ap = min(inp.carencia_meses, carencia_max)
        mensal_eq_cents = _div_half_up_int(monthly_ppm, 100)

        if not elegivel or limite_cents <= 0:
            return LinhaCreditoResumo(
                codigo=codigo,
                nome=nome,
                elegivel=False,
                motivo_inelegibilidade=motivo_ineleg,
                limite_maximo_linha=_decimal_from_cents(max(0, limite_cents)),
                valor_simulado_brl=ZERO,
                limitado_pelo_teto_linha=False,
                prazo_aplicado_meses=prazo_ap,
                carencia_aplicada_meses=car_ap,
                taxa_anual_nominal_pct=_decimal_from_cents(anual_nominal_cents),
                taxa_mensal_equivalente_pct=_decimal_from_cents(mensal_eq_cents),
                cet_anual_aproximado_pct=ZERO,
                juros_capitalizados_carencia=ZERO,
                saldo_apos_carencia=ZERO,
                primeira_parcela=ZERO,
                ultima_parcela=ZERO,
                total_juros=ZERO,
                total_iof_estimado=ZERO,
                total_pago=ZERO,
                economia_vs_mercado_brl=ZERO,
                resumo_amortizacao=[],
            )

        limitado = desejado_cents > limite_cents
        valor_sim_cents = min(desejado_cents, limite_cents)
        sim = _simulate_amortization(
            valor_sim_cents,
            monthly_ppm,
            prazo_ap,
            car_ap,
            inp.sistema,
            is_simples_line,
        )
        total_pago_cents = sim.total_pago_cents

        economia_cents = 0
        if compare_with_market:
            mkt_equiv = _simulate_amortization(
                valor_sim_cents,
                mercado_monthly_ppm,
                prazo_ap,
                car_ap,
                inp.sistema,
                is_simples_line,
            )
            economia_cents = max(0, mkt_equiv.total_pago_cents - total_pago_cents)

        return LinhaCreditoResumo(
            codigo=codigo,
            nome=nome,
            elegivel=True,
            motivo_inelegibilidade=None,
            limite_maximo_linha=_decimal_from_cents(limite_cents),
            valor_simulado_brl=_decimal_from_cents(valor_sim_cents),
            limitado_pelo_teto_linha=limitado,
            prazo_aplicado_meses=prazo_ap,
            carencia_aplicada_meses=car_ap,
            taxa_anual_nominal_pct=_decimal_from_cents(anual_nominal_cents),
            taxa_mensal_equivalente_pct=_decimal_from_cents(mensal_eq_cents),
            cet_anual_aproximado_pct=_decimal_from_cents(sim.cet_anual_cents),
            juros_capitalizados_carencia=_decimal_from_cents(sim.juros_carencia_cents),
            saldo_apos_carencia=_decimal_from_cents(sim.saldo_pos_carencia_cents),
            primeira_parcela=_decimal_from_cents(sim.primeira_parcela_cents),
            ultima_parcela=_decimal_from_cents(sim.ultima_parcela_cents),
            total_juros=_decimal_from_cents(sim.total_juros_cents),
            total_iof_estimado=_decimal_from_cents(sim.iof_cents),
            total_pago=_decimal_from_cents(total_pago_cents),
            economia_vs_mercado_brl=_decimal_from_cents(economia_cents),
            resumo_amortizacao=sim.resumo,
        )

    # 1) ProCred 360 (Lei 14.995/2024)
    procred_fat_max_cents = _cents_from_decimal(cred.procred_faturamento_max_anual)
    procred_teto_op_cents = _cents_from_decimal(cred.procred_teto_operacao)
    procred_pct_num = 50 if inp.lideranca_feminina_ou_selo_mulher else 30
    procred_anual_cents = selic_cents + _cents_from_decimal(cred.procred_spread_anual_max_pct)
    procred_ppm = _annual_pct_cents_to_monthly_ppm(procred_anual_cents)

    procred_elegivel = inp.porte in ("mei", "me_ate_360k") and fat_cents <= procred_fat_max_cents
    if not procred_elegivel:
        procred_motivo: str | None = (
            "ProCred 360 restrito a MEI e Microempresas com faturamento anual de até "
            f"{format_brl(cred.procred_faturamento_max_anual)} (Lei nº 14.995/2024)."
        )
        procred_limite_cents = 0
    else:
        procred_motivo = None
        raw_lim = _div_half_up_int(fat_cents * procred_pct_num, 100)
        procred_limite_cents = min(procred_teto_op_cents, raw_lim)

    linha_procred = _build_line(
        "procred_360",
        "ProCred 360 (Programa Acredita)",
        procred_elegivel,
        procred_motivo,
        procred_limite_cents,
        procred_anual_cents,
        procred_ppm,
        cred.procred_prazo_max_meses,
        cred.procred_carencia_max_meses,
        True,
    )

    # 2) Pronampe / FGO (Lei 13.999/2020)
    pronampe_fat_max_cents = _cents_from_decimal(cred.pronampe_faturamento_max_anual)
    pronampe_anual_cents = selic_cents + _cents_from_decimal(cred.pronampe_spread_anual_max_pct)
    pronampe_ppm = _annual_pct_cents_to_monthly_ppm(pronampe_anual_cents)

    raw_pronampe_lim = _div_half_up_int(fat_cents * 30, 100)
    pronampe_limite_cents = max(0, raw_pronampe_lim - saldo_pronampe_cents)
    pronampe_elegivel = fat_cents <= pronampe_fat_max_cents and pronampe_limite_cents > 0
    if fat_cents > pronampe_fat_max_cents:
        pronampe_motivo: str | None = (
            "Faturamento supera o teto do Pronampe "
            f"({format_brl(cred.pronampe_faturamento_max_anual)})."
        )
    elif pronampe_limite_cents <= 0:
        pronampe_motivo = (
            "Limite de 30% do faturamento anual já integralmente comprometido pelo saldo "
            "devedor Pronampe informado."
        )
    else:
        pronampe_motivo = None

    linha_pronampe = _build_line(
        "pronampe",
        "Pronampe / FGO (Garantia União)",
        pronampe_elegivel,
        pronampe_motivo,
        pronampe_limite_cents,
        pronampe_anual_cents,
        pronampe_ppm,
        cred.pronampe_prazo_max_meses,
        cred.pronampe_carencia_max_meses,
        True,
    )

    # 3) Capital de Giro Bancário Padrão (Mercado)
    linha_mercado = _build_line(
        "capital_giro_mercado",
        "Capital de Giro Bancário (Mercado)",
        True,
        None,
        desejado_cents,
        mercado_anual_cents,
        mercado_monthly_ppm,
        60,
        12,
        False,
    )

    linhas = [linha_procred, linha_pronampe, linha_mercado]
    rank_tie: dict[CodigoLinhaCredito, int] = {
        "procred_360": 0,
        "pronampe": 1,
        "capital_giro_mercado": 2,
    }
    eligible_lines = [line for line in linhas if line.elegivel]
    best_line = min(
        eligible_lines,
        key=lambda item: (item.cet_anual_aproximado_pct, rank_tie[item.codigo]),
    )
    econ_max = max(
        (line.economia_vs_mercado_brl for line in eligible_lines),
        default=ZERO,
    )

    alertas: list[str] = []
    if inp.pedido_taxa_antecipada_intermediario:
        alertas.append(
            "GOLPE DETECTADO (TAXA ANTECIPADA): nenhum banco oficial ou programa do Governo "
            "(ProCred 360 / Pronampe) cobra depósito prévio, seguro fiança via Pix ou taxa de "
            "liberação para aprovar empréstimo."
        )
    alertas.append(
        "Aviso anti-golpe: compartilhe seu faturamento apenas diretamente no Portal e-CAC "
        "(.gov.br) e negocie exclusivamente nos canais oficiais do banco habilitado."
    )
    if inp.lideranca_feminina_ou_selo_mulher and linha_procred.elegivel:
        alertas.append(
            "CONDIÇÃO ESPECIAL MULHERES EMPREENDEDORAS: teto do ProCred 360 ampliado de 30% "
            f"para 50% do faturamento anual (limite calculado de "
            f"{format_brl(linha_procred.limite_maximo_linha)})."
        )
    if inp.carencia_meses > 0:
        alertas.append(
            f"Efeito da carência ({inp.carencia_meses} meses): durante a carência sem pagamento "
            "de parcela, os juros são capitalizados mensalmente ao saldo devedor antes da 1ª "
            "amortização."
        )
    if not linha_procred.elegivel and linha_pronampe.elegivel:
        alertas.append(
            "ProCred 360 indisponível para este porte/faturamento: o Pronampe passa a ser a "
            "melhor linha oficial subsidiada com garantia do FGO."
        )
    if any(
        line.elegivel and line.limitado_pelo_teto_linha for line in (linha_procred, linha_pronampe)
    ):
        alertas.append(
            "Valor solicitado superior ao teto de pelo menos uma linha oficial: a simulação "
            "respeitou automaticamente o limite legal elegível pelo faturamento."
        )

    prazos = [
        StatutoryDeadline(
            descricao="Prazo máximo de amortização do ProCred 360 (até 12 meses de carência)",
            prazo_quantidade=cred.procred_prazo_max_meses,
            unidade="meses",
            base_legal="Lei nº 14.995/2024 e regulamentação operacional do FGO/Acredita",
        ),
        StatutoryDeadline(
            descricao="Prazo máximo de amortização do Pronampe (até 11 meses de carência)",
            prazo_quantidade=cred.pronampe_prazo_max_meses,
            unidade="meses",
            base_legal="Lei nº 13.999/2020, art. 3º",
        ),
    ]

    passos = [
        ActionStep(
            ordem=1,
            canal="Portal e-CAC da Receita Federal (Compartilhamento Faturamento)",
            acao=(
                "Autorizar o compartilhamento de dados da DASN-SIMEI ou PGDAS-D no módulo "
                "'Pronampe / ProCred 360' do e-CAC antes de solicitar a proposta no banco."
            ),
            documentos_sugeridos=["Conta Gov.br Prata/Ouro", "Última DASN-SIMEI ou PGDAS-D"],
            url_oficial="https://cav.receita.fazenda.gov.br/",
        ),
        ActionStep(
            ordem=2,
            canal="Programa Acredita / Bancos Públicos, Privados e Cooperativas Habilitadas",
            acao=(
                "Solicitar proposta formal comparando o Custo Efetivo Total (CET) no contrato e "
                "dispensando qualquer venda casada de seguros ou títulos de capitalização."
            ),
            documentos_sugeridos=["CCMEI ou Contrato Social", "Protocolo de autorização e-CAC"],
            url_oficial="https://www.gov.br/memp/pt-br/programa-acredita",
        ),
    ]

    fundamento = [
        LegalCitation(
            norma="Lei nº 14.995/2024 (Programa Acredita / ProCred 360)",
            dispositivo="Taxa máxima Selic + 5% a.a., 30% (ou 50% liderança feminina) até R$ 150k",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14995.htm",
            resumo=(
                "Institui crédito com garantia do FGO para MEIs e microempresas com receita bruta "
                "anual de até R$ 360 mil."
            ),
        ),
        LegalCitation(
            norma="Lei nº 13.999/2020 (Pronampe / FGO)",
            dispositivo="Art. 2º e art. 3º (até 30% do faturamento e Selic + 6% a.a.)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l13999.htm",
            resumo=(
                "Linha permanente garantida pelo FGO para capital de giro e investimento de MEs "
                "e EPPs até R$ 4,8 milhões/ano."
            ),
        ),
        LegalCitation(
            norma="Decreto nº 6.306/2007 (Regulamento do IOF)",
            dispositivo="Art. 7º (IOF adicional 0,38% + alíquota diária reduzida Simples até 30k)",
            url_oficial="https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm",
            resumo=(
                "Define a incidência de IOF em operações de crédito PJ e alíquota diária reduzida "
                "para optantes do Simples Nacional em operações até R$ 30 mil."
            ),
        ),
    ]

    return CreditoOficialResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        porte=inp.porte,
        sistema=inp.sistema,
        taxa_selic_utilizada_pct=selic,
        taxa_mercado_mensal_utilizada_pct=mercado_am,
        melhor_linha_codigo=best_line.codigo,
        melhor_linha_nome=best_line.nome,
        economia_maxima_vs_mercado_brl=econ_max,
        linhas=linhas,
        checklist_ecac_compartilhamento=list(_CHECKLIST_ECAC),
        alerta_golpe_taxa_antecipada=inp.pedido_taxa_antecipada_intermediario,
        alertas=alertas,
        prazos=prazos,
        passos_praticos=passos,
        fundamento_legal=fundamento,
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_credito_oficial_mei"]
