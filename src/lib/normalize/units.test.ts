import { describe, expect, it } from "vitest";
import { formatStorage, parseRam, parseScreen, parseStorage } from "./units";

describe("parseRam", () => {
  it.each([
    // From the samples
    ["16GB", 16],
    ["16 GB", 16],
    ["8gb", 8],
    ["32768 MB", 32],
    ["256 GB", 256],
    ["384GB", 384],
    // Edge cases
    ["16 GB DDR4", 16],
    ["16GB RAM", 16],
    ["2 x 16GB", 32],
    ["1.5 GB", 1.5],
    ["16G", 16],
    ["8192 MiB", 8],
  ])("%s → %d GB", (raw, gb) => {
    expect(parseRam(raw)).toMatchObject({ status: "ok", value: gb, confidence: 0.95 });
  });

  it("assumes GB for a bare number, with lower confidence", () => {
    expect(parseRam("16")).toMatchObject({ status: "ok", value: 16, confidence: 0.8, note: expect.stringMatching(/assumed GB/) });
  });

  it("assumes MB for a bare number of 1024 or more", () => {
    expect(parseRam("8192")).toMatchObject({ status: "ok", value: 8, confidence: 0.6 });
  });

  it.each(["N/A", "-", "", "  "])("treats %j as empty", (raw) => {
    expect(parseRam(raw)).toEqual({ status: "empty" });
  });

  it.each(["lots", "16GB SSD", "0 GB", "99999 GB"])("rejects %j", (raw) => {
    expect(parseRam(raw).status).toBe("failed");
  });
});

describe("parseStorage", () => {
  it.each([
    // From the samples
    ["512GB SSD", 512, [{ count: 1, sizeGb: 512, media: "SSD" }]],
    ["256 GB NVMe", 256, [{ count: 1, sizeGb: 256, media: "SSD" }]],
    ["1TB", 1000, [{ count: 1, sizeGb: 1000, media: "unknown" }]],
    ["1 TB HDD", 1000, [{ count: 1, sizeGb: 1000, media: "HDD" }]],
    ["2x 1TB SSD", 2000, [{ count: 2, sizeGb: 1000, media: "SSD" }]],
    ["4 x 1.92TB SSD (RAID 5)", 7680, [{ count: 4, sizeGb: 1920, media: "SSD" }]],
    ["8x 2.4TB SAS", 19200, [{ count: 8, sizeGb: 2400, media: "HDD" }]],
    ["2 TB", 2000, [{ count: 1, sizeGb: 2000, media: "unknown" }]],
    // Edge cases
    ["256GB SSD + 1TB HDD", 1256, [{ count: 1, sizeGb: 256, media: "SSD" }, { count: 1, sizeGb: 1000, media: "HDD" }]],
    ["512GB M.2", 512, [{ count: 1, sizeGb: 512, media: "SSD" }]],
    ["2 x 960GB SSD", 1920, [{ count: 2, sizeGb: 960, media: "SSD" }]],
  ])("%s → %d GB", (raw, totalGb, drives) => {
    expect(parseStorage(raw)).toMatchObject({ status: "ok", value: { totalGb, drives } });
  });

  it("says that a RAID total is raw capacity", () => {
    expect(parseStorage("4 x 1.92TB SSD (RAID 5)")).toMatchObject({ note: expect.stringMatching(/RAID 5.*raw capacity/) });
  });

  it("guesses a unit for bare numbers, with low confidence", () => {
    expect(parseStorage("512")).toMatchObject({ value: { totalGb: 512 }, confidence: 0.6 });
    expect(parseStorage("2")).toMatchObject({ value: { totalGb: 2000 }, confidence: 0.6 });
  });

  it.each(["n/a", ""])("treats %j as empty", (raw) => {
    expect(parseStorage(raw)).toEqual({ status: "empty" });
  });

  it.each(["big", "512GB of photos", "0GB"])("rejects %j", (raw) => {
    expect(parseStorage(raw).status).toBe("failed");
  });

  it("formats storage for display", () => {
    const s = parseStorage("2x 1TB SSD + 512GB");
    if (s.status !== "ok") throw new Error("expected ok");
    expect(formatStorage(s.value)).toBe("2 × 1 TB SSD + 512 GB");
  });
});

describe("parseScreen", () => {
  it.each([
    // From the samples
    ['14"', 14],
    ["14 inch", 14],
    ["14.2in", 14.2],
    ['13.5"', 13.5],
    ["15.6 inch", 15.6],
    ['13.6"', 13.6],
    ["24-inch", 24],
    ["14in", 14],
    // Edge cases
    ["15.6” FHD", 15.6],
    ["27 inches", 27],
    ["14''", 14],
  ])("%s → %d inches", (raw, inches) => {
    expect(parseScreen(raw)).toMatchObject({ status: "ok", value: inches, confidence: 0.95 });
  });

  it("accepts a bare number with lower confidence", () => {
    expect(parseScreen("14")).toMatchObject({ value: 14, confidence: 0.85 });
  });

  it.each(["N/A", "-", "n/a", ""])("treats %j as empty", (raw) => {
    expect(parseScreen(raw)).toEqual({ status: "empty" });
  });

  it.each(["200 inch", "3 inch", "14 FHD", "FHD"])("rejects %j", (raw) => {
    expect(parseScreen(raw).status).toBe("failed");
  });
});
