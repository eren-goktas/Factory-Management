import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { parseWorkOrderCsv } from "@/lib/work-orders";
import { audit } from "@/lib/audit";

const MAX_BYTES = 512 * 1024;

/**
 * FR-02: CSV'den iş emri içe aktarma. Gövde: { csv: string, dryRun?: boolean }.
 * NFR-07: herhangi bir satırda hata varsa hiçbir kayıt yazılmaz; yazma tek transaction içindedir.
 */
export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (typeof b.csv !== "string" || !b.csv.trim()) return jsonError("CSV content is empty");
  if (b.csv.length > MAX_BYTES) return jsonError("File is too large (max 512 KB)");

  const { rows, errors, warnings } = parseWorkOrderCsv(b.csv);
  const existing = await prisma.workOrder.findMany({ where: { code: { in: rows.map((x) => x.code) } }, select: { code: true } });
  for (const e of existing) errors.push({ row: 0, field: "WorkOrderID", message: `Already exists: ${e.code}` });
  if (errors.length) return jsonError(`${errors.length} error(s) found; no records were added`, 400, { errors, warnings, validRows: rows.length });
  if (b.dryRun) return NextResponse.json({ ok: true, dryRun: true, count: rows.length, warnings });

  // Tek INSERT ifadesi: ya hepsi ya hiçbiri (NFR-07)
  await prisma.workOrder.createMany({ data: rows.map((data) => ({ ...data, priority: data.priority ?? "MEDIUM", status: "PENDING" })) });
  await audit(r.user.id, "WORK_ORDER_IMPORT", "WorkOrder", null, { count: rows.length });
  return NextResponse.json({ ok: true, count: rows.length, warnings }, { status: 201 });
}
