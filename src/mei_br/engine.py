"""Fachada principal do motor determinístico zero-PII `mei-br`."""

from __future__ import annotations

from datetime import date

from mei_br.models import (
    CalendarioObrigacoesInput,
    CalendarioObrigacoesResult,
    CapitalGiroSplitInput,
    CapitalGiroSplitResult,
    CnaeLookupInput,
    CnaeLookupResult,
    ComprasPublicasInput,
    ComprasPublicasResult,
    ConflitosMeiInput,
    ConflitosMeiResult,
    CreditoOficialInput,
    CreditoOficialResult,
    DesenquadramentoInput,
    DesenquadramentoResult,
    ExportacaoProdutosInput,
    ExportacaoProdutosResult,
    ExportacaoServicosInput,
    ExportacaoServicosResult,
    FatorRInput,
    FatorRResult,
    FuncionarioMeiInput,
    FuncionarioMeiResult,
    GuiaOperacaoMeiInput,
    GuiaOperacaoMeiResult,
    ImportacaoProdutosInput,
    ImportacaoProdutosResult,
    IrpfMeiInput,
    IrpfMeiResult,
    NanoempreendedorInput,
    NanoempreendedorResult,
    ParcelamentoDividasInput,
    ParcelamentoDividasResult,
    PerdaoDividasInput,
    PerdaoDividasResult,
    PrecoNfseInput,
    PrecoNfseResult,
    PrevidenciaMeiInput,
    PrevidenciaMeiResult,
    RaioXInput,
    RaioXResult,
    ReformaTributariaMeInput,
    ReformaTributariaMeResult,
    RescisaoEquipeInput,
    RescisaoEquipeResult,
    RetiradaSociosMeInput,
    RetiradaSociosMeResult,
    SegregacaoPgdasInput,
    SegregacaoPgdasResult,
    SimplesVsPresumidoInput,
    SimplesVsPresumidoResult,
    UnitEconomicsDifalInput,
    UnitEconomicsDifalResult,
    ValidadorXmlInput,
    ValidadorXmlResult,
)
from mei_br.params import load_anexo_xi_catalog, load_ncm_comex_catalog, load_params
from mei_br.rules.calendario_obrigacoes import evaluate_calendario_obrigacoes
from mei_br.rules.capital_giro_split import evaluate_capital_giro_split
from mei_br.rules.cnae_anexo_xi import evaluate_cnae_mei
from mei_br.rules.compras_publicas import evaluate_compras_publicas_mei
from mei_br.rules.conflitos_mei import evaluate_conflitos_mei
from mei_br.rules.credito_mei import evaluate_credito_oficial_mei
from mei_br.rules.desenquadramento import evaluate_desenquadramento_mei
from mei_br.rules.exportacao_produtos import evaluate_exportacao_produtos
from mei_br.rules.exportacao_servicos import evaluate_exportacao_servicos
from mei_br.rules.fator_r import evaluate_fator_r_me
from mei_br.rules.funcionario_mei import evaluate_funcionario_mei
from mei_br.rules.guia_mei import evaluate_guia_operacao_mei
from mei_br.rules.importacao_produtos import evaluate_importacao_produtos
from mei_br.rules.irpf_mei import evaluate_irpf_mei
from mei_br.rules.nanoempreendedor import evaluate_nanoempreendedor_mei_me
from mei_br.rules.parcelamento import evaluate_parcelamento_dividas
from mei_br.rules.perdao_dividas import evaluate_perdao_dividas_mei
from mei_br.rules.preco_nfse import evaluate_preco_nfse_mei
from mei_br.rules.previdencia_mei import evaluate_previdencia_mei
from mei_br.rules.raio_x import evaluate_raio_x
from mei_br.rules.reforma_tributaria import evaluate_reforma_tributaria_me
from mei_br.rules.rescisao_equipe import evaluate_rescisao_equipe
from mei_br.rules.retirada_socios import evaluate_retirada_socios_me
from mei_br.rules.segregacao_pgdas import evaluate_segregacao_pgdas
from mei_br.rules.simples_vs_presumido import evaluate_simples_vs_presumido
from mei_br.rules.unit_economics import evaluate_unit_economics_difal
from mei_br.rules.validador_xml import evaluate_validador_xml


def run_cnae_mei(
    inp: CnaeLookupInput,
    reference_date: date | None = None,
) -> CnaeLookupResult:
    """Executa a consulta ao Anexo XI oficial para a data de referência."""
    params = load_params(reference_date)
    catalog = load_anexo_xi_catalog()
    return evaluate_cnae_mei(inp, params, catalog)


def run_desenquadramento_mei(
    inp: DesenquadramentoInput,
    reference_date: date | None = None,
) -> DesenquadramentoResult:
    """Executa o termômetro de desenquadramento, regra dos 80% e comparativo MEI -> ME."""
    params = load_params(reference_date)
    return evaluate_desenquadramento_mei(inp, params, reference_date=reference_date)


