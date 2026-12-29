"""Gera páginas full-shell por ferramenta (`_site/<slug>/index.html`), OG cards e sitemap."""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from typing import Literal  # noqa: E402

from ecobr_kit.site_builder import DataStageMapping, stage_data_files  # noqa: E402
from ecobr_kit.web_builder import (  # noqa: E402
    SitemapEntry,
    check_balanced_tags,
    minify_css,
    minify_html,
    remove_elements_by_id,
)
from ecobr_kit.web_builder import (  # noqa: E402
    render_sitemap_xml as ecobr_render_sitemap_xml,
)

from mei_br import __version__  # noqa: E402
from scripts.web_graphics import (  # noqa: E402
    HOME_OG_SPEC,
    GroupKind,
    OgCardSpec,
    generate_favicon_ico,
    generate_og_images,
)

UiGroupKind = Literal[
    "rotina_mei",
    "vendas_notas",
    "equipe_dividas",
    "transicao_me",
    "estrategia_me",
]

WEB_DIR = ROOT_DIR / "web"
SITE_BASE_URL = "https://vstiago.github.io/mei-br"
SITEMAP_LASTMOD = "2026-12-15"


@dataclass(frozen=True)
class ToolPageSpec:
    """Metadados, rota estática, SEO e cartão social para cada ferramenta do hub `mei-br`."""

    slug: str
    tool_id: str
    num: str
    group: GroupKind
    ui_group: UiGroupKind
    category: str
    badge: str
    short_name: str
    title: str
    description: str
    seo_intro: str
    legal_summary: str
    faqs: tuple[tuple[str, str], ...]
    related_slugs: tuple[str, ...]
    og_highlights: tuple[str, str, str]
    og_stat_eyebrow: str
    og_stat_value: str
    og_stat_caption: str
    og_stat_subnote: str


