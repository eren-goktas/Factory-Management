/** Parça kartından sipariş iş emirleri: her rota adımı için bir iş emri, sırayla birbirine bağlı. */
import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import { COMPLEXITIES, MACHINE_CATEGORIES, PRIORITIES } from "@/lib/roles-and-statuses";

type Db = PrismaClient | Prisma.TransactionClient;

export const orderInput = z.object({
  orderNo: z.string().trim().max(30).optional(),
  quantity: z.coerce.number().int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(1_000_000),
  priority: z.enum(PRIORITIES, "Invalid priority").default("MEDIUM"),
  dueDate: z.coerce.date("Enter a valid due date"),
});
export type OrderInput = z.infer<typeof orderInput>;

/** Varsayılan makine veriminde (0,9) tahmini süre: ayar + adet × çevrim, tam dakikaya yuvarlanmış (saat). */
export const estimateHours = (quantity: number, cycleSeconds: number, setupMinutes: number) =>
  Math.round(setupMinutes + (quantity * cycleSeconds) / 60 / 0.9) / 60;

async function nextOrderNo(db: Db) {
  const last = await db.workOrder.findMany({ where: { orderNo: { startsWith: "SP-" } }, select: { orderNo: true } });
  const max = Math.max(2400, ...last.map((w) => Number(w.orderNo!.slice(3)) || 0));
  return `SP-${max + 1}`;
}

export async function createOrder(db: Db, partId: string, input: OrderInput) {
  const part = await db.part.findUnique({ where: { id: partId }, include: { operations: { orderBy: { seq: "asc" } } } });
  if (!part) return { error: "Part not found", status: 404 } as const;
  if (!part.operations.length) return { error: "Part has no routing defined", status: 400 } as const;
  const orderNo = input.orderNo || (await nextOrderNo(db));
  if (await db.workOrder.findFirst({ where: { orderNo } })) return { error: "This order number already exists", status: 409 } as const;
  const created = [];
  let predecessorId: string | null = null;
  for (const op of part.operations) {
    const wo: { id: string; code: string } = await db.workOrder.create({
      data: {
        code: `${orderNo}-${op.seq}`, title: `${part.name} — ${op.name} (${input.quantity} pcs)`,
        description: `${part.name}, order ${orderNo}, op ${op.seq}: ${op.name}`, type: "PRODUCTION", priority: input.priority,
        requiredSkills: op.machineCategory, machineCategory: op.machineCategory, quantity: input.quantity, dueDate: input.dueDate,
        durationHours: estimateHours(input.quantity, op.cycleSeconds, op.setupMinutes), partId: part.id, operationSeq: op.seq, orderNo,
        predecessorId, cycleSeconds: op.cycleSeconds, setupMinutes: op.setupMinutes, status: "PENDING", approvalStatus: "ACTIVE",
      },
      select: { id: true, code: true },
    });
    created.push(wo);
    predecessorId = wo.id;
  }
  return { orderNo, workOrders: created } as const;
}

/** Parça kartı ve rota girdisi (UC: parça ekle/düzenle). Operasyon sırası 10, 20, 30… olarak verilir. */
export const partInput = z.object({
  code: z.string().trim().min(1, "Part code is required").max(30),
  name: z.string().trim().min(1, "Part name is required").max(120),
  material: z.string().trim().min(1, "Material is required").max(80),
  barDiameter: z.union([z.coerce.number().positive("Bar diameter must be positive").max(200), z.literal(""), z.null()]).optional()
    .transform((v) => (v === "" || v == null ? null : v)),
  complexity: z.enum(COMPLEXITIES, "Invalid complexity").default("SIMPLE"),
  materialPerPiece: z.coerce.number().min(0, "Material per piece cannot be negative").default(0),
  stockId: z.string().optional().nullable().transform((v) => v || null),
  operations: z.array(z.object({
    name: z.string().trim().min(1, "Operation name is required").max(80),
    machineCategory: z.enum(MACHINE_CATEGORIES, "Invalid machine type"),
    cycleSeconds: z.coerce.number().int("Cycle time must be whole seconds").min(1, "Cycle time must be at least 1 s").max(36_000),
    setupMinutes: z.coerce.number().int("Setup must be whole minutes").min(0).max(1_440),
  })).min(1, "Add at least one operation to the routing").max(10),
});
export type PartInput = z.infer<typeof partInput>;

/** Zorluk derecesine göre önerilen çevrim (sn) ve ayar (dk) süreleri: zor parça daha uzun sürer. */
export const COMPLEXITY_DEFAULTS: Record<(typeof COMPLEXITIES)[number], { cycleSeconds: number; setupMinutes: number }> = {
  SIMPLE: { cycleSeconds: 30, setupMinutes: 30 }, MEDIUM: { cycleSeconds: 65, setupMinutes: 60 }, COMPLEX: { cycleSeconds: 140, setupMinutes: 110 },
};

export const partOperationsData = (ops: PartInput["operations"]) => ops.map((o, i) => ({ seq: (i + 1) * 10, ...o }));

/** Hammadde stok kalemi girdisi. */
export const stockInput = z.object({
  code: z.string().trim().min(1, "Stock code is required").max(30),
  material: z.string().trim().min(1, "Material is required").max(80),
  barDiameter: z.union([z.coerce.number().positive().max(200), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  unit: z.enum(["m", "kg", "sheet", "pcs"], "Invalid unit").default("m"),
  quantity: z.coerce.number().min(0, "Quantity cannot be negative"),
  minQuantity: z.coerce.number().min(0).default(0),
});
