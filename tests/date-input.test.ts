import { describe, expect, it } from "vitest";
import { daysInMonth, joinValue, splitValue } from "@/components/DateInput";

describe("English date picker values", () => {
  it("reads the same text format as the native inputs", () => {
    expect(splitValue("2026-12-15")).toEqual({ y: "2026", m: "12", d: "15", hh: "", mm: "" });
    expect(splitValue("2026-03-05T09:15")).toEqual({ y: "2026", m: "3", d: "5", hh: "09", mm: "15" });
    expect(splitValue("")).toEqual({ y: "", m: "", d: "", hh: "", mm: "" });
  });

  it("writes yyyy-MM-dd and yyyy-MM-ddTHH:mm, round trip", () => {
    expect(joinValue(splitValue("2026-03-05"), false)).toBe("2026-03-05");
    expect(joinValue(splitValue("2026-03-05T09:15"), true)).toBe("2026-03-05T09:15");
  });

  it("stays empty until every part is chosen", () => {
    expect(joinValue({ y: "2026", m: "", d: "4", hh: "", mm: "" }, false)).toBe("");
    expect(joinValue({ y: "2026", m: "1", d: "4", hh: "08", mm: "" }, true)).toBe("");
  });

  it("caps the day to the month's length", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(joinValue({ y: "2026", m: "2", d: "31", hh: "", mm: "" }, false)).toBe("2026-02-28");
  });
});
