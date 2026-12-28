import { esc, money, renderAlertsAndFooter, safeHttpsUrl } from "./dom.js";

export function inferCategoryFromCnaeItem(item) {
  if (item.tabela === "tabela_b") {
    if (item.icms && item.iss) return "caminhoneiro_ambos";
    return item.icms ? "caminhoneiro_icms" : "caminhoneiro_iss";
  }
  if (item.icms && item.iss) return "comercio_e_servicos";
  if (item.icms) return "comercio_industria";
  if (item.iss) return "servicos";
  return "sem_icms_iss";
}

export function renderCnaeResults(res) {
  const vedadasHtml = res.vedadas_relacionadas.length
    ? res.vedadas_relacionadas
        .map(
          (v) => `<div class="alert-box red">
            <strong>Atividade vedada ao MEI: ${esc(v.termo)}</strong><br/>
            <span>${esc(v.motivo_vedacao)}</span><br/>
            <em>Alternativa legal: ${esc(v.alternativa_legal)}</em>
          </div>`,
        )
        .join("")
    : "";

  const itemsHtml = res.resultados
    .map((item, idx) => {
      const cat = inferCategoryFromCnaeItem(item);
      return `<div class="cnae-item">
        <div class="cnae-item-head">
          <strong>${esc(item.ocupacao)}</strong>
          <span class="cnae-code">CNAE ${esc(item.cnae)}</span>
        </div>
        <div style="font-size:0.83rem;color:var(--ink-secondary);margin:0.2rem 0 0.45rem;">
          ${esc(item.descricao_cnae)}
        </div>
        <div class="badges-row">
          <span class="badge ${item.tabela === "tabela_b" ? "badge-amber" : "badge-green"}">
            ${item.tabela === "tabela_b" ? "Tabela B (Caminhoneiro)" : "Tabela A (MEI Geral)"}
          </span>
          <span class="badge">DAS: ${money(item.das_mensal_estimado)}/mês</span>
          <span class="badge">Teto: ${money(item.teto_anual_aplicavel)}/ano</span>
          <span class="badge">ISS: ${item.iss ? "Sim" : "Não"} | ICMS: ${item.icms ? "Sim" : "Não"}</span>
          ${item.art_18b_inss_20 ? '<span class="badge badge-amber">Art. 18-B: 20% INSS Tomador</span>' : ""}
          ${
            item.alvara_atencao === "verificar_vigilancia_bombeiros"
              ? '<span class="badge badge-blue">Verificar Vigilância/Bombeiros</span>'
              : '<span class="badge badge-green">Baixo Risco Provável</span>'
          }
          <button type="button" class="btn btn-sm no-print" data-use-cat="${esc(cat)}" data-index="${idx}">
            Simular no Termômetro →
          </button>
          <button type="button" class="btn btn-sm no-print" data-cnae-pncp="${esc(item.cnae)}">
            Editais PNCP p/ este CNAE →
          </button>
        </div>
      </div>`;
    })
    .join("");

  return `
    <h2 class="card-title">Resultados no Anexo XI Oficial (${res.total_encontrados} encontrados de ${res.total_catalogo_oficial})</h2>
    ${vedadasHtml}
    <div class="cnae-list">${itemsHtml || "<p>Nenhuma ocupação permitida encontrada para essa busca.</p>"}</div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderDesenquadramentoResults(res) {
  const pctNum = Math.min(130, Number(res.percentual_limite_atingido));
  const fillCls = res.status === "desenquadramento_retroativo" ? "red" : res.status === "excesso_ate_20_porcento" ? "amber" : "";
  const compPct = res.percentual_compras_sobre_receita !== null ? Number(res.percentual_compras_sobre_receita) : 0;
  const comp = res.comparativo_mei_vs_me;

  const statusLabel = {
    regular: "Regular dentro do teto",
    excesso_ate_20_porcento: "Excesso até 20% (DAS complementar)",
    desenquadramento_retroativo: "Acima de 120% — Desenquadramento retroativo",
  }[res.status];

  return `
    <h2 class="card-title">Diagnóstico de Faturamento, 80% de Compras &amp; MEI → ME</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Status</span><span class="metric-val">${esc(statusLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Teto proporcional</span><span class="metric-val">${money(res.limite_proporcional_ano)}</span></div>
      <div class="metric-box"><span class="metric-label">Tolerância 20%</span><span class="metric-val">${money(res.limite_tolerancia_20)}</span></div>
      <div class="metric-box"><span class="metric-label">Uso do teto</span><span class="metric-val">${esc(res.percentual_limite_atingido)}%</span></div>
      <div class="metric-box"><span class="metric-label">DAS do excesso</span><span class="metric-val">${money(res.das_excesso_estimado)}</span></div>
      <div class="metric-box"><span class="metric-label">Estouro 100% / 120%</span><span class="metric-val">${res.mes_previsto_estouro_100 ? `Mês ${res.mes_previsto_estouro_100}` : "Não"} / ${res.mes_previsto_estouro_120 ? `Mês ${res.mes_previsto_estouro_120}` : "Não"}</span></div>
    </div>

    <div class="gauge-wrap">
      <div class="gauge-head">
        <span>Termômetro do Teto Anual (100% em ${money(res.limite_proporcional_ano)} | 120% em ${money(res.limite_tolerancia_20)})</span>
        <span>${esc(res.percentual_limite_atingido)}%</span>
      </div>
      <div class="gauge-track"><div class="gauge-fill ${fillCls}" style="width:${Math.min(100, (pctNum / 120) * 100).toFixed(1)}%"></div></div>
    </div>

    <div class="gauge-wrap">
      <div class="gauge-head">
        <span>Regra dos 80% de Compras / Faturamento (art. 105, III)</span>
        <span>${res.percentual_compras_sobre_receita !== null ? `${esc(res.percentual_compras_sobre_receita)}%` : "Sem receita"}</span>
      </div>
      <div class="gauge-track"><div class="gauge-fill ${res.trava_80_compras_violada ? "red" : ""}" style="width:${Math.min(100, compPct).toFixed(1)}%"></div></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Anual: Permanecer MEI vs. Migrar para ME (${esc(comp.anexo_simples_efetivo)} — ${esc(comp.aliquota_efetiva_simples_pct)}%)</h3>
    <table class="data-table">
      <thead><tr><th>Indicador (base ${money(comp.base_faturamento_anual)})</th><th>Como MEI</th><th>Como ME (Simples)</th></tr></thead>
      <tbody>
        <tr><td>DAS / Impostos diretos</td><td class="mono">${money(comp.custo_tributario_total_mei)}</td><td class="mono">${money(comp.das_simples_anual_me)}</td></tr>
        <tr><td>INSS 11% s/ Pró-labore (${money(comp.pro_labore_anual_me)})</td><td class="mono">Incluso no DAS</td><td class="mono">${money(comp.inss_pro_labore_anual_me)}</td></tr>
        <tr><td>Contabilidade anual</td><td class="mono">R$ 0,00</td><td class="mono">${money(comp.contabilidade_anual_me)}</td></tr>
        <tr><td><strong>Lucro Líquido Estimado</strong></td><td class="mono"><strong>${money(comp.lucro_liquido_estimado_mei)}</strong></td><td class="mono"><strong>${money(comp.lucro_liquido_estimado_me)}</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderPerdaoResults(res) {
  const golpeBanner = res.alerta_golpe
    ? `<div class="alert-box ${res.risco_golpe === "golpe_provavel" ? "red" : "amber"}">${esc(res.alerta_golpe)}</div>`
    : "";
  const cronoRows = res.cronograma_6_meses_2027
    .map(
      (c) => `<tr>
        <td>${esc(c.competencia)}</td>
        <td class="mono">${esc(c.data_vencimento)}</td>
        <td>${c.obrigatorio ? '<span class="badge badge-red">Obrigatório em dia</span>' : '<span class="badge">Dispensado (baixado/ME)</span>'}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Análise do Perdão Federal (LC 238/2026 art. 5º)</h2>
    ${golpeBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Elegibilidade</span><span class="metric-val">${res.elegivel_remissao ? "Elegível" : "Inelegível"}</span></div>
      <div class="metric-box"><span class="metric-label">INSS perdoado estimado</span><span class="metric-val">${money(res.valor_estimado_perdoado)}</span></div>
      <div class="metric-box"><span class="metric-label">ICMS/ISS residual</span><span class="metric-val">${money(res.valor_residual_icms_iss_nao_perdoado)}</span></div>
      <div class="metric-box"><span class="metric-label">Fora do perdão</span><span class="metric-val">${money(res.valor_fora_do_perdao)}</span></div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-top:0.5rem;">
      <h3 style="margin:0;font-size:0.96rem;">Cronograma Crítico: 6 DAS de 2027 (art. 5º, § 4º)</h3>
      <button type="button" class="btn btn-sm no-print" id="btn-perdao-ics">Baixar Lembretes 2027 (.ics)</button>
    </div>
    <table class="data-table">
      <thead><tr><th>Competência</th><th>Vencimento Oficial</th><th>Condição</th></tr></thead>
      <tbody>${cronoRows}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderFuncionarioResults(res) {
  return `
    <h2 class="card-title">Custo de Folha e Conformidade (art. 18-C)</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Empregados / Teto</span><span class="metric-val">${res.quantidade_empregados} / ${res.limite_empregados_vigente}</span></div>
      <div class="metric-box"><span class="metric-label">Caixa mensal total</span><span class="metric-val">${money(res.desembolso_mensal_caixa_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Custo real c/ provisões</span><span class="metric-val">${money(res.custo_real_mensal_total)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Custo anual total</span><span class="metric-val">${money(res.custo_real_anual_total)}</span></div>
    </div>
    <table class="data-table">
      <thead><tr><th>Rubrica (por empregado)</th><th>Valor Mensal</th></tr></thead>
      <tbody>
        <tr><td>Salário base (teto legal: ${money(res.teto_salarial_permitido)})</td><td class="mono">${money(res.salario_base_por_empregado)}</td></tr>
        <tr><td>INSS patronal MEI (3%)</td><td class="mono">${money(res.inss_patronal_unitario)}</td></tr>
        <tr><td>FGTS (8%)</td><td class="mono">${money(res.fgts_unitario)}</td></tr>
        <tr><td>Vale-transporte custeado pelo MEI (desconto máx. 6% = ${money(res.vt_desconto_empregado_unitario)})</td><td class="mono">${money(res.vt_custo_empregador_unitario)}</td></tr>
        <tr><td><strong>Desembolso mensal em caixa (1 empregado)</strong></td><td class="mono"><strong>${money(res.desembolso_mensal_caixa_unitario)}</strong></td></tr>
        <tr><td>Provisão mensal 13º + encargos (1/12)</td><td class="mono">${money(res.provisao_13_mensal_unitario)}</td></tr>
        <tr><td>Provisão mensal 1/3 férias + encargos (1/36)</td><td class="mono">${money(res.provisao_terco_ferias_mensal_unitario)}</td></tr>
        <tr><td>Provisão mensal multa 40% FGTS</td><td class="mono">${money(res.provisao_multa_fgts_mensal_unitario)}</td></tr>
        <tr><td><strong>Custo real mensal (1 empregado)</strong></td><td class="mono"><strong>${money(res.custo_real_mensal_unitario)}</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

const MODALIDADE_NF_LABELS = {
  obrigatoria_individual: "Obrigatória individual (PJ / órgão público)",
  obrigatoria_por_solicitacao: "Obrigatória por solicitação do cliente PF (individual)",
  dispensada_pf_2026: "Dispensada para PF (regra 2026)",
  obrigatoria_com_opcoes_simplificadas_2027: "Obrigatória com opções simplificadas (PF 2027+)",
  mista_pj_individual_e_pf_dispensada_2026: "Mista: PJ individual + PF dispensada (2026)",
  mista_pj_individual_e_pf_simplificada_2027: "Mista: PJ individual + PF simplificada (2027+)",
};

const ESTRATEGIA_PF_LABELS = {
  nao_aplicavel: "Não aplicável",
  individual_por_operacao: "Nota individual por operação",
  consolidada_mensal: "Nota consolidada mensal (CGSN 196)",
  dasn_anual: "DASN-SIMEI anual como DF-e (CGSN 195)",
};

export function renderPrecoNfseResults(res) {
  const modalidadeLabel = MODALIDADE_NF_LABELS[res.modalidade_nf] || res.modalidade_nf;
  const estrategiaLabel =
    ESTRATEGIA_PF_LABELS[res.estrategia_pf_recomendada] || res.estrategia_pf_recomendada;
  const showEstrategia =
    res.estrategia_pf_recomendada && res.estrategia_pf_recomendada !== "nao_aplicavel";
  const isPfSolicitada2027 =
    res.modalidade_nf === "obrigatoria_por_solicitacao" ||
    (res.modalidade_nf === "mista_pj_individual_e_pf_simplificada_2027" &&
      res.estrategia_pf_recomendada === "individual_por_operacao");
  const pfTitle = isPfSolicitada2027
    ? "Demais vendas PF em que o cliente NÃO pediu nota individual (não substitui a nota solicitada):"
    : "Opções simplificadas para Pessoa Física (CGSN 195/196):";
  const pfList = res.opcoes_pf_2027.length
    ? `<div class="alert-box blue"><strong>${esc(pfTitle)}</strong><ul>${res.opcoes_pf_2027
        .map((o) => `<li>${esc(o)}</li>`)
        .join("")}</ul></div>`
    : "";

  return `
    <h2 class="card-title">Precificação, Equilíbrio &amp; Emissão Fiscal</h2>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Preço sugerido</span><span class="metric-val">${res.viavel ? money(res.preco_venda_sugerido) : "Inviável"}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro líquido / unidade</span><span class="metric-val">${money(res.lucro_liquido_unitario)}</span></div>
      <div class="metric-box"><span class="metric-label">Ponto de equilíbrio</span><span class="metric-val">${res.ponto_equilibrio_unidades !== null ? `${res.ponto_equilibrio_unidades} un./mês` : "—"}</span></div>
      <div class="metric-box"><span class="metric-label">Receita anual proj.</span><span class="metric-val">${money(res.receita_anual_projetada)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS mensal MEI</span><span class="metric-val">${money(res.das_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">NF obrigatória?</span><span class="metric-val">${res.emissao_nf_obrigatoria ? "Sim" : "Dispensada (PF 2026)"}</span></div>
    </div>
    <p style="font-size:0.86rem;"><strong>Modalidade NF:</strong> ${esc(modalidadeLabel)}${showEstrategia ? ` | <strong>Estratégia PF recomendada:</strong> ${esc(estrategiaLabel)}` : ""}</p>
    <p style="font-size:0.86rem;"><strong>Documento indicado:</strong> ${esc(res.documento_fiscal_indicado)}${safeHttpsUrl(res.portal_emissao_url) ? ` — <a href="${esc(safeHttpsUrl(res.portal_emissao_url))}" target="_blank" rel="noopener">Abrir portal ↗</a>` : ""}</p>
    ${pfList}
    ${
      Number(res.multa_maed_cheia) > 0
        ? `<div class="alert-box amber"><strong>Multa MAED estimada:</strong> ${money(res.multa_maed_cheia)} cheia | <strong>${money(res.multa_maed_espontanea)} à vista (-50%)</strong> até o vencimento (DARF 1506).</div>`
        : ""
    }
    <div class="relatorio-mensal-print">
      <strong>Modelo Local — Relatório Mensal de Receitas Brutas (Res. CGSN 140 art. 106)</strong>
      <div style="font-size:0.78rem;color:var(--ink-muted);margin-bottom:0.4rem;">Preencha após imprimir (CNPJ / Nome / Mês mantidos apenas no papel):</div>
      <table class="data-table">
        <tbody>
          <tr><td>Revenda / Comércio (com NF indiv.): ______________</td><td>PF s/ NF indiv.: ______________</td></tr>
          <tr><td>Indústria (com NF indiv.): ______________</td><td>PF s/ NF indiv.: ______________</td></tr>
          <tr><td>Serviços (com NF indiv.): ______________</td><td>PF s/ NF indiv.: ______________</td></tr>
        </tbody>
      </table>
      <p style="font-size:0.78rem;color:var(--ink-muted);margin:0.35rem 0 0;">Anti-duplicidade: após emitir a nota consolidada mensal das vendas PF, NÃO mova nem some novamente esse valor na coluna &ldquo;com NF indiv.&rdquo;.</p>
      <button type="button" id="btn-preco-open-lc" class="btn btn-sm no-print" style="margin-top:0.5rem;">Abrir Livro-Caixa Interativo de 12 Meses →</button>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderComprasPublicasResults(res) {
  const chkRows = res.checklist_habilitacao
    .map(
      (c) => `<tr>
        <td>${esc(c.item)}${safeHttpsUrl(c.url_oficial) ? ` (<a href="${esc(safeHttpsUrl(c.url_oficial))}" target="_blank" rel="noopener">Portal ↗</a>)` : ""}</td>
        <td>${esc(c.orgao_sistema)}</td>
        <td><span class="badge ${c.obrigatoriedade === "obrigatorio" ? "badge-blue" : "badge-green"}">${esc(c.obrigatoriedade)}</span></td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Enquadramento em Compras Públicas</h2>
    <div class="alert-box green"><strong>Rota recomendada:</strong> ${esc(res.rota_recomendada)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Contrata+Brasil</span><span class="metric-val">${res.elegivel_contratamais_brasil ? "Elegível" : "Acima / ME-EPP"}</span></div>
      <div class="metric-box"><span class="metric-label">Excl. MEI (art. 48 IV)</span><span class="metric-val">${res.enquadra_exclusivo_mei_art48_iv ? "Sim" : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">Excl. ME/EPP (art. 48 I)</span><span class="metric-val">${res.enquadra_exclusivo_me_epp_art48_i ? "Sim" : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">Empate ficto</span><span class="metric-val">${esc(res.margem_empate_ficto_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Comparativo Art. 18-B</span><span class="metric-val">${money(res.valor_comparativo_orgao)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto teto MEI</span><span class="metric-val">${esc(res.impacto_teto_mei)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Checklist de Habilitação (SICAF / PNCP)</h3>
    <table class="data-table">
      <thead><tr><th>Documento / Sistema</th><th>Órgão</th><th>Exigência</th></tr></thead>
      <tbody>${chkRows}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

