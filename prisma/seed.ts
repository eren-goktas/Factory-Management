import { PrismaClient, type User, type Machine, type WorkOrder } from "@prisma/client";
import bcrypt from "bcryptjs";
import { runAutoPlan } from "../src/lib/auto-plan-service";

const prisma = new PrismaClient();
const HOUR = 3600_000;
const DAY = 24 * HOUR;

// Rol bazlı demo şifreleri (README'deki giriş bilgileriyle aynı)
const PW: Record<string, string> = {
  ADMIN: "admin123", PLANNER: "planner123", MANAGER: "manager123", SUPERVISOR: "supervisor123", MAINTENANCE: "maintenance123", WORKER: "worker123",
};

type StepDef = [title: string, minutes: number, details?: string];
interface TaskTpl { title: string; skills: string; hours: number; equipment: string[]; steps: StepDef[] }

const MAINTENANCE: TaskTpl[] = [
  { title: "Hydraulic system pressure test", skills: "HYDRAULIC,MECHANICAL", hours: 4,
    equipment: ["Digital pressure gauge (0-400 bar)", "Hydraulic test kit", "Oil sample bottle", "Torque wrench", "Seal kit"],
    steps: [["Stop the machine, apply LOTO (lockout-tagout)", 15, "Switch off the main isolator, fit lock and tag"], ["Release system pressure", 20, "Confirm on the gauge that accumulator pressure is zero"], ["Connect the gauge to the test point", 15], ["Hold at working pressure for 10 min", 30, "Pressure drop must not exceed 5 bar"], ["Check hoses, fittings and cylinders for leaks", 40], ["Check oil level and colour, take a sample", 20], ["Fill in the test report, restart the machine", 20]] },
  { title: "Bearing lubrication and check", skills: "MECHANICAL", hours: 3,
    equipment: ["Grease gun", "Lithium grease (NLGI 2)", "Vibration meter", "Infrared thermometer", "Cleaning cloth"],
    steps: [["Stop the machine and apply LOTO", 10], ["Clean the grease nipples", 15], ["Grease each bearing per the maker's table", 40, "Too much grease damages the seals"], ["Measure bearing temperatures (<70°C)", 20], ["Measure and record vibration", 30, "Compare with ISO 10816 limits"], ["Report abnormal noise/vibration, restart the machine", 15]] },
  { title: "PLC software update", skills: "PLC,ELECTRICAL", hours: 4,
    equipment: ["Programming laptop", "PLC programming cable", "Backup USB stick", "Current software package"],
    steps: [["Back up the current PLC program", 20], ["Confirm the update time with production", 10], ["Load the new software to the PLC", 40], ["Run I/O tests", 45, "Always test e-stop and door safety circuits"], ["Do a dry run", 30], ["Record the version in the maintenance log", 15]] },
  { title: "Coolant system maintenance", skills: "MECHANICAL", hours: 3,
    equipment: ["Refractometer", "Coolant concentrate", "Filter cartridge", "Fluid transfer pump", "Protective gloves"],
    steps: [["Stop the machine, switch off the coolant pump", 10], ["Measure coolant concentration with the refractometer", 15, "Target: 5-8%"], ["Skim oil and chips from the tank", 30], ["Replace the filter cartridge", 20], ["Top up coolant at the right ratio", 20], ["Check nozzles, run the pump and confirm flow", 20]] },
  { title: "Electrical panel check", skills: "ELECTRICAL", hours: 3,
    equipment: ["Multimeter", "Thermal camera", "Insulated screwdriver set", "Clamp meter", "Compressed air"],
    steps: [["Scan with the thermal camera before opening the panel", 20, "Note any hot spot >60°C"], ["Isolate power and apply LOTO", 10], ["Check terminal tightness", 40], ["Blow dust out of the panel", 20], ["Check contactor and relay contacts", 25], ["Power up, measure phase currents with the clamp meter", 20]] },
  { title: "Slideway and ball screw check", skills: "MECHANICAL,CNC", hours: 4,
    equipment: ["Dial indicator", "Slideway oil", "Laser calibration unit", "Cleaning solvent"],
    steps: [["Home all axes", 10], ["Check way wipers and bellows", 30], ["Measure backlash", 45, "≤0.01 mm on X/Y/Z"], ["Check the auto-lube unit", 20], ["Enter compensation parameters if needed", 30], ["Machine a test part, verify dimensions", 45]] },
  { title: "Pneumatic line and FRL unit maintenance", skills: "PNEUMATIC,MECHANICAL", hours: 2,
    equipment: ["FRL filter element", "Pneumatic oil", "Leak detection spray", "Pressure gauge"],
    steps: [["Shut off air supply, vent the line", 10], ["Replace the FRL filter, drain water", 20], ["Fill the lubricator bowl", 10], ["Check joints with leak spray", 30], ["Set working pressure to 6 bar", 10]] },
  { title: "Welding torch and wire feeder maintenance", skills: "WELDING,MECHANICAL", hours: 3,
    equipment: ["Spare contact tip set", "Gas nozzle", "Wire feed roll", "Gas flow meter"],
    steps: [["Switch off the welder, close the gas valve", 10], ["Replace torch contact tip and nozzle", 20], ["Clean feed rolls, check wear", 25], ["Measure gas flow (12-15 L/min)", 15], ["Do a test weld, check bead quality", 30], ["Fill in the maintenance log", 10]] },
];

