import type { AssetField } from "../schema";
import { BRANDS, CPU_RE, TYPE_WORDS } from "../vocab";
import type { Column, Table } from "./findTable";

/**
 * Step 3 of the pipeline: decide which Asset field each column holds.
 *
 * Three layers, most reliable first:
 *   1. name    the header matches a known name for a field ("S/N" → serialNumber)
 *   2. fuzzy   the header is a near-miss of a known name ("Serail No")
 *   3. content the header says nothing, but the values do ("16GB", "i7-1185G7")
 * A column whose header names several fields ("CPU / RAM / Disk") or holds free
 * text ("Item Description") becomes a "description" column, parsed in the next step.
 */

/** Where a column's values go. "description" = free text that may contain several fields. */
export type MapTarget = AssetField | "description";
export type MappingMethod = "name" | "fuzzy" | "content" | "user";

export type ColumnMapping = {
  column: Column;
  /** null = not mapped; the values are kept in `extras`. */
  target: MapTarget | null;
  confidence: number;
  method: MappingMethod | null;
  /** Shown on the review screen, e.g. 'Header "S/N" is a known name for Serial number.' */
  reason: string;
};

export const TARGET_LABELS: Readonly<Record<MapTarget, string>> = {
  assetType: "Asset type",
  manufacturer: "Manufacturer",
  model: "Model",
  serialNumber: "Serial number",
  cpu: "CPU",
  ramGb: "RAM",
  storage: "Storage",
  screenInches: "Screen size",
  assetTag: "Asset tag",
  purchaseDate: "Purchase date",
  assignedTo: "Assigned to",
  location: "Location",
  notes: "Notes",
  description: "Description (parsed)",
};

/** Known header names, written the way `normalizeHeader` outputs them. */
const SYNONYMS: ReadonlyArray<readonly [MapTarget, readonly string[]]> = [
  ["assetType", ["type", "device type", "asset type", "equipment type", "category", "device category", "class", "form factor"]],
  ["manufacturer", ["make", "manufacturer", "brand", "vendor", "mfr", "oem"]],
  ["model", ["model", "model name", "model no", "model number", "product model"]],
  ["serialNumber", ["serial", "serial no", "serial number", "s n", "sn", "service tag", "serial no s n"]],
  ["cpu", ["cpu", "processor", "proc", "chip", "cpu model"]],
  ["ramGb", ["ram", "memory", "mem", "installed ram", "system memory"]],
  ["storage", ["storage", "disk", "disks", "hdd", "ssd", "hdd ssd", "drive", "hard drive", "hard disk", "disk size", "capacity"]],
  ["screenInches", ["screen", "screen size", "display", "display size", "monitor size"]],
  ["assetTag", ["asset tag", "tag", "asset no", "asset number", "asset id", "inventory no", "inventory number"]],
  ["purchaseDate", ["purchased", "purchase date", "date purchased", "acquired", "acquisition date", "date acquired", "bought"]],
  ["assignedTo", ["assigned to", "assigned", "user", "owner", "employee", "staff", "custodian", "allocated to"]],
  ["location", ["location", "site", "office", "room", "building"]],
  ["notes", ["notes", "note", "comments", "comment", "remarks"]],
  ["description", ["description", "item description", "item", "equipment", "product", "product description", "asset description", "specs", "specification", "details"]],
];

/** Fields that commonly appear together in one free-text column. */
const SPEC_FIELDS: ReadonlySet<MapTarget> = new Set(["assetType", "manufacturer", "model", "cpu", "ramGb", "storage", "screenInches"]);

/** Units and filler that don't change what a header means: "RAM (GB)" = "RAM". */
const IGNORED_HEADER_WORDS = new Set(["gb", "mb", "tb", "in", "inch", "inches", "the", "of"]);

const CONFIDENCE = { name: 0.95, contains: 0.85, combined: 0.85, fuzzy: 0.75 } as const;

/**
 * @param overrides column index → target chosen by the user (null = don't map).
 */