TOOL_SPECS: tuple[ToolPageSpec, ...] = (
    ToolPageSpec(
        slug="cnae-mei",
        tool_id="cnae",
        num="01",
        group="dia_a_dia",
        ui_group="rotina_mei",
        category="Abertura, CNAE & Rotina MEI",
        badge="DIA A DIA MEI",
        short_name="CNAE & Ocupações Permitidas no MEI (Anexo XI)",
        title="Consulta CNAE MEI 2026/2027 (Anexo XI Completo) — mei-br",
        description=(
            "Pesquise nas 471 ocupações do Anexo XI e vedadas, veja o valor exato do DAS, "
            "teto Caminhoneiro e alerta do art. 18-B (20% INSS)."
        ),
        seo_intro=(
            "Consulte offline todas as 471 ocupações permitidas no Anexo XI da Resolução CGSN 140 "
            "por profissão ou código CNAE, confira se a atividade é tributada pelo INSS/ICMS/ISS "
            "ou enquadrada no MEI Caminhoneiro e receba aviso automático sobre serviços sujeitos "
            "à retenção patronal de 20% do art. 18-B para o contratante PJ."
        ),
        legal_summary=(
            "LC 123/2006 (art. 18-A a 18-C), Resolução CGSN 140/2018 (Anexo XI) e "
            "Portaria MPS/MF com salários mínimos vigentes de 2026 a 2028."
        ),
        faqs=(
            (
                "Quantas ocupações são permitidas hoje no MEI?",
                "O Anexo XI da Resolução CGSN 140 reúne 471 ocupações permitidas para o MEI "
                "(entre modalidades gerais e transportador autônomo de cargas/Caminhoneiro). "
                "Atividades intelectuais regulamentadas, como programação ou medicina, "
                "ficam vedadas.",
            ),
            (
                "Qual a diferença no valor do DAS entre Serviços, Comércio e Caminhoneiro?",
                "No MEI Geral, o INSS equivale a 5% do salário mínimo somado a R$ 1,00 de ICMS "
                "e/ou R$ 5,00 de ISS conforme o CNAE. Já o MEI Caminhoneiro recolhe 12% do salário "
                "mínimo de INSS com teto anual de receita diferenciada.",
            ),
            (
                "O que é o alerta do art. 18-B (20% de INSS patronal)?",
                "Quando o MEI presta serviços de hidráulica, eletricidade, pintura, alvenaria, "
                "carpintaria ou manutenção de veículos para outra empresa (PJ), a tomadora deve "
                "recolher 20% de INSS patronal e informar em GFIP/eSocial.",
            ),
        ),
        related_slugs=("guia-mei", "desenquadramento", "vender-governo"),
        og_highlights=("471 Ocupações Anexo XI", "Valor Exato do DAS", "Trava Art. 18-B (20%)"),
        og_stat_eyebrow="ANEXO XI",
        og_stat_value="471",
        og_stat_caption="Ocupações Permitidas",
        og_stat_subnote="DAS + Trava Art. 18-B (20%)",
    ),
    ToolPageSpec(
        slug="desenquadramento",
        tool_id="desenquadramento",
        num="02",
        group="transicao",
        ui_group="transicao_me",
        category="Diagnóstico & Transição MEI → ME",
        badge="TRANSIÇÃO & LIMITES",
        short_name="Estouro de Teto MEI, Trava 80% & Transição ME",
        title="Simulador Estouro Teto MEI, Regra 80% e MEI → ME — mei-br",
        description=(
            "Simule teto proporcional 2026-2028 (LC 238), DAS do excesso, trava de 80% de "
            "compras, art. 144-G (CGSN 198) e líquido MEI vs. ME."
        ),
        seo_intro=(
            "Monitore o risco de desenquadramento do MEI ao longo de 2026, 2027 e 2028 "
            "comparando o faturamento anual (ou proporcional de abertura) contra os tetos da LC "
            "238/2026 e verificando a trava de compras acima de 80% do faturamento bruto e a "
            "transição para Microempresa no Simples Nacional."
        ),
        legal_summary=(
            "LC 123/2006 art. 18-A, Projeto/LC 238/2026 (tetos 2026-2028) e "
            "Resolução CGSN 198/2026 (art. 144-G sobre reopção em 2027)."
        ),
        faqs=(
            (
                "Qual a diferença entre estourar até 20% e mais de 20% do teto MEI?",
                "Se o excesso ficar em até 20% do limite, você permanece como MEI até 31/12, "
                "paga DAS complementar sobre a parcela excedente e migra para ME em 1º de janeiro. "
                "Acima de 20%, o desenquadramento retroage a janeiro do próprio ano.",
            ),
            (
                "Como funciona a trava de 80% de compras de mercadorias no MEI?",
                "Compras de revenda ou insumos superiores a 80% das entradas no mesmo ano "
                "acarretam exclusão de ofício do SIMEI, exceto no ano de abertura do CNPJ.",
            ),
            (
                "Quem faturou entre R$ 81 mil e R$ 110 mil em 2026 pode voltar ao MEI em 2027?",
                "Sim, conforme o art. 144-G da Resolução CGSN 198/2026, caso a faixa intermediária "
                "de R$ 110 mil entre em vigor em janeiro de 2027, há janela de reopção.",
            ),
        ),
        related_slugs=("raio-x", "mei-irpf", "fator-r", "nanoempreendedor-mei-me"),
        og_highlights=("Teto LC 238 (2026-2028)", "DAS do Excesso <= 20%", "Trava 80% Compras"),
        og_stat_eyebrow="TETO LC 238",
        og_stat_value="R$ 140k",
        og_stat_caption="Escada 2026-2028",
        og_stat_subnote="Excesso 20% + Compras 80%",
    ),
    ToolPageSpec(
        slug="perdao-dividas",
        tool_id="perdao",
        num="03",
        group="transicao",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="REMISSÃO LC 238",
        short_name="Perdão de Dívidas MEI (LC 238) & Anti-Golpe",
        title="Perdão de Dívidas MEI (LC 238/2026) e Anti-Golpe — mei-br",
        description=(
            "Verifique a remissão federal até 13/10/2026 (Portaria RFB/PGFN 740), pendências "
            "Apurado=Não no PGMEI, 6 DAS de 2027 (.ics) e golpes."
        ),
        seo_intro=(
            "Verifique gratuitamente se os seus débitos de DAS-INSS acumulados atendem aos "
            "critérios da remissão federal da LC 238/2026 (Portaria Conjunta RFB/PGFN 740/2026), "
            "como regularizar meses com Apurado=Não no PGMEI, o calendário de 6 DAS em 2027 "
            "e alertas contra boletos falsos."
        ),
        legal_summary=(
            "LC 238/2026 art. 5º e Portaria Conjunta RFB/PGFN 740/2026 sobre remissão de "
            "INSS-MEI e exclusão de ICMS/ISS ou débitos sob parcelamento ativo."
        ),
        faqs=(
            (
                "Quais tributos do DAS entram no perdão da LC 238/2026?",
                "A remissão alcança a parcela federal previdenciária (INSS 5% ou 12%) até o corte "
                "normativo, sem alcançar eventuais parcelas estaduais de ICMS ou municipais de ISS "
                "nem débitos já parcelados ou discutidos em juízo conforme a portaria.",
            ),
            (
                "O que fazer quando aparece Apurado=Não no PGMEI?",
                "Significa que a guia ainda não foi gerada no Portal do Simples Nacional ou falta "
                "transmitir a DASN-SIMEI do ano correspondente antes de conferir o saldo real.",
            ),
            (
                "Como identificar golpes envolvendo o perdão de dívidas do MEI?",
                "Qualquer cobrança de taxa para liberar perdão ou boleto fora dos domínios .gov.br "
                "e PGFN REGULARIZE é fraude; a adesão oficial nunca exige depósito "
                "prévio a terceiros.",
            ),
        ),
        related_slugs=("parcelamento-dividas", "guia-mei", "calendario-obrigacoes"),
        og_highlights=("Portaria RFB/PGFN 740", "6 DAS 2027 em .ics", "Detector Anti-Golpe"),
        og_stat_eyebrow="REMISSÃO FEDERAL",
        og_stat_value="LC 238",
        og_stat_caption="Dívidas até 13/10/26",
        og_stat_subnote="6 DAS 2027 (.ics) + Anti-Golpe",
    ),
    ToolPageSpec(
        slug="funcionario-mei",
        tool_id="funcionario",
        num="04",
        group="dia_a_dia",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="EQUIPE MEI",
        short_name="Custo Real de 1 ou 2 Funcionários no MEI",
        title="Calculadora de 1 ou 2 Funcionários no MEI (2027) — mei-br",
        description=(
            "Calcule 3% INSS patronal, 8% FGTS, provisões mensais de 13º, férias e multa 40%, "
            "além da regra de até 2 empregados em 2027 (LC 238)."
        ),
        seo_intro=(
            "Calcule o desembolso mensal e anual para contratar 1 funcionário no MEI em 2026 ou "
            "até 2 funcionários em 2027-2028 conforme a LC 238/2026, somando guia DAE (3% INSS "
            "patronal + 8% FGTS), provisões mensais de 13º salário, férias + 1/3 e reserva de "
            "multa rescisória de 40%."
        ),
        legal_summary=(
            "LC 123/2006 art. 18-C (piso salarial ou salário mínimo), LC 238/2026 e módulo "
            "Simplificado do eSocial Doméstico/MEI (DAE mensal)."
        ),
        faqs=(
            (
                "Qual é o encargo mensal pago pelo MEI na guia DAE do funcionário?",
                "O MEI recolhe 3% de CPP patronal e 8% de FGTS sobre o salário bruto (total 11% "
                "de encargos do empregador), além de reter a alíquota progressiva do INSS do "
                "empregado na guia DAE.",
            ),
            (
                "Quando o MEI passa a poder contratar 2 funcionários?",
                "A regra tradicional permite 1 empregado ganhando salário mínimo ou piso da "
                "categoria; na transição da LC 238/2026 para 2027-2028, o simulador exibe o "
                "enquadramento provisório para até 2 empregados.",
            ),
            (
                "Quanto devo provisionar por mês para 13º e férias?",
                "Para evitar aperto de caixa no fim do ano, recomenda-se reservar cerca de "
                "19,44% além do salário base para cobrir 13º salário, férias + 1/3 e encargos "
                "sobre esses adicionais.",
            ),
        ),
        related_slugs=("rescisao-equipe-mei-me", "calendario-obrigacoes", "conflitos-mei"),
        og_highlights=("1 ou 2 Empregados 2027", "3% INSS + 8% FGTS", "Provisão 13º & Férias"),
        og_stat_eyebrow="ART. 18-C",
        og_stat_value="1 -> 2",
        og_stat_caption="Empregados em 2027",
        og_stat_subnote="3% INSS + 8% FGTS + Provisões",
    ),
    ToolPageSpec(
        slug="preco-nota-fiscal",
        tool_id="preco-nfse",
        num="05",
        group="dia_a_dia",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="PREÇO & NFS-E",
        short_name="Formação de Preço, NFS-e 2027 & Multa MAED",
        title="Calculadora de Preço MEI, NFS-e 2027 e Multa MAED — mei-br",
        description=(
            "Defina preço mínimo sem perder para taxas, ponto de equilíbrio, regras de "
            "NFS-e/NF-e para PF em 2026-2027 e multa MAED da DASN-SIMEI."
        ),
        seo_intro=(
            "Forme seu preço mínimo de venda cobrindo custos variáveis, taxas de cartão/app, "
            "margem desejada e DAS mensal, apure o ponto de equilíbrio em unidades e consulte "
            "o roteador de obrigatoriedade de NFS-e Padrão Nacional / NF-e para Pessoa Física e "
            "cálculo exato da multa MAED por atraso na DASN-SIMEI."
        ),
        legal_summary=(
            "Resoluções CGSN 140/2018 (art. 106), CGSN 195 e CGSN 196 sobre emissor nacional "
            "NFS-e, obrigatoriedade para Pessoa Física e MAED (2% ao mês até 20%, mínimo R$ 50)."
        ),
        faqs=(
            (
                "O MEI precisa emitir nota fiscal para Pessoa Física?",
                "Até 2026, a emissão para Pessoa Física (PF) é dispensada pela regra geral, salvo "
                "quando solicitada pelo cliente ou exigida por lei estadual/municipal (ex.: "
                "mercadoria em trânsito). A partir de 01/01/2027 (Res. CGSN nº 190, 195 e "
                "196/2026, art. 106-C), passa a valer a obrigatoriedade para PF com opções "
                "simplificadas (nota individual, consolidada mensal ou DASN-SIMEI anual). Para "
                "PJ, órgão público e PF que solicitar nota, a nota individual é sempre "
                "obrigatória.",
            ),
            (
                "Como não ter prejuízo nas taxas de maquininha ou plataforma?",
                "O simulador aplica divisor líquido exato (1 - taxa% - margem%) em vez de somar "
                "percentuais direto no custo, garantindo que a margem pretendida sobre o preço "
                "final seja preservada.",
            ),
            (
                "Qual é o valor da multa MAED por entregar a DASN-SIMEI em atraso?",
                "A multa por atraso é de 2% ao mês-calendário ou fração sobre os tributos "
                "declarados, limitada a 20% e com valor mínimo de R$ 50,00 (com redução de 50% "
                "se paga dentro do prazo da notificação).",
            ),
        ),
        related_slugs=("validador-xml", "unit-economics-difal", "calendario-obrigacoes"),
        og_highlights=("Roteador CGSN 195/196", "Ponto de Equilíbrio", "Multa MAED DASN"),
        og_stat_eyebrow="CGSN 195/196",
        og_stat_value="NFS-e",
        og_stat_caption="Preço & Margem Real",
        og_stat_subnote="Regras PF 2027 + Multa MAED",
    ),
    ToolPageSpec(
        slug="vender-governo",
        tool_id="compras-publicas",
        num="06",
        group="dia_a_dia",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="COMPRAS PÚBLICAS",
        short_name="Vender para o Governo: Contrata+Brasil & PNCP",
        title="Vender ao Governo MEI/ME: Contrata+Brasil e PNCP — mei-br",
        description=(
            "Analise editais abertos do Radar PNCP por UF e CNAE, cota exclusiva MEI 2027, "
            "impacto no teto anual, art. 18-B (+20%) e checklist SICAF."
        ),
        seo_intro=(
            "Pesquise contratações abertas do Radar PNCP atualizadas a cada 6 horas em shards "
            "por UF e cruzadas com o seu CNAE do Anexo XI, confira os limites exclusivos para "
            "MEI/ME no Contrata+Brasil e na Lei 14.133/2021 (art. 48 I e IV) e verifique se o "
            "contrato público gera risco de estouro de teto ou encargos do art. 18-B."
        ),
        legal_summary=(
            "LC 123/2006 arts. 44 a 48, Lei 14.133/2021 (dispensa e cota exclusiva ME/EPP), "
            "Programa Contrata+Brasil (MGI) e API aberta do PNCP."
        ),
        faqs=(
            (
                "Como o MEI começa a vender para órgãos públicos sem pagar intermediários?",
                "O acesso oficial é gratuito pelo portal Contrata+Brasil e Compras.gov.br via "
                "conta Gov.br nível Prata/Ouro e cadastro SICAF simplificado com regularidade "
                "fiscal federal e FGTS.",
            ),
            (
                "Qual a faixa exclusiva de valor para MEI no Contrata+Brasil?",
                "O programa prioriza contratações ágeis de serviços e pequenas entregas para "
                "MEI alinhadas aos novos tetos e às faixas exclusivas para ME/EPP até R$ 80 mil "
                "por item na Lei de Licitações.",
            ),
            (
                "O Radar PNCP envia meus dados ao governo?",
                "Não. Os arquivos estáticos por UF são baixados sem login ou CPF/CNPJ e filtrados "
                "direto no navegador, sem cadastro nem envio de dados pessoais.",
            ),
        ),
        related_slugs=("cnae-mei", "desenquadramento", "validador-xml"),
        og_highlights=("Radar PNCP por UF", "Match CNAE Anexo XI", "Art. 18-B (+20%)"),
        og_stat_eyebrow="RADAR 6H",
        og_stat_value="PNCP",
        og_stat_caption="Editais por UF & CNAE",
        og_stat_subnote="Contrata+Brasil + Art. 18-B",
    ),
    ToolPageSpec(
        slug="mei-irpf",
        tool_id="irpf-mei",
        num="07",
        group="transicao",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="CPF & IRPF",
        short_name="MEI no IRPF: Lucro Isento vs. Lei 15.270",
        title="MEI no IRPF 2026: Lucro Isento e Faixa R$ 5 mil — mei-br",
        description=(
            "Apure lucro isento (8%/16%/32%) e tributável no CPF, obrigatoriedade da DIRPF, "
            "isenção até R$ 5 mil/mês (Lei 15.270) e contabilidade."
        ),
        seo_intro=(
            "Calcule quanto do lucro retirado do seu MEI entra na declaração do IRPF como "
            "rendimento isento pela presunção legal (8% comércio/indústria, 16% transporte de "
            "passageiros ou 32% serviços) versus parcela tributável, aplicando a tabela e a "
            "isenção de até R$ 5 mil/mês da Lei 15.270/2025 e avaliando se vale contratar contador."
        ),
        legal_summary=(
            "LC 123/2006 art. 14 § 2º (parcela isenta sem escrituração), RIR/2018 e "
            "Lei 15.270/2025 (isenção mensal até R$ 5.000,00 e redução gradual até R$ 7.350,00)."
        ),
        faqs=(
            (
                "Todo MEI é obrigado a entregar a declaração de IRPF na Pessoa Física?",
                "Não automaticamente: o CNPJ entrega a DASN-SIMEI, enquanto o CPF só declara IRPF "
                "se a parcela tributável do lucro (somada a outras rendas como CLT) ultrapassar o "
                "limite legal anual ou enquadrar-se nos demais critérios da Receita.",
            ),
            (
                "Como transformar todo o lucro real do MEI em rendimento isento de IRPF?",
                "Mantendo escrituração contábil formal (Livro Diário/DRE) assinada por contador "
                "habilitado. Sem contabilidade formal, só 8%, 16% ou 32% do faturamento bruto "
                "são isentos automaticamente.",
            ),
            (
                "A isenção de R$ 5 mil/mês da Lei 15.270 vale para lucro tributável do MEI?",
                "Sim, os rendimentos tributáveis apurados no ajuste anual aproveitam os limites da "
                "Lei 15.270/2025 no cálculo do imposto devido pela Pessoa Física.",
            ),
        ),
        related_slugs=("livro-caixa", "desenquadramento", "retirada-socios-me"),
        og_highlights=("Presunção 8%/16%/32%", "Isenção R$ 5 mil/mês", "Breakeven Contador"),
        og_stat_eyebrow="LEI 15.270",
        og_stat_value="R$ 5 mil",
        og_stat_caption="Faixa Isenta / Mês",
        og_stat_subnote="Lucro Presumido 8% / 16% / 32%",
    ),
    ToolPageSpec(
        slug="fator-r",
        tool_id="fator-r",
        num="08",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="ESTRATÉGIA ME",
        short_name="Otimizador Fator R (28%) & Pró-Labore ME",
        title="Calculadora Fator R (28%) e Pró-Labore ME — mei-br",
        description=(
            "Calcule o pró-labore mínimo para travar Fator R >= 28% (Anexo V para Anexo III), "
            "com 11% de INSS e isenção de IRRF da Lei 15.270/2025."
        ),
        seo_intro=(
            "Descubra exatamente quanto pagar de pró-labore e folha de pagamento nos últimos 12 "
            "meses para atingir ou superar o Fator R de 28%, migrando serviços de tecnologia, "
            "engenharia, saúde ou consultoria do Anexo V (a partir de 15,5%) para o Anexo III "
            "(a partir de 6%) no Simples Nacional."
        ),
        legal_summary=(
            "LC 123/2006 art. 18 §§ 5º-J e 24 (Fator R = FS12 / RBT12 >= 0,28), "
            "INSS 11% sobre pró-labore e tabela de IRRF atualizada pela Lei 15.270/2025."
        ),
        faqs=(
            (
                "O que entra na conta da folha de salários (FS12) para o Fator R?",
                "Entram salários CLT, pró-labore dos sócios, 13º salário, FGTS e encargos "
                "efetivamente recolhidos nos últimos 12 meses. Pró-labore de R$ 0 não conta.",
            ),
            (
                "Sempre compensa aumentar o pró-labore para atingir 28% e ir ao Anexo III?",
                "Quase sempre nas faixas iniciais, porque a queda de alíquota do DAS (de 15,5% "
                "para 6%) supera os 11% de INSS sobre o pró-labore — exceto se o INSS somado ao "
                "IRRF ultrapassar a economia tributária, cenário calculado nesta ferramenta.",
            ),
            (
                "O INSS do sócio sobre o pró-labore gera direito à aposentadoria?",
                "Sim, a contribuição de 11% como contribuinte individual é computada para "
                "benefícios do INSS até o teto previdenciário vigente.",
            ),
        ),
        related_slugs=("retirada-socios-me", "simples-vs-presumido", "reforma-tributaria-me"),
        og_highlights=("Trava Fator R >= 28%", "Anexo V -> Anexo III", "INSS 11% + IRRF 0"),
        og_stat_eyebrow="ANEXO V -> III",
        og_stat_value=">= 28%",
        og_stat_caption="Trava do Fator R",
        og_stat_subnote="Pró-Labore Mínimo + INSS 11%",
    ),
    ToolPageSpec(
        slug="previdencia-mei",
        tool_id="previdencia-mei",
        num="09",
        group="dia_a_dia",
        ui_group="rotina_mei",
        category="Abertura, CNAE & Rotina MEI",
        badge="INSS & GPS 1910",
        short_name="Previdência MEI: Benefícios INSS & GPS 1910",
        title="Previdência MEI: Carência, Maternidade e GPS 1910 — mei-br",
        description=(
            "Confira qualidade de segurado, carência do salário-maternidade (1 contribuição), "
            "aposentadoria EC 103 e custo real da GPS 1910 (15%)."
        ),
        seo_intro=(
            "Simule sua qualidade de segurado, período de graça, carências para "
            "salário-maternidade (1 contribuição pela IN PRES/INSS 188/2025 e ADI 2110), "
            "auxílio por incapacidade, pensão por morte e aposentadoria programada pela EC 103, "
            "além do custo exato da complementação via GPS código 1910 (15% ou 8%)."
        ),
        legal_summary=(
            "Lei 8.213/1991, EC 103/2019, STF ADI 2110/2111 e Instrução Normativa "
            "PRES/INSS 188/2025 sobre carência e complementação facultativa código 1910."
        ),
        faqs=(
            (
                "Quantas contribuições o MEI precisa para receber salário-maternidade?",
                "Após decisão do STF na ADI 2110 e a IN PRES/INSS 188/2025, basta 1 contribuição "
                "válida em dia como MEI (anterior ao parto/adoção) para cumprir a carência.",
            ),
            (
                "Quem paga só o DAS de 5% pode se aposentar por tempo de contribuição?",
                "Não. O recolhimento reduzido de 5% dá direito à aposentadoria por idade no "
                "valor de 1 salário mínimo. Para contar tempo de contribuição ou regras de "
                "transição, é necessário complementar 15% na GPS código 1910.",
            ),
            (
                "DAS pago em atraso conta para carência no INSS?",
                "Parcelas pagas após a perda da qualidade de segurado ou com atraso inicial antes "
                "da primeira contribuição em dia não contam para carência imediata, embora possam "
                "compor tempo após regularização.",
            ),
        ),
        related_slugs=("conflitos-mei", "perdao-dividas", "calendario-obrigacoes"),
        og_highlights=("Maternidade 1 Contrib.", "GPS 1910 (15%/8%)", "Qualidade Segurado"),
        og_stat_eyebrow="INSS / EC 103",
        og_stat_value="1 mês",
        og_stat_caption="Salário-Maternidade",
        og_stat_subnote="Carências + GPS 1910 (15%/8%)",
    ),
    ToolPageSpec(
        slug="reforma-tributaria-me",
        tool_id="reforma-tributaria",
        num="10",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="REFORMA 2027+",
        short_name="Reforma Tributária ME: DAS vs. Híbrido IBS/CBS",
        title="Reforma Tributária ME: DAS vs. Regime Híbrido — mei-br",
        description=(
            "Compare Simples Unificado (dentro do DAS) e Regime Híbrido (por fora) na LC "
            "214/2025 com crédito ao cliente B2B e janelas CGSN 190/2026."
        ),
        seo_intro=(
            "Simule a escolha estratégica da Microempresa e EPP entre manter IBS e CBS "
            "embutidos no DAS (Simples Unificado, sem crédito integral para o comprador) ou "
            "optar pelo Regime Híbrido (recolhendo IBS/CBS por fora para transferir crédito "
            "cheio aos clientes B2B conforme a LC 214/2025 e a Resolução CGSN 190/2026)."
        ),
        legal_summary=(
            "EC 132/2023, Lei Complementar 214/2025 (IBS e CBS) e "
            "Resolução CGSN 190/2026 sobre opção semestral pelo recolhimento híbrido."
        ),
        faqs=(
            (
                "O MEI também precisa optar pelo Regime Híbrido de IBS/CBS em 2027?",
                "Não. O MEI permanece isento da cobrança destacada de IBS/CBS e segue recolhendo "
                "seu DAS fixo; a decisão entre DAS Unificado e Regime Híbrido aplica-se às MEs "
                "e EPPs no Simples Nacional.",
            ),
            (
                "Quando vale a pena para a ME recolher IBS e CBS por fora do DAS?",
                "Principalmente quando a maior parte das vendas vai para empresas B2B no Lucro "
                "Real/Presumido que exigem crédito integral na nota, ou quando seus insumos geram "
                "crédito relevante capaz de compensar a carga bruta.",
            ),
            (
                "De quanto em quanto tempo a ME pode trocar entre DAS e Regime Híbrido?",
                "A opção prevista na regulamentação do CGSN tem caráter semestral (janeiro e "
                "julho), exigindo análise prévia de fluxo de caixa e adaptação de ERP fiscal.",
            ),
        ),
        related_slugs=("capital-de-giro-split", "simples-vs-presumido", "validador-xml"),
        og_highlights=("LC 214/2025 IBS/CBS", "DAS vs. Híbrido", "Crédito B2B"),
        og_stat_eyebrow="LC 214/2025",
        og_stat_value="IBS/CBS",
        og_stat_caption="DAS vs. Híbrido",
        og_stat_subnote="Crédito B2B + CGSN 190/2026",
    ),
    ToolPageSpec(
        slug="exportacao-servicos",
        tool_id="exportacao-servicos",
        num="11",
        group="estrategia_me",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="EXTERIOR USD/EUR",
        short_name="Exportação de Serviços MEI & ME (IOF 0%)",
        title="Exportação de Serviços MEI e ME (USD/EUR, IOF 0%) — mei-br",
        description=(
            "Simule isenção de ISS, PIS, COFINS e IBS/CBS na exportação de serviços, câmbio "
            "com IOF 0% (Decreto 6.306), Anexo III 3,05% e vedações."
        ),
        seo_intro=(
            "Calcule a carga tributária efetiva ao faturar em dólar, euro ou libra para "
            "clientes no exterior, apurando a imunidade/isenção de ISS, PIS, COFINS e IBS/CBS "
            "(reduzindo a alíquota inicial do Anexo III de 6% para 3,05% na ME), câmbio com "
            "IOF 0% e checagem de vedações no Anexo XI do MEI para tecnologia e consultoria."
        ),
        legal_summary=(
            "CF/1988 art. 149 § 2º I, LC 116/2003 art. 2º, LC 123/2006 art. 18 § 14, "
            "LC 214/2025 e Decreto 6.306/2007 art. 15-B (alíquota zero de IOF)."
        ),
        faqs=(
            (
                "Qual é a menor alíquota legal de impostos para exportação de TI do Brasil?",
                "Na Microempresa enquadrada no Anexo III (inclusive via Fator R >= 28%), a "
                "exclusão de ISS, PIS e COFINS na exportação reduz a alíquota inicial do DAS "
                "de 6,00% para 3,05% sobre a receita convertida em reais.",
            ),
            (
                "Desenvolvedor de software pode abrir MEI para exportar em dólar?",
                "Não. Atividades de desenvolvimento de software, consultoria e engenharia são "
                "vedadas ao MEI no Anexo XI; o enquadramento correto desde o início é ME no "
                "Simples Nacional.",
            ),
            (
                "Qual é o IOF cobrado ao trazer pagamento do exterior para a conta PJ?",
                "A liquidação de câmbio referente à receita de exportação de serviços tem "
                "alíquota zero de IOF conforme o art. 15-B do Decreto 6.306/2007.",
            ),
        ),
        related_slugs=("fator-r", "retirada-socios-me", "cnae-mei"),
        og_highlights=("ISS/PIS/COFINS 0%", "IOF 0% Dec. 6.306", "DAS 3,05% Anexo III"),
        og_stat_eyebrow="EXTERIOR",
        og_stat_value="IOF 0%",
        og_stat_caption="USD, EUR & GBP",
        og_stat_subnote="ISS/PIS/COFINS 0% + Anexo III",
    ),
    ToolPageSpec(
        slug="conflitos-mei",
        tool_id="conflitos-mei",
        num="12",
        group="transicao",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="CONFLITOS LEGAIS",
        short_name="Conflitos MEI: CLT, INSS, Seguro & Bolsa Família",
        title="Conflitos MEI: CLT, Seguro-Desemprego e Bolsa — mei-br",
        description=(
            "Diagnostique soma CLT + MEI no teto INSS, recurso do Seguro-Desemprego, Regra "
            "de Proteção do Bolsa Família, BPC e vínculo de sócio."
        ),
        seo_intro=(
            "Verifique conflitos comuns entre o CNPJ MEI e outros vínculos ou benefícios: soma "
            "de contribuições CLT + MEI quando o salário já atinge o teto do INSS, bloqueio "
            "automático e recurso do Seguro-Desemprego, Regra de Proteção do Bolsa Família, "
            "BPC/LOAS, servidor público federal e participação societária."
        ),
        legal_summary=(
            "Lei 7.998/1990 (Seguro-Desemprego), Lei 14.601/2023 (Bolsa Família), "
            "Lei 8.112/1990 art. 117 X e LC 123/2006 art. 18-A § 4º."
        ),
        faqs=(
            (
                "Quem trabalha com carteira assinada (CLT) pode abrir ou manter MEI?",
                "Sim, não há proibição legal em acumular CLT e MEI, salvo impedimentos em "
                "estatuto próprio (como servidor público federal em cargo efetivo) ou cláusula "
                "de exclusividade contratual.",
            ),
            (
                "Ter CNPJ MEI aberto corta o Seguro-Desemprego automaticamente?",
                "Se houver renda ativa ou indício de faturamento no período, o sistema pode "
                "bloquear as parcelas; se o CNPJ esteve inativo/sem faturamento, cabe recurso "
                "administrativo comprovando com DASN-SIMEI zerada.",
            ),
            (
                "Abrir MEI faz a família perder o Bolsa Família na hora?",
                "Não automaticamente. O que define o benefício é a renda per capita familiar no "
                "CadÚnico; se superar o limite de entrada até meio salário mínimo por pessoa, "
                "aplica-se a Regra de Proteção antes de eventual desligamento.",
            ),
        ),
        related_slugs=("previdencia-mei", "mei-irpf", "guia-mei"),
        og_highlights=("CLT + MEI Teto INSS", "Recurso Seguro-Des.", "Bolsa Família"),
        og_stat_eyebrow="COMPATIBILIDADE",
        og_stat_value="CLT+MEI",
        og_stat_caption="Teto INSS & Benefícios",
        og_stat_subnote="Seguro-Desemprego + Bolsa",
    ),
    ToolPageSpec(
        slug="credito-mei",
        tool_id="credito-mei",
        num="13",
        group="estrategia_me",
        ui_group="transicao_me",
        category="Diagnóstico & Transição MEI → ME",
        badge="CRÉDITO ACREDITA",
        short_name="Crédito Oficial: ProCred 360 vs. Pronampe",
        title="Simulador Crédito MEI/ME: ProCred 360 vs. Pronampe — mei-br",
        description=(
            "Compare ProCred 360 (Lei 14.995/2024), Pronampe e capital de giro comum com "
            "parcelas Price/SAC, carência, IOF, CET e guia seguro e-CAC."
        ),
        seo_intro=(
            "Compare o limite contratável e o custo efetivo total (CET) das linhas oficiais "
            "ProCred 360 (Programa Acredita com teto de 30% ou 50% para empresas com liderança "
            "feminina) e Pronampe frente ao capital de giro comum, simulando prestações Price "
            "e SAC com carência, IOF e passo a passo de compartilhamento seguro no e-CAC."
        ),
        legal_summary=(
            "Lei 14.995/2024 (Programa Acredita / ProCred 360), Lei 13.999/2020 (Pronampe) "
            "e normas de IOF de crédito vigentes."
        ),
        faqs=(
            (
                "Qual é o limite máximo de crédito no ProCred 360 para MEI e ME?",
                "Pela Lei 14.995/2024, o teto regular corresponde a 30% da receita bruta anual "
                "declarada (ou até 50% quando a empresa tem liderança ou maioria societária "
                "feminina), respeitado o limite global de faturamento do programa.",
            ),
            (
                "Quais são os juros de referência do ProCred 360 e do Pronampe?",
                "O ProCred 360 opera com teto legal de taxa Selic + 5% ao ano (e até Selic + 6% "
                "no Pronampe para ME/EPP), bem abaixo de linhas de giro bancárias comuns.",
            ),
            (
                "É necessário pagar taxa antecipada para liberar crédito do Pronampe/ProCred?",
                "Jamais. Bancos públicos e conveniados não cobram depósito antecipado, Pix de "
                "seguro ou taxa de aprovação; o compartilhamento de faturamento ocorre apenas no "
                "portal oficial e-CAC.",
            ),
        ),
        related_slugs=("capital-de-giro-split", "parcelamento-dividas", "raio-x"),
        og_highlights=("ProCred Teto 30%/50%", "Pronampe vs. Mercado", "Price & SAC"),
        og_stat_eyebrow="ACREDITA",
        og_stat_value="ProCred",
        og_stat_caption="Teto 30% ou 50%",
        og_stat_subnote="Pronampe vs. Mercado (Price/SAC)",
    ),
    ToolPageSpec(
        slug="livro-caixa",
        tool_id="livro-caixa",
        num="14",
        group="dia_a_dia",
        ui_group="rotina_mei",
        category="Abertura, CNAE & Rotina MEI",
        badge="ANEXO X & EXTRATOS",
        short_name="Livro-Caixa MEI (Anexo X), Extratos & Excel",
        title="Livro-Caixa MEI (Anexo X), .ofx/.csv e .xlsx — mei-br",
        description=(
            "Organize os 12 meses no padrão Anexo X (CGSN 140), importe extratos .ofx/.csv "
            "sem dados pessoais no aparelho, exporte .xlsx e gere espelho DASN-SIMEI."
        ),
        seo_intro=(
            "Preencha o Relatório Mensal de Receitas Brutas dos 12 meses no padrão oficial "
            "Anexo X (Resolução CGSN 140), importe extratos bancários .ofx ou .csv em memória "
            "com expurgo automático de CPF/CNPJ/chaves antes da categorização, acompanhe a "
            "trava de 80% de compras e exporte planilha Excel (.xlsx), TSV ou espelho DASN-SIMEI."
        ),
        legal_summary=(
            "Resolução CGSN 140/2018 art. 106 e Anexo X (Relatório Mensal de Receitas Brutas) "
            "com guarda obrigatória por 5 anos."
        ),
        faqs=(
            (
                "O arquivo .ofx ou .csv importado é enviado para algum servidor?",
                "Não. Todo o parser bancário e a remoção de identificadores (CPF, CNPJ, contas "
                "e chaves Pix) acontecem exclusivamente em memória RAM no navegador.",
            ),
            (
                "O Livro-Caixa já calcula o total pronto para preencher a DASN-SIMEI?",
                "Sim. O painel consolida o faturamento anual separado por revenda/comércio, "
                "indústria e prestação de serviços exatamente nos quadros da DASN-SIMEI.",
            ),
            (
                "Por quantos anos devo guardar o Relatório Mensal e as notas fiscais de compra?",
                "A legislação tributária determina guarda de no mínimo 5 anos dos relatórios "
                "mensais anexados às respectivas notas fiscais de entrada e emissão.",
            ),
        ),
        related_slugs=("mei-irpf", "calendario-obrigacoes", "unit-economics-difal"),
        og_highlights=("Extratos .ofx/.csv", "Exportação .xlsx", "Espelho DASN"),
        og_stat_eyebrow="ANEXO X",
        og_stat_value=".ofx/.xlsx",
        og_stat_caption="12 Meses + Extratos",
        og_stat_subnote="Sem dados pessoais + DASN-SIMEI",
    ),
    ToolPageSpec(
        slug="guia-mei",
        tool_id="guia-mei",
        num="15",
        group="dia_a_dia",
        ui_group="rotina_mei",
        category="Abertura, CNAE & Rotina MEI",
        badge="GUIA .GOV.BR",
        short_name="Guia .gov.br: Abrir, Alterar, Migrar ou Baixar",
        title="Guia .gov.br Anti-Golpe: Abrir, Alterar e Baixar — mei-br",
        description=(
            "Passo a passo 100% gratuito no .gov.br para abrir, alterar CNAE, migrar MEI para "
            "ME ou dar baixa sem cair em boletos falsos, com prazos."
        ),
        seo_intro=(
            "Consulte o roteiro oficial passo a passo para abrir o MEI, alterar endereço ou "
            "CNAE, solicitar desenquadramento MEI para ME na Junta Comercial/Redesim ou fazer "
            "baixa definitiva (DASN de extinção) sem pagar taxas de R$ 200 a R$ 500 cobradas "
            "por despachantes disfarçados na internet."
        ),
        legal_summary=(
            "LC 123/2006 arts. 4º e 9º (gratuidade absoluta para o MEI), Portal do "
            "Empreendedor (.gov.br), SIMEI, Redesim e DET obrigatório."
        ),
        faqs=(
            (
                "Quanto custa abrir, alterar ou fechar (dar baixa) no MEI?",
                "Zero reais (R$ 0,00). Pela Lei Complementar 123/2006, abertura, alteração "
                "cadastral e baixa no Portal do Empreendedor (.gov.br) são 100% gratuitas.",
            ),
            (
                "Fechei meu MEI no meio do ano: ainda preciso entregar a DASN-SIMEI?",
                "Sim. Após a baixa, você deve entregar a DASN-SIMEI de Situação Especial "
                "(Extinção) até o último dia do mês subsequente (ou final de junho se baixado "
                "entre janeiro e abril).",
            ),
            (
                "Como reconhecer sites falsos de abertura de MEI?",
                "Verifique sempre se o endereço termina em .gov.br. Sites .com ou .com.br que "
                "pedem cartão ou Pix logo após o preenchimento são assessorias privadas pagas.",
            ),
        ),
        related_slugs=("cnae-mei", "calendario-obrigacoes", "perdao-dividas"),
        og_highlights=("Custo R$ 0 no .gov.br", "Detector Taxa Falsa", "Guarda 5 Anos"),
        og_stat_eyebrow="100% .GOV.BR",
        og_stat_value="R$ 0,00",
        og_stat_caption="Sem Taxas de Terceiros",
        og_stat_subnote="Abrir, Alterar, Migrar e Baixar",
    ),
    ToolPageSpec(
        slug="segregacao-pgdas",
        tool_id="segregacao-pgdas",
        num="16",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="PGDAS-D & RECUPERAÇÃO",
        short_name="Segregação PGDAS-D: Monofásicos, ST & ISS Retido",
        title="Segregação PGDAS-D: Monofásicos, ST e ISS Retido — mei-br",
        description=(
            "Apure a economia mensal no DAS ao segregar itens monofásicos PIS/COFINS, ICMS-ST "
            "e ISS retido no PGDAS-D e estime recuperação em 5 anos."
        ),
        seo_intro=(
            "Calcule quanto sua Microempresa ou EPP economiza todo mês no PGDAS-D ao segregar "
            "corretamente receitas de produtos com PIS/COFINS monofásico (farmácia, autopeças, "
            "bebidas, cosméticos, pets), ICMS-ST (CSOSN 500) ou ISS retido na fonte pelo "
            "tomador, além de estimar a restituição administrativa dos últimos 60 meses."
        ),
        legal_summary=(
            "LC 123/2006 art. 18 §§ 4º-A e 12, Resolução CGSN 140/2018 art. 25 e "
            "CTN art. 168 (prazo prescricional de 5 anos / 60 meses para restituição)."
        ),
        faqs=(
            (
                "Por que o comércio no Simples Nacional acaba pagando imposto em duplicidade?",
                "Quando o contador lança todo o faturamento sem segregar itens de substituição "
                "tributária (CSOSN 500) ou monofásicos (CST 04/06), o PGDAS-D cobra novamente "
                "ICMS e PIS/COFINS já recolhidos na indústria.",
            ),
            (
                "A segregação no PGDAS-D vale também para MEI?",
                "Não. O MEI paga guia fixa mensal independente do produto; a segregação vale "
                "após a transição para Microempresa (ME/EPP) no Simples Nacional.",
            ),
            (
                "É possível recuperar valores pagos a maior nos últimos 5 anos?",
                "Sim, pelo art. 168 do CTN é possível retificar o PGDAS-D dos últimos 60 meses "
                "e pedir restituição ou compensação diretamente no Portal do Simples Nacional.",
            ),
        ),
        related_slugs=("validador-xml", "simples-vs-presumido", "reforma-tributaria-me"),
        og_highlights=("Monofásicos PIS/COFINS", "ICMS-ST & ISS Retido", "Recuperação 5 Anos"),
        og_stat_eyebrow="CTN ART. 168",
        og_stat_value="60 meses",
        og_stat_caption="Recuperação PGDAS-D",
        og_stat_subnote="Monofásicos + ICMS-ST + ISS",
    ),
    ToolPageSpec(
        slug="simples-vs-presumido",
        tool_id="simples-vs-presumido",
        num="17",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="COMPARADOR ME",
        short_name="Simples Nacional (Anexo IV) vs. Lucro Presumido",
        title="Simples Nacional (Anexo IV) vs. Lucro Presumido — mei-br",
        description=(
            "Compare Simples Nacional (Anexos I-V e Anexo IV com CPP 20% + RAT fora do DAS) "
            "contra Lucro Presumido e ponto de equilíbrio da folha."
        ),
        seo_intro=(
            "Compare a carga tributária completa (DAS, IRPJ/CSLL, PIS/COFINS, ISS/ICMS e "
            "encargos sobre folha) entre o Simples Nacional (incluindo o Anexo IV de obras, "
            "limpeza e vigilância, que paga 20% de CPP + RAT fora do DAS, mas isenta os "
            "5,8% de Terceiros/Sistema S) e o Lucro Presumido, calculando o breakeven da folha."
        ),
        legal_summary=(
            "LC 123/2006 art. 18 § 5º-C (Anexo IV sem CPP no DAS), Lei 9.249/1995 (presunção "
            "IRPJ/CSLL) e IN RFB 2.110/2022 sobre Sistema S / RAT."
        ),
        faqs=(
            (
                "Por que o Anexo IV do Simples Nacional cobra 20% de INSS fora do DAS?",
                "Atividades de construção civil, limpeza, vigilância e advocacia no Anexo IV têm "
                "alíquota reduzida de DAS justamente porque a CPP patronal (20% + RAT sobre folha "
                "e pró-labore) é paga à parte na DCTFWeb.",
            ),
            (
                "Qual vantagem oculta o Anexo IV tem sobre o Lucro Presumido?",
                "Empresas do Simples no Anexo IV são isentas da contribuição de ~5,8% para "
                "Terceiros/Sistema S (SESI, SENAI, SEBRAE, Salário-Educação), cobrada no "
                "Lucro Presumido sobre toda a folha de empregados.",
            ),
            (
                "Quando o Lucro Presumido fica mais barato que o Simples Nacional?",
                "Tipicamente quando o faturamento sobe para faixas altas do Simples (ou Anexo V "
                "sem Fator R) combinado com folha baixa e ISS municipal reduzido (2% a 3%).",
            ),
        ),
        related_slugs=("fator-r", "retirada-socios-me", "rescisao-equipe-mei-me"),
        og_highlights=("Anexo IV CPP + RAT", "Presumido IRPJ/CSLL", "Equilíbrio Folha"),
        og_stat_eyebrow="COMPARADOR ME",
        og_stat_value="Anexo IV",
        og_stat_caption="Simples vs. Presumido",
        og_stat_subnote="CPP 20% + RAT + Breakeven Folha",
    ),
    ToolPageSpec(
        slug="nanoempreendedor-mei-me",
        tool_id="nanoempreendedor",
        num="18",
        group="transicao",
        ui_group="transicao_me",
        category="Diagnóstico & Transição MEI → ME",
        badge="VIRADA 2027",
        short_name="Nanoempreendedor (LC 214) vs. MEI vs. ME",
        title="Nanoempreendedor (LC 214) vs. MEI vs. ME 2027 — mei-br",
        description=(
            "Compare Nanoempreendedor no CPF (isento IBS/CBS, regra 25% apps), MEI e ME "
            "(Simples) considerando INSS, IRPF Lei 15.270 e exigência B2B."
        ),
        seo_intro=(
            "Compare o resultado líquido anual entre atuar na Pessoa Física como "
            "Nanoempreendedor (figura da LC 214/2025 com isenção de IBS e CBS até metade do "
            "teto MEI e presunção de 25% da receita para motoristas e entregadores de app), "
            "abrir CNPJ MEI ou migrar direto para Microempresa (ME)."
        ),
        legal_summary=(
            "LC 214/2025 art. 9º (Nanoempreendedor e regra de 25% para intermediação digital), "
            "LC 238/2026 e tabela do IRPF pela Lei 15.270/2025."
        ),
        faqs=(
            (
                "Quem se enquadra como Nanoempreendedor pela LC 214/2025?",
                "A pessoa física que não aderiu ao MEI, não emite nota empresarial e tem receita "
                "bruta anual inferior a 50% do limite do MEI geral, ficando fora da incidência "
                "de IBS e CBS na transição da reforma tributária.",
            ),
            (
                "Como funciona a regra especial de 25% para motoristas e entregadores de app?",
                "Para prestadores via plataformas digitais de transporte e entrega, considera-se "
                "apenas 25% do valor bruto na verificação do teto de Nanoempreendedor.",
            ),
            (
                "O Nanoempreendedor substitui a cobertura previdenciária do INSS?",
                "Não. Diferente do MEI (que recolhe 5% de INSS no DAS), o Nanoempreendedor não "
                "tem guia automática de INSS no CPF, precisando contribuir como autônomo ou "
                "facultativo se desejar cobertura previdenciária.",
            ),
        ),
        related_slugs=("desenquadramento", "mei-irpf", "previdencia-mei"),
        og_highlights=("Isenção IBS/CBS", "Regra 25% Apps", "Comparativo Líquido"),
        og_stat_eyebrow="VIRADA 2027",
        og_stat_value="LC 214",
        og_stat_caption="Nano vs. MEI vs. ME",
        og_stat_subnote="Isento IBS/CBS + Regra 25% Apps",
    ),
    ToolPageSpec(
        slug="retirada-socios-me",
        tool_id="retirada-socios-me",
        num="19",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="SÓCIOS ME",
        short_name="Retirada de Sócios ME: Pró-Labore & Trava 50k",
        title="Retirada Sócios ME: Pró-Labore e IRRF 10% (50k) — mei-br",
        description=(
            "Otimize pró-labore e lucro isento (com ou sem DRE), evite a retenção de 10% "
            "acima de R$ 50 mil/mês (Lei 15.270) e compare EI, SLU e LTDA."
        ),
        seo_intro=(
            "Planeje a combinação ideal entre pró-labore e distribuição de lucros para sócios "
            "de Microempresa, medindo a diferença entre manter contabilidade regular (DRE) vs. "
            "presunção limitada de isenção, evitando o IRRF de 10% sobre dividendos acima de "
            "R$ 50 mil/mês (Lei 15.270/2025) e decidindo entre EI, SLU e LTDA."
        ),
        legal_summary=(
            "Lei 15.270/2025 (retenção de 10% acima de R$ 50.000/mês por fonte pagadora), "
            "LC 123/2006 art. 14 e Código Civil (EI, SLU art. 1.052 § 1º e LTDA)."
        ),
        faqs=(
            (
                "Como funciona a trava de R$ 50 mil/mês nos dividendos pela Lei 15.270?",
                "Se uma mesma empresa pagar mais de R$ 50.000,00 de lucros/dividendos no mês ao "
                "mesmo sócio pessoa física, há incidência de retenção de 10% de IRRF sobre os "
                "dividendos pagos naquele mês.",
            ),
            (
                "Por que distribuir lucros mensais em vez de acumular em um único saque anual?",
                "Parcelar o saque mensalmente mantém cada pagamento abaixo do teto de R$ 50 mil "
                "por mês quando o lucro anual permite, evitando retenção desnecessária.",
            ),
            (
                "Qual a principal vantagem da SLU sobre o Empresário Individual (EI)?",
                "A Sociedade Limitada Unipessoal (SLU) permite atuar sem sócios mantendo separação "
                "patrimonial entre os bens pessoais e as dívidas da empresa, diferente do EI.",
            ),
        ),
        related_slugs=("fator-r", "mei-irpf", "simples-vs-presumido"),
        og_highlights=("Trava 10% R$ 50k", "Lucro Isento c/ DRE", "EI vs. SLU vs. LTDA"),
        og_stat_eyebrow="LEI 15.270",
        og_stat_value="R$ 50k",
        og_stat_caption="Trava IRRF 10% / Mês",
        og_stat_subnote="Pró-Labore + EI / SLU / LTDA",
    ),
    ToolPageSpec(
        slug="parcelamento-dividas",
        tool_id="parcelamento-dividas",
        num="20",
        group="transicao",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="DÍVIDAS PGFN",
        short_name="Parcelamento PGFN vs. 60x & Exclusão Simples",
        title="Simulador Parcelamento MEI/ME: PGFN vs. 60x — mei-br",
        description=(
            "Simule DAS atrasado (multa + Selic), compare Ordinário 60x vs. Transação PGFN "
            "(Pequeno Valor e CAPAG) e estime o salto de carga na exclusão."
        ),
        seo_intro=(
            "Atualize o saldo real de DAS vencidos (multa de mora até 20% + taxa Selic + 1% "
            "no pagamento), compare o Parcelamento Ordinário em até 60 meses contra as linhas "
            "de Transação Tributária na PGFN (Pequeno Valor até 60 salários mínimos com desconto "
            "de até 50% e CAPAG até 120 parcelas) e calcule o impacto se houver exclusão."
        ),
        legal_summary=(
            "LC 123/2006 art. 21 § 15, Lei 13.988/2020 (Transação Tributária PGFN / Pequeno "
            "Valor / CAPAG), Editais PGFN vigentes e risco de exclusão para o Lucro Presumido."
        ),
        faqs=(
            (
                "Qual a diferença entre o parcelamento ordinário 60x e a Transação PGFN?",
                "O parcelamento ordinário no portal do Simples divide a dívida em até 60 meses "
                "sem desconto; já a Transação na PGFN (quando inscrita em Dívida Ativa) pode "
                "oferecer descontos sobre multa/juros ou prazos maiores pela CAPAG.",
            ),
            (
                "O que é o Termo de Exclusão do Simples Nacional e qual o prazo?",
                "É a intimação enviada no DET/DTE concedendo normalmente 30 dias após ciência "
                "para quitar ou parcelar débitos antes de perder o Simples Nacional "
                "no ano seguinte.",
            ),
            (
                "Quanto aumenta o imposto se o CNPJ cair fora do Simples por dívida?",
                "Sem parcelamento ou regularização no prazo, a empresa pode ser empurrada para o "
                "Lucro Presumido, elevando a carga sobre faturamento e folha no ano seguinte.",
            ),
        ),
        related_slugs=("perdao-dividas", "credito-mei", "simples-vs-presumido"),
        og_highlights=("PGFN 60 SM (-50%)", "CAPAG vs. 60x", "Risco Exclusão"),
        og_stat_eyebrow="DÍVIDA ATIVA",
        og_stat_value="60x / PGFN",
        og_stat_caption="Ordinário vs. Transação",
        og_stat_subnote="Pequeno Valor 60 SM + CAPAG",
    ),
    ToolPageSpec(
        slug="unit-economics-difal",
        tool_id="unit-economics-difal",
        num="21",
        group="dia_a_dia",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="CANAIS & DIFAL",
        short_name="Margem por Canal (Apps/Marketplaces) + DIFAL",
        title="Margem por Canal (iFood, ML, Shopee) e DIFAL ICMS — mei-br",
        description=(
            "Apure margem líquida real entre Pix, Maquininha, iFood, Shopee, Mercado Livre e "
            "Amazon com DIFAL interestadual (EC 87/2015) e trava 80% MEI."
        ),
        seo_intro=(
            "Compare no mesmo painel o lucro líquido real por venda entre Pix, Maquininha, "
            "iFood, Shopee, Mercado Livre e Amazon Brasil, incorporando comissões, taxas "
            "fixas, frete subsidiado, antecipação, DIFAL interestadual na compra (EC 87/2015 "
            "e STF Tema 517) e alerta da trava de 80% de compras do MEI."
        ),
        legal_summary=(
            "EC 87/2015, LC 190/2022, STF Tema 517 (DIFAL na entrada de mercadorias para "
            "Simples/MEI) e LC 123/2006 art. 29 § 1º (trava de 80%)."
        ),
        faqs=(
            (
                "MEI precisa pagar DIFAL quando compra mercadoria de outro estado?",
                "Em compras interestaduais destinadas à comercialização ou ativo, vários estados "
                "cobram o diferencial de alíquota (DIFAL entrada / antecipação parcial) conforme "
                "decisão do STF no Tema 517, elevando o CMV unitário.",
            ),
            (
                "O DIFAL e o frete na compra entram na trava de 80% do MEI?",
                "Sim, custos vinculados à aquisição de mercadorias compõem o volume de compras "
                "que deve permanecer abaixo de 80% do faturamento bruto anual.",
            ),
            (
                "Por que vender pelo mesmo preço no iFood ou Mercado Livre pode dar prejuízo?",
                "Taxas fixas por pedido somadas a comissões percentuais de 12% a 27% e cupons "
                "exigem precificação própria por canal em vez de usar o preço do balcão/Pix.",
            ),
        ),
        related_slugs=("preco-nota-fiscal", "livro-caixa", "desenquadramento"),
        og_highlights=("Pix, iFood & ML", "DIFAL EC 87/2015", "Trava 80% do MEI"),
        og_stat_eyebrow="EC 87/2015",
        og_stat_value="DIFAL",
        og_stat_caption="6 Canais + FECP",
        og_stat_subnote="Pix, iFood, Shopee, ML & Amazon",
    ),
    ToolPageSpec(
        slug="rescisao-equipe-mei-me",
        tool_id="rescisao-equipe",
        num="22",
        group="dia_a_dia",
        ui_group="equipe_dividas",
        category="Equipe, IRPF, Dívidas & Conflitos",
        badge="EQUIPE & TRCT",
        short_name="Rescisão (TRCT), Férias, 13º & Equipe MEI/ME",
        title="Calculadora Rescisão TRCT, Férias e 13º MEI/ME — mei-br",
        description=(
            "Calcule TRCT completo (sem justa causa, pedido, acordo art. 484-A), picos de "
            "caixa de férias/13º e impacto em Fator R ou CPP Anexo IV."
        ),
        seo_intro=(
            "Projete o desembolso completo da rescisão trabalhista (TRCT em 10 dias corridos) "
            "por demissão sem justa causa, pedido de demissão, término/antecipação de "
            "experiência ou acordo do art. 484-A da CLT, além dos picos de caixa de "
            "novembro/dezembro e efeito no Fator R ou CPP do Anexo IV."
        ),
        legal_summary=(
            "CLT arts. 477 (§ 6º prazo 10 dias), 479, 484-A (acordo legal), Lei 12.506/2011 "
            "(aviso prévio proporcional) e Lei 123/2006."
        ),
        faqs=(
            (
                "Qual a diferença de custo entre demissão sem justa causa e acordo art. 484-A?",
                "No acordo do art. 484-A, a multa do FGTS cai de 40% para 20% e o aviso prévio "
                "indenizado cai pela metade (50%), reduzindo o desembolso imediato do empregador.",
            ),
            (
                "Em quantos dias o MEI ou ME deve pagar o TRCT após a demissão?",
                "Pelo art. 477 § 6º da CLT, as verbas rescisórias devem ser pagas em até 10 dias "
                "corridos após o término do contrato, sob pena de multa equivalente a 1 salário.",
            ),
            (
                "Férias e 13º aumentam o Fator R da Microempresa?",
                "Sim. Tanto os valores pagos quanto o FGTS e encargos incidentes sobre 13º e "
                "férias compõem a folha salarial dos 12 meses usada para atingir os 28%.",
            ),
        ),
        related_slugs=("funcionario-mei", "calendario-obrigacoes", "fator-r"),
        og_highlights=("TRCT Art. 484-A", "Picos Nov/Dez", "Anexo IV vs. Fator R"),
        og_stat_eyebrow="CLT / EQUIPE",
        og_stat_value="TRCT",
        og_stat_caption="Rescisão, Férias & 13º",
        og_stat_subnote="Acordo 484-A + Picos Nov/Dez",
    ),
    ToolPageSpec(
        slug="calendario-obrigacoes",
        tool_id="calendario-obrigacoes",
        num="23",
        group="dia_a_dia",
        ui_group="rotina_mei",
        category="Abertura, CNAE & Rotina MEI",
        badge="CALENDÁRIO .ICS",
        short_name="Calendário Fiscal & Trabalhista MEI/ME (.ics)",
        title="Calendário Fiscal MEI e ME (.ics): DAS, DET e NFS-e — mei-br",
        description=(
            "Gere sua agenda anual offline (.ics) com DAS, DASN-SIMEI, DEFIS, DET, "
            "NFS-e Padrão Nacional 2027, FGTS Digital e perdão LC 238."
        ),
        seo_intro=(
            "Monte e baixe um calendário anual completo em arquivo .ics (compatível "
            "com Google Agenda, Apple Calendar e Outlook) filtrando exatamente suas "
            "obrigações: vencimentos mensais de DAS/DAE/FGTS Digital, DASN-SIMEI, DEFIS, "
            "checagem mensal do DET, NFS-e Nacional e janelas do perdão da LC 238."
        ),
        legal_summary=(
            "Padrão de agenda (.ics), Resolução CGSN 140/2018 (DAS dia 20, DASN 31/05, "
            "DEFIS 31/03), Portaria MTE 3.869/2023 (DET obrigatório sem empregados) e CGSN 190/195."
        ),
        faqs=(
            (
                "MEI sem funcionários também precisa consultar o DET?",
                "Sim. O Domicílio Eletrônico Trabalhista (DET/MTE) é obrigatório para todos os "
                "CNPJs (inclusive MEI sem empregados) para receber eventuais intimações oficiais.",
            ),
            (
                "Como importar o arquivo .ics no celular ou Google Agenda sem login no site?",
                "Basta clicar em baixar o arquivo .ics gerado offline e abri-lo no seu aplicativo "
                "de calendário; nenhum e-mail, CNPJ ou credencial sai do aparelho.",
            ),
            (
                "Quando vence a DASN-SIMEI do MEI e a DEFIS da Microempresa?",
                "A DEFIS da ME vence normalmente no fim de março (31/03) e a DASN-SIMEI anual "
                "do MEI até o último dia útil de maio (31/05).",
            ),
        ),
        related_slugs=("livro-caixa", "guia-mei", "perdao-dividas"),
        og_highlights=("Agenda .ics Offline", "DAS, DEFIS & DET", "Janelas 2027"),
        og_stat_eyebrow="CALENDÁRIO",
        og_stat_value=".ics",
        og_stat_caption="Agenda Fiscal 2027",
        og_stat_subnote="DAS, DEFIS, DET, NFS-e e FGTS",
    ),
    ToolPageSpec(
        slug="capital-de-giro-split",
        tool_id="capital-de-giro-split",
        num="24",
        group="estrategia_me",
        ui_group="estrategia_me",
        category="Estratégia Tributária & Caixa ME",
        badge="NCG & SPLIT PAYMENT",
        short_name="Capital de Giro (NCG) & Split Payment LC 214",
        title="Capital de Giro (NCG) e Split Payment (LC 214) — mei-br",
        description=(
            "Calcule PME/PMR/PMP, NCG clássica vs. retenção automática de IBS/CBS em "
            "Pix/cartões, projeção de 3 meses e alerta ProCred 360/Pronampe."
        ),
        seo_intro=(
            "Calcule os prazos médios de estoque (PME), recebimento (PMR) e pagamento (PMP) e "
            "meça sua Necessidade de Capital de Giro (NCG) no modelo clássico frente à retenção "
            "na liquidação financeira pelo Split Payment de IBS/CBS da LC 214/2025 em Pix, "
            "cartões e boletos, com projeção de caixa em 3 meses."
        ),
        legal_summary=(
            "LC 214/2025 (mecanismo do Split Payment inteligente e simplificado na liquidação) "
            "e modelagem financeira clássica de Ciclo Operacional e NCG."
        ),
        faqs=(
            (
                "Como o Split Payment afeta o capital de giro da Microempresa?",
                "Em vez de o imposto ficar no caixa da empresa até o vencimento da guia no mês "
                "seguinte, a parcela tributária destacada já é retida na hora da liquidação por "
                "Pix, cartão ou boleto.",
            ),
            (
                "O Split Payment retém imposto diretamente das vendas de quem é MEI?",
                "Na regra geral da reforma tributária, o MEI não entra na cobrança destacada "
                "de IBS/CBS, embora quem migrar para ME ou usar Regime Híbrido sinta o efeito "
                "no fluxo de recebíveis.",
            ),
            (
                "O que fazer quando a NCG projetada fica maior que o caixa atual?",
                "Encurtar prazo de recebimento (PMR), negociar prazo de fornecedores (PMP) e "
                "avaliar apenas linhas com menor CET como ProCred 360 ou Pronampe.",
            ),
        ),
        related_slugs=("reforma-tributaria-me", "credito-mei", "unit-economics-difal"),
        og_highlights=("NCG vs. Split Payment", "Retenção IBS/CBS", "Projeção 3 Meses"),
        og_stat_eyebrow="LIQUIDEZ",
        og_stat_value="NCG",
        og_stat_caption="Split Payment LC 214",
        og_stat_subnote="PME / PMR / PMP + Projeção 3m",
    ),
    ToolPageSpec(
        slug="validador-xml",
        tool_id="validador-xml",
        num="25",
        group="dia_a_dia",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="AUDITORIA XML 2027",
        short_name="Validador Offline XML (NFS-e & NF-e 2027)",
        title="Validador XML Offline: NFS-e e NF-e 2027 — mei-br",
        description=(
            "Analise arquivos XML direto no aparelho sem enviar dados e confira CRT=4, "
            "CSOSN x CFOP, cTribNac/NBS, monofásicos/ST e tags IBS/CBS 2027."
        ),
        seo_intro=(
            "Audite offline arquivos XML de NF-e, NFC-e e NFS-e Padrão Nacional direto no "
            "navegador: o sanitizador descarta automaticamente CNPJ/CPF, razão social, endereço, "
            "chaves de 44 dígitos e observações antes de conferir CRT=4 do MEI, divergências "
            "CSOSN x CFOP, itens monofásicos/ICMS-ST e grupo IBSCBS 2027."
        ),
        legal_summary=(
            "Nota Técnica NF-e CRT=4 para MEI, Tabela CSOSN x CFOP, Layout NFS-e Padrão "
            "Nacional (cTribNac/NBS) e NT IBSCBS da Reforma Tributária."
        ),
        faqs=(
            (
                "Qual CRT o MEI deve informar na NF-e após a atualização fiscal?",
                "O MEI utiliza exclusivamente CRT = 4 (Simples Nacional - Microempreendedor "
                "Individual), evitando o antigo CRT = 1 das demais empresas do Simples.",
            ),
            (
                "O XML enviado para validação trafega pela rede?",
                "Nunca. O parser DOM/XML e o expurgo de tags sensíveis (CNPJ, CPF, endereço, "
                "chaves) executam localmente na RAM do navegador sem qualquer upload.",
            ),
            (
                "O que o auditor verifica em notas de comércio ou prestação de serviço?",
                "Verifica coerência entre CSOSN (102/500) e CFOP, presença de CST 04/06 "
                "monofásico ou ICMS-ST para aproveitamento no PGDAS-D, retenção de ISS "
                "e tags IBS/CBS.",
            ),
        ),
        related_slugs=("preco-nota-fiscal", "segregacao-pgdas", "reforma-tributaria-me"),
        og_highlights=("Sanitização em RAM", "CRT=4 & CSOSN x CFOP", "Bloco IBS/CBS"),
        og_stat_eyebrow="NF-E & NFS-E",
        og_stat_value="CRT = 4",
        og_stat_caption="Auditoria XML 2027",
        og_stat_subnote="CSOSN x CFOP + Bloco IBS/CBS",
    ),
    ToolPageSpec(
        slug="raio-x",
        tool_id="raio-x",
        num="26",
        group="transicao",
        ui_group="transicao_me",
        category="Diagnóstico & Transição MEI → ME",
        badge="RAIO-X 60S",
        short_name="Raio-X Completo MEI/ME em 1 Tela",
        title="Raio-X Completo MEI/ME: Top 3 Riscos e Economias — mei-br",
        description=(
            "Diagnóstico completo em 60s: analisa até 14 situações (Teto, IRPF, "
            "Fator R, PGDAS-D, Reforma 2027, INSS e Conflitos) sem cadastro."
        ),
        seo_intro=(
            "Preencha um perfil rápido em 3 passos (sem cadastro nem CNPJ) e rode até "
            "14 motores tributários, previdenciários e trabalhistas de uma só vez, recebendo "
            "um placar de 0 a 100 com os Top 3 Riscos Urgentes, Top 3 Economias em R$ e "
            "links pré-preenchidos para aprofundamento imediato."
        ),
        legal_summary=(
            "Orquestrador integrado sobre todas as normas MEI/ME (LC 123/2006, LC 214/2025, "
            "LC 238/2026, Lei 15.270/2025 e Resoluções CGSN 140/190/196/198)."
        ),
        faqs=(
            (
                "Quais motores o Raio-X Completo executa de uma única vez?",
                "Orquestra até 14 módulos de acordo com o perfil: CNAE/art. 18-B, teto e regra "
                "80%, IRPF, Fator R, segregação PGDAS-D, Simples vs. Presumido, Reforma 2027, "
                "INSS/maternidade, equipe CLT, conflitos, perdão/parcelamento, exterior e governo.",
            ),
            (
                "Como funcionam os atalhos nos cartões do diagnóstico?",
                "Cada risco ou oportunidade traz um link já preenchido que "
                "abre diretamente a calculadora detalhada já preenchida sem passar por servidor.",
            ),
            (
                "Posso enviar o resultado do Raio-X para meu contador sem expor CPF ou CNPJ?",
                "Sim. O botão Dossiê A4 ou Minuta para Contador gera resumo técnico completo e "
                "anônimo pronto para conferência contábil.",
            ),
        ),
        related_slugs=("desenquadramento", "fator-r", "mei-irpf", "segregacao-pgdas"),
        og_highlights=("Até 14 Motores", "Top 3 Riscos & Economias", "Dossiê A4 + Score"),
        og_stat_eyebrow="DIAGNÓSTICO 60S",
        og_stat_value="0..100",
        og_stat_caption="Score + 14 Motores",
        og_stat_subnote="Top 3 Riscos & Top 3 Economias",
    ),
    ToolPageSpec(
        slug="importacao-produtos",
        tool_id="importacao-produtos",
        num="27",
        group="estrategia_me",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="COMEX & NCM",
        short_name="Importação de Produtos (RTS/DUIMP, NCM & 5 Regimes)",
        title="Importação de Produtos: NCM, RTS e DUIMP — mei-br",
        description=(
            "Simule custo real de importação com tabela NCM offline, Importa Fácil até US$ 3.000 "
            "sem Radar, DUIMP, AFRMM, Taxa Siscomex, trava MEI 80% e 5 regimes."
        ),
        seo_intro=(
            "Calcule offline o custo aterrissado de produtos importados para revenda ou insumo: "
            "consulte 50 NCMs comerciais frequentes (com imunidade de livros e órgãos anuentes "
            "como ANATEL, INMETRO, ANVISA e MAPA), compare Importa Fácil/RTS contra DUIMP formal, "
            "veja AFRMM, Taxa Siscomex, ICMS por dentro, transição CBS/IBS de 2027 e o impacto "
            "dos créditos no MEI, Simples Nacional Unificado/Híbrido, Lucro Presumido e Lucro Real."
        ),
        legal_summary=(
            "Decreto-Lei nº 1.804/1980, Portaria MF nº 156/1999, IN RFB nº 1.984/2020 (Radar), "
            "Lei nº 10.865/2004, Lei nº 10.893/2004 (AFRMM 8%), Portaria ME nº 4.131/2021 e "
            "LC nº 214/2025 (arts. 63 a 78)."
        ),
        faqs=(
            (
                "Qual a diferença entre Importa Fácil (RTS) e Importação Formal (DUIMP)?",
                "Até US$ 3.000,00 CIF via Correios ou courier expresso, o CNPJ dispensa Radar "
                "Siscomex e paga II fixo de 60% mais ICMS (e CBS/IBS em 2027+). Acima desse valor "
                "ou em carga aérea/marítima, exige Radar gratuito e DUIMP com II, IPI, PIS/COFINS "
                "(ou CBS/IBS), Taxa Siscomex e AFRMM no modal marítimo.",
            ),
            (
                "MEI pode importar no CPF para revender?",
                "Não. Comprar como pessoa física para revender no CNPJ impede emissão de nota "
                "fiscal de entrada regular e gera risco de apreensão. Além disso, o MEI deve "
                "respeitar a trava anual de compras de até 80% da receita bruta.",
            ),
            (
                "Qual regime tributário aproveita mais créditos na importação?",
                "No MEI e no Simples Unificado não há crédito dos tributos pagos no desembaraço. "
                "O Simples Híbrido (2027+) credita IBS/CBS; o Lucro Presumido credita ICMS, IPI e "
                "IBS/CBS (para revenda/insumo); e o Lucro Real credita também "
                "PIS/COFINS-Importação (exceto o adicional de 1% da COFINS).",
            ),
        ),
        related_slugs=("unit-economics-difal", "exportacao-servicos", "desenquadramento"),
        og_highlights=("50 NCMs Offline", "RTS vs. DUIMP + Radar", "Comparativo 5 Regimes"),
        og_stat_eyebrow="COMEX & NCM",
        og_stat_value="5",
        og_stat_caption="Regimes Comparados",
        og_stat_subnote="MEI · Simples · Presumido · Real",
    ),
    ToolPageSpec(
        slug="exportacao-produtos",
        tool_id="exportacao-produtos",
        num="28",
        group="estrategia_me",
        ui_group="vendas_notas",
        category="Preços, Notas, Canais & Governo",
        badge="COMEX · EXPORTAÇÃO",
        short_name="Exportação de Produtos: Exporta Fácil, DU-E & 5 Regimes",
        title="Exportação de Produtos: Exporta Fácil e DU-E — mei-br",
        description=(
            "Simule exportação de produtos: Exporta Fácil até US$ 50 mil vs. DU-E formal, "
            "imunidades, IOF zero, Reintegra, Drawback e comparativo em 5 regimes."
        ),
        seo_intro=(
            "Planeje embarques internacionais pela via postal (Exporta Fácil até US$ 50.000 "
            "sem exigir habilitação prévia) ou pela Declaração Única de Exportação (DU-E), "
            "que não impõe teto semestral de faturamento externo. Apure a imunidade "
            "constitucional nas saídas (CFOP 7101 produção própria ou 7102 revenda), "
            "contrato de câmbio comercial com IOF zerado, segregação no PGDAS-D para "
            "empresas do Anexo I ou Anexo II, receita adicional exclusiva de R$ 4,8 milhões, "
            "incentivo Reintegra (0,1% industrial e menção ao Acredita Exportação), suspensão "
            "Drawback sobre matérias-primas trazidas do exterior e margem operacional real."
        ),
        legal_summary=(
            "Constituição Federal (imunidades na saída), LC 123/2006 (receita externa "
            "separada e apuração no PGDAS-D), IN RFB 1.702/2017 (DU-E), IN RFB 1.984/2020 "
            "art. 17 (habilitação exportadora sem teto), Decreto 6.306/2007 (câmbio isento), "
            "Decreto 9.393/2018 (Reintegra) e Lei 11.945/2009 (Drawback suspensão/isenção)."
        ),
        faqs=(
            (
                "Como funciona o Exporta Fácil dos Correios e quando passar para DU-E?",
                "Remessas postais ou expressas de mercadorias vendidas ao comprador estrangeiro "
                "até US$ 50.000 seguem pelo Exporta Fácil sem habilitação prévia. Embarques "
                "marítimos, aéreos convencionais, rodoviários ou acima desse patamar utilizam "
                "a DU-E vinculada à NF-e (CFOP 7101/7102), liberada sem teto semestral.",
            ),
            (
                "Microempreendedor individual aproveita o limite extra de R$ 4,8 milhões?",
                "Não. Apenas microempresas e EPPs optantes pelo Simples dispõem de faixa "
                "exclusiva para faturamento obtido com clientes no exterior. No MEI, cada "
                "venda embarcada soma integralmente ao teto anual permitido no país.",
            ),
            (
                "Qual a diferença entre Reintegra, Acredita Exportação e Drawback?",
                "Reintegra devolve crédito residual (0,1% vigente) ao fabricante exportador; "
                "Acredita Exportação prevê incentivo ampliado (até 3%) a pequenas indústrias "
                "elegíveis; já o Drawback suspende ou isenta encargos sobre matérias-primas "
                "estrangeiras incorporadas ao lote vendido para fora.",
            ),
        ),
        related_slugs=("importacao-produtos", "exportacao-servicos", "desenquadramento"),
        og_highlights=("Exporta Fácil US$ 50k", "DU-E Sem Limite Valor", "Comparativo 5 Regimes"),
        og_stat_eyebrow="COMEX · EXPORTAÇÃO",
        og_stat_value="0%",
        og_stat_caption="IOF & Impostos Saída",
        og_stat_subnote="Reintegra · Drawback · 5 Regimes",
    ),
)

