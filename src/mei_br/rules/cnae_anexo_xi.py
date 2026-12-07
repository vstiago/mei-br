"""Ferramenta 1: Buscador oficial do Anexo XI (471 ocupações MEI + vedadas + art. 18-B)."""

from __future__ import annotations

import re
import unicodedata

from mei_br.core.citations import AVISO_LEGAL_MEI, LegalCitation
from mei_br.core.money import ZERO, format_brl, quantize_brl
from mei_br.models import (
    CnaeLookupInput,
    CnaeLookupResult,
    CnaeMatchItem,
    OcupacaoVedadaMatch,
)
from mei_br.params import AnexoXICatalog, StatutoryParams

_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def normalize_search_text(text: str) -> str:
    """Remove acentos, converte para minúsculas e normaliza separadores."""
    nfd = unicodedata.normalize("NFD", text)
    ascii_str = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    lower = ascii_str.lower()
    return _NON_ALNUM_RE.sub(" ", lower).strip()


def _compact_alnum(text: str) -> str:
    return normalize_search_text(text).replace(" ", "")


def _score_permitted(
    query_norm: str,
    query_compact: str,
    query_tokens: list[str],
    ocupacao: str,
    cnae: str,
    descricao_cnae: str,
) -> int:
    cnae_compact = _compact_alnum(cnae)
    if len(query_compact) >= 4 and query_compact == cnae_compact:
        return 1000
    if len(query_compact) >= 4 and cnae_compact.startswith(query_compact):
        return 850

    occ_norm = normalize_search_text(ocupacao)
    desc_norm = normalize_search_text(descricao_cnae)
    combined_norm = f"{occ_norm} {desc_norm}"

    if query_norm == occ_norm:
        return 800
    if occ_norm.startswith(query_norm):
        return 600
    if query_norm in occ_norm:
        return 450
    if query_norm in desc_norm:
        return 350

    if not query_tokens:
        return 0
    matched = sum(1 for tok in query_tokens if tok in combined_norm)
    if matched == len(query_tokens):
        return 300 + min(50, matched * 10)
    if matched >= 1:
        return 100 * matched
    return 0


def _score_vedada(
    query_norm: str,
    query_tokens: list[str],
    termo: str,
    aliases: list[str],
) -> int:
    term_norm = normalize_search_text(termo)
    alias_norms = [normalize_search_text(a) for a in aliases]
    if query_norm == term_norm or query_norm in alias_norms:
        return 900
    if any(query_norm in cand or cand in query_norm for cand in (term_norm, *alias_norms) if cand):
        return 650
    combined = f"{term_norm} {' '.join(alias_norms)}"
    matched = sum(1 for tok in query_tokens if tok in combined)
    if query_tokens and matched == len(query_tokens):
        return 300 * matched
    if matched >= 1:
        return 100 * matched
    return 0


