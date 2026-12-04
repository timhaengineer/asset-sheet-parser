import { describe, expect, it } from "vitest";
import { parseDescription, type DescriptionParts } from "./parseDescription";

/** Just the values, for compact expectations. Storage is shown as "total: drives". */
function values(p: DescriptionParts) {
  return {
    manufacturer: p.manufacturer?.value,
    model: p.model?.value,
    assetType: p.assetType?.value,
    cpu: p.cpu?.value,
    ramGb: p.ramGb?.value,
    storage: p.storage && `${p.storage.value.totalGb}: ${p.storage.value.drives.map((d) => `${d.count}x${d.sizeGb} ${d.media}`).join(" + ")}`,
    screenInches: p.screenInches?.value,
  };
}

describe("parseDescription: every description in the samples", () => {
  it.each([
    // csv "Item Description"
    ["HP EliteBook 850 G7 - i7-10610U / 16GB / 512GB SSD / 15.6in", { manufacturer: "HP", model: "EliteBook 850 G7", cpu: "Intel Core i7-10610U", ramGb: 16, storage: "512: 1x512 SSD", screenInches: 15.6 }],
    ["Lenovo ThinkPad X1 Carbon Gen 9, Core i7-1165G7, 16 GB RAM, 1TB SSD, 14 inch", { manufacturer: "Lenovo", model: "ThinkPad X1 Carbon Gen 9", cpu: "Intel Core i7-1165G7", ramGb: 16, storage: "1000: 1x1000 SSD", screenInches: 14 }],
    ["Apple MacBook Pro 16in M1 Max 64GB 2TB", { manufacturer: "Apple", model: "MacBook Pro", cpu: "Apple M1 Max", ramGb: 64, storage: "2000: 1x2000 unknown", screenInches: 16 }],
    ["Dell OptiPlex 3080 Micro i5-10500T 8GB 256GB", { manufacturer: "Dell", model: "OptiPlex 3080 Micro", cpu: "Intel Core i5-10500T", ramGb: 8, storage: "256: 1x256 unknown" }],
    ["Dell P2422H 24in Monitor", { manufacturer: "Dell", model: "P2422H", assetType: "monitor", screenInches: 24 }],
    ["Dell Precision 3660 Tower | i9-12900K | 64GB | 2TB NVMe", { manufacturer: "Dell", model: "Precision 3660", assetType: "desktop", cpu: "Intel Core i9-12900K", ramGb: 64, storage: "2000: 1x2000 SSD" }],
    ['ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"', { manufacturer: "ASUS", model: "ExpertBook B9", cpu: "Intel Core i7-1255U", ramGb: 32, storage: "1000: 1x1000 unknown", screenInches: 14 }],
    ["Dell PowerEdge R650 (2x Xeon Gold 5318Y, 512GB, 6x 3.84TB SSD)", { manufacturer: "Dell", model: "PowerEdge R650", cpu: "2 × Intel Xeon Gold 5318Y", ramGb: 512, storage: "23040: 6x3840 SSD" }],
    ["HPE ProLiant DL360 Gen10 Plus - 2 x Xeon Silver 4310 - 128 GB - 2 x 960GB SSD", { manufacturer: "HPE", model: "ProLiant DL360 Gen10 Plus", cpu: "2 × Intel Xeon Silver 4310", ramGb: 128, storage: "1920: 2x960 SSD" }],
    ["Microsoft Surface Pro 9 i5 8GB 256GB 13in", { manufacturer: "Microsoft", model: "Surface Pro 9", cpu: "Intel Core i5", ramGb: 8, storage: "256: 1x256 unknown", screenInches: 13 }],
    ["Logitech MX Keys keyboard", { manufacturer: "Logitech", model: "MX Keys", assetType: "peripheral" }],
    ["Acer Veriton X2680G i3-10105 8 GB 1 TB HDD", { manufacturer: "Acer", model: "Veriton X2680G", cpu: "Intel Core i3-10105", ramGb: 8, storage: "1000: 1x1000 HDD" }],
    ['Lenovo ThinkPad E14 Gen 4 AMD Ryzen 5 5625U 16GB 512GB 14"', { manufacturer: "Lenovo", model: "ThinkPad E14 Gen 4", cpu: "AMD Ryzen 5 5625U", ramGb: 16, storage: "512: 1x512 unknown", screenInches: 14 }],
    ["Synology RS1221+ NAS (Ryzen V1500B, 4GB, 8x 8TB)", { manufacturer: "Synology", model: "RS1221+", assetType: "nas", cpu: "AMD Ryzen V1500B", ramGb: 4, storage: "64000: 8x8000 unknown" }],
    ["Apple Mac mini M2 Pro 32GB 1TB", { manufacturer: "Apple", model: "Mac mini", cpu: "Apple M2 Pro", ramGb: 32, storage: "1000: 1x1000 unknown" }],
    ["Dell Latitude 3420 i5-1135G7 8GB 256GB SSD 14in", { manufacturer: "Dell", model: "Latitude 3420", cpu: "Intel Core i5-1135G7", ramGb: 8, storage: "256: 1x256 SSD", screenInches: 14 }],
    // xlsx sheet 2 "Equipment"
    ["Dell Latitude 7400 laptop", { manufacturer: "Dell", model: "Latitude 7400", assetType: "laptop" }],
    ["Lenovo ThinkCentre M720q", { manufacturer: "Lenovo", model: "ThinkCentre M720q" }],
    ["HP Z2 G5 Tower Workstation", { manufacturer: "HP", model: "Z2 G5", assetType: "workstation" }],
    ["Dell PowerEdge T340 server", { manufacturer: "Dell", model: "PowerEdge T340", assetType: "server" }],
    // xlsx sheet 2 "CPU / RAM / Disk"
    ["i5-8365U / 8GB / 256GB", { cpu: "Intel Core i5-8365U", ramGb: 8, storage: "256: 1x256 unknown" }],
    ["i5-9500T / 16GB / 512GB SSD", { cpu: "Intel Core i5-9500T", ramGb: 16, storage: "512: 1x512 SSD" }],
    ["Xeon W-1270 / 64GB / 1TB", { cpu: "Intel Xeon W-1270", ramGb: 64, storage: "1000: 1x1000 unknown" }],
    ["Xeon E-2224 / 32GB / 2x 4TB HDD", { cpu: "Intel Xeon E-2224", ramGb: 32, storage: "8000: 2x4000 HDD" }],
  ])("%s", (text, expected) => {
    const blank = { manufacturer: undefined, model: undefined, assetType: undefined, cpu: undefined, ramGb: undefined, storage: undefined, screenInches: undefined };
    expect(values(parseDescription(text))).toEqual({ ...blank, ...expected });
  });
});

