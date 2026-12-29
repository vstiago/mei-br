"""Servidor MCP (Official SDK v2 MCPServer) para o toolkit zero-PII `mei-br`."""

from __future__ import annotations

import json
import logging
from datetime import date
from typing import Any

from ecobr_core.mcp import READ_ONLY_ANNOTATIONS, run_stdio_server, to_safe_tool_error
from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import ValidationError

from mei_br import __version__
from mei_br.core.pncp_client import (
    PncpFetcher,
    fetch_pncp_index,
    fetch_pncp_uf,
    search_pncp_notices,
    validate_uf,
)
from mei_br.core.zero_pii import MEI_ZERO_PII_POLICY, detect_pii_in_string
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
    PncpBuscaInput,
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
from mei_br.params import (
    list_parameter_versions,
    load_anexo_xi_catalog,
    load_ncm_comex_catalog,
    load_params,
)

logger = logging.getLogger(__name__)

READ_ONLY_EXTERNAL_ANNOTATIONS = ToolAnnotations(
    read_only_hint=True,
    destructive_hint=False,
    idempotent_hint=True,
    open_world_hint=True,
)

MCP_TOOL_NAMES: tuple[str, ...] = (
    "consultar_cnae_mei",
    "simular_desenquadramento_mei",
    "avaliar_perdao_dividas_mei",
    "calcular_funcionario_mei",
    "simular_preco_e_nf_mei",
    "avaliar_venda_governo_mei",
    "simular_irpf_mei",
    "otimizar_fator_r_me",
    "avaliar_previdencia_mei",
    "simular_reforma_tributaria_me",
    "simular_exportacao_servicos",
    "diagnosticar_conflitos_mei",
    "simular_credito_oficial_mei",
    "guia_oficial_mei_antigolpe",
    "simular_segregacao_pgdas",
    "comparar_simples_vs_presumido",
    "comparar_nanoempreendedor_mei_me",
    "planejar_retirada_socios_me",
    "simular_parcelamento_dividas",
    "simular_unit_economics_difal",
    "simular_rescisao_equipe_mei_me",
    "gerar_calendario_obrigacoes_ics",
    "simular_capital_de_giro_split",
    "auditar_resumo_xml_fiscal",
    "diagnostico_completo_mei_me",
    "simular_importacao_produtos",
    "simular_exportacao_produtos",
    "buscar_editais_pncp",
)

MCP_PROMPT_NAMES: tuple[str, ...] = (
    "diagnostico-completo-mei",
    "planejar-migracao-mei-para-me",
    "checklist-virada-2027",
    "avaliar-edital-pncp",
)

MCP_RESOURCE_URIS: tuple[str, ...] = (
    "mei-br://anexo-xi",
    "mei-br://ncm-comex",
    "mei-br://pncp-radar/index",
)

MCP_RESOURCE_TEMPLATE_URIS: tuple[str, ...] = (
    "mei-br://params/{version}",
    "mei-br://pncp-radar/{uf}",
)

_INSTRUCTIONS = (
    "Use apenas dados anônimos (valores numéricos, categorias MEI, prazos e flags booleanas). "
    "NUNCA envie CNPJ, CPF, NIS, PIS, nome, razão social, endereço, e-mail, telefone, chave Pix, "
    "código de acesso do Simples/eSocial ou número de nota fiscal - solicitações com PII são "
    "estritamente rejeitadas (inclusive em prompts e templates de resource). Informe "
    "`data_referencia` (YYYY-MM-DD) para alternar entre `2026-10`, `2027-01` (provisório LC 238 "
    "R$ 110 mil) e `2028-01` (provisório R$ 140 mil). Aproveite os 4 Prompts guiados e os "
    "Resources (`mei-br://anexo-xi`, `mei-br://ncm-comex`, `mei-br://params/{version}`, "
    "`mei-br://pncp-radar/index` e `mei-br://pncp-radar/{uf}`)."
)


def _parse_reference_date(data_referencia: str | None) -> date | None:
    if data_referencia is None:
        return None
    try:
        return date.fromisoformat(data_referencia)
    except ValueError as exc:
        raise ToolError(
            f"Data de referência inválida: '{data_referencia}'. Use o formato ISO YYYY-MM-DD."
        ) from exc


