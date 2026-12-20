import { centsToFixed, toCents } from "../engine/core.js";
import { esc, money, renderAlertsAndFooter } from "./dom.js";

export function renderValidadorXmlResults(res) {
  const statusMap = {
    aprovado_sem_erros: { label: "Aprovado sem Erros Estruturais", cls: "badge-green" },
    atencao_pendencias: { label: "Atenção — Há Alertas / Segregação", cls: "badge-amber" },
    inconsistente_risco_rejeicao: {
      label: "Inconsistente — Risco de Rejeição / Glosa",
      cls: "badge-red",
    },
  };
  const stInfo = statusMap[res.status_geral] || { label: res.status_geral, cls: "badge-blue" };
  const docLabels = {
    nfe: "NF-e (mod. 55)",
    nfce: "NFC-e (mod. 65)",
    nfse_nacional: "NFS-e Padrão Nacional",
  };

  const diagRows = (res.diagnosticos ?? [])
    .map((d) => {
      const sevCls =
        d.severidade === "erro"
          ? "badge-red"
          : d.severidade === "alerta"
            ? "badge-amber"
            : "badge-green";
      const sevTxt =
        d.severidade === "erro" ? "ERRO" : d.severidade === "alerta" ? "ALERTA" : "OK";
      const refTxt = d.item_referencia !== null && d.item_referencia !== undefined
        ? `Item ${d.item_referencia}`
        : "Documento";
      return `
        <tr>
          <td><span class="badge ${sevCls}">${sevTxt}</span></td>
          <td class="mono">${esc(refTxt)}<br /><small>${esc(d.categoria)}</small></td>
          <td>
            <strong>${esc(d.titulo)}</strong><br />
            <small>${esc(d.detalhe)}</small>
          </td>
          <td>
            <small>${esc(d.recomendacao)}</small><br />
            <small style="color:var(--ink-muted);"><em>${esc(d.base_legal)}</em></small>
          </td>
        </tr>
      `;
    })
    .join("");

  const segC =
    toCents(res.receita_monofasica_identificada || "0.00") +
    toCents(res.receita_icms_st_identificada || "0.00") +
    toCents(res.receita_monofasico_e_st_identificada || "0.00") +
    toCents(res.receita_iss_retido_identificada || "0.00");

  const ctaBox =
    res.alerta_bitributacao_pgdas_tool16 || segC > 0n
      ? `<div class="alert-box amber" style="margin:0.75rem 0;">
          <strong>Segregação PGDAS-D identificada (${money(centsToFixed(segC))}):</strong> Monofásicos PIS/COFINS, ICMS-ST ou ISS retido presentes neste XML permitem reduzir o DAS (e recuperar últimos 60 meses).
          <div style="margin-top:0.45rem;">
            <button type="button" class="btn btn-sm btn-primary" id="btn-xml-goto-pgdas">
              Simular Economia no PGDAS-D →
            </button>
          </div>
        </div>`
      : "";

  return `
    <h2 class="card-title">Diagnóstico Offline do XML — ${esc(docLabels[res.tipo_documento] || res.tipo_documento)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${stInfo.cls}">${esc(stInfo.label)}</span>
      <span class="badge badge-blue">Competência: ${esc(res.ano_competencia)}</span>
      <span class="badge ${res.possui_bloco_ibs_cbs ? "badge-green" : "badge-amber"}">
        Bloco &lt;IBSCBS&gt;: ${res.possui_bloco_ibs_cbs ? "Presente" : "Ausente"}
      </span>
      <span class="badge badge-green">Análise 100% no seu aparelho</span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Valor Auditado</span><span class="metric-val">${money(res.valor_total_documento)}</span></div>
      <div class="metric-box"><span class="metric-label">Erros / Alertas / OK</span><span class="metric-val">${esc(res.total_erros)} / ${esc(res.total_alertas)} / ${esc(res.total_ok)}</span></div>
      <div class="metric-box"><span class="metric-label">Monofásico PIS/COFINS</span><span class="metric-val">${money(res.receita_monofasica_identificada)}</span></div>
      <div class="metric-box"><span class="metric-label">ICMS-ST / Ambos</span><span class="metric-val">${money(res.receita_icms_st_identificada)} / ${money(res.receita_monofasico_e_st_identificada)}</span></div>
      <div class="metric-box"><span class="metric-label">ISS Retido / Normal</span><span class="metric-val">${money(res.receita_iss_retido_identificada)} / ${money(res.receita_tributacao_normal_estimada)}</span></div>
    </div>

    ${ctaBox}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Regras Auditadas (CRT, CSOSN × CFOP, NFS-e, Monofásicos/ST &amp; IBS/CBS)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Escopo</th>
            <th>Diagnóstico</th>
            <th>Ação Recomendada &amp; Base Legal</th>
          </tr>
        </thead>
        <tbody>
          ${diagRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderRaioXResults(res) {
  const saudeMap = {
    critico: { cls: "badge-red", label: "Saúde Crítica — Ação Imediata" },
    atencao: { cls: "badge-amber", label: "Atenção Necessária" },
    saudavel: { cls: "badge-green", label: "Situação Regular / Saudável" },
  };
  const sg = saudeMap[res.saude_geral] || { cls: "badge-blue", label: res.saude_geral };
  const scoreColor =
    res.saude_geral === "critico"
      ? "var(--civic-red, #c53030)"
      : res.saude_geral === "atencao"
        ? "var(--civic-amber, #b7791f)"
        : "var(--civic-green)";

  const sevLabels = {
    critico: { cls: "badge-red", label: "CRÍTICO" },
    alto: { cls: "badge-amber", label: "ALTO" },
    moderado: { cls: "badge-blue", label: "MODERADO" },
    baixo: { cls: "badge-green", label: "BAIXO" },
  };
  const renderCard = (item, isEconomy) => {
    const sv = sevLabels[item.severidade] || { cls: "badge-blue", label: item.severidade };
    const cardCls = isEconomy
      ? "raiox-action-card is-economia"
      : item.severidade === "critico"
        ? "raiox-action-card is-critico"
        : "raiox-action-card";
    const impactC = toCents(item.impacto_financeiro_anual_brl || "0.00");
    const impactTxt =
      impactC > 0n
        ? `${isEconomy ? "Economia" : "Impacto"}: ${money(item.impacto_financeiro_anual_brl)}/ano`
        : "Sem custo direto apurado";
    return `
      <article class="${cardCls}">
        <div class="raiox-card-head">
          <span class="badge ${sv.cls}">${esc(sv.label)}</span>
          <span class="mono" style="font-size:0.78rem;color:var(--ink-secondary);">${esc(impactTxt)}</span>
        </div>
        <h4 class="raiox-card-title">${esc(item.titulo)}</h4>
        <p class="raiox-card-desc">${esc(item.resumo)}</p>
        <small style="color:var(--ink-muted);font-size:0.74rem;">${esc(item.base_legal)}</small>
        <div class="raiox-action-row no-print">
          <span style="font-size:0.74rem;color:var(--ink-muted);">Módulo: ${esc(item.modulo_origem)}</span>
          <button type="button" class="btn btn-sm btn-primary" data-raiox-frag="${esc(item.deep_link_fragment)}">
            Aprofundar no módulo →
          </button>
        </div>
      </article>
    `;
  };

  const riscosHtml = (res.top_3_riscos ?? []).length
    ? `<div class="raiox-action-grid">${res.top_3_riscos.map((it) => renderCard(it, false)).join("")}</div>`
    : `<div class="alert-box green">Nenhum risco fiscal ou trabalhista relevante detectado para os parâmetros informados.</div>`;

  const economiasHtml = (res.top_3_economias ?? []).length
    ? `<div class="raiox-action-grid">${res.top_3_economias.map((it) => renderCard(it, true)).join("")}</div>`
    : `<div class="alert-box blue">Nenhuma economia incremental adicional identificada com os dados atuais.</div>`;

  const modStatusMap = {
    critico: { cls: "badge-red", label: "CRÍTICO" },
    atencao: { cls: "badge-amber", label: "ATENÇÃO" },
    ok: { cls: "badge-green", label: "OK" },
    nao_aplicavel: { cls: "badge-blue", label: "N/A" },
  };
  const indicatorLabels = {
    nao_aplicavel: "Não aplicável",
    ativo_em_dia: "Ativo e em dia",
    ok: "OK",
    atencao: "Atenção",
    critico: "Crítico",
  };
  const unitLabels = {
    dias_corridos: "dias corridos",
    dias_uteis: "dias úteis",
    meses: "meses",
  };
  const modRows = (res.modulos ?? [])
    .map((m) => {
      const st = modStatusMap[m.status] || { cls: "badge-blue", label: m.status };
      const rawInd = String(m.indicador_chave ?? "");
      const indLabel = indicatorLabels[rawInd.toLowerCase()] || rawInd.replace(/_/g, " ");
      const btn = m.deep_link_fragment
        ? `<button type="button" class="btn btn-sm" data-raiox-frag="${esc(m.deep_link_fragment)}">Abrir →</button>`
        : "—";
      const rawResumo = String(m.resumo ?? "").replace(/\bnao_aplicavel\b/gi, "não aplicável");
      return `
        <tr>
          <td><span class="badge ${st.cls}">${esc(st.label)}</span></td>
          <td><strong>${esc(m.titulo)}</strong><br /><small>${esc(rawResumo)}</small></td>
          <td class="mono">${esc(indLabel)}</td>
          <td class="no-print">${btn}</td>
        </tr>
      `;
    })
    .join("");

  const prazosHtml = (res.proximos_prazos_criticos ?? []).length
    ? `<h3 style="margin:0.9rem 0 0.35rem;font-size:0.95rem;">Próximos Prazos Críticos</h3>
       <ul class="cite-list">${res.proximos_prazos_criticos
         .map((p) => {
           const unitLabel = unitLabels[String(p.unidade || "").toLowerCase()] || String(p.unidade || "").replace(/_/g, " ");
           return `<li><strong>${esc(p.descricao)}</strong> (${esc(p.prazo_quantidade)} ${esc(unitLabel)}${
             p.data_limite ? ` · até ${esc(p.data_limite)}` : ""
           }) — <em>${esc(p.base_legal)}</em></li>`;
         })
         .join("")}</ul>`
    : "";

  return `
    <h2 class="card-title">Raio-X Completo MEI/ME — Plano de Ação Priorizado</h2>
    <div class="raiox-score-banner">
      <div>
        <div class="raiox-score-circle" style="color:${scoreColor};">
          <span>${esc(res.score_saude_fiscal)}</span><small style="font-size:0.92rem;color:var(--ink-muted);">/100</small>
        </div>
        <div style="margin-top:0.25rem;">
          <span class="badge ${sg.cls}">${esc(sg.label)}</span>
          <span class="badge badge-blue">Vigência: ${esc(res.versao_tabela)}</span>
          ${res.provisorio ? `<span class="badge badge-amber">Regra Provisória</span>` : ""}
        </div>
      </div>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Faturamento 12m</span><span class="metric-val">${money(res.faturamento_12m)}</span></div>
      <div class="metric-box"><span class="metric-label">Média Mensal</span><span class="metric-val">${money(res.faturamento_mensal_medio)}</span></div>
      <div class="metric-box"><span class="metric-label">Módulos Executados</span><span class="metric-val">${esc(res.total_modulos_executados)} / ${(res.modulos ?? []).length}</span></div>
      <div class="metric-box"><span class="metric-label">Risco Top 3 / Ano</span><span class="metric-val">${money(res.risco_financeiro_anual_top3)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia Top 3 / Ano</span><span class="metric-val">${money(res.economia_potencial_anual_top3)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.98rem;">Top 3 Riscos Urgentes (${esc(res.total_riscos_identificados)} ${res.total_riscos_identificados === 1 ? "identificado" : "identificados"})</h3>
    ${riscosHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.98rem;">Top 3 Economias Imediatas em R$ (${esc(res.total_economias_identificadas)} ${res.total_economias_identificadas === 1 ? "identificada" : "identificadas"})</h3>
    ${economiasHtml}

    <h3 style="margin:0.9rem 0 0.3rem;font-size:0.96rem;">Módulos Orquestrados (14 Regras Determinísticas)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Módulo &amp; Síntese</th>
            <th>Indicador-Chave</th>
            <th class="no-print">Simular</th>
          </tr>
        </thead>
        <tbody>
          ${modRows}
        </tbody>
      </table>
    </div>

    ${prazosHtml}

    <div style="margin:0.95rem 0;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.35rem;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:0.95rem;">Minuta p/ Contador ou Protocolo</h3>
        <button type="button" class="btn btn-sm no-print" id="btn-rx-copy-minuta">Copiar Minuta</button>
      </div>
      <textarea id="rx-minuta-text" class="protocol-textarea" readonly rows="10" aria-label="Minuta consolidada sem dados pessoais para contador">${esc(res.minuta_dossie_contador)}</textarea>
    </div>

    ${renderAlertsAndFooter(res)}
  `;
}

