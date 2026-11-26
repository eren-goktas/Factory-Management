import { PrismaClient, type User, type Machine, type WorkOrder } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const HOUR = 3600_000;
const DAY = 24 * HOUR;

// Rol bazlı demo şifreleri (README'deki giriş bilgileriyle aynı)
const PW: Record<string, string> = {
  ADMIN: "admin123", PLANNER: "planner123", MANAGER: "manager123", SUPERVISOR: "supervisor123", WORKER: "worker123",
};

type StepDef = [title: string, minutes: number, details?: string];
interface TaskTpl { title: string; skills: string; hours: number; equipment: string[]; steps: StepDef[] }

const MAINTENANCE: TaskTpl[] = [
  { title: "Hidrolik sistem basınç testi", skills: "HIDROLIK,MEKANIK", hours: 4,
    equipment: ["Dijital manometre (0-400 bar)", "Hidrolik test kiti", "Yağ numune şişesi", "Tork anahtarı", "Sızdırmazlık contası seti"],
    steps: [["Makineyi durdur, LOTO (kilitle-etiketle) uygula", 15, "Ana şalteri kapat, kilit ve etiket tak"], ["Sistem basıncını tahliye et", 20, "Akümülatör basıncının sıfırlandığını manometreden doğrula"], ["Manometreyi test noktasına bağla", 15], ["Çalışma basıncında 10 dk tutma testi yap", 30, "Basınç düşüşü 5 bar'ı geçmemeli"], ["Hortum, rakor ve silindirlerde kaçak kontrolü yap", 40], ["Yağ seviyesi ve rengini kontrol et, numune al", 20], ["Test raporunu doldur, makineyi devreye al", 20]] },
  { title: "Rulman yağlama ve kontrol", skills: "MEKANIK", hours: 3,
    equipment: ["Gres tabancası", "Lityum bazlı gres (NLGI 2)", "Titreşim ölçer", "Kızılötesi termometre", "Temizlik bezi"],
    steps: [["Makineyi durdur ve LOTO uygula", 10], ["Gresörlükleri temizle", 15], ["Her rulmana üretici tablosuna göre gres bas", 40, "Fazla gres sızdırmazlık elemanına zarar verir"], ["Rulman sıcaklıklarını ölç (<70°C)", 20], ["Titreşim ölçümü yap ve kaydet", 30, "ISO 10816 sınır değerleriyle karşılaştır"], ["Anormal ses/titreşim varsa raporla, makineyi devreye al", 15]] },
  { title: "PLC yazılım güncellemesi", skills: "PLC,ELEKTRIK", hours: 4,
    equipment: ["Programlama dizüstü bilgisayarı", "PLC programlama kablosu", "Yedekleme USB belleği", "Güncel yazılım paketi"],
    steps: [["Mevcut PLC programının yedeğini al", 20], ["Üretimle güncelleme zamanını teyit et", 10], ["Yeni yazılımı PLC'ye yükle", 40], ["Giriş/çıkış (I/O) testlerini yap", 45, "Acil stop ve kapı emniyet devrelerini mutlaka test et"], ["Kuru çalıştırma (boşta) testi yap", 30], ["Versiyon bilgisini bakım kaydına işle", 15]] },
  { title: "Soğutma sistemi bakımı", skills: "MEKANIK", hours: 3,
    equipment: ["Refraktometre", "Bor yağı konsantresi", "Filtre kartuşu", "Sıvı transfer pompası", "Koruyucu eldiven"],
    steps: [["Makineyi durdur, soğutma pompasını kapat", 10], ["Soğutma sıvısı konsantrasyonunu refraktometre ile ölç", 15, "Hedef: %5-8"], ["Tank yüzeyindeki yağ ve talaşı temizle", 30], ["Filtre kartuşunu değiştir", 20], ["Eksik sıvıyı uygun oranda tamamla", 20], ["Nozulları kontrol et, pompayı çalıştırıp akışı doğrula", 20]] },
  { title: "Elektrik panel kontrolü", skills: "ELEKTRIK", hours: 3,
    equipment: ["Multimetre", "Termal kamera", "İzole tornavida seti", "Pens ampermetre", "Basınçlı hava"],
    steps: [["Panel kapağını açmadan termal kamera ile tara", 20, "Sıcak nokta >60°C ise not al"], ["Enerjiyi kes ve LOTO uygula", 10], ["Klemens bağlantılarının sıkılığını kontrol et", 40], ["Panel içi tozu basınçlı hava ile temizle", 20], ["Kontaktör ve röle kontaklarını kontrol et", 25], ["Enerji ver, faz akımlarını pens ampermetre ile ölç", 20]] },
  { title: "Kızak ve vidalı mil kontrolü", skills: "MEKANIK,CNC", hours: 4,
    equipment: ["Komparatör saat", "Kızak yağı", "Lazer kalibrasyon cihazı", "Temizlik solventi"],
    steps: [["Eksenleri referans konumuna al", 10], ["Kızak sileceklerini ve körükleri kontrol et", 30], ["Boşluk (backlash) ölçümü yap", 45, "X/Y/Z için ≤0,01 mm"], ["Otomatik yağlama ünitesini kontrol et", 20], ["Gerekirse parametre kompanzasyonu gir", 30], ["Test parçası işle, ölçüleri doğrula", 45]] },
  { title: "Pnömatik hat ve şartlandırıcı bakımı", skills: "PNOMATIK,MEKANIK", hours: 2,
    equipment: ["Şartlandırıcı filtre elemanı", "Pnömatik yağ", "Kaçak tespit spreyi", "Manometre"],
    steps: [["Hava beslemesini kapat, hattaki basıncı boşalt", 10], ["Şartlandırıcı filtresini değiştir, suyunu boşalt", 20], ["Yağlayıcı haznesini doldur", 10], ["Bağlantılarda kaçak spreyi ile kontrol yap", 30], ["Çalışma basıncını 6 bar'a ayarla", 10]] },
  { title: "Kaynak torcu ve tel besleme bakımı", skills: "KAYNAK,MEKANIK", hours: 3,
    equipment: ["Yedek kontakt meme seti", "Gaz nozulu", "Tel besleme makarası", "Gaz debimetresi"],
    steps: [["Kaynak ünitesini kapat, gaz vanasını kapat", 10], ["Torç kontakt meme ve nozulunu değiştir", 20], ["Tel besleme makaralarını temizle, aşınmayı kontrol et", 25], ["Gaz debisini ölç (12-15 L/dk)", 15], ["Deneme kaynağı yap, dikiş kalitesini kontrol et", 30], ["Bakım kaydını doldur", 10]] },
];

