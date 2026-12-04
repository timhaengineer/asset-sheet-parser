import { describe, expect, it } from "vitest";
import { normalizeCpu } from "./cpu";

describe("normalizeCpu", () => {
  it.each([
    // From the samples
    ["Intel Core i7-1185G7", "Intel Core i7-1185G7"],
    ["i5-1245U", "Intel Core i5-1245U"],
    ["Apple M2 Pro", "Apple M2 Pro"],
    ["Intel i7-10700", "Intel i7-10700"],
    ["i5-10500", "Intel Core i5-10500"],
    ["Intel Xeon W-1350", "Intel Xeon W-1350"],
    ["2 x Xeon Silver 4210", "2 × Intel Xeon Silver 4210"],
    ["2x Intel Xeon Gold 6230", "2 × Intel Xeon Gold 6230"],
    ["Xeon Silver 4314", "Intel Xeon Silver 4314"],
    ["i9-12900HK", "Intel Core i9-12900HK"],
    ["Apple M1", "Apple M1"],
    // Edge cases
    ["intel(R) core(TM) i7-8650u cpu @ 1.90GHz", "Intel Core i7-8650U"],
    ["Ryzen 5 5625U", "AMD Ryzen 5 5625U"],
    ["m2", "Apple M2"],
    ["Dual Xeon E5-2680", "2 × Intel Xeon E5-2680"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizeCpu(raw)).toMatchObject({ status: "ok", value: expected, confidence: 0.95 });
  });

  it("keeps a family-only CPU but with lower confidence", () => {
    expect(normalizeCpu("Core i5 11th gen")).toMatchObject({
      value: "Intel Core i5 11th gen",
      confidence: 0.7,
      note: expect.stringMatching(/no model number/i),
    });
  });

  it("keeps text it doesn't recognise, flagged", () => {
    expect(normalizeCpu("Quantum 9000")).toMatchObject({ value: "Quantum 9000", confidence: 0.5 });
  });

  it("treats blanks as empty", () => {
    expect(normalizeCpu("n/a")).toEqual({ status: "empty" });
  });
});
