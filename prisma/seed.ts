import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const HOUR = 3600_000;

async function main() {
  await prisma.auditLog.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.maintenancePeriod.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.machine.deleteMany();
  await prisma.user.deleteMany();

  const users = [
    { name: "Sistem Yöneticisi", email: "admin@factory.com", password: "admin123", role: "ADMIN" },
    { name: "Ayşe Planlamacı", email: "planner@factory.com", password: "planner123", role: "PLANNER" },
    { name: "Mehmet Müdür", email: "manager@factory.com", password: "manager123", role: "MANAGER" },
    { name: "Fatma Şef", email: "supervisor@factory.com", password: "supervisor123", role: "SUPERVISOR" },
    { name: "Ali Operatör", email: "worker@factory.com", password: "worker123", role: "WORKER" },
  ];
  const created: Record<string, { id: string }> = {};
  for (const u of users) {
    created[u.role] = await prisma.user.create({
      data: { ...u, password: await bcrypt.hash(u.password, 10) },
    });
  }

  const cnc1 = await prisma.machine.create({ data: { name: "CNC-001", description: "5 eksenli CNC freze" } });
  const cnc2 = await prisma.machine.create({ data: { name: "CNC-002", description: "3 eksenli CNC freze" } });
  await prisma.machine.create({ data: { name: "Lathe-001", description: "CNC torna tezgahı" } });

  const wos = [
    { code: "WO-001", description: "Şaft işleme (200 adet)", durationHours: 4, priority: "HIGH" },
    { code: "WO-002", description: "Flanş delme", durationHours: 3, priority: "MEDIUM" },
    { code: "WO-003", description: "Dişli kutusu gövdesi frezeleme", durationHours: 6, priority: "HIGH" },
    { code: "WO-004", description: "Rulman yatağı tornalama", durationHours: 2, priority: "LOW" },
    { code: "WO-005", description: "Pim kesme ve çapak alma", durationHours: 5, priority: "MEDIUM" },
  ];
  const workOrders = [];
  for (const wo of wos) {
    workOrders.push(
      await prisma.workOrder.create({
        data: { ...wo, workerId: ["WO-001", "WO-002"].includes(wo.code) ? created.WORKER.id : null },
      }),
    );
  }

  const now = new Date();
  const maintStart = new Date(Math.ceil((now.getTime() + 48 * HOUR) / HOUR) * HOUR);
  await prisma.maintenancePeriod.create({
    data: {
      machineId: cnc1.id,
      startTime: maintStart,
      endTime: new Date(maintStart.getTime() + 8 * HOUR),
      description: "Periyodik bakım (iş mili yağlama ve kalibrasyon)",
    },
  });

  // Taslak çizelge: bugünün başlangıcından itibaren 7 gün
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  const dayStart = (offsetDays: number, hour: number) =>
    new Date(weekStart.getTime() + offsetDays * 24 * HOUR + hour * HOUR);

  const schedule = await prisma.schedule.create({
    data: { weekStart, status: "DRAFT", createdBy: created.PLANNER.id, notes: "İlk taslak çizelge" },
  });
  const a1Start = dayStart(1, 8);
  const a2Start = dayStart(1, 9);
  await prisma.assignment.create({
    data: {
      scheduleId: schedule.id, workOrderId: workOrders[0].id, machineId: cnc1.id,
      startTime: a1Start, endTime: new Date(a1Start.getTime() + 4 * HOUR), isNew: true,
    },
  });
  await prisma.assignment.create({
    data: {
      scheduleId: schedule.id, workOrderId: workOrders[1].id, machineId: cnc2.id,
      startTime: a2Start, endTime: new Date(a2Start.getTime() + 3 * HOUR), isNew: true,
    },
  });
  await prisma.workOrder.updateMany({
    where: { id: { in: [workOrders[0].id, workOrders[1].id] } },
    data: { status: "SCHEDULED" },
  });

  await prisma.auditLog.create({
    data: { userId: created.ADMIN.id, action: "SEED", entityType: "System", details: "Başlangıç verisi yüklendi" },
  });
  console.log("Seed tamamlandı.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
