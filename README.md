# mei-br

<!-- mcp-name: io.github.vstiago/mei-br -->

Motor determinístico, **100% offline**, **zero-PII** (sem CPF, CNPJ, NIS ou nome), com **paridade exata em centavos (`Decimal` Python ↔ `BigInt` JavaScript)** para regras operacionais e tributárias do Microempreendedor Individual (**MEI**) e transição para Microempresa (**ME**) no Brasil — atualizado com a **LC nº 238/2026**, **Resolução CGSN nº 198/2026**, **Portaria Conjunta RFB/PGFN nº 740/2026** e **Resoluções CGSN nº 190/195/196/2026**.

> **Web App gratuito & offline:** [vstiago.github.io/mei-br](https://vstiago.github.io/mei-br/) · **Ecossistema Aberto BR:** [Portal Central](https://vstiago.github.io/) · [Hub Dev / MCP](https://vstiago.github.io/dev/)

## 28 Ferramentas Integradas (`v0.13.0`)

1. **Buscador de Ocupações & CNAE MEI (Anexo XI Completo):** 471 ocupações oficiais (467 Tabela A + 4 Tabela B Caminhoneiro) + ocupações vedadas comuns, com cálculo exato de DAS, alerta do **art. 18-B da LC nº 123/2006 (20% INSS patronal)** e atenção a alvará (`/cnae-mei/`).
2. **Termômetro de Desenquadramento & MEI → ME:** Teto proporcional, tolerância de 20% e **DAS do excesso** (Manual DASN-SIMEI), trava de **80% de compras** (Res. CGSN 140 art. 105, III), transição **art. 144-G (Res. CGSN 198/2026)** e comparativo líquido MEI × ME (`/desenquadramento/`).
3. **Perdão de Dívidas MEI (LC 238/2026 art. 5º) & Anti-Golpe:** Elegibilidade até 13/10/2026, pendências de PGMEI (`Apurado = Não`) e DASN-SIMEI, calendário dos **6 meses obrigatórios em dia (01/2027–06/2027)** com `.ics` e detector de golpes (`/perdao-dividas/`).
4. **Custo Real de 1 ou 2 Funcionários (LC 238/2026 art. 18-C):** Teto de 1 empregado em 2026 e até 2 em 2027, validação salarial (1 SM ou piso), 3% INSS + 8% FGTS, provisões de 13º, 1/3 de férias e 40% FGTS (`/funcionario-mei/`).
5. **Formação de Preço, Margem & Nota Fiscal (NFS-e / NF-e / CGSN 190/195/196):** Preço sugerido exato, ponto de equilíbrio, roteador de emissão fiscal 2026 vs. 2027+ (**LC 123 art. 26 § 6º II / LC 214/2025; Res. CGSN nº 140/2018 arts. 106 e 106-C**) com **carteira mista (`misto_pf_pj`)**, **precedência quando PF solicita nota individual**, **anti-duplicidade**, **nota consolidada mensal até o último dia do próprio mês**, **DASN-SIMEI ano-base 2027 entregue em 2028+**, alerta de trânsito físico, multa MAED e ressalva de manuais/NTs operacionais pendentes (`/preco-nota-fiscal/`).
6. **Vender para o Governo (Compras Públicas) & Radar PNCP v2:** Rota **Contrata+Brasil**, novo teto **MEI-exclusivo 2027 (LC 123 art. 48, IV)**, novo teto **ME/EPP-exclusivo (art. 48, I → art. 75, I Lei 14.133)**, impacto no teto anual, **art. 18-B (+20% comparativo)**, segregação CGSN 196/2026, checklist SICAF e **Radar de Editais Abertos do PNCP v2 com match automático por CNAE/setor (10 grupos + ligação direta Ferramenta 1) e pré-preenchimento de margem & preço em 1 clique** (shards por UF a cada 6h + Feed RSS 2.0) (`/vender-governo/`).
7. **MEI no IRPF (Lucro Isento 8%/16%/32% vs. Tributável + Lei 15.270/2025):** Apura parcela isenta vs. tributável do lucro no CPF, checa obrigatoriedade da DIRPF (IN RFB nº 2.312/2026), aplica a faixa de isenção de R\$ 5 mil/mês (Lei 15.270) e ponto de equilíbrio da contabilidade formal (`/mei-irpf/`).
8. **Otimizador Fator R & Pró-Labore para ME (Anexo V → Anexo III):** Calcula o pró-labore mínimo exato para atingir Fator R >= 28%, identifica gap na folha 12m e compara carga total mensal/anual (`/fator-r/`).
9. **Previdência do MEI, Carências & Complementação GPS 1910:** Verifica qualidade de segurado (12/24m), matriz de benefícios (Salário-Maternidade 1 mês pela IN PRES/INSS nº 188/2025), aposentadoria EC 103 e custo/anti-mito da GPS 1910 (`/previdencia-mei/`).
10. **Reforma Tributária ME (IBS/CBS Dentro do DAS vs. Regime Híbrido):** Compara Simples Unificado vs. apuração por fora (LC 214/2025 e Res. CGSN 190/2026) em 2027–2028 e 2033+, calculando crédito de insumos, crédito extra ao cliente B2B, saldo competitivo e janelas semestrais (`/reforma-tributaria-me/`).
11. **Exportação de Serviços MEI & ME (USD/EUR/GBP & IOF 0%):** Segregação PGDAS-D zerando ISS, PIS, COFINS e IBS/CBS (LC 116/2003, LC 123 art. 18 § 14, LC 214 art. 79), IOF 0% (Decreto 6.306 art. 15-B I), spread/tarifa cambial e verificação de vedação Anexo XI (`/exportacao-servicos/`).
12. **Conflitos do MEI (CLT, INSS, Seguro-Desemprego & Bolsa Família):** Soma salário CLT + MEI contra teto INSS (Portaria MPS/MF nº 13/2026), checa suspensão do Seguro-Desemprego com recurso administrativo (120 dias), Bolsa Família (R\$ 218 vs. Regra de Proteção R\$ 706), vínculo BPC/servidor/sócio (`/conflitos-mei/`).
13. **Crédito Oficial MEI/ME (ProCred 360 vs. Pronampe vs. Mercado):** Compara ProCred 360 (Lei 14.995/2024; teto 30% ou 50% liderança feminina) vs. Pronampe (Lei 13.999/2020) vs. capital de giro comum com amortização Price/SAC, carência, IOF, CET e checklist seguro no Portal e-CAC (`/credito-mei/`).
14. **Livro-Caixa Interativo v2 Zero-PII, `.ofx`/`.csv` & Excel (`.xlsx`) (`/livro-caixa/`):** Grade inteligente de 12 meses adaptada ao Enquadramento MEI (com modo simplificado, atalhos e repetição `↓`), **fechamento mensal NF PF 2027** (estratégia salva em `#s=`, rótulos `Com NF indiv.` × `PF s/ NF indiv.`, regra anti-duplicidade, bloco `.xlsx` a partir da linha 15 preservando linhas 1–13 do Espelho DASN-SIMEI e alertas de trânsito/manuais pendentes), **importação 100% client-side de extratos bancários `.ofx` (SGML/XML) e `.csv` (Nubank, Inter, Itaú, BB, Cora e genérico) com expurgo imediato de PII em memória e classificador efêmero mod-11 PF/PJ (com revisão manual em 1 clique)**, exportação/importação **`.xlsx`**, `.csv`/TSV/`Ctrl+V`, backup `.json` e integração com Ferramentas 2 e 7.
15. **Guia Oficial `.gov.br` Anti-Golpe (Abrir, Alterar, Migrar ou Baixar):** Passos gratuitos 100% `.gov.br`, detecção de cobranças abusivas de terceiros, prazos da DASN Especial de Extinção e retenção documental de 5 anos (`/guia-mei/`).
16. **Auditoria & Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido):** Apura quanto você paga a mais no DAS ao não segregar receitas monofásicas, com ST ou ISS retido, e estima a recuperação retroativa de até 60 meses (CTN art. 168) (`/segregacao-pgdas/`).
17. **Comparador Simples Nacional (Anexo IV) vs. Lucro Presumido:** Compara Anexos I–V (incluindo Anexo IV com CPP 20% + RAT fora do DAS) contra Lucro Presumido com ponto de equilíbrio da folha e janela de opção de janeiro (`/simples-vs-presumido/`).
18. **Nanoempreendedor (LC 214/2025) vs. MEI vs. ME (Virada 2027):** Compara enquadramento como Nanoempreendedor no CPF (isenção de IBS/CBS e regra dos 25% para motoristas/entregadores de app), MEI e ME (Simples) considerando INSS, IRPF Lei 15.270/2025 e exigência B2B de CNPJ (`/nanoempreendedor-mei-me/`).
19. **Planejador de Retirada de Sócios ME (Pró-Labore × Lucros, Trava R$ 50k & EI/SLU/LTDA):** Otimiza pró-labore mínimo e lucro isento com ou sem DRE/Balanço, evita a trava de 10% de IRRF acima de R\$ 50 mil/mês por PJ (Lei 15.270/2025) e compara EI, SLU e LTDA (`/retirada-socios-me/`).
20. **Parcelamento de Dívidas MEI/ME (PGFN vs. Ordinário 60x) & Risco de Exclusão:** Calcula DAS em atraso (multa diária até 20% + Selic + encargo legal PGFN de 20%), compara Parcelamento Ordinário 60x vs. Transação PGFN (Pequeno Valor 60 SM até 50% desc. e CAPAG até 120x/70% encargos) e estima o salto tributário em caso de exclusão do Simples (`/parcelamento-dividas/`).
21. **Unit Economics por Canal (Pix, Maquininha, iFood, Shopee, ML & Amazon) + DIFAL ICMS:** Apura comissão, taxa fixa, frete subsidiado, cupom, antecipação, DIFAL interestadual (EC 87/2015 + FECP) e alerta da trava de 80% de compras do MEI (`/margem-canais-difal/`).
22. **Rescisão (TRCT), Férias, 13º & Custo de Equipe MEI/ME:** Simula TRCT completo (sem justa causa, pedido, acordo art. 484-A e experiência), picos mensais de caixa (férias + 13º nov/dez), reserva anti-sufoco e destrave do Fator R ou CPP Anexo IV (`/rescisao-equipe-mei-me/`).
23. **Calendário Fiscal & Trabalhista Personalizado (.ics):** Gera agenda anual zero-PII RFC 5545 com DAS, DASN-SIMEI (**ano-base 2027 entregue em 2028+ como DF-e PF**), DEFIS, checklists DET e NFS-e Padrão Nacional 2027 (4 itens enriquecidos), **12 lembretes mensais da NF consolidada PF no próprio mês da operação (`dia 1–28`, padrão 26; prazo legal: último dia do próprio mês)**, janelas IBS/CBS, FGTS Digital e perdão LC 238/2026 (`/calendario-obrigacoes/`).
24. **Simulador de Capital de Giro (Ciclo Financeiro) & Split Payment (LC 214/2025):** Calcula PME/PMR/PMP, NCG clássica vs. impacto de liquidez da retenção automática de IBS/CBS em Pix/cartões/boletos, projeção de 3 meses e alerta ProCred 360/Pronampe (`/capital-de-giro-split/`).
25. **Validador Offline de XML (NFS-e Padrão Nacional & NF-e 2027):** Sanitiza XMLs localmente em memória (descartando CNPJ/CPF, nomes, endereços, chaves e texto livre sem enviar nenhum byte) e audita **CRT = 4 (MEI)**, **CSOSN × CFOP**, **cTribNac/NBS**, **ISS retido vedado ao MEI**, **bitributação de monofásicos/ICMS-ST (com atalho para Ferramenta 16)** e presença do bloco **IBS/CBS (2026–2027)** (`/validador-xml/`).
26. **Raio-X Completo MEI/ME em 1 Tela (Top 3 Riscos + Top 3 Economias + Dossiê A4):** Orquestra até 14 calculadoras determinísticas a partir de 1 perfil anônimo em 3 passos (Zero-PII), entrega score de saúde fiscal `0..100`, **Top 3 Riscos Urgentes**, **Top 3 Economias Imediatas em R$**, **alerta informativo NF PF 2027+ sem penalizar o score** (com deep-link `#s=` para a Ferramenta 5 em `pessoa_fisica` / `misto_pf_pj` e ressalva de manuais/NTs pendentes), deep-links pré-preenchidos `#s=` para cada ferramenta e minuta pronta para o contador (`/raio-x/`).
27. **Importação de Produtos (RTS/Importa Fácil, DUIMP, NCM Offline & 5 Regimes):** Catálogo offline com 50 NCMs comerciais (imunidade de livros, adicional 1% COFINS, ANATEL/INMETRO/ANVISA/MAPA), Importa Fácil até US\$ 3.000 CIF sem Radar vs. DUIMP formal (II, IPI, PIS/COFINS, CBS/IBS 2027+, AFRMM 8% + TUM R\$ 20, Taxa Siscomex escalonada, ICMS por dentro), Radar Siscomex gratuito, trava MEI 80% e comparativo completo entre MEI, Simples Unificado, Simples Híbrido, Lucro Presumido e Lucro Real com atalho 1 clique para DIFAL 4% (`/importacao-produtos/`).
28. **Exportação de Produtos (Exporta Fácil, DU-E, Imunidades & 5 Regimes):** Exporta Fácil / Remessa Expressa até US\$ 50.000 FOB sem Radar vs. DU-E formal sem limite de valor (IN RFB nº 1.984/2020 art. 17), imunidades constitucionais (ICMS/IPI/PIS/COFINS), IOF de câmbio 0%, segregação PGDAS-D (Anexo I e Anexo II com repartição de IPI), teto adicional de R\$ 4,8 milhões do Simples vs. teto global MEI, estimativas separadas de Reintegra e Drawback, e comparativo completo nos 5 regimes (`exportar-produtos`, `POST /api/v1/exportacao-produtos`, `simular_exportacao_produtos`) (`/exportacao-produtos/`).

