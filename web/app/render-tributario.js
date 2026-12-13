import { toCents } from "../engine/core.js";
import { esc, money, renderAlertsAndFooter } from "./dom.js";

export function renderIrpfMeiResults(res) {
  const obrigBanner = res.obrigado_declarar_irpf
    ? `<div class="alert-box amber"><strong>DIRPF obrigatória no CPF:</strong> ${res.motivos_obrigatoriedade.map(esc).join(" ")}</div>`
    : `<div class="alert-box green"><strong>Dispensado da DIRPF pelos limites de renda anuais</strong> (mantenha apenas a entrega obrigatória da DASN-SIMEI do CNPJ até 31/05).</div>`;

  return `
    <h2 class="card-title">MEI no IRPF (Lucro Isento vs. Tributável)</h2>
    ${obrigBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Lucro líquido MEI</span><span class="metric-val">${money(res.lucro_liquido_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela isenta (${esc(res.percentual_presuncao_isenta_pct)}%)</span><span class="metric-val">${money(res.parcela_isenta_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela tributável MEI</span><span class="metric-val">${money(res.parcela_tributavel_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Redução Lei 15.270</span><span class="metric-val">${money(res.reducao_lei_15270)}</span></div>
      <div class="metric-box"><span class="metric-label">IRPF anual devido</span><span class="metric-val">${money(res.irpf_anual_devido)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia c/ contabilidade</span><span class="metric-val">${money(res.economia_escrituracao_contabil)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Detalhamento do Ajuste Anual &amp; Contabilidade</h3>
    <table class="data-table">
      <tbody>
        <tr><td>Total de rendimentos tributáveis no CPF</td><td class="mono">${money(res.total_rendimentos_tributaveis)}</td></tr>
        <tr><td>Melhor modelo de declaração / dedução</td><td>${esc(res.melhor_modelo_declaracao)} (${money(res.deducao_aplicada)})</td></tr>
        <tr><td>Base de cálculo IRPF → Imposto tabela</td><td class="mono">${money(res.base_calculo_irpf)} → ${money(res.imposto_tabela_progressiva)}</td></tr>
        <tr><td>IRPF sem contabilidade formal vs. com escrituração</td><td class="mono">${money(res.irpf_sem_escrituracao_contabil)} vs. ${money(res.irpf_com_escrituracao_contabil)}</td></tr>
        <tr><td>Alíquota efetiva IRPF / Escrituração compensa?</td><td class="mono">${esc(res.aliquota_efetiva_irpf_pct)}% | ${res.escrituracao_contabil_compensa ? "Sim (compensa)" : "Não / Indiferente"}</td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderFatorRResults(res) {
  const cv = res.cenario_anexo_v;
  const ciii = res.cenario_anexo_iii_otimo;
  const recBanner = res.fator_r_compensa
    ? `<div class="alert-box green"><strong>Anexo III com Fator R >= 28% compensa!</strong> Pró-labore ótimo de <strong>${money(res.pro_labore_otimo_mensal)}/mês</strong> gera economia líquida de <strong>${money(res.economia_mensal_fator_r)}/mês</strong> (<strong>${money(res.economia_anual_fator_r)}/ano</strong>) frente ao Anexo V.</div>`
    : `<div class="alert-box amber"><strong>Manter Anexo V é mais econômico nesta faixa:</strong> o aumento de pró-labore necessário eleva INSS/IRRF acima da redução do DAS (diferença de ${money(res.diferenca_carga_mensal_iii_menos_v)}/mês).</div>`;

  return `
    <h2 class="card-title">Otimizador Fator R &amp; Pró-Labore (ME — Anexo V → III)</h2>
    ${recBanner}
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pró-labore ótimo/mês</span><span class="metric-val">${money(res.pro_labore_otimo_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia mensal</span><span class="metric-val">${money(res.economia_mensal_fator_r)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia anual</span><span class="metric-val">${money(res.economia_anual_fator_r)}</span></div>
      <div class="metric-box"><span class="metric-label">Fator R atual (FS12)</span><span class="metric-val">${esc(res.fator_r_atual_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Gap na folha 12m</span><span class="metric-val">${money(res.gap_folha_12m)}</span></div>
      <div class="metric-box"><span class="metric-label">IRRF no pró-labore ótimo</span><span class="metric-val">${money(ciii.irrf_mensal)}</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Mensal: Anexo V vs. Anexo III (Otimizado)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Rubrica mensal</th>
          <th>Anexo V (sem Fator R)</th>
          <th>Anexo III (Fator R ≥ 28%)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Alíquota nominal → efetiva Simples</td><td class="mono">${esc(cv.aliquota_nominal_pct)}% → ${esc(cv.aliquota_efetiva_simples_pct)}%</td><td class="mono">${esc(ciii.aliquota_nominal_pct)}% → ${esc(ciii.aliquota_efetiva_simples_pct)}%</td></tr>
        <tr><td>DAS mensal (PGDAS-D)</td><td class="mono">${money(cv.das_mensal)}</td><td class="mono">${money(ciii.das_mensal)}</td></tr>
        <tr><td>Pró-labore do sócio</td><td class="mono">${money(cv.pro_labore_mensal)}</td><td class="mono">${money(ciii.pro_labore_mensal)}</td></tr>
        <tr><td>INSS sobre pró-labore (11% até o teto)</td><td class="mono">${money(cv.inss_pro_labore_mensal)}</td><td class="mono">${money(ciii.inss_pro_labore_mensal)}</td></tr>
        <tr><td>IRRF tabela → Redução Lei 15.270 → IRRF</td><td class="mono">${money(cv.imposto_irrf_tabela_mensal)} − ${money(cv.reducao_irrf_lei_15270)} = ${money(cv.irrf_mensal)}</td><td class="mono">${money(ciii.imposto_irrf_tabela_mensal)} − ${money(ciii.reducao_irrf_lei_15270)} = ${money(ciii.irrf_mensal)}</td></tr>
        <tr><td><strong>Carga tributária total mensal</strong></td><td class="mono"><strong>${money(cv.carga_tributaria_total_mensal)}</strong> (${esc(cv.aliquota_carga_total_efetiva_pct)}%)</td><td class="mono"><strong>${money(ciii.carga_tributaria_total_mensal)}</strong> (${esc(ciii.aliquota_carga_total_efetiva_pct)}%)</td></tr>
        <tr><td>Carga total anual (×12)</td><td class="mono">${money(cv.carga_tributaria_total_anual)}</td><td class="mono">${money(ciii.carga_tributaria_total_anual)}</td></tr>
        <tr><td>Líquido disponível ao sócio (salário + lucro)</td><td class="mono">${money(cv.liquido_disponivel_socio_mensal)}</td><td class="mono">${money(ciii.liquido_disponivel_socio_mensal)}</td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderPrevidenciaMeiResults(res) {
  const qsMap = {
    ativo_em_dia: ["green", "Qualidade de segurado ATIVA (contribuições em dia)"],
    periodo_de_graca: [
      "amber",
      `Em PERÍODO DE GRAÇA (restam ${res.meses_restantes_periodo_graca} de ${res.periodo_graca_max_meses} meses)`,
    ],
    perda_qualidade_segurado: [
      "red",
      "QUALIDADE DE SEGURADO PERDIDA (auxílios e pensão bloqueados até cumprir metade da carência em dia)",
    ],
    sem_contribuicoes_validas: ["red", "Sem contribuições válidas informadas"],
  };
  const [qsCls, qsText] = qsMap[res.status_qualidade_segurado] || ["blue", res.status_qualidade_segurado];

  const statusBadgeMap = {
    elegivel: '<span class="badge badge-green">Elegível</span>',
    em_carencia: '<span class="badge badge-amber">Em carência</span>',
    sem_qualidade_segurado: '<span class="badge badge-red">Sem qualidade</span>',
    requer_idade_e_ou_carencia: '<span class="badge badge-blue">Idade/Carência</span>',
    requer_complementacao_gps_1910: '<span class="badge badge-amber">Requer GPS 1910</span>',
  };

  const rowsHtml = (res.beneficios ?? [])
    .map(
      (b) => `
      <tr>
        <td><strong>${esc(b.nome)}</strong><div style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.15rem;">${esc(b.observacao)}</div></td>
        <td class="mono">${b.carencia_exigida_meses}m (faltam ${b.meses_faltantes_carencia}m)</td>
        <td>${statusBadgeMap[b.status] || esc(b.status)}</td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Previdência do MEI, Carências &amp; Complementação GPS ${esc(res.codigo_gps_complementacao)}</h2>
    <div class="alert-box ${qsCls}"><strong>Qualidade de Segurado:</strong> ${esc(qsText)}.</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">INSS no DAS (${esc(res.aliquota_das_inss_pct)}%)</span><span class="metric-val">${money(res.inss_das_mensal)}</span></div>
      <div class="metric-box"><span class="metric-label">GPS ${esc(res.codigo_gps_complementacao)} (+${esc(res.aliquota_gps_complementacao_pct)}%)</span><span class="metric-val">${money(res.gps_1910_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Total mensal (20% SM)</span><span class="metric-val">${money(res.inss_total_mensal_com_complementacao)}</span></div>
      <div class="metric-box"><span class="metric-label">GPS acumulada (${res.meses_a_complementar_gps_1910}m)</span><span class="metric-val">${money(res.gps_1910_total_principal_estimado)}</span></div>
      <div class="metric-box"><span class="metric-label">Base benefício MEI</span><span class="metric-val">${money(res.valor_beneficio_base_somente_mei)}</span></div>
      <div class="metric-box"><span class="metric-label">Aposentadoria por idade</span><span class="metric-val">${res.idade_minima_aposentadoria}a / ${res.carencia_aposentadoria_idade_meses}m</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Matriz de Benefícios &amp; Carências INSS</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Benefício</th>
          <th>Carência / Faltante</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderReformaTributariaResults(res) {
  const cu = res.cenario_unificado_das;
  const ch = res.cenario_hibrido_fora_das;
  const recMap = {
    simples_hibrido_fora_das: [
      "green",
      `Regime Híbrido (por fora do DAS) É MAIS ECONÔMICO diretamente: gera economia própria de ${money(toCents(cu.custo_total_empresa_mensal) - toCents(ch.custo_total_empresa_mensal))}/mês e transfere ${money(res.credito_extra_b2b_hibrido_mensal)}/mês de crédito extra aos clientes B2B.`,
    ],
    avaliar_renegociacao_b2b: [
      "blue",
      `Avaliar Regime Híbrido c/ Renegociação B2B: seu custo sobe ${money(res.diferenca_custo_empresa_mensal_hibrido_menos_unificado)}/mês, mas o cliente PJ ganha ${money(res.credito_extra_b2b_hibrido_mensal)}/mês de crédito extra (saldo competitivo positivo de +${money(res.saldo_competitivo_b2b_mensal)}/mês).`,
    ],
    simples_unificado_das: [
      "amber",
      `Permanecer no Simples Unificado (Dentro do DAS): menor carga tributária total (${money(cu.custo_total_empresa_mensal)}/mês vs. ${money(ch.custo_total_empresa_mensal)}/mês no Híbrido) e menos custo acessório contábil.`,
    ],
  };
  const [recCls, recText] = recMap[res.regime_recomendado] || ["blue", res.regime_recomendado];

  return `
    <h2 class="card-title">Reforma Tributária ME: Unificado (DAS) vs. Híbrido (IBS/CBS)</h2>
    <div class="alert-box ${recCls}"><strong>Recomendação:</strong> ${esc(recText)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">DAS cheio / Fração subst.</span><span class="metric-val">${esc(res.aliquota_efetiva_das_cheio_pct)}% (${esc(res.fracao_das_substituida_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">IVA externo (IBS+CBS)</span><span class="metric-val">${esc(res.aliquota_iva_externa_utilizada_pct)}%</span></div>
      <div class="metric-box"><span class="metric-label">Diferença custo ME</span><span class="metric-val">${money(res.diferenca_custo_empresa_mensal_hibrido_menos_unificado)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Crédito extra p/ B2B</span><span class="metric-val">${money(res.credito_extra_b2b_hibrido_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Saldo competitivo B2B</span><span class="metric-val">${money(res.saldo_competitivo_b2b_mensal)}/mês</span></div>
      <div class="metric-box"><span class="metric-label">Saldo competitivo anual</span><span class="metric-val">${money(res.saldo_competitivo_b2b_anual)}/ano</span></div>
    </div>
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Comparativo Mensal Lado a Lado (Faturamento ${money(res.faturamento_mensal)})</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Indicador mensal</th>
          <th>Unificado (Dentro do DAS)</th>
          <th>Híbrido (IBS/CBS por fora)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>DAS mensal devido (PGDAS-D)</td><td class="mono">${money(cu.das_mensal)}</td><td class="mono">${money(ch.das_mensal)}</td></tr>
        <tr><td>IBS/CBS débito s/ vendas (${esc(res.aliquota_iva_externa_utilizada_pct)}%)</td><td class="mono">Incluso no DAS</td><td class="mono">${money(ch.ibs_cbs_debito_mensal)}</td></tr>
        <tr><td>(-) Crédito IBS/CBS s/ insumos (${money(res.base_insumos_com_credito_mensal)})</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.ibs_cbs_credito_insumos_mensal)}</td></tr>
        <tr><td>IBS/CBS líquido a recolher por fora</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.ibs_cbs_liquido_mensal)}</td></tr>
        <tr><td>Custo contábil/ERP extra</td><td class="mono">R$ 0,00</td><td class="mono">${money(ch.custo_contabilidade_extra_mensal)}</td></tr>
        <tr><td><strong>Custo tributário + acessório total/mês</strong></td><td class="mono"><strong>${money(cu.custo_total_empresa_mensal)}</strong> (${esc(cu.carga_efetiva_empresa_pct)}%)</td><td class="mono"><strong>${money(ch.custo_total_empresa_mensal)}</strong> (${esc(ch.carga_efetiva_empresa_pct)}%)</td></tr>
        <tr><td>Custo anual (×12)</td><td class="mono">${money(cu.custo_total_empresa_anual)}</td><td class="mono">${money(ch.custo_total_empresa_anual)}</td></tr>
        <tr><td>Crédito transferido ao cliente B2B (${money(res.receita_b2b_mensal)})</td><td class="mono">${money(cu.credito_gerado_cliente_b2b_mensal)} (${esc(cu.aliquota_credito_transferido_b2b_pct)}%)</td><td class="mono">${money(ch.credito_gerado_cliente_b2b_mensal)} (${esc(ch.aliquota_credito_transferido_b2b_pct)}%)</td></tr>
        <tr><td>Custo líquido efetivo para o cliente B2B</td><td class="mono">${money(cu.custo_liquido_cliente_b2b_mensal)}</td><td class="mono">${money(ch.custo_liquido_cliente_b2b_mensal)}</td></tr>
      </tbody>
    </table>
    <div class="alert-box blue">
      <strong>Janelas semestrais de opção (Res. CGSN nº 190/2026 art. 40-D):</strong><br/>
      • 1º Semestre: ${esc(res.janela_opcao_1_semestre)}<br/>
      • 2º Semestre: ${esc(res.janela_opcao_2_semestre)}
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderExportacaoServicosResults(res) {
  const porteLabel = {
    mei: "MEI (DAS fixo)",
    me_anexo_3: "Microempresa - Anexo III (Fator R >= 28%)",
    me_anexo_5: "Microempresa - Anexo V",
  }[res.porte] || res.porte;

  let verdictCls = "green";
  let verdictMsg = `Líquido estimado no bolso de ${money(res.valor_liquido_mensal_brl)}/mês (${money(res.valor_liquido_anual_brl)}/ano), com DAS de exportação de ${esc(res.aliquota_efetiva_exportacao_pct)}% e carga total combinada de ${esc(res.carga_total_combinada_pct)}%.`;
  if (res.porte === "mei" && res.ocupacao_vedada_mei) {
    verdictCls = "red";
    verdictMsg = `Atividade vedada ao MEI pelo Anexo XI! Mesmo com liquidez mensal simulada de ${money(res.valor_liquido_mensal_brl)}, migre para ME (SLU/LTDA) no Anexo III com Fator R >= 28%.`;
  } else if (res.excede_teto_enquadramento) {
    verdictCls = "red";
    verdictMsg = `Receita anual (${money(res.receita_bruta_anual_brl)}) excede o teto de ${money(res.teto_anual_aplicavel)} para ${porteLabel}. Líquido simulado: ${money(res.valor_liquido_mensal_brl)}/mês.`;
  } else if (!res.resultado_verificado_no_exterior) {
    verdictCls = "amber";
    verdictMsg = `Sem isenção de exportação (resultado no Brasil): alíquota efetiva cheia de ${esc(res.aliquota_efetiva_exportacao_pct)}% e líquido de ${money(res.valor_liquido_mensal_brl)}/mês (carga total ${esc(res.carga_total_combinada_pct)}%).`;
  }

  const vedacaoHtml =
    res.ocupacao_vedada_mei && res.ocupacao_vedada_motivo
      ? `<div class="alert-box ${res.porte === "mei" ? "red" : "blue"}"><strong>Enquadramento CNAE / Anexo XI:</strong> ${esc(res.ocupacao_vedada_motivo)}</div>`
      : "";

  return `
    <h2 class="card-title">Exportação de Serviços MEI &amp; ME (${esc(res.moeda)} → BRL)</h2>
    <div class="alert-box ${verdictCls}"><strong>Diagnóstico (${esc(porteLabel)}):</strong> ${esc(verdictMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Receita bruta/mês</span><span class="metric-val">${money(res.receita_bruta_mensal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Creditado pós-câmbio</span><span class="metric-val">${money(res.valor_creditado_conta_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">DAS exportação/mês</span><span class="metric-val">${money(res.das_com_isencao_exportacao_mensal)} (${esc(res.aliquota_efetiva_exportacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia tributária/ano</span><span class="metric-val">${money(res.economia_tributaria_exportacao_anual)}</span></div>
      <div class="metric-box"><span class="metric-label">Líquido no bolso/mês</span><span class="metric-val">${money(res.valor_liquido_mensal_brl)}</span></div>
      <div class="metric-box"><span class="metric-label">Carga combinada total</span><span class="metric-val">${esc(res.carga_total_combinada_pct)}%</span></div>
    </div>
    ${vedacaoHtml}
    <h3 style="margin:0.8rem 0 0.3rem;font-size:0.96rem;">Detalhamento Cambial, PGDAS-D &amp; Líquido Mensal</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Componente</th>
          <th>Detalhe / Base</th>
          <th>Valor</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Faturamento bruto convertido</td><td>${esc(res.moeda)} ${esc(res.valor_mensal_moeda_estrangeira)} × R$ ${esc(res.cotacao_cambio)}</td><td class="mono">${money(res.receita_bruta_mensal_brl)} (${money(res.receita_bruta_anual_brl)}/ano)</td></tr>
        <tr><td>(-) Spread cambial + Tarifa + IOF</td><td>IOF ${money(res.custo_iof_cambio_mensal)} | Tarifa ${money(res.tarifa_fixa_remessa_brl)} | Spread ${money(res.custo_spread_cambio_mensal)}</td><td class="mono">${money(res.custo_cambial_total_mensal)}</td></tr>
        <tr><td>(=) Valor creditado em conta BRL</td><td>Receita bruta menos custos de câmbio</td><td class="mono">${money(res.valor_creditado_conta_brl)}</td></tr>
        <tr><td>DAS doméstico (sem segregação)</td><td>Alíquota efetiva ${esc(res.aliquota_efetiva_domestica_pct)}%</td><td class="mono">${money(res.das_sem_isencao_exportacao_mensal)}</td></tr>
        <tr><td>(-) Isenção ISS/PIS/COFINS exportação</td><td>Fração isenta: ${esc(res.fracao_das_isenta_exportacao_pct)}% (${res.resultado_verificado_no_exterior ? "resultado no exterior" : "sem isenção"})</td><td class="mono">-${money(res.economia_tributaria_exportacao_mensal)}/mês</td></tr>
        <tr><td>DAS devido na exportação</td><td>Alíquota efetiva exportação: ${esc(res.aliquota_efetiva_exportacao_pct)}%</td><td class="mono">${money(res.das_com_isencao_exportacao_mensal)}</td></tr>
        <tr><td>Pró-labore / INSS / IRRF</td><td>Pró-labore ${money(res.pro_labore_utilizado_mensal)} | INSS ${money(res.inss_pro_labore_mensal)} | IRRF ${money(res.irrf_pro_labore_mensal)}</td><td class="mono">${money(res.tributos_totais_mensais)} (tributos totais)</td></tr>
        <tr><td>Contabilidade / ERP aplicada</td><td>Custo operacional informado</td><td class="mono">${money(res.custo_contabilidade_aplicado)}</td></tr>
        <tr><td>Teto anual aplicável (${esc(porteLabel)})</td><td>${res.excede_teto_enquadramento ? "EXCEDE O TETO" : "Dentro do teto"}</td><td class="mono">${money(res.teto_anual_aplicavel)}</td></tr>
        <tr><td><strong>Líquido disponível no bolso</strong></td><td><strong>Carga combinada total: ${esc(res.carga_total_combinada_pct)}%</strong></td><td class="mono"><strong>${money(res.valor_liquido_mensal_brl)}/mês (${money(res.valor_liquido_anual_brl)}/ano)</strong></td></tr>
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}


export function renderSegregacaoPgdasResults(res) {
  const hasEcon = toCents(res.economia_mensal) > 0n;
  const verdictCls = hasEcon ? "green" : "amber";
  const verdictMsg = hasEcon
    ? `ECONOMIA IDENTIFICADA: ${money(res.economia_mensal)}/mês (${money(res.economia_anual)}/ano, -${esc(res.reducao_carga_pct)}% no DAS) e potencial líquido retroativo de ${money(res.recuperacao_liquida_estimada)} em ${esc(res.meses_retroativos_recuperacao)} meses.`
    : "Sem redução aplicável para a combinação de Anexo e parcelas informadas.";

  const rowsHtml = (res.parcelas ?? [])
    .map(
      (p) => `
      <tr>
        <td><strong>${esc(p.descricao)}</strong><br/><span class="badge ${p.aplicavel_ao_anexo ? "badge-blue" : "badge-amber"}">${p.aplicavel_ao_anexo ? "Segregável neste Anexo" : "Não segregável neste Anexo"}</span></td>
        <td class="mono">${money(p.receita_mensal)}</td>
        <td class="mono">${esc(p.reducao_reparticao_pct)}%</td>
        <td class="mono">${money(p.das_sem_segregacao_mensal)}</td>
        <td class="mono">${money(p.das_com_segregacao_mensal)} (${esc(p.aliquota_efetiva_parcela_pct)}%)</td>
        <td class="mono"><strong>${money(p.economia_mensal)}</strong></td>
      </tr>`,
    )
    .join("");

  return `
    <h2 class="card-title">Segregação PGDAS-D (${esc(res.anexo.replace("_", " ").toUpperCase())} • Faixa ${esc(res.faixa_simples)})</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">PIS/COFINS na faixa: ${esc(res.reparticao_pis_cofins_pct)}%</span>
      <span class="badge badge-blue">ICMS/ISS na faixa: ${esc(res.reparticao_icms_iss_pct)}%</span>
      <span class="badge ${res.acima_sublimite_iss_icms ? "badge-amber" : "badge-green"}">${res.acima_sublimite_iss_icms ? "Acima do Sublimite (ICMS/ISS fora do DAS)" : "Dentro do Sublimite"}</span>
    </div>
    <div class="alert-box ${verdictCls}"><strong>Diagnóstico PGDAS-D:</strong> ${esc(verdictMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">DAS cheio sem segregação</span><span class="metric-val">${money(res.das_sem_segregacao_mensal)} (${esc(res.aliquota_efetiva_sem_segregacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">DAS segregado/mês</span><span class="metric-val">${money(res.das_com_segregacao_mensal)} (${esc(res.aliquota_efetiva_com_segregacao_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia mensal / anual</span><span class="metric-val">${money(res.economia_mensal)} (${money(res.economia_anual)}/ano)</span></div>
      <div class="metric-box"><span class="metric-label">Recuperação ${esc(res.meses_retroativos_recuperacao)}m (bruta)</span><span class="metric-val">${money(res.recuperacao_bruta_retroativa)}</span></div>
      <div class="metric-box"><span class="metric-label">Honorários estimados</span><span class="metric-val">${money(res.honorarios_recuperacao_estimados)}</span></div>
      <div class="metric-box"><span class="metric-label">Recuperação líquida est.</span><span class="metric-val">${money(res.recuperacao_liquida_estimada)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Detalhamento por Parcela de Receita</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Parcela</th>
          <th>Receita/mês</th>
          <th>Redução DAS</th>
          <th>DAS cheio</th>
          <th>DAS segregado</th>
          <th>Economia/mês</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Texto Pronto para o Contador (Auditoria PGDAS-D / NCM)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-seg-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="10" aria-label="Texto pronto para o contador sobre segregação PGDAS-D">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderSimplesVsPresumidoResults(res) {
  const sn = res.simples_nacional;
  const lp = res.lucro_presumido;
  const recLabel =
    res.regime_recomendado === "simples_nacional"
      ? `Simples Nacional (${sn.anexo_aplicado.replace("_", " ").toUpperCase()})`
      : res.regime_recomendado === "lucro_presumido"
        ? "Lucro Presumido"
        : "Empate Técnico";
  const bannerCls =
    !sn.elegivel
      ? "amber"
      : res.regime_recomendado === "simples_nacional"
        ? "green"
        : "blue";
  const bannerMsg = !sn.elegivel
    ? `RBT12 acima do teto do Simples (R$ 4,8M): enquadramento indicado no Lucro Presumido (${money(lp.custo_total_mensal)}/mês).`
    : res.regime_recomendado === "empate_tecnico"
      ? `Empate técnico no custo total mensal (${money(sn.custo_total_mensal)}/mês).`
      : `${recLabel} economiza ${money(res.economia_mensal_melhor_regime)}/mês (${money(res.economia_anual_melhor_regime)}/ano).`;

  const eqText =
    res.ponto_equilibrio_folha_receita_pct !== null
      ? `${esc(res.ponto_equilibrio_folha_receita_pct)}%`
      : "N/A";
  const anexoBadge =
    sn.anexo_aplicado === "anexo_4"
      ? '<span class="badge badge-amber">Anexo IV: CPP 20% + RAT fora do DAS (Isento de 5,8% Terceiros)</span>'
      : `<span class="badge badge-blue">${esc(sn.anexo_aplicado.replace("_", " ").toUpperCase())} • Faixa ${esc(sn.faixa_simples)}</span>`;

  return `
    <h2 class="card-title">Simples Nacional (${esc(sn.anexo_aplicado.replace("_", " ").toUpperCase())}) × Lucro Presumido</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      ${anexoBadge}
      <span class="badge badge-blue">Folha + Pró-labore: ${esc(res.razao_folha_receita_pct)}% da receita</span>
      ${
        sn.acima_sublimite_iss_icms
          ? `<span class="badge badge-amber">Acima do Sublimite (R$ 3,6M): ${esc(lp.tributo_indireto_tipo)} por fora do DAS</span>`
          : ""
      }
    </div>
    <div class="alert-box ${bannerCls}"><strong>Resultado Comparativo:</strong> ${esc(bannerMsg)}</div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Regime indicado</span><span class="metric-val">${esc(recLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Simples Nacional (total/mês)</span><span class="metric-val">${sn.elegivel ? `${money(sn.custo_total_mensal)} (${esc(sn.aliquota_carga_tributaria_efetiva_pct)}%)` : "Inelegível (> R$ 4,8M)"}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro Presumido (total/mês)</span><span class="metric-val">${money(lp.custo_total_mensal)} (${esc(lp.aliquota_carga_tributaria_efetiva_pct)}%)</span></div>
      <div class="metric-box"><span class="metric-label">Economia estimada/ano</span><span class="metric-val">${money(res.economia_anual_melhor_regime)}</span></div>
      <div class="metric-box"><span class="metric-label">Ponto de equilíbrio folha/receita</span><span class="metric-val">${eqText}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição Mensal Lado a Lado (Centavos Exatos)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Rubrica Mensal</th>
          <th>Simples Nacional</th>
          <th>Lucro Presumido</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>DAS (PGDAS-D — nominal ${esc(sn.aliquota_nominal_pct)}% / efetiva ${esc(sn.aliquota_efetiva_das_pct)}%)</td><td class="mono">${money(sn.das_mensal)}</td><td class="mono">N/A</td></tr>
        <tr><td>IRPJ (${esc(lp.presuncao_irpj_pct)}% presunção) + adicional 10%</td><td class="mono">Incluso no DAS</td><td class="mono">${money(lp.irpj_base_mensal)} + ${money(lp.irpj_adicional_mensal)}</td></tr>
        <tr><td>CSLL (${esc(lp.presuncao_csll_pct)}% presunção) + PIS/COFINS (3,65%)</td><td class="mono">Incluso no DAS</td><td class="mono">${money(lp.csll_mensal)} + ${money(lp.pis_mensal)} + ${money(lp.cofins_mensal)}</td></tr>
        <tr><td>${esc(lp.tributo_indireto_tipo)} por fora (${sn.acima_sublimite_iss_icms ? "Simples acima R$ 3,6M" : "Simples dentro DAS"})</td><td class="mono">${money(sn.tributo_indireto_fora_das_mensal)}</td><td class="mono">${money(lp.tributo_indireto_mensal)}</td></tr>
        <tr><td>CPP Patronal 20% sobre folha + pró-labore</td><td class="mono">${money(sn.cpp_patronal_fora_das_mensal)}</td><td class="mono">${money(lp.cpp_patronal_mensal)}</td></tr>
        <tr><td>RAT/FAP sobre empregados</td><td class="mono">${money(sn.rat_fora_das_mensal)}</td><td class="mono">${money(lp.rat_mensal)}</td></tr>
        <tr><td>Terceiros / Sistema S (5,8% s/ empregados)</td><td class="mono">Isento (R$ 0,00)</td><td class="mono">${money(lp.terceiros_sistema_s_mensal)}</td></tr>
        <tr><td><strong>Carga Tributária Total (Mensal / Anual)</strong></td><td class="mono"><strong>${money(sn.carga_tributaria_mensal)}</strong> (${money(sn.carga_tributaria_anual)}/ano)</td><td class="mono"><strong>${money(lp.carga_tributaria_mensal)}</strong> (${money(lp.carga_tributaria_anual)}/ano)</td></tr>
        <tr><td>Honorários contábeis mensais</td><td class="mono">${money(sn.custo_contabilidade_mensal)}</td><td class="mono">${money(lp.custo_contabilidade_mensal)}</td></tr>
        <tr><td><strong>Custo Total Empresa (Tributos + Contabilidade)</strong></td><td class="mono"><strong>${money(sn.custo_total_mensal)}</strong> (${money(sn.custo_total_anual)}/ano)</td><td class="mono"><strong>${money(lp.custo_total_mensal)}</strong> (${money(lp.custo_total_anual)}/ano)</td></tr>
      </tbody>
    </table>

    <div class="ledger-toolbar no-print" style="margin-top:0.65rem;">
      <button type="button" class="btn btn-sm" id="btn-sp-goto-reforma">Avaliar Reforma 2027+ (IBS/CBS B2B — Ferramenta 10) →</button>
      <button type="button" class="btn btn-sm" id="btn-sp-goto-fator-r">Ajustar Pró-Labore Fator R (Ferramenta 8) →</button>
    </div>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Texto Pronto para o Contador (Janela de Janeiro — Simples × Presumido)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-sp-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="10" aria-label="Texto pronto para o contador sobre Simples vs. Presumido">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderNanoempreendedorResults(res) {
  const labels = {
    nanoempreendedor_cpf: "Nanoempreendedor (CPF — LC 214/2025)",
    mei: "MEI (SIMEI)",
    me_simples: "Microempresa — ME (Simples Nacional)",
  };
  const recLabel = labels[res.enquadramento_recomendado] || res.enquadramento_recomendado;
  const cenarios = Array.isArray(res.cenarios) ? res.cenarios : [];
  const recCen = cenarios.find((c) => c.enquadramento === res.enquadramento_recomendado);
  const bannerCls = res.nanoempreendedor_vigente_na_data
    ? recCen && !recCen.cobertura_inss_inclusa
      ? "amber"
      : "green"
    : "blue";
  const tetoNanoCard =
    res.atividade === "motorista_entregador_app"
      ? `${money(res.limite_nanoempreendedor_anual)} (bruto efetivo 4×: ${money(res.teto_bruto_efetivo_nano_anual)})`
      : money(res.limite_nanoempreendedor_anual);

  const rowsHtml = cenarios
    .map((c) => {
      const isWinner = c.enquadramento === res.enquadramento_recomendado;
      const eligBadge = c.elegivel
        ? '<span class="badge badge-green">Elegível</span>'
        : '<span class="badge badge-red">Inelegível</span>';
      const inssBadge = c.cobertura_inss_inclusa
        ? '<span class="badge badge-green">Com INSS</span>'
        : '<span class="badge badge-amber">Sem INSS</span>';
      const motivosHtml =
        c.motivos_inelegibilidade && c.motivos_inelegibilidade.length
          ? `<div style="font-size:0.78rem;color:var(--ink-muted);margin-top:0.2rem;">${c.motivos_inelegibilidade.map((m) => esc(m)).join(" • ")}</div>`
          : "";
      return `
        <tr>
          <td>
            <strong>${esc(c.titulo)}</strong>
            ${isWinner ? '<div style="margin-top:0.2rem;"><span class="badge badge-blue">Indicado</span></div>' : ""}
          </td>
          <td>${eligBadge}${motivosHtml}</td>
          <td class="mono">${money(c.tributos_pj_anual)}</td>
          <td class="mono">${money(c.inss_anual)}<div style="margin-top:0.2rem;">${inssBadge}</div></td>
          <td class="mono">${money(c.irpf_anual)}</td>
          <td class="mono">${money(c.custo_contabilidade_anual)}</td>
          <td class="mono">${money(c.custo_total_anual)}</td>
          <td class="mono"><strong>${money(c.renda_liquida_anual)}</strong></td>
          <td class="mono">${esc(c.carga_total_pct)}%</td>
        </tr>
      `;
    })
    .join("");

  return `
    <h2 class="card-title">Nanoempreendedor (LC nº 214/2025) × MEI × ME (Simples)</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${res.nanoempreendedor_vigente_na_data ? "badge-green" : "badge-amber"}">
        ${res.nanoempreendedor_vigente_na_data ? "Nanoempreendedor vigente (2027+)" : "Pré-vigência 2026 (LC 214 vale em 01/01/2027)"}
      </span>
      <span class="badge badge-blue">Enquadramento estrito: receita considerada &lt; ${money(res.limite_nanoempreendedor_anual)}</span>
      ${
        res.atividade === "motorista_entregador_app"
          ? `<span class="badge badge-blue">Regra app 25% IBS/CBS: considerada ${money(res.receita_considerada_nano_anual)}/ano</span>`
          : ""
      }
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Melhor enquadramento elegível na data:</strong> ${esc(recLabel)} — renda líquida final de ${money(res.renda_liquida_recomendada_anual)}/ano (economia anual de ${money(res.economia_anual_vs_melhor_alternativa_elegivel)} vs. melhor alternativa elegível).
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Enquadramento indicado</span><span class="metric-val">${esc(recLabel)}</span></div>
      <div class="metric-box"><span class="metric-label">Renda líquida recomendada</span><span class="metric-val">${money(res.renda_liquida_recomendada_anual)}/ano</span></div>
      <div class="metric-box"><span class="metric-label">Teto Nanoempreendedor</span><span class="metric-val">${tetoNanoCard}</span></div>
      <div class="metric-box"><span class="metric-label">Economia vs. alternativa</span><span class="metric-val">${money(res.economia_anual_vs_melhor_alternativa_elegivel)}/ano</span></div>
      <div class="metric-box"><span class="metric-label">Teto MEI na data</span><span class="metric-val">${money(res.limite_mei_anual)}/ano</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo Anual: Nanoempreendedor × MEI × ME</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Enquadramento</th>
          <th>Elegibilidade &amp; Motivos</th>
          <th>Tributos PJ</th>
          <th>INSS</th>
          <th>IRPF (Lei 15.270)</th>
          <th>Contabilidade</th>
          <th>Custo Total</th>
          <th>Renda Líquida Final</th>
          <th>Carga</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderRetiradaSociosMeResults(res) {
  const natLabel = String(res.natureza_juridica_recomendada || "slu").toUpperCase();
  const bannerCls = res.qualquer_socio_aciona_trava_50k ? "amber" : "green";
  const bannerMsg = res.qualquer_socio_aciona_trava_50k
    ? `Atenção: a periodicidade escolhida aciona a trava de 10% IRRF (> R$ 50 mil/mês por PJ), gerando ${money(res.irrf_dividendos_anual_total_escolhida)}/ano de retenção — distribuir mensalmente economiza ${money(res.economia_anual_calendario_total)}/ano.`
    : `Planejamento otimizado: distribuição mensal isenta (${money(res.lucro_isento_total_mensal)}/mês) sem acionar IRRF 10% (> R$ 50 mil/mês) — tipo societário indicado: ${natLabel}.`;

  const sociosRows = (res.socios || [])
    .map((s) => {
      const travaBadge = s.aciona_trava_50k_mes
        ? '<span class="badge badge-red">Trava 10% &gt; 50k</span>'
        : '<span class="badge badge-green">Isento &le; 50k</span>';
      const irpfmBadge = s.aciona_alerta_irpfm_600k
        ? '<div style="margin-top:0.2rem;"><span class="badge badge-amber">IRPFM &gt; 600k/ano</span></div>'
        : "";
      return `
        <tr>
          <td><strong>Sócio #${esc(s.indice_socio)}</strong> (${esc(s.participacao_pct)}%)</td>
          <td class="mono">${money(s.pro_labore_mensal)}</td>
          <td class="mono">${money(s.inss_mensal)}</td>
          <td class="mono">${money(s.irrf_pro_labore_mensal)}</td>
          <td class="mono">${money(s.lucro_isento_mensal)}</td>
          <td class="mono">${money(s.parcela_distribuicao_evento)}<div style="margin-top:0.2rem;">${travaBadge}</div></td>
          <td class="mono">${money(s.irrf_dividendos_anual_escolhida)}/ano</td>
          <td class="mono">${money(s.renda_total_anual_irpfm)}${irpfmBadge}</td>
          <td class="mono"><strong>${money(s.liquido_anual_socio)}/ano</strong></td>
        </tr>
      `;
    })
    .join("");

  const matrizRows = (res.matriz_natureza_juridica || [])
    .map((m) => {
      const statusBadge = m.recomendada
        ? '<span class="badge badge-green">Recomendada</span>'
        : m.elegivel
          ? '<span class="badge badge-amber">Evitar (Sem proteção)</span>'
          : '<span class="badge badge-red">Inelegível</span>';
      return `
        <tr>
          <td><strong>${esc(m.codigo.toUpperCase())}</strong> — ${esc(m.nome)}</td>
          <td>${statusBadge}</td>
          <td>${esc(m.protecao_patrimonial)}</td>
          <td>${esc(m.capital_minimo_legal)}</td>
          <td>${esc(m.observacao_migracao_mei)}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <h2 class="card-title">Planejador de Retirada de Sócios ME &amp; Decisor EI × SLU × LTDA</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge badge-blue">${esc(res.anexo_aplicado.replace("_", " ").toUpperCase())} • Faixa ${esc(res.faixa_simples)}</span>
      ${
        res.fator_r_aplicavel
          ? `<span class="badge ${res.fator_r_atingido ? "badge-green" : "badge-amber"}">${res.fator_r_atingido ? "Fator R ≥ 28% (Anexo III)" : "Fator R &lt; 28% (Anexo V)"}</span>`
          : ""
      }
      <span class="badge ${res.qualquer_socio_aciona_trava_50k ? "badge-red" : "badge-green"}">
        ${res.qualquer_socio_aciona_trava_50k ? "Trava 10% (> R$ 50k/mês) acionada" : "Sem IRRF 10% sobre dividendos"}
      </span>
      <span class="badge badge-blue">Tipo societário indicado: ${esc(natLabel)}</span>
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Pró-labore total / mês</span><span class="metric-val">${money(res.pro_labore_aplicado_total_mensal)} (mín.: ${money(res.pro_labore_minimo_recomendado_total_mensal)})</span></div>
      <div class="metric-box"><span class="metric-label">DAS Simples / mês</span><span class="metric-val">${money(res.das_mensal)}${res.anexo_aplicado === "anexo_4" ? ` + CPP ${money(res.cpp_anexo4_fora_das_mensal)}` : ""}</span></div>
      <div class="metric-box"><span class="metric-label">Lucro contábil isento / mês</span><span class="metric-val">${money(res.lucro_isento_total_mensal)}${res.lucro_excedente_tributavel_mensal !== "0.00" ? ` (trib.: ${money(res.lucro_excedente_tributavel_mensal)})` : ""}</span></div>
      <div class="metric-box"><span class="metric-label">IRRF dividendos (&gt; R$ 50k/mês)</span><span class="metric-val">${money(res.irrf_dividendos_anual_total_escolhida)}/ano (econ.: ${money(res.economia_anual_calendario_total)})</span></div>
      <div class="metric-box"><span class="metric-label">Natureza jurídica / Economia DRE</span><span class="metric-val">${esc(natLabel)} (DRE: ${money(res.economia_anual_escrituracao_contabil)}/ano)</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Distribuição e Retenção por Sócio (Zero-PII)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Sócio / Cota</th>
          <th>Pró-Labore</th>
          <th>INSS (11%)</th>
          <th>IRRF Pró-Lab.</th>
          <th>Lucro Isento</th>
          <th>Parcela p/ Evento</th>
          <th>IRRF 10% Div.</th>
          <th>Renda Anual IRPFM</th>
          <th>Líquido Anual</th>
        </tr>
      </thead>
      <tbody>
        ${sociosRows}
      </tbody>
    </table>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Decisor de Natureza Jurídica: EI × SLU × LTDA</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Natureza Jurídica</th>
          <th>Enquadramento</th>
          <th>Proteção Patrimonial</th>
          <th>Capital Mínimo</th>
          <th>Orientação Redesim / Migração MEI</th>
        </tr>
      </thead>
      <tbody>
        ${matrizRows}
      </tbody>
    </table>

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Minuta Pronto para o Contador (Pró-Labore, DRE &amp; SLU/LTDA)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-ret-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="8" aria-label="Minuta para o contador sobre retirada de sócios">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

export function renderParcelamentoDividasResults(res) {
  const modList = res.modalidades || [];
  const bestMod = modList.find((m) => m.codigo === res.modalidade_recomendada) || modList[0] || {};
  const ordMod = modList.find((m) => m.codigo === "ordinario_simples");
  const isPgfn = ordMod ? !ordMod.elegivel : res.encargo_legal_pgfn_valor !== "0.00";
  const hasTermoExclusao = (res.alertas || []).some((a) => a.includes("TERMO DE EXCLUSAO"));
  const saltoVal = Number(res.salto_tributario_anual_exclusao || 0);
  const hasSalto = saltoVal > 0;

  const bannerCls = hasTermoExclusao ? "red" : isPgfn ? "green" : "amber";
  const bannerMsg = hasTermoExclusao
    ? `URGENTE: Termo de Exclusão recebido — prazo de ${esc(res.prazo_regularizacao_exclusao_dias)} dias corridos para regularizar e evitar saída para o Lucro Presumido (+${money(res.salto_tributario_anual_exclusao)}/ano). Indicação atual: ${esc(bestMod.nome || "")}.`
    : isPgfn
      ? `Débito já inscrito em Dívida Ativa da União (PGFN): modalidade indicada hoje é ${esc(bestMod.nome || "")}, total estimado de ${money(bestMod.valor_final_estimado || res.divida_consolidada_total)} (economia máxima de até ${money(res.economia_maxima_estimada)}).`
      : `Débito ainda na Receita Federal (RFB): hoje cabem quitação à vista ou parcelamento ordinário 60x sem desconto (${money(res.divida_consolidada_total)}). Após inscrição em Dívida Ativa PGFN, o desconto simulado pode chegar a ${money(res.economia_maxima_estimada)}.`;

  const modalidadesRows = modList
    .map((m) => {
      const isRec = m.codigo === res.modalidade_recomendada;
      const statusBadge = m.disponivel_imediatamente
        ? '<span class="badge badge-green">Disponível hoje</span>'
        : m.elegivel
          ? '<span class="badge badge-amber">Aguarda PGFN</span>'
          : '<span class="badge badge-red">Inelegível</span>';
      const recBadge = isRec
        ? ' <span class="badge badge-blue">Indicada</span>'
        : "";
      return `
        <tr>
          <td><strong>${esc(m.nome)}</strong>${recBadge}</td>
          <td>${statusBadge}<div style="font-size:0.82rem;color:var(--ink-muted);margin-top:0.2rem;">${esc(m.observacao_elegibilidade)}</div></td>
          <td class="mono">${money(m.desconto_estimado)}</td>
          <td class="mono">${money(m.entrada_valor)}</td>
          <td class="mono"><strong>${money(m.valor_final_estimado)}</strong></td>
          <td class="mono">${esc(m.numero_parcelas)}x de ${money(m.valor_parcela_inicial)}</td>
          <td class="mono">${money(m.economia_vs_consolidado)}</td>
        </tr>
      `;
    })
    .join("");

  const exclusaoCallout = hasSalto
    ? `<div class="alert-box amber" style="margin-top:0.85rem;">
        <strong>Risco de Exclusão (Simples/MEI → Lucro Presumido):</strong>
        custo anual atual estimado de <strong>${money(res.custo_anual_simples_atual)}</strong>/ano contra
        <strong>${money(res.custo_anual_lucro_presumido_se_excluido)}</strong>/ano se excluído para o Lucro Presumido —
        salto de <strong>+${money(res.salto_tributario_anual_exclusao)}/ano</strong> em tributos diretos (fora obrigações acessórias).
      </div>`
    : `<div class="alert-box blue" style="margin-top:0.85rem;">
        <strong>Comparativo Exclusão (Simples/MEI → Lucro Presumido):</strong>
        atual <strong>${money(res.custo_anual_simples_atual)}</strong>/ano vs. Lucro Presumido
        <strong>${money(res.custo_anual_lucro_presumido_se_excluido)}</strong>/ano. Informe um faturamento mensal maior que R$ 0 para dimensionar o salto anual da exclusão.
      </div>`;

  return `
    <h2 class="card-title">Simulador de Parcelamento de Dívidas MEI/ME (PGFN vs. 60x) &amp; Risco de Exclusão</h2>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.65rem;">
      <span class="badge ${hasTermoExclusao ? "badge-red" : "badge-green"}">
        ${hasTermoExclusao ? `Termo de Exclusão ativo (${esc(res.prazo_regularizacao_exclusao_dias)} dias)` : "Sem Termo de Exclusão ativo"}
      </span>
      <span class="badge ${isPgfn ? "badge-amber" : "badge-blue"}">
        ${isPgfn ? "Dívida Ativa PGFN (+20% encargo DL 1.025)" : "Cobrança RFB (sem encargo PGFN)"}
      </span>
      <span class="badge badge-blue">Porte: ${esc(String(res.porte || "me").toUpperCase())} • ${esc(res.dias_atraso)} dias em atraso</span>
    </div>
    <div class="alert-box ${bannerCls}">
      <strong>Diagnóstico:</strong> ${esc(bannerMsg)}
    </div>
    <div class="metrics-grid">
      <div class="metric-box"><span class="metric-label">Dívida consolidada</span><span class="metric-val">${money(res.divida_consolidada_total)}</span></div>
      <div class="metric-box"><span class="metric-label">Modalidade indicada</span><span class="metric-val">${esc(bestMod.nome || res.modalidade_recomendada)}</span></div>
      <div class="metric-box"><span class="metric-label">Economia máxima estimada</span><span class="metric-val">${money(res.economia_maxima_estimada)}</span></div>
      <div class="metric-box"><span class="metric-label">Parcela mínima legal</span><span class="metric-val">${money(res.parcela_minima_legal)} (teto PV: ${money(res.limite_pgfn_pequeno_valor)})</span></div>
      <div class="metric-box"><span class="metric-label">Salto exclusão Simples/ano</span><span class="metric-val">${hasSalto ? `+${money(res.salto_tributario_anual_exclusao)}/ano` : money(res.salto_tributario_anual_exclusao)}</span></div>
    </div>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Composição da Dívida Consolidada (${esc(res.dias_atraso)} dias de atraso)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Principal</th>
          <th>Multa Mora (${esc(res.multa_mora_pct)}%)</th>
          <th>Juros Selic (${esc(res.juros_selic_pct)}%)</th>
          <th>Encargo PGFN (20%)</th>
          <th>Total Consolidado</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="mono">${money(res.valor_principal)}</td>
          <td class="mono">${money(res.multa_mora_valor)}</td>
          <td class="mono">${money(res.juros_selic_valor)}</td>
          <td class="mono">${money(res.encargo_legal_pgfn_valor)}</td>
          <td class="mono"><strong>${money(res.divida_consolidada_total)}</strong></td>
        </tr>
      </tbody>
    </table>

    <h3 style="margin:0.85rem 0 0.25rem;font-size:0.96rem;">Comparativo de Modalidades (RFB 60x vs. Transação PGFN)</h3>
    <table class="data-table">
      <thead>
        <tr>
          <th>Modalidade</th>
          <th>Elegibilidade</th>
          <th>Desconto</th>
          <th>Entrada</th>
          <th>Valor Final</th>
          <th>Parcelas</th>
          <th>Economia</th>
        </tr>
      </thead>
      <tbody>
        ${modalidadesRows}
      </tbody>
    </table>

    ${exclusaoCallout}

    <div class="protocol-panel" style="margin-top:0.85rem;">
      <div class="protocol-header">
        <strong>Minuta Pronto para o Contador / Portal Regularize (Zero-PII)</strong>
        <button type="button" class="btn btn-sm btn-primary" id="btn-copy-parc-minuta">Copiar minuta</button>
      </div>
      <textarea class="protocol-textarea" readonly rows="8" aria-label="Minuta para o contador sobre parcelamento de dívidas">${esc(res.minuta_contador)}</textarea>
    </div>
    ${renderAlertsAndFooter(res)}
  `;
}

