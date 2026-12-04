# How I used AI

The challenge allows AI tools as long as their use is explained. This is an honest log, updated as I go.

## Tools
- Claude Code (coding agent in the terminal)

## How I work with it
1. Project rules live in `CLAUDE.md`: architecture, conventions, and things it must never do.
2. Small, scoped tasks with acceptance criteria and tests.
3. I review every diff before committing, and I can explain every line in this repo.

## Log
| Step | What the AI did | What I did / decided |
|---|---|---|
| Scaffold | Ran `create-next-app`, added strict TS options, Vitest, fixtures, `CLAUDE.md` | Chose the stack and the architecture, wrote the rules |
| Schema + file reader | Drafted the Zod schema, the reader and its tests | Decided every value carries source + confidence; listed the edge cases to test (BOM, Windows-1252, UTF-16, `;` delimiter, numeric serials, hidden sheets) |
| Header + table detection | Drafted the scoring and the row classifier, and tests for unseen layouts | Chose scoring over "row 1 is the header"; decided skipped rows must be listed with a reason; asked for the user override |
| Column mapping | Drafted the synonym lists, the content detectors and their tests | Chose the three layers and their confidence levels; decided one column per field with an explained loser; asked for typo and RAM-vs-storage tests |
| Normalizers | Drafted the RAM / storage / screen / CPU / date / brand / type normalizers and ~125 tests | Decided binary RAM vs decimal storage, raw RAID capacity, day-first-with-flag dates and column-level date evidence; asked for every sample value to be checked, not just the tests |
| Description parser | Drafted the pattern-and-mask parser and a test per sample description (24) | Set the order (CPU first), the RAM-vs-storage rules and the rule to leave a lone size blank; ran it over every sample before writing tests |

## Where it got it wrong
- **Excel dates came out US-style.** The first version of the reader read date cells as display text, so 12 March 2021 became `3/12/21`, which an Australian user reads as 3 December. The test I asked for (a real Excel date cell, expecting ISO `2021-03-12`) failed. Cause: SheetJS only exposes a cell's number format when `cellNF: true` is set, so the code couldn't tell a date from a number. Fixed, and the comment in `readWorkbook.ts` explains why the option is there.
- **Total-row rule was too strict.** The first rule said a total row fills fewer than half the columns. My test with a 3-column table (`Grand Total | | 2`) failed, so it would have imported the total as an asset. Changed the rule to: a cell says "Total" and every other filled cell is a number.
- **Broke a project rule.** The first draft of the column mapper used an `as` cast and `!` assertions, which `CLAUDE.md` forbids. Typecheck passed, so only review caught it. Rewrote it so the types hold without them. Lesson: rules in `CLAUDE.md` guide the agent, but they are not enforced; a lint rule would be.
- **`14in` failed to parse.** The screen parser checked for the unit with `\bin\b`, but there is no word boundary between `4` and `i`, so `14in` was rejected. A test from the sample data caught it.
- **Read junk as a model.** With no brand, the first draft took the first leftover text as the model, so `see notes` became a model. My test for non-device text caught it. Now a brandless model must contain a digit and sit in text that clearly describes a device.
