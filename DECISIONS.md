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

## 6. Find the header row by scoring, not by position
- **Chose:** score each of the first 30 rows: known column words ("Serial", "S/N", "Model", "RAM"...) count most, short labels without digits help, and a header must have data under it. Highest score wins. Confidence drops when few cells look like column names, and the user can pick a different header row.
- **Why:** headers move. The samples have them on rows 1, 3 and 4, under titles and blank lines. Assuming row 1 would read "Acme Logistics Pty Ltd" as a column name.
- **Considered:** asking an LLM to find the header. Rules handle the common cases for free, offline, and are testable; the LLM is kept for the fallback.
- **Would change if:** we see many files with no header row at all.

## 7. Skipped rows are listed, not deleted
- **Chose:** rows below the header are either data or skipped with a reason: `blank`, `total` (a "Total" label and only numbers), `repeated-header` (printed page breaks), `note` (one filled cell, e.g. a section label like "Sydney office").
- **Why:** a wrong skip must be visible, so the user can see every skipped row and why.
- **Not handled yet:** two tables side by side or stacked in one sheet; a section label like "Sydney office" is skipped, not used as the location of the rows under it.

## 8. Map columns in three layers: name, near-miss, content
- **Chose:** (1) the header matches a known name for a field: "S/N", "Serial #", "RAM (GB)" (0.95, or 0.85 when it only contains one, like "Laptop Serial Number"); (2) the header is a near-miss of a known name, by edit distance, like "Serail No" (0.75); (3) the header says nothing, so look at the values: "16GB" → RAM, "i7-1185G7" → CPU, "IT-0001" → asset tag (0.64–0.8, by how many values agree).
- **Why:** each layer is cheaper and more reliable than the next, and each tells the user why it chose what it chose. Content is never trusted as much as a header.
- **Combined columns:** a header naming several fields ("CPU / RAM / Disk", "Make/Model") or free text ("Item Description") becomes a `description` column, parsed in the next step.
- **Conflicts:** one column per field. If two columns look like serials, the more confident one wins and the other says why it lost. User choices always win.
- **RAM vs storage:** both are often written "512GB". A column whose typical value is ≤ 128 GB is RAM; bigger, or with SSD/HDD/TB, is storage.
- **Considered:** an LLM for every file. Kept for headers rules can't place; it would only receive headers and a few sample rows.

## 9. Normalizers return ok, empty or failed
- **Chose:** each normalizer returns `ok` (value + confidence + optional note on what was assumed), `empty` ("", "N/A", "-", "TBC": no warning), or `failed` (text we couldn't read: the raw text is kept and the row is flagged).
- **Why:** "the cell is blank" and "the cell says something we don't understand" need different treatment. Mixing them either hides problems or floods the user with warnings.

## 10. Units
- **RAM is binary, storage is decimal.** `32768 MB` = 32 GB, as the OS reports it. `1 TB` = 1000 GB, as printed on drives and spec sheets. ITAD pricing and resale listings use the label size.
- **RAID totals are raw capacity.** `4 x 1.92TB SSD (RAID 5)` is 7,680 GB raw. Usable space depends on the RAID level and is not what gets wiped or resold, so we note it instead of computing it.
- **SAS means HDD** (enterprise spinning disks); NVMe and M.2 mean SSD; otherwise `unknown`, never guessed.
- **Bare numbers** get a unit by size, with lower confidence and a note: RAM `16` → GB, `8192` → MB; storage `2` → TB, `512` → GB; screen `14` → inches.

## 11. Dates: day-first by default, flagged when ambiguous
- **Chose:** `12/03/2021` is read as 12 March (Australian) with confidence 0.6 and an `ambiguous` flag. If any date in the same column proves the order (`25/03/2021`), the whole column uses it and the flag goes away.
- **Why:** guessing silently is the failure the brief warns about. Asking about every date is noise. Column-level evidence resolves most files; the rest get one clear warning.
- **In the csv sample**, `12/03/2021` and `05/11/2021` are genuinely ambiguous (no day over 12), so they stay flagged.

## 12. CPU names are tidied, never completed
- `i5-1245U` → `Intel Core i5-1245U` because the family is certain. `Core i5 11th gen` stays as written with lower confidence: we don't look up or invent a model number.

## 13. Descriptions: peel off the recognisable parts, then what follows the brand is the model
- **Chose:** in order: CPU (most distinctive pattern), sizes (drives vs RAM), screen, device-type words, brand. Each piece is masked once used; the text right after the brand, up to the next separator, is the model.
- **Why:** the samples mix `/`, `|`, `-`, commas, brackets and no separators at all. Looking for patterns works on all of them, where splitting on one separator works on none. Masking stops one piece being read twice (the `16` in `MacBook Pro 16in`).
- **RAM vs storage in text:** a size labelled RAM is RAM. TB, a drive word (SSD/HDD/NVMe/SAS) or a count (`6x 3.84TB`) marks a drive; any other size beside a drive is RAM. Two plain sizes (`8GB 256GB`): smaller is RAM, larger is storage, with a note and lower confidence. **One plain size alone (`16GB`) is left out with a note**: it is a coin toss, and a wrong RAM figure is worse than a blank one.
- **Confidence:** text-derived values are capped below a dedicated column (0.6–0.9), and every value keeps the exact text it came from.
- **Not done here:** inferring the brand from the model ("ThinkPad" → Lenovo) and the device type from the model ("Latitude" → laptop). That is classification, next step.
