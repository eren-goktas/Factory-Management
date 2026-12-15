import { describe, it, expect } from "vitest";
import { formatHours, roundToMinute } from "@/lib/date-format";
import { hoursLeft } from "@/lib/job-split";
import { hoursUntilShiftEnd } from "@/components/PlaceJobDialog";

const at = (hour: number, minute = 0) => new Date(2026, 11, 14, hour, minute).getTime(); // Monday 14 Dec 2026, local time

describe("durations shown as hours and minutes", () => {
  it("shows hours and minutes, never decimals", () => {
    expect(formatHours(9.25)).toBe("9 h 15 min");
    expect(formatHours(9.3)).toBe("9 h 18 min");
    expect(formatHours(3)).toBe("3 h");
    expect(formatHours(0.75)).toBe("45 min");
    expect(formatHours(0)).toBe("0 min");
  });
  it("rounds to the whole minute, carrying into the hour", () => expect(formatHours(1.999)).toBe("2 h"));
  it("marks negative durations", () => expect(formatHours(-1.5)).toBe("−1 h 30 min"));
  it("shows a dash for missing values", () => {
    expect(formatHours(null)).toBe("—");
    expect(formatHours(undefined)).toBe("—");
    expect(formatHours(NaN)).toBe("—");
  });
  it("roundToMinute keeps whole minutes", () => expect(roundToMinute(97.4 / 60)).toBe(97 / 60));
});

describe("placing jobs to the minute", () => {
  it("time to the end of the shift counts whole minutes", () => expect(hoursUntilShiftEnd(at(18, 13))).toBe(47 / 60));
  it("a 10-minute remainder is still left to schedule", () =>
    expect(hoursLeft(2, [{ startTime: new Date(at(8)), endTime: new Date(at(9, 50)) }])).toBe(10 / 60));
  it("less than 3 minutes left counts as fully placed", () =>
    expect(hoursLeft(2, [{ startTime: new Date(at(8)), endTime: new Date(at(9, 58)) }])).toBe(0));
});
