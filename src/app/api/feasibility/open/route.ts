import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-guard";
import { forecastOpenOrders } from "@/lib/feasibility";

/** Açık iş emirlerinin mevcut yükle tahmini bitişi ve kararı. */
export async function GET() {
  const r = await requireUser(["PLANNER", "MANAGER", "ADMIN"]); if (r.response) return r.response;
  return NextResponse.json(await forecastOpenOrders());
}
