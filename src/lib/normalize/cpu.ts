import { CPU_RE } from "../vocab";
import { EMPTY, isBlank, ok, tidy, type Parsed } from "./result";

/**
 * Tidy a CPU name without inventing anything:
 *   "i5-1245U"               → "Intel Core i5-1245U"   (the family is certain)
 *   "2x Intel Xeon Gold 6230" → "2 × Intel Xeon Gold 6230"
 *   "Core i5 11th gen"        → kept, lower confidence  (no model number)
 * We never look up or guess a model number.
 */
export function normalizeCpu(raw: string): Parsed<string> {
  if (isBlank(raw)) return EMPTY;

  let text = tidy(
    raw
      .replace(/\((?:r|tm)\)|[®™]/gi, "")
      .replace(/@\s*\d+(?:\.\d+)?\s*ghz/i, "")
      .replace(/\bcpu\b/gi, ""),
  );

  // "2 x", "2x", "Dual" → count
  let count = 1;
  const multi = /^(\d)\s*x\s+|^(dual)\s+/i.exec(text);
  if (multi) {
    count = multi[1] ? Number(multi[1]) : 2;
    text = text.slice(multi[0].length);
  }

  text = addVendor(text);
  text = text
    .replace(/\b(intel|core|xeon|celeron|pentium|atom|ryzen|threadripper|epyc|apple|snapdragon|silver|gold|platinum|bronze|pro|max|ultra)\b/gi, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .replace(/\bamd\b/gi, "AMD")
    // i7-10610u → i7-10610U; m2 → M2
    .replace(/\b(i[3579])-(\d{3,5})([a-z]{0,2})\b/gi, (_, f: string, n: string, s: string) => `${f.toLowerCase()}-${n}${s.toUpperCase()}`)
    .replace(/\bm([1-9])\b/gi, "M$1");

  const value = count > 1 ? `${count} × ${text}` : text;
  if (!CPU_RE.test(text)) return ok(value, 0.5, "Not a CPU name we recognise.");
  if (!hasModelNumber(text)) return ok(value, 0.7, "No model number, only the family.");
  return ok(value, 0.95);
}

function addVendor(text: string): string {
  if (/\b(?:intel|amd|apple|qualcomm)\b/i.test(text)) return text;
  if (/^i[3579]\b|^i[3579]-/i.test(text)) return `Intel Core ${text}`;
  if (/^(?:core|xeon|celeron|pentium|atom)\b/i.test(text)) return `Intel ${text}`;
  if (/^(?:ryzen|threadripper|epyc)\b/i.test(text)) return `AMD ${text}`;
  if (/^m[1-9]\b/i.test(text)) return `Apple ${text}`;
  return text;
}

/** i7-1185G7, Xeon W-1350, Silver 4210, Ryzen 5 5625U, V1500B, Apple M2 (the chip name is the model). */
const hasModelNumber = (text: string) =>
  /\b[a-z]?-?\d{4,5}[a-z]{0,2}\d?\b/i.test(text) || /\b(?:Silver|Gold|Platinum|Bronze)\s+\d{4}\b/.test(text) || /\bApple M\d/.test(text);