describe("parseDescription: honesty", () => {
  it("leaves a lone size out instead of guessing RAM or storage", () => {
    const p = parseDescription("Dell Latitude 5420 16GB");
    expect(p.ramGb).toBeUndefined();
    expect(p.storage).toBeUndefined();
    expect(p.notes).toEqual(['"16GB" could be RAM or storage, so it was left out.']);
  });

  it("trusts a size labelled RAM", () => {
    const p = parseDescription("ThinkPad T14 32GB RAM");
    expect(p.ramGb).toMatchObject({ value: 32, confidence: 0.9, text: "32GB RAM" });
  });

  it("explains when storage is chosen only because it is the larger size", () => {
    const p = parseDescription("OptiPlex 7090 8GB 256GB");
    expect(p.ramGb).toMatchObject({ value: 8, confidence: 0.75 });
    expect(p.storage).toMatchObject({ confidence: 0.75 });
    expect(p.notes[0]).toMatch(/larger size/);
  });

  it("records the exact text each value came from", () => {
    const p = parseDescription("HP EliteBook 850 G7 - i7-10610U / 16GB / 512GB SSD / 15.6in");
    expect(p.cpu?.text).toBe("i7-10610U");
    expect(p.ramGb?.text).toBe("16GB");
    expect(p.storage?.text).toBe("512GB SSD");
    expect(p.screenInches?.text).toBe("15.6in");
    expect(p.manufacturer?.text).toBe("HP");
  });

  it("is less sure than a dedicated column", () => {
    const p = parseDescription("Dell Latitude 3420 i5-1135G7 8GB 256GB SSD 14in");
    for (const v of [p.manufacturer, p.model, p.cpu, p.ramGb, p.storage, p.screenInches]) {
      expect(v?.confidence).toBeLessThanOrEqual(0.9);
    }
  });
});

describe("parseDescription: unseen layouts", () => {
  it("reads a multi-word brand and keeps the longest match", () => {
    const p = parseDescription("Hewlett Packard Enterprise ProLiant DL380 Gen10");
    expect(values(p)).toMatchObject({ manufacturer: "HPE", model: "ProLiant DL380 Gen10" });
  });

  it("finds a brand that isn't first, with lower confidence", () => {
    const p = parseDescription("Laptop - Lenovo T14 Gen 2");
    expect(p.manufacturer).toMatchObject({ value: "Lenovo", confidence: 0.7 });
    expect(p.model?.value).toBe("T14 Gen 2");
    expect(p.assetType?.value).toBe("laptop");
  });

  it("reads the model with low confidence when there is no brand", () => {
    const p = parseDescription("ThinkPad T14 i5-1145G7 16GB 512GB SSD");
    expect(p.model).toMatchObject({ value: "ThinkPad T14", confidence: 0.6 });
    expect(p.manufacturer).toBeUndefined(); // inferring Lenovo from "ThinkPad" is classification's job
  });

  it("adds up mixed drives", () => {
    const p = parseDescription("Dell Precision 7920 Xeon Gold 6248 / 192GB / 512GB SSD + 4TB HDD");
    expect(values(p).storage).toBe("4512: 1x512 SSD + 1x4000 HDD");
    expect(p.ramGb?.value).toBe(192);
  });

  it("returns nothing for text that isn't a device", () => {
    expect(values(parseDescription("see notes"))).toEqual(values({ notes: [] }));
  });
});
