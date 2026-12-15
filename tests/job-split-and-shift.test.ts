import { describe, it, expect } from "vitest";
import { hoursLeft, hoursLeftFor, neededHours, piecesForPart } from "@/lib/job-split";
import { fitInShift, withinShift } from "@/lib/shift-calendar";
import { hoursUntilShiftEnd } from "@/components/PlaceJobDialog";

const H = 3600_000;
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).getTime(); // Dec 2026, local time; 14th is a Monday

describe("splitting a long work order", () => {
  const part = (from: number, to: number) => ({ startTime: new Date(at(14, from)), endTime: new Date(at(14, to)) });
  it("a job with nothing placed has all its hours left", () => expect(hoursLeft(25.2, [])).toBe(25.2));
  it("placing 8 h of a 25.2 h job leaves 17.2 h", () => expect(hoursLeft(25.2, [part(8, 16)])).toBe(17.2));
  it("once every hour is placed nothing is left", () => expect(hoursLeft(4, [part(8, 10), part(13, 15)])).toBe(0));
  it("pieces follow the share of hours, and the last part takes the rest", () => {
    expect(piecesForPart(1000, 2 * H, 8 * H)).toBe(250);
    expect(piecesForPart(1000, 8 * H, 8 * H)).toBe(1000);
    expect(piecesForPart(0, H, 8 * H)).toBe(0);
  });
});

describe("work and maintenance end at 19:00", () => {
  it("maintenance inside 08:00–19:00 is allowed", () => expect(withinShift(at(14, 15), at(14, 19))).toBe(true));
  it("maintenance after 19:00 or before 08:00 is refused", () => {
    expect(withinShift(at(14, 19), at(14, 22))).toBe(false);
    expect(withinShift(at(14, 7), at(14, 9))).toBe(false);
  });
  it("a breakdown reported at 17:00 gets a repair window cut at 19:00", () => expect(fitInShift(at(14, 17), 240)).toEqual([at(14, 17), at(14, 19)]));
  it("a breakdown reported at 21:00 moves to the next working day 08:00", () => expect(fitInShift(at(14, 21), 240)).toEqual([at(15, 8), at(15, 12)]));
  it("a breakdown reported on Friday evening moves to Monday", () => expect(fitInShift(at(18, 20), 60)).toEqual([at(21, 8), at(21, 9)]));
  it("the place dialog offers at most the hours until 19:00", () => {
    expect(hoursUntilShiftEnd(at(14, 10))).toBe(9);
    expect(hoursUntilShiftEnd(at(14, 19))).toBe(0);
  });
});

describe("hours a job still needs", () => {
  it("only pieces not produced yet count", () => expect(neededHours({ durationHours: 10, quantity: 100, producedQty: 60, scrapQty: 0 })).toBe(4));
  it("scrapped pieces must be made again", () => expect(neededHours({ durationHours: 10, quantity: 100, producedQty: 60, scrapQty: 10 })).toBe(5));
  it("pieces the approved week still makes are not needed again", () => expect(neededHours({ durationHours: 26.4, quantity: 3000, producedQty: 0, scrapQty: 0 }, { quantity: 560, minutes: 270 })).toBeCloseTo(21.472, 3));
  it("hour-based jobs subtract the approved minutes", () => expect(neededHours({ durationHours: 10, quantity: null, producedQty: 0, scrapQty: 0 }, { quantity: 0, minutes: 240 })).toBe(6));
  it("jobs without a piece count need their full duration", () => expect(neededHours({ durationHours: 3, quantity: null, producedQty: 0, scrapQty: 0 })).toBe(3));
});

describe("unscheduled hours of a piece-counted job", () => {
  const wo = { durationHours: 26.4, quantity: 3000, producedQty: 0, scrapQty: 0 };
  const part = (h: number, quantity: number) => ({ startTime: new Date(0), endTime: new Date(h * 3600_000), quantity });
  it("is done when the parts cover every piece, even if a faster machine needs fewer hours", () =>
    expect(hoursLeftFor(wo, [part(10, 1300), part(10, 1140)], { quantity: 560, minutes: 270 })).toBe(0));
  it("otherwise counts the hours still missing", () => expect(hoursLeftFor(wo, [part(10, 1000)])).toBeCloseTo(16.4, 1));
});