const PRODUCTION: { title: string; skills: string }[] = [
  { title: "Şaft işleme (500 adet)", skills: "CNC,OPERATOR" }, { title: "Flanş delme ve kılavuz çekme (300 adet)", skills: "CNC,OPERATOR" },
  { title: "Dişli kutusu gövdesi frezeleme", skills: "CNC" }, { title: "Rulman yatağı tornalama (400 adet)", skills: "CNC,OPERATOR" },
  { title: "Pres kalıbı ile sac kesme (2000 adet)", skills: "OPERATOR,HIDROLIK" }, { title: "Şasi kaynak montajı (40 adet)", skills: "KAYNAK" },
  { title: "Mil taşlama ve yüzey işlem", skills: "OPERATOR,MEKANIK" }, { title: "Pompa gövdesi işleme (150 adet)", skills: "CNC" },
  { title: "Bağlantı braketi büküm (800 adet)", skills: "OPERATOR,HIDROLIK" }, { title: "Konveyör tamburu kaynak", skills: "KAYNAK" },
];
const PROD_STEPS: StepDef[] = [["İş emrini ve teknik resmi incele", 30], ["Hammaddeyi tezgaha hazırla, ölçülerini kontrol et", 60], ["Takımları/kalıbı bağla, sıfır noktası al", 60], ["İlk parçayı işle, kalite onayı al", 90, "İlk parça ölçü raporu kalite birimine iletilmeli"], ["Seri üretimi gerçekleştir", 900, "Her 50 parçada bir ara ölçüm yap"], ["Çapak alma ve son kontrol", 180], ["Ürünleri paketle, depo girişini yap", 60]];
const PROD_EQUIPMENT = ["Kumpas ve mikrometre", "Kesici takım seti", "Bağlama aparatı", "Kişisel koruyucu donanım", "Kalite kontrol formu"];