export function mapColumns(table: Table, overrides: Readonly<Record<number, MapTarget | null>> = {}): ColumnMapping[] {
  const userTaken = new Set(Object.values(overrides).filter((t): t is MapTarget => t !== null));

  // 1. Best guess per column, ignoring conflicts.
  const guesses = table.columns.map((column): ColumnMapping => {
    if (column.index in overrides) {
      const target = overrides[column.index] ?? null;
      return { column, target, confidence: 1, method: "user", reason: "Chosen by you." };
    }
    const values = table.rows.map((r) => r.cells[column.index] ?? "").filter(Boolean);
    return guessByName(column) ?? guessByContent(column, values) ?? unmapped(column);
  });

  // 2. Each field gets at most one column; the most confident claim wins.
  //    Several description columns are fine: they are all parsed as text.
  const byConfidence = guesses.filter((g) => g.method !== "user").sort((a, b) => b.confidence - a.confidence);
  return guesses.map((g) => {
    if (g.method === "user" || g.target === null || g.target === "description") return g;
    if (userTaken.has(g.target)) {
      return { ...unmapped(g.column), reason: `Looked like ${TARGET_LABELS[g.target]}, but you mapped another column to it.` };
    }
    const winner = byConfidence.find((x) => x.target === g.target);
    if (!winner || winner === g) return g;
    return {
      ...unmapped(g.column),
      reason: `Also looks like ${TARGET_LABELS[g.target]}, but column ${winner.column.letter} ("${winner.column.header}") matched better.`,
    };
  });
}

// ---------- Layers 1 and 2: header name ----------

function guessByName(column: Column): ColumnMapping | undefined {
  const header = normalizeHeader(column.header);
  const core = header
    .split(" ")
    .filter((w) => !IGNORED_HEADER_WORDS.has(w))
    .join(" ");
  if (!core) return undefined;
  const map = (target: MapTarget, confidence: number, method: MappingMethod, why: string): ColumnMapping => ({
    column,
    target,
    confidence,
    method,
    reason: `Header "${column.header}" ${why}`,
  });

  // Exact: "S/N", "Serial No.", "RAM (GB)"
  for (const [target, names] of SYNONYMS) {
    if (names.includes(header) || names.includes(core)) {
      return map(target, CONFIDENCE.name, "name", `is a known name for ${TARGET_LABELS[target]}.`);
    }
  }

  // Contains known names: "Laptop Serial Number", "CPU / RAM / Disk"
  const found = findNamesIn(core);
  const fields = [...new Set(found)];
  const specs = fields.filter((f) => SPEC_FIELDS.has(f));
  if (specs.length >= 2) {
    const labels = specs.map((f) => TARGET_LABELS[f]).join(", ");
    return map("description", CONFIDENCE.combined, "name", `names several fields (${labels}); its text will be parsed.`);
  }
  if (fields.length === 1 && fields[0]) {
    return map(fields[0], CONFIDENCE.contains, "name", `contains a known name for ${TARGET_LABELS[fields[0]]}.`);
  }

  // Near-miss: "Serail No", "Procesor"
  let best: { target: MapTarget; name: string; similarity: number } | undefined;
  for (const [target, names] of SYNONYMS) {
    for (const name of names) {
      if (name.length < 4 || core.length < 4) continue;
      const similarity = 1 - editDistance(core, name) / Math.max(core.length, name.length);
      if (similarity >= 0.8 && (!best || similarity > best.similarity)) best = { target, name, similarity };
    }
  }
  if (best) {
    return map(best.target, CONFIDENCE.fuzzy, "fuzzy", `looks like a misspelling of "${best.name}" (${TARGET_LABELS[best.target]}).`);
  }
  return undefined;
}

/** Fields whose names appear as whole words. Longer names win: "service tag" is a serial, not an asset tag. */
function findNamesIn(text: string): MapTarget[] {
  const all = SYNONYMS
    .flatMap(([target, names]) => names.map((name) => ({ target, name })))
    .sort((a, b) => b.name.length - a.name.length);
  let rest = ` ${text} `;
  const found: { target: MapTarget; at: number }[] = [];
  for (const { target, name } of all) {
    const at = rest.indexOf(` ${name} `);
    if (at !== -1) {
      found.push({ target, at });
      // Blank it out with same-length filler so positions stay comparable.
      rest = rest.slice(0, at + 1) + "|".repeat(name.length) + rest.slice(at + 1 + name.length);
    }
  }
  // Report fields in the order they appear in the header.
  return found.sort((a, b) => a.at - b.at).map((f) => f.target);
}

/** "S/N" → "s n", "Serial #" → "serial no", "RAM (GB)" → "ram gb". */
export function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/#/g, " no ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---------- Layer 3: content ----------

type Detector = { target: MapTarget; label: string; test: (values: string[]) => number };

