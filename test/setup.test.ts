import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";

// Smoke test: proves the toolchain (Vitest + SheetJS + fixtures) works.
// Real parsing tests live next to the code in src/lib.
const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name));

describe("toolchain", () => {
  it("reads every sheet of the xlsx sample", () => {
    const wb = XLSX.read(fixture("sample_assets_1.xlsx"));
    expect(wb.SheetNames).toEqual(["Assets", "Sheet1 (2)"]);
  });

  it("reads the csv sample", () => {
    const wb = XLSX.read(fixture("sample_assets_2.csv"));
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]!]!, { header: 1 });
    expect(rows[0]).toContain("Item Description");
  });
});
