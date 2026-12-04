import { describe, expect, it } from "vitest";
import { normalizeManufacturer, parseAssetType } from "./names";

describe("normalizeManufacturer", () => {
  it.each([
    ["Dell", "Dell"],
    ["dell inc.", "Dell"],
    ["hp", "HP"],
    ["Hewlett-Packard", "HP"],
    ["HPE", "HPE"],
    ["Hewlett Packard Enterprise", "HPE"],
    ["ASUSTeK", "ASUS"],
    ["Microsoft Corporation", "Microsoft"],
    ["Apple", "Apple"],
  ])("%s → %s", (raw, name) => {
    expect(normalizeManufacturer(raw)).toMatchObject({ status: "ok", value: name, confidence: 0.95 });
  });

  it("keeps an unknown brand as written, with lower confidence", () => {
    expect(normalizeManufacturer("  Framework ")).toMatchObject({ value: "Framework", confidence: 0.7 });
  });
});

describe("parseAssetType", () => {
  it.each([
    // From the samples
    ["Laptop", "laptop"],
    ["laptop", "laptop"],
    ["Notebook", "laptop"],
    ["Desktop PC", "desktop"],
    ["Desktop", "desktop"],
    ["Workstation", "workstation"],
    ["Server", "server"],
    ["Rack Server", "server"],
    ["server", "server"],
    ["Mini PC", "desktop"],
    // Edge cases
    ["All-in-One", "desktop"],
    ["2-in-1", "tablet"],
    ["Monitor", "monitor"],
    ["Docking Station", "peripheral"],
  ])("%s → %s", (raw, type) => {
    expect(parseAssetType(raw)).toMatchObject({ status: "ok", value: type, confidence: 0.95 });
  });

  it("prefers the more specific type when several are named", () => {
    expect(parseAssetType("Tower Workstation")).toMatchObject({ value: "workstation", confidence: 0.85 });
  });

  it("fails on unknown types instead of guessing", () => {
    expect(parseAssetType("Gadget").status).toBe("failed");
  });
});