const DATE_RE = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/;
const SCREEN_RE = /^\d{1,2}(?:\.\d)?\s*(?:"|''|”|in|inch|inches|-inch)$/i;
const SIZE_RE = /^(\d+(?:\.\d+)?)\s*(gb|g|mb|tb)$/i;
const STORAGE_RE = /\d\s*(?:gb|tb)\b|\b(?:ssd|hdd|nvme|sas|sata)\b/i;
const TAG_RE = /^([a-z]{1,6})[-_ ]?\d{2,}$/i;
const SERIAL_RE = /^(?=.*\d)[a-z0-9-]{5,20}$/i;

/** Order matters: more specific detectors first, so an asset tag isn't read as a serial. */
const DETECTORS: readonly Detector[] = [
  { target: "purchaseDate", label: "dates", test: (v) => share(v, (x) => DATE_RE.test(x)) },
  { target: "screenInches", label: "screen sizes", test: (v) => share(v, (x) => SCREEN_RE.test(x)) },
  { target: "ramGb", label: "RAM sizes", test: (v) => (medianGb(v) <= 128 ? share(v, (x) => SIZE_RE.test(x)) : 0) },
  { target: "storage", label: "storage sizes", test: (v) => (medianGb(v) > 128 || v.some(hasDriveWord) ? share(v, (x) => STORAGE_RE.test(x)) : 0) },
  { target: "cpu", label: "CPU names", test: (v) => share(v, (x) => CPU_RE.test(x) && x.length <= 40) },
  { target: "assetType", label: "device types", test: (v) => share(v, (x) => x.length <= 25 && words(x).some((w) => w in TYPE_WORDS)) },
  { target: "manufacturer", label: "brand names", test: (v) => share(v, (x) => (BRANDS as readonly string[]).includes(x.toLowerCase())) },
  { target: "assetTag", label: "asset tags with a shared prefix", test: assetTagShare },
  { target: "serialNumber", label: "serial numbers", test: (v) => (unique(v) >= 0.9 ? share(v, (x) => SERIAL_RE.test(x)) : 0) },
  { target: "description", label: "device descriptions", test: (v) => share(v, looksLikeDescription) },
];

const MIN_SHARE = 0.6;

function guessByContent(column: Column, values: string[]): ColumnMapping | undefined {
  if (values.length === 0) return undefined;
  const sample = values.slice(0, 200);
  let best: { d: Detector; s: number } | undefined;
  for (const d of DETECTORS) {
    const s = d.test(sample);
    if (s >= MIN_SHARE && (!best || s > best.s)) best = { d, s };
  }
  if (!best) return undefined;
  const pct = Math.round(best.s * 100);
  return {
    column,
    target: best.d.target,
    // Never as sure as a header match: 0.6 → 0.64, 1.0 → 0.8
    confidence: Math.round((0.4 + 0.4 * best.s) * 100) / 100,
    method: "content",
    reason: `Header "${column.header}" isn't a known name, but ${pct}% of its values look like ${best.d.label}.`,
  };
}

function looksLikeDescription(x: string): boolean {
  if (x.length < 12 || !x.includes(" ")) return false;
  const lower = x.toLowerCase();
  return CPU_RE.test(x) || BRANDS.some((b) => lower.startsWith(`${b} `)) || words(x).some((w) => w in TYPE_WORDS);
}

function assetTagShare(values: string[]): number {
  const prefixes = values.map((v) => TAG_RE.exec(v)?.[1]?.toLowerCase());
  const counts = new Map<string, number>();
  for (const p of prefixes) if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
  const top = Math.max(0, ...counts.values());
  return values.length ? top / values.length : 0;
}

function medianGb(values: string[]): number {
  const gbs = values
    .map((v) => SIZE_RE.exec(v.trim()))
    .filter((m) => m !== null)
    .map((m) => {
      const n = Number(m[1]);
      const unit = m[2]?.toLowerCase();
      return unit === "mb" ? n / 1024 : unit === "tb" ? n * 1024 : n;
    })
    .sort((a, b) => a - b);
  return gbs.length ? (gbs[Math.floor(gbs.length / 2)] ?? 0) : 0;
}

const hasDriveWord = (x: string) => /\b(?:ssd|hdd|nvme|tb)\b/i.test(x);
const share = (values: string[], pred: (v: string) => boolean) => values.filter((v) => pred(v.trim())).length / values.length;
const unique = (values: string[]) => new Set(values.map((v) => v.toLowerCase())).size / values.length;
const words = (x: string) => x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// ---------- Helpers ----------

function unmapped(column: Column): ColumnMapping {
  return { column, target: null, confidence: 0, method: null, reason: "No matching field. Kept as an extra column." };
}


/** Optimal string alignment distance: like Levenshtein, but a swap of two letters ("ia" ↔ "ai") costs 1. */
export function editDistance(a: string, b: string): number {
  const w = b.length + 1;
  const d = new Array<number>((a.length + 1) * w).fill(0);
  const at = (i: number, j: number) => d[i * w + j] ?? 0;
  for (let i = 0; i <= a.length; i++) d[i * w] = i;
  for (let j = 0; j <= b.length; j++) d[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, at(i - 2, j - 2) + 1);
      d[i * w + j] = v;
    }
  }
  return at(a.length, b.length);
}
