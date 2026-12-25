// @ts-check
/**
 * Serialização segura em fragmento de URL (`#s=...`) sem coleta de dados pessoais.
 * Adaptador fino sobre `./vendor/ecobr/pii-guard.js` e `./vendor/ecobr/share-state-core.js`.
 */

import { PII_FIELD_DENYLIST_RE, containsPiiInInput } from "./vendor/ecobr/pii-guard.js";
import {
  MAX_SHARE_PAYLOAD_CHARS,
  encodeSharePayload,
  parseFragmentShareHash,
} from "./vendor/ecobr/share-state-core.js";

/**
 * @typedef {object} MeiShareFragmentParsed
 * @property {string | null} toolId
 * @property {string | null} refDate
 * @property {Record<string, unknown>} formState
 */

export { MAX_SHARE_PAYLOAD_CHARS, PII_FIELD_DENYLIST_RE, containsPiiInInput };

/**
 * @param {string} toolId
 * @param {string | null | undefined} refDate
 * @param {Record<string, unknown>} formState
 * @returns {string}
 */
export function serializeShareFragment(toolId, refDate, formState) {
  const encoded = encodeSharePayload(
    { t: toolId, d: refDate, f: formState },
    { maxChars: MAX_SHARE_PAYLOAD_CHARS },
  );
  return `#s=${encoded}`;
}

/**
 * @param {string | null | undefined} hashString
 * @returns {MeiShareFragmentParsed | null}
 */
export function parseShareFragment(hashString) {
  const parsed = parseFragmentShareHash(hashString, { maxChars: MAX_SHARE_PAYLOAD_CHARS });
  if (!parsed?.payload) {
    return null;
  }
  const { payload } = parsed;
  return {
    toolId: typeof payload.t === "string" ? payload.t : null,
    refDate: typeof payload.d === "string" ? payload.d : null,
    formState:
      payload.f && typeof payload.f === "object" && !Array.isArray(payload.f)
        ? /** @type {Record<string, unknown>} */ (payload.f)
        : {},
  };
}