def _ensure_zero_pii_arg(name: str, value: str) -> None:
    reason = detect_pii_in_string(value)
    if reason:
        raise ToolError(f"Parâmetro '{name}' rejeitado pela política zero-PII: {reason}")


def _to_tool_error(exc: Exception) -> ToolError:
    return to_safe_tool_error(exc, policy=MEI_ZERO_PII_POLICY)


def create_mcp_server(*, pncp_fetcher: PncpFetcher | None = None) -> MCPServer:
    """Constrói e registra 28 ferramentas, 4 prompts guiados e 5 resources no `MCPServer` v2."""
    server = MCPServer(
        name="mei-br",
        title="MEI Brasil (Zero-PII) - LC 238/2026, Lei 15.270/2025 & CGSN 190/196/198",
        description=(
            "Motor determinístico, zero-PII e MCP v2 (28 ferramentas, 4 prompts guiados e 5 "
            "resources) para MEI e Microempresa (ME): Raio-X Completo, Anexo XI + art. 18-B, "
            "teto/80% compras, perdão LC 238, 1-2 empregados, NFS-e 2027, Contrata+Brasil & Radar "
            "PNCP, IRPF, Fator R, PGDAS-D, Presumido, Reforma IBS/CBS, Split Payment, XML, "
            "importação e exportação de produtos/NCM e calendário .ics."
        ),
        instructions=_INSTRUCTIONS,
        version=__version__,
        website_url="https://vstiago.github.io/mei-br/",
    )

    @server.tool(
        title="Consultar CNAE e Ocupações do MEI (Anexo XI)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def consultar_cnae_mei(
        entrada: CnaeLookupInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Pesquisa nas 471 ocupações do Anexo XI + vedações, calcula DAS e alerta art. 18-B."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_cnae_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Desenquadramento, 80% de Compras e MEI vs ME",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_desenquadramento_mei(
        entrada: DesenquadramentoInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula teto proporcional, DAS do excesso, trava de 80%, CGSN 198 e comparativo ME."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_desenquadramento_mei(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Avaliar Perdão de Dívidas MEI (LC 238/2026) e Boletos",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def avaliar_perdao_dividas_mei(
        entrada: PerdaoDividasInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Avalia remissão de INSS até 13/10/2026, 6 meses de 2027, ICMS/ISS residual e golpes."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_perdao_dividas_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Calcular Custo Real de 1 ou 2 Funcionários no MEI",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def calcular_funcionario_mei(
        entrada: FuncionarioMeiInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula 3% INSS, 8% FGTS, provisões de 13º/férias/40% e teto da LC 238/2026 art. 18-C."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_funcionario_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Formação de Preço, Nota Fiscal e Multa MAED",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_preco_e_nf_mei(
        entrada: PrecoNfseInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula preço sugerido, equilíbrio, roteador NF 2026-2027 (PF/PJ/misto) e MAED."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_preco_nfse_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Avaliar Enquadramento para Vender ao Governo (MEI/ME)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def avaliar_venda_governo_mei(
        entrada: ComprasPublicasInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Roteia Contrata+Brasil, art. 48 I/IV (LC 238), impacto no teto e art. 18-B."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_compras_publicas_mei(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Lucro Isento vs. Tributável do MEI no IRPF (Lei 15.270)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_irpf_mei(
        entrada: IrpfMeiInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula isenção 8%/16%/32%, obrigatoriedade, IRPF Lei 15.270 e ponto contábil."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_irpf_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Otimizar Fator R (>= 28%) e Pró-Labore na ME (Anexo V -> Anexo III)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def otimizar_fator_r_me(
        entrada: FatorRInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula pró-labore mínimo p/ 28%, DAS, 11% INSS, IRRF Lei 15.270 e Anexo III vs V."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_fator_r_me(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Avaliar Previdência do MEI, Carências & Complementação GPS 1910",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def avaliar_previdencia_mei(
        entrada: PrevidenciaMeiInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Avalia qualidade de segurado, carências INSS (IN 188/2025) e GPS 1910 (15%/8%)."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_previdencia_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Reforma Tributária ME: Simples Unificado vs. Híbrido (IBS/CBS)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_reforma_tributaria_me(
        entrada: ReformaTributariaMeInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Compara IBS/CBS dentro do DAS vs. por fora (crédito B2B e janelas CGSN 190/2026)."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_reforma_tributaria_me(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Exportação de Serviços MEI/ME (USD/EUR/GBP & IOF 0%)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_exportacao_servicos(
        entrada: ExportacaoServicosInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula isenção ISS/PIS/COFINS/IBS/CBS no PGDAS-D, spread/IOF 0% e vedação Anexo XI."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_exportacao_servicos(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Diagnosticar Conflitos do MEI (CLT, Seguro-Desemprego, Bolsa Família & Cargos)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def diagnosticar_conflitos_mei(
        entrada: ConflitosMeiInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Analisa CLT + teto INSS, recurso Seguro-Desemprego, Bolsa Família e impedimentos."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_conflitos_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Capital de Giro)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_credito_oficial_mei(
        entrada: CreditoOficialInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Compara ProCred 360, Pronampe e Capital de Giro com CET, Price/SAC e checklist e-CAC."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_credito_oficial_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Guia Oficial .gov.br Anti-Golpe (Abrir, Alterar, Migrar MEI->ME ou Baixar)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def guia_oficial_mei_antigolpe(
        entrada: GuiaOperacaoMeiInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Retorna passos gratuitos 100% .gov.br, alerta anti-golpe e guarda documental."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_guia_operacao_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Segregação PGDAS-D (Monofásicos, ICMS-ST & ISS Retido)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_segregacao_pgdas(
        entrada: SegregacaoPgdasInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula economia no DAS por segregação PGDAS-D e potencial retroativo de 5 anos."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_segregacao_pgdas(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Comparar Simples Nacional (incluindo Anexo IV) vs. Lucro Presumido",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def comparar_simples_vs_presumido(
        entrada: SimplesVsPresumidoInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula DAS + CPP/RAT fora do DAS (Anexo IV), Lucro Presumido e breakeven da folha."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_simples_vs_presumido(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Comparar Nanoempreendedor (LC 214/2025) vs. MEI vs. ME (Virada 2027)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def comparar_nanoempreendedor_mei_me(
        entrada: NanoempreendedorInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Compara elegibilidade e renda líquida anual (Nano 50%/app 25% vs. MEI vs. ME)."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_nanoempreendedor_mei_me(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Planejador de Retirada de Sócios ME (Pró-Labore x Lucros x Trava 50k) & EI/SLU/LTDA",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def planejar_retirada_socios_me(
        entrada: RetiradaSociosMeInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Planeja pró-labore, lucros isentos, trava 10% (> R$ 50k/mês) e EI vs. SLU vs. LTDA."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_retirada_socios_me(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Parcelamento de Dívidas MEI/ME (PGFN vs. Ordinário 60x) & Risco de Exclusão",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_parcelamento_dividas(
        entrada: ParcelamentoDividasInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Simula multa/Selic DAS, PGFN Pequeno Valor/CAPAG vs. 60x e salto da exclusão Simples."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_parcelamento_dividas(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Unit Economics por Canal (iFood, ML, Shopee, Maquininha) + DIFAL ICMS",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_unit_economics_difal(
        entrada: UnitEconomicsDifalInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Compara margem por canal de venda e calcula DIFAL interestadual + trava 80% MEI."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_unit_economics_difal(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Rescisão TRCT, Férias, 13º e Custo de Equipe MEI vs. ME",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_rescisao_equipe_mei_me(
        entrada: RescisaoEquipeInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula TRCT, picos de caixa de férias/13º, custo entre regimes e destrave Fator R."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_rescisao_equipe(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Calendário Fiscal e Trabalhista Personalizado (.ics), DET e NFS-e",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def gerar_calendario_obrigacoes_ics(
        entrada: CalendarioObrigacoesInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Gera agenda anual DAS/DEFIS/DET/NFS-e/FGTS/13º e arquivo RFC 5545 .ics."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_calendario_obrigacoes(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Capital de Giro (Ciclo Financeiro) & Split Payment (LC 214/2025)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_capital_de_giro_split(
        entrada: CapitalGiroSplitInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula ciclo financeiro, NCG clássica, retenção Split Payment e alerta ProCred."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_capital_giro_split(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Auditoria Zero-PII de Resumo XML (NF-e / NFC-e / NFS-e 2027)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def auditar_resumo_xml_fiscal(
        entrada: ValidadorXmlInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Audita CRT, CSOSN x CFOP, cTribNac/NBS, monofásicos/ST e tags IBS/CBS (sem PII)."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_validador_xml(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Raio-X Completo MEI/ME: Diagnóstico Unificado (Top 3 Riscos + Economias)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def diagnostico_completo_mei_me(
        entrada: RaioXInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Orquestra até 14 motores MEI/ME e entrega Top 3 Riscos, Top 3 Economias e links #s=."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_raio_x(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Importação de Produtos (RTS/DUIMP, NCM & 5 Regimes)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_importacao_produtos(
        entrada: ImportacaoProdutosInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Simula tributos, custo efetivo, Radar Siscomex, trava MEI 80% e 5 regimes tributários."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_importacao_produtos(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Simular Exportação de Produtos (Exporta Fácil / DU-E & 5 Regimes)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_exportacao_produtos(
        entrada: ExportacaoProdutosInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Simula imunidades, créditos, tetos MEI/Simples, Radar, Drawback e Reintegra."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_exportacao_produtos(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.tool(
        title="Buscar Editais Abertos no PNCP (Zero-PII, Somente-Leitura)",
        annotations=READ_ONLY_EXTERNAL_ANNOTATIONS,
    )
    def buscar_editais_pncp(entrada: PncpBuscaInput) -> dict[str, Any]:
        """Consulta editais abertos do Radar PNCP por UF com filtro e aderência CNAE/Anexo XI."""
        try:
            return search_pncp_notices(entrada, fetcher=pncp_fetcher).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise _to_tool_error(exc) from exc

    @server.resource(
        "mei-br://params/{version}",
        name="parametros_normativos_mei",
        title="Tabelas Normativas Versionadas MEI/ME",
        description=(
            "Retorna os parâmetros legais vigentes para `2026-10`, `2027-01`, `2028-01` ou `atual`."
        ),
        mime_type="application/json",
    )
    def get_params_resource(version: str) -> str:
        ref_map = {
            "atual": None,
            "2026-10": date(2026, 10, 21),
            "2027-01": date(2027, 1, 1),
            "2028-01": date(2028, 1, 1),
        }
        if version not in ref_map:
            available = ", ".join(m.version for m in list_parameter_versions())
            raise ToolError(
                f"Versão normativa desconhecida: '{version}'. Disponíveis: atual, {available}."
            )
        active = load_params(ref_map[version])
        return json.dumps(active.model_dump(mode="json"), ensure_ascii=False, indent=2)

    @server.resource(
        "mei-br://anexo-xi",
        name="catalogo_anexo_xi_mei",
        title="Catálogo Oficial Anexo XI do MEI (471 Ocupações + Vedações)",
        description=(
            "Retorna as 471 ocupações permitidas no Anexo XI (Tabela A + Tabela B Caminhoneiro) "
            "com flags ICMS/ISS/art. 18-B e a lista de ocupações comumente vedadas ao MEI."
        ),
        mime_type="application/json",
    )
    def get_anexo_xi_resource() -> str:
        catalog = load_anexo_xi_catalog()
        return json.dumps(catalog.model_dump(mode="json"), ensure_ascii=False, indent=2)

    @server.resource(
        "mei-br://ncm-comex",
        name="catalogo_ncm_comex",
        title="Catálogo Offline de NCM para Importação de Produtos",
        description=(
            "Retorna 50 NCMs comerciais frequentes com alíquotas referenciais de II, IPI, "
            "PIS/COFINS-Importação, adicional de 1%, imunidade de livros e órgãos anuentes."
        ),
        mime_type="application/json",
    )
    def get_ncm_comex_resource() -> str:
        catalog = load_ncm_comex_catalog()
        return json.dumps(catalog.model_dump(mode="json"), ensure_ascii=False, indent=2)

    @server.resource(
        "mei-br://pncp-radar/index",
        name="indice_radar_pncp_mei",
        title="Índice do Radar PNCP por UF",
        description=(
            "Retorna os metadados e contagens por UF do snapshot público do Radar PNCP "
            "para MEI/ME (com fallback gracioso offline)."
        ),
        mime_type="application/json",
    )
    def get_pncp_index_resource() -> str:
        index_data = fetch_pncp_index(fetcher=pncp_fetcher)
        return json.dumps(index_data, ensure_ascii=False, indent=2)

    @server.resource(
        "mei-br://pncp-radar/{uf}",
        name="editais_radar_pncp_uf",
        title="Editais Abertos do Radar PNCP por UF",
        description=(
            "Lista os editais abertos filtrados para a UF informada (sigla BR sem PII) "
            "nos shards estáticos do Radar PNCP (com fallback gracioso offline)."
        ),
        mime_type="application/json",
    )
    def get_pncp_uf_resource(uf: str) -> str:
        try:
            uf_clean = validate_uf(uf)
        except ValueError as exc:
            raise ToolError(str(exc)) from exc
        payload = fetch_pncp_uf(uf_clean, fetcher=pncp_fetcher)
        return json.dumps(payload, ensure_ascii=False, indent=2)

    @server.prompt(
        name="diagnostico-completo-mei",
        title="Diagnóstico Unificado MEI/ME (Raio-X Completo)",
        description=(
            "Conduz o diagnóstico completo em 1 perfil anônimo usando "
            "`diagnostico_completo_mei_me` e recomenda aprofundamentos prioritários."
        ),
    )
    def prompt_diagnostico_completo_mei(
        enquadramento: str = "mei_geral",
        atividade_principal: str = "servicos_anexo_3",
        cnae_ou_ocupacao: str = "",
        faturamento_12m: str = "95000",
        objetivo_principal: str = "economizar_e_evitar_riscos",
        data_referencia: str = "2027-01-15",
    ) -> str:
        _ensure_zero_pii_arg("enquadramento", enquadramento)
        _ensure_zero_pii_arg("atividade_principal", atividade_principal)
        _ensure_zero_pii_arg("cnae_ou_ocupacao", cnae_ou_ocupacao)
        _ensure_zero_pii_arg("faturamento_12m", faturamento_12m)
        _ensure_zero_pii_arg("objetivo_principal", objetivo_principal)
        _parse_reference_date(data_referencia)
        return (
            "Execute um diagnóstico determinístico e estritamente zero-PII (sem pedir CNPJ, CPF, "
            "nome ou e-mail) para o perfil abaixo:\n"
            f"- Enquadramento atual: {enquadramento}\n"
            f"- Atividade principal: {atividade_principal}\n"
            f"- Ocupação ou CNAE: {cnae_ou_ocupacao or '(não informado)'}\n"
            f"- Faturamento bruto 12 meses (R$): {faturamento_12m}\n"
            f"- Objetivo prioritário: {objetivo_principal}\n"
            f"- Data de referência normativa: {data_referencia}\n\n"
            "Roteiro obrigatório de ferramentas MCP:\n"
            "1. Chame `diagnostico_completo_mei_me` com `data_referencia` e os dados acima.\n"
            "2. Liste os Top 3 Riscos Urgentes e as Top 3 Economias Imediatas em R$, citando "
            "exatamente os valores e artigos retornados pelo motor (nunca invente números).\n"
            "3. Caso algum risco/economia aponte alerta de Anexo XI, teto, Fator R, PGDAS-D, "
            "INSS ou conflito CLT, chame a ferramenta especializada correspondente "
            "(`consultar_cnae_mei`, `simular_desenquadramento_mei`, `otimizar_fator_r_me`, "
            "`simular_segregacao_pgdas`, `avaliar_previdencia_mei` ou "
            "`diagnosticar_conflitos_mei`).\n"
            "4. Ao final, entregue o link `#s=` ou a minuta zero-PII pronta para o contador."
        )

    @server.prompt(
        name="planejar-migracao-mei-para-me",
        title="Planejar Transição Segura MEI -> ME (Simples ou Presumido)",
        description=(
            "Roteiro passo a passo para avaliar estouro de teto MEI, Fator R, Simples vs. "
            "Lucro Presumido, retirada de sócios e abertura sem golpes."
        ),
    )
    def prompt_planejar_migracao_mei_para_me(
        faturamento_12m: str = "135000",
        atividade_principal: str = "servicos_anexo_5_fator_r",
        folha_e_pro_labore_mensal: str = "3200",
        pct_vendas_b2b: str = "70",
        data_referencia: str = "2027-01-15",
    ) -> str:
        _ensure_zero_pii_arg("faturamento_12m", faturamento_12m)
        _ensure_zero_pii_arg("atividade_principal", atividade_principal)
        _ensure_zero_pii_arg("folha_e_pro_labore_mensal", folha_e_pro_labore_mensal)
        _ensure_zero_pii_arg("pct_vendas_b2b", pct_vendas_b2b)
        _parse_reference_date(data_referencia)
        return (
            "Planeje a transição de MEI para Microempresa (ME) mantendo zero-PII:\n"
            f"- Faturamento bruto 12m (R$): {faturamento_12m}\n"
            f"- Atividade principal: {atividade_principal}\n"
            f"- Folha + Pró-labore estimado/mês (R$): {folha_e_pro_labore_mensal}\n"
            f"- Participação B2B (%): {pct_vendas_b2b}\n"
            f"- Data de referência: {data_referencia}\n\n"
            "Sequência de execução no mei-br:\n"
            "1. `simular_desenquadramento_mei` para verificar regra dos <= 20% vs. > 20% "
            "(efeito janeiro vs. retroativo) e DAS do excesso.\n"
            "2. `otimizar_fator_r_me` para testar a trava dos 28% (Anexo V vs. Anexo III).\n"
            "3. `comparar_simples_vs_presumido` e `planejar_retirada_socios_me` (regra da "
            "trava de IRRF 10% > R$ 50k/mês na Lei 15.270/2025 e comparativo EI/SLU/LTDA).\n"
            "4. `simular_reforma_tributaria_me` (DAS Unificado vs. Regime Híbrido c/ B2B).\n"
            '5. `guia_oficial_mei_antigolpe` (`operacao="desenquadrar_mei"`) para listar '
            "o passo a passo gratuito no Portal do Simples/Redesim sem taxas indevidas."
        )

    @server.prompt(
        name="checklist-virada-2027",
        title="Checklist Completo da Virada Normativa 2026 -> 2027",
        description=(
            "Compara tabelas 2026-10 e 2027-01 e verifica teto provisório LC 238/2026, "
            "2 empregados, perdão federal, NF PF 2027 (CGSN 190/195/196), Nanoempreendedor, "
            "IBS/CBS e XML 2027."
        ),
    )
    def prompt_checklist_virada_2027(
        enquadramento: str = "mei_geral",
        possui_empregados: str = "nao",
        valor_divida_das: str = "0",
        exporta_ou_b2b: str = "nao",
    ) -> str:
        _ensure_zero_pii_arg("enquadramento", enquadramento)
        _ensure_zero_pii_arg("possui_empregados", possui_empregados)
        _ensure_zero_pii_arg("valor_divida_das", valor_divida_das)
        _ensure_zero_pii_arg("exporta_ou_b2b", exporta_ou_b2b)
        return (
            "Monte o checklist objetivo da virada 2026 -> 2027 sem solicitar dados pessoais:\n"
            f"- Perfil: {enquadramento} | Possui empregados: {possui_empregados}\n"
            f"- Dívida DAS em aberto (R$): {valor_divida_das} | Exporta/B2B: {exporta_ou_b2b}\n\n"
            "Passos obrigatórios:\n"
            "1. Leia os resources `mei-br://params/2026-10` e `mei-br://params/2027-01` para "
            "contrastar teto MEI, salário mínimo, faixa IRPF e regras provisórias LC 238/2026.\n"
            "2. Conforme o perfil, execute: `avaliar_perdao_dividas_mei` (se houver dívida DAS), "
            "`calcular_funcionario_mei` (1 -> 2 empregados em 2027), "
            "`simular_preco_e_nf_mei` (regra NF PF 2027 — LC 123/2006 art. 26 § 6º II e "
            "Res. CGSN 190/195/196/2026 art. 106-C: comparar `misto_pf_pj` vs. `pessoa_fisica`, "
            "avaliar `cliente_pf_solicitou_nf` e `volume_vendas_pf`, "
            "precedência quando PF solicita nota individual, regra anti-duplicidade, prazo da "
            "consolidada mensal no último dia do próprio mês da operação, DASN-SIMEI como DF-e "
            "aplicável às operações de 2027+ entregues a partir de 2028 e não maio/2027, "
            "separação Serviços [Emissor Nacional NFS-e gratuito, gov.br Prata/Ouro, NT 009 "
            "`opSimpNac=2`/`cTribNac`/`cNBS`] vs. Comércio [SEFAZ estadual NF-e/NFC-e/NFA-e e "
            "exigência de nota em trânsito físico] e ressalva honesta de "
            "manuais/NTs operacionais pendentes da RFB/CGSN/SEFAZs), "
            "`comparar_nanoempreendedor_mei_me` (LC 214/2025 — não confundir MEI com "
            "Nanoempreendedor no CPF), "
            "`simular_reforma_tributaria_me` + `simular_capital_de_giro_split` (Split Payment "
            "e crédito IBS/CBS) e `auditar_resumo_xml_fiscal` (bloco <IBSCBS> e CRT=4).\n"
            "3. Gere a agenda de prazos em `gerar_calendario_obrigacoes_ics`, informando "
            "`estrategia_nf_pf_2027` (`consolidada_mensal`, `dasn_anual` ou "
            "`individual_por_operacao`) e, quando usar `consolidada_mensal`, opcionalmente "
            "`dia_fechamento_nf_consolidada` (1-28, padrão 26)."
        )

    @server.prompt(
        name="avaliar-edital-pncp",
        title="Triagem de Editais PNCP, Art. 18-B e Preço para Licitação",
        description=(
            "Combina Radar PNCP da UF, Anexo XI (art. 18-B), habilitação na Lei 14.133/2021 "
            "e formação de preço sem prejuízo para órgão público."
        ),
    )
    def prompt_avaliar_edital_pncp(
        uf: str = "SP",
        cnae_ou_ocupacao: str = "eletricista",
        valor_maximo_brl: str = "81000",
        modalidade: str = "todas",
        faturamento_acumulado_ano: str = "40000",
    ) -> str:
        try:
            uf_clean = validate_uf(uf)
        except ValueError as exc:
            raise ToolError(str(exc)) from exc
        _ensure_zero_pii_arg("cnae_ou_ocupacao", cnae_ou_ocupacao)
        _ensure_zero_pii_arg("valor_maximo_brl", valor_maximo_brl)
        _ensure_zero_pii_arg("modalidade", modalidade)
        _ensure_zero_pii_arg("faturamento_acumulado_ano", faturamento_acumulado_ano)
        return (
            "Avalie oportunidades reais de compras públicas (PNCP + Contrata+Brasil) com "
            "aderência de CNAE e margem segura (zero-PII):\n"
            f"- UF: {uf_clean} | Ocupação/CNAE: {cnae_ou_ocupacao}\n"
            f"- Valor máximo (R$): {valor_maximo_brl} | Modalidade: {modalidade}\n"
            f"- Faturamento já acumulado no ano (R$): {faturamento_acumulado_ano}\n\n"
            "Sequência obrigatória:\n"
            f"1. Consulte `buscar_editais_pncp` (uf='{uf_clean}', "
            f"cnae_ou_ocupacao='{cnae_ou_ocupacao}', valor_maximo={valor_maximo_brl}, "
            f"modalidade='{modalidade}') — ou leia `mei-br://pncp-radar/{uf_clean}`.\n"
            "2. Valide em `consultar_cnae_mei` se a ocupação é permitida no Anexo XI e se "
            "possui trava do art. 18-B (20% INSS patronal pago pelo órgão contratante).\n"
            "3. Para os editais selecionados, execute `avaliar_venda_governo_mei` (checar "
            "exclusividade ME/EPP, dispensa por valor e margem anual remanescente no teto MEI) "
            "e `simular_preco_e_nf_mei` (tipo_cliente='orgao_publico')."
        )

    return server


def run_stdio() -> None:
    """Inicia o servidor MCP sobre transporte `stdio`."""
    server = create_mcp_server()
    run_stdio_server(server, log_level=logging.WARNING)


def run_stdio_cli() -> None:
    """Ponto de entrada CLI `mei-br-mcp`."""
    run_stdio()


__all__ = [
    "MCP_PROMPT_NAMES",
    "MCP_RESOURCE_TEMPLATE_URIS",
    "MCP_RESOURCE_URIS",
    "MCP_TOOL_NAMES",
    "READ_ONLY_ANNOTATIONS",
    "READ_ONLY_EXTERNAL_ANNOTATIONS",
    "create_mcp_server",
    "run_stdio",
    "run_stdio_cli",
]
