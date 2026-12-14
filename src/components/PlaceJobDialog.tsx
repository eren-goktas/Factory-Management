"use client";
import { useState } from "react";
import { atMinute, dayStart, MINUTE_MS, WORKDAY_END_MIN } from "@/lib/shift-calendar";
import { formatTime } from "@/lib/date-format";
import { POSITION_LABELS, type Position } from "@/lib/roles-and-statuses";

export interface PlaceRequest { workOrderId: string; machineId: string; code: string; machineName: string; start: number; hoursLeft: number; totalHours: number }
export interface StaffOption { id: string; name: string; position: string }

/** Hours from `start` until the end of the shift (19:00), in 0.25 h steps. */
export const hoursUntilShiftEnd = (start: number) =>
  Math.max(0, Math.floor(((atMinute(dayStart(start), WORKDAY_END_MIN) - start) / (60 * MINUTE_MS)) * 4) / 4);

/**
 * Asks how many hours of a work order to place at the drop point, and who works on it. The rest stays in
 * "Unscheduled Work Orders" so it can go to another machine, another person or another day.
 */
export default function PlaceJobDialog({ req, staff, busy, onPlace, onCancel }: {
  req: PlaceRequest; staff: StaffOption[]; busy: boolean;
  onPlace: (hours: number, operatorIds: string[]) => void; onCancel: () => void;
}) {
  const untilEnd = hoursUntilShiftEnd(req.start);
  const max = Math.min(req.hoursLeft, untilEnd);
  const [hours, setHours] = useState(String(max));
  const [operator, setOperator] = useState("");
  const h = Number(hours);
  const valid = h > 0 && h <= max + 1e-9;
  const end = req.start + (valid ? h : 0) * 60 * MINUTE_MS;
  const rest = Math.round((req.hoursLeft - (valid ? h : 0)) * 10) / 10;

  return (
    <div role="dialog" aria-label="Place work order" className="rounded border border-blue-400 bg-blue-50 p-3 text-sm">
      <p className="font-semibold">Place {req.code} on {req.machineName} at {formatTime(new Date(req.start))}</p>
      <p className="text-xs text-slate-600">
        {req.hoursLeft} h left to schedule{req.hoursLeft < req.totalHours && <> (of {req.totalHours} h)</>} · {untilEnd} h until the shift ends at 19:00
      </p>
      {max <= 0 ? <p className="mt-2 text-red-700">The shift is over at this time. Drop the card earlier in the day.</p> : (
        <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (valid) onPlace(h, operator ? [operator] : []); }}>
          <label className="text-xs">Hours to place now
            <input type="number" step="0.25" min="0.25" max={max} value={hours} onChange={(e) => setHours(e.target.value)} autoFocus
              className="ml-2 w-20 rounded border px-2 py-1" />
          </label>
          <label className="text-xs">Operator
            <select value={operator} onChange={(e) => setOperator(e.target.value)} className="ml-2 rounded border px-2 py-1">
              <option value="">Automatic (machine crew of the day)</option>
              {staff.map((p) => <option key={p.id} value={p.id}>{p.name} · {POSITION_LABELS[p.position as Position] ?? p.position}</option>)}
            </select>
          </label>
          <button disabled={busy || !valid} className="rounded bg-blue-600 px-3 py-1.5 text-white disabled:opacity-40">Place</button>
          <button type="button" onClick={onCancel} className="rounded border bg-white px-3 py-1.5">Cancel</button>
          <span className="basis-full text-xs text-slate-600">
            {valid ? <>Ends at {formatTime(new Date(end))}. {rest > 0 ? <><b>{rest} h</b> stays in “Unscheduled Work Orders” for another machine, person or day.</> : "The whole job is placed."}</>
              : <span className="text-red-700">Enter between 0.25 and {max} h.</span>}
          </span>
        </form>
      )}
    </div>
  );
}