def run_perdao_dividas_mei(
    inp: PerdaoDividasInput,
    reference_date: date | None = None,
) -> PerdaoDividasResult:
    """Avalia o perdão federal de dívidas do MEI (LC 238/2026) e detector anti-golpe."""
    params = load_params(reference_date)
    return evaluate_perdao_dividas_mei(inp, params)


def run_funcionario_mei(
    inp: FuncionarioMeiInput,
    reference_date: date | None = None,
) -> FuncionarioMeiResult:
    """Calcula custo real e conformidade legal de 1 ou 2 empregados no MEI."""
    params = load_params(reference_date)
    return evaluate_funcionario_mei(inp, params)


def run_preco_nfse_mei(
    inp: PrecoNfseInput,
    reference_date: date | None = None,
) -> PrecoNfseResult:
    """Calcula precificação, ponto de equilíbrio, regras de NF-e/NFS-e e multa MAED."""
    params = load_params(reference_date)
    return evaluate_preco_nfse_mei(inp, params)


def run_compras_publicas_mei(
    inp: ComprasPublicasInput,
    reference_date: date | None = None,
) -> ComprasPublicasResult:
    """Avalia enquadramento em compras públicas (Contrata+Brasil, LC 238, PNCP e art. 18-B)."""
    params = load_params(reference_date)
    return evaluate_compras_publicas_mei(inp, params)


def run_irpf_mei(
    inp: IrpfMeiInput,
    reference_date: date | None = None,
) -> IrpfMeiResult:
    """Apura lucro isento vs. tributável do MEI e impacto da Lei 15.270/2025 no IRPF."""
    params = load_params(reference_date)
    return evaluate_irpf_mei(inp, params)


def run_fator_r_me(
    inp: FatorRInput,
    reference_date: date | None = None,
) -> FatorRResult:
    """Otimiza Fator R >= 28% e pró-labore mínimo para tributação pelo Anexo III."""
    params = load_params(reference_date)
    return evaluate_fator_r_me(inp, params)


def run_previdencia_mei(
    inp: PrevidenciaMeiInput,
    reference_date: date | None = None,
) -> PrevidenciaMeiResult:
    """Avalia carências, qualidade de segurado e complementação GPS 1910 do MEI."""
    params = load_params(reference_date)
    return evaluate_previdencia_mei(inp, params)


def run_reforma_tributaria_me(
    inp: ReformaTributariaMeInput,
    reference_date: date | None = None,
) -> ReformaTributariaMeResult:
    """Compara Simples Unificado (DAS) vs. Regime Híbrido (IBS/CBS por fora) na ME."""
    params = load_params(reference_date)
    return evaluate_reforma_tributaria_me(inp, params)


def run_exportacao_servicos(
    inp: ExportacaoServicosInput,
    reference_date: date | None = None,
) -> ExportacaoServicosResult:
    """Simula exportação de serviços (MEI vs. ME), isenções PGDAS-D, IOF 0% e vedação CNAE."""
    params = load_params(reference_date)
    catalog = load_anexo_xi_catalog()
    return evaluate_exportacao_servicos(inp, params, catalog)


def run_conflitos_mei(
    inp: ConflitosMeiInput,
    reference_date: date | None = None,
) -> ConflitosMeiResult:
    """Diagnostica conflitos do MEI (CLT, INSS, Seguro-Desemprego, Bolsa Família e impedimentos)."""
    params = load_params(reference_date)
    return evaluate_conflitos_mei(inp, params)


def run_credito_oficial_mei(
    inp: CreditoOficialInput,
    reference_date: date | None = None,
) -> CreditoOficialResult:
    """Compara ProCred 360, Pronampe e Capital de Giro com CET e tabela Price/SAC."""
    params = load_params(reference_date)
    return evaluate_credito_oficial_mei(inp, params)


def run_guia_operacao_mei(
    inp: GuiaOperacaoMeiInput,
    reference_date: date | None = None,
) -> GuiaOperacaoMeiResult:
    """Executa Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar ou Baixar MEI)."""
    params = load_params(reference_date)
    return evaluate_guia_operacao_mei(inp, params)


def run_segregacao_pgdas(
    inp: SegregacaoPgdasInput,
    reference_date: date | None = None,
) -> SegregacaoPgdasResult:
    """Simula segregação PGDAS-D (monofásicos, ICMS-ST e ISS retido) e recuperação em 5 anos."""
    params = load_params(reference_date)
    return evaluate_segregacao_pgdas(inp, params)


def run_simples_vs_presumido(
    inp: SimplesVsPresumidoInput,
    reference_date: date | None = None,
) -> SimplesVsPresumidoResult:
    """Compara Simples Nacional (Anexos I-V / Anexo IV c/ CPP fora) vs. Lucro Presumido."""
    params = load_params(reference_date)
    return evaluate_simples_vs_presumido(inp, params)


