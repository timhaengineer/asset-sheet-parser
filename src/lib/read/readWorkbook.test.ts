import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { detectDelimiter, readWorkbook, type ReadResult, type RawWorkbook } from "./readWorkbook";

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "../../../test/fixtures", name)));
const utf8 = (s: string) => new TextEncoder().encode(s);

function expectOk(result: ReadResult): RawWorkbook {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.workbook;
}

function buildXlsx(sheets: { name: string; rows: unknown[][]; hidden?: boolean }[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows, { cellDates: false }), s.name);
  wb.Workbook = { Sheets: sheets.map((s) => ({ Hidden: s.hidden ? 1 : 0 })) };
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

describe("readWorkbook: sample files", () => {
  it("reads both sheets of the xlsx and keeps true Excel row numbers", () => {
    const wb = expectOk(readWorkbook("sample_assets_1.xlsx", fixture("sample_assets_1.xlsx")));
    expect(wb.format).toBe("excel");
    expect(wb.sheets.map((s) => s.name)).toEqual(["Assets", "Sheet1 (2)"]);

    const assets = wb.sheets[0]!;
    expect(assets.rows[0]![0]).toBe("Acme Logistics Pty Ltd - IT Asset Register");
    expect(assets.rows[2]).toEqual([]); // blank row 3 is kept, so the header is still row 4
    expect(assets.rows[3]!.slice(0, 4)).toEqual(["Device Type", "Make", "Model Name", "S/N"]);
    expect(assets.rows[4]).toContain("7HKQ2M3");
    expect(assets.rows[4]).toContain('14"');
  });

  it("reads the csv as raw text: dates and serials are untouched", () => {
    const wb = expectOk(readWorkbook("sample_assets_2.csv", fixture("sample_assets_2.csv")));
    expect(wb.format).toBe("csv");
    expect(wb.sheets).toHaveLength(1);

    const rows = wb.sheets[0]!.rows;
    expect(rows[0]![1]).toBe("Item Description");
    expect(rows[1]).toEqual([
      "IT-0001",
      "HP EliteBook 850 G7 - i7-10610U / 16GB / 512GB SSD / 15.6in",
      "5CG0451QRS",
      "FIN",
      "12/03/2021", // must NOT be reinterpreted as 3 December
    ]);
    // Quoted cell with commas and an escaped inch mark stays one cell
    expect(rows[7]![1]).toBe('ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"');
    // Serial made only of digits keeps its leading zero
    expect(rows[10]![2]).toBe("0F9876543210");
  });
});

describe("readWorkbook: Excel cell quirks", () => {
  it("keeps long numeric serials as digits and turns real dates into ISO", () => {
    const bytes = buildXlsx([{ name: "S", rows: [["Serial", "Purchased"], [123456789012345, new Date(Date.UTC(2021, 2, 12))]] }]);
    const rows = expectOk(readWorkbook("a.xlsx", bytes)).sheets[0]!.rows;
    expect(rows[1]).toEqual(["123456789012345", "2021-03-12"]);
  });

  it("flags hidden sheets instead of dropping them", () => {
    const bytes = buildXlsx([
      { name: "Visible", rows: [["a"]] },
      { name: "Old", rows: [["b"]], hidden: true },
    ]);
    const sheets = expectOk(readWorkbook("a.xlsx", bytes)).sheets;
    expect(sheets.map((s) => [s.name, s.hidden])).toEqual([
      ["Visible", false],
      ["Old", true],
    ]);
  });

  it("collapses line breaks and non-breaking spaces inside cells", () => {
    const bytes = buildXlsx([{ name: "S", rows: [["Serial\nNumber", "  RAM (GB) "]] }]);
    expect(expectOk(readWorkbook("a.xlsx", bytes)).sheets[0]!.rows[0]).toEqual(["Serial Number", "RAM (GB)"]);
  });
});

describe("readWorkbook: CSV variants", () => {
  it.each([
    ["semicolon (European Excel)", "Serial;Model;RAM\nABC1;Latitude 5420;16GB\nABC2;OptiPlex 7090;8GB"],
    ["tab", "Serial\tModel\tRAM\nABC1\tLatitude 5420\t16GB\nABC2\tOptiPlex 7090\t8GB"],
    ["pipe", "Serial|Model|RAM\nABC1|Latitude 5420|16GB\nABC2|OptiPlex 7090|8GB"],
  ])("detects a %s delimiter", (_label, text) => {
    const rows = expectOk(readWorkbook("a.csv", utf8(text))).sheets[0]!.rows;
    expect(rows[1]).toEqual(["ABC1", "Latitude 5420", "16GB"]);
  });

  it("strips a UTF-8 BOM so the first header isn't corrupted", () => {
    const rows = expectOk(readWorkbook("a.csv", utf8("﻿Serial,Model\nX1,T14"))).sheets[0]!.rows;
    expect(rows[0]![0]).toBe("Serial");
  });

  it("reads Windows-1252 files (e.g. a ° or é in a location name)", () => {
    const bytes = new Uint8Array([...utf8("Location,Serial\nCaf"), 0xe9, ...utf8(",X1")]);
    expect(expectOk(readWorkbook("a.csv", bytes)).sheets[0]!.rows[1]).toEqual(["Café", "X1"]);
  });

  it("reads UTF-16 'Unicode text' exports", () => {
    const text = "Serial\tModel\nX1\tT14";
    const body = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) body[i * 2] = text.charCodeAt(i);
    const bytes = new Uint8Array([0xff, 0xfe, ...body]);
    expect(expectOk(readWorkbook("a.txt", bytes)).sheets[0]!.rows[1]).toEqual(["X1", "T14"]);
  });

  it("is not fooled by commas inside quoted descriptions", () => {
    const text = 'Tag;Description\nT1;"Lenovo X1, i7, 16 GB"\nT2;"Dell, i5"';
    expect(detectDelimiter(text)).toBe(";");
  });
});

describe("readWorkbook: errors the user can act on", () => {
  it("rejects unsupported types with a clear message", () => {
    const r = readWorkbook("assets.pdf", utf8("%PDF"));
    expect(r).toMatchObject({ ok: false, error: { code: "unsupported-type" } });
  });

  it("rejects empty files", () => {
    expect(readWorkbook("a.csv", new Uint8Array())).toMatchObject({ ok: false, error: { code: "empty-file" } });
  });

  it("rejects files that are too large before parsing them", () => {
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    expect(readWorkbook("a.csv", big)).toMatchObject({ ok: false, error: { code: "too-large" } });
  });

  it("reports a corrupted xlsx as unreadable", () => {
    expect(readWorkbook("a.xlsx", utf8("PK\u0003\u0004 not really a zip"))).toMatchObject({
      ok: false,
      error: { code: "unreadable" },
    });
  });

  it("reports a file with only blank cells as having no data", () => {
    expect(readWorkbook("a.csv", utf8(",,\n,,\n"))).toMatchObject({ ok: false, error: { code: "no-data" } });
  });
});
