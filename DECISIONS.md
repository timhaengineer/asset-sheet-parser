# Decisions

Short notes on the main trade-offs. Each one: what I chose, why, what I considered, and when I'd change my mind.

## 1. Parse in the browser
- **Chose:** read and parse files client-side.
- **Why:** asset registers contain personal data (e.g. "Assigned To") and serial numbers. Nothing leaves the user's machine, and there's no server to scale or secure.
- **Considered:** uploading to an API route.
- **Would change if:** files get very large, or we need to store imports.

## 2. Official SheetJS build
- **Chose:** `xlsx` 0.20.3 from the SheetJS CDN, not the npm registry.
- **Why:** the npm `xlsx` package is stuck at 0.18.5, which has known security advisories. SheetJS publishes fixed versions only on its CDN.
- **Considered:** ExcelJS + Papa Parse (two libraries instead of one).

## 3. Everything becomes plain text first
- **Chose:** the reader turns any file into `string[][]` before any interpretation. CSV is read with `raw: true`; Excel dates become ISO `yyyy-mm-dd`; whole numbers stay as digits.
- **Why:** automatic conversion silently corrupts asset data: `12/03/2021` flips to a US date, and a numeric serial becomes `1.23E+14`. Interpretation belongs in the normalizers, where it can be tested and flagged.
- **Considered:** letting SheetJS convert types.

## 4. Keep row numbers true to Excel
- **Chose:** blank rows are kept, so `rows[i]` is always Excel row `i + 1`.
- **Why:** when we tell the user "row 7 has no serial", they should find it at row 7 in their file.

## 5. Every value carries source and confidence
- **Chose:** each extracted field is `{ value, confidence, source }`, where source is a column, a piece of text, an inference, or a user edit.
- **Why:** the app will sometimes guess wrong on unseen files. Showing where a value came from, and how sure we are, lets the user check the right cells instead of all of them.