def run_nanoempreendedor_mei_me(
    inp: NanoempreendedorInput,
    reference_date: date | None = None,
) -> NanoempreendedorResult:
    """Compara Nanoempreendedor (LC 214/2025), MEI e ME considerando INSS e IRPF 2027."""
    params = load_params(reference_date)
    return evaluate_nanoempreendedor_mei_me(inp, params)


def run_retirada_socios_me(
    inp: RetiradaSociosMeInput,
    reference_date: date | None = None,
) -> RetiradaSociosMeResult:
    """Planeja pro-labore, lucros isentos, trava R$ 50k/mes e tipo societario EI/SLU/LTDA."""
    params = load_params(reference_date)
    return evaluate_retirada_socios_me(inp, params)


def run_parcelamento_dividas(
    inp: ParcelamentoDividasInput,
    reference_date: date | None = None,
) -> ParcelamentoDividasResult:
    """Atualiza DAS em atraso, compara PGFN vs. Ordinario 60x e risco de exclusao."""
    params = load_params(reference_date)
    return evaluate_parcelamento_dividas(inp, params)


def run_unit_economics_difal(
    inp: UnitEconomicsDifalInput,
    reference_date: date | None = None,
) -> UnitEconomicsDifalResult:
    """Compara unit economics canal a canal e calcula DIFAL interestadual e trava 80%."""
    params = load_params(reference_date)
    return evaluate_unit_economics_difal(inp, params)


def run_rescisao_equipe(
    inp: RescisaoEquipeInput,
    reference_date: date | None = None,
) -> RescisaoEquipeResult:
    """Simula TRCT, picos de ferias/13o, custo de equipe MEI vs. ME e Fator R."""
    params = load_params(reference_date)
    return evaluate_rescisao_equipe(inp, params)


def run_calendario_obrigacoes(
    inp: CalendarioObrigacoesInput,
    reference_date: date | None = None,
) -> CalendarioObrigacoesResult:
    """Gera calendario anual de obrigacoes fiscais/trabalhistas, DET, NFS-e e .ics."""
    params = load_params(reference_date)
    return evaluate_calendario_obrigacoes(inp, params)


def run_capital_giro_split(
    inp: CapitalGiroSplitInput,
    reference_date: date | None = None,
) -> CapitalGiroSplitResult:
    """Calcula ciclo financeiro (NCG), impacto do Split Payment e necessidade de giro."""
    params = load_params(reference_date)
    return evaluate_capital_giro_split(inp, params)


def run_validador_xml(
    inp: ValidadorXmlInput,
    reference_date: date | None = None,
) -> ValidadorXmlResult:
    """Audita resumo estruturado e zero-PII de XML NF-e, NFC-e ou NFS-e Padrao Nacional."""
    params = load_params(reference_date)
    return evaluate_validador_xml(inp, params)


def run_raio_x(
    inp: RaioXInput,
    reference_date: date | None = None,
) -> RaioXResult:
    """Orquestra diagnostico unificado zero-PII MEI/ME com Top 3 Riscos e Economias."""
    params = load_params(reference_date)
    catalog = load_anexo_xi_catalog()
    return evaluate_raio_x(inp, params, catalog, reference_date=reference_date)


def run_importacao_produtos(
    inp: ImportacaoProdutosInput,
    reference_date: date | None = None,
) -> ImportacaoProdutosResult:
    """Simula importação de produtos (RTS/DUIMP, NCM offline, Radar e 5 regimes)."""
    params = load_params(reference_date)
    catalog = load_ncm_comex_catalog()
    return evaluate_importacao_produtos(inp, params, catalog)


def run_exportacao_produtos(
    inp: ExportacaoProdutosInput,
    reference_date: date | None = None,
) -> ExportacaoProdutosResult:
    """Simula exportação de produtos (Exporta Fácil / DU-E, NCM, imunidades e 5 regimes)."""
    params = load_params(reference_date)
    catalog = load_ncm_comex_catalog()
    return evaluate_exportacao_produtos(inp, params, catalog)


__all__ = [
    "run_calendario_obrigacoes",
    "run_capital_giro_split",
    "run_cnae_mei",
    "run_compras_publicas_mei",
    "run_conflitos_mei",
    "run_credito_oficial_mei",
    "run_desenquadramento_mei",
    "run_exportacao_produtos",
    "run_exportacao_servicos",
    "run_fator_r_me",
    "run_funcionario_mei",
    "run_guia_operacao_mei",
    "run_importacao_produtos",
    "run_irpf_mei",
    "run_nanoempreendedor_mei_me",
    "run_parcelamento_dividas",
    "run_perdao_dividas_mei",
    "run_preco_nfse_mei",
    "run_previdencia_mei",
    "run_raio_x",
    "run_reforma_tributaria_me",
    "run_rescisao_equipe",
    "run_retirada_socios_me",
    "run_segregacao_pgdas",
    "run_simples_vs_presumido",
    "run_unit_economics_difal",
    "run_validador_xml",
]
