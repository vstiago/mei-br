/**
 * Serialização Zero-PII de configuração de ferramenta em fragmento de URL (`#t=...&d=...&s=...`).
 * Nunca utiliza query string (`?`) para que nenhum parâmetro trafegue em logs HTTP.
 */

export const MAX_SHARE_PAYLOAD_CHARS = 4096;

export const PII_FIELD_DENYLIST_RE =
  /^(cnpj|cpf|nis|pis|pasep|nit|nome|name|nome_completo|razao_social|nome_fantasia|endereco|address|cep|email|telefone|celular|whatsapp|rg|inscricao_estadual|ie|inscricao_municipal|im|chave_nfe|numero_nfe|chave_nfse|numero_nfse|chave_pix|pix|conta_bancaria|numero_conta|agencia|numero_cartao|cartao_credito|cvv|codigo_acesso_simples|codigo_acesso|esocial_codigo|codigo_acesso_esocial|numero_dae|nis_empregado|codigo_barras|linha_digitavel|titulo_eleitoral|numero_autos|processo_judicial|numero_recibo_dasn|senha|token)$/i;

const FORMATTED_CPF_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;
const SPACED_CPF_RE = /(?<!\d)\d{3}\s\d{3}\s\d{3}\s\d{2}(?!\d)/;
const FORMATTED_CNPJ_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/;
const FORMATTED_NIS_RE = /\b\d{3}\.\d{5}\.\d{2}-\d\b/;
const FORMATTED_CEP_RE = /(?<!\d)\d{5}-\d{3}(?!\d)/;
const FORMATTED_PHONE_RE = /(?<!\d)(?:\+55\s*)?\(?\d{2}\)?\s*9?\d{4}-\d{4}(?!\d)/;
const NFE_KEY_RE = /(?<!\d)\d{44}(?!\d)/;
const ELEVEN_DIGITS_RE = /(?<!\d)\d{11}(?!\d)/;
const FOURTEEN_DIGITS_RE = /(?<!\d)\d{14}(?!\d)/;
const UUID_PIX_RE = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export function containsPiiInInput(value, seen = new Set()) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (FORMATTED_CPF_RE.test(value)) return "Possível CPF formatado detectado.";
    if (SPACED_CPF_RE.test(value)) return "Possível CPF com espaços detectado.";
    if (FORMATTED_CNPJ_RE.test(value)) return "Possível CNPJ formatado detectado.";
    if (FORMATTED_NIS_RE.test(value)) return "Possível NIS/PIS/PASEP formatado detectado.";
    if (NFE_KEY_RE.test(value)) return "Sequência de 44 dígitos (possível chave NF-e/NFC-e/NFS-e) detectada.";
    if (FORMATTED_CEP_RE.test(value)) return "Possível CEP formatado detectado.";
    if (FORMATTED_PHONE_RE.test(value)) return "Possível telefone formatado detectado.";
    if (FOURTEEN_DIGITS_RE.test(value)) return "Sequência de 14 dígitos (possível CNPJ) detectada.";
    if (ELEVEN_DIGITS_RE.test(value)) return "Sequência de 11 dígitos (possível CPF/NIS/telefone) detectada.";
    if (UUID_PIX_RE.test(value)) return "Possível chave aleatória Pix (UUID) detectada.";
    if (EMAIL_RE.test(value)) return "Possível endereço de e-mail detectado.";
    return null;
  }
  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const reason = containsPiiInInput(item, seen);
      if (reason) return reason;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value)) {
    if (PII_FIELD_DENYLIST_RE.test(String(k).trim()) && v !== null && v !== undefined && String(v).trim() !== "") {
      return `Campo identificador '${k}' não é permitido pela política zero-PII.`;
    }
    const nested = containsPiiInInput(v, seen);
    if (nested) return nested;
  }
  return null;
}

function encodeBase64UrlUtf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlUtf8(encoded) {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (encoded.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function serializeShareFragment(toolId, refDate, formState) {
  const piiReason = containsPiiInInput(formState);
  if (piiReason) {
    throw new Error(piiReason);
  }
  const payload = JSON.stringify({ t: toolId, d: refDate, f: formState });
  if (payload.length > MAX_SHARE_PAYLOAD_CHARS) {
    throw new Error("Estado compartilhado excede o tamanho máximo permitido.");
  }
  const encoded = encodeBase64UrlUtf8(payload);
  return `#s=${encoded}`;
}

export function parseShareFragment(hashString) {
  if (!hashString || !String(hashString).startsWith("#")) {
    return null;
  }
  const rawHash = String(hashString).slice(1);
  const params = new URLSearchParams(rawHash);
  const s = params.get("s");
  if (!s || s.length > MAX_SHARE_PAYLOAD_CHARS * 6) {
    return null;
  }
  try {
    const decoded = decodeBase64UrlUtf8(s);
    if (decoded.length > MAX_SHARE_PAYLOAD_CHARS) {
      return null;
    }
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || containsPiiInInput(parsed)) {
      return null;
    }
    return {
      toolId: typeof parsed.t === "string" ? parsed.t : null,
      refDate: typeof parsed.d === "string" ? parsed.d : null,
      formState:
        parsed.f && typeof parsed.f === "object" && !Array.isArray(parsed.f) ? parsed.f : {},
    };
  } catch {
    return null;
  }
}
