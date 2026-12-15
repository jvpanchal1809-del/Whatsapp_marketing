const { Readable } = require("stream");
const ExcelJS = require("exceljs");
const { AppError } = require("../utils/helpers");

const MAX_XLSX_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_XLSX_SHEETS = 25;
const MAX_XLSX_ROWS = 10000;
const MAX_XLSX_COLS = 120;
const MAX_RECORDED_ERRORS = 2000;

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) on CSV export.
 */
function sanitizeCsvCell(value) {
  let str = value === undefined || value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function buildImportErrorCsv(rowErrors = []) {
  const header = ["Source File", "Worksheet", "Row", "Import Status", "Name", "Email", "Phone", "Reason"].map(sanitizeCsvCell).join(",");
  const lines = [header];
  for (const err of rowErrors) {
    lines.push(
      [
        err.sourceFile ?? "",
        err.sourceSheet ?? "",
        err.rowNumber ?? "",
        err.importStatus ?? "FAILED",
        err.name ?? "",
        err.email ?? "",
        err.phone ?? "",
        err.reason ?? "",
      ]
        .map(sanitizeCsvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

function extractSafeCellValue(raw) {
  if (raw === undefined || raw === null) return "";
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? "" : raw.toISOString().slice(0, 10);
  }
  if (typeof raw === "object") {
    if (Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part?.text || "").join("").trim();
    }
    if (raw.text !== undefined) return String(raw.text).trim();
    if (raw.result !== undefined) {
      return typeof raw.result === "object" && raw.result?.error ? "" : String(raw.result ?? "").trim();
    }
    if (raw.hyperlink !== undefined) return String(raw.hyperlink).trim();
    return "";
  }
  return String(raw).trim();
}

function validateXlsxBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new AppError(400, "Uploaded Excel file is empty or invalid.");
  }
  if (buffer.length > MAX_XLSX_BYTES) {
    throw new AppError(400, `Excel file exceeds the ${Math.round(MAX_XLSX_BYTES / (1024 * 1024))} MB upload limit.`);
  }
  // XLSX files are OpenXML ZIP archives starting with PK\x03\x04
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
    throw new AppError(400, "Invalid .xlsx file signature. Only authentic Excel (.xlsx) files are accepted.");
  }
}

function detectBestHeaderRow(sampleRows = []) {
  // Prefer the first row within the first 5 non-empty rows containing >=2 header-like labels
  const headerKeywords = /^(name|full.?name|email|e-mail|phone|mobile|whatsapp|contact|group|city|company|industry|tag)/i;
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(5, sampleRows.length);
  for (let i = 0; i < limit; i++) {
    const cells = sampleRows[i].map((c) => String(c || "").trim()).filter(Boolean);
    if (!cells.length) continue;
    let score = cells.filter((c) => headerKeywords.test(c)).length * 3;
    const textCount = cells.filter((c) => !/@/.test(c) && !/^\+?\d{7,}$/.test(c)).length;
    score += textCount;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function extractRowArray(row, maxCols = MAX_XLSX_COLS) {
  const vals = Array.isArray(row.values) ? row.values : [];
  // ExcelJS row.values is 1-indexed (index 0 is undefined)
  const sliceLen = Math.min(vals.length, maxCols + 1);
  const out = [];
  for (let c = 1; c < sliceLen; c++) {
    out.push(extractSafeCellValue(vals[c]));
  }
  // Trim trailing empty cells
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out;
}

async function loadWorkbookFallbackMeta(buffer, { sheetName = "", headerRowIndex = null } = {}) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  if (wb.worksheets.length > MAX_XLSX_SHEETS) {
    throw new AppError(400, `Workbook exceeds maximum allowed ${MAX_XLSX_SHEETS} worksheets.`);
  }
  if (!wb.worksheets.length) {
    throw new AppError(400, "Excel workbook contains no worksheets.");
  }

  const sheetsMeta = wb.worksheets.map((ws) => ({
    name: ws.name,
    rowCount: ws.actualRowCount || ws.rowCount || 0,
  }));
  const targetWs = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0];
  if (!targetWs) {
    throw new AppError(400, `Worksheet "${sheetName}" was not found in the workbook.`);
  }
  if ((targetWs.actualRowCount || targetWs.rowCount || 0) > MAX_XLSX_ROWS + 1) {
    throw new AppError(400, `Worksheet "${targetWs.name}" exceeds the maximum ${MAX_XLSX_ROWS.toLocaleString()} rows limit.`);
  }

  const selectedSheetRows = [];
  targetWs.eachRow((row, rowNumber) => {
    if (selectedSheetRows.length >= 15) return;
    const arr = extractRowArray(row);
    if (arr.some((v) => v !== "")) {
      selectedSheetRows.push({ rowNumber, cells: arr });
    }
  });

  const rawMatrices = selectedSheetRows.map((r) => r.cells);
  let headerOffset = 0;
  if (headerRowIndex !== null && headerRowIndex !== undefined && Number(headerRowIndex) >= 1) {
    const foundIdx = selectedSheetRows.findIndex((r) => r.rowNumber >= Number(headerRowIndex));
    headerOffset = foundIdx >= 0 ? foundIdx : 0;
  } else {
    headerOffset = detectBestHeaderRow(rawMatrices);
  }
  const headerMeta = selectedSheetRows[headerOffset] || { rowNumber: 1, cells: [] };
  const rawHeaderCells = headerMeta.cells;
  const maxWidth = Math.max(rawHeaderCells.length, ...rawMatrices.slice(headerOffset + 1).map((r) => r.length), 0);
  const headers = [];
  for (let i = 0; i < maxWidth; i++) {
    headers.push(rawHeaderCells[i] ? String(rawHeaderCells[i]).trim() : `Column ${i + 1}`);
  }
  const sampleRows = rawMatrices.slice(headerOffset + 1, headerOffset + 6).map((r) => {
    const padded = [...r];
    while (padded.length < maxWidth) padded.push("");
    return padded;
  });

  return {
    worksheets: sheetsMeta,
    selectedSheet: targetWs.name,
    headerRowNumber: headerMeta.rowNumber,
    headers,
    sampleRows,
    totalSheetRows: targetWs.actualRowCount || targetWs.rowCount || 0,
  };
}

