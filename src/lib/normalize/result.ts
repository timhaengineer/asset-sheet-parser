/**
 * What every normalizer returns.
 *
 * - ok:     we understood the value. `confidence` says how sure; `note` explains anything assumed.
 * - empty:  the cell means "nothing" ("", "N/A", "-"). Not a problem, no warning.
 * - failed: there is text we couldn't understand. The raw text is kept and the row gets a warning.
 */
export type Parsed<T> =
  | { status: "ok"; value: T; confidence: number; note?: string }
  | { status: "empty" }
  | { status: "failed"; reason: string };

export const ok = <T>(value: T, confidence: number, note?: string): Parsed<T> =>
  note === undefined ? { status: "ok", value, confidence } : { status: "ok", value, confidence, note };

export const EMPTY: Parsed<never> = { status: "empty" };

export const failed = (reason: string): Parsed<never> => ({ status: "failed", reason });

/** Placeholders people type when there is no value. */
const BLANK_RE = /^(?:n\/?a|na|none|nil|null|-+|—|–|\?+|tbc|tba|unknown|not applicable)$/i;

export const isBlank = (raw: string): boolean => {
  const s = raw.trim();
  return s === "" || BLANK_RE.test(s);
};

export const tidy = (raw: string): string => raw.replace(/\s+/g, " ").trim();