const BREAKDOWNS = [
  { machine: "PRES-01", text: "Hidrolik ünitesinden yağ kaçağı, basınç 120 bar'a düştü", skills: "HIDROLIK,MEKANIK" },
  { machine: "CNC-02", text: "İş mili aşırı ısınma alarmı (ALM 2041), işlem durdu", skills: "MEKANIK,ELEKTRIK,CNC" },
  { machine: "TORNA-01", text: "Ayna sıkma pnömatiği çalışmıyor", skills: "PNOMATIK,MEKANIK" },
  { machine: "KAYNAK-01", text: "Robot kaynak tel besleme motoru arızası", skills: "KAYNAK,ELEKTRIK" },
];
const BREAKDOWN_STEPS: StepDef[] = [["Makineyi güvenli durdur, LOTO uygula", 15], ["Arıza belirtilerini ve hata kodlarını kaydet", 15], ["Arıza kaynağını tespit et (görsel + ölçüm)", 45], ["Arızalı parçayı onar veya değiştir", 120], ["Deneme çalıştırması yap", 30], ["Bakım formunu doldur, üretime teslim et", 15]];

async function main() {
  await prisma.notification.deleteMany();
  await prisma.approvalEvent.deleteMany();
  await prisma.taskStep.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.maintenancePeriod.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.machine.deleteMany();
  await prisma.user.deleteMany();

  const userDefs = [
    { name: "Sistem Yöneticisi", email: "admin@factory.com", role: "ADMIN", skills: "" },
    { name: "Ayşe Planlamacı", email: "planner@factory.com", role: "PLANNER", skills: "" },
    { name: "Burak Planlamacı", email: "planner2@factory.com", role: "PLANNER", skills: "" },
    { name: "Mehmet Müdür", email: "manager@factory.com", role: "MANAGER", skills: "" },
    { name: "Fatma Şef", email: "supervisor@factory.com", role: "SUPERVISOR", skills: "MEKANIK,HIDROLIK,OPERATOR" },
    { name: "Kemal Şef", email: "supervisor2@factory.com", role: "SUPERVISOR", skills: "ELEKTRIK,PLC" },
    { name: "Ali Operatör", email: "worker@factory.com", role: "WORKER", skills: "CNC,OPERATOR,MEKANIK" },
    { name: "Hasan Hidrolikçi", email: "hasan@factory.com", role: "WORKER", skills: "HIDROLIK,MEKANIK,PNOMATIK" },
    { name: "Zeynep Elektrikçi", email: "zeynep@factory.com", role: "WORKER", skills: "ELEKTRIK,PLC" },
    { name: "Murat Kaynakçı", email: "murat@factory.com", role: "WORKER", skills: "KAYNAK,MEKANIK" },
    { name: "Elif CNC Operatörü", email: "elif@factory.com", role: "WORKER", skills: "CNC,OPERATOR" },
    { name: "Okan Bakımcı", email: "okan@factory.com", role: "WORKER", skills: "MEKANIK,PNOMATIK,HIDROLIK" },
    { name: "Selin Otomasyon", email: "selin@factory.com", role: "WORKER", skills: "PLC,ELEKTRIK,PNOMATIK" },
    { name: "Emre Operatör", email: "emre@factory.com", role: "WORKER", skills: "OPERATOR,HIDROLIK" },
    { name: "Deniz Kaynakçı", email: "deniz@factory.com", role: "WORKER", skills: "KAYNAK,OPERATOR" },
    { name: "Cem Mekanikçi", email: "cem@factory.com", role: "WORKER", skills: "MEKANIK,CNC" },
  ];
  const users: User[] = [];
  for (const u of userDefs) users.push(await prisma.user.create({ data: { ...u, password: await bcrypt.hash(PW[u.role], 10) } }));
  const byEmail = (e: string) => users.find((u) => u.email === e)!;
  const planner = byEmail("planner@factory.com"), manager = byEmail("manager@factory.com"), admin = byEmail("admin@factory.com");
  const techs = users.filter((u) => u.role === "WORKER" || u.role === "SUPERVISOR");

  const machineDefs = [
    ["CNC-01", "5 eksenli CNC freze", "CNC"], ["CNC-02", "3 eksenli CNC freze", "CNC"], ["CNC-03", "Yatay işlem merkezi", "CNC"],
    ["TORNA-01", "CNC torna tezgahı", "TORNA"], ["TORNA-02", "Universal torna", "TORNA"], ["PRES-01", "250 ton hidrolik pres", "PRES"],
    ["PRES-02", "Abkant büküm presi", "PRES"], ["KAYNAK-01", "Robot kaynak hücresi", "KAYNAK"], ["KAYNAK-02", "MIG/MAG kaynak istasyonu", "KAYNAK"],
    ["TASLAMA-01", "Silindirik taşlama", "TASLAMA"],
  ] as const;
  const machines: Machine[] = [];
  for (const [name, description, category] of machineDefs) machines.push(await prisma.machine.create({ data: { name, description, category } }));
  const machineByName = (n: string) => machines.find((m) => m.name === n)!;
  const MAINT_BY_CAT: Record<string, number[]> = { CNC: [0, 1, 2, 3, 4, 5], TORNA: [1, 3, 4, 5], PRES: [0, 1, 4, 6], KAYNAK: [7, 4, 6], TASLAMA: [1, 3, 4] };

  // Bu haftanın pazartesisi 00:00 (yerel saat)
  const now = new Date();
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const at = (day: number, hour: number) => new Date(monday.getTime() + day * DAY + hour * HOUR);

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
    const reason = `Beceri eşleşmesi: ${opts.skills.split(",").filter((s) => pick.t.skills.split(",").includes(s)).join(", ")} · Bu tarihlerde müsait · Yük dengesi uygun`;
    const past = opts.end < now;
    const wo = await prisma.workOrder.create({
      data: {
        code: opts.code, title: opts.title, description: opts.description, type: opts.type, priority: opts.priority,
        durationHours: Math.round((opts.end.getTime() - opts.start.getTime()) / HOUR), requiredSkills: opts.skills,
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
    await ev(null, "AI_SUGGESTED", null, `AI önerisi: ${pick.t.name} (skor ${pick.score})`, 72);
    if (opts.flow === "REJECTED") await ev("AI_SUGGESTED", "REJECTED", planner.id, "Teknisyen o hafta eğitimde, yeniden planlanacak", 60);
    if (opts.flow === "MANAGER_PENDING" || opts.flow === "ACTIVE") await ev("AI_SUGGESTED", "MANAGER_PENDING", planner.id, "Planlamacı onayladı", 60);
    if (opts.flow === "ACTIVE") await ev("MANAGER_PENDING", "ACTIVE", manager.id, "Müdür onayladı", 50);
    return wo;
  }

  // 1) Üretim iş emirleri: 2-3 gün süren, 2 hafta boyunca makinelere dağıtılmış (30 adet)
  const productionMachines = machines;
  const productionWOs: WorkOrder[] = [];
  for (let i = 0; i < 30; i++) {
    const m = productionMachines[i % productionMachines.length];
    const slot = Math.floor(i / productionMachines.length); // her makinede ardışık işler
    const startDay = slot * 3 + (i % 2); // 0..7
    const days = 2 + (i % 2); // 2 veya 3 gün
    const tpl = PRODUCTION[i % PRODUCTION.length];
    productionWOs.push(await createWO({
      code: `WO-${String(i + 1).padStart(3, "0")}`, title: tpl.title, description: `${tpl.title} — ${m.name} üzerinde, müşteri siparişi SP-${2400 + i}`,
      type: "PRODUCTION", priority: ["MEDIUM", "HIGH", "LOW", "MEDIUM"][i % 4], skills: tpl.skills, equipment: PROD_EQUIPMENT, steps: PROD_STEPS,
      machineId: m.id, start: at(startDay, 8), end: at(startDay + days, 8), flow: flowFor(i),
    }));
  }

  // 2) Planlı bakımlar: her makine için haftada 2 spesifik bakım (2 hafta)
  let bm = 0;
  for (const m of machines) {
    const pool = MAINT_BY_CAT[m.category];
    for (let week = 0; week < 2; week++) {
      for (let k = 0; k < 2; k++) {
        const tpl = MAINTENANCE[pool[(week * 2 + k + bm) % pool.length]];
        const day = week * 7 + (k === 0 ? 1 : 4); // Salı ve Cuma
        const start = at(day, 16), end = new Date(start.getTime() + tpl.hours * HOUR);
        const wo = await createWO({
          code: `BKM-${String(++bm).padStart(3, "0")}`, title: tpl.title, description: `${m.name} — ${tpl.title} (periyodik bakım)`,
          type: "MAINTENANCE", priority: "HIGH", skills: tpl.skills, equipment: tpl.equipment, steps: tpl.steps,
          machineId: m.id, start, end, flow: flowFor(bm + 1),
        });
        await prisma.maintenancePeriod.create({ data: { machineId: m.id, startTime: start, endTime: end, description: tpl.title, type: "PLANNED", workOrderId: wo.id } });
      }
    }
  }

  // 3) Sürpriz arızalar (acil)
  for (const [i, b] of BREAKDOWNS.entries()) {
    const m = machineByName(b.machine);
    const start = new Date(now.getTime() - (i === 0 ? 2 : i * 20) * HOUR), end = new Date(start.getTime() + 4 * HOUR);
    const wo = await createWO({
      code: `ARZ-${String(i + 1).padStart(3, "0")}`, title: `ACİL ARIZA: ${m.name}`, description: b.text, type: "BREAKDOWN", priority: "URGENT",
      skills: b.skills, equipment: ["Kilitleme-etiketleme seti", "Multimetre", "Takım çantası", "Yedek parça kiti"], steps: BREAKDOWN_STEPS,
      machineId: m.id, start, end, flow: i < 2 ? "AI_SUGGESTED" : "ACTIVE",
    });
    await prisma.maintenancePeriod.create({ data: { machineId: m.id, startTime: start, endTime: end, description: `Arıza: ${b.text}`, type: "BREAKDOWN", workOrderId: wo.id } });
    if (i < 2) {
      for (const u of users.filter((x) => x.role === "PLANNER" || x.role === "MANAGER"))
        await prisma.notification.create({ data: { userId: u.id, role: u.role, title: `ACİL ARIZA: ${m.name} — ${b.text}`, link: "/approvals" } });
    }
  }

  // Mevcut çizelge ekranları için: bu haftanın onaylı çizelgesi (aktif üretim işleri)
  const schedule = await prisma.schedule.create({ data: { weekStart: monday, status: "APPROVED", createdBy: planner.id, approvedBy: manager.id, approvedAt: at(0, 7), notes: "Haftalık üretim çizelgesi" } });
  for (const wo of productionWOs.filter((w) => w.approvalStatus === "ACTIVE" && w.plannedStart! < at(7, 0))) {
    await prisma.assignment.create({ data: {
      scheduleId: schedule.id, workOrderId: wo.id, machineId: wo.machineId!, startTime: wo.plannedStart!, endTime: wo.plannedEnd!,
      isNew: false, lastApprovedStartTime: wo.plannedStart, lastApprovedEndTime: wo.plannedEnd, lastApprovedMachineId: wo.machineId,
    } });
  }

  await prisma.auditLog.create({ data: { userId: admin.id, action: "SEED", entityType: "System", details: "Gelişmiş demo verisi yüklendi" } });
  console.log(`Seed tamamlandı: ${users.length} kullanıcı, ${machines.length} makine, ${await prisma.workOrder.count()} iş emri, ${await prisma.taskStep.count()} adım.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
