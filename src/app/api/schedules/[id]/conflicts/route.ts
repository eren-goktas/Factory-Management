import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { getScheduleConflicts } from "@/lib/schedule";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(); if (r.response) return r.response;
  return NextResponse.json(await getScheduleConflicts(params.id));
}
