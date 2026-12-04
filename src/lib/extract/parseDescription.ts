import type { AssetType, Storage } from "../schema";
import { normalizeCpu } from "../normalize/cpu";
import { parseAssetType } from "../normalize/names";
import { tidy } from "../normalize/result";
import { parseRam, parseScreen, parseStorage } from "../normalize/units";
import { BRAND_NAMES } from "../vocab";

/**
 * Pull fields out of free text such as
 *   "HP EliteBook 850 G7 - i7-10610U / 16GB / 512GB SSD / 15.6in"
 *   "Apple MacBook Pro 16in M1 Max 64GB 2TB"
 *   "Dell PowerEdge R650 (2x Xeon Gold 5318Y, 512GB, 6x 3.84TB SSD)"
 *
 * Peel off the most recognisable parts first (CPU, drives, RAM, screen, device
 * type, brand). Each part is masked once used, and whatever follows the brand is the model.
 * When a value could mean two things ("16GB" alone: RAM or storage?) it is left out, with a note.
 */

export type TextValue<T> = {
  value: T;
  confidence: number;
  /** The exact piece of the description it came from, shown to the user. */
  text: string;
  note?: string;
};

export type DescriptionParts = {
  manufacturer?: TextValue<string>;
  model?: TextValue<string>;
  assetType?: TextValue<AssetType>;
  cpu?: TextValue<string>;
  ramGb?: TextValue<number>;
  storage?: TextValue<Storage>;
  screenInches?: TextValue<number>;
  /** Things we noticed but chose not to fill in. */
  notes: string[];
};

/** Text-derived values are never as sure as a dedicated column. */
const CAP = { cpu: 0.85, ramLabelled: 0.9, ramBesideDrive: 0.8, ramBySize: 0.75, storage: 0.9, screen: 0.85, type: 0.8, brand: 0.9, brandInside: 0.7, model: 0.8, modelNoBrand: 0.6 } as const;

const CPU_IN_TEXT_RE = new RegExp(
  [
    String.raw`(?:\b\d\s*x\s*|\bdual\s+)?`, // "2x ", "Dual "
    "(?:",
    String.raw`(?:intel\s+)?(?:core\s+)?i[3579]-\d{4,5}[a-z]{0,2}\d?\b`, // i7-10610U, Core i7-1165G7
    String.raw`|(?:intel\s+)?xeon\s+(?:(?:silver|gold|platinum|bronze)\s+\d{4}[a-z]?|[a-z]\d?-?\d{4}[a-z]?(?:\s*v\d)?)\b`, // Xeon Gold 5318Y, Xeon W-1270, Xeon E5-2680 v4
    String.raw`|(?:amd\s+)?ryzen\s+(?:\d\s+)?(?:pro\s+)?[a-z]?\d{4}[a-z]{0,2}\b`, // Ryzen 5 5625U, Ryzen V1500B
    String.raw`|(?:amd\s+)?epyc\s+\d{4}[a-z]?\b`,
    String.raw`|(?:apple\s+)?\bm[1-9](?:\s+(?:pro|max|ultra))?\b`, // M1 Max
    String.raw`|(?:intel\s+)?(?:core\s+)?\bi[3579]\b`, // "i5" alone: family only
    String.raw`|(?:intel\s+)?(?:celeron|pentium)\s+[a-z]?\d{4}[a-z]?\b`,
    ")",
  ].join(""),
  "i",
);

/** "512GB", "1 TB", "6x 3.84TB SSD", "2 x 960GB SSD", "16 GB RAM". */
const SIZE_IN_TEXT_RE = /(?:\b(\d+)\s*x\s*)?\b(\d+(?:\.\d+)?)\s*(tb|gb)\b(?:\s*(ssd|hdd|nvme|sas|sata|m\.2|emmc|flash))?(?:\s*(ram|memory|ddr\d\w*))?/gi;

