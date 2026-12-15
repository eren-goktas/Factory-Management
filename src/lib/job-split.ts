import { HOUR_MS } from "@/lib/date-format";

/**
 * Splitting a long work order into parts: the planner places as many hours as wanted, the rest stays in
 * "Unscheduled Work Orders" and can go to another machine, another crew or another day.
 */
type Placed = { startTime: Date | string; endTime: Date | string; quantity?: number | null };

/** Total time already placed in the schedule for this work order (ms). */
export const placedMs = (parts: Placed[]) => parts.reduce((n, a) => n + (+new Date(a.endTime) - +new Date(a.startTime)), 0);

/** Hours still to place, to the whole minute; 0 when the job is fully scheduled (less than 3 min left). */
export function hoursLeft(durationHours: number, parts: Placed[]): number {
  const minutes = Math.round((durationHours * HOUR_MS - placedMs(parts)) / 60_000);
  return minutes < 3 ? 0 : minutes / 60;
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

/**
 * Hours still to place for a work order in a schedule. Piece-counted jobs are done once the placed parts cover
 * every piece still needed: Auto-Plan times each part with the real machine efficiency, so hours alone can differ.
 */
export function hoursLeftFor(
  wo: { durationHours: number; quantity: number | null; producedQty: number; scrapQty: number },
  parts: Placed[],
  covered?: { quantity: number; minutes: number } | null,
): number {
  if (wo.quantity) {
    const piecesNeeded = wo.quantity - (wo.producedQty - wo.scrapQty) - (covered?.quantity ?? 0);
    if (parts.reduce((n, p) => n + (p.quantity ?? 0), 0) >= piecesNeeded) return 0;
  }
  return hoursLeft(neededHours(wo, covered), parts);
}

/**
 * Hours the job still needs: for piece-counted jobs only the pieces not produced yet count.
 * `covered` is what the active approved plan still does before this schedule's week (see approvedCoverage).
 */
export function neededHours(
  wo: { durationHours: number; quantity: number | null; producedQty: number; scrapQty: number },
  covered?: { quantity: number; minutes: number } | null,
): number {
  if (!wo.quantity) return Math.max(0, wo.durationHours - (covered?.minutes ?? 0) / 60);
  return (wo.durationHours * Math.max(0, wo.quantity - (wo.producedQty - wo.scrapQty) - (covered?.quantity ?? 0))) / wo.quantity;
}
