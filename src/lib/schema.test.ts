import { describe, expect, it } from "vitest";
import { AssetSchema, isComputerType } from "./schema";

describe("AssetSchema", () => {
  it("accepts an asset where every value carries confidence and source", () => {
    const asset = {
      id: "Assets:5",
      sheetName: "Assets",
      rowNumber: 5,
      fields: {
        serialNumber: { value: "7HKQ2M3", confidence: 0.95, source: { kind: "column", column: "S/N" } },
        ramGb: { value: 16, confidence: 0.9, source: { kind: "column", column: "Memory" } },
        assetType: { value: "laptop", confidence: 0.6, source: { kind: "inferred", reason: '"Latitude" is a laptop line' } },
        storage: {
          value: { totalGb: 512, drives: [{ count: 1, sizeGb: 512, media: "SSD" }] },
          confidence: 0.9,
          source: { kind: "column", column: "HDD/SSD" },
        },
      },
      extras: { "Assigned To": "Sarah Lee" },
      warnings: [],
    };
    expect(AssetSchema.safeParse(asset).success).toBe(true);
  });

  it("rejects confidence outside 0..1 and non-ISO dates", () => {
    const base = { id: "x", sheetName: "s", rowNumber: 1, extras: {}, warnings: [] };
    const badConfidence = { ...base, fields: { model: { value: "T14", confidence: 1.5, source: { kind: "user" } } } };
    const badDate = { ...base, fields: { purchaseDate: { value: "12/03/2021", confidence: 1, source: { kind: "user" } } } };
    expect(AssetSchema.safeParse(badConfidence).success).toBe(false);
    expect(AssetSchema.safeParse(badDate).success).toBe(false);
  });

  it("separates computers from other equipment", () => {
    expect(isComputerType("server")).toBe(true);
    expect(isComputerType("nas")).toBe(true);
    expect(isComputerType("monitor")).toBe(false);
    expect(isComputerType("peripheral")).toBe(false);
  });
});
