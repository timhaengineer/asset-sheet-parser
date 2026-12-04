import { describe, expect, it } from "vitest";
import { detectDateOrder, parseDate } from "./date";

describe("parseDate", () => {
  it.each([
    ["2021-08-19", "2021-08-19"],
    ["2021-8-9", "2021-08-09"],
    ["25/03/2021", "2021-03-25"], // only day-first works
    ["7/7/2021", "2021-07-07"], // same either way
    ["12 Mar 2021", "2021-03-12"],
    ["12-March-21", "2021-03-12"],
    ["March 12, 2021", "2021-03-12"],
    ["1st Sept 2022", "2022-09-01"],
    ["2021-03-12T00:00:00", "2021-03-12"],
  ])("%s → %s, not ambiguous", (raw, iso) => {
    const r = parseDate(raw);
    expect(r).toMatchObject({ status: "ok", value: iso, confidence: 0.95 });
    expect(r).not.toHaveProperty("ambiguous");
  });

  it("reads 12/03/2021 as 12 March (Australian) but flags it", () => {
    expect(parseDate("12/03/2021")).toMatchObject({
      status: "ok",
      value: "2021-03-12",
      confidence: 0.6,
      ambiguous: true,
      note: expect.stringContaining("2021-12-03"),
    });
  });

  it("uses the column's date order when it is known", () => {
    expect(parseDate("12/03/2021", "day-first")).toMatchObject({ value: "2021-03-12", confidence: 0.9 });
    expect(parseDate("12/03/2021", "month-first")).toMatchObject({ value: "2021-12-03", confidence: 0.85 });
    expect(parseDate("12/03/2021", "day-first")).not.toHaveProperty("ambiguous");
  });

  it("reads US order when the second number is over 12", () => {
    expect(parseDate("03/25/2021")).toMatchObject({ value: "2021-03-25", confidence: 0.85 });
  });

  it("expands two-digit years", () => {
    expect(parseDate("25/03/21")).toMatchObject({ value: "2021-03-25" });
    expect(parseDate("25/03/98")).toMatchObject({ value: "1998-03-25" });
  });

  it.each(["31/02/2021", "2021-13-01", "next week", "12/03/1850"])("rejects %j", (raw) => {
    expect(parseDate(raw).status).toBe("failed");
  });

  it("treats blanks as empty", () => {
    expect(parseDate("TBC")).toEqual({ status: "empty" });
  });
});

describe("detectDateOrder", () => {
  it("is day-first when one date has a first number over 12", () => {
    expect(detectDateOrder(["12/03/2021", "25/03/2021", "2021-08-19"])).toBe("day-first");
  });

  it("is month-first when one date has a second number over 12", () => {
    expect(detectDateOrder(["03/12/2021", "03/25/2021"])).toBe("month-first");
  });

  it("is unknown when there is no evidence (the csv sample) or the evidence conflicts", () => {
    expect(detectDateOrder(["12/03/2021", "05/11/2021", "2021-08-19"])).toBeUndefined();
    expect(detectDateOrder(["25/03/2021", "03/25/2021"])).toBeUndefined();
  });
});