SPEC_BY_SLUG: dict[str, ToolPageSpec] = {spec.slug: spec for spec in TOOL_SPECS}


def render_sitemap_xml() -> str:
    """Renderiza `web/sitemap.xml` para a home e as rotas estáticas do hub."""
    entries = [
        SitemapEntry(
            loc=f"{SITE_BASE_URL}/",
            lastmod=SITEMAP_LASTMOD,
            changefreq="weekly",
            priority="1.0",
        ),
        *[
            SitemapEntry(
                loc=f"{SITE_BASE_URL}/{spec.slug}/",
                lastmod=SITEMAP_LASTMOD,
                changefreq="monthly",
                priority="0.8",
            )
            for spec in TOOL_SPECS
        ],
    ]
    return ecobr_render_sitemap_xml(entries, default_lastmod=SITEMAP_LASTMOD)


def build_subroute_json_ld(spec: ToolPageSpec) -> str:
    """Constrói JSON-LD (`SoftwareApplication`, `BreadcrumbList` 3 níveis e `FAQPage`)."""
    canonical_url = f"{SITE_BASE_URL}/{spec.slug}/"
    og_image_url = f"{SITE_BASE_URL}/og/{spec.slug}.png"
    payload = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "SoftwareApplication",
                "@id": f"{canonical_url}#app",
                "name": spec.short_name,
                "alternateName": f"mei-br — {spec.short_name}",
                "description": spec.description,
                "url": canonical_url,
                "image": og_image_url,
                "inLanguage": "pt-BR",
                "applicationCategory": "FinanceApplication",
                "applicationSubCategory": "TaxCalculator",
                "operatingSystem": "Any",
                "browserRequirements": "Requires JavaScript",
                "softwareVersion": __version__,
                "isAccessibleForFree": True,
                "license": "https://opensource.org/licenses/MIT",
                "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "BRL",
                },
                "isPartOf": {
                    "@type": "WebSite",
                    "@id": f"{SITE_BASE_URL}/#website",
                    "name": "mei-br",
                    "url": f"{SITE_BASE_URL}/",
                },
            },
            {
                "@type": "BreadcrumbList",
                "@id": f"{canonical_url}#breadcrumb",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": 1,
                        "name": "Início",
                        "item": f"{SITE_BASE_URL}/",
                    },
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": spec.category,
                        "item": f"{SITE_BASE_URL}/#{spec.slug}",
                    },
                    {
                        "@type": "ListItem",
                        "position": 3,
                        "name": spec.short_name,
                        "item": canonical_url,
                    },
                ],
            },
            {
                "@type": "FAQPage",
                "@id": f"{canonical_url}#faq",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": question,
                        "acceptedAnswer": {"@type": "Answer", "text": answer},
                    }
                    for question, answer in spec.faqs
                ],
            },
        ],
    }
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def _replace_meta_tag(html_text: str, attr: str, key: str, value: str) -> str:
    safe_val = html.escape(value, quote=True)
    pattern = rf'<meta\s+{re.escape(attr)}="{re.escape(key)}"\s+content="[^"]*"\s*/>'
    replacement = f'<meta {attr}="{key}" content="{safe_val}" />'
    return re.sub(pattern, replacement, html_text, count=1)


