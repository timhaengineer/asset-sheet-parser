import type { AssetType } from "../schema";
import { BRAND_NAMES, TYPE_WORDS } from "../vocab";
import { EMPTY, isBlank, failed, ok, tidy, type Parsed } from "./result";

/** "hp", "Hewlett-Packard", "Dell Inc." → "HP", "HP", "Dell". Unknown brands are kept as written. */
export function normalizeManufacturer(raw: string): Parsed<string> {
  if (isBlank(raw)) return EMPTY;
  const key = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:inc|ltd|llc|corp|co|pty|limited|company)\b/g, "")
    .trim()
    .replace(/\s+/g, " ");
  const known = BRAND_NAMES[key];
  if (known) return ok(known, 0.95);
  return ok(tidy(raw), 0.7, "Not a brand we know; kept as written.");
}

/** More specific types win when a value has several words: "Tower Workstation" is a workstation. */
const TYPE_PRIORITY: readonly AssetType[] = ["server", "nas", "workstation", "tablet", "laptop", "desktop", "monitor", "peripheral"];

/** "Notebook" → laptop, "Desktop PC" → desktop, "Rack Server" → server. */
export function parseAssetType(raw: string): Parsed<AssetType> {
  if (isBlank(raw)) return EMPTY;
  const text = ` ${raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

  const found = new Set<AssetType>();
  for (const [word, type] of Object.entries(TYPE_WORDS)) {
    if (text.includes(` ${word} `)) found.add(type);
  }
  const type = TYPE_PRIORITY.find((t) => found.has(t));
  if (!type) return failed(`"${tidy(raw)}" is not a device type we know.`);

  // A short label naming one kind ("Desktop PC", "Rack Server") is clear; longer text is a reading.
  const clear = found.size === 1 && text.trim().split(" ").length <= 3;
  return clear ? ok(type, 0.95) : ok(type, 0.85, `Read "${tidy(raw)}" as ${type}.`);
}
