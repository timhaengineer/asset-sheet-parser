import * as XLSX from "xlsx";

/**
 * Step 1 of the pipeline: turn an uploaded file into plain grids of strings.
 *
 * Everything downstream works on `string[][]`, so it never needs to know
 * whether the file was CSV or Excel. Row index + 1 is the row number the
 * user sees in Excel, which keeps error messages meaningful.
 */

export type RawSheet = {
  name: string;
  hidden: boolean;
  /** rows[i][j] is the trimmed text of the cell at Excel row i+1, column j+1. "" when empty. */
  rows: string[][];
};

export type RawWorkbook = {
  fileName: string;
  format: "csv" | "excel";
  sheets: RawSheet[];
};

export type ReadErrorCode = "empty-file" | "too-large" | "unsupported-type" | "unreadable" | "no-data";
export type ReadError = { code: ReadErrorCode; message: string };
export type ReadResult = { ok: true; workbook: RawWorkbook } | { ok: false; error: ReadError };

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Guards against huge or malicious files; a real asset register is far smaller. */
export const MAX_ROWS_PER_SHEET = 20_000;

const TEXT_EXTENSIONS = new Set(["csv", "tsv", "txt"]);
const EXCEL_EXTENSIONS = new Set(["xlsx", "xlsm", "xls", "ods"]);

export function readWorkbook(fileName: string, data: ArrayBuffer | Uint8Array): ReadResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const ext = extensionOf(fileName);

  if (!TEXT_EXTENSIONS.has(ext) && !EXCEL_EXTENSIONS.has(ext)) {
    return fail(
      "unsupported-type",
      `"${fileName}" isn't a spreadsheet we can read. Please upload a .xlsx, .xls, .ods or .csv file.`,
    );
  }
  if (bytes.byteLength === 0) {
    return fail("empty-file", `"${fileName}" is empty.`);
  }
  if (bytes.byteLength > MAX_FILE_BYTES) {
    const mb = (bytes.byteLength / 1024 / 1024).toFixed(1);
    return fail("too-large", `"${fileName}" is ${mb} MB. The limit is ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  }

  let workbook: RawWorkbook;
  try {
    workbook = TEXT_EXTENSIONS.has(ext) ? readText(fileName, bytes) : readExcel(fileName, bytes);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const hint = /password/i.test(detail)
      ? "It looks password-protected. Remove the password in Excel and try again."
      : "The file may be corrupted, or saved in a different format than its extension says.";
    return fail("unreadable", `We couldn't open "${fileName}". ${hint}`);
  }

  if (!workbook.sheets.some((s) => s.rows.some((r) => r.length > 0))) {
    return fail("no-data", `"${fileName}" opened fine, but every sheet is empty.`);
  }
  return { ok: true, workbook };
}

// ---------- CSV / TSV ----------

function readText(fileName: string, bytes: Uint8Array): RawWorkbook {
  const text = decodeText(bytes);
  const wb = XLSX.read(text, {
    type: "string",
    // Keep every value as typed. Otherwise "12/03/2021" becomes a US-style
    // date and long serial numbers turn into 1.23E+14.
    raw: true,
    FS: detectDelimiter(text),
    dense: true,
    sheetRows: MAX_ROWS_PER_SHEET,
  });
  const name = stripExtension(fileName);
  return { fileName, format: "csv", sheets: wb.SheetNames.map((n) => toRawSheet(name, wb.Sheets[n], false)) };
}

/** Excel exports CSV as UTF-8, UTF-16 ("Unicode text") or Windows-1252 depending on version and locale. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes); // also strips a UTF-8 BOM
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const DELIMITERS = [",", ";", "\t", "|"] as const;

/**
 * Pick the delimiter that splits the first lines most consistently.
 * Quoted text is ignored, so "Lenovo ThinkPad, Core i7" doesn't count.
 * Title lines above the header have no delimiters and simply score zero.
 */
export function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .slice(0, 30)
    .map((l) => l.replace(/"[^"]*"/g, ""))
    .filter((l) => l.trim() !== "");

  let best: string = ",";
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => l.split(d).length - 1).filter((c) => c > 0);
    if (counts.length === 0) continue;
    // Many lines with the same count = a real table. Reward both coverage and consistency.
    const mode = mostCommon(counts);
    const score = counts.filter((c) => c === mode).length * mode;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

// ---------- Excel ----------

function readExcel(fileName: string, bytes: Uint8Array): RawWorkbook {
  const wb = XLSX.read(bytes, {
    type: "array",
    dense: true,
    sheetRows: MAX_ROWS_PER_SHEET,
    // Needed to tell date cells apart from numbers. Without it, dates come
    // back only as US display text like "3/12/21".
    cellNF: true,
  });
  const meta = wb.Workbook?.Sheets ?? [];
  return {
    fileName,
    format: "excel",
    sheets: wb.SheetNames.map((n, i) => toRawSheet(n, wb.Sheets[n], (meta[i]?.Hidden ?? 0) > 0)),
  };
}

// ---------- Shared ----------

function toRawSheet(name: string, ws: XLSX.WorkSheet | undefined, hidden: boolean): RawSheet {
  const data = ws?.["!data"];
  if (!ws || !data) return { name, hidden, rows: [] };

  const rows: string[][] = [];
  for (let r = 0; r < data.length; r++) {
    const row = data[r] ?? [];
    const cells: string[] = [];
    for (let c = 0; c < row.length; c++) cells.push(cellToText(row[c]));
    rows.push(trimTrailingEmpty(cells));
  }
  // Drop trailing empty rows; keep inner ones so row numbers stay true.
  while (rows.length > 0 && rows[rows.length - 1]!.length === 0) rows.pop();
  return { name, hidden, rows };
}

/** Text the user would recognise, without Excel's display quirks. */
export function cellToText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return "";
  switch (cell.t) {
    case "s":
      return clean(String(cell.v ?? ""));
    case "b":
      return cell.v ? "TRUE" : "FALSE";
    case "e":
    case "z":
      return "";
    case "d":
      return cell.v instanceof Date ? cell.v.toISOString().slice(0, 10) : clean(cell.w ?? "");
    case "n": {
      const v = typeof cell.v === "number" ? cell.v : Number(cell.v);
      // Real dates become ISO (2021-03-12), so day/month order is never ambiguous.
      if (cell.z !== undefined && XLSX.SSF.is_date(cell.z)) {
        const d = XLSX.SSF.parse_date_code(v);
        if (d) return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
      }
      // Whole numbers as digits: a numeric serial must not become "1.23457E+14".
      if (Number.isInteger(v)) return String(v);
      return clean(cell.w ?? String(v));
    }
    default:
      return clean(String(cell.v ?? ""));
  }
}

/** Non-breaking spaces and line breaks inside cells are common in exports; "Serial\nNumber" → "Serial Number". */
const clean = (s: string): string => s.replace(/[\s ]+/g, " ").trim();

function trimTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function mostCommon(values: number[]): number {
  const freq = new Map<number, number>();
  for (const v of values) freq.set(v, (freq.get(v) ?? 0) + 1);
  let best = 0;
  let bestCount = 0;
  for (const [v, count] of freq) {
    if (count > bestCount || (count === bestCount && v > best)) {
      best = v;
      bestCount = count;
    }
  }
  return best;
}

const pad = (n: number) => String(n).padStart(2, "0");
const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name.toLowerCase())?.[1] ?? "";
const stripExtension = (name: string) => name.replace(/\.[^./\\]+$/, "");
const fail = (code: ReadErrorCode, message: string): ReadResult => ({ ok: false, error: { code, message } });