## Recursos do Hub & Dossiês (`v0.13.0`)

- **Hub em 5 Áreas Temáticas, Busca, Triagem Guiada & Barra de Retorno:** Menu principal agrupado em 5 áreas (*Abertura, CNAE & Rotina MEI*, *Preços, Notas, Canais & Governo*, *Equipe, IRPF, Dívidas & Conflitos*, *Diagnóstico & Transição MEI → ME* e *Estratégia Tributária & Caixa ME*), busca instantânea, filtros por área, triagem em 2 cliques, barra fixa `← Menu principal (28)` com seletor rápido e rotas estáticas SEO/FAQ (`/<slug>/`) preservando deep-links `#s=`.
- **Texto Pronto para Contador / Protocolo (Zero-PII):** Minutas técnicas copiáveis com placeholders (`[NOME DO TITULAR]`, `[CNPJ DO MEI]`) direcionadas a contador, PGMEI/PGFN, Meu INSS, MTE, CRAS ou bancos.
- **Comparador Lado a Lado (`Cenário A vs. B`) + Links Complementares:** Fixação em memória de sessão (com deltas em R$ e % imprimíveis no Dossiê A4) e links contextuais seguros para os portais irmãos [`direitos-br`](https://vstiago.github.io/direitos-br/) e [`estudante-br`](https://vstiago.github.io/estudante-br/).

## Servidor MCP v2 (`uvx`)

O `mei-br` expõe **28 ferramentas MCP somente-leitura e zero-PII**, **4 MCP Prompts guiados** e **5 MCP Resources** via transporte `stdio`. Você pode executar via `uvx mei-br serve` (ou diretamente via entrypoint `uvx --from mei-br mei-br-mcp`):

- **28 MCP Tools (Read-Only):** 27 motores determinísticos 100% locais (`diagnostico_completo_mei_me`, `simular_importacao_produtos`, `simular_exportacao_produtos` + calculadoras 1–24) e `buscar_editais_pncp` (consulta somente-leitura aos shards públicos por UF com fallback gracioso offline e ranking CNAE).
- **4 MCP Prompts Guiados:** `diagnostico-completo-mei`, `planejar-migracao-mei-para-me`, `checklist-virada-2027` (cobrindo `simular_preco_e_nf_mei` e `estrategia_nf_pf_2027` no calendário `.ics`, com ressalva de manuais/NTs pendentes) e `avaliar-edital-pncp` (todos validando estritamente zero-PII).
- **5 MCP Resources:** `mei-br://params/{version}`, `mei-br://anexo-xi` (471 ocupações + vedações), `mei-br://ncm-comex` (50 NCMs comerciais offline), `mei-br://pncp-radar/index` e `mei-br://pncp-radar/{uf}`.

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "mei-br": {
      "command": "uvx",
      "args": ["mei-br", "serve"]
    }
  }
}
```

### Cursor (`.cursor/mcp.json` ou `~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "mei-br": {
      "command": "uvx",
      "args": ["mei-br", "serve"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add mei-br -- uvx mei-br serve
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "mei-br": {
      "type": "stdio",
      "command": "uvx",
      "args": ["mei-br", "serve"]
    }
  }
}
```

## Uso Rápido (CLI & Desenvolvimento Local)

```bash
uv sync
uv run mei-br params --list
uv run mei-br demo --date 2027-01-15
uv run mei-br raio-x --enquadramento mei_geral --faturamento-12m 95000 --cnae eletricista --date 2027-01-15 --json
uv run mei-br conflitos --clt --salario-clt 7500 --seguro-desemprego --date 2027-01-15
uv run mei-br credito --porte mei --faturamento 80000 --valor 40000 --lideranca-feminina --date 2027-01-15
uv run mei-br guia --operacao baixar_mei --dividas --cobranca-taxa --valor-taxa 380 --date 2027-01-15
uv run mei-br canais --porte mei --preco 100 --custo-nf 50 --uf-origem SP --uf-destino BA --json
uv run mei-br rescisao --regime me_anexo_1_2_3_5 --salario 2200 --tipo acordo_484a --date 2027-01-15
uv run mei-br calendario --porte mei_geral --ano 2027 --perdao-lc238 --date 2027-01-15
uv run mei-br capital-giro --regime me_simples_hibrido --fase pleno_2033 --faturamento 40000 --json
uv run mei-br validar-xml --tipo nfe --regime me_simples_unificado --crt 1 --cfop 5405 --csosn 102 --ncm 22021000 --valor 5000 --json
uv run mei-br-mcp
uv run --extra http mei-br-http        # ou: uvx --from "mei-br[http]" mei-br-http
```

### Servidor HTTP / Web UI (`mei-br-http`)

Para subir a API REST zero-PII, o endpoint MCP Streamable HTTP (`/mcp`) e os estáticos da Web UI via `mei-br-http` ou `uvicorn mei_br.http_app:app`, instale com o extra opcional `pip install "mei-br[http]"` (`starlette` e `uvicorn`):

- `HOST` / `PORT` (padrão `127.0.0.1:8080`): endereço e porta de bind do servidor.
- `MEI_BR_WEB_DIR`: caminho absoluto opcional para servir uma cópia customizada da pasta `web/`. Quando omitido em instalações via `pip`/`uvx` sem a pasta local `web/`, o servidor serve apenas API REST, `/docs` e `/mcp` normalmente.
- `MEI_BR_ALLOWED_HOSTS`: lista CSV opcional de hosts permitidos para proteção anti-DNS-rebinding (em `localhost`/`127.0.0.1`, a porta local já é liberada automaticamente).
- `MEI_BR_FORWARDED_ALLOW_IPS` / `MEI_BR_CORS_ORIGINS`: ajustes opcionais para reverse proxy e CORS.

## Ecossistema Aberto BR

Faça parte do [**Ecossistema Aberto BR**](https://vstiago.github.io/) ([Hub Dev / MCP](https://vstiago.github.io/dev/)) — suíte brasileira de ferramentas cívicas determinísticas, offline e zero-PII:

- [**vstiago/direitos-br**](https://github.com/vstiago/direitos-br) ([Web App](https://vstiago.github.io/direitos-br/)) — Direitos sociais federais, CPF, CLT × PJ, benefícios e cálculos trabalhistas.
- [**vstiago/mei-br**](https://github.com/vstiago/mei-br) ([Web App](https://vstiago.github.io/mei-br/)) — Regras operacionais, tributárias, previdenciárias e compras públicas para MEI e transição para ME.
- [**vstiago/estudante-br**](https://github.com/vstiago/estudante-br) ([Web App](https://vstiago.github.io/estudante-br/)) — Plataforma offline zero-PII para estudantes brasileiros: SISU 2027 Multi-ENEM, Cotas, FIES, PNAES, Estágio e Jovem Aprendiz.
- [**vstiago/saude-br**](https://github.com/vstiago/saude-br) ([Web App](https://vstiago.github.io/saude-br/)) — Hub offline zero-PII (`v0.9.0`, 32 módulos PWA em 5 categorias, 30 tools MCP, estritamente não médico) para acesso ao SUS, ANVISA/CMED, Farmácia Popular, receitas/controlados, TFD, OPM/SIGTAP, CONITEC/PCDT, importação PF, planos ANS (Rol TUSS/DUT e operadoras), PNI 2026 e direitos do paciente.
- [**vstiago/campo-br**](https://github.com/vstiago/campo-br) ([Web App](https://vstiago.github.io/campo-br/)) — Hub offline zero-PII para produtores rurais: Raio-X, ZARC 2026/27, FUNRURAL, Reforma Tributária no campo, Plano Safra/PROAGRO, ITR/VTN, IRPF/LCDPR, Segurado Especial, Trabalho Rural e PNAE/PAA.
- [**vstiago/atlas-risco-br**](https://github.com/vstiago/atlas-risco-br) ([Web App](https://vstiago.github.io/atlas-risco-br/)) — Motor aberto local-first de risco climático e de desastres no Brasil (GeoParquet / DuckDB / MCP v2).
