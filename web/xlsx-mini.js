/**
 * Mini motor OOXML (.xlsx) zero-dependência e 100% offline para o mei-br.
 * Suporta escrita com fórmulas + formatação BRL e leitura de ZIP STORE/DEFLATE + sharedStrings.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

const MAX_ZIP_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 200;
export const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function colIndexToLetter(index) {
  let n = Math.trunc(Number(index));
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Índice de coluna inválido: ${index}`);
  }
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function colLetterToIndex(letters) {
  const clean = String(letters || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  if (!clean) return -1;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    idx = idx * 26 + (clean.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function unescapeXml(value) {
  return String(value ?? "").replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (_, entity) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const cp = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
      }
      if (entity.startsWith("#")) {
        const cp = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
      }
      return `&${entity};`;
    },
  );
}

export function zipStoreEntries(files) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const item of files) {
    const nameBytes = textEncoder.encode(item.name);
    const dataBytes =
      item.data instanceof Uint8Array ? item.data : textEncoder.encode(String(item.data ?? ""));
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(6, 0x0800, true);
    lfhView.setUint16(8, 0, true);
    lfhView.setUint16(10, dosTime, true);
    lfhView.setUint16(12, dosDate, true);
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, size, true);
    lfhView.setUint32(22, size, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localChunks.push(lfh, dataBytes);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, 0x0800, true);
    cdView.setUint16(10, 0, true);
    cdView.setUint16(12, dosTime, true);
    cdView.setUint16(14, dosDate, true);
    cdView.setUint32(16, checksum, true);
    cdView.setUint32(20, size, true);
    cdView.setUint32(24, size, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, 0, true);
    cdView.setUint16(32, 0, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    centralChunks.push(cd);
    offset += lfh.length + size;
  }

  let centralSize = 0;
  for (const c of centralChunks) centralSize += c.length;

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  const totalBytes = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const chunk of localChunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centralChunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  out.set(eocd, cursor);
  return out;
}

export async function inflateRawBytes(compressedBytes, maxBytes = MAX_ENTRY_BYTES) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Navegador/ambiente sem suporte a DecompressionStream ('deflate-raw').");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const payload =
    compressedBytes instanceof Uint8Array
      ? compressedBytes
      : new Uint8Array(compressedBytes);

  const writePromise = (async () => {
    await writer.write(payload);
    await writer.close();
  })().catch(() => {});

  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        await reader.cancel("ZIP_BOMB_LIMIT").catch(() => {});
        await writer.abort("ZIP_BOMB_LIMIT").catch(() => {});
        throw new Error(
          `Entrada compactada excede limite máximo de segurança (${maxBytes} bytes).`,
        );
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  await writePromise;

  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

export async function unzipEntries(input) {
  const bytes =
    input instanceof Uint8Array
      ? input
      : ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input);

  if (bytes.byteLength < 22) {
    throw new Error("Arquivo inválido: menor que cabeçalho ZIP mínimo.");
  }
  if (bytes.byteLength > MAX_ZIP_INPUT_BYTES) {
    throw new Error("Arquivo .xlsx excede o limite de segurança de 5 MB.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchMin = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= searchMin; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Arquivo .xlsx inválido: marcador ZIP (EOCD) não encontrado.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Arquivo .xlsx com entradas em excesso (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
  }
  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error("Arquivo .xlsx corrompido: Central Directory fora dos limites.");
  }

  const result = new Map();
  let cursor = cdOffset;
  let cumulativeBytes = 0;
  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Arquivo .xlsx corrompido no diretório central.");
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const entryName = textDecoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    cursor = nameStart + nameLen + extraLen + commentLen;

    if (entryName.endsWith("/")) continue;
    if (uncompressedSize > MAX_ENTRY_BYTES) {
      throw new Error(`Entrada '${entryName}' excede limite de 10 MB.`);
    }
    if (cumulativeBytes + uncompressedSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("Arquivo .xlsx excede o limite total descompactado de segurança (20 MB).");
    }
    if (
      localHeaderOffset + 30 > bytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(`Cabeçalho local inválido para '${entryName}'.`);
    }

    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Dados truncados para '${entryName}'.`);
    }

    const slice = bytes.subarray(dataStart, dataEnd);
    const remainingTotal = MAX_TOTAL_UNCOMPRESSED_BYTES - cumulativeBytes;
    const allowedBytes = Math.min(MAX_ENTRY_BYTES, remainingTotal);
    let entryBytes;
    if (method === 0) {
      if (slice.byteLength > allowedBytes) {
        throw new Error(`Entrada '${entryName}' excede limite de segurança.`);
      }
      entryBytes = new Uint8Array(slice);
    } else if (method === 8) {
      entryBytes = await inflateRawBytes(slice, allowedBytes);
    } else {
      throw new Error(`Método de compressão ZIP não suportado (${method}) em '${entryName}'.`);
    }
    cumulativeBytes += entryBytes.byteLength;
    result.set(entryName, entryBytes);
  }
  return result;
}

function sanitizeSheetName(name, fallbackIdx, used) {
  let clean = String(name ?? `Planilha${fallbackIdx}`)
    .replace(/[\[\]:*?/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) clean = `Planilha${fallbackIdx}`;
  clean = clean.slice(0, 31).trim();
  let candidate = clean;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`;
    candidate = `${clean.slice(0, 31 - tag.length)}${tag}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function buildStylesXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<numFmts count="1">',
    '<numFmt numFmtId="164" formatCode="&quot;R$ &quot;#,##0.00;-&quot;R$ &quot;#,##0.00;&quot;R$ &quot;0.00"/>',
    "</numFmts>",
    '<fonts count="4">',
    '<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '<font><b/><sz val="12"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    "</fonts>",
    '<fills count="4">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F5132"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F6"/></patternFill></fill>',
    "</fills>",
    '<borders count="3">',
    "<border><left/><right/><top/><bottom/><diagonal/></border>",
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    '<border><left/><right/><top style="thin"><color rgb="FF0F5132"/></top><bottom style="double"><color rgb="FF0F5132"/></bottom><diagonal/></border>',
    "</borders>",
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="7">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="164" fontId="3" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="0" fontId="3" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    "</cellXfs>",
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    "</styleSheet>",
  ].join("");
}

function renderCellXml(cell, ref) {
  if (cell === null || cell === undefined) return "";
  const spec =
    typeof cell === "object" && !Array.isArray(cell) ? cell : { v: cell };
  const styleAttr = Number.isInteger(spec.style) && spec.style > 0 ? ` s="${spec.style}"` : "";

  if (spec.type === "f" || spec.formula) {
    const cleanFormula = String(spec.formula ?? spec.v ?? "").replace(/^=/, "");
    const cachedVal =
      spec.v !== undefined && spec.v !== null && spec.v !== "" && !String(spec.v).startsWith("=")
        ? `<v>${escapeXml(spec.v)}</v>`
        : "";
    return `<c r="${ref}"${styleAttr}><f>${escapeXml(cleanFormula)}</f>${cachedVal}</c>`;
  }

  if (spec.type === "n" || (typeof spec.v === "number" && Number.isFinite(spec.v))) {
    const numVal = Number(spec.v);
    const safeNum = Number.isFinite(numVal) ? String(numVal) : "0";
    return `<c r="${ref}"${styleAttr} t="n"><v>${safeNum}</v></c>`;
  }

  const textVal = String(spec.v ?? "");
  return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(textVal)}</t></is></c>`;
}

function buildWorksheetXml(sheet) {
  const freezeRow = Number.isInteger(sheet.freezeRow) && sheet.freezeRow > 0 ? sheet.freezeRow : 0;
  const viewXml = freezeRow
    ? `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';

  const cols = Array.isArray(sheet.colWidths) && sheet.colWidths.length
    ? `<cols>${sheet.colWidths
        .map(
          (w, idx) =>
            `<col min="${idx + 1}" max="${idx + 1}" width="${Number(w) || 14}" customWidth="1"/>`,
        )
        .join("")}</cols>`
    : "";

  const rowsXml = (sheet.rows || [])
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = (row || [])
        .map((cell, cIdx) => renderCellXml(cell, `${colIndexToLetter(cIdx)}${rowNum}`))
        .join("");
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join("");

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    viewXml,
    cols,
    `<sheetData>${rowsXml}</sheetData>`,
    "</worksheet>",
  ].join("");
}

export function buildXlsxBytes(sheets) {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error("É necessário pelo menos uma planilha para gerar o arquivo .xlsx.");
  }

  const usedNames = new Set();
  const normalizedSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetName(s.name, idx + 1, usedNames),
    sheetNum: idx + 1,
  }));

  const entries = [
    {
      name: "[Content_Types].xml",
      data: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
        '<Default Extension="xml" ContentType="application/xml"/>',
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
        ...normalizedSheets.map(
          (s) =>
            `<Override PartName="/xl/worksheets/sheet${s.sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        ),
        "</Types>",
      ].join(""),
    },
    {
      name: "_rels/.rels",
      data: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
        "</Relationships>",
      ].join(""),
    },
    {
      name: "xl/workbook.xml",
      data: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
        "<sheets>",
        ...normalizedSheets.map(
          (s) => `<sheet name="${escapeXml(s.safeName)}" sheetId="${s.sheetNum}" r:id="rId${s.sheetNum}"/>`,
        ),
        "</sheets>",
        "</workbook>",
      ].join(""),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        ...normalizedSheets.map(
          (s) =>
            `<Relationship Id="rId${s.sheetNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.sheetNum}.xml"/>`,
        ),
        `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
        "</Relationships>",
      ].join(""),
    },
    {
      name: "xl/styles.xml",
      data: buildStylesXml(),
    },
    ...normalizedSheets.map((s) => ({
      name: `xl/worksheets/sheet${s.sheetNum}.xml`,
      data: buildWorksheetXml(s),
    })),
  ];

  return zipStoreEntries(entries);
}

function getAttr(attrString, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`, "i");
  const m = attrString.match(re);
  if (m) return unescapeXml(m[1]);
  const reSingle = new RegExp(`(?:^|\\s)${name}\\s*=\\s*'([^']*)'`, "i");
  const mSingle = attrString.match(reSingle);
  return mSingle ? unescapeXml(mSingle[1]) : "";
}

function parseSharedStrings(xmlText) {
  const strings = [];
  const siRe = /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/gi;
  let match;
  while ((match = siRe.exec(xmlText)) !== null) {
    const inner = match[1];
    const parts = [];
    const tRe = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/gi;
    let tMatch;
    while ((tMatch = tRe.exec(inner)) !== null) {
      parts.push(unescapeXml(tMatch[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function resolveFirstSheetTarget(entries) {
  let firstSheetName = "Planilha1";
  let targetPath = "xl/worksheets/sheet1.xml";

  const wbBytes = entries.get("xl/workbook.xml");
  const relsBytes = entries.get("xl/_rels/workbook.xml.rels");
  if (wbBytes) {
    const wbXml = textDecoder.decode(wbBytes);
    const sheetMatch = wbXml.match(/<(?:\w+:)?sheet\b([^>]*)\/?>/i);
    if (sheetMatch) {
      const attrs = sheetMatch[1];
      const nameAttr = getAttr(attrs, "name");
      if (nameAttr) firstSheetName = nameAttr;
      const rId = getAttr(attrs, "r:id") || getAttr(attrs, "id");
      if (rId && relsBytes) {
        const relsXml = textDecoder.decode(relsBytes);
        const relRe = /<(?:\w+:)?Relationship\b([^>]*)\/?>/gi;
        let relMatch;
        while ((relMatch = relRe.exec(relsXml)) !== null) {
          if (getAttr(relMatch[1], "Id") === rId) {
            let tgt = getAttr(relMatch[1], "Target").replace(/^\/+/, "");
            if (!tgt.startsWith("xl/")) tgt = `xl/${tgt}`;
            if (entries.has(tgt)) targetPath = tgt;
            break;
          }
        }
      }
    }
  }
  if (!entries.has(targetPath)) {
    const fallback = [...entries.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
    if (fallback) targetPath = fallback;
  }
  return { firstSheetName, targetPath };
}

function extractInlineText(cellBody) {
  const parts = [];
  const tRe = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/gi;
  let m;
  while ((m = tRe.exec(cellBody)) !== null) {
    parts.push(unescapeXml(m[1]));
  }
  return parts.join("");
}

export async function readXlsxFirstSheetRows(arrayBuffer) {
  const entries = await unzipEntries(arrayBuffer);
  const { firstSheetName, targetPath } = resolveFirstSheetTarget(entries);
  const sheetBytes = entries.get(targetPath);
  if (!sheetBytes) {
    throw new Error("Planilha principal (.xlsx) não encontrada dentro do arquivo.");
  }

  const ssBytes = entries.get("xl/sharedStrings.xml");
  const sharedStrings = ssBytes ? parseSharedStrings(textDecoder.decode(ssBytes)) : [];
  const sheetXml = textDecoder.decode(sheetBytes);

  const rows = [];
  const rowRe = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    const rowValues = [];
    let autoColIdx = 0;

    const cellRe = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/gi;
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] || "";
      const body = cellMatch[2] || "";
      const refAttr = getAttr(attrs, "r");
      let colIdx = autoColIdx;
      if (refAttr) {
        const colLetters = refAttr.replace(/\d+/g, "");
        const parsedIdx = colLetterToIndex(colLetters);
        if (parsedIdx >= 0) colIdx = parsedIdx;
      }
      autoColIdx = colIdx + 1;

      const cellType = getAttr(attrs, "t");
      const vMatch = body.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/i);
      const rawV = vMatch ? unescapeXml(vMatch[1]) : "";

      let val = "";
      if (cellType === "s") {
        const ssIdx = Number.parseInt(rawV, 10);
        val = Number.isInteger(ssIdx) && ssIdx >= 0 && ssIdx < sharedStrings.length ? sharedStrings[ssIdx] : "";
      } else if (cellType === "inlineStr") {
        val = extractInlineText(body) || rawV;
      } else if (cellType === "str" || cellType === "e") {
        val = rawV;
      } else if (cellType === "b") {
        val = rawV === "1" ? "TRUE" : "FALSE";
      } else {
        val = rawV;
      }

      while (rowValues.length < colIdx) rowValues.push("");
      rowValues[colIdx] = val;
    }

    if (rowValues.some((cell) => String(cell).trim() !== "")) {
      rows.push(rowValues);
    }
  }

  return { sheetName: firstSheetName, rows };
}
