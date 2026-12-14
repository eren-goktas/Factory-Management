import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-guard";
import { capacityHeatmap } from "@/lib/feasibility";

/** Önümüzdeki 4 haftanın makine tipi başına kapasite / talep ısı haritası. */
export async function GET(req: Request) {
  const r = await requireUser(["PLANNER", "MANAGER", "ADMIN"]); if (r.response) return r.response;
  const weeks = Math.min(8, Math.max(1, Number(new URL(req.url).searchParams.get("weeks")) || 4));
  return NextResponse.json(await capacityHeatmap(weeks));
}
