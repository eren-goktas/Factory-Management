import { describe, it, expect } from "vitest";
import { pickDay } from "@/lib/daily-plan";
import { coveredAhead } from "@/lib/auto-plan-service";

describe("daily plan day picker", () => {
  const days = ["2026-12-14", "2026-12-15", "2026-12-17"];
  it("shows the day asked for when it is approved", () => expect(pickDay(days, "2026-12-17", "2026-12-15")).toBe("2026-12-17"));
  it("ignores a day that has no approved plan and falls back to today", () => expect(pickDay(days, "2026-12-16", "2026-12-15")).toBe("2026-12-15"));
  it("without today, shows the next approved day", () => expect(pickDay(days, undefined, "2026-12-16")).toBe("2026-12-17"));
  it("after the last day, shows the last one; nothing approved gives null", () => {
    expect(pickDay(days, undefined, "2026-12-20")).toBe("2026-12-17");
    expect(pickDay([], undefined, "2026-12-15")).toBeNull();
  });
});

describe("Auto-Plan keeps overdue unfinished jobs", () => {
  const day = (d: number) => Date.UTC(2026, 11, d);
  const now = day(14), draftStart = day(20), H = 3600_000;
  const chunk = (from: number, to: number, quantity: number | null, setupMinutes = 0) => ({ startTime: new Date(from), endTime: new Date(to), setupMinutes, quantity });
  it("counts the pieces the approved week still makes before the draft starts", () =>
    expect(coveredAhead([chunk(day(16) + 8 * H, day(16) + 18 * H, 560)], now, draftStart)).toEqual({ quantity: 560, minutes: 600 }));
  it("a long job only partly in the approved week keeps the rest for the draft", () => {
    const covered = coveredAhead([chunk(day(17) + 8 * H, day(17) + 13 * H, 560, 30)], now, draftStart);
    expect(covered.quantity).toBe(560);
    expect(3000 - covered.quantity).toBe(2440);
    expect(covered.minutes).toBe(270);
  });
  it("past work that was not reported is not counted, so it is planned again", () =>
    expect(coveredAhead([chunk(day(11) + 8 * H, day(11) + 18 * H, 500)], now, draftStart)).toEqual({ quantity: 0, minutes: 0 }));
  it("a chunk running now counts only its remaining share", () =>
    expect(coveredAhead([chunk(now - 5 * H, now + 5 * H, 100)], now, draftStart).quantity).toBe(50));
});