// Gaz bağlantı parçaları: küçük, hassas pirinç parçalar. Ürünler makine tipine göre seçilir.
const PROD_STEPS: StepDef[] = [["Review the work order and drawing", 30], ["Prepare raw material, check dimensions", 60], ["Mount tools/die, set the zero point", 60], ["Machine the first part, get quality approval", 90, "Send the first-article report to quality"], ["Run series production", 900, "Measure every 50 parts"], ["Deburr and final inspection", 180], ["Pack the parts, book into stock", 60]];
const PROD_EQUIPMENT = ["Caliper and micrometer", "Cutting tool set", "Work-holding fixture", "PPE", "Quality control form"];

const BREAKDOWNS = [
  { machine: "PRESS-01", text: "Oil leak from the hydraulic unit, pressure dropped to 120 bar", skills: "HYDRAULIC,MECHANICAL" },
  { machine: "CNC-02", text: "Spindle overheating alarm (ALM 2041), machining stopped", skills: "MECHANICAL,ELECTRICAL,CNC" },
  { machine: "LATHE-01", text: "Collet clamping pneumatics not working", skills: "PNEUMATIC,MECHANICAL" },
  { machine: "LATHE-02", text: "Bar feeder fault, material not advancing", skills: "MECHANICAL,ELECTRICAL" },
];
const BREAKDOWN_STEPS: StepDef[] = [["Stop the machine safely, apply LOTO", 15], ["Record symptoms and error codes", 15], ["Find the root cause (visual + measurement)", 45], ["Repair or replace the faulty part", 120], ["Do a trial run", 30], ["Fill in the maintenance form, hand back to production", 15]];

// Parça kartları ve rotaları. Zorluk arttıkça çevrim ve usta ayar süresi uzar
// (basit parça ~30 sn / 30 dk ayar, karmaşık parça ~2–3 dk / 90–120 dk ayar).
type OpDef = [name: string, category: string, cycleSeconds: number, setupMinutes: number];
const PARTS: { code: string; name: string; material: string; barDiameter: number | null; complexity: string; ops: OpDef[] }[] = [
  { code: "P-101", name: "Burner nozzle M6", material: "CuZn39Pb3 brass", barDiameter: 8, complexity: "SIMPLE", ops: [["Swiss-type turning", "LATHE", 28, 30]] },
  { code: "P-102", name: "Gas hose tail Ø10", material: "CuZn39Pb3 brass", barDiameter: 12, complexity: "SIMPLE", ops: [["Turning and knurling", "LATHE", 32, 30]] },
  { code: "P-103", name: "Brass nipple 1/2\"", material: "CuZn39Pb3 brass", barDiameter: 22, complexity: "SIMPLE", ops: [["Turning and threading", "LATHE", 35, 35]] },
  { code: "P-201", name: "Union nut G1/2", material: "CuZn39Pb3 hex bar", barDiameter: 27, complexity: "MEDIUM", ops: [["Turning, internal thread", "LATHE", 55, 60]] },
  { code: "P-202", name: "Compression fitting body 15 mm", material: "CuZn39Pb3 brass", barDiameter: 24, complexity: "MEDIUM", ops: [["Turning, threads both ends", "LATHE", 75, 60]] },
  { code: "P-203", name: "Brass tee 1/2\"", material: "CW617N forging", barDiameter: null, complexity: "MEDIUM", ops: [["3-way drilling and threading (5-axis)", "CNC", 90, 60]] },
  { code: "P-301", name: "Gas valve body DN15", material: "CW617N brass", barDiameter: 40, complexity: "COMPLEX", ops: [["Rough turning", "LATHE", 120, 90], ["Ball seat and side holes (5-axis)", "CNC", 150, 120]] },
  { code: "P-302", name: "Main shut-off valve body DN20", material: "CW617N brass", barDiameter: 50, complexity: "COMPLEX", ops: [["Rough turning", "LATHE", 140, 100], ["Body milling (5-axis)", "CNC", 165, 120]] },
  { code: "P-303", name: "Pressure regulator body", material: "CW617N brass", barDiameter: 45, complexity: "COMPLEX", ops: [["Rough turning", "LATHE", 130, 90], ["Diaphragm seat and channels (5-axis)", "CNC", 140, 110]] },
  { code: "P-401", name: "Mounting bracket (sheet)", material: "DC01 sheet 2 mm", barDiameter: null, complexity: "SIMPLE", ops: [["Blanking and bending", "PRESS", 12, 40]] },
  { code: "P-402", name: "Meter connection clamp", material: "DX51D galvanized sheet", barDiameter: null, complexity: "SIMPLE", ops: [["Blanking", "PRESS", 9, 30]] },
];

