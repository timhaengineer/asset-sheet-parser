import type { RawSheet, RawWorkbook } from "../read/readWorkbook";

/**
 * Step 2 of the pipeline: find where the real table is in each sheet.
 *
 * Real registers have title lines above the header, blank rows, a TOTAL row
 * at the bottom, section labels, and sometimes extra sheets with no table.
 * We find the header row by scoring candidates, then sort every row below it
 * into "data" or "skipped (with a reason)". Nothing is dropped silently.
 */

export type Column = {
  /** 0-based index into the sheet row. */
  index: number;
  /** Excel column letter, e.g. "D". */
  letter: string;
  /** Header text, made unique ("Notes", "Notes (2)"). Empty headers become "Column F". */
  header: string;
};

export type DataRow = {
  /** 1-based Excel row number. */
  rowNumber: number;
  /** One cell per column, same order as `columns`. */
  cells: string[];
};

export type SkipReason = "blank" | "total" | "note" | "repeated-header";
export type SkippedRow = { rowNumber: number; reason: SkipReason; text: string };

export type Table = {
  sheetName: string;
  hidden: boolean;
  headerRowNumber: number;
  columns: Column[];
  rows: DataRow[];
  skipped: SkippedRow[];
  /** Lines above the header (titles, "Exported by ..."), shown to the user as context. */
  preamble: { rowNumber: number; text: string }[];
  /** How sure we are that `headerRowNumber` is the header. */
  confidence: number;
  /** Plain-language explanation of the confidence, shown on the review screen. */
  reason: string;
};

export type IgnoredSheet = { sheetName: string; reason: string };

export type FindTableResult = { ok: true; table: Table } | { ok: false; ignored: IgnoredSheet };

/** Headers are almost always near the top. Scanning further mostly finds false positives. */
export const HEADER_SCAN_ROWS = 30;

/**
 * Words that show up in asset register headers. This only answers "does this row
 * look like a header?"; mapping a header to a field is a separate step.
 */
const HEADER_WORDS = [
  "asset", "tag", "serial", "s n", "sn", "service tag", "model", "make", "manufacturer", "brand", "vendor",
  "type", "category", "device", "equipment", "item", "description", "product", "name", "hostname",
  "cpu", "processor", "ram", "memory", "storage", "disk", "hdd", "ssd", "drive", "screen", "display", "size",
  "location", "site", "office", "assigned", "user", "owner", "department", "cost centre", "cost center",
  "purchased", "purchase", "date", "notes", "comments", "status", "os", "warranty", "qty", "quantity",
];
const HEADER_WORD_RE = new RegExp(`(?:^| )(?:${HEADER_WORDS.join("|")})(?: |$)`);

const TOTAL_RE = /^(?:grand\s*)?(?:sub\s*)?totals?\s*:?$/i;

export function findTables(workbook: RawWorkbook): { tables: Table[]; ignored: IgnoredSheet[] } {
  const tables: Table[] = [];
  const ignored: IgnoredSheet[] = [];
  for (const sheet of workbook.sheets) {
    const result = findTable(sheet);
    if (result.ok) tables.push(result.table);
    else ignored.push(result.ignored);
  }
  return { tables, ignored };
}

/**
 * @param headerRowNumber lets the user override our choice on the review screen.
 */
export function findTable(sheet: RawSheet, headerRowNumber?: number): FindTableResult {
  const ignore = (reason: string): FindTableResult => ({ ok: false, ignored: { sheetName: sheet.name, reason } });

  const pick = headerRowNumber !== undefined ? userPick(sheet, headerRowNumber) : bestHeaderRow(sheet);
  if (!pick) return ignore("No table found: no row has two or more filled cells.");

  const headerIndex = pick.rowNumber - 1;
  const headerCells = sheet.rows[headerIndex] ?? [];
  const below = sheet.rows.slice(headerIndex + 1);
  const width = Math.max(headerCells.length, ...below.map((r) => r.length));
  const columns = buildColumns(headerCells, width);

  const rows: DataRow[] = [];
  const skipped: SkippedRow[] = [];
  below.forEach((raw, i) => {
    const rowNumber = pick.rowNumber + 1 + i;
    const cells = columns.map((c) => raw[c.index] ?? "");
    const reason = skipReason(cells, headerCells, columns.length);
    if (reason) skipped.push({ rowNumber, reason, text: cells.filter(Boolean).join(" | ") });
    else rows.push({ rowNumber, cells });
  });

  if (rows.length === 0) return ignore(`Found a header on row ${pick.rowNumber}, but no data rows below it.`);

  const preamble = sheet.rows
    .slice(0, headerIndex)
    .map((r, i) => ({ rowNumber: i + 1, text: r.filter(Boolean).join(" | ") }))
    .filter((p) => p.text !== "");

  return {
    ok: true,
    table: {
      sheetName: sheet.name,
      hidden: sheet.hidden,
      headerRowNumber: pick.rowNumber,
      columns,
      rows,
      skipped,
      preamble,
      confidence: pick.confidence,
      reason: pick.reason,
    },
  };
}

