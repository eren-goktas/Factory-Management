import { describe, it, expect } from "vitest";
import { pickDay } from "@/lib/daily-plan";
import { finishesBeforeDraft } from "@/lib/auto-plan-service";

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
  const now = day(14), draftStart = day(20);
  it("a job the active plan finishes before the draft starts is not planned again", () =>
    expect(finishesBeforeDraft({ status: "SCHEDULED", plannedEnd: new Date(day(16)) }, draftStart, now)).toBe(true));
  it("a job whose planned end has passed without being completed is planned again", () =>
    expect(finishesBeforeDraft({ status: "SCHEDULED", plannedEnd: new Date(day(11)) }, draftStart, now)).toBe(false));
  it("pending jobs are always planned", () =>
    expect(finishesBeforeDraft({ status: "PENDING", plannedEnd: null }, draftStart, now)).toBe(false));
});