def _render_route_seo_guide(spec: ToolPageSpec) -> str:
    """Monta seção estática única de guia normativo, FAQs e ferramentas relacionadas."""
    safe_short = html.escape(spec.short_name)
    faq_blocks = "\n".join(
        [
            '          <details class="faq-item">\n'
            f"            <summary>{html.escape(question)}</summary>\n"
            f"            <p>{html.escape(answer)}</p>\n"
            "          </details>"
            for question, answer in spec.faqs
        ]
    )
    related_cards: list[str] = []
    for rel_slug in spec.related_slugs:
        rel_spec = SPEC_BY_SLUG[rel_slug]
        related_cards.append(
            f'          <a class="related-tool-card" href="../{rel_spec.slug}/">\n'
            f"            <strong>{html.escape(rel_spec.short_name)}</strong>\n"
            f"            <span>{html.escape(rel_spec.description)}</span>\n"
            "          </a>"
        )
    related_html = "\n".join(related_cards)
    return (
        '\n      <section id="route-seo-guide" class="card route-seo-guide no-print" '
        'aria-labelledby="route-seo-guide-title">\n'
        f'        <h2 id="route-seo-guide-title">Guia rápido e dúvidas frequentes — '
        f"{safe_short}</h2>\n"
        f'        <p class="seo-guide-intro">{html.escape(spec.seo_intro)}</p>\n'
        '        <p class="seo-guide-legal"><strong>Base normativa:</strong> '
        f"{html.escape(spec.legal_summary)}</p>\n"
        '        <div class="faq-list">\n'
        f"{faq_blocks}\n"
        "        </div>\n"
        "        <h3>Ferramentas relacionadas</h3>\n"
        '        <div class="related-tools-grid">\n'
        f"{related_html}\n"
        "        </div>\n"
        "      </section>"
    )