def evaluate_cnae_mei(
    inp: CnaeLookupInput,
    params: StatutoryParams,
    catalog: AnexoXICatalog,
) -> CnaeLookupResult:
    """Pesquisa ocupações do Anexo XI oficial, calcula DAS/teto e sinaliza art. 18-B/vedações."""
    query_norm = normalize_search_text(inp.consulta)
    query_compact = query_norm.replace(" ", "")
    query_tokens = [tok for tok in query_norm.split() if tok]

    inss_geral = quantize_brl(params.salario_minimo.valor * params.mei.inss_aliquota_geral)
    inss_caminhoneiro = quantize_brl(
        params.salario_minimo.valor * params.mei.inss_aliquota_caminhoneiro
    )

    scored_rows: list[tuple[int, CnaeMatchItem]] = []
    if query_norm:
        for row in catalog.ocupacoes:
            score = _score_permitted(
                query_norm,
                query_compact,
                query_tokens,
                row.ocupacao,
                row.cnae,
                row.descricao_cnae,
            )
            if score <= 0:
                continue
            is_cam = row.tabela == "tabela_b"
            das_inss = inss_caminhoneiro if is_cam else inss_geral
            das_icms = params.mei.icms_fixo if row.icms else ZERO
            das_iss = params.mei.iss_fixo if row.iss else ZERO
            das_total = quantize_brl(das_inss + das_icms + das_iss)
            teto = params.mei.limite_anual_caminhoneiro if is_cam else params.mei.limite_anual_geral
            scored_rows.append(
                (
                    score,
                    CnaeMatchItem(
                        ocupacao=row.ocupacao,
                        cnae=row.cnae,
                        descricao_cnae=row.descricao_cnae,
                        tabela=row.tabela,
                        iss=row.iss,
                        icms=row.icms,
                        art_18b_inss_20=row.art_18b_inss_20,
                        simples_anexo_referencia=row.simples_anexo_referencia,
                        alvara_atencao=row.alvara_atencao,
                        das_mensal_estimado=das_total,
                        das_inss=das_inss,
                        das_icms=das_icms,
                        das_iss=das_iss,
                        teto_anual_aplicavel=teto,
                        relevancia_score=score,
                    ),
                )
            )

    scored_rows.sort(key=lambda pair: (-pair[0], pair[1].tabela, pair[1].ocupacao, pair[1].cnae))
    top_resultados = [pair[1] for pair in scored_rows[: inp.limite_resultados]]

    scored_vedadas: list[tuple[int, OcupacaoVedadaMatch]] = []
    if query_norm:
        for item in catalog.ocupacoes_vedadas:
            score_v = _score_vedada(query_norm, query_tokens, item.termo, item.aliases)
            if score_v >= 100:
                scored_vedadas.append(
                    (
                        score_v,
                        OcupacaoVedadaMatch(
                            termo=item.termo,
                            motivo_vedacao=item.motivo_vedacao,
                            alternativa_legal=item.alternativa_legal,
                            relevancia_score=score_v,
                        ),
                    )
                )
    scored_vedadas.sort(key=lambda pair: (-pair[0], pair[1].termo))
    top_vedadas = [pair[1] for pair in scored_vedadas[:3]]

    top_perm_score = scored_rows[0][0] if scored_rows else 0
    top_ved_score = scored_vedadas[0][0] if scored_vedadas else 0
    provavel_vedado = bool(top_vedadas) and (not top_resultados or top_ved_score > top_perm_score)

    alertas: list[str] = []
    if params.meta.provisional:
        alertas.append(
            f"Tabela normativa provisória ({params.meta.version}): salário mínimo e teto "
            "projetados aguardam confirmação oficial anual/orçamentária."
        )

    if provavel_vedado:
        alertas.append(
            f"Atenção: '{top_vedadas[0].termo}' é atividade vedada ao MEI. Avalie abertura "
            "como Microempresa (SLU/LTDA) no Simples Nacional antes de emitir notas com CNAE "
            "incompatível."
        )

    if top_resultados:
        destaque = top_resultados[0]
        if destaque.tabela == "tabela_b":
            alertas.append(
                f"MEI Caminhoneiro (Tabela B): teto de {format_brl(destaque.teto_anual_aplicavel)} "
                "e INSS de 12% sobre o salário mínimo exigem exercício exclusivo de ocupações da "
                "Tabela B (Res. CGSN nº 140/2018, art. 100, § 1º-A)."
            )
        if destaque.art_18b_inss_20:
            alertas.append(
                "Alerta art. 18-B da LC nº 123/2006: na contratação por pessoa jurídica ou órgão "
                "público para hidráulica, eletricidade, pintura, alvenaria, carpintaria ou "
                "manutenção de veículos, o contratante deve recolher 20% de INSS patronal sobre "
                "o serviço prestado (e compara o preço acrescido de 20% em licitações)."
            )
        if destaque.alvara_atencao == "verificar_vigilancia_bombeiros":
            alertas.append(
                "Atenção a licenciamento local: atividade com possível exigência de Vigilância "
                "Sanitária, Corpo de Bombeiros ou zoneamento municipal (verifique a consulta de "
                "viabilidade da prefeitura mesmo havendo dispensa de alvará de baixo risco)."
            )
    elif not top_vedadas:
        alertas.append(
            "Nenhuma ocupação oficial correspondente encontrada para a busca informada. Tente "
            "termos genéricos (ex.: 'eletricista', 'cabeleireiro', 'artesão', 'comércio') ou "
            "o código CNAE no formato 4321-5/00."
        )

    return CnaeLookupResult(
        versao_tabela=params.meta.version,
        provisorio=params.meta.provisional,
        consulta=inp.consulta,
        total_catalogo_oficial=catalog.total_ocupacoes,
        total_encontrados=len(scored_rows),
        resultados=top_resultados,
        vedadas_relacionadas=top_vedadas,
        provavel_vedado=provavel_vedado,
        alertas=alertas,
        fundamento_legal=[
            LegalCitation(
                norma="Resolução CGSN nº 140/2018 (redação Res. CGSN nº 182/2025)",
                dispositivo="Arts. 100, 101 e Anexo XI (Tabelas A e B)",
                url_oficial=(
                    "https://www8.receita.fazenda.gov.br/"
                    "simplesnacional/arquivos/manual/anexo_xi.pdf"
                ),
                resumo="Rol taxativo das 471 ocupações permitidas ao MEI e alíquotas ISS/ICMS.",
            ),
            LegalCitation(
                norma="Lei Complementar nº 123/2006",
                dispositivo="Art. 18-A, Art. 18-B e Art. 18-F",
                url_oficial="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
                resumo=(
                    "Regime SIMEI, contribuição patronal do contratante (20%) e MEI Caminhoneiro."
                ),
            ),
            LegalCitation(
                norma="Resolução CGSIM nº 51/2019 (redação CGSIM nº 59/2020)",
                dispositivo="Art. 2º e Anexo I",
                url_oficial="https://www.gov.br/empresas-e-negocios/pt-br/empreendedor",
                resumo=(
                    "Dispensa de alvará e licença de funcionamento para atividades de baixo risco."
                ),
            ),
        ],
        aviso_legal=AVISO_LEGAL_MEI,
    )


__all__ = ["evaluate_cnae_mei", "normalize_search_text"]