/**
 * Inspects an .xlsx buffer using streaming WorkbookReader (falling back cleanly to bounded Workbook load if zip entry order triggers ExcelJS stream model ordering edge case).
 */
async function inspectXlsxBuffer(buffer, { sheetName = "", headerRowIndex = null } = {}) {
  validateXlsxBuffer(buffer);

  const sheetsMeta = [];
  let selectedSheetRows = [];
  let targetSheetFound = false;

  try {
    const stream = Readable.from(buffer);
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(stream, {
      sharedStrings: "cache",
      hyperlinks: "ignore",
      styles: "ignore",
      worksheets: "emit",
    });

    for await (const worksheetReader of reader) {
      if (sheetsMeta.length >= MAX_XLSX_SHEETS) {
        throw new AppError(400, `Workbook exceeds maximum allowed ${MAX_XLSX_SHEETS} worksheets.`);
      }
      const wsName = worksheetReader.name || `Sheet ${sheetsMeta.length + 1}`;
      const shouldInspect = sheetName ? wsName === sheetName : sheetsMeta.length === 0;
      let rowCount = 0;

      for await (const row of worksheetReader) {
        rowCount++;
        if (rowCount > MAX_XLSX_ROWS + 1) {
          throw new AppError(400, `Worksheet "${wsName}" exceeds the maximum ${MAX_XLSX_ROWS.toLocaleString()} rows limit.`);
        }
        if (shouldInspect && selectedSheetRows.length < 15) {
          const arr = extractRowArray(row);
          if (arr.some((v) => v !== "")) {
            selectedSheetRows.push({ rowNumber: rowCount, cells: arr });
          }
        }
      }

      sheetsMeta.push({ name: wsName, rowCount });
      if (shouldInspect) targetSheetFound = true;
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    return loadWorkbookFallbackMeta(buffer, { sheetName, headerRowIndex });
  }

  if (!sheetsMeta.length) {
    throw new AppError(400, "Excel workbook contains no worksheets.");
  }
  if (sheetName && !targetSheetFound) {
    throw new AppError(400, `Worksheet "${sheetName}" was not found in the workbook.`);
  }

  const activeSheet = sheetName || sheetsMeta[0].name;
  const rawMatrices = selectedSheetRows.map((r) => r.cells);
  let headerOffset = 0;
  if (headerRowIndex !== null && headerRowIndex !== undefined && Number(headerRowIndex) >= 1) {
    const foundIdx = selectedSheetRows.findIndex((r) => r.rowNumber >= Number(headerRowIndex));
    headerOffset = foundIdx >= 0 ? foundIdx : 0;
  } else {
    headerOffset = detectBestHeaderRow(rawMatrices);
  }

  const headerMeta = selectedSheetRows[headerOffset] || { rowNumber: 1, cells: [] };
  const rawHeaderCells = headerMeta.cells;
  const maxWidth = Math.max(rawHeaderCells.length, ...rawMatrices.slice(headerOffset + 1).map((r) => r.length), 0);
  const headers = [];
  for (let i = 0; i < maxWidth; i++) {
    headers.push(rawHeaderCells[i] ? String(rawHeaderCells[i]).trim() : `Column ${i + 1}`);
  }
  const sampleRows = rawMatrices.slice(headerOffset + 1, headerOffset + 6).map((r) => {
    const padded = [...r];
    while (padded.length < maxWidth) padded.push("");
    return padded;
  });

  return {
    worksheets: sheetsMeta,
    selectedSheet: activeSheet,
    headerRowNumber: headerMeta.rowNumber,
    headers,
    sampleRows,
    totalSheetRows: sheetsMeta.find((s) => s.name === activeSheet)?.rowCount || 0,
  };
}

/**
 * Streams rows from an .xlsx worksheet into mapped raw contact payloads + row-level error tracking.
 */
async function parseXlsxContactsStream(buffer, options = {}) {
  validateXlsxBuffer(buffer);
  const {
    sheetName = "",
    headerRowNumber = 1,
    nameCol = -1,
    phoneCol = -1,
    emailCol = -1,
    groupCol = -1,
    customFieldCols = [], // optional explicit list of column indexes to treat as customFields
    consentSource = "Excel Import",
  } = options;

  let headers = [];
  const rows = [];
  let targetProcessed = false;

  const mapRow = (rNum, arr) => {
    if (rNum < Number(headerRowNumber || 1)) return;
    if (rNum === Number(headerRowNumber || 1)) {
      headers = arr.map((h, idx) => (h ? String(h).trim() : `Column ${idx + 1}`));
      return;
    }
    if (!arr.some((v) => v !== "")) return;

    const standardIndices = new Set([nameCol, phoneCol, emailCol, groupCol].filter((i) => Number(i) >= 0));
    const custom = {};
    for (let c = 0; c < Math.max(headers.length, arr.length); c++) {
      if (standardIndices.has(c)) continue;
      if (Array.isArray(customFieldCols) && customFieldCols.length > 0 && !customFieldCols.includes(c)) continue;
      const val = arr[c] !== undefined ? String(arr[c]).trim() : "";
      if (!val) continue;
      const headerLabel = (headers[c] || `Column ${c + 1}`).replace(/[^\p{L}\p{N}_ -]/gu, "").trim().slice(0, 80);
      if (headerLabel) custom[headerLabel] = val.slice(0, 500);
    }

    rows.push({
      rowNumber: rNum,
      name: nameCol >= 0 && arr[nameCol] !== undefined ? String(arr[nameCol]).trim() : "",
      phone: phoneCol >= 0 && arr[phoneCol] !== undefined ? String(arr[phoneCol]).trim() : "",
      email: emailCol >= 0 && arr[emailCol] !== undefined ? String(arr[emailCol]).trim() : "",
      groupId: groupCol >= 0 && arr[groupCol] !== undefined ? String(arr[groupCol]).trim() : "",
      customFields: custom,
      consentSource,
      consentConfirmed: true,
    });
  };

  try {
    const stream = Readable.from(buffer);
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(stream, {
      sharedStrings: "cache",
      hyperlinks: "ignore",
      styles: "ignore",
      worksheets: "emit",
    });

    let sheetIndex = 0;
    for await (const worksheetReader of reader) {
      sheetIndex++;
      if (sheetIndex > MAX_XLSX_SHEETS) {
        throw new AppError(400, `Workbook exceeds maximum ${MAX_XLSX_SHEETS} worksheets.`);
      }
      const wsName = worksheetReader.name || `Sheet ${sheetIndex}`;
      const isTarget = sheetName ? wsName === sheetName : sheetIndex === 1;
      if (!isTarget) {
        for await (const _row of worksheetReader) { /* skip non-selected sheets */ }
        continue;
      }

      targetProcessed = true;
      let rNum = 0;
      for await (const row of worksheetReader) {
        rNum++;
        if (rNum > MAX_XLSX_ROWS + 1) {
          throw new AppError(400, `Worksheet "${wsName}" exceeds the maximum ${MAX_XLSX_ROWS.toLocaleString()} rows limit.`);
        }
        mapRow(rNum, extractRowArray(row));
      }
      break;
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    // Fallback when zip entry ordering in buffer omits xl/workbook.xml before worksheet XML
    headers = [];
    rows.length = 0;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    if (wb.worksheets.length > MAX_XLSX_SHEETS) {
      throw new AppError(400, `Workbook exceeds maximum ${MAX_XLSX_SHEETS} worksheets.`);
    }
    const targetWs = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0];
    if (!targetWs) throw new AppError(400, `Worksheet "${sheetName}" could not be found.`);
    if ((targetWs.actualRowCount || targetWs.rowCount || 0) > MAX_XLSX_ROWS + 1) {
      throw new AppError(400, `Worksheet "${targetWs.name}" exceeds the maximum ${MAX_XLSX_ROWS.toLocaleString()} rows limit.`);
    }
    targetProcessed = true;
    targetWs.eachRow((row, rNum) => mapRow(rNum, extractRowArray(row)));
  }

  if (!targetProcessed) {
    throw new AppError(400, `Worksheet "${sheetName}" could not be found.`);
  }

  return { headers, rows, sheetName: sheetName || "Sheet 1" };
}

module.exports = {
  MAX_XLSX_BYTES,
  MAX_XLSX_ROWS,
  MAX_RECORDED_ERRORS,
  sanitizeCsvCell,
  buildImportErrorCsv,
  inspectXlsxBuffer,
  parseXlsxContactsStream,
  extractSafeCellValue,
};
