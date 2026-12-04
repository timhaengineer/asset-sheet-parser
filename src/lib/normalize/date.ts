import { EMPTY, failed, isBlank, ok, tidy, type Parsed } from "./result";

/**
 * Dates → ISO yyyy-mm-dd.
 *
 * "12/03/2021" could be 12 March (Australia) or 3 December (US). We default to
 * day-first, but we say so: the result is flagged as ambiguous unless the
 * other dates in the same column prove the order (e.g. one of them is "25/03/2021").
 */

export type DateOrder = "day-first" | "month-first";

export type ParsedDate = Parsed<string> & { ambiguous?: boolean };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const ISO_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/;
const NUMERIC_RE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
const DAY_MONTH_NAME_RE = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{2}|\d{4})$/i;
const MONTH_NAME_DAY_RE = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;

/**
 * @param order the column's date order, from `detectDateOrder`, when it is known.
 */
export function parseDate(raw: string, order?: DateOrder): ParsedDate {
  if (isBlank(raw)) return EMPTY;
  const text = tidy(raw);

  let m = ISO_RE.exec(text);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]), 0.95, text);

  m = DAY_MONTH_NAME_RE.exec(text);
  if (m) return build(year(m[3]), monthOf(m[2]), Number(m[1]), 0.95, text);

  m = MONTH_NAME_DAY_RE.exec(text);
  if (m) return build(year(m[3]), monthOf(m[1]), Number(m[2]), 0.95, text);

  m = NUMERIC_RE.exec(text);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = year(m[3]);
    if (a > 12 || a === b) return build(y, b, a, 0.95, text); // only one reading
    if (b > 12) return build(y, a, b, 0.85, text, "Month first (US style): the second number is over 12.");
    if (order === "month-first") return build(y, a, b, 0.85, text, "Month first, like the other dates in this column.");
    if (order === "day-first") return build(y, b, a, 0.9, text, "Day first, like the other dates in this column.");
    const result = build(y, b, a, 0.6, text, `Could also be ${isoOf(y, a, b) ?? "month first"}; read day first (Australian).`);
    return result.status === "ok" ? { ...result, ambiguous: true } : result;
  }
  return failed(`"${text}" is not a date we can read.`);
}

/**
 * Look at all dates in a column. If any "a/b/yyyy" has a > 12 it must be day-first;
 * if any has b > 12, month-first. Mixed or no evidence → undefined.
 */
export function detectDateOrder(values: readonly string[]): DateOrder | undefined {
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const m = NUMERIC_RE.exec(tidy(v));
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst === monthFirst) return undefined;
  return dayFirst ? "day-first" : "month-first";
}

function build(y: number, month: number, day: number, confidence: number, text: string, note?: string): ParsedDate {
  const iso = isoOf(y, month, day);
  if (!iso) return failed(`"${text}" is not a real date.`);
  if (y < 1990 || y > 2100) return failed(`"${text}" has an unlikely year for a purchase date.`);
  return ok(iso, confidence, note);
}

/** ISO string, or undefined for impossible dates like 31/02. */
function isoOf(y: number, month: number, day: number): string | undefined {
  const d = new Date(Date.UTC(y, month - 1, day));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
  return d.toISOString().slice(0, 10);
}

/** "21" → 2021, "95" → 1995. */
const year = (s: string | undefined) => {
  const n = Number(s);
  return s?.length === 2 ? (n < 70 ? 2000 + n : 1900 + n) : n;
};

/** "Mar", "march", "Sept" → 3, 9. 0 when unknown (then the date fails). */
const monthOf = (s: string | undefined) => MONTHS.indexOf((s ?? "").slice(0, 3).toLowerCase()) + 1;
