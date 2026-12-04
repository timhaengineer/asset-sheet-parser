import type { AssetType } from "./schema";

/**
 * Shared word lists. Kept in one place so detection, extraction and
 * classification agree, and so adding a brand is a one-line change.
 */

/** How a brand is written in registers (lower case) → its canonical name. */
export const BRAND_NAMES: Readonly<Record<string, string>> = {
  dell: "Dell", "dell inc": "Dell", "dell technologies": "Dell",
  hp: "HP", "hp inc": "HP", "hewlett packard": "HP",
  hpe: "HPE", "hewlett packard enterprise": "HPE",
  lenovo: "Lenovo", apple: "Apple", "apple inc": "Apple",
  microsoft: "Microsoft", "microsoft corporation": "Microsoft",
  asus: "ASUS", asustek: "ASUS", acer: "Acer", samsung: "Samsung",
  toshiba: "Toshiba", dynabook: "Dynabook", fujitsu: "Fujitsu", panasonic: "Panasonic",
  intel: "Intel", supermicro: "Supermicro", synology: "Synology", qnap: "QNAP", cisco: "Cisco",
  logitech: "Logitech", msi: "MSI", gigabyte: "Gigabyte", lg: "LG", benq: "BenQ",
  viewsonic: "ViewSonic", huawei: "Huawei", xiaomi: "Xiaomi", google: "Google", razer: "Razer",
};
export const BRANDS: readonly string[] = Object.keys(BRAND_NAMES);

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
  "mini pc": "desktop",
  "thin client": "desktop",
  workstation: "workstation",
  server: "server",
  tablet: "tablet",
  "2 in 1": "tablet",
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
