import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readWorkbook } from "../read/readWorkbook";
import { findTables, type Table } from "./findTable";
import { editDistance, mapColumns, normalizeHeader, type ColumnMapping } from "./mapColumns";

function tablesOf(name: string): Table[] {
  const bytes = new Uint8Array(readFileSync(join(__dirname, "../../../test/fixtures", name)));
  const result = readWorkbook(name, bytes);
  if (!result.ok) throw new Error(result.error.message);
  return findTables(result.workbook).tables;
}

/** A table with the given headers and rows, as findTable would return it. */
function table(headers: string[], rows: string[][]): Table {
  return {
    sheetName: "S",
    hidden: false,
    headerRowNumber: 1,
    columns: headers.map((header, index) => ({ index, letter: String.fromCharCode(65 + index), header })),
    rows: rows.map((cells, i) => ({ rowNumber: i + 2, cells })),
    skipped: [],
    preamble: [],
    confidence: 1,
    reason: "",
  };
}

/** { header: target } for a compact assertion. */
const summary = (m: ColumnMapping[]) => Object.fromEntries(m.map((x) => [x.column.header, x.target]));
const byHeader = (m: ColumnMapping[], header: string) => m.find((x) => x.column.header === header)!;

describe("mapColumns: sample files", () => {
  it("maps every column of the xlsx 'Assets' sheet by name", () => {
    const m = mapColumns(tablesOf("sample_assets_1.xlsx")[0]!);
    expect(summary(m)).toEqual({
      "Device Type": "assetType",
      Make: "manufacturer",
      "Model Name": "model",
      "S/N": "serialNumber",
      Processor: "cpu",
      Memory: "ramGb",
      "HDD/SSD": "storage",
      Display: "screenInches",
      "Assigned To": "assignedTo",
      Location: "location",
    });
    expect(m.every((x) => x.method === "name" && x.confidence >= 0.85)).toBe(true);
    expect(byHeader(m, "S/N").reason).toContain("Serial number");
  });

  it("treats 'CPU / RAM / Disk' and 'Equipment' as text to parse (sheet 2)", () => {
    const m = mapColumns(tablesOf("sample_assets_1.xlsx")[1]!);
    expect(summary(m)).toEqual({
      Serial: "serialNumber",
      Equipment: "description",
      "CPU / RAM / Disk": "description",
      Screen: "screenInches",
    });
    expect(byHeader(m, "CPU / RAM / Disk").reason).toMatch(/several fields \(CPU, RAM, Storage\)/);
  });

  it("maps the csv and keeps 'Cost Centre' as an extra column", () => {
    const m = mapColumns(tablesOf("sample_assets_2.csv")[0]!);
    expect(summary(m)).toEqual({
      "Asset Tag": "assetTag",
      "Item Description": "description",
      "Serial No.": "serialNumber",
      "Cost Centre": null,
      Purchased: "purchaseDate",
      Notes: "notes",
    });
  });
});

describe("mapColumns: header names on unseen files", () => {
  it.each([
    ["Serial #", "serialNumber"],
    ["Service Tag", "serialNumber"], // Dell's serial, not an asset tag
    ["RAM (GB)", "ramGb"],
    ["Screen Size (in)", "screenInches"],
    ["Laptop Serial Number", "serialNumber"],
    ["Make/Model", "description"],
    ["Serail No", "serialNumber"], // typo
    ["Procesor", "cpu"], // typo
    ["Hostname", null],
  ])("%s → %s", (header, target) => {
    const [m] = mapColumns(table([header], [["x"]]));
    expect(m!.target).toBe(target);
  });

  it("gives typos a lower confidence than exact names", () => {
    const m = mapColumns(table(["Serail No", "Model"], [["A1", "T14"]]));
    expect(m[0]).toMatchObject({ method: "fuzzy", confidence: 0.75 });
    expect(m[1]).toMatchObject({ method: "name", confidence: 0.95 });
  });

  it("normalizes headers", () => {
    expect(normalizeHeader("S/N")).toBe("s n");
    expect(normalizeHeader("  Serial #")).toBe("serial no");
    expect(normalizeHeader("RAM (GB)")).toBe("ram gb");
  });

  it("counts a swap of two letters as one edit", () => {
    expect(editDistance("serail", "serial")).toBe(1);
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("memory", "memory")).toBe(0);
  });
});

describe("mapColumns: content when the header says nothing", () => {
  const rows = [
    ["7HKQ2M3", "16GB", "i7-1185G7", "512GB SSD", '14"', "Laptop", "Dell", "IT-0001", "12/03/2021"],
    ["PF3XA9B1", "8 GB", "Ryzen 5 5625U", "1TB", "15.6in", "Desktop", "Lenovo", "IT-0002", "2021-08-19"],
    ["C02FK8ZTMD6R", "32GB", "Apple M2 Pro", "256GB NVMe", "13.3 inch", "Server", "Apple", "IT-0003", "05/11/2021"],
  ];
  const headers = rows[0]!.map((_, i) => `Col ${i + 1}`);

  it("recognises each kind of value", () => {
    const m = mapColumns(table(headers, rows));
    expect(m.map((x) => x.target)).toEqual([
      "serialNumber",
      "ramGb",
      "cpu",
      "storage",
      "screenInches",
      "assetType",
      "manufacturer",
      "assetTag",
      "purchaseDate",
    ]);
    expect(m.every((x) => x.method === "content" && x.confidence <= 0.8)).toBe(true);
    expect(m[1]!.reason).toMatch(/100% of its values look like RAM sizes/);
  });

  it("tells storage from RAM by size when both are plain 'NNN GB'", () => {
    const m = mapColumns(table(["A", "B"], [["16GB", "256GB"], ["8GB", "512GB"], ["32GB", "1000GB"]]));
    expect(m.map((x) => x.target)).toEqual(["ramGb", "storage"]);
  });

  it("recognises a free-text description column", () => {
    const m = mapColumns(table(["Info"], [["HP EliteBook 850 G7 - i7-10610U / 16GB"], ["Dell P2422H 24in Monitor"]]));
    expect(m[0]!.target).toBe("description");
  });

  it("leaves a column unmapped when values don't agree", () => {
    const m = mapColumns(table(["Misc"], [["16GB"], ["Sydney"], ["yes"]]));
    expect(m[0]!.target).toBeNull();
  });
});

describe("mapColumns: conflicts and user choices", () => {
  it("gives a field to the more confident column and explains the loser", () => {
    const m = mapColumns(table(["Serial", "Col B"], [["7HKQ2M3", "ABC12345"], ["PF3XA9B1", "XYZ98765"]]));
    expect(m.map((x) => x.target)).toEqual(["serialNumber", null]);
    expect(m[1]!.reason).toMatch(/column A \("Serial"\) matched better/);
  });

  it("applies user overrides and takes the field away from other columns", () => {
    const t = table(["S/N", "Service Tag"], [["A1", "B1"]]);
    const m = mapColumns(t, { 1: "serialNumber" });
    expect(m[1]).toMatchObject({ target: "serialNumber", method: "user", confidence: 1 });
    expect(m[0]!.target).toBeNull();
    expect(m[0]!.reason).toMatch(/you mapped another column/);
  });

  it("lets the user un-map a column", () => {
    const m = mapColumns(table(["Notes"], [["x"]]), { 0: null });
    expect(m[0]).toMatchObject({ target: null, method: "user" });
  });
});
