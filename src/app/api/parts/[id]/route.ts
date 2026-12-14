import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { partInput, partOperationsData } from "@/lib/parts";
import { audit } from "@/lib/audit";

type P = { params: { id: string } };

/** Parça kartını ve rotasını günceller. Açık siparişler kendi çevrim/ayar değerlerini korur; değişiklik yeni siparişlere uygulanır. */
export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const parsed = partInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { operations, ...data } = parsed.data;
  const current = await prisma.part.findUnique({ where: { id: params.id } });
  if (!current) return jsonError("Part not found", 404);
  const clash = await prisma.part.findUnique({ where: { code: data.code } });
  if (clash && clash.id !== params.id) return jsonError("A part with this code already exists", 409);
  const part = await prisma.$transaction(async (tx) => {
    await tx.partOperation.deleteMany({ where: { partId: params.id } });
    return tx.part.update({ where: { id: params.id }, data: { ...data, operations: { create: partOperationsData(operations) } }, include: { operations: true } });
  });
  await audit(r.user.id, "PART_UPDATE", "Part", part.id, { code: part.code });
  return NextResponse.json(part);
}

/** Siparişi olan parça silinemez (iş emri geçmişi korunur). */
export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const part = await prisma.part.findUnique({ where: { id: params.id }, include: { _count: { select: { workOrders: true } } } });
  if (!part) return jsonError("Part not found", 404);
  if (part._count.workOrders) return jsonError(`${part.code} has ${part._count.workOrders} work order(s); it cannot be deleted`, 409);
  await prisma.part.delete({ where: { id: params.id } });
  await audit(r.user.id, "PART_DELETE", "Part", params.id, { code: part.code });
  return NextResponse.json({ ok: true });
}