def _rewrite_for_subroute(index_html: str, spec: ToolPageSpec) -> str:
    canonical_url = f"{SITE_BASE_URL}/{spec.slug}/"
    og_image_url = f"{SITE_BASE_URL}/og/{spec.slug}.png"
    og_alt = f"{spec.short_name} — {spec.description}"
    safe_title = html.escape(spec.title)
    safe_desc = html.escape(spec.description, quote=True)
    safe_short = html.escape(spec.short_name)

    out = re.sub(
        r"<title>.*?</title>",
        lambda _: f"<title>{safe_title}</title>",
        index_html,
        count=1,
        flags=re.DOTALL,
    )
    out = _replace_meta_tag(out, "name", "description", spec.description)
    out = re.sub(
        r'<link\s+rel="canonical"\s+href="[^"]*"\s*/>',
        f'<link rel="canonical" href="{canonical_url}" />',
        out,
        count=1,
    )

    for prop, val in (
        ("og:title", spec.title),
        ("og:description", spec.description),
        ("og:url", canonical_url),
        ("og:image", og_image_url),
        ("og:image:alt", og_alt),
    ):
        out = _replace_meta_tag(out, "property", prop, val)

    for name_key, val in (
        ("twitter:title", spec.title),
        ("twitter:description", spec.description),
        ("twitter:image", og_image_url),
        ("twitter:image:alt", og_alt),
    ):
        out = _replace_meta_tag(out, "name", name_key, val)

    json_ld = build_subroute_json_ld(spec)
    out = re.sub(
        r'<script id="structured-data" type="application/ld\+json">.*?</script>',
        lambda _: f'<script id="structured-data" type="application/ld+json">{json_ld}</script>',
        out,
        count=1,
        flags=re.DOTALL,
    )

    # Dedicated subroute header H1 & back link to Main Menu
    brand_replacement = (
        '<a class="brand-back-link" href="../">'
        "← mei-br · Menu principal (28 ferramentas)</a>\n"
        '            <h1 id="subroute-heading" class="brand-title brand-title-subroute">'
        f"{safe_short}</h1>\n"
        f'            <p class="brand-sub">{safe_desc}</p>'
    )
    out, brand_replaced = re.subn(
        r'<a\b[^>]*\bid="btn-brand-home"[^>]*>.*?</a>',
        lambda _: brand_replacement,
        out,
        count=1,
        flags=re.DOTALL,
    )
    if brand_replaced != 1:
        raise ValueError(f"Cabeçalho #btn-brand-home não localizado para {spec.slug!r}")

    # Activate sticky tool bar with breadcrumb + back-to-hub button + quick switcher
    if '<div id="active-calc-bar" class="active-calc-bar no-print" hidden>' not in out:
        raise ValueError("Elemento #active-calc-bar não localizado em web/index.html")
    out = out.replace(
        '<div id="active-calc-bar" class="active-calc-bar no-print" hidden>',
        '<div id="active-calc-bar" class="active-calc-bar no-print">',
        1,
    )
    out = out.replace(
        '<span id="active-calc-breadcrumb" class="active-calc-breadcrumb"></span>',
        (
            '<span id="active-calc-breadcrumb" class="active-calc-breadcrumb">'
            f"{html.escape(spec.category)} &rsaquo; {safe_short}</span>"
        ),
        1,
    )
    out = out.replace(
        f'<option value="{spec.tool_id}">',
        f'<option value="{spec.tool_id}" selected>',
        1,
    )

    # Remove Hub view (including Raio-X hero H2 and 26-card menu) and inactive panels from subroutes
    prune_ids = (
        "hub-view",
        *(f"form-panel-{other.tool_id}" for other in TOOL_SPECS if other.tool_id != spec.tool_id),
    )
    out = remove_elements_by_id(out, prune_ids)

    # Reveal workspace and keep only this tool's form panel
    if '<div id="workspace-view" class="workspace" hidden>' not in out:
        raise ValueError("Elemento #workspace-view não localizado em web/index.html")
    out = out.replace(
        '<div id="workspace-view" class="workspace" hidden>',
        '<div id="workspace-view" class="workspace">',
        1,
    )

    target_panel_open = (
        f'<div id="form-panel-{spec.tool_id}" class="tool-form" '
        f'hidden role="region" aria-labelledby="tab-{spec.tool_id}"'
    )
    if target_panel_open not in out:
        raise ValueError(f"Painel alvo não localizado para {spec.tool_id!r}")
    out = out.replace(
        target_panel_open,
        (
            f'<div id="form-panel-{spec.tool_id}" class="tool-form" '
            'role="region" aria-labelledby="subroute-heading"'
        ),
        1,
    )

    static_preview = (
        '<div id="results-root">\n'
        '            <div class="static-tool-preview">\n'
        f"              <h3>{safe_short}</h3>\n"
        f"              <p>{safe_desc}</p>\n"
        f"              <p><strong>Base legal:</strong> {html.escape(spec.legal_summary)}</p>\n"
        '              <p class="hint">Calculando resultado inicial offline no navegador…</p>\n'
        "            </div>\n"
        "          </div>"
    )
    out, res_replaced = re.subn(
        r'<div id="results-root">.*?</div>',
        lambda _: static_preview,
        out,
        count=1,
        flags=re.DOTALL,
    )
    if res_replaced != 1:
        raise ValueError(f"#results-root não localizado para {spec.slug!r}")

    workspace_marker = "</div><!-- /workspace-view -->"
    if workspace_marker not in out:
        raise ValueError("Marcador /workspace-view não localizado em web/index.html")
    out = out.replace(workspace_marker, workspace_marker + _render_route_seo_guide(spec), 1)

    # Rewrite relative "./..." asset paths & directory links to "../"
    out = out.replace('href="./"', 'href="../"')
    out = out.replace('src="./', 'src="../')
    out = out.replace('href="./', 'href="../')
    out = out.replace('href="llms.txt"', 'href="../llms.txt"')
    out = out.replace(
        "<body>", f'<body class="is-tool-mode" data-initial-tool="{spec.tool_id}">', 1
    )
    balance_issues = check_balanced_tags(out)
    if balance_issues:
        raise ValueError(
            f"HTML desbalanceado na subrota {spec.slug!r}: {'; '.join(balance_issues)}"
        )
    return out


