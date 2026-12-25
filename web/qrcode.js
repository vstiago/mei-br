// @ts-check
/**
 * Encoder QR Code ISO/IEC 18004 puro offline em JavaScript.
 * Adaptador fino que delega a implementação compartilhada de `@vstiago/ecobr-kit`.
 */

export {
  __QR_TEST_INTERNALS,
  createQrSvgElement,
  encodeQrMatrix,
  qrMatrixToSvgPath,
} from "./vendor/ecobr/qrcode.js";
