import { HOUR_MS } from "@/lib/date-format";

/**
 * Splitting a long work order into parts: the planner places as many hours as wanted, the rest stays in
 * "Unscheduled Work Orders" and can go to another machine, another crew or another day.
 */
type Placed = { startTime: Date | string; endTime: Date | string; quantity?: number | null };

/** Total time already placed in the schedule for this work order (ms). */
export const placedMs = (parts: Placed[]) => parts.reduce((n, a) => n + (+new Date(a.endTime) - +new Date(a.startTime)), 0);

/** Hours still to place, rounded to 0.1 h; 0 when the job is fully scheduled. */
export function hoursLeft(durationHours: number, parts: Placed[]): number {
  const left = (durationHours * HOUR_MS - placedMs(parts)) / HOUR_MS;
  return left < 0.05 ? 0 : Math.round(left * 10) / 10;
}

/**
 * Pieces for a part that covers `partMs` of the `leftMs` still to place. The last part takes every remaining
 * piece, so the parts always add up to the order quantity.
 */
export function piecesForPart(piecesLeft: number, partMs: number, leftMs: number): number {
  if (piecesLeft <= 0) return 0;
  if (leftMs <= 0 || partMs >= leftMs - 60_000) return piecesLeft;
  return Math.min(piecesLeft, Math.max(1, Math.round((piecesLeft * partMs) / leftMs)));
}

/** Hours the job still needs: for piece-counted jobs only the pieces not produced yet count. */
export function neededHours(wo: { durationHours: number; quantity: number | null; producedQty: number; scrapQty: number }): number {
  if (!wo.quantity) return wo.durationHours;
  return (wo.durationHours * Math.max(0, wo.quantity - (wo.producedQty - wo.scrapQty))) / wo.quantity;
}