def build_og_specs() -> tuple[OgCardSpec, ...]:
    """Monta a lista completa de cartões Open Graph (Home + 28 ferramentas)."""
    cards: list[OgCardSpec] = [HOME_OG_SPEC]
    for spec in TOOL_SPECS:
        cards.append(
            OgCardSpec(
                slug=spec.slug,
                headline=spec.short_name,
                description=spec.description,
                badge=spec.badge,
                group=spec.group,
                path_label=f"vstiago.github.io/mei-br/{spec.slug}/",
                highlights=spec.og_highlights,
                stat_eyebrow=spec.og_stat_eyebrow,
                stat_value=spec.og_stat_value,
                stat_caption=spec.og_stat_caption,
                stat_subnote=spec.og_stat_subnote,
            )
        )
    return tuple(cards)


def build_site(output_dir: Path) -> None:
    """Copia `web/` para `output_dir`, gera `<slug>/index.html` e cartões `og/*.png`."""
    if output_dir.exists():
        shutil.rmtree(output_dir)
    shutil.copytree(WEB_DIR, output_dir)
    base_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    (output_dir / "index.html").write_text(minify_html(base_html), encoding="utf-8")
    if (output_dir / "404.html").is_file():
        (output_dir / "404.html").write_text(
            minify_html((output_dir / "404.html").read_text(encoding="utf-8")),
            encoding="utf-8",
        )
    css_paths = [output_dir / "styles.css", *(output_dir / "vendor" / "ecobr").glob("*.css")]
    for css_path in css_paths:
        if css_path.is_file():
            css_path.write_text(
                minify_css(css_path.read_text(encoding="utf-8")),
                encoding="utf-8",
            )
    for spec in TOOL_SPECS:
        subdir = output_dir / spec.slug
        subdir.mkdir(parents=True, exist_ok=True)
        (subdir / "index.html").write_text(
            minify_html(_rewrite_for_subroute(base_html, spec)),
            encoding="utf-8",
        )
    if not (output_dir / "favicon.ico").is_file():
        generate_favicon_ico(output_dir / "favicon.ico")
    generate_og_images(output_dir / "og", build_og_specs())


