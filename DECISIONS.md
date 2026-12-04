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