// ---------- Header row ----------

type HeaderPick = { rowNumber: number; confidence: number; reason: string };

function userPick(sheet: RawSheet, rowNumber: number): HeaderPick | undefined {
  if (!Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > sheet.rows.length) return undefined;
  return { rowNumber, confidence: 1, reason: `Header row ${rowNumber} chosen by you.` };
}

function bestHeaderRow(sheet: RawSheet): HeaderPick | undefined {
  let best: { rowNumber: number; score: number; hits: number; filled: number } | undefined;

  const scan = sheet.rows.slice(0, HEADER_SCAN_ROWS);
  scan.forEach((row, i) => {
    const filled = row.filter(Boolean);
    if (filled.length < 2) return; // titles and section labels have one cell

    const hits = filled.filter(looksLikeHeaderCell).length;
    const shortText = filled.filter((c) => !/\d/.test(c) && c.length <= 40).length;
    const duplicates = filled.length - new Set(filled.map(normalize)).size;
    const hasDataBelow = sheet.rows.slice(i + 1, i + 6).some((r) => r.filter(Boolean).length >= 2);

    // Known header words matter most; short non-numeric labels help; a header needs data under it.
    const score = hits * 3 + shortText + (hasDataBelow ? 2 : 0) - duplicates * 2;
    if (!best || score > best.score) best = { rowNumber: i + 1, score, hits, filled: filled.length };
  });
  if (!best) return undefined;

  const { rowNumber, hits, filled } = best;
  if (hits >= 2 && hits / filled >= 0.5) {
    return { rowNumber, confidence: 0.95, reason: `Row ${rowNumber}: ${hits} of ${filled} cells are typical column names.` };
  }
  if (hits >= 1) {
    return { rowNumber, confidence: 0.7, reason: `Row ${rowNumber}: only ${hits} of ${filled} cells look like column names. Please check.` };
  }
  return {
    rowNumber,
    confidence: 0.3,
    reason: `No row looks like a header. Using row ${rowNumber}; the file may have no header row. Please check.`,
  };
}

/** Header cells are short labels without digits ("Serial No.", "RAM (GB)"). Data like "Dell P2422H 24in Monitor" has digits. */
function looksLikeHeaderCell(cell: string): boolean {
  return !/\d/.test(cell) && cell.length <= 40 && HEADER_WORD_RE.test(normalize(cell));
}

// ---------- Columns and rows ----------

function buildColumns(headerCells: string[], width: number): Column[] {
  const seen = new Map<string, number>();
  return Array.from({ length: width }, (_, index) => {
    const letter = columnLetter(index);
    const base = headerCells[index] || `Column ${letter}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { index, letter, header: n === 1 ? base : `${base} (${n})` };
  });
}

function skipReason(cells: string[], headerCells: string[], width: number): SkipReason | undefined {
  const filled = cells.filter(Boolean);
  if (filled.length === 0) return "blank";
  if (isTotalRow(filled)) return "total";
  if (isRepeatedHeader(cells, headerCells)) return "repeated-header";
  // One filled cell in a wide table is a section label ("Sydney office") or a note, not an asset.
  if (filled.length === 1 && width >= 3) return "note";
  return undefined;
}

/** "TOTAL" (or "Subtotal:") alone in a cell, and every other filled cell is a number: "TOTAL | | 15". */
function isTotalRow(filled: string[]): boolean {
  const label = filled.findIndex((c) => TOTAL_RE.test(c));
  return label !== -1 && filled.every((c, i) => i === label || /^[\d\s.,$%-]+$/.test(c));
}

/** Long exports printed in pages often repeat the header row. */
function isRepeatedHeader(cells: string[], headerCells: string[]): boolean {
  const header = headerCells.filter(Boolean);
  if (header.length < 2) return false;
  const same = headerCells.filter((h, i) => h !== "" && normalize(h) === normalize(cells[i] ?? "")).length;
  return same / header.length >= 0.8;
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnLetter(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