STAGED_WEB_DATA_FILES: tuple[str, ...] = ("anexo_xi.json", "cnae_sectors.json")


def stage_web_data(*, check: bool = False) -> list[Path]:
    """Copia (ou valida) os 2 JSONs canônicos de ``src/mei_br/data/`` para ``web/data/``."""
    src_dir = ROOT_DIR / "src" / "mei_br" / "data"
    dest_dir = WEB_DIR / "data"
    mappings = [DataStageMapping(src_dir / name, dest_dir / name) for name in STAGED_WEB_DATA_FILES]
    return stage_data_files(mappings, check=check)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Gera páginas estáticas por ferramenta, OG cards e verifica sitemap."
    )
    parser.add_argument(
        "--stage-data-only",
        action="store_true",
        help="Apenas copia anexo_xi.json e cnae_sectors.json de src/mei_br/data/ para web/data/.",
    )
    parser.add_argument("--update-sitemap", action="store_true", help="Grava web/sitemap.xml.")
    parser.add_argument("--check-sitemap", action="store_true", help="Verifica web/sitemap.xml.")
    parser.add_argument(
        "--output-dir", type=Path, default=None, help="Diretório de saída estática."
    )
    args = parser.parse_args()

    if args.stage_data_only:
        staged = stage_web_data()
        print(f"OK: {len(staged)} arquivo(s) staged em web/data/.")
        return 0

    expected_sitemap = render_sitemap_xml()
    sitemap_path = WEB_DIR / "sitemap.xml"

    if args.update_sitemap:
        sitemap_path.write_text(expected_sitemap, encoding="utf-8")
        print(f"OK: atualizado {sitemap_path} ({len(TOOL_SPECS)} rotas).")

    if args.check_sitemap:
        if (
            not sitemap_path.is_file()
            or sitemap_path.read_text(encoding="utf-8") != expected_sitemap
        ):
            print(
                "ERRO: web/sitemap.xml desatualizado. "
                "Execute: uv run python scripts/build_web_pages.py --update-sitemap",
                file=sys.stderr,
            )
            return 1
        print(f"OK: web/sitemap.xml válido ({len(TOOL_SPECS)} rotas).")

    if args.output_dir is not None:
        stage_web_data()
        build_site(args.output_dir)
        print(
            f"OK: bundle estático gerado em {args.output_dir} com {len(TOOL_SPECS)} subrotas "
            f"e {len(TOOL_SPECS) + 1} OG cards."
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