// Hammadde stoğu ve parça başı tüketim (çubuk: metre, sac: adet). BAR-CW617N-40 bilerek az: yapılabilirlik kontrolünde uyarı gösterir.
const STOCKS = [
  { code: "BAR-CUZN-8", material: "CuZn39Pb3 brass bar", barDiameter: 8, unit: "m", quantity: 300, minQuantity: 50 },
  { code: "BAR-CUZN-12", material: "CuZn39Pb3 brass bar", barDiameter: 12, unit: "m", quantity: 220, minQuantity: 40 },
  { code: "BAR-CUZN-22", material: "CuZn39Pb3 brass bar", barDiameter: 22, unit: "m", quantity: 160, minQuantity: 40 },
  { code: "HEX-CUZN-27", material: "CuZn39Pb3 hex bar", barDiameter: 27, unit: "m", quantity: 90, minQuantity: 30 },
  { code: "BAR-CUZN-24", material: "CuZn39Pb3 brass bar", barDiameter: 24, unit: "m", quantity: 120, minQuantity: 30 },
  { code: "FORG-CW617N-T", material: "CW617N tee forging", barDiameter: null, unit: "pcs", quantity: 1500, minQuantity: 300 },
  { code: "BAR-CW617N-40", material: "CW617N brass bar", barDiameter: 40, unit: "m", quantity: 15, minQuantity: 30 },
  { code: "BAR-CW617N-50", material: "CW617N brass bar", barDiameter: 50, unit: "m", quantity: 60, minQuantity: 20 },
  { code: "BAR-CW617N-45", material: "CW617N brass bar", barDiameter: 45, unit: "m", quantity: 45, minQuantity: 20 },
  { code: "SHEET-DC01-2", material: "DC01 sheet 2 mm (1000×2000)", barDiameter: null, unit: "sheet", quantity: 260, minQuantity: 40 },
  { code: "SHEET-DX51D-1", material: "DX51D galvanized sheet 1 mm", barDiameter: null, unit: "sheet", quantity: 180, minQuantity: 30 },
];
const PART_STOCK: Record<string, [stock: string, perPiece: number]> = {
  "P-101": ["BAR-CUZN-8", 0.025], "P-102": ["BAR-CUZN-12", 0.04], "P-103": ["BAR-CUZN-22", 0.045], "P-201": ["HEX-CUZN-27", 0.03],
  "P-202": ["BAR-CUZN-24", 0.05], "P-203": ["FORG-CW617N-T", 1], "P-301": ["BAR-CW617N-40", 0.07], "P-302": ["BAR-CW617N-50", 0.085],
  "P-303": ["BAR-CW617N-45", 0.075], "P-401": ["SHEET-DC01-2", 0.02], "P-402": ["SHEET-DX51D-1", 0.01],
};

// Müşteri siparişleri: haftanın kapasitesini dolduracak kadar (fazlası ertesi haftaya sarkar)
const ORDERS: [orderNo: string, part: string, qty: number, priority: string, dueDay: number][] = [
  ["SP-2401", "P-301", 400, "HIGH", 4], ["SP-2402", "P-302", 200, "MEDIUM", 8], ["SP-2403", "P-303", 280, "URGENT", 3],
  ["SP-2404", "P-101", 5000, "MEDIUM", 4], ["SP-2405", "P-102", 2500, "LOW", 7], ["SP-2406", "P-103", 3000, "MEDIUM", 4],
  ["SP-2407", "P-201", 2000, "HIGH", 2], ["SP-2408", "P-202", 1200, "MEDIUM", 7], ["SP-2409", "P-203", 800, "HIGH", 3],
  ["SP-2410", "P-203", 700, "LOW", 9], ["SP-2411", "P-401", 10000, "MEDIUM", 4], ["SP-2412", "P-402", 12000, "HIGH", 3],
  ["SP-2413", "P-401", 3000, "LOW", 8], ["SP-2414", "P-101", 3000, "LOW", 9], ["SP-2415", "P-203", 350, "MEDIUM", 9],
  ["SP-2416", "P-402", 4000, "LOW", 9], ["SP-2417", "P-203", 300, "LOW", 10],
];

