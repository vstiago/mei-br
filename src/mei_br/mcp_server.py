"""Servidor MCP (Official SDK v2 MCPServer) para o toolkit zero-PII `mei-br`."""

from __future__ import annotations

import json
import logging
from datetime import date
from typing import Any

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import ValidationError

from mei_br import __version__
from mei_br.engine import (
    run_calendario_obrigacoes,
    run_capital_giro_split,
    run_cnae_mei,
    run_compras_publicas_mei,
    run_conflitos_mei,
    run_credito_oficial_mei,
    run_desenquadramento_mei,
    run_exportacao_servicos,
    run_fator_r_me,
    run_funcionario_mei,
    run_guia_operacao_mei,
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
    ExportacaoServicosInput,
    FatorRInput,
    FuncionarioMeiInput,
    GuiaOperacaoMeiInput,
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
from mei_br.params import list_parameter_versions, load_params

logger = logging.getLogger(__name__)

READ_ONLY_ANNOTATIONS = ToolAnnotations(
    read_only_hint=True,
    destructive_hint=False,
    idempotent_hint=True,
    open_world_hint=False,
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
)

_INSTRUCTIONS = (
    "Use apenas dados anônimos (valores numéricos, categorias MEI, prazos e flags booleanas). "
    "NUNCA envie CNPJ, CPF, NIS, PIS, nome, razão social, endereço, e-mail, telefone, chave Pix, "
    "código de acesso do Simples/eSocial ou número de nota fiscal — solicitações com PII são "
    "estritamente rejeitadas. Informe `data_referencia` (YYYY-MM-DD) para alternar entre "
    "`2026-10`, `2027-01` (provisório LC 238 R$ 110 mil) e `2028-01` (provisório R$ 140 mil)."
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


def create_mcp_server() -> MCPServer:
    """Constrói e registra as 11 ferramentas e o recurso de parâmetros no `MCPServer` (SDK v2)."""
    server = MCPServer(
        name="mei-br",
        title="MEI Brasil (Zero-PII) — LC 238/2026, Lei 15.270/2025 & CGSN 190/196/198",
        description=(
            "Motor determinístico, offline e zero-PII para Microempreendedor Individual (MEI) e "
            "Microempresa (ME): Anexo XI + art. 18-B, desenquadramento e 80% de compras, "
            "perdão federal (LC 238), custo de 1 ou 2 empregados, precificação/NFS-e 2027, "
            "Contrata+Brasil & PNCP, IRPF, Fator R/Pró-Labore, Previdência GPS 1910, "
            "Reforma Tributária IBS/CBS (DAS vs. Híbrido) e Exportação de Serviços (USD/EUR)."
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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Simular Formação de Preço, Nota Fiscal e Multa MAED",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_preco_e_nf_mei(
        entrada: PrecoNfseInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula preço mínimo sugerido, equilíbrio, roteador NF-e/NFS-e 2026-2027 e MAED."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_preco_nfse_mei(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Planejador de Retirada de Socios ME (Pro-Labore x Lucros x Trava 50k) & EI/SLU/LTDA",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def planejar_retirada_socios_me(
        entrada: RetiradaSociosMeInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Planeja pro-labore, lucros isentos, trava 10% (> R$ 50k/mes) e EI vs. SLU vs. LTDA."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_retirada_socios_me(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Parcelamento de Dividas MEI/ME (PGFN vs. Ordinario 60x) & Risco de Exclusao",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_parcelamento_dividas(
        entrada: ParcelamentoDividasInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Simula multa/Selic DAS, PGFN Pequeno Valor/CAPAG vs. 60x e salto da exclusao Simples."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_parcelamento_dividas(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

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
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Rescisao TRCT, Ferias, 13o e Custo de Equipe MEI vs. ME",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_rescisao_equipe_mei_me(
        entrada: RescisaoEquipeInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula TRCT, picos de caixa de ferias/13o, custo entre regimes e destrave Fator R."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_rescisao_equipe(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Calendario Fiscal e Trabalhista Personalizado (.ics), DET e NFS-e",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def gerar_calendario_obrigacoes_ics(
        entrada: CalendarioObrigacoesInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Gera agenda anual DAS/DEFIS/DET/NFS-e/FGTS/13o e arquivo RFC 5545 .ics."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_calendario_obrigacoes(entrada, reference_date=ref_date).model_dump(
                mode="json"
            )
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Capital de Giro (Ciclo Financeiro) & Split Payment (LC 214/2025)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def simular_capital_de_giro_split(
        entrada: CapitalGiroSplitInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Calcula ciclo financeiro, NCG classica, retencao Split Payment e alerta ProCred."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_capital_giro_split(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Auditoria Zero-PII de Resumo XML (NF-e / NFC-e / NFS-e 2027)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def auditar_resumo_xml_fiscal(
        entrada: ValidadorXmlInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Audita CRT, CSOSN x CFOP, cTribNac/NBS, monofasicos/ST e tags IBS/CBS (sem PII)."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_validador_xml(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

    @server.tool(
        title="Raio-X Completo MEI/ME: Diagnóstico Unificado (Top 3 Riscos + Economias)",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def diagnostico_completo_mei_me(
        entrada: RaioXInput,
        data_referencia: str | None = None,
    ) -> dict[str, Any]:
        """Orquestra ate 14 motores MEI/ME e entrega Top 3 Riscos, Top 3 Economias e links #s=."""
        try:
            ref_date = _parse_reference_date(data_referencia)
            return run_raio_x(entrada, reference_date=ref_date).model_dump(mode="json")
        except (ValueError, ValidationError) as exc:
            raise ToolError(str(exc)) from exc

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

    return server


def run_stdio() -> None:
    """Inicia o servidor MCP sobre transporte `stdio`."""
    logging.basicConfig(level=logging.WARNING)
    server = create_mcp_server()
    server.run(transport="stdio")


def run_stdio_cli() -> None:
    """Ponto de entrada CLI `mei-br-mcp`."""
    run_stdio()


__all__ = [
    "MCP_TOOL_NAMES",
    "READ_ONLY_ANNOTATIONS",
    "create_mcp_server",
    "run_stdio",
    "run_stdio_cli",
]
