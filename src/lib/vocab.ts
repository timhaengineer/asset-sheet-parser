import type { AssetType } from "./schema";

/**
 * Shared word lists. Kept in one place so detection, extraction and
 * classification agree, and so adding a brand is a one-line change.
 */

/** Lower-case manufacturer names as they appear in registers. */
export const BRANDS = [
  "dell", "hp", "hpe", "hewlett packard", "lenovo", "apple", "microsoft", "asus", "acer", "samsung",
  "toshiba", "dynabook", "fujitsu", "panasonic", "intel", "supermicro", "synology", "qnap", "cisco",
  "logitech", "msi", "gigabyte", "lg", "benq", "viewsonic", "huawei", "xiaomi", "google", "razer",
] as const;

/** Words that name a kind of device, e.g. in a "Device Type" column or inside a description. */
export const TYPE_WORDS: Readonly<Record<string, AssetType>> = {
  laptop: "laptop",
  notebook: "laptop",
  ultrabook: "laptop",
  desktop: "desktop",
  pc: "desktop",
  tower: "desktop",
  sff: "desktop",
  "all in one": "desktop",
  aio: "desktop",
  workstation: "workstation",
  server: "server",
  tablet: "tablet",
  nas: "nas",
  monitor: "monitor",
  display: "monitor",
  keyboard: "peripheral",
  mouse: "peripheral",
  dock: "peripheral",
  "docking station": "peripheral",
  headset: "peripheral",
  printer: "peripheral",
  webcam: "peripheral",
};

/** CPU families and names; used to spot a CPU in a cell or in free text. */
export const CPU_RE =
  /\b(?:core\s*i[3579]|i[3579]-?\d{3,5}[a-z]{0,2}|i[3579]\b|xeon|ryzen|threadripper|epyc|celeron|pentium|atom|apple\s+m[1-9]|m[1-9]\s*(?:pro|max|ultra)?\b|snapdragon)/i;