async function main() {
  await prisma.notification.deleteMany();
  await prisma.approvalEvent.deleteMany();
  await prisma.taskStep.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.assignmentOperator.deleteMany();
  await prisma.crewDay.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.maintenancePeriod.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.workOrder.updateMany({ data: { predecessorId: null } });
  await prisma.workOrder.deleteMany();
  await prisma.part.deleteMany();
  await prisma.materialStock.deleteMany();
  await prisma.absence.deleteMany();
  await prisma.machine.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.user.deleteMany();

  // Mevki: USTA (ayar yapar, tüm makinelere bakar) > OPERATOR > CIRAK. Beceriler: makine tipleri + bakım becerileri.
  const userDefs = [
    { name: "System Admin", email: "admin@factory.com", role: "ADMIN", skills: "", position: "", lunchGroup: "A" },
    { name: "Ayşe Yılmaz", email: "planner@factory.com", role: "PLANNER", skills: "", position: "", lunchGroup: "A" },
    { name: "Burak Demir", email: "planner2@factory.com", role: "PLANNER", skills: "", position: "", lunchGroup: "B" },
    { name: "Mehmet Kaya", email: "manager@factory.com", role: "MANAGER", skills: "", position: "", lunchGroup: "A" },
    { name: "Fatma Çelik", email: "supervisor@factory.com", role: "SUPERVISOR", skills: "MECHANICAL,HYDRAULIC,OPERATOR", position: "", lunchGroup: "A" },
    { name: "Kemal Aydın", email: "supervisor2@factory.com", role: "SUPERVISOR", skills: "ELECTRICAL,PLC", position: "", lunchGroup: "B" },
    { name: "Bora Şahin", email: "maintenance@factory.com", role: "MAINTENANCE", skills: "", position: "", lunchGroup: "A" },
    { name: "Hasan Koç", email: "hasan@factory.com", role: "WORKER", skills: "LATHE,CNC,PRESS,HYDRAULIC,MECHANICAL,PNEUMATIC", position: "USTA", lunchGroup: "A" },
    { name: "Cem Arslan", email: "cem@factory.com", role: "WORKER", skills: "LATHE,CNC,PRESS,MECHANICAL", position: "USTA", lunchGroup: "B" },
    { name: "Ali Yıldız", email: "worker@factory.com", role: "WORKER", skills: "CNC,MECHANICAL,OPERATOR", position: "OPERATOR", lunchGroup: "A" },
    { name: "Elif Öztürk", email: "elif@factory.com", role: "WORKER", skills: "CNC,OPERATOR", position: "OPERATOR", lunchGroup: "B" },
    { name: "Murat Kılıç", email: "murat@factory.com", role: "WORKER", skills: "CNC,LATHE,WELDING,MECHANICAL", position: "OPERATOR", lunchGroup: "A" },
    { name: "Deniz Aksoy", email: "deniz@factory.com", role: "WORKER", skills: "CNC,WELDING,OPERATOR", position: "OPERATOR", lunchGroup: "B" },
    { name: "Okan Polat", email: "okan@factory.com", role: "WORKER", skills: "LATHE,MECHANICAL,PNEUMATIC,HYDRAULIC", position: "OPERATOR", lunchGroup: "A" },
    { name: "Zeynep Erdoğan", email: "zeynep@factory.com", role: "WORKER", skills: "LATHE,ELECTRICAL,PLC", position: "OPERATOR", lunchGroup: "B" },
    { name: "Selin Doğan", email: "selin@factory.com", role: "WORKER", skills: "LATHE,PLC,ELECTRICAL,PNEUMATIC", position: "OPERATOR", lunchGroup: "A" },
    { name: "Yusuf Kurt", email: "yusuf@factory.com", role: "WORKER", skills: "LATHE", position: "OPERATOR", lunchGroup: "B" },
    { name: "Emre Özdemir", email: "emre@factory.com", role: "WORKER", skills: "PRESS,HYDRAULIC,OPERATOR", position: "OPERATOR", lunchGroup: "A" },
    { name: "Gül Aslan", email: "gul@factory.com", role: "WORKER", skills: "PRESS", position: "OPERATOR", lunchGroup: "B" },
    { name: "Kaan Çetin", email: "kaan@factory.com", role: "WORKER", skills: "PRESS,LATHE", position: "OPERATOR", lunchGroup: "A" },
    { name: "Nur Kara", email: "nur@factory.com", role: "WORKER", skills: "PRESS,CNC", position: "OPERATOR", lunchGroup: "B" },
    { name: "Can Güneş", email: "can@factory.com", role: "WORKER", skills: "LATHE,PRESS", position: "CIRAK", lunchGroup: "A" },
  ];
  const users: User[] = [];
  for (const u of userDefs) users.push(await prisma.user.create({ data: { ...u, password: await bcrypt.hash(PW[u.role], 10) } }));
  const byEmail = (e: string) => users.find((u) => u.email === e)!;
  const planner = byEmail("planner@factory.com"), manager = byEmail("manager@factory.com"), admin = byEmail("admin@factory.com");
  const techs = users.filter((u) => u.role === "WORKER" || u.role === "SUPERVISOR");

  // Makine parametreleri: gereken operatör, çubuk kapasitesi, verim/hedef, bakım aralığı ve süresi (makineye göre farklı)
  const machineDefs = [
    { name: "CNC-01", description: "Hermle C 42 U — 5-axis machining centre", category: "CNC", operatorsRequired: 2, efficiency: 0.92, maintenanceIntervalHours: 45, maintenanceMinutes: 90, hoursSinceMaintenance: 30 },
    { name: "CNC-02", description: "Hermle C 32 U — 5-axis machining centre", category: "CNC", efficiency: 0.9, maintenanceIntervalHours: 45, maintenanceMinutes: 75, hoursSinceMaintenance: 38 },
    { name: "LATHE-01", description: "Star ECAS-20 — Swiss-type lathe (Ø20 mm)", category: "LATHE", runsUnattended: true, maxBarDiameter: 20, efficiency: 0.93, maintenanceIntervalHours: 60, maintenanceMinutes: 60, hoursSinceMaintenance: 22 },
    { name: "LATHE-02", description: "Star ECAS-32T — Swiss-type lathe (Ø32 mm)", category: "LATHE", runsUnattended: true, maxBarDiameter: 32, efficiency: 0.8, maintenanceIntervalHours: 60, maintenanceMinutes: 60, hoursSinceMaintenance: 62 },
    { name: "LATHE-03", description: "Index ABC 65 — CNC production lathe", category: "LATHE", runsUnattended: true, maxBarDiameter: 65, efficiency: 0.88, maintenanceIntervalHours: 50, maintenanceMinutes: 90, hoursSinceMaintenance: 15 },
    { name: "LATHE-04", description: "Victor Vturn-NP20 — CNC lathe", category: "LATHE", maxBarDiameter: 52, efficiency: 0.86, maintenanceIntervalHours: 40, maintenanceMinutes: 45, hoursSinceMaintenance: 33 },
    { name: "PRESS-01", description: "250-ton hydraulic press", category: "PRESS", operatorsRequired: 2, efficiency: 0.9, maintenanceIntervalHours: 30, maintenanceMinutes: 60, hoursSinceMaintenance: 8 },
    { name: "PRESS-02", description: "Press brake", category: "PRESS", efficiency: 0.78, maintenanceIntervalHours: 30, maintenanceMinutes: 45, hoursSinceMaintenance: 47 },
  ];
  const machines: Machine[] = [];
  for (const m of machineDefs) machines.push(await prisma.machine.create({ data: m }));
  const machineByName = (n: string) => machines.find((m) => m.name === n)!;
  const MAINT_BY_CAT: Record<string, number[]> = { CNC: [0, 1, 2, 3, 4, 5], LATHE: [1, 3, 4, 5], PRESS: [0, 1, 4, 6], WELDING: [7, 4, 6], GRINDING: [1, 3, 4] };

  // Bu haftanın pazartesisi 00:00 (yerel saat)
  const now = new Date();
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const at = (day: number, hour: number) => { const d = new Date(monday); d.setDate(d.getDate() + day); d.setTime(d.getTime() + hour * HOUR); return d; };

  // Tek vardiya: hafta içi 08:00–19:00 (BR-03/BR-05), geçen haftadan itibaren 6 hafta
  await prisma.shift.createMany({
    data: Array.from({ length: 42 }, (_, i) => i - 7).filter((d) => ((d % 7) + 7) % 7 < 5)
      .map((day) => ({ name: "Day shift", startTime: at(day, 8), endTime: at(day, 19), isStaffed: true })),
  });

  // Devamsızlıklar: planlayıcı ekibi buna göre kurar
  await prisma.absence.createMany({ data: [
    { userId: byEmail("okan@factory.com").id, date: at(3, 0), reason: "Annual leave" },
    { userId: byEmail("elif@factory.com").id, date: at(4, 0), reason: "Sick leave" },
    { userId: byEmail("yusuf@factory.com").id, date: at(8, 0), reason: "Annual leave" },
    { userId: byEmail("cem@factory.com").id, date: at(9, 0), reason: "Training" },
  ] });

  const load = new Map<string, number>();
  const pickTech = (skills: string, offset: number) => {
    const req = skills.split(",");
    const scored = techs.map((t) => {
      const s = t.skills.split(",");
      const matched = req.filter((r) => s.includes(r)).length;
      return { t, score: Math.round((40 * matched) / req.length) + ((load.get(t.id) ?? 0) === 0 ? 10 : 0) - (load.get(t.id) ?? 0) * 2, matched };
    }).filter((x) => x.matched > 0).sort((a, b) => b.score - a.score);
    const pick = scored[offset % Math.min(3, scored.length)] ?? scored[0];
    load.set(pick.t.id, (load.get(pick.t.id) ?? 0) + 1);
    return pick;
  };

  // Onay akışı durumunu dağıt: çoğu aktif, bir kısmı AI önerisi / müdür onayı bekliyor, birkaçı reddedilmiş
  const flowFor = (i: number) => (i % 7 === 0 ? "AI_SUGGESTED" : i % 7 === 3 ? "MANAGER_PENDING" : i % 19 === 5 ? "REJECTED" : "ACTIVE");
  let seq = 0;

  async function createWO(opts: { code: string; title: string; description: string; type: string; priority: string; skills: string; equipment: string[]; steps: StepDef[]; machineId: string; start: Date; end: Date; flow: string }) {
    const pick = pickTech(opts.skills, seq++);
    const reason = `Skill match: ${opts.skills.split(",").filter((s) => pick.t.skills.split(",").includes(s)).join(", ")} · Available on these dates · Balanced workload`;
    const past = opts.end < now;
    const wo = await prisma.workOrder.create({
      data: {
        code: opts.code, title: opts.title, description: opts.description, type: opts.type, priority: opts.priority,
        durationHours: (opts.end.getTime() - opts.start.getTime()) / HOUR, requiredSkills: opts.skills,
        equipment: JSON.stringify(opts.equipment), plannedStart: opts.start, plannedEnd: opts.end, machineId: opts.machineId,
        approvalStatus: opts.flow, aiSuggestedWorkerId: pick.t.id, aiScore: pick.score,
        aiReason: JSON.stringify({ summary: reason, candidates: [{ userId: pick.t.id, name: pick.t.name, score: pick.score }] }),
        workerId: opts.flow === "ACTIVE" || opts.flow === "MANAGER_PENDING" ? pick.t.id : null,
        assignedAt: opts.flow === "ACTIVE" ? new Date(opts.start.getTime() - 2 * DAY) : null,
        status: opts.flow !== "ACTIVE" ? "PENDING" : past ? "COMPLETED" : opts.start < now ? "IN_PROGRESS" : "SCHEDULED",
        completedAt: opts.flow === "ACTIVE" && past ? opts.end : null,
        steps: { create: opts.steps.map(([title, durationMinutes, details], i) => ({
          order: i + 1, title, durationMinutes, details: details ?? null,
          isDone: opts.flow === "ACTIVE" && (past || (opts.start < now && i < 2)),
          doneAt: opts.flow === "ACTIVE" && (past || (opts.start < now && i < 2)) ? opts.start : null,
        })) },
      },
    });
    // AI → Planlamacı → Müdür olay geçmişi
    const ev = (fromStatus: string | null, toStatus: string, userId: string | null, note: string, h: number) =>
      prisma.approvalEvent.create({ data: { workOrderId: wo.id, fromStatus, toStatus, userId, note, createdAt: new Date(opts.start.getTime() - h * HOUR) } });
    await ev(null, "AI_SUGGESTED", null, `AI suggestion: ${pick.t.name} (score ${pick.score})`, 72);
    if (opts.flow === "REJECTED") await ev("AI_SUGGESTED", "REJECTED", planner.id, "Technician is in training that week, will be rescheduled", 60);
    if (opts.flow === "MANAGER_PENDING" || opts.flow === "ACTIVE") await ev("AI_SUGGESTED", "MANAGER_PENDING", planner.id, "Approved by planner", 60);
    if (opts.flow === "ACTIVE") await ev("MANAGER_PENDING", "ACTIVE", manager.id, "Approved by manager", 50);
    return wo;
  }

  // 1) Parça kartları ve sipariş iş emirleri (operasyon başına bir iş emri, rota sırasıyla bağlı)
  const stockIds = new Map<string, string>();
  for (const s of STOCKS) stockIds.set(s.code, (await prisma.materialStock.create({ data: s })).id);
  const parts = new Map<string, { id: string; name: string; ops: OpDef[] }>();
  for (const p of PARTS) {
    const [stockCode, perPiece] = PART_STOCK[p.code];
    const created = await prisma.part.create({ data: {
      code: p.code, name: p.name, material: p.material, barDiameter: p.barDiameter, complexity: p.complexity,
      stockId: stockIds.get(stockCode), materialPerPiece: perPiece,
      operations: { create: p.ops.map(([name, machineCategory, cycleSeconds, setupMinutes], i) => ({ seq: (i + 1) * 10, name, machineCategory, cycleSeconds, setupMinutes })) },
    } });
    parts.set(p.code, { id: created.id, name: p.name, ops: p.ops });
  }
  const orderWOs: WorkOrder[] = [];
  for (const [orderNo, partCode, qty, priority, dueDay] of ORDERS) {
    const part = parts.get(partCode)!;
    let predecessorId: string | null = null;
    for (const [i, [opName, category, cycleSeconds, setupMinutes]] of part.ops.entries()) {
      const opSeq = (i + 1) * 10;
      const wo: WorkOrder = await prisma.workOrder.create({ data: {
        code: `${orderNo}-${opSeq}`, title: `${part.name} — ${opName} (${qty} pcs)`, description: `${part.name}, order ${orderNo}, op ${opSeq}: ${opName}`,
        type: "PRODUCTION", priority, requiredSkills: category, machineCategory: category, quantity: qty, dueDate: at(dueDay, 19),
        durationHours: Math.round(((setupMinutes + (qty * cycleSeconds) / 60 / 0.9) / 60) * 10) / 10,
        partId: part.id, operationSeq: opSeq, orderNo, predecessorId, cycleSeconds, setupMinutes,
        equipment: JSON.stringify(PROD_EQUIPMENT), approvalStatus: "ACTIVE", status: "PENDING",
        steps: { create: PROD_STEPS.map(([title, durationMinutes, details], k) => ({ order: k + 1, title, durationMinutes, details: details ?? null })) },
      } });
      await prisma.approvalEvent.createMany({ data: [
        { workOrderId: wo.id, fromStatus: null, toStatus: "MANAGER_PENDING", userId: planner.id, note: `Order ${orderNo} opened by planner`, createdAt: at(-3, 10) },
        { workOrderId: wo.id, fromStatus: "MANAGER_PENDING", toStatus: "ACTIVE", userId: manager.id, note: "Approved by manager", createdAt: at(-3, 15) },
      ] });
      orderWOs.push(wo);
      predecessorId = wo.id;
    }
  }

  // 2) Bakım ekibinin büyük bakımları: vardiyanın son saatlerinde, 19:00'da biter (19:00'dan sonra çalışma yok)
  let bm = 0;
  for (const m of machines) {
    const pool = MAINT_BY_CAT[m.category];
    for (let week = 0; week < 2; week++) {
      for (let k = 0; k < 2; k++) {
        const tpl = MAINTENANCE[pool[(week * 2 + k + bm) % pool.length]];
        const day = week * 7 + (k === 0 ? 2 : 4); // Çarşamba ve Cuma
        const end = at(day, 19), start = new Date(end.getTime() - tpl.hours * HOUR);
        const wo = await createWO({
          code: `BKM-${String(++bm).padStart(3, "0")}`, title: tpl.title, description: `${m.name} — ${tpl.title} (periodic maintenance, ends at 19:00)`,
          type: "MAINTENANCE", priority: "HIGH", skills: tpl.skills, equipment: tpl.equipment, steps: tpl.steps,
          machineId: m.id, start, end, flow: flowFor(bm + 1),
        });
        await prisma.maintenancePeriod.create({ data: { machineId: m.id, startTime: start, endTime: end, description: tpl.title, type: "PLANNED", workOrderId: wo.id } });
      }
    }
  }

  // 3) Sürpriz arızalar (acil), geçmişte kalmış ve onarılmış olanlar + bekleyen iki bildirim
  for (const [i, b] of BREAKDOWNS.entries()) {
    const m = machineByName(b.machine);
    const start = at(-7 + i, 9), end = new Date(start.getTime() + 4 * HOUR);
    const wo = await createWO({
      code: `ARZ-${String(i + 1).padStart(3, "0")}`, title: `URGENT BREAKDOWN: ${m.name}`, description: b.text, type: "BREAKDOWN", priority: "URGENT",
      skills: b.skills, equipment: ["Lockout-tagout kit", "Multimeter", "Tool bag", "Spare parts kit"], steps: BREAKDOWN_STEPS,
      machineId: m.id, start, end, flow: i < 2 ? "AI_SUGGESTED" : "ACTIVE",
    });
    await prisma.maintenancePeriod.create({ data: { machineId: m.id, startTime: start, endTime: end, description: `Breakdown: ${b.text}`, type: "BREAKDOWN", workOrderId: wo.id } });
    if (i < 2) {
      for (const u of users.filter((x) => x.role === "PLANNER" || x.role === "MANAGER"))
        await prisma.notification.create({ data: { userId: u.id, role: u.role, title: `URGENT BREAKDOWN: ${m.name} — ${b.text}`, link: "/approvals" } });
    }
  }

  // Daha eski, yalnızca geçmişte kalan arızalar (MTBF/MTTR raporu için; iş emri yok)
  for (const [name, day, hours, text] of [["PRESS-01", -20, 3, "Hydraulic hose burst"], ["LATHE-02", -15, 2, "Bar feeder jam"], ["PRESS-01", -12, 5, "Die guide pin broken"]] as const) {
    const start = at(day, 10);
    await prisma.maintenancePeriod.create({ data: { machineId: machineByName(name).id, startTime: start, endTime: new Date(start.getTime() + hours * HOUR), description: `Breakdown: ${text}`, type: "BREAKDOWN" } });
  }

  // 4) Bu haftanın onaylı çizelgesi: otomatik planlayıcıyla pazartesi 08:00'den itibaren doldurulur
  const schedule = await prisma.schedule.create({ data: { weekStart: monday, status: "APPROVED", createdBy: planner.id, approvedBy: manager.id, approvedAt: at(0, 7), notes: "Weekly production schedule (auto-planned)" } });
  const plan = await runAutoPlan(schedule.id, { notBefore: at(0, 8), days: 5 });
  const planned = await prisma.assignment.findMany({ where: { scheduleId: schedule.id }, orderBy: { startTime: "asc" }, include: { operators: true } });
  for (const a of planned) {
    await prisma.assignment.update({ where: { id: a.id }, data: { isNew: false, lastApprovedStartTime: a.startTime, lastApprovedEndTime: a.endTime, lastApprovedMachineId: a.machineId } });
  }
  // Geçmişte kalan parçalar üretilmiş sayılır; iş emri durumu çizelgeye göre güncellenir
  for (const wo of orderWOs) {
    const mine = planned.filter((a) => a.workOrderId === wo.id);
    if (!mine.length) continue;
    const start = mine[0].startTime, end = mine[mine.length - 1].endTime;
    let produced = 0;
    for (const a of mine) {
      if (a.endTime <= now) produced += a.quantity ?? 0;
      else if (a.startTime < now) produced += Math.round((a.quantity ?? 0) * ((+now - +a.startTime) / (+a.endTime - +a.startTime)));
    }
    const done = end <= now;
    const quantity = wo.quantity ?? 0;
    const producedQty = done ? quantity : Math.min(produced, quantity);
    await prisma.workOrder.update({ where: { id: wo.id }, data: {
      plannedStart: start, plannedEnd: end, machineId: mine[0].machineId, workerId: mine[0].operators[0]?.userId ?? null,
      assignedAt: at(0, 7), status: done ? "COMPLETED" : start < now ? "IN_PROGRESS" : "SCHEDULED", completedAt: done ? end : null,
      producedQty, scrapQty: Math.floor(producedQty * 0.01),
    } });
    if (done) await prisma.taskStep.updateMany({ where: { workOrderId: wo.id }, data: { isDone: true, doneAt: end } });
  }

  // Ders belgelerindeki örnek veri (Factory_Scheduling_Example_Data.xlsx). Excel'deki 03–05 Kasım tarihleri
  // gelecek haftanın Salı–Perşembe günlerine taşınır. Paketleme makinesi olmadığından paketleme işleri tipsiz bırakılır.
  const XL_DAY: Record<string, number> = { "11-03": 8, "11-04": 9, "11-05": 10 };
  const XL_PRIORITY: Record<string, string> = { Low: "LOW", Normal: "MEDIUM", High: "HIGH", Urgent: "URGENT" };
  const XL_TYPE: Record<string, string | null> = { CNC: "CNC", Press: "PRESS", Packaging: null };
  const XL_ORDERS = [
    ["WO-1001", "Shaft A", 120, 120, "High", "11-03", "CNC"], ["WO-1002", "Bracket B", 200, 90, "Normal", "11-04", "Press"],
    ["WO-1003", "Shaft C", 80, 180, "Urgent", "11-03", "CNC"], ["WO-1004", "Box D", 300, 60, "Low", "11-05", "Packaging"],
    ["WO-1005", "Bracket E", 150, 150, "High", "11-04", "Press"], ["WO-1006", "Shaft F", 100, 90, "Normal", "11-05", "CNC"],
    ["WO-1007", "Box G", 240, 120, "Normal", "11-04", "Packaging"], ["WO-1008", "Bracket H", 75, 90, "Urgent", "11-03", "Press"],
  ] as const;
  const xl = new Map<string, WorkOrder>();
  for (const [code, product, qty, minutes, prio, due, type] of XL_ORDERS) {
    xl.set(code, await prisma.workOrder.create({ data: {
      code, description: product, quantity: qty, durationHours: minutes / 60, priority: XL_PRIORITY[prio], status: "PENDING",
      machineCategory: XL_TYPE[type], dueDate: at(XL_DAY[due], 23.99), type: "PRODUCTION",
    } }));
  }
  // MT-001: PRESS-02 (bizde PRESS-02) Salı 08:00–16:00; MT-002: CNC-02 Çarşamba 12:00–14:00
  await prisma.maintenancePeriod.createMany({ data: [
    { machineId: machineByName("PRESS-02").id, startTime: at(8, 8), endTime: at(8, 16), description: "MT-001 Hydraulic service", type: "PLANNED" },
    { machineId: machineByName("CNC-02").id, startTime: at(9, 12), endTime: at(9, 14), description: "MT-002 Tool inspection", type: "PLANNED" },
  ] });
  // Taslak DRAFT-01: Excel'deki geçerli atamalar + Conflict_Test_Cases (TC-01 çakışma, TC-02 bakım, TC-03 vardiya sınırı)
  const draft = await prisma.schedule.create({ data: { weekStart: at(7, 0), status: "DRAFT", createdBy: planner.id, notes: "DRAFT-01 — course sample data; cannot be submitted until TC-01/02/03 conflicts are resolved" } });
  const XL_ASSIGN: [string, string, number, number, number][] = [
    ["WO-1001", "CNC-01", 8, 8, 10],      // A-001
    ["WO-1003", "CNC-02", 8, 8, 11],      // A-002
    ["WO-1002", "PRESS-01", 8, 10, 11.5],  // A-003
    ["WO-1006", "CNC-01", 8, 9, 10.5],    // TC-01: A-001 ile CNC-01'de çakışır
    ["WO-1008", "PRESS-02", 8, 8, 9.5],    // TC-02: MT-001 bakımıyla çakışır
    ["WO-1005", "PRESS-01", 8, 17.5, 20],  // TC-03: vardiya bitişini (19:00) aşar
  ];
  // Her makineye sabit ekip: aynı makinedeki çakışma OVERLAP olarak görünür, operatör çakışması üretmez
  const floor = users.filter((u) => u.position === "OPERATOR");
  const used = new Set<string>();
  const crewFor = new Map<string, string[]>();
  for (const name of ["CNC-01", "CNC-02", "PRESS-01", "PRESS-02"]) {
    const m = machineByName(name);
    const ids = floor.filter((u) => !used.has(u.id) && u.skills.split(",").includes(m.category)).slice(0, m.operatorsRequired).map((u) => u.id);
    ids.forEach((id) => used.add(id));
    crewFor.set(m.id, ids);
  }
  for (const [code, machineName, day, s, e] of XL_ASSIGN) {
    const m = machineByName(machineName);
    await prisma.assignment.create({ data: {
      scheduleId: draft.id, workOrderId: xl.get(code)!.id, machineId: m.id, startTime: at(day, s), endTime: at(day, e), isNew: true,
      operators: { create: crewFor.get(m.id)!.map((userId) => ({ userId })) },
    } });
  }

  await prisma.auditLog.create({ data: { userId: admin.id, action: "SEED", entityType: "System", details: "Extended demo data loaded" } });
  console.log(`Seed done: ${users.length} users, ${machines.length} machines, ${PARTS.length} parts, ${await prisma.workOrder.count()} work orders, ${planned.length} assignments.`);
  for (const w of plan.warnings) console.log(`  [${w.type}] ${w.message}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
