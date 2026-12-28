import { toCents } from "../engine/core.js";
import { ESTRATEGIA_NF_PF_LABELS, getFechamentoPfCategoryMeta } from "../livro-caixa.js";
import { esc, money, renderAlertsAndFooter, safeHttpsUrl } from "./dom.js";

export function renderConflitosMeiResults(res) {
  const statusMap = {
    liberado: [
      "green",
      "SEM IMPEDIMENTOS FORMAIS: os parâmetros informados são compatíveis com o SIMEI e os regimes paralelos.",
    ],
    atencao: [
      "amber",
      "ATENÇÃO RECOMENDADA: pode manter o MEI, mas há pontos críticos (INSS teto, Seguro-Desemprego, Bolsa Família ou estatuto local).",
    ],
    impedido: [
      "red",
      "IMPEDIMENTO FORMAL AO MEI: há vedação expressa para atuar no SIMEI (outra empresa/filial ou servidor público federal).",
    ],
  };
  const [stCls, stText] = statusMap[res.status_geral] || ["blue", res.status_geral];

  const rowsHtml = (res.matriz_conflitos ?? [])
    .map((item) => {
      const badgeCls =
        item.status === "compativel"
          ? "badge-green"
          : item.status === "atencao"
            ? "badge-amber"
            : "badge-red";
      const badgeLbl =
        item.status === "compativel"
          ? "Compatível"
          : item.status === "atencao"
            ? "Atenção / Recurso"
            : "Impedido / Risco Alto";
      const safeLink = safeHttpsUrl(item.link_direitos_br);
      const linkHtml = safeLink
        ? `<div style="margin-top:0.3rem;"><a href="${esc(safeLink)}">Simular no direitos-br →</a></div>`
        : "";
      return `
        <tr>
          <td><strong>${esc(item.tema)}</strong><br/><span class="badge ${badgeCls}" style="margin-top:0.3rem;">${esc(badgeLbl)}</span></td>
          <td>${esc(item.resumo)}</td>
          <td>${esc(item.acao_recomendada)}${linkHtml}</td>
        </tr>
      `;
    })
    .join("");

  const checklistSd = res.checklist_recurso_seguro_desemprego ?? [];
  const sdHtml =
    checklistSd.length > 0
      ? `
        <div class="alert-box blue">
          <strong>Checklist Seguro-Desemprego (${esc(res.seguro_desemprego_status)}):</strong>
          <ul class="steps-list" style="margin-top:0.4rem;">
            ${checklistSd.map((step) => `<li>${esc(step)}</li>`).join("")}
          </ul>
        </div>
      `
      : "";

  return `
    <h2 class="card-title">Diagnóstico de Conflitos MEI (CLT, INSS, Seguro &amp; Bolsa)</h2>
    <div class="alert-box ${stCls}"><strong>Conclusão Geral:</strong> ${esc(stText)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pode ser MEI?</span><span class="metric-val">${res.pode_ser_mei ? "Sim" : "Não (Vedado)"}</span></div>
      <div class="metric-box"><span class="metric-label">Base INSS combinada</span><span class="metric-val">${money(res.salario_contribuicao_combinado_inss)}</span></div>
      <div class="metric-box"><span class="metric-label">Excede teto INSS?</span><span class="metric-val">${res.excede_teto_inss ? `+${money(res.excedente_teto_inss_mensal)}/mês` : "Não"}</span></div>
      <div class="metric-box"><span class="metric-label">INSS dentro do DAS</span><span class="metric-val">${money(res.contribuicao_inss_das_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Renda per capita (CadÚnico)</span><span class="metric-val">${money(res.renda_per_capita_familiar_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">Teto Regra de Proteção</span><span class="metric-val">${money(res.limite_regra_protecao_per_capita)}/pessoa</span></div>
    </div>
    ${sdHtml}
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Matriz de Compatibilidade em 6 Eixos</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Eixo / Norma</th>
          <th>Diagnóstico</th>
          <th>Ação &amp; Módulo direitos-br</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderCreditoOficialResults(res) {
  const golpeBanner = res.alerta_golpe_taxa_antecipada
    ? `<div class="alert-box red"><strong>GOLPE DE TAXA ANTECIPADA DETECTADO:</strong> Nenhuma linha oficial (ProCred 360 / Pronampe) nem banco público/privado autorizado cobra Pix, seguro fiança ou depósito prévio para liberar crédito!</div>`
    : "";

  const linhas = res.linhas ?? [];
  const bestLine = linhas.find((l) => l.codigo === res.melhor_linha_codigo) || linhas[0];

  const rowsHtml = linhas
    .map((l) => {
      const badge = l.elegivel
        ? l.codigo === res.melhor_linha_codigo
          ? '<span class="badge badge-green">Melhor opção</span>'
          : '<span class="badge badge-blue">Elegível</span>'
        : `<span class="badge badge-red">Inelegível</span>`;
      const detalheSub = l.elegivel
        ? `Teto: ${money(l.limite_maximo_linha)} | Simulado: ${money(l.valor_simulado_brl)} (${l.prazo_aplicado_meses}m + ${l.carencia_aplicada_meses}m car.)`
        : esc(l.motivo_inelegibilidade || "Não enquadrado.");
      return `
        <tr>
          <td><strong>${esc(l.nome)}</strong><br/>${badge}<div style="font-size:0.8rem;color:var(--ink-secondary);margin-top:0.2rem;">${detalheSub}</div></td>
          <td class="mono">${esc(l.taxa_anual_nominal_pct)}% a.a.<br/><small>(${esc(l.taxa_mensal_equivalente_pct)}% a.m.)</small></td>
          <td class="mono">${l.elegivel ? `${esc(l.cet_anual_aproximado_pct)}% a.a.` : "—"}</td>
          <td class="mono">${l.elegivel ? money(l.juros_capitalizados_carencia) : "—"}</td>
          <td class="mono">${l.elegivel ? `${money(l.primeira_parcela)} → ${money(l.ultima_parcela)}` : "—"}</td>
          <td class="mono">${l.elegivel ? `${money(l.total_pago)}<br/><small>IOF ${money(l.total_iof_estimado)}</small>` : "—"}</td>
          <td class="mono"><strong>${l.elegivel ? money(l.economia_vs_mercado_brl) : "—"}</strong></td>
        </tr>
      `;
    })
    .join("");

  const resumoHtml = (bestLine?.resumo_amortizacao ?? [])
    .map(
      (p) => `
        <tr>
          <td class="mono">${p.mes}</td>
          <td class="mono">${money(p.saldo_inicial)}</td>
          <td class="mono">${money(p.amortizacao)}</td>
          <td class="mono">${money(p.juros)}</td>
          <td class="mono"><strong>${money(p.valor_parcela)}</strong></td>
          <td class="mono">${money(p.saldo_devedor_final)}</td>
        </tr>
      `,
    )
    .join("");

  const ecacHtml = (res.checklist_ecac_compartilhamento ?? [])
    .map((item) => `<li>${esc(item)}</li>`)
    .join("");

  return `
    <h2 class="card-title">Crédito Oficial: ProCred 360 vs. Pronampe vs. Mercado</h2>
    ${golpeBanner}
    <div class="alert-box green">
      <strong>Melhor linha elegível:</strong> ${esc(res.melhor_linha_nome)} (${esc(res.sistema.toUpperCase())}) — economia estimada de <strong>${money(res.economia_maxima_vs_mercado_brl)}</strong> em juros vs. capital de giro comum de mercado.
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Selic de referência</span><span class="metric-val">${esc(res.taxa_selic_utilizada_pct)}% a.a.</span></div>
      <div class="metric-box"><span class="metric-label">Taxa mercado ref.</span><span class="metric-val">${esc(res.taxa_mercado_mensal_utilizada_pct)}% a.m.</span></div>
      <div class="metric-box"><span class="metric-label">CET a.a. (melhor)</span><span class="metric-val">${esc(bestLine?.cet_anual_aproximado_pct ?? "0.00")}%</span></div>
      <div class="metric-box"><span class="metric-label">1ª parcela (melhor)</span><span class="metric-val">${money(bestLine?.primeira_parcela ?? "0.00")}</span></div>
      <div class="metric-box"><span class="metric-label">Juros carência</span><span class="metric-val">${money(bestLine?.juros_capitalizados_carencia ?? "0.00")}</span></div>
      <div class="metric-box"><span class="metric-label">Economia máxima</span><span class="metric-val">${money(res.economia_maxima_vs_mercado_brl)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Lado a Lado (Faturamento &amp; Custo Total)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Linha &amp; Limite</th>
          <th>Taxa nominal</th>
          <th>CET a.a.</th>
          <th>Carência (juros)</th>
          <th>1ª → Última parc.</th>
          <th>Total pago + IOF</th>
          <th>Economia vs. mercado</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <h3 style="margin:0.9rem 0 0.3rem;font-size:0.96rem;">Marcos de Amortização — ${esc(res.melhor_linha_nome)} (${esc(res.sistema.toUpperCase())})</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Mês</th>
          <th>Saldo inicial</th>
          <th>Amortização</th>
          <th>Juros</th>
          <th>Parcela</th>
          <th>Saldo final</th>
        </tr>
      </thead>
      <tbody>${resumoHtml}</tbody>
    </table>
    <div class="alert-box blue">
      <strong>Checklist Seguro de Compartilhamento no Portal e-CAC:</strong>
      <ul class="steps-list" style="margin-top:0.4rem;">${ecacHtml}</ul>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderLivroCaixaResults(res) {
  const statusBannerMap = {
    dentro_teto: [
      "green",
      `Dentro do teto anual MEI: acumulado de ${money(res.receita_bruta_total_anual)} (${esc(res.percentual_teto_atingido_pct)}% do teto de ${money(res.limite_anual)}).`,
    ],
    tolerancia_20: [
      "amber",
      `Faixa de tolerância até 20%: superou ${money(res.limite_anual)} no mês ${res.mes_cruzou_100}, ainda abaixo de ${money(res.limite_tolerancia_20)}. Prepara transição para ME no ano seguinte.`,
    ],
    desenquadrado_retroativo: [
      "red",
      `Ultrapassou 120% do teto (${money(res.limite_tolerancia_20)}) no mês ${res.mes_cruzou_120}: desenquadramento retroativo a janeiro!`,
    ],
  };
  const [stCls, stMsg] = statusBannerMap[res.status_teto] || ["blue", res.status_teto];

  const hasCom = toCents(res.total_comercio) > 0n;
  const hasInd = toCents(res.total_industria) > 0n;
  const hasServ = toCents(res.total_servicos) > 0n;
  const hasPur = toCents(res.compras_mercadorias_total) > 0n;

  const showCom =
    hasCom ||
    res.categoria_mei === "comercio" ||
    res.categoria_mei === "misto" ||
    res.categoria_mei === "caminhoneiro";
  const showInd = hasInd;
  const showServ =
    hasServ ||
    res.categoria_mei === "servicos" ||
    res.categoria_mei === "misto" ||
    res.categoria_mei === "transporte_passageiros";
  const showPur = hasPur || res.categoria_mei === "comercio" || res.categoria_mei === "misto";

  const is2027Plus = Number(res.ano) >= 2027;
  const comHeader =
    res.categoria_mei === "caminhoneiro"
      ? is2027Plus
        ? "Frete PF s/ NF / c/ CT-e/NF indiv."
        : "Frete s/ CT-e / c/ CT-e"
      : is2027Plus
        ? "Comércio PF s/ NF / c/ NF indiv."
        : "Comércio Sem/Com NF";
  const servHeader =
    res.categoria_mei === "transporte_passageiros"
      ? is2027Plus
        ? "Transp. PF s/ NF / c/ NF indiv."
        : "Transporte Sem/Com NF"
      : is2027Plus
        ? "Serviços PF s/ NF / c/ NF indiv."
        : "Serviços Sem/Com NF";

  const rowsHtml = (res.meses ?? [])
    .map(
      (m) => `
      <tr>
        <td>${esc(m.label)}</td>
        ${showCom ? `<td class="mono">${money(m.comercio_sem_nf)} / ${money(m.comercio_com_nf)}</td>` : ""}
        ${showInd ? `<td class="mono">${money(m.industria_sem_nf)} / ${money(m.industria_com_nf)}</td>` : ""}
        ${showServ ? `<td class="mono">${money(m.servicos_sem_nf)} / ${money(m.servicos_com_nf)}</td>` : ""}
        <td class="mono"><strong>${money(m.total_mes)}</strong></td>
        ${showPur ? `<td class="mono">${money(m.compras_mercadorias)}</td>` : ""}
        <td class="mono">${money(m.despesas_comprovadas)}</td>
        <td class="mono">${money(m.saldo_caixa_mes)}</td>
        <td class="mono">${money(m.acumulado_ano)}</td>
      </tr>`,
    )
    .join("");

  const fech27 = res.fechamento_nf_pf_2027;
  let fech27CardHtml = "";
  if (fech27?.vigente) {
    const estLabel =
      ESTRATEGIA_NF_PF_LABELS[fech27.estrategia_nf_pf_2027] || fech27.estrategia_nf_pf_2027;
    const catMeta27 = getFechamentoPfCategoryMeta(res.categoria_mei);
    const showTransitCard =
      toCents(fech27.total_comercio_industria_base_pf) > 0n ||
      ["comercio", "misto", "caminhoneiro", "transporte_passageiros"].includes(res.categoria_mei);
    const prazoFrase =
      fech27.estrategia_nf_pf_2027 === "consolidada_mensal"
        ? "Prazo legal: último dia do próprio mês da operação (não dia 20 do mês seguinte)."
        : "Na Nota Consolidada Mensal (CGSN 196), o prazo legal é até o último dia do próprio mês da operação (não dia 20 do mês seguinte).";
    const transitHtml = showTransitCard
      ? `<p style="font-size:0.79rem;color:var(--ink-secondary);margin:0 0 0.45rem;"><strong>Trânsito físico / SEFAZ:</strong> ${esc(catMeta27.transitNote)}</p>`
      : "";
    const fechRowsHtml = (fech27.meses ?? [])
      .map(
        (m) => `
        <tr>
          <td>${esc(m.label)}</td>
          <td class="mono">${money(m.servicos_base_pf)}</td>
          <td class="mono">${money(m.comercio_industria_base_pf)}</td>
          <td class="mono"><strong>${money(m.total_base_pf)}</strong></td>
        </tr>`,
      )
      .join("");
    fech27CardHtml = `
      <div class="relatorio-mensal-print" style="margin:0.85rem 0;">
        <h3 style="margin:0 0 0.35rem;font-size:0.96rem;">Resumo Mensal de Fechamento NF PF 2027</h3>
        <div style="margin-bottom:0.45rem;">
          <span class="badge badge-blue">${esc(estLabel)}</span>
        </div>
        <div class="metrics-grid" style="margin-bottom:0.55rem;">
          <div class="metric-box"><span class="metric-label">${esc(catMeta27.servLabel)}</span><span class="metric-val">${money(fech27.total_servicos_base_pf)}</span></div>
          <div class="metric-box"><span class="metric-label">${esc(catMeta27.comIndLabel)}</span><span class="metric-val">${money(fech27.total_comercio_industria_base_pf)}</span></div>
          <div class="metric-box"><span class="metric-label">Total Base PF s/ NF indiv.</span><span class="metric-val">${money(fech27.total_base_pf)}</span></div>
        </div>
        <div class="alert-box amber" style="margin-bottom:0.55rem;">
          <strong>Regra anti-duplicidade:</strong> Após emitir a Nota Consolidada do mês, <strong>NÃO mova</strong> o valor de &ldquo;PF s/ NF indiv.&rdquo; para &ldquo;Com NF indiv.&rdquo; — essa coluna é a trilha do que foi acobertado por consolidada/DASN. ${esc(prazoFrase)} Se um cliente PF pedir nota individual, lance em &ldquo;Com NF indiv.&rdquo;.
        </div>
        ${transitHtml}
        <p style="font-size:0.79rem;color:var(--ink-muted);margin:0 0 0.45rem;">
          Ressalva: manuais/notas técnicas operacionais da DASN como DF-e e da consolidada dependem de orientação oficial da RFB/CGSN/SEFAZs. A DASN entregue em maio/2027 refere-se ao ano-base 2026 (quando PF ainda era dispensada).
        </p>
        <div class="ledger-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Mês</th>
                <th>${esc(catMeta27.servLabel)}</th>
                <th>${esc(catMeta27.comIndLabel)}</th>
                <th>Total Base PF s/ NF indiv.</th>
              </tr>
            </thead>
            <tbody>${fechRowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  return `
    <h2 class="card-title">Livro-Caixa &amp; Relatório Mensal Consolidado — ${esc(res.ano)} (Anexo X)</h2>
    <div class="alert-box ${stCls}"><strong>Termômetro do Ano:</strong> ${esc(stMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Receita bruta anual</span><span class="metric-val">${money(res.receita_bruta_total_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">Uso do teto MEI</span><span class="metric-val">${esc(res.percentual_teto_atingido_pct)}%</span></div>
      ${
        showPur
          ? `<div class="metric-box"><span class="metric-label">Compras mercadorias</span><span class="metric-val">${money(res.compras_mercadorias_total)} (${res.percentual_compras_sobre_receita_pct ? `${esc(res.percentual_compras_sobre_receita_pct)}%` : "0%"})</span></div>`
          : ""
      }
      <div class="metric-box"><span class="metric-label">Despesas comprovadas</span><span class="metric-val">${money(res.despesas_comprovadas_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro líquido anual</span><span class="metric-val">${money(res.lucro_liquido_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">${is2027Plus ? "PF s/ NF indiv." : "Receita Sem NF"}</span><span class="metric-val">${money(res.receita_sem_nf_total)} (${esc(res.percentual_sem_nf_pct)}%)</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Espelho DASN-SIMEI (Campos Oficiais da Declaração Anual)</h3>
    <div class="dasn-mirror-grid">
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">1. Receita Comércio / Indústria / Transp. Interm.</span>
        <span class="dasn-mirror-value">${money(res.dasn_comercio_industria_transporte)}</span>
      </div>
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">2. Receita Prestação de Serviços em Geral</span>
        <span class="dasn-mirror-value">${money(res.dasn_servicos_geral)}</span>
      </div>
      <div class="dasn-mirror-card">
        <span class="dasn-mirror-label">3. Parcela Isenta vs. Tributável no IRPF (CPF)</span>
        <span class="dasn-mirror-value">${money(res.parcela_isenta_estimada)} / ${money(res.parcela_tributavel_sem_contabilidade)}</span>
      </div>
    </div>

    ${fech27CardHtml}

    <div class="ledger-toolbar" style="margin-bottom:0.75rem;">
      <button type="button" id="btn-lc-send-desenq" class="btn btn-sm">Enviar totais p/ Termômetro Desenquadramento →</button>
      <button type="button" id="btn-lc-send-irpf" class="btn btn-sm">Enviar lucro p/ Simulador IRPF do MEI →</button>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Relatório Mensal das Receitas Brutas (Anexo X Res. CGSN 140/2018)</h3>
    <div class="ledger-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Mês</th>
            ${showCom ? `<th>${esc(comHeader)}</th>` : ""}
            ${showInd ? `<th>${is2027Plus ? "Indústria PF s/ NF / c/ NF indiv." : "Indústria Sem/Com NF"}</th>` : ""}
            ${showServ ? `<th>${esc(servHeader)}</th>` : ""}
            <th>Total Mês</th>
            ${showPur ? "<th>Compras</th>" : ""}
            <th>Despesas</th>
            <th>Saldo Caixa</th>
            <th>Acumulado</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td><strong>TOTAL</strong></td>
            ${showCom ? `<td class="mono"><strong>${money(res.comercio_sem_nf_total)} / ${money(res.comercio_com_nf_total)}</strong></td>` : ""}
            ${showInd ? `<td class="mono"><strong>${money(res.industria_sem_nf_total)} / ${money(res.industria_com_nf_total)}</strong></td>` : ""}
            ${showServ ? `<td class="mono"><strong>${money(res.servicos_sem_nf_total)} / ${money(res.servicos_com_nf_total)}</strong></td>` : ""}
            <td class="mono"><strong>${money(res.receita_bruta_total_anual)}</strong></td>
            ${showPur ? `<td class="mono"><strong>${money(res.compras_mercadorias_total)}</strong></td>` : ""}
            <td class="mono"><strong>${money(res.despesas_comprovadas_total)}</strong></td>
            <td class="mono"><strong>${money(res.lucro_liquido_anual)}</strong></td>
            <td class="mono"><strong>${money(res.receita_bruta_total_anual)}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderGuiaMeiResults(res) {
  const antiGolpeCls = res.alerta_golpe_ativo ? "red" : "green";
  const sinaisHtml = (res.sinais_de_golpe ?? []).map((s) => `<li>${esc(s)}</li>`).join("");
  const reqHtml = (res.requisitos_previos ?? []).map((r) => `<li>${esc(r)}</li>`).join("");
  const retHtml = (res.retencao_documental ?? [])
    .map(
      (d) => `
      <tr>
        <td><strong>${esc(d.documento)}</strong><div style="font-size:0.78rem;color:var(--ink-secondary);margin-top:0.15rem;">${esc(d.observacao)}</div></td>
        <td class="mono"><span class="badge badge-blue">${esc(d.prazo_guarda_anos)} anos</span></td>
        <td>${esc(d.base_legal)}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Guia Oficial .gov.br: ${esc(res.titulo_fluxo)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-green">100% Links .gov.br Verificados</span>
      <span class="badge badge-green">Taxa Oficial no Portal: ${money(res.custo_oficial_portal_brl)}</span>
      <span class="badge ${res.requer_contador ? "badge-amber" : "badge-blue"}">${res.requer_contador ? "Requer contador após migração para ME" : "Dispensado de contador"}</span>
    </div>
    <div class="alert-box ${antiGolpeCls}">
      <strong>${res.alerta_golpe_ativo ? "ALERTA ANTI-GOLPE:" : "Segurança .gov.br:"}</strong>
      ${esc(res.mensagem_antigolpe)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Custo oficial (.gov.br)</span><span class="metric-val">${money(res.custo_oficial_portal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Contador obrigatório</span><span class="metric-val">${res.requer_contador ? "Sim (após migrar p/ ME)" : "Não exigido"}</span></div>
      <div class="metric-box"><span class="metric-label">Portal oficial principal</span><span class="metric-val">${safeHttpsUrl(res.portal_principal_url) ? `<a href="${esc(safeHttpsUrl(res.portal_principal_url))}" target="_blank" rel="noopener">Abrir .gov.br ↗</a>` : "—"}</span></div>
    </div>

    <div class="alert-box amber" style="margin-top:0.75rem;">
      <strong>Principais Sinais de Golpe para Evitar:</strong>
      <ul class="steps-list" style="margin-top:0.35rem;">${sinaisHtml}</ul>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Requisitos Prévios no Portal Oficial</h3>
    <ul class="steps-list">${reqHtml}</ul>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Guarda Documental Obrigatória (Prazos Legais)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Documento / Comprovante</th>
          <th>Prazo mínimo</th>
          <th>Base legal</th>
        </tr>
      </thead>
      <tbody>${retHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}


export function renderUnitEconomicsDifalResults(res) {
  const canais = res.canais || [];
  const hasLoss = (res.quantidade_canais_prejuizo || 0) > 0;
  const bannerCls = hasLoss || res.trava_80_compras_violada ? "red" : res.operacao_interestadual ? "amber" : "green";
  const bannerMsg = hasLoss
    ? `Atenção: ${res.quantidade_canais_prejuizo} canal(is) vendem com prejuízo ao preço de ${money(res.preco_venda_unitario)}. Pior canal: ${res.pior_canal_nome} (${money(res.pior_margem_unitaria)}/un.) vs. melhor canal: ${res.melhor_canal_nome} (${money(res.melhor_margem_unitaria)}/un.).`
    : `Todos os canais operam no azul com CMV efetivo de ${money(res.cmv_efetivo_unitario)}/un. Melhor canal: ${res.melhor_canal_nome} (${money(res.melhor_margem_unitaria)}/un.) vs. ${res.pior_canal_nome} (${money(res.pior_margem_unitaria)}/un.).`;

  const fmtPct = (v) => `${String(v ?? "0.00").replace(".", ",")}%`;

  const canalRows = canais
    .map((c) => {
      const isBest = c.codigo === res.melhor_canal_codigo && c.nome === res.melhor_canal_nome;
      let statusBadge = '<span class="badge badge-green">Na meta</span>';
      if (c.venda_no_prejuizo) {
        statusBadge = '<span class="badge badge-red">Prejuízo</span>';
      } else if (c.abaixo_margem_alvo) {
        statusBadge = '<span class="badge badge-amber">Abaixo meta</span>';
      } else if (isBest) {
        statusBadge = '<span class="badge badge-green">Melhor canal</span>';
      }
      const pctVarSum =
        Number(c.comissao_valor || 0) + Number(c.cupom_valor || 0) + Number(c.antecipacao_valor || 0);
      const fixoSoma =
        Number(c.taxa_fixa_por_item || 0) +
        Number(c.frete_subsidiado_unitario || 0) +
        Number(c.imposto_das_valor || 0);
      const rowStyle = c.venda_no_prejuizo ? ' style="background:rgba(220,38,38,0.06);"' : "";
      const marginStyle = c.venda_no_prejuizo ? ' style="color:#b91c1c;font-weight:700;"' : "";
      const suggestedHtml = c.meta_viavel
        ? `<strong>${money(c.preco_sugerido_margem_alvo)}</strong>`
        : '<span class="badge badge-red">Meta inviável</span>';
      return `
        <tr${rowStyle}>
          <td><strong>${esc(c.nome)}</strong><div style="margin-top:0.2rem;">${statusBadge}</div></td>
          <td class="mono">${money(pctVarSum)} <small>(${fmtPct(c.comissao_pct)} com.)</small></td>
          <td class="mono">${money(fixoSoma)}${res.porte === "me" ? ` <small>(DAS ${money(c.imposto_das_valor)})</small>` : ""}</td>
          <td class="mono">${money(c.custo_total_unitario)}</td>
          <td class="mono"${marginStyle}>${money(c.margem_liquida_unitaria)}<br><small>${fmtPct(c.margem_liquida_pct)}</small></td>
          <td class="mono"${marginStyle}>${money(c.lucro_mensal_estimado)}/mês</td>
          <td class="mono">${money(c.preco_minimo_empate)}</td>
          <td class="mono">${suggestedHtml}</td>
        </tr>
      `;
    })
    .join("");

  const difalCardHtml = res.operacao_interestadual
    ? `<div class="alert-box amber" style="margin-top:0.85rem;">
        <strong>DIFAL Interestadual (${esc(res.uf_origem)} → ${esc(res.uf_destino)}) — STF Tema 517:</strong>
        Alíquota interestadual <strong>${fmtPct(res.aliquota_interestadual_pct)}</strong> vs. interna de destino
        <strong>${fmtPct(res.aliquota_interna_destino_pct)}</strong>${res.fecp_destino_pct !== "0.00" ? ` + FECP <strong>${fmtPct(res.fecp_destino_pct)}</strong>` : ""}.
        Base simples ("por fora"): <strong>${money(res.difal_base_simples_unitario)}/un.</strong> |
        Base dupla ("por dentro"): <strong>${money(res.difal_base_dupla_unitario)}/un.</strong>
        (${res.aplicar_difal_no_cmv ? `incorporado no CMV: ${money(res.difal_aplicado_unitario)}/un.` : "não incorporado ao CMV nesta simulação"}).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Operação Interna (${esc(res.uf_origem)} → ${esc(res.uf_destino)}):</strong>
        Compra e venda dentro da mesma UF (alíquota interna ${fmtPct(res.aliquota_interna_destino_pct)}) — sem incidência de DIFAL interestadual (R$ 0,00).
      </div>`;

  return `
    <h2 class="card-title">Unit Economics por Canal &amp; DIFAL Interestadual (${esc(res.porte.toUpperCase())})</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${hasLoss ? "badge-red" : "badge-green"}">
        ${hasLoss ? `${esc(res.quantidade_canais_prejuizo)} canal(is) no prejuízo` : "Nenhum canal no prejuízo"}
      </span>
      <span class="badge ${res.operacao_interestadual ? "badge-amber" : "badge-blue"}">
        ${res.operacao_interestadual ? `DIFAL ${esc(res.uf_origem)}→${esc(res.uf_destino)}: ${money(res.difal_aplicado_unitario)}/un.` : `Compra interna ${esc(res.uf_origem)}`}
      </span>
      ${
        res.porte === "mei"
          ? `<span class="badge ${res.trava_80_compras_violada ? "badge-red" : "badge-green"}">
              ${res.trava_80_compras_violada ? `Trava 80% MEI violada (${fmtPct(res.razao_compras_faturamento_pct)})` : `Trava 80% MEI OK (${fmtPct(res.razao_compras_faturamento_pct)})`}
            </span>`
          : ""
      }
      ${res.estoura_teto_mei ? '<span class="badge badge-red">Faturamento acima do teto MEI</span>' : ""}
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Melhor canal líquido</span><span class="metric-val">${esc(res.melhor_canal_nome)} (${money(res.melhor_margem_unitaria)}/un.)</span></div>
      <div class="metric-box"><span class="metric-label">Pior canal líquido</span><span class="metric-val">${esc(res.pior_canal_nome)} (${money(res.pior_margem_unitaria)}/un.)</span></div>
      <div class="metric-box"><span class="metric-label">DIFAL aplicado / unid.</span><span class="metric-val">${money(res.difal_aplicado_unitario)} (${esc(res.base_difal_tipo === "base_dupla" ? "Base dupla" : "Base simples")})</span></div>
      <div class="metric-box"><span class="metric-label">CMV efetivo / unid.</span><span class="metric-val">${money(res.cmv_efetivo_unitario)} (${fmtPct(res.razao_compras_faturamento_pct)} da venda)</span></div>
      <div class="metric-box"><span class="metric-label">Faturamento anual est.</span><span class="metric-val">${money(res.faturamento_anual_estimado)} (${esc(res.volume_mensal_estimado)} un./mês)</span></div>
    </div>

    ${difalCardHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Lado a Lado por Canal de Venda (Preço base: ${money(res.preco_venda_unitario)})</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Canal</th>
            <th>Comiss. + Cupom + Antec.</th>
            <th>Fixa + Frete${res.porte === "me" ? " + DAS" : ""}</th>
            <th>Custo Total/un.</th>
            <th>Margem Líq.</th>
            <th>Lucro Mensal</th>
            <th>Empate (0%)</th>
            <th>Preço p/ Meta</th>
          </tr>
        </thead>
        <tbody>
          ${canalRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderRescisaoEquipeResults(res) {
  const t = res.trct;
  const cal = res.calendario_picos;
  const regimeLabelMap = {
    mei: "MEI (3% INSS Patronal)",
    me_anexo_1_2_3_5: "ME Simples (Anexos I/II/III/V)",
    me_anexo_4: "ME Simples Anexo IV (20% CPP + RAT)",
  };
  const tipoDesligLabelMap = {
    sem_justa_causa: "Dispensa Sem Justa Causa",
    pedido_demissao: "Pedido de Demissão",
    acordo_484a: "Acordo Trabalhista (CLT art. 484-A)",
    termino_experiencia: "Término do Contrato de Experiência",
    rescisao_antecipada_experiencia_empregador: "Rescisão Antecipada Experiência (Art. 479)",
  };
  const regimeTitle = regimeLabelMap[res.regime_empregador] || res.regime_empregador;
  const tipoTitle = tipoDesligLabelMap[t.tipo_desligamento] || t.tipo_desligamento;

  const regimeRows = (res.comparativo_regimes ?? [])
    .map((r) => {
      const isSelected = r.regime === res.regime_empregador;
      const rowStyle = isSelected ? ' style="background:#f3f8ff;"' : "";
      const eligBadge = r.elegivel
        ? '<span class="badge badge-green">Elegível</span>'
        : '<span class="badge badge-red">Inelegível</span>';
      return `
        <tr${rowStyle}>
          <td>
            <strong>${esc(r.nome)}</strong>${isSelected ? ' <span class="badge badge-blue">Selecionado</span>' : ""}
            <div style="margin-top:0.2rem;">${eligBadge} <small>${esc(r.motivo_elegibilidade)}</small></div>
          </td>
          <td class="mono">${fmtPct(r.inss_patronal_pct)} + ${fmtPct(r.fgts_pct)}</td>
          <td class="mono">${money(r.desembolso_mensal_caixa_unitario)}</td>
          <td class="mono">${money(r.provisoes_mensais_unitario)}</td>
          <td class="mono"><strong>${money(r.custo_real_mensal_unitario)}</strong><br><small>${esc(r.fator_multiplicador_salario)}x salário</small></td>
          <td class="mono"><strong>${money(r.custo_real_mensal_equipe)}</strong>/mês<br><small>${money(r.custo_real_anual_equipe)}/ano</small></td>
        </tr>
      `;
    })
    .join("");

  const frBannerHtml = res.destrava_fator_r_anexo_iii
    ? `<div class="alert-box green" style="margin-top:0.85rem;">
        <strong>Destrave do Fator R ≥ 28% (Anexo V → Anexo III):</strong>
        Sem a equipe, o Fator R era <strong>${fmtPct(res.fator_r_sem_equipe_pct)}</strong>; com a folha + encargos da equipe, sobe para
        <strong>${fmtPct(res.fator_r_com_equipe_pct)}</strong>! Economia estimada no DAS de <strong>${money(res.economia_mensal_das_fator_r_estimada)}/mês</strong>
        (${money(String(Number(res.economia_mensal_das_fator_r_estimada) * 12))}/ano).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Fator R estimado:</strong> Sem equipe <strong>${fmtPct(res.fator_r_sem_equipe_pct)}</strong> →
        com equipe <strong>${fmtPct(res.fator_r_com_equipe_pct)}</strong>
        ${res.fator_r_com_equipe_pct !== "0.00" ? "(atinge ≥ 28% quando marcada atividade sujeita ao Fator R)." : "."}
      </div>`;

  return `
    <h2 class="card-title">Rescisão (TRCT), Férias, 13º &amp; Custo de Equipe — ${esc(regimeTitle)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(regimeTitle)}</span>
      <span class="badge badge-amber">${esc(tipoTitle)} (Prazo ${esc(t.prazo_pagamento_dias_corridos)}d)</span>
      <span class="badge ${res.destrava_fator_r_anexo_iii ? "badge-green" : "badge-blue"}">
        ${res.destrava_fator_r_anexo_iii ? `Fator R destravado (${fmtPct(res.fator_r_com_equipe_pct)})` : `Equipe: ${esc(res.quantidade_empregados_equipe)} empr.`}
      </span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Desembolso Imediato TRCT</span><span class="metric-val">${money(t.desembolso_imediato_caixa_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto além da provisão</span><span class="metric-val">${money(t.impacto_liquido_alem_provisao)}</span></div>
      <div class="metric-box"><span class="metric-label">Férias da Equipe (gozo+abono)</span><span class="metric-val">${money(cal.desembolso_ferias_equipe)}</span></div>
      <div class="metric-box"><span class="metric-label">Pico 13º Dezembro (Equipe)</span><span class="metric-val">${money(cal.pico_caixa_13_dezembro_equipe)}</span></div>
      <div class="metric-box"><span class="metric-label">Reserva Mensal Anti-Sufoco</span><span class="metric-val">${money(cal.reserva_mensal_recomendada_equipe)}/mês</span></div>
    </div>

    <div class="alert-box amber" style="margin-top:0.85rem;">
      <strong>Calendário Sazonal (Férias &amp; 13º da Equipe):</strong>
      ${esc(cal.regra_fracionamento_resumo)}.
      Férias unitário: gozo (${esc(cal.dias_gozo_ferias)}d) + 1/3 = <strong>${money(cal.ferias_gozo_com_terco_unitario)}</strong>,
      abono (${esc(cal.dias_abono_pecuniario)}d, isento FGTS/INSS) + 1/3 = <strong>${money(cal.abono_pecuniario_com_terco_unitario)}</strong>,
      encargos = <strong>${money(cal.encargos_ferias_unitario)}</strong>.
      Picos de 13º da equipe: Novembro (até 30/11) = <strong>${money(cal.pico_caixa_13_novembro_equipe)}</strong> |
      Dezembro (até 20/12 c/ encargos) = <strong>${money(cal.pico_caixa_13_dezembro_equipe)}</strong>.
    </div>

    ${frBannerHtml}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Detalhamento do TRCT (1 Empregado Desligado — Aviso Legal ${esc(t.dias_aviso_previo_legal)}d / Projeção +${esc(t.avos_projecao_aviso)} avo)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Verba / Encargo no TRCT</th>
            <th>Valor (R$)</th>
            <th>Regra / Observação</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Saldo de salário</td><td class="mono">${money(t.saldo_salario)}</td><td>Dias trabalhados no mês da saída</td></tr>
          <tr><td>Aviso prévio indenizado / art. 479</td><td class="mono">${money(t.aviso_previo_valor)}</td><td>${esc(t.dias_aviso_previo_legal)} dias (Lei 12.506/2011; 50% no acordo 484-A)</td></tr>
          <tr><td>13º salário proporcional</td><td class="mono">${money(t.decimo_terceiro_proporcional)}</td><td>Inclui avos projetados quando indenizado</td></tr>
          <tr><td>Férias vencidas + 1/3</td><td class="mono">${money(t.ferias_vencidas_com_terco)}</td><td>Indenizável inclusive no pedido de demissão</td></tr>
          <tr><td>Férias proporcionais + 1/3</td><td class="mono">${money(t.ferias_proporcionais_com_terco)}</td><td>Súmula 261 TST + projeção do aviso prévio</td></tr>
          <tr><td><strong>Total Bruto das Verbas TRCT</strong></td><td class="mono"><strong>${money(t.total_bruto_verbas_trct)}</strong></td><td>Base para guias e quitação em ${esc(t.prazo_pagamento_dias_corridos)} dias corridos</td></tr>
          <tr><td>FGTS (8% sobre verbas rescisórias)</td><td class="mono">${money(t.fgts_sobre_verbas_rescisao)}</td><td>Saldo base utilizado na multa: ${money(t.saldo_fgts_base_utilizado)}</td></tr>
          <tr><td>Multa rescisória FGTS (${fmtPct(t.multa_fgts_pct)})</td><td class="mono">${money(t.multa_fgts_valor)}</td><td>40% sem justa causa / 20% acordo / 0% pedido</td></tr>
          <tr><td>INSS patronal sobre verbas salariais TRCT</td><td class="mono">${money(t.inss_patronal_rescisao)}</td><td>3% MEI / 0% Anexos I-III-V / CPP+RAT Anexo IV</td></tr>
          <tr style="background:#f9f6ee;"><td><strong>Desembolso Imediato de Caixa Total</strong></td><td class="mono"><strong>${money(t.desembolso_imediato_caixa_total)}</strong></td><td>Provisão mensal acumulada est.: ${money(t.valor_provisionado_estimado)} (Sufoco líquido: ${money(t.impacto_liquido_alem_provisao)})</td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo por Regime (MEI × ME Anexos I/II/III/V × ME Anexo IV — Equipe de ${esc(res.quantidade_empregados_equipe)})</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Regime Tributário</th>
            <th>INSS Patr. + FGTS</th>
            <th>Caixa Mensal/un.</th>
            <th>Provisões/un.</th>
            <th>Custo Real/un.</th>
            <th>Custo Equipe</th>
          </tr>
        </thead>
        <tbody>
          ${regimeRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderCalendarioObrigacoesResults(res, estrategiaOverride = null) {
  const estrategiaLabelMap = {
    consolidada_mensal: "PF 2027+: Consolidada mensal (CGSN 196)",
    dasn_anual: "PF 2027+: DASN-SIMEI anual (CGSN 195)",
    individual_por_operacao: "PF 2027+: Individual por operação",
  };
  const nfPfAtivo =
    (res.porte_perfil === "mei_geral" || res.porte_perfil === "mei_caminhoneiro") &&
    Number(res.ano_calendario) >= 2027;
  let estrategiaKey = nfPfAtivo ? estrategiaOverride || "" : "";
  if (nfPfAtivo && (!estrategiaKey || estrategiaKey === "nao_informada")) {
    if ((res.eventos ?? []).some((e) => String(e.codigo || "").startsWith("nf-consolidada-pf-"))) {
      estrategiaKey = "consolidada_mensal";
    } else if ((res.alertas ?? []).some((a) => String(a).includes("ESTRATEGIA DASN ANUAL PF"))) {
      estrategiaKey = "dasn_anual";
    } else if (
      (res.alertas ?? []).some((a) => String(a).includes("ESTRATEGIA NF INDIVIDUAL POR OPERACAO"))
    ) {
      estrategiaKey = "individual_por_operacao";
    }
  }
  const estrategiaBadge =
    nfPfAtivo && estrategiaKey && estrategiaLabelMap[estrategiaKey]
      ? `<span class="badge badge-blue">${esc(estrategiaLabelMap[estrategiaKey])}</span>`
      : "";
  const porteLabelMap = {
    mei_geral: "MEI Geral",
    mei_caminhoneiro: "MEI Caminhoneiro",
    me_simples: "Microempresa (Simples Nacional)",
  };
  const critBadgeMap = {
    critica: '<span class="badge badge-red">Crítica</span>',
    alta: '<span class="badge badge-amber">Alta</span>',
    media: '<span class="badge badge-blue">Média</span>',
  };
  const catLabelMap = {
    tributaria: "Tributária",
    trabalhista: "Trabalhista / DET",
    declaracao: "Declaração",
    reforma_nfse: "NFS-e / IBS-CBS",
    governo: "Compras Públicas",
    perdao_lc238: "Perdão LC 238",
  };
  const porteTitle = porteLabelMap[res.porte_perfil] || res.porte_perfil;
  const fmtIsoToBr = (iso) => {
    const parts = String(iso || "").split("-");
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
  };

  const renderChecklistRows = (items) =>
    (items ?? [])
      .map(
        (it) => `
          <tr>
            <td>
              <strong>${esc(it.titulo)}</strong>
              <div style="margin-top:0.2rem;">
                <span class="badge ${it.obrigatorio_para_perfil ? "badge-green" : "badge-blue"}">
                  ${it.obrigatorio_para_perfil ? "Obrigatório no perfil" : "Preventivo / Opcional"}
                </span>
              </div>
            </td>
            <td>${esc(it.prazo_referencia)}</td>
            <td>${esc(it.acao_pratica)}</td>
            <td>${esc(it.risco_ou_multa)}</td>
            <td>${safeHttpsUrl(it.url_oficial) ? `<a href="${esc(safeHttpsUrl(it.url_oficial))}" target="_blank" rel="noopener">Portal .gov.br</a>` : "—"}</td>
          </tr>
        `,
      )
      .join("");

  const eventRows = (res.eventos ?? [])
    .map(
      (ev) => `
        <tr>
          <td class="mono"><strong>${esc(fmtIsoToBr(ev.data_limite))}</strong><br><small>${esc(ev.competencia)}</small></td>
          <td>${critBadgeMap[ev.criticidade] || ""}<br><small>${esc(catLabelMap[ev.categoria] || ev.categoria)}</small></td>
          <td>
            <strong>${esc(ev.titulo)}</strong>
            <div><small>${esc(ev.descricao)}</small></div>
            <div><small><strong>Risco/Multa:</strong> ${esc(ev.multa_atraso_resumo)}</small></div>
          </td>
          <td><small>${esc(ev.base_legal)}</small></td>
          <td>${safeHttpsUrl(ev.url_oficial) ? `<a href="${esc(safeHttpsUrl(ev.url_oficial))}" target="_blank" rel="noopener">Acessar</a>` : "—"}</td>
        </tr>
      `,
    )
    .join("");

  return `
    <h2 class="card-title">Calendário Fiscal &amp; Trabalhista ${esc(res.ano_calendario)} — ${esc(porteTitle)}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(porteTitle)}</span>
      <span class="badge badge-amber">${esc(res.total_eventos)} eventos (${esc(res.eventos_criticos)} críticos)</span>
      <span class="badge badge-green">Alarme .ics: ${esc(res.dias_antecedencia_alerta)}d${res.incluir_alerta_vespera ? " + véspera" : ""}</span>
      ${estrategiaBadge}
    </div>

    <div class="ledger-toolbar no-print" style="margin-bottom:0.85rem;">
      <button type="button" class="btn btn-primary" id="btn-download-calendario-ics">
        Baixar Calendário Personalizado (.ics)
      </button>
      <button type="button" class="btn" id="btn-copy-calendario-ics">
        Copiar .ics
      </button>
      <small class="mono">${esc(res.ics_nome_arquivo)}</small>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Total de eventos no ano</span><span class="metric-val">${esc(res.total_eventos)}</span></div>
      <div class="metric-box"><span class="metric-label">Obrigações críticas</span><span class="metric-val">${esc(res.eventos_criticos)}</span></div>
      <div class="metric-box"><span class="metric-label">Mensais vs. periódicos</span><span class="metric-val">${esc(res.total_eventos_mensais)} / ${esc(res.total_eventos_anuais_periodicos)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS-MEI mensal est.</span><span class="metric-val">${res.porte_perfil === "me_simples" ? "PGDAS-D (%)" : money(res.das_mensal_estimado_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Multa mínima atraso decl.</span><span class="metric-val">${money(res.multa_minima_declaracao_atraso)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Checklist Obrigatório — DET (Domicílio Eletrônico Trabalhista)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Verificação DET</th>
            <th>Prazo / Regra</th>
            <th>Ação Prática (.gov.br)</th>
            <th>Risco / Multa</th>
            <th>Canal</th>
          </tr>
        </thead>
        <tbody>
          ${renderChecklistRows(res.checklist_det)}
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Checklist — NFS-e Padrão Nacional 2027 &amp; Documentos Fiscais</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Item Documental</th>
            <th>Prazo / Vigência</th>
            <th>Ação Prática</th>
            <th>Risco / Bloqueio</th>
            <th>Canal</th>
          </tr>
        </thead>
        <tbody>
          ${renderChecklistRows(res.checklist_nfse_nacional)}
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Cronograma Anual Completo (${esc(res.total_eventos)} Datas em Ordem Cronológica)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Data-limite</th>
            <th>Prioridade</th>
            <th>Obrigação &amp; Risco de Atraso</th>
            <th>Base Legal</th>
            <th>Portal</th>
          </tr>
        </thead>
        <tbody>
          ${eventRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderCapitalGiroSplitResults(res) {
  const regimeMap = {
    me_simples_hibrido: "ME Simples Híbrido (IBS/CBS c/ Split)",
    me_simples_unificado: "ME Simples Unificado (DAS mensal)",
    mei_das_fixo: "MEI (DAS fixo mensal)",
  };
  const faseLabel =
    res.fase_reforma === "vigente_2027_2028" ? "Transição 2027–2028" : "Regime Pleno 2033+";
  const pctFmt = (v) => `${String(v ?? "0.00").replace(".", ",")}%`;
  const cicloBadgeCls = res.ciclo_financeiro_dias > 0 ? "badge-amber" : "badge-green";
  const deficitBadgeCls = res.possui_deficit_caixa ? "badge-red" : "badge-green";

  const ctaBox = res.sugerir_credito_oficial_tool13
    ? `
      <div class="alert alert-amber" style="margin:0.75rem 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.65rem;">
        <div>
          <strong>Aperto de Capital de Giro (${money(res.valor_credito_sugerido_tool13)}):</strong>
          o caixa disponível (${money(res.caixa_atual_disponivel)}) não cobre integralmente a virada do Split + reserva mínima (${money(res.reserva_minima_recomendada)}).
        </div>
        <button type="button" class="btn btn-primary" id="btn-ir-credito-oficial">
          Simular ProCred 360 / Pronampe →
        </button>
      </div>
    `
    : "";

  const projRows = (res.projecao_transicao_3m ?? [])
    .map(
      (p) => `
        <tr>
          <td><strong>${esc(p.rotulo)}</strong></td>
          <td class="mono">${money(p.retencao_split_mes)}</td>
          <td class="mono">${money(p.credito_fornecedor_compensado_mes)}</td>
          <td class="mono">${money(p.pressao_caixa_transicao_mes)}</td>
          <td class="mono">${money(p.geracao_operacional_liquida_mes)}</td>
          <td class="mono"><strong>${money(p.saldo_caixa_final_mes)}</strong></td>
        </tr>
      `,
    )
    .join("");

  return `
    <h2 class="card-title">Capital de Giro (NCG) &amp; Split Payment — LC nº 214/2025</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(regimeMap[res.regime_tributario] || res.regime_tributario)}</span>
      <span class="badge badge-amber">${esc(faseLabel)} (IBS/CBS: ${esc(pctFmt(res.aliquota_ibs_cbs_aplicada_pct))})</span>
      <span class="badge ${cicloBadgeCls}">Ciclo financeiro: ${esc(res.ciclo_financeiro_dias)} dias</span>
      <span class="badge ${deficitBadgeCls}">${res.possui_deficit_caixa ? `Déficit: ${money(res.valor_credito_sugerido_tool13)}` : "Caixa Cobre Transição"}</span>
    </div>

    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Ciclo Financeiro (PME+PMR-PMP)</span><span class="metric-val">${esc(res.ciclo_financeiro_dias)} dias (Op. ${esc(res.ciclo_operacional_dias)}d)</span></div>
      <div class="metric-box"><span class="metric-label">NCG Clássica (Antes Split)</span><span class="metric-val">${money(res.ncg_antes_split)}</span></div>
      <div class="metric-box"><span class="metric-label">Impacto Split Payment</span><span class="metric-val">+${money(res.impacto_split_na_ncg)}</span></div>
      <div class="metric-box"><span class="metric-label">NCG Total Após Split</span><span class="metric-val">${money(res.ncg_apos_split)}</span></div>
      <div class="metric-box"><span class="metric-label">Reserva Mín. / Déficit</span><span class="metric-val">${money(res.reserva_minima_recomendada)} / ${money(res.deficit_capital_giro)}</span></div>
    </div>

    ${ctaBox}

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição da NCG, Float Tributário &amp; Liquidez</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Indicador Financeiro / Tributário</th>
            <th>Base / Regra</th>
            <th>Valor / Saldo</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Contas a Receber Estimadas</td><td>Faturamento (${money(res.faturamento_mensal)}) × PMR</td><td class="mono">${money(res.contas_a_receber_estimadas)}</td></tr>
          <tr><td>Estoques Estimados</td><td>CMV (${money(res.cmv_mensal)}) × PME</td><td class="mono">${money(res.estoques_estimados)}</td></tr>
          <tr><td>(-) Fornecedores a Pagar</td><td>CMV × PMP</td><td class="mono">-${money(res.fornecedores_a_pagar_estimados)}</td></tr>
          <tr><td><strong>(=) NCG Clássica (Antes do Split)</strong></td><td>Receber + Estoques − Fornecedores</td><td class="mono"><strong>${money(res.ncg_antes_split)}</strong></td></tr>
          <tr><td>(+) Perda de Float Tributário no Split</td><td>Mix eletrônico ${esc(pctFmt(res.pct_meios_eletronicos_split))} (fora Split: ${esc(pctFmt(res.pct_vendas_dinheiro_fora_split))})</td><td class="mono">${money(res.perda_float_tributario_ncg)}</td></tr>
          <tr><td>(+) Trava de Crédito de Fornecedores</td><td>Crédito IBS/CBS mensal (${money(res.ibs_cbs_credito_fornecedores_mensal)})</td><td class="mono">${money(res.trava_credito_fornecedores_ncg)}</td></tr>
          <tr><td><strong>(=) Impacto Total do Split na NCG</strong></td><td>Se regime híbrido nesta fase (ref.): ${money(res.impacto_split_se_hibrido_referencia)}</td><td class="mono"><strong>+${money(res.impacto_split_na_ncg)}</strong></td></tr>
          <tr><td><strong>(=) NCG Total Após Split Payment</strong></td><td>Necessidade estrutural de giro</td><td class="mono"><strong>${money(res.ncg_apos_split)}</strong></td></tr>
          <tr><td>IBS/CBS Retido Bruto → Líquido</td><td>Bruto ${money(res.ibs_cbs_bruto_retido_mensal)} − Crédito ${money(res.ibs_cbs_credito_fornecedores_mensal)}</td><td class="mono">${money(res.ibs_cbs_liquido_mensal)}</td></tr>
          <tr><td>Tributo Mensal Total Estimado</td><td>DAS / DAS Residual + IBS/CBS Líquido</td><td class="mono">${money(res.tributo_mensal_total_estimado)}</td></tr>
          <tr><td>Reserva Mínima Recomendada vs. Caixa</td><td>NCG positiva + Desp. Fixas (${money(res.despesas_fixas_mensais)}) vs. Caixa ${money(res.caixa_atual_disponivel)}</td><td class="mono">${money(res.reserva_minima_recomendada)} (Menor saldo 3m: ${money(res.menor_saldo_caixa_transicao)})</td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Projeção de Caixa na Virada do Split Payment (3 Primeiros Meses)</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Período</th>
            <th>Retenção Split</th>
            <th>Crédito Compensado</th>
            <th>Pressão Transição</th>
            <th>Geração Líq. Mensal</th>
            <th>Saldo Caixa Final</th>
          </tr>
        </thead>
        <tbody>
          ${projRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderImportacaoProdutosResults(res) {
  const pctFmt = (val) => `${String(val ?? "0.00").replace(".", ",")}%`;
  const modLabel =
    res.modalidade_efetiva === "rts_importa_facil"
      ? "Importa Fácil / Remessa Simplificada (RTS)"
      : "Importação Formal (DUIMP / Siscomex)";
  const radarLabels = {
    dispensado_importa_facil: "Dispensado (até US$ 3.000 CIF)",
    limitada_50k: "Limitada (até US$ 50.000 / 6m)",
    limitada_150k: "Limitada (até US$ 150.000 / 6m)",
    ilimitada: "Ilimitada (> US$ 150.000 / 6m)",
  };
  const faseLabels = {
    legado_2026: "Legado 2026 (PIS/COFINS + ICMS)",
    transicao_2027: "Transição 2027+ (CBS/IBS + ICMS)",
    pleno_2033: "Pleno 2033+ (IBS/CBS cheio, sem ICMS)",
  };
  const anuentesBadges = (res.orgaos_anuentes ?? [])
    .map((org) => `<span class="badge badge-amber">${esc(org)}</span>`)
    .join(" ");
  const usdFmt = (val) => money(val).replace(/^(-?)R\$\s*/, "$1US$ ");
  const ncmSugestoes = Array.isArray(res.ncm_sugestoes) ? res.ncm_sugestoes : [];
  const sugestoesHtml =
    ncmSugestoes.length > 0
      ? `<div style="margin-top:0.25rem;font-size:0.84rem;">Sugestões próximas: ${ncmSugestoes
          .slice(0, 3)
          .map((s) => `<span class="mono">${esc(s.ncm_formatado)}</span> (${esc(s.descricao)})`)
          .join(" · ")}</div>`
      : "";
  const ncmBanner = res.ncm_encontrado
    ? `<div class="alert-box blue">
        <strong>NCM aplicada:</strong> <span class="mono">${esc(res.ncm_encontrado.ncm_formatado)}</span>
        — ${esc(res.ncm_encontrado.descricao)}
        ${res.imune_livros ? '<span class="badge badge-green">Imune (Livros)</span>' : ""}
        ${anuentesBadges}
        <div style="margin-top:0.25rem;font-size:0.86rem;">${esc(res.ncm_encontrado.observacao)}</div>
      </div>`
    : `<div class="alert-box amber">
        <strong>NCM não encontrada no catálogo offline (50 NCMs):</strong> usando alíquotas genéricas (ou personalizadas).
        Busque por código ou palavra-chave (ex.: <code>85171300</code>, <code>camiseta</code>, <code>brinquedo</code>, <code>livro</code>) para preencher II, IPI, PIS/COFINS e anuentes.
        ${sugestoesHtml}
      </div>`;

  const bannerCls = res.excede_trava_80_mei && res.regime_tributario === "mei" ? "red" : res.imune_livros ? "green" : "blue";

  const regimeRows = (res.comparativo_regimes ?? [])
    .map((row) => {
      const isSelected = row.regime === res.regime_tributario;
      const isBest = row.regime === res.regime_menor_custo_efetivo;
      const econC = toCents(row.economia_vs_simples_unificado_brl);
      const absEconStr = econC < 0n ? money(String((-econC / 100n)) + "." + String((-econC % 100n)).padStart(2, "0")) : money(row.economia_vs_simples_unificado_brl);
      const econLabel =
        econC > 0n
          ? `<span class="badge badge-green">-${absEconStr}</span>`
          : econC < 0n
            ? `<span class="badge badge-amber">+${absEconStr}</span>`
            : "Base";
      return `
        <tr${isSelected ? ' style="background:var(--civic-green-soft);"' : ""}>
          <td>
            <strong>${esc(row.rotulo)}</strong>
            ${isSelected ? '<br/><span class="badge badge-blue">Selecionado</span>' : ""}
            ${isBest ? '<br/><span class="badge badge-green">Menor custo</span>' : ""}
          </td>
          <td class="mono">${money(row.desembolso_desembaraco_brl)}</td>
          <td class="mono">${money(row.creditos_totais_brl)}<br/><span style="font-size:0.75rem;">ICMS ${money(row.credito_icms_brl)} · IPI ${money(row.credito_ipi_brl)} · PIS/COFINS ${money(row.credito_pis_cofins_brl)} · IBS/CBS ${money(row.credito_ibs_cbs_brl)}</span></td>
          <td class="mono"><strong>${money(row.custo_efetivo_total_brl)}</strong><br/>${money(row.custo_efetivo_unitario_brl)}/un.</td>
          <td>${econLabel}</td>
          <td style="font-size:0.84rem;">${esc(row.observacao)}</td>
        </tr>
      `;
    })
    .join("");

  const handoffPayload = JSON.stringify({
    porte: res.regime_tributario === "mei" ? "mei" : "me",
    custo_mercadoria_nf_unitario: res.custo_efetivo_unitario_brl,
    mercadoria_importada_4pct: true,
    uf_origem: res.uf_destino,
  });

  const meiBlock =
    res.regime_tributario === "mei"
      ? `<div class="alert-box ${res.excede_trava_80_mei ? "red" : "green"}">
          <strong>Trava de 80% de compras do MEI:</strong>
          Compras projetadas no ano: <strong class="mono">${money(res.compras_projetadas_ano_mei_brl)}</strong>
          vs. teto de 80% (<span class="mono">${money(res.teto_compras_80_mei_brl)}</span> —
          ${esc(pctFmt(res.percentual_compras_sobre_receita_mei_pct))} da receita estimada).
        </div>`
      : "";

  return `
    <h2 class="card-title">Simulação de Importação de Produtos</h2>
    <div class="alert-box ${bannerCls}">
      <strong>Modalidade:</strong> ${esc(modLabel)} ·
      <strong>Radar Siscomex:</strong> ${esc(radarLabels[res.radar_modalidade] || res.radar_modalidade)} ·
      <strong>Fase:</strong> ${esc(faseLabels[res.fase_reforma_efetiva] || res.fase_reforma_efetiva)} ·
      <strong>Volume semestral:</strong> <span class="mono">${usdFmt(res.volume_semestral_usd)}</span>
    </div>
    ${ncmBanner}
    ${meiBlock}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Valor Aduaneiro (CIF)</span><span class="metric-val">${money(res.valor_aduaneiro_brl)}</span><span class="metric-sub">${usdFmt(res.valor_aduaneiro_usd)}</span></div>
      <div class="metric-box"><span class="metric-label">Total de Tributos</span><span class="metric-val">${money(res.total_tributos_aduaneiros_brl)}</span><span class="metric-sub">${esc(pctFmt(res.carga_tributaria_sobre_cif_pct))} do CIF</span></div>
      <div class="metric-box"><span class="metric-label">Desembolso Total</span><span class="metric-val">${money(res.desembolso_total_brl)}</span><span class="metric-sub">${money(res.desembolso_unitario_brl)}/un.</span></div>
      <div class="metric-box"><span class="metric-label">Créditos do Regime</span><span class="metric-val">${money(res.creditos_recuperaveis_regime_brl)}</span><span class="metric-sub">ICMS/IPI/PIS/COFINS/IBS/CBS</span></div>
      <div class="metric-box"><span class="metric-label">Custo Efetivo Líquido</span><span class="metric-val">${money(res.custo_efetivo_total_brl)}</span><span class="metric-sub">${esc(String(res.multiplicador_sobre_fob).replace(".", ","))}× sobre FOB</span></div>
      <div class="metric-box"><span class="metric-label">Custo Unitário Efetivo</span><span class="metric-val">${money(res.custo_efetivo_unitario_brl)}/un.</span><span class="metric-sub">UF destino: ${esc(res.uf_destino)}</span></div>
    </div>

    <div style="margin:0.75rem 0;display:flex;gap:0.6rem;flex-wrap:wrap;">
      <button type="button" class="btn" data-handoff-difal="${esc(handoffPayload)}">
        Simular Margem de Revenda e DIFAL 4% →
      </button>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Memória em Cascata dos Tributos e Custos</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Rubrica</th>
            <th scope="col">Base / Alíquota</th>
            <th scope="col">Valor (R$)</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Valor FOB (${esc(res.moeda)})</td><td>Produto na origem</td><td class="mono">${money(res.valor_fob_brl)}</td></tr>
          <tr><td>(+) Frete Internacional</td><td>Incluso no valor aduaneiro</td><td class="mono">${money(res.frete_internacional_brl)}</td></tr>
          <tr><td>(+) Seguro Internacional</td><td>Incluso no valor aduaneiro</td><td class="mono">${money(res.seguro_internacional_brl)}</td></tr>
          <tr><td><strong>(=) Valor Aduaneiro (CIF)</strong></td><td>${usdFmt(res.valor_aduaneiro_usd)}</td><td class="mono"><strong>${money(res.valor_aduaneiro_brl)}</strong></td></tr>
          <tr><td>Spread &amp; IOF de Câmbio</td><td>Câmbio comercial no CNPJ</td><td class="mono">${money(res.custo_cambio_total_brl)} (Spread ${money(res.custo_spread_cambio_brl)} · IOF ${money(res.custo_iof_cambio_brl)})</td></tr>
          <tr><td>II — Imposto de Importação</td><td>${esc(pctFmt(res.aliquota_ii_aplicada_pct))} sobre CIF</td><td class="mono">${money(res.valor_ii_brl)}</td></tr>
          <tr><td>IPI — Produtos Industrializados</td><td>${esc(pctFmt(res.aliquota_ipi_aplicada_pct))} sobre (CIF + II)</td><td class="mono">${money(res.valor_ipi_brl)}</td></tr>
          <tr><td>PIS / COFINS-Importação</td><td>${esc(pctFmt(res.aliquota_pis_aplicada_pct))} / ${esc(pctFmt(res.aliquota_cofins_aplicada_pct))}</td><td class="mono">${money(res.valor_pis_importacao_brl)} / ${money(res.valor_cofins_importacao_brl)}</td></tr>
          <tr><td>COFINS-Imp. Adicional (sem crédito)</td><td>${esc(pctFmt(res.aliquota_cofins_adicional_aplicada_pct))} sobre CIF</td><td class="mono">${money(res.valor_cofins_adicional_brl)}</td></tr>
          <tr><td>AFRMM (8% frete marítimo) + TUM</td><td>Apenas modal marítimo</td><td class="mono">${money(res.valor_afrmm_brl)} + ${money(res.valor_tum_mercante_brl)}</td></tr>
          <tr><td>Taxa de Utilização Siscomex</td><td>Portaria ME nº 4.131/2021</td><td class="mono">${money(res.valor_taxa_siscomex_brl)}</td></tr>
          <tr><td>CBS / IBS-Importação (LC 214/2025)</td><td>Base ${money(res.base_calculo_ibs_cbs_brl)} · ${esc(pctFmt(res.aliquota_cbs_aplicada_pct))} / ${esc(pctFmt(res.aliquota_ibs_aplicada_pct))}</td><td class="mono">${money(res.valor_cbs_importacao_brl)} / ${money(res.valor_ibs_importacao_brl)}</td></tr>
          <tr><td>ICMS-Importação ("por dentro")</td><td>UF ${esc(res.uf_destino)} (${esc(pctFmt(res.aliquota_icms_total_uf_pct))}, base ${money(res.base_calculo_icms_brl)})</td><td class="mono">${money(res.valor_icms_importacao_brl)}</td></tr>
          <tr><td>Despesas Aduaneiras + Honorários</td><td>Armazenagem + despachante/frete interno</td><td class="mono">${money(res.despesas_aduaneiras_brl)} + ${money(res.honorarios_despachante_frete_interno_brl)}</td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Completo nos 5 Regimes Tributários</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Regime</th>
            <th scope="col">Desembolso</th>
            <th scope="col">Créditos na Entrada</th>
            <th scope="col">Custo Efetivo</th>
            <th scope="col">vs. Unificado</th>
            <th scope="col">Observação</th>
          </tr>
        </thead>
        <tbody>
          ${regimeRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

/**
 * Retorna true quando o código NCM informado pertence aos capítulos agroalimentares (01–24).
 * @param {string | null | undefined} ncmRaw
 * @returns {boolean}
 */
export function isAgroNcm(ncmRaw) {
  const digits = String(ncmRaw ?? "").replace(/\D/g, "");
  if (digits.length < 2) return false;
  const chapter = Number.parseInt(digits.slice(0, 2), 10);
  return Number.isFinite(chapter) && chapter >= 1 && chapter <= 24;
}

export function renderExportacaoProdutosResults(res) {
  const pctFmt = (val) => `${money(val ?? "0.00").replace(/^(-?)R\$\s*/, "$1")}%`;
  const usdFmt = (val) => money(val).replace(/^(-?)R\$\s*/, "$1US$ ");
  const isSimples =
    res.regime_tributario === "me_simples_unificado" ||
    res.regime_tributario === "me_simples_hibrido";
  const modLabel =
    res.modalidade_efetiva === "exporta_facil"
      ? "Exporta Fácil / Remessa Expressa"
      : "DU-E Formal (Portal Único Siscomex)";
  const radarLabel =
    res.radar_status === "dispensado_exporta_facil"
      ? "Dispensado (Exporta Fácil / Remessa Expressa)"
      : "Obrigatório — Sem limite de valor para exportar";
  const faseLabels = {
    legado_2026: "Legado 2026 (ICMS/IPI/PIS/COFINS)",
    transicao_2027: "Transição 2027 (IBS/CBS alíquota zero na saída)",
    pleno_2033: "Pleno 2033 (Dual-IVA alíquota zero)",
  };
  const anuentesBadges = (res.orgaos_anuentes ?? [])
    .map((org) => `<span class="badge badge-amber">${esc(org)}</span>`)
    .join(" ");
  const ncmSugestoes = Array.isArray(res.ncm_sugestoes) ? res.ncm_sugestoes : [];
  const sugestoesHtml =
    ncmSugestoes.length > 0
      ? `<div style="margin-top:0.25rem;font-size:0.84rem;">Sugestões próximas: ${ncmSugestoes
          .slice(0, 3)
          .map((s) => `<span class="mono">${esc(s.ncm_formatado)}</span> (${esc(s.descricao)})`)
          .join(" · ")}</div>`
      : "";
  const ncmBanner = res.ncm_encontrado
    ? `<div class="alert-box blue">
        <strong>NCM identificada:</strong> <span class="mono">${esc(res.ncm_encontrado.ncm_formatado)}</span>
        — ${esc(res.ncm_encontrado.descricao)} ${anuentesBadges}
        <div style="margin-top:0.25rem;font-size:0.86rem;">${esc(res.ncm_encontrado.observacao)}</div>
      </div>`
    : `<div class="alert-box amber">
        <strong>Sem NCM selecionada no catálogo offline (50 NCMs):</strong> simulando imunidades e créditos sem alertas específicos de LPCO/anuentes.
        ${sugestoesHtml}
      </div>`;

  const ncmRef = res.ncm_encontrado?.ncm ?? res.ncm_consultado ?? "";
  const agroCrossLinkBanner = isAgroNcm(ncmRef)
    ? `<div class="alert-box green">
        <strong>Produto agroalimentar (NCM Cap. 01–24) — Produtor Rural ou Agroindústria?</strong>
        Compare operar ou exportar como produtor Pessoa Física vs. PJ rural no
        <a href="https://vstiago.github.io/campo-br/pf-vs-pj-rural/">PF vs. PJ Rural</a>,
        confira o corte de R$ 3,6 mi na
        <a href="https://vstiago.github.io/campo-br/reforma-rural/">Reforma Rural (LC 214)</a>
        e avalie o <a href="https://vstiago.github.io/campo-br/funrural/">FUNRURAL 2027 (campo-br) →</a>
      </div>`
    : "";

  let tetoBlock = "";
  if (res.regime_tributario === "mei") {
    const tetoBannerCls = res.excede_teto_mei ? "red" : "green";
    tetoBlock = `<div class="alert-box ${tetoBannerCls}">
        <strong>Teto global do MEI (sem adicional de exportação):</strong>
        Interno (${money(res.faturamento_mercado_interno_12m_brl)}) + Exportação projetada (${money(res.receita_exportacao_anual_projetada_brl)})
        = <strong class="mono">${money(res.faturamento_global_anual_projetado_brl)}</strong>.
      </div>`;
  } else if (isSimples) {
    const tetoBannerCls =
      res.excede_teto_interno_simples || res.excede_teto_exportacao_simples ? "amber" : "green";
    tetoBlock = `<div class="alert-box ${tetoBannerCls}">
        <strong>Teto adicional do Simples para exportação (LC 123 art. 3º § 14):</strong>
        Interno <span class="mono">${money(res.faturamento_mercado_interno_12m_brl)}</span> +
        Exportação <span class="mono">${money(res.receita_exportacao_anual_projetada_brl)}</span>
        (teto adicional exclusivo de <span class="mono">${money(res.teto_adicional_exportacao_simples_brl)}</span>).
      </div>`;
  } else {
    const limiteRegime =
      res.regime_tributario === "lucro_presumido"
        ? "limite anual de R$ 78 mi (interno + exportação)"
        : "sem teto legal de faturamento anual";
    tetoBlock = `<div class="alert-box blue">
        <strong>Limite do regime selecionado (${res.regime_tributario === "lucro_presumido" ? "Lucro Presumido" : "Lucro Real"}):</strong>
        Receita global projetada de <strong class="mono">${money(res.faturamento_global_anual_projetado_brl)}</strong>
        (${limiteRegime}; não se aplica o teto de R$ 4,8 mi do Simples Nacional).
      </div>`;
  }

  const reintegraC = toCents(res.estimativa_reintegra_brl ?? "0.00");
  const drawbackC = toCents(res.estimativa_economia_drawback_brl ?? "0.00");
  const incItems = [];
  if (reintegraC > 0n) {
    incItems.push(
      `Reintegra (0,1% industrial): <strong class="mono">${money(res.estimativa_reintegra_brl)}</strong>`,
    );
  }
  if (drawbackC > 0n) {
    incItems.push(
      `Drawback (estimativa ~35% sobre insumos importados): <strong class="mono">${money(res.estimativa_economia_drawback_brl)}</strong>`,
    );
  }
  const incentivosBlock =
    incItems.length > 0
      ? `<div class="alert-box green">
          <strong>Incentivos potenciais separados (fora da margem base):</strong>
          ${incItems.join(" · ")}.
        </div>`
      : "";

  const regimeRows = (res.comparativo_regimes ?? [])
    .map((row) => {
      const isSelected = row.regime === res.regime_tributario;
      const isBest = row.regime === res.regime_maior_margem;
      const econC = toCents(row.economia_vs_venda_interna_brl);
      const absEconStr =
        econC < 0n
          ? money(`${-econC / 100n}.${String(-econC % 100n).padStart(2, "0")}`)
          : money(row.economia_vs_venda_interna_brl);
      const econLabel =
        econC > 0n
          ? `<span class="badge badge-green">${absEconStr}</span>`
          : econC < 0n
            ? `<span class="badge badge-amber">-${absEconStr}</span>`
            : "R$ 0,00";
      return `
        <tr${isSelected ? ' style="background:var(--civic-green-soft);"' : ""}>
          <td>
            <strong>${esc(row.rotulo)}</strong>
            ${isSelected ? '<br/><span class="badge badge-blue">Selecionado</span>' : ""}
            ${isBest ? '<br/><span class="badge badge-green">Maior margem</span>' : ""}
          </td>
          <td class="mono">${money(row.tributos_exportacao_brl)}<br/><span style="font-size:0.75rem;">${esc(pctFmt(row.carga_tributaria_efetiva_pct))} sobre FOB</span></td>
          <td class="mono">${money(row.creditos_insumos_recuperaveis_brl)}</td>
          <td class="mono"><strong>${money(row.receita_liquida_operacao_brl)}</strong><br/>${esc(pctFmt(row.margem_liquida_operacao_pct))}</td>
          <td>${econLabel}</td>
          <td style="font-size:0.84rem;">${esc(row.observacao)}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <h2 class="card-title">Simulação de Exportação de Produtos</h2>
    <div class="alert-box blue">
      <strong>Modalidade:</strong> ${esc(modLabel)} ·
      <strong>Radar Siscomex:</strong> ${esc(radarLabel)} ·
      <strong>Fase:</strong> ${esc(faseLabels[res.fase_reforma_efetiva] || res.fase_reforma_efetiva)} ·
      <strong>IOF Câmbio:</strong> <span class="badge badge-green">0% (Alíquota zero)</span>
    </div>
    ${ncmBanner}
    ${agroCrossLinkBanner}
    ${tetoBlock}
    ${incentivosBlock}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Valor FOB (${esc(res.moeda)})</span><span class="metric-val">${money(res.valor_fob_brl)}</span><span class="metric-sub">${usdFmt(res.valor_fob_usd)}</span></div>
      <div class="metric-box"><span class="metric-label">Recebimento Líquido Câmbio</span><span class="metric-val">${money(res.valor_liquido_cambio_brl)}</span><span class="metric-sub">Custo câmbio: ${money(res.custo_cambio_total_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Tributos na Exportação</span><span class="metric-val">${money(res.tributos_exportacao_brl)}</span><span class="metric-sub">${esc(pctFmt(res.carga_tributaria_efetiva_pct))} do FOB</span></div>
      <div class="metric-box"><span class="metric-label">Economia vs. Mercado Interno</span><span class="metric-val">${money(res.economia_imunidades_operacao_brl)}</span><span class="metric-sub">Interno eq.: ${money(res.tributos_venda_interna_equivalente_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Créditos de Insumos</span><span class="metric-val">${money(res.creditos_insumos_recuperaveis_brl)}</span><span class="metric-sub">Segregação DAS: ${isSimples ? esc(pctFmt(res.fracao_segregada_pgdas_pct)) : "N/A"}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro Líquido da Operação</span><span class="metric-val">${money(res.lucro_operacional_liquido_brl)}</span><span class="metric-sub">${esc(pctFmt(res.margem_liquida_pct))} · ${money(res.lucro_unitario_brl)}/un.</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Demonstrativo Financeiro da Exportação</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Rubrica</th>
            <th scope="col">Detalhe</th>
            <th scope="col">Valor (R$)</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Valor FOB (${esc(res.moeda)})</td><td>${usdFmt(res.valor_fob_usd)}</td><td class="mono">${money(res.valor_fob_brl)}</td></tr>
          <tr><td>(-) Spread &amp; Tarifa de Câmbio</td><td>IOF de câmbio = R$ 0,00 (alíquota zero) · Spread ${money(res.custo_spread_cambio_brl)} · Tarifa ${money(res.tarifa_fechamento_cambio_brl)}</td><td class="mono">${money(res.custo_cambio_total_brl)}</td></tr>
          <tr><td>(=) Líquido Fechado no Câmbio</td><td>Recebido na conta PJ</td><td class="mono"><strong>${money(res.valor_liquido_cambio_brl)}</strong></td></tr>
          <tr><td>(-) Custo Mercadoria / Insumos</td><td>Base para créditos do regime</td><td class="mono">${money(res.custo_mercadoria_insumos_brl)}</td></tr>
          <tr><td>(-) Logística &amp; Despacho</td><td>Frete/embalagem/despachante</td><td class="mono">${money(res.despesas_exportacao_logistica_brl)}</td></tr>
          <tr><td>(-) Tributos Devidos na Exportação</td><td>IRPJ/CSLL ou DAS segregado</td><td class="mono">${money(res.tributos_exportacao_brl)}</td></tr>
          <tr><td>(+) Créditos de Insumos Recuperáveis</td><td>Mantidos mesmo na saída imune</td><td class="mono">${money(res.creditos_insumos_recuperaveis_brl)}</td></tr>
          <tr><td><strong>(=) Lucro Operacional Líquido</strong></td><td>Margem ${esc(pctFmt(res.margem_liquida_pct))} (${money(res.lucro_unitario_brl)}/un.)</td><td class="mono"><strong>${money(res.lucro_operacional_liquido_brl)}</strong></td></tr>
        </tbody>
      </table>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo nos 5 Regimes Tributários</h3>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Regime</th>
            <th scope="col">Tributos Exp.</th>
            <th scope="col">Créditos Insumos</th>
            <th scope="col">Lucro Líquido</th>
            <th scope="col">Econ. vs. Interno</th>
            <th scope="col">Observação</th>
          </tr>
        </thead>
        <tbody>
          ${regimeRows}
        </tbody>
      </table>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