const SCREEN_IN_TEXT_RE = /\b(\d{1,2}(?:\.\d)?)\s*(?:"|''|”|″|-?inch(?:es)?\b|in\b)/i;

/** Splits the description into pieces: " - ", "/", "|", ",", ";", brackets. */
const SEPARATOR_RE = /\s+[-–]\s+|[/|,;()¦]/;
const MASK = " ¦ ";

export function parseDescription(raw: string): DescriptionParts {
  let rest = tidy(raw);
  const parts: DescriptionParts = { notes: [] };
  const take = (text: string) => {
    rest = rest.replace(text, MASK);
  };

  // 1. CPU: the most distinctive pattern
  const cpu = CPU_IN_TEXT_RE.exec(rest);
  if (cpu) {
    const n = normalizeCpu(cpu[0]);
    if (n.status === "ok") parts.cpu = { value: n.value, confidence: Math.min(n.confidence, CAP.cpu), text: cpu[0].trim(), note: n.note };
    take(cpu[0]);
  }

  // 2. Sizes: drives vs RAM
  const sizes = [...rest.matchAll(SIZE_IN_TEXT_RE)].map((m) => ({
    text: m[0],
    gb: (m[3]?.toLowerCase() === "tb" ? 1000 : 1) * Number(m[2]),
    isDrive: Boolean(m[1] || m[4] || m[3]?.toLowerCase() === "tb"),
    isRam: Boolean(m[5]),
  }));
  const drives = sizes.filter((s) => s.isDrive && !s.isRam);
  const labelledRam = sizes.find((s) => s.isRam);
  const plain = sizes.filter((s) => !s.isDrive && !s.isRam);

  const ramPick = (text: string, confidence: number, note?: string) => {
    const r = parseRam(text);
    if (r.status === "ok") parts.ramGb = { value: r.value, confidence: Math.min(r.confidence, confidence), text: text.trim(), note };
  };

  if (labelledRam) ramPick(labelledRam.text, CAP.ramLabelled);
  if (drives.length > 0) {
    // Any other plain size is RAM: "64GB 2TB", "512GB, 6x 3.84TB SSD"
    if (!labelledRam && plain[0]) ramPick(plain[0].text, CAP.ramBesideDrive);
  } else if (plain.length >= 2) {
    // "8GB 256GB": the smaller is RAM, the larger is storage
    const [small, large] = [...plain].sort((a, b) => a.gb - b.gb);
    if (small && large && small.gb < large.gb) {
      if (!labelledRam) ramPick(small.text, CAP.ramBySize, "The smaller size is read as RAM.");
      drives.push(large);
      parts.notes.push(`"${large.text.trim()}" read as storage because it is the larger size.`);
    }
  } else if (plain[0] && !labelledRam) {
    parts.notes.push(`"${plain[0].text.trim()}" could be RAM or storage, so it was left out.`);
  }

  if (drives.length > 0) {
    const text = drives.map((d) => d.text.trim()).join(" + ");
    const s = parseStorage(text);
    const byLargest = drives.some((d) => !d.isDrive);
    if (s.status === "ok") {
      parts.storage = { value: s.value, confidence: Math.min(s.confidence, byLargest ? CAP.ramBySize : CAP.storage), text, note: s.note };
    }
  }
  for (const s of sizes) take(s.text);

  // 3. Screen
  const screen = SCREEN_IN_TEXT_RE.exec(rest);
  if (screen) {
    const s = parseScreen(screen[0]);
    if (s.status === "ok") parts.screenInches = { value: s.value, confidence: Math.min(s.confidence, CAP.screen), text: screen[0] };
    take(screen[0]);
  }

  // 4. Device type words: "laptop", "Tower Workstation", "NAS", "Monitor"
  const type = parseAssetType(rest);
  if (type.status === "ok") {
    const words = typeWordsIn(rest);
    parts.assetType = { value: type.value, confidence: CAP.type, text: words.join(" ") };
    for (const w of words) rest = rest.replace(new RegExp(`\\b${escape(w)}\\b`, "i"), MASK);
  }

  // 5. Brand, then 6. the model right after it
  const brand = findBrand(rest);
  if (brand) {
    parts.manufacturer = { value: brand.name, confidence: brand.atStart ? CAP.brand : CAP.brandInside, text: brand.text };
    const after = rest.slice(brand.index + brand.text.length);
    const model = cleanModel(after.split(SEPARATOR_RE)[0] ?? "");
    if (model) parts.model = { value: model, confidence: CAP.model, text: model };
  } else if (parts.cpu || parts.ramGb || parts.storage || parts.assetType) {
    // Without a brand, only trust a model-like piece (has a digit) in text that is clearly a device.
    const first = rest.split(SEPARATOR_RE).map(cleanModel).find((m) => /\d/.test(m));
    if (first) parts.model = { value: first, confidence: CAP.modelNoBrand, text: first, note: "No brand found; read as the model." };
  }
  return parts;
}

/** Longest brand name wins, so "Hewlett Packard Enterprise" isn't read as "Hewlett Packard". */
function findBrand(text: string): { name: string; text: string; index: number; atStart: boolean } | undefined {
  const keys = Object.keys(BRAND_NAMES).sort((a, b) => b.length - a.length);
  let best: { name: string; text: string; index: number; atStart: boolean } | undefined;
  for (const key of keys) {
    const pattern = key.split(" ").map(escape).join(String.raw`[\s-]+`);
    const m = new RegExp(`(?:^|[\\s(])(${pattern})(?=$|[\\s,/|)])`, "i").exec(text);
    if (!m || m[1] === undefined) continue;
    const index = m.index + m[0].length - m[1].length;
    if (!best || index < best.index) best = { name: BRAND_NAMES[key] ?? key, text: m[1], index, atStart: text.slice(0, index).trim() === "" };
  }
  return best;
}

/** Device-type words as they appear in the text, e.g. ["Tower", "Workstation"]. */
function typeWordsIn(text: string): string[] {
  return text.split(/[^a-z0-9-]+/i).filter((w) => parseAssetType(w).status === "ok");
}

/** A model needs a letter or digit and shouldn't be a stray word. */
function cleanModel(piece: string): string {
  const m = tidy(piece.replace(/¦/g, " ")).replace(/^[-–\s]+|[-–\s]+$/g, "");
  if (!/[a-z0-9]/i.test(m) || m.length > 60) return "";
  if (/^(?:ram|memory|ssd|hdd|storage|inch|in)$/i.test(m)) return "";
  return m;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
