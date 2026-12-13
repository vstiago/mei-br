/**
 * Ferramentas de dossiê imprimível A4, cópia de resumo, QR Code offline e exportação `.ics` (Zero-PII).
 */

import { createQrSvgElement } from "./qrcode.js";

function escapeIcsText(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function addOneDayIso(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function compactIso(isoDate) {
  return String(isoDate).replace(/-/g, "");
}

export function buildPerdao2027Ics(cronograma) {
  const events = (cronograma ?? []).map((item, idx) => {
    const startCompact = compactIso(item.data_vencimento);
    const endCompact = addOneDayIso(item.data_vencimento);
    const summary = `Pagar em dia DAS-MEI ${item.competencia} (Manter Perdão LC 238/2026)`;
    const description =
      "Pagar em dia no PGMEI/App MEI (gov.br/mei). Pelo art. 5º § 4º da LC 238/2026 e art. 10 da Portaria RFB/PGFN 740/2026, o atraso em qualquer dos 6 meses (01-06/2027) cancela a remissão das dívidas federais.";
    return [
      "BEGIN:VEVENT",
      `UID:mei-br-perdao-2027-${idx + 1}@vstiago.github.io`,
      `DTSTAMP:20261207T120000Z`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      "BEGIN:VALARM",
      "TRIGGER:-P3D",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(summary)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario MEI Zero-PII//PT-BR",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function buildAnnualMeiIcs(year = 2027) {
  const y = Number(year);
  const rows = [
    {
      date: `${y}-01-29`,
      summary: `Fim da janela de opção/reingresso SIMEI (${y})`,
      desc: "Último dia útil de janeiro para optar pelo Simples Nacional/SIMEI (art. 102 Res. CGSN 140).",
    },
    {
      date: `${y}-05-31`,
      summary: `Prazo final DASN-SIMEI (ano-calendário ${y - 1})`,
      desc: "Entregar Declaração Anual Simplificada do MEI gratuitamente em gov.br/mei para evitar multa MAED.",
    },
  ];
  for (let m = 1; m <= 12; m += 1) {
    const dt = new Date(Date.UTC(y, m - 1, 20));
    if (dt.getUTCDay() === 6) dt.setUTCDate(22);
    if (dt.getUTCDay() === 0) dt.setUTCDate(21);
    const iso = dt.toISOString().slice(0, 10);
    const compM = m === 1 ? 12 : m - 1;
    const compY = m === 1 ? y - 1 : y;
    rows.push({
      date: iso,
      summary: `Vencimento DAS-MEI (competência ${String(compM).padStart(2, "0")}/${compY}) + Relatório Mensal`,
      desc: "Emitir guia oficial apenas em gov.br/mei e atualizar o Relatório Mensal de Receitas Brutas.",
    });
  }

  const events = rows.map((row, idx) =>
    [
      "BEGIN:VEVENT",
      `UID:mei-br-anual-${y}-${idx + 1}@vstiago.github.io`,
      "DTSTAMP:20261207T120000Z",
      `DTSTART;VALUE=DATE:${compactIso(row.date)}`,
      `DTEND;VALUE=DATE:${addOneDayIso(row.date)}`,
      `SUMMARY:${escapeIcsText(row.summary)}`,
      `DESCRIPTION:${escapeIcsText(row.desc)}`,
      "END:VEVENT",
    ].join("\r\n"),
  );

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mei-br//Calendario Anual MEI//PT-BR",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function triggerIcsDownload(filename, icsContent) {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isElementHidden(el, stopAt) {
  let cur = el;
  while (cur && cur !== stopAt) {
    if (typeof cur.hasAttribute === "function" && cur.hasAttribute("hidden")) {
      return true;
    }
    if (cur.style && cur.style.display === "none") {
      return true;
    }
    cur = cur.parentElement || cur.parentNode || null;
  }
  return false;
}

function cleanText(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveControlLabel(control, panelEl) {
  const id = control.id || "";
  if (id && panelEl && typeof panelEl.querySelectorAll === "function") {
    for (const lbl of panelEl.querySelectorAll("label[for]")) {
      if (typeof lbl.getAttribute === "function" && lbl.getAttribute("for") === id) {
        return cleanText(lbl.textContent);
      }
    }
  }

  let cur = control.parentElement || null;
  for (let depth = 0; depth < 3 && cur; depth += 1) {
    const tag = (cur.tagName || "").toUpperCase();
    if (tag === "LABEL") {
      const span =
        typeof cur.querySelector === "function" ? cur.querySelector("span") : null;
      if (span) return cleanText(span.textContent);
      return cleanText(cur.textContent);
    }
    if (cur.classList && typeof cur.classList.contains === "function") {
      if (cur.classList.contains("field")) {
        const lbl =
          typeof cur.querySelector === "function" ? cur.querySelector("label") : null;
        if (lbl) return cleanText(lbl.textContent);
      }
    }
    cur = cur.parentElement || null;
  }

  return cleanText(control.getAttribute?.("aria-label") || id || "Parâmetro");
}

function readControlDisplayValue(control) {
  const tag = (control.tagName || "").toUpperCase();
  const type = String(control.type || "").toLowerCase();

  if (type === "checkbox" || type === "radio") {
    return control.checked ? "Sim" : "Não";
  }

  if (tag === "SELECT") {
    const options = Array.from(control.options || []);
    const selected = options.find((opt) => opt.selected || opt.value === control.value);
    const label = selected ? cleanText(selected.textContent) : "";
    return label || cleanText(control.value);
  }

  return cleanText(control.value);
}

/**
 * Coleta os parâmetros visíveis preenchidos no painel da calculadora ativa.
 */
export function collectPanelParameters(panelEl) {
  if (!panelEl || typeof panelEl.querySelectorAll !== "function") {
    return [];
  }

  const controls = Array.from(panelEl.querySelectorAll("input, select, textarea"));
  const seenIds = new Set();
  const items = [];

  for (const control of controls) {
    if (!control) continue;
    const type = String(control.type || "").toLowerCase();
    if (type === "button" || type === "submit" || type === "reset" || type === "hidden") {
      continue;
    }
    if (typeof control.closest === "function" && control.closest("[data-report-ignore]")) {
      continue;
    }
    if (isElementHidden(control, panelEl)) {
      continue;
    }

    const id = control.id || "";
    if (id && seenIds.has(id)) continue;
    if (id) seenIds.add(id);

    const value = readControlDisplayValue(control);
    if (value === "") continue;

    const label = resolveControlLabel(control, panelEl);
    if (!label) continue;

    items.push({ id, label, value });
  }

  return items;
}

export function renderShareQrInto(containerEl, shareUrl, { size = 148 } = {}) {
  if (!containerEl) return false;
  const doc = containerEl.ownerDocument || document;
  if (typeof containerEl.replaceChildren === "function") {
    containerEl.replaceChildren();
  } else {
    containerEl.innerHTML = "";
  }

  try {
    const qrSvg = createQrSvgElement(doc, shareUrl, {
      size,
      label: "QR Code com configuração anônima da simulação mei-br",
    });
    containerEl.appendChild(qrSvg);
    return true;
  } catch {
    const fallback = doc.createElement("p");
    fallback.className = "print-qr-fallback";
    fallback.textContent =
      "Configuração longa demais para caber em QR Code único; copie o link ao lado.";
    containerEl.appendChild(fallback);
    return false;
  }
}

/**
 * Preenche cabeçalho e rodapé do dossiê A4 visível no modo de impressão / PDF.
 */
export function populatePrintDossier({
  headerEl,
  footerEl,
  toolTitle = "",
  versionLabel = "",
  refDateLabel = "",
  paramsSummary = [],
  shareUrl = "",
  includeQr = true,
  legalNotice = "",
  generatedAtLabel = "",
}) {
  if (headerEl) {
    const doc = headerEl.ownerDocument || document;
    const brandRow = doc.createElement("div");
    brandRow.className = "print-brand-row";

    const brandTitle = doc.createElement("strong");
    brandTitle.textContent = "mei-br · Dossiê de Simulação (Zero-PII)";
    const brandVersion = doc.createElement("span");
    brandVersion.textContent = cleanText(versionLabel) || "Simulador Público";
    brandRow.append(brandTitle, brandVersion);

    const h2 = doc.createElement("h2");
    h2.className = "print-dossier-title";
    h2.textContent = cleanText(toolTitle) || "Simulação MEI / ME";

    const meta = doc.createElement("p");
    meta.className = "print-dossier-meta";
    const metaParts = [];
    if (refDateLabel) metaParts.push(`Vigência: ${cleanText(refDateLabel)}`);
    if (generatedAtLabel) metaParts.push(`Emitido localmente em ${cleanText(generatedAtLabel)}`);
    metaParts.push("Sem CNPJ, sem CPF e sem envio a servidores");
    meta.textContent = metaParts.join(" · ");

    const nodes = [brandRow, h2, meta];

    const items = Array.isArray(paramsSummary) ? paramsSummary.slice(0, 24) : [];
    if (items.length > 0) {
      const grid = doc.createElement("div");
      grid.className = "print-params-grid";
      for (const item of items) {
        if (!item || !item.label) continue;
        const cell = doc.createElement("div");
        cell.className = "print-param-item";
        const lbl = doc.createElement("span");
        lbl.className = "print-param-label";
        lbl.textContent = cleanText(item.label);
        const val = doc.createElement("strong");
        val.className = "print-param-value";
        val.textContent = cleanText(item.value);
        cell.append(lbl, val);
        grid.appendChild(cell);
      }
      if (grid.children.length > 0) {
        nodes.push(grid);
      }
    }

    headerEl.replaceChildren(...nodes);
  }

  if (footerEl) {
    const doc = footerEl.ownerDocument || document;
    const nodes = [];

    const noteWrap = doc.createElement("div");
    noteWrap.className = "print-footer-notes";

    const legalP = doc.createElement("p");
    legalP.textContent =
      cleanText(legalNotice) ||
      "Simulador informativo de caráter educacional. Não substitui protocolo oficial nem orientação contábil ou jurídica individualizada.";
    const privacyP = doc.createElement("p");
    privacyP.textContent =
      "Garantia Zero-PII: nenhum CNPJ, CPF ou dado pessoal é incluído neste documento ou no QR Code.";

    noteWrap.append(legalP, privacyP);
    nodes.push(noteWrap);

    if (includeQr && shareUrl) {
      const qrBox = doc.createElement("div");
      qrBox.className = "print-qr-block";
      try {
        const svg = createQrSvgElement(doc, shareUrl, {
          size: 112,
          label: "QR Code offline com os parâmetros da simulação mei-br",
        });
        const caption = doc.createElement("div");
        caption.className = "print-qr-caption";
        const capTitle = doc.createElement("strong");
        capTitle.textContent = "Reabrir esta simulação";
        const capDesc = doc.createElement("span");
        capDesc.textContent =
          "Escaneie para carregar estes parâmetros sem redigitar (100% no #fragmento offline).";
        caption.append(capTitle, capDesc);
        qrBox.append(svg, caption);
      } catch {
        const fallback = doc.createElement("p");
        fallback.className = "print-qr-fallback";
        fallback.textContent =
          "Configuração longa demais para caber em QR Code único; utilize a cópia do link na tela.";
        qrBox.appendChild(fallback);
      }
      nodes.push(qrBox);
    }

    footerEl.replaceChildren(...nodes);
  }
}

function fmtBrl(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? "");
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function detectMeiProtocolChannel(toolId, result = null) {
  switch (toolId) {
    case "desenquadramento":
      return {
        destino: "Escritório de Contabilidade / Contador(a) Responsável",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Escritório Contábil — [NOME DO ESCRITÓRIO]",
        assuntoPadrao: "Análise de Teto MEI, Regra dos 80% de Compras e Planejamento de Migração MEI -> ME",
        referenciaLegal: "LC nº 123/2006 art. 18-A; Res. CGSN nº 140/2018 art. 105; Res. CGSN nº 198/2026 art. 144-G",
        pedidoObjetivo:
          "Solicito conferência dos totais acumulados, apuração de eventual DAS do excesso no PGDAS-D/DASN-SIMEI, " +
          "avaliação do momento exato de comunicação de desenquadramento no SIMEI e abertura de escrituração contábil/PGDAS-D como Microempresa (ME).",
      };
    case "perdao":
      return {
        destino: "Receita Federal (PGMEI) / Procuradoria-Geral da Fazenda Nacional (PGFN Regularize)",
        destinatarioPlaceholder: "À Receita Federal do Brasil / PGFN (Protocolo Digital e-CAC / Regularize)",
        assuntoPadrao: "Regularização para Perdão de Dívidas MEI (LC nº 238/2026 art. 5º e Portaria RFB/PGFN nº 740/2026)",
        referenciaLegal: "LC nº 238/2026 art. 5º; Portaria Conjunta RFB/PGFN nº 740/2026",
        pedidoObjetivo:
          "Requeiro verificação de competências marcadas com 'Apurado = Não' no PGMEI, regularização de DASN-SIMEI pendentes, " +
          "separação dos débitos não remitidos de ICMS/ISS e confirmação do enquadramento nas condições da remissão/manutenção das 6 guias de 2027 em dia.",
      };
    case "irpf-mei":
      return {
        destino: "Escritório de Contabilidade / Contador(a) Responsável",
        destinatarioPlaceholder: "Ao(À) Contador(a) — Estudo de Escrituração Contábil MEI × IRPF",
        assuntoPadrao: "Apuração de Lucro Isento vs. Tributável no IRPF e Viabilidade de Escrituração Formal (LC 123 art. 14)",
        referenciaLegal: "Lei nº 9.249/1995 art. 15; LC nº 123/2006 art. 14; Lei nº 15.270/2025; IN RFB nº 2.312/2026",
        pedidoObjetivo:
          "Solicito validação do balanço/livro-diário com escrituração contábil regular (art. 14 § 2º LC 123) para isentar " +
          "a integralidade do lucro contábil efetivo no CPF, considerando os limites da DIRPF e o redutor da Lei nº 15.270/2025.",
      };
    case "fator-r":
      return {
        destino: "Escritório de Contabilidade / Departamento Pessoal",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Folha — Planejamento Fator R >= 28%",
        assuntoPadrao: "Otimização de Pró-Labore e Enquadramento no Anexo III via Fator R (Simples Nacional ME)",
        referenciaLegal: "LC nº 123/2006 art. 18 § 5º-J e § 24; Lei nº 15.270/2025; Portaria MPS/MF nº 13/2026",
        pedidoObjetivo:
          "Solicito parametrização da folha e do pró-labore mensal no valor ótimo indicado para manter FS12 / RBT12 >= 28% " +
          "no Anexo III do PGDAS-D, observando teto do INSS e redutor mensal de IRRF da Lei nº 15.270/2025.",
      };
    case "previdencia-mei":
      return {
        destino: "INSS — Portal Meu INSS / Central 135",
        destinatarioPlaceholder: "Ao Instituto Nacional do Seguro Social (INSS — Atendimento / Protocolo Meu INSS)",
        assuntoPadrao: "Conferência de CNIS, Qualidade de Segurado, Carência ou Complementação GPS Código 1910",
        referenciaLegal: "Lei nº 8.212/1991 art. 21; Lei nº 8.213/1991 art. 25; EC nº 103/2019; IN PRES/INSS nº 188/2025",
        pedidoObjetivo:
          "Solicito conferência e acerto de vínculos/contribuições no CNIS, cômputo de carência de benefícios (inclusive regra de " +
          "1 contribuição para Salário-Maternidade conforme STF ADIs 2.110/2.111 e IN 188/2025) ou validação de guias GPS código 1910.",
      };
    case "reforma-tributaria":
      return {
        destino: "Escritório de Contabilidade / Consultoria Tributária ME",
        destinatarioPlaceholder: "Ao(À) Contador(a) — Estratégia Reforma Tributária IBS/CBS (Simples Nacional)",
        referenciaLegal: "LC nº 214/2025; EC nº 132/2023; Resolução CGSN nº 190/2026 art. 40-D",
        assuntoPadrao: "Estudo Comparativo Simples Unificado (DAS) vs. Regime Híbrido (IBS/CBS por Fora)",
        pedidoObjetivo:
          "Solicito análise de competitividade B2B, conferência de créditos de insumos/ERP e controle das janelas semestrais de opção " +
          "(março e setembro) conforme Res. CGSN nº 190/2026 e sublimite de R$ 3,6 milhões.",
      };
    case "exportacao-servicos":
      return {
        destino: "Escritório de Contabilidade / Consultoria Cambial ME",
        destinatarioPlaceholder: "Ao(À) Contador(a) — Segregação PGDAS-D de Exportação de Serviços",
        assuntoPadrao: "Segregação de Receita de Exportação de Serviços (ISS/PIS/COFINS/IBS/CBS Zero) & IOF 0%",
        referenciaLegal: "LC nº 116/2003 art. 2º; LC nº 123/2006 art. 18 § 14; LC nº 214/2025 art. 79; Decreto nº 6.306/2007 art. 15-B I",
        pedidoObjetivo:
          "Solicito segregação correta dos valores recebidos do exterior em PGDAS-D (sem ISS, PIS/COFINS nem IBS/CBS quando resultado " +
          "verificado no exterior), revisão do contrato/invoice internacional e conferência do limite adicional de R$ 4,8 milhões.",
      };
    case "conflitos-mei":
      return {
        destino: "MTE (Recurso Seguro-Desemprego) / CRAS (CadÚnico) / Meu INSS",
        destinatarioPlaceholder: "Ao Órgão Competente — [MTE / CRAS CADASTRO ÚNICO / MEU INSS]",
        assuntoPadrao: "Recurso Administrativo de Seguro-Desemprego / Análise de Renda CadÚnico / Soma Teto INSS CLT+MEI",
        referenciaLegal: "Lei nº 7.998/1990 art. 3º; Resolução CODEFAT; Lei nº 14.601/2023; LC nº 123/2006 art. 18-A",
        pedidoObjetivo:
          "Caso haja bloqueio de Seguro-Desemprego por CNPJ MEI sem faturamento nem retirada de renda, requeiro revisão administrativa " +
          "no prazo de 120 dias com juntada das últimas DASN-SIMEI zeradas, extratos bancários PJ e Relatórios Mensais (Anexo X).",
      };
    case "credito-mei":
      return {
        destino: "Banco / Cooperativa Habilitada (Programa Acredita / Pronampe) + Portal e-CAC",
        destinatarioPlaceholder: "À Instituição Financeira Habilitada — [NOME DO BANCO / COOPERATIVA]",
        assuntoPadrao: "Solicitação de Proposta ProCred 360 / Pronampe com Autorização e-CAC e Comparativo de CET",
        referenciaLegal: "Lei nº 14.995/2024 (ProCred 360 / FGO); Lei nº 13.999/2020 (Pronampe); Decreto nº 6.306/2007 (IOF)",
        pedidoObjetivo:
          "Informo compartilhamento de faturamento autorizado via Portal e-CAC oficial e solicito simulação formal por escrito contendo " +
          "taxa nominal, carência, sistema Price/SAC, IOF e Custo Efetivo Total (CET) sem contratação acessória vinculada.",
      };
    case "livro-caixa":
      return {
        destino: "Escritório de Contabilidade / Conciliação Anual DASN-SIMEI & IRPF",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Arquivo Próprio — [ANO-CALENDÁRIO]",
        assuntoPadrao: "Encaminhamento de Livro-Caixa / Relatório Mensal (Anexo X Res. CGSN 140) e Espelho DASN-SIMEI",
        referenciaLegal: "Resolução CGSN nº 140/2018 art. 105 III e art. 106 (Anexo X)",
        pedidoObjetivo:
          "Encaminho apuração consolidada dos 12 meses (receitas Com/Sem NF, compras de mercadorias e despesas comprovadas) para " +
          "conferência da regra dos 80%, transmissão da DASN-SIMEI até 31/05 e separação de lucros no IRPF.",
      };
    case "guia-mei":
      return {
        destino: "Portal do Empreendedor (.gov.br) / Redesim / Atendimento Sebrae",
        destinatarioPlaceholder: "Ao Atendimento Oficial (.gov.br / Sebrae / Prefeitura)",
        assuntoPadrao: "Dossiê de Operação Cadastral Gratuita MEI (.gov.br) e Guarda Documental Quinquenal",
        referenciaLegal: "LC nº 123/2006 art. 4º §§ 3º e 3º-A; Res. CGSN nº 140/2018 art. 109; CTN arts. 173-174",
        pedidoObjetivo:
          "Solicito confirmação cadastral oficial no fluxo gratuito .gov.br indicado (sem intermediação paga de terceiros) e conferência " +
          "da entrega eventual de DASN-SIMEI Especial de Extinção ou atualização de inscrição municipal/estadual.",
      };
    case "segregacao-pgdas":
      return {
        destino: "Escritório de Contabilidade / Auditoria PGDAS-D",
        destinatarioPlaceholder: "Ao(À) Contador(a) Responsável — [NOME DO ESCRITÓRIO / CRC]",
        assuntoPadrao: "Auditoria de Segregação PGDAS-D (Monofásicos PIS/COFINS, ICMS-ST & ISS Retido) e Recuperação de 5 Anos",
        referenciaLegal: "LC nº 123/2006 art. 18 § 4º-A I; Resolução CGSN nº 140/2018 art. 25-A; CTN art. 168",
        pedidoObjetivo:
          "Solicito auditoria de NCMs monofásicos/ICMS-ST (CSOSN 500) ou NFS-e com ISS retido, parametrização da segregação mensal no PGDAS-D " +
          "e análise de retificação e pedido eletrônico de restituição/compensação dos últimos 60 meses.",
      };
    case "simples-vs-presumido":
      return {
        destino: "Escritório de Contabilidade / Planejamento Anual de Regime",
        destinatarioPlaceholder: "Ao(À) Contador(a) Responsável — [NOME DO ESCRITÓRIO / CRC]",
        assuntoPadrao: "Comparativo Simples Nacional (incluindo Anexo IV) × Lucro Presumido — Opção Anual de Janeiro",
        referenciaLegal:
          "LC nº 123/2006 arts. 13 § 3º, 16 § 2º e 18 § 5º-C; Leis nº 9.249/1995 e 9.430/1996; Lei nº 8.212/1991",
        pedidoObjetivo:
          "Solicito conferência das alíquotas efetivas de ISS/ICMS e encargos de folha (inclusive CPP 20% + RAT fora do DAS no Anexo IV e " +
          "Terceiros 5,8% no Lucro Presumido) para formalização do melhor regime antes do encerramento da janela de janeiro.",
      };
    case "nanoempreendedor":
      return {
        destino: "Portal do Empreendedor (.gov.br) / Meu INSS / Carnê-Leão RFB",
        destinatarioPlaceholder: "Ao Atendimento Oficial (.gov.br / Sebrae / Contador)",
        assuntoPadrao: "Enquadramento Virada 2027: Nanoempreendedor (LC 214/2025) × MEI × ME",
        referenciaLegal:
          "LC nº 214/2025 art. 26 IV §§ 1º e 10; Ato Conjunto RFB/CGIBS nº 6/2026; LC nº 123/2006 art. 18-A; Lei nº 15.270/2025",
        pedidoObjetivo:
          "Solicito conferência da receita bruta acumulada no CPF (inclusive regra de 25% para plataformas digitais), regularidade previdenciária " +
          "via GPS/DAS-MEI e eventual necessidade de CNPJ Técnico ou formalização no SIMEI/Simples.",
      };
    case "retirada-socios-me":
      return {
        destino: "Contabilidade ME / eSocial / Redesim (Junta Comercial)",
        destinatarioPlaceholder: "Ao(À) Contador(a) Responsável — [NOME DO ESCRITÓRIO / CRC]",
        assuntoPadrao: "Planejamento de Retiradas ME (Pró-Labore × Lucros × Trava R$ 50k) & SLU/LTDA",
        referenciaLegal:
          "LC nº 123/2006 art. 14; Lei nº 15.270/2025 (IRRF 10% dividendos > R$ 50k/mês); Código Civil art. 1.052 §§ 1º–2º",
        pedidoObjetivo:
          "Solicito manutenção de DRE/Balanço regular para isenção integral dos lucros, cronograma mensal de distribuição abaixo de R$ 50 mil/mês " +
          "e enquadramento societário em SLU ou LTDA para proteção patrimonial.",
      };
    case "parcelamento-dividas":
      return {
        destino: "Portal Regularize PGFN / e-CAC (Simples Nacional) / Contabilidade",
        destinatarioPlaceholder: "Ao Atendimento Regularize PGFN / Contador(a) — [CRC / PROTOCOLO]",
        assuntoPadrao: "Regularização de Dívidas DAS (PGFN Pequeno Valor / CAPAG vs. 60x) & Termo de Exclusão",
        referenciaLegal:
          "LC nº 123/2006 arts. 17 V, 21 §§ 15–24 e 29–31; Lei nº 9.430/1996 art. 61; Lei nº 13.988/2020",
        pedidoObjetivo:
          "Solicito diagnóstico das pendências no e-CAC/DTE-SN vs. Regularize PGFN, adesão à modalidade mais vantajosa dentro do prazo " +
          "de 30 dias do Termo de Exclusão e preservação do enquadramento no Simples Nacional.",
      };
    case "unit-economics-difal":
      return {
        destino: "SEFAZ de Destino / Contabilidade / Tabela de Preços por Canal",
        destinatarioPlaceholder: "Ao(À) Contador(a) Responsável / Gestão Comercial — [NOME DO ESCRITÓRIO]",
        assuntoPadrao: "Conferência de DIFAL Interestadual (STF Tema 517), Trava 80% MEI e Margens por Canal",
        referenciaLegal:
          "LC nº 123/2006 art. 13 § 1º XIII 'h'; STF Tema 517 (RE 970.821); Resoluções Senado nº 22/1989 e 13/2012; Res. CGSN nº 140/2018 art. 105 III",
        pedidoObjetivo:
          "Solicito conferência das guias de DIFAL/antecipação tributária na compra interestadual e validação dos custos líquidos por marketplace e maquininha.",
      };
    case "rescisao-equipe":
      return {
        destino: "Contabilidade Trabalhista / eSocial & FGTS Digital",
        destinatarioPlaceholder: "Ao(À) Departamento Pessoal / Contador(a) — [NOME DO ESCRITÓRIO]",
        assuntoPadrao: "Memória de Cálculo TRCT, Férias/13º Sazonais, Custo de Equipe ME e Fator R",
        referenciaLegal:
          "CLT arts. 129-149, 477, 479 e 484-A; Lei nº 12.506/2011; Lei nº 4.090/1962; Lei nº 8.036/1990; LC nº 123/2006 arts. 13 § 3º, 18 §§ 5º-C/5º-J e 18-C",
        pedidoObjetivo:
          "Solicito conferência dos eventos eSocial (S-2299 / folha mensal), guias do FGTS Digital dentro do prazo legal de 10 dias corridos e apuração do Fator R no PGDAS-D.",
      };
    case "calendario-obrigacoes":
      return {
        destino: "Contabilidade / Controle DET, PGDAS-D & Emissor Nacional NFS-e",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Gestão Fiscal — [NOME DO ESCRITÓRIO]",
        assuntoPadrao: "Calendário Anual de Obrigações Fiscais, DET (.gov.br) e NFS-e Padrão Nacional",
        referenciaLegal:
          "Res. CGSN nº 140/2018; Decreto nº 11.905/2024 e Portaria MTE nº 3.869/2023 (DET); Res. CGSN nº 190/195/196/2026; LC nº 238/2026; Lei nº 14.438/2022",
        pedidoObjetivo:
          "Solicito conferência da caixa postal no DET (Gov.br), validação do Emissor Nacional NFS-e e acompanhamento dos vencimentos mensais/anuais do calendário.",
      };
    case "capital-de-giro-split":
      return {
        destino: "Contabilidade / Planejamento Financeiro & Crédito Bancário (ProCred 360 / Pronampe)",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Gerente PJ — [BANCO OU ESCRITÓRIO]",
        assuntoPadrao:
          "Estudo de Capital de Giro (NCG), Ciclo Financeiro & Impacto do Split Payment (LC 214/2025)",
        referenciaLegal:
          "LC nº 214/2025 arts. 31-35 e 47 (Split Payment); EC nº 132/2023; Res. CGSN nº 190/2026; Leis nº 14.995/2024 e 13.999/2020",
        pedidoObjetivo:
          "Solicito avaliação da opção híbrida IBS/CBS, conciliação dos créditos de fornecedores e análise de linha de capital de giro se houver déficit na transição.",
      };
    case "validador-xml":
      return {
        destino: "Contabilidade / Suporte ERP Emissor / SEFAZ & Emissor Nacional NFS-e",
        destinatarioPlaceholder: "Ao(À) Contador(a) / Suporte Emissor Fiscal — [NOME DO ESCRITÓRIO]",
        assuntoPadrao:
          "Auditoria XML Fiscal Zero-PII (CRT, CSOSN x CFOP, Monofásicos/ST & Leiaute IBS/CBS 2027)",
        referenciaLegal:
          "Ajuste SINIEF nº 07/2005 e NT NF-e 2024.001 / 2025.002; Res. CGSN nº 140/2018 art. 103 § 4º; LC nº 214/2025 arts. 26 e 41; LC nº 123/2006 art. 18 § 4º-A",
        pedidoObjetivo:
          "Solicito parametrização dos códigos fiscais apontados no diagnóstico (CRT/CSOSN/CFOP/cTribNac/IBSCBS) e segregação de receitas monofásicas, ICMS-ST ou ISS retido no PGDAS-D.",
      };
    case "raio-x":
      return {
        destino: "Contabilidade / Revisão Geral & Planejamento Tributário MEI/ME",
        destinatarioPlaceholder: "Ao(À) Contador(a) Responsável — [NOME DO ESCRITÓRIO]",
        assuntoPadrao:
          "Dossiê Unificado Raio-X MEI/ME (Top 3 Riscos Urgentes + Top 3 Economias em R$)",
        referenciaLegal:
          "LC nº 123/2006 (arts. 18, 18-A, 18-B, 18-C, 29-31 e 48); LC nº 238/2026; Lei nº 15.270/2025; Res. CGSN nº 140/2018 e nº 190/195/196/198/2026",
        pedidoObjetivo:
          "Solicito validação documental dos Top 3 Riscos Urgentes listados no Raio-X e plano de execução para capturar as economias tributárias e previdenciárias aplicáveis.",
      };
    default:
      return {
        destino: "Contador(a) / Atendimento Oficial MEI (.gov.br / Prefeitura / SEFAZ)",
        destinatarioPlaceholder: "Ao(À) Contador(a) ou Órgão Oficial — [IDENTIFICAÇÃO DO DESTINATÁRIO]",
        assuntoPadrao: "Briefing Técnico Zero-PII de Regularidade e Planejamento MEI/ME",
        referenciaLegal: "LC nº 123/2006; LC nº 238/2026; Resoluções CGSN nº 140/2018, 195/2026, 196/2026 e 198/2026",
        pedidoObjetivo:
          "Solicito análise documental e confirmação das obrigações tributárias, cadastrais e fiscais nos portais oficiais aplicáveis.",
      };
  }
}

function extractProtocolHighlights(toolId, res) {
  if (!res || typeof res !== "object") return [];
  const rows = [];
  if (toolId === "desenquadramento") {
    rows.push(`Status do teto: ${res.status} (${res.percentual_limite_atingido}% do teto de ${fmtBrl(res.limite_proporcional_ano)})`);
    rows.push(`DAS do excesso estimado: ${fmtBrl(res.das_excesso_estimado)} | Trava 80% violada: ${res.trava_80_compras_violada ? "Sim" : "Não"}`);
    if (res.comparativo_mei_vs_me) {
      rows.push(
        `Lucro líquido anual estimado: MEI ${fmtBrl(res.comparativo_mei_vs_me.lucro_liquido_estimado_mei)} × ME ${fmtBrl(res.comparativo_mei_vs_me.lucro_liquido_estimado_me)}`,
      );
    }
  } else if (toolId === "perdao") {
    rows.push(`Modalidade LC 238: ${res.modalidade_remissao} | Elegível: ${res.elegivel_remissao ? "Sim" : "Não"}`);
    rows.push(`Valor federal elegível ao perdão: ${fmtBrl(res.valor_estimado_perdoado)} | ICMS/ISS residual: ${fmtBrl(res.valor_residual_icms_iss_nao_perdoado)}`);
  } else if (toolId === "funcionario") {
    rows.push(`Custo real mensal (${res.quantidade_empregados} empr.): ${fmtBrl(res.custo_real_mensal_total)} (excede limite: ${res.excede_limite_empregados ? "Sim" : "Não"})`);
  } else if (toolId === "preco-nfse") {
    rows.push(`Preço sugerido: ${fmtBrl(res.preco_venda_sugerido)} | Modalidade NF: ${res.modalidade_nf}`);
  } else if (toolId === "compras-publicas") {
    rows.push(`Rota: ${res.rota_recomendada} | Impacto no teto: ${res.impacto_teto_mei}`);
  } else if (toolId === "irpf-mei") {
    rows.push(`Lucro líquido MEI: ${fmtBrl(res.lucro_liquido_mei)} (Isento: ${fmtBrl(res.parcela_isenta_mei)} | Tributável: ${fmtBrl(res.parcela_tributavel_mei)})`);
    rows.push(`IRPF anual estimado: ${fmtBrl(res.irpf_anual_devido)} | Economia c/ contabilidade: ${fmtBrl(res.economia_escrituracao_contabil)}`);
  } else if (toolId === "fator-r") {
    rows.push(`Recomendado: ${res.anexo_recomendado} | Pró-labore ótimo: ${fmtBrl(res.pro_labore_otimo_mensal)}/mês | Economia anual: ${fmtBrl(res.economia_anual_fator_r)}`);
  } else if (toolId === "previdencia-mei") {
    rows.push(`Qualidade de segurado: ${res.status_qualidade_segurado} | INSS DAS: ${fmtBrl(res.inss_das_mensal)} | GPS ${res.codigo_gps_complementacao}: ${fmtBrl(res.gps_1910_mensal)}/mês`);
  } else if (toolId === "reforma-tributaria") {
    rows.push(`Recomendação: ${res.regime_recomendado} | Saldo competitivo B2B anual: ${fmtBrl(res.saldo_competitivo_b2b_anual)}`);
  } else if (toolId === "exportacao-servicos") {
    rows.push(`Liquidez mensal BRL: ${fmtBrl(res.valor_liquido_mensal_brl)} | Economia tributária: ${fmtBrl(res.economia_tributaria_exportacao_mensal)}/mês`);
  } else if (toolId === "conflitos-mei") {
    rows.push(`Status geral: ${res.status_geral} | Excede teto INSS: ${res.excede_teto_inss ? "Sim" : "Não"} | Seguro-Desemprego: ${res.seguro_desemprego_status}`);
  } else if (toolId === "credito-mei") {
    rows.push(`Melhor linha: ${res.melhor_linha_nome} (${res.sistema?.toUpperCase()}) | Economia máx. vs. mercado: ${fmtBrl(res.economia_maxima_vs_mercado_brl)}`);
  } else if (toolId === "livro-caixa") {
    rows.push(`Receita Bruta Anual (${res.ano}): ${fmtBrl(res.receita_bruta_total_anual)} (${res.percentual_teto_atingido_pct}% do teto)`);
    rows.push(`Espelho DASN-SIMEI -> Comércio/Indústria: ${fmtBrl(res.dasn_comercio_industria_transporte)} | Serviços: ${fmtBrl(res.dasn_servicos_geral)}`);
    rows.push(`Compras: ${fmtBrl(res.compras_mercadorias_total)} | Despesas: ${fmtBrl(res.despesas_comprovadas_total)} | Lucro líquido: ${fmtBrl(res.lucro_liquido_anual)}`);
  } else if (toolId === "guia-mei") {
    rows.push(`Operação: ${res.titulo_fluxo} | Taxa oficial no portal .gov.br: ${fmtBrl(res.custo_oficial_portal_brl)} | Alerta golpe ativo: ${res.alerta_golpe_ativo ? "SIM" : "Não"}`);
  } else if (toolId === "segregacao-pgdas") {
    rows.push(`PGDAS-D (${res.anexo}, faixa ${res.faixa_simples}): DAS cheio ${fmtBrl(res.das_sem_segregacao_mensal)} -> segregado ${fmtBrl(res.das_com_segregacao_mensal)}/mês`);
    rows.push(`Economia mensal: ${fmtBrl(res.economia_mensal)} (${fmtBrl(res.economia_anual)}/ano) | Recuperação líquida ${res.meses_retroativos_recuperacao}m: ${fmtBrl(res.recuperacao_liquida_estimada)}`);
  } else if (toolId === "simples-vs-presumido") {
    rows.push(`Simples (${res.simples_nacional?.anexo_aplicado}, faixa ${res.simples_nacional?.faixa_simples}): ${fmtBrl(res.simples_nacional?.custo_total_mensal)}/mês | Presumido: ${fmtBrl(res.lucro_presumido?.custo_total_mensal)}/mês`);
    rows.push(`Regime indicado: ${res.regime_recomendado} | Economia anual: ${fmtBrl(res.economia_anual_melhor_regime)}`);
  } else if (toolId === "nanoempreendedor") {
    rows.push(`Enquadramento indicado: ${res.enquadramento_recomendado} | Renda líquida anual: ${fmtBrl(res.renda_liquida_recomendada_anual)}`);
    rows.push(`Teto Nanoempreendedor: ${fmtBrl(res.limite_nanoempreendedor_anual)} (bruto efetivo: ${fmtBrl(res.teto_bruto_efetivo_nano_anual)}) | Teto MEI: ${fmtBrl(res.limite_mei_anual)}`);
  } else if (toolId === "retirada-socios-me") {
    rows.push(`Simples ${res.anexo_aplicado} | Pró-labore: ${fmtBrl(res.pro_labore_aplicado_total_mensal)}/mês | Lucro isento: ${fmtBrl(res.lucro_isento_total_mensal)}/mês`);
    rows.push(`Trava R$ 50k acionada: ${res.qualquer_socio_aciona_trava_50k ? "SIM" : "Não"} | Tipo indicado: ${String(res.natureza_juridica_recomendada || "").toUpperCase()} | Economia calendário: ${fmtBrl(res.economia_anual_calendario_total)}/ano`);
  } else if (toolId === "parcelamento-dividas") {
    rows.push(`Dívida consolidada (${res.porte?.toUpperCase()}): ${fmtBrl(res.divida_consolidada_total)} | Modalidade indicada: ${res.modalidade_recomendada}`);
    rows.push(`Economia máxima estimada: ${fmtBrl(res.economia_maxima_estimada)} | Salto anual exclusão Simples: +${fmtBrl(res.salto_tributario_anual_exclusao)}/ano`);
  } else if (toolId === "unit-economics-difal") {
    rows.push(`DIFAL (${res.uf_origem} -> ${res.uf_destino}, ${res.base_difal_tipo}): ${fmtBrl(res.difal_aplicado_unitario)}/un. | CMV efetivo: ${fmtBrl(res.cmv_efetivo_unitario)}`);
    rows.push(`Melhor canal: ${res.melhor_canal_nome} (${fmtBrl(res.melhor_margem_unitaria)}/un.) | Pior canal: ${res.pior_canal_nome} (${fmtBrl(res.pior_margem_unitaria)}/un.)`);
    rows.push(`Trava 80% MEI: ${res.trava_80_compras_violada ? "VIOLADA" : "OK"} (${String(res.razao_compras_faturamento_pct || "0").replace(".", ",")}% compras/receita)`);
  } else if (toolId === "rescisao-equipe") {
    rows.push(`Desembolso TRCT (${res.trct?.tipo_desligamento}, prazo ${res.trct?.prazo_pagamento_dias_corridos}d): ${fmtBrl(res.trct?.desembolso_imediato_caixa_total)} | Impacto além provisão: ${fmtBrl(res.trct?.impacto_liquido_alem_provisao)}`);
    rows.push(`Picos 13º (Nov/Dez equipe): ${fmtBrl(res.calendario_picos?.pico_caixa_13_novembro_equipe)} / ${fmtBrl(res.calendario_picos?.pico_caixa_13_dezembro_equipe)} | Férias equipe: ${fmtBrl(res.calendario_picos?.desembolso_ferias_equipe)}`);
    rows.push(`Reserva mensal equipe: ${fmtBrl(res.calendario_picos?.reserva_mensal_recomendada_equipe)}/mês | Fator R c/ equipe: ${String(res.fator_r_com_equipe_pct || "0").replace(".", ",")}% (Destrava Anexo III: ${res.destrava_fator_r_anexo_iii ? "SIM" : "Não"})`);
  } else if (toolId === "calendario-obrigacoes") {
    rows.push(`Calendário ${res.ano_calendario} (${res.porte_perfil}): ${res.total_eventos} obrigações (${res.eventos_criticos} críticas)`);
    rows.push(`Arquivo .ics: ${res.ics_nome_arquivo} | Alarme: ${res.dias_antecedencia_alerta}d${res.incluir_alerta_vespera ? " + véspera" : ""}`);
    rows.push(`Checklists incluídos: DET (${(res.checklist_det || []).length} itens) + NFS-e Padrão Nacional (${(res.checklist_nfse_nacional || []).length} itens)`);
  } else if (toolId === "capital-de-giro-split") {
    rows.push(`Ciclo financeiro: ${res.ciclo_financeiro_dias} dias (operacional ${res.ciclo_operacional_dias}d) | Regime: ${res.regime_tributario} (${res.fase_reforma})`);
    rows.push(`NCG clássica: ${fmtBrl(res.ncg_antes_split)} | Impacto Split Payment: +${fmtBrl(res.impacto_split_na_ncg)} | NCG após Split: ${fmtBrl(res.ncg_apos_split)}`);
    rows.push(`Reserva mínima: ${fmtBrl(res.reserva_minima_recomendada)} | Caixa atual: ${fmtBrl(res.caixa_atual_disponivel)} | Déficit giro: ${fmtBrl(res.deficit_capital_giro)}`);
  } else if (toolId === "validador-xml") {
    rows.push(`XML (${String(res.tipo_documento || "").toUpperCase()}, ${res.regime_emitente}, ${res.ano_competencia}): Valor ${fmtBrl(res.valor_total_documento)}`);
    rows.push(`Diagnóstico: ${res.total_erros} erro(s) | ${res.total_alertas} alerta(s) | ${res.total_ok} OK (Bloco IBS/CBS: ${res.possui_bloco_ibs_cbs ? "Sim" : "Não"})`);
    rows.push(`Parcelas PGDAS-D: Monofásico ${fmtBrl(res.receita_monofasica_identificada)} | ICMS-ST ${fmtBrl(res.receita_icms_st_identificada)} | ISS Retido ${fmtBrl(res.receita_iss_retido_identificada)}`);
  } else if (toolId === "raio-x") {
    rows.push(`Score Saúde Fiscal: ${res.score_saude_fiscal}/100 (${res.saude_geral}) | Módulos executados: ${res.total_modulos_executados}`);
    rows.push(`Riscos identificados: ${res.total_riscos_identificados} (Top 3 exposição: ${fmtBrl(res.risco_financeiro_anual_top3)})`);
    rows.push(`Economias identificadas: ${res.total_economias_identificadas} (Top 3 ganho anual: ${fmtBrl(res.economia_potencial_anual_top3)})`);
  }
  return rows;
}

export function buildProtocolText({
  toolId = "cnae",
  toolTitle = "",
  refDateLabel = "",
  versionLabel = "",
  paramsSummary = [],
  result = null,
}) {
  const channel = detectMeiProtocolChannel(toolId, result);
  const lines = [
    `MINUTA DE BRIEFING CONTÁBIL / PROTOCOLO OFICIAL (ZERO-PII) — ${channel.destino}`,
    `Destinatário: ${channel.destinatarioPlaceholder}`,
    `Assunto: ${channel.assuntoPadrao}`,
    `Módulo utilizado: ${cleanText(toolTitle) || toolId}`,
    `Titular: [NOME DO TITULAR] | CNPJ: [CNPJ DO MEI] | CPF: [CPF DO TITULAR] | Ref.: [DATA / PROTOCOLO]`,
    "IMPORTANTE: Preencha [NOME DO TITULAR], [CNPJ DO MEI] e [CPF DO TITULAR] APENAS após copiar este texto e fora desta aplicação.",
    "",
    "1. PARÂMETROS DA SIMULAÇÃO:",
  ];

  if (versionLabel) lines.push(`- Tabela normativa: ${cleanText(versionLabel)}`);
  if (refDateLabel) lines.push(`- Data de vigência selecionada: ${cleanText(refDateLabel)}`);
  const safeParams = Array.isArray(paramsSummary) ? paramsSummary.slice(0, 16) : [];
  if (safeParams.length > 0) {
    for (const item of safeParams) {
      if (item?.label && item?.value !== undefined) {
        lines.push(`- ${cleanText(item.label)}: ${cleanText(item.value)}`);
      }
    }
  } else {
    lines.push("- Parâmetros padrão carregados para a competência selecionada.");
  }

  lines.push("");
  lines.push("2. SÍNTESE TÉCNICA E ALERTAS APURADOS:");
  const highlights = extractProtocolHighlights(toolId, result);
  for (const h of highlights) {
    lines.push(`- ${cleanText(h)}`);
  }
  for (const alertMsg of (result?.alertas ?? []).slice(0, 5)) {
    lines.push(`- Alerta: ${cleanText(alertMsg)}`);
  }
  if (highlights.length === 0 && !(result?.alertas?.length > 0)) {
    lines.push("- Resultado informativo gerado offline sem alertas críticos adicionais.");
  }

  lines.push("");
  lines.push("3. BASE LEGAL E CANAIS OFICIAIS:");
  lines.push(`- Referência normativa sintética: ${channel.referenciaLegal}`);
  const legalList = Array.isArray(result?.fundamento_legal) ? result.fundamento_legal : [];
  for (const cit of legalList.slice(0, 4)) {
    lines.push(`- ${cleanText(cit.norma)} (${cleanText(cit.dispositivo)})${cit.url_oficial ? ` — ${cit.url_oficial}` : ""}`);
  }
  const stepList = Array.isArray(result?.passos_praticos) ? result.passos_praticos : [];
  for (const st of stepList.slice(0, 3)) {
    if (st?.url_oficial) {
      lines.push(`- Canal oficial (${cleanText(st.canal)}): ${st.url_oficial}`);
    }
  }

  lines.push("");
  lines.push("4. ENCAMINHAMENTO / PEDIDO OBJETIVO:");
  lines.push(channel.pedidoObjetivo);
  lines.push("");
  lines.push(
    "AVISO: Texto gerado localmente pelo mei-br sem coleta de dados pessoais (Zero-PII). Confira os documentos originais antes de protocolar ou enviar.",
  );

  return lines.join("\n");
}

