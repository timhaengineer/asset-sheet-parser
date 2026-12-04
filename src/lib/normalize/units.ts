import type { Storage } from "../schema";
import { EMPTY, failed, isBlank, ok, tidy, type Parsed } from "./result";

/**
 * RAM, storage and screen size.
 *
 * Units: RAM is binary (32768 MB = 32 GB), as the OS reports it.
 * Storage is decimal (1 TB = 1000 GB), as printed on the drive and in specs.
 */

const NUM = String.raw`(\d+(?:\.\d+)?)`;

// ---------- RAM ----------

const RAM_RE = new RegExp(String.raw`^(?:(\d+)\s*x\s*)?${NUM}\s*(gb|gib|g|mb|mib|tb)?(?:\s*(?:ram|memory|ddr\d\w*|lpddr\d\w*))*$`, "i");

/** "16GB", "8 gb", "32768 MB", "2 x 16GB", "16GB DDR4" → GB. */
export function parseRam(raw: string): Parsed<number> {
  if (isBlank(raw)) return EMPTY;
  const m = RAM_RE.exec(tidy(raw));
  if (!m) return failed(`"${tidy(raw)}" is not a RAM size.`);

  const count = m[1] ? Number(m[1]) : 1;
  const n = Number(m[2]);
  const unit = m[3]?.toLowerCase();
  let gb: number;
  let confidence = 0.95;
  let note: string | undefined;

  if (unit === "mb" || unit === "mib") gb = n / 1024;
  else if (unit === "tb") gb = n * 1024;
  else if (unit) gb = n;
  else if (n >= 1024) {
    gb = n / 1024;
    confidence = 0.6;
    note = `No unit; ${n} assumed to be MB.`;
  } else {
    gb = n;
    confidence = 0.8;
    note = "No unit; assumed GB.";
  }
  gb = round(gb * count);
  if (count > 1) note = `${count} × ${m[2]}${m[3] ?? ""}`;

  if (gb < 0.25 || gb > 16384) return failed(`${gb} GB is not a realistic amount of RAM.`);
  return ok(gb, confidence, note);
}

// ---------- Storage ----------

const DRIVE_RE = new RegExp(String.raw`^(?:(\d+)\s*x\s*)?${NUM}\s*(tb|gb|t|g)?\b\s*(.*)$`, "i");
const SSD_RE = /\b(?:ssd|nvme|m\.?2|flash|emmc|pcie)\b/i;
const HDD_RE = /\b(?:hdd|sas|rpm|7\.?2k|10k|15k|spinning)\b/i;

/**
 * "512GB SSD", "1TB", "2x 1TB SSD", "4 x 1.92TB SSD (RAID 5)", "256GB SSD + 1TB HDD".
 * Totals are raw capacity: RAID reduces usable space, so we say so instead of guessing.
 */
export function parseStorage(raw: string): Parsed<Storage> {
  if (isBlank(raw)) return EMPTY;
  const text = tidy(raw);

  // Pull out "(RAID 5)" and similar; they describe the set, not a drive.
  const extras = [...text.matchAll(/\(([^)]*)\)/g)].map((m) => m[1] ?? "");
  const body = text.replace(/\([^)]*\)/g, " ");
  const parts = body
    .split(/\s*(?:\+|,|;|\band\b|&)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return failed(`"${text}" is not a storage size.`);

  const drives: Storage["drives"] = [];
  let confidence = 0.95;
  const notes: string[] = [];
  for (const part of parts) {
    const m = DRIVE_RE.exec(part);
    if (!m) return failed(`"${text}" is not a storage size.`);
    const count = m[1] ? Number(m[1]) : 1;
    const n = Number(m[2]);
    const unit = m[3]?.toLowerCase();
    const rest = m[4] ?? "";
    if (rest && !SSD_RE.test(rest) && !HDD_RE.test(rest) && !/^(?:sata|storage|disk|drive|hard drive|raw)\b/i.test(rest)) {
      return failed(`"${text}" is not a storage size.`);
    }

    let sizeGb: number;
    if (unit === "tb" || unit === "t") sizeGb = n * 1000;
    else if (unit) sizeGb = n;
    else {
      // "2" in a storage column is 2 TB far more often than 2 GB.
      sizeGb = n < 16 ? n * 1000 : n;
      confidence = Math.min(confidence, 0.6);
      notes.push(`No unit on "${part}"; assumed ${n < 16 ? "TB" : "GB"}.`);
    }
    if (sizeGb < 1 || sizeGb > 200_000) return failed(`"${part}" is not a realistic drive size.`);

    const media = SSD_RE.test(rest) ? "SSD" : HDD_RE.test(rest) ? "HDD" : "unknown";
    drives.push({ count, sizeGb: round(sizeGb), media });
  }

  const totalGb = round(drives.reduce((sum, d) => sum + d.count * d.sizeGb, 0));
  const raid = extras.find((e) => /raid/i.test(e));
  if (raid) notes.push(`${raid}: total is raw capacity; usable space is lower.`);
  return ok({ totalGb, drives }, confidence, notes.length ? notes.join(" ") : undefined);
}

/** "2 × 1 TB SSD + 512 GB" for display and CSV export. */
export function formatStorage(s: Storage): string {
  return s.drives
    .map((d) => `${d.count > 1 ? `${d.count} × ` : ""}${formatGb(d.sizeGb)}${d.media === "unknown" ? "" : ` ${d.media}`}`)
    .join(" + ");
}

const formatGb = (gb: number) => (gb >= 1000 ? `${round(gb / 1000)} TB` : `${gb} GB`);

// ---------- Screen ----------

const SCREEN_RE = new RegExp(String.raw`^${NUM}\s*("|''|”|″|inch(?:es)?|-inch|in\.?)?(\s+.*)?$`, "i");

/** '14"', "14 inch", "14.2in", "24-inch", "14", '15.6" FHD' → inches. */
export function parseScreen(raw: string): Parsed<number> {
  if (isBlank(raw)) return EMPTY;
  const text = tidy(raw);
  const m = SCREEN_RE.exec(text);
  const hasUnit = Boolean(m?.[2]);
  // Trailing words ("FHD", "touch") are fine only after a unit: "14 FHD" is too unclear.
  if (!m || (!hasUnit && m[3])) return failed(`"${text}" is not a screen size.`);
  const inches = Number(m[1]);
  if (inches < 5 || inches > 100) return failed(`${inches}" is not a realistic screen size.`);
  return hasUnit ? ok(inches, 0.95) : ok(inches, 0.85, "No unit; assumed inches.");
}

const round = (n: number) => Math.round(n * 100) / 100;
