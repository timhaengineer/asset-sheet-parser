@AGENTS.md

# Project rules

## What this app does
Upload a messy IT asset spreadsheet (.xlsx/.csv), extract one structured `Asset` per computer, let the user review and fix the result, export clean CSV/JSON.

## Core principle
Never silently guess. Every extracted value carries its source (which column / which text) and a confidence score. Rows we can't classify are kept and flagged, never dropped.

## Architecture
- `src/lib/` holds pure TypeScript with no React and no browser APIs. All parsing logic lives here and is unit-tested.
  - `read/`      file → raw sheets (string[][]), via SheetJS
  - `detect/`    header row detection, table region, column → field mapping
  - `extract/`   row → Asset (mapped columns + parsing combined text)
  - `normalize/` units and values (RAM, storage, screen, CPU, dates)
  - `classify/`  asset type, non-computer detection
- `src/components/` and `src/app/` hold UI only. They call `src/lib`, never the other way round.
- Files are parsed in the browser. Customer data never leaves the machine unless the optional LLM fallback is enabled.

## Conventions
- TypeScript strict + `noUncheckedIndexedAccess`. No `any`, no `as` casts to silence errors, no `@ts-ignore`.
- Zod schemas are the source of truth for data shapes; infer types from them.
- Never hard-code anything to the sample files. Logic must work for unseen layouts.
- Dates: default to day-first (dd/mm/yyyy, Australian) when ambiguous, and flag it.
- Every normalizer/parser change comes with tests in a sibling `*.test.ts`, using real strings from the samples plus edge cases.
- Read CSV with raw strings (no automatic date/number conversion).

## Commands
- `npm run dev` · `npm run check` (typecheck + lint + test) · `npm test`

## Never
- Never add dependencies without saying why.
- Never send whole files to an external API. The LLM fallback may only receive headers and a few sample rows.
- Never change a test's expected value just to make it pass.
