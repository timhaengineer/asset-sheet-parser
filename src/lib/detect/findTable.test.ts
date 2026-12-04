import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readWorkbook, type RawSheet, type RawWorkbook } from "../read/readWorkbook";
import { columnLetter, findTable, findTables, type FindTableResult, type Table } from "./findTable";

function load(name: string): RawWorkbook {
  const bytes = new Uint8Array(readFileSync(join(__dirname, "../../../test/fixtures", name)));
  const result = readWorkbook(name, bytes);
  if (!result.ok) throw new Error(result.error.message);
  return result.workbook;
}

const sheet = (rows: string[][], name = "S"): RawSheet => ({ name, hidden: false, rows });

function expectTable(result: FindTableResult): Table {
  if (!result.ok) throw new Error(`expected a table, got ignored: ${result.ignored.reason}`);
  return result.table;
}

describe("findTables: sample files", () => {
  it("finds the header below the title lines and skips the TOTAL row (xlsx, sheet 'Assets')", () => {
    const { tables, ignored } = findTables(load("sample_assets_1.xlsx"));
    expect(ignored).toEqual([]);
    const t = tables[0]!;

    expect(t.headerRowNumber).toBe(4);
    expect(t.confidence).toBeGreaterThanOrEqual(0.9);
    expect(t.columns.map((c) => c.header).slice(0, 4)).toEqual(["Device Type", "Make", "Model Name", "S/N"]);
    expect(t.preamble.map((p) => p.rowNumber)).toEqual([1, 2]);

    expect(t.rows).toHaveLength(15);
    expect(t.rows[0]).toMatchObject({ rowNumber: 5, cells: expect.arrayContaining(["7HKQ2M3"]) });
    expect(t.rows.at(-1)!.rowNumber).toBe(19);
    expect(t.skipped.map((s) => [s.rowNumber, s.reason])).toEqual([
      [20, "blank"],
      [21, "total"],
    ]);
  });

  it("finds a header on row 3 in the second sheet", () => {
    const t = findTables(load("sample_assets_1.xlsx")).tables[1]!;
    expect(t.sheetName).toBe("Sheet1 (2)");
    expect(t.headerRowNumber).toBe(3);
    expect(t.columns.map((c) => c.header)).toEqual(["Serial", "Equipment", "CPU / RAM / Disk", "Screen"]);
    expect(t.rows.map((r) => r.rowNumber)).toEqual([4, 5, 6, 7]);
  });

  it("finds the header on row 1 of the csv and keeps rows with empty cells", () => {
    const t = findTables(load("sample_assets_2.csv")).tables[0]!;
    expect(t.headerRowNumber).toBe(1);
    expect(t.preamble).toEqual([]);
    expect(t.rows).toHaveLength(16);
    // The keyboard has no serial but is still a row; classifying it is a later step
    const keyboard = t.rows.find((r) => r.cells[0] === "IT-0011")!;
    expect(keyboard.rowNumber).toBe(12);
    expect(keyboard.cells).toEqual(["IT-0011", "Logitech MX Keys keyboard", "", "SALES", "2023-04-04", ""]);
  });
});

describe("findTable: header detection on unseen layouts", () => {
  it("is not fooled by a data row that mentions a header word", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Report", "Q3"],
          ["Tag", "Description", "Serial No."],
          ["T1", "Dell P2422H 24in Monitor", "CN0ABC"],
        ]),
      ),
    );
    expect(t.headerRowNumber).toBe(2);
  });

  it("finds a header deep in the sheet", () => {
    const rows: string[][] = Array.from({ length: 9 }, (_, i) => (i % 2 ? [] : [`Note ${i}`]));
    rows.push(["Hostname", "Serial", "Model"], ["PC-01", "ABC123", "OptiPlex 7090"]);
    expect(expectTable(findTable(sheet(rows))).headerRowNumber).toBe(10);
  });

  it("gives low confidence and says so when no row looks like a header", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Dell", "Latitude 5420", "7HKQ2M3"],
          ["HP", "EliteBook 840", "5CG1234"],
        ]),
      ),
    );
    expect(t.confidence).toBeLessThan(0.5);
    expect(t.reason).toMatch(/no header/i);
  });

  it("lets the user override the header row", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Dell", "Latitude 5420", "7HKQ2M3"],
          ["HP", "EliteBook 840", "5CG1234"],
        ]),
        1,
      ),
    );
    expect(t).toMatchObject({ headerRowNumber: 1, confidence: 1 });
    expect(t.rows).toHaveLength(1);
  });
});

describe("findTable: columns", () => {
  it("names empty or duplicate headers and keeps data beyond the last header", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Serial", "", "Notes", "Notes"],
          ["A1", "x", "n1", "n2", "extra"],
        ]),
      ),
    );
    expect(t.columns.map((c) => c.header)).toEqual(["Serial", "Column B", "Notes", "Notes (2)", "Column E"]);
    expect(t.rows[0]!.cells).toEqual(["A1", "x", "n1", "n2", "extra"]);
  });

  it("pads short rows so every row has one cell per column", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Serial", "Model", "Location"],
          ["A1", "T14"],
        ]),
      ),
    );
    expect(t.rows[0]!.cells).toEqual(["A1", "T14", ""]);
  });

  it.each([
    [0, "A"],
    [25, "Z"],
    [26, "AA"],
    [701, "ZZ"],
    [702, "AAA"],
  ])("column %i is %s", (i, letter) => {
    expect(columnLetter(i)).toBe(letter);
  });
});

describe("findTable: rows that are not assets", () => {
  it("skips totals, repeated headers and section labels, with reasons", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Serial", "Model", "RAM"],
          ["Sydney office"],
          ["A1", "T14", "16GB"],
          ["Serial", "Model", "RAM"],
          ["A2", "X1", "32GB"],
          ["Grand Total", "", "2"],
        ]),
      ),
    );
    expect(t.rows.map((r) => r.rowNumber)).toEqual([3, 5]);
    expect(t.skipped.map((s) => [s.rowNumber, s.reason])).toEqual([
      [2, "note"],
      [4, "repeated-header"],
      [6, "total"],
    ]);
    expect(t.skipped[0]!.text).toBe("Sydney office");
  });

  it("does not treat an asset whose model contains 'Total' as a total row", () => {
    const t = expectTable(
      findTable(
        sheet([
          ["Serial", "Model", "RAM"],
          ["A1", "Total Station TS16", "8GB"],
        ]),
      ),
    );
    expect(t.rows).toHaveLength(1);
  });
});

describe("findTables: sheets without a table", () => {
  it("ignores empty sheets and header-only sheets, with a reason", () => {
    const wb: RawWorkbook = {
      fileName: "a.xlsx",
      format: "excel",
      sheets: [
        sheet([["Serial", "Model"], ["A1", "T14"]], "Assets"),
        sheet([["Just some notes"]], "Notes"),
        sheet([["Serial", "Model"]], "Template"),
      ],
    };
    const { tables, ignored } = findTables(wb);
    expect(tables.map((t) => t.sheetName)).toEqual(["Assets"]);
    expect(ignored).toEqual([
      { sheetName: "Notes", reason: expect.stringMatching(/no table/i) },
      { sheetName: "Template", reason: expect.stringMatching(/no data rows/i) },
    ]);
  });
});
