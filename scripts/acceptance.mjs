// Uçtan uca kabul kontrolleri (Lab 4 AR-02/AR-03, Lab 6 AE-06-01/AE-06-02, Lab 5 TC-05/TC-06).
// Kullanım: önce `npm run db:reset`, sonra `npm run dev` açıkken `node scripts/acceptance.mjs [http://localhost:3000]`.
// Seed'deki demo hesaplarını kullanır; veritabanını değiştirir (yeni çizelge, bakım ve iş emri ekler).
const BASE = process.argv[2] ?? "http://localhost:3000";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  — ${extra}` : ""}`); };

async function login(email, password) {
  const jar = new Map();
  const keep = (res) => { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`); keep(csrfRes);
  const { csrfToken } = await csrfRes.json();
  const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", cookie: cookie() },
    body: new URLSearchParams({ csrfToken, email, password, callbackUrl: BASE }),
  });
  keep(res);
  if (![...jar.keys()].some((k) => k.includes("session-token"))) throw new Error(`Sign-in failed: ${email}`);
  return async (path, method = "GET", body) => {
    const r = await fetch(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json", cookie: cookie() }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
}

const planner = await login("planner@factory.com", "planner123");
const manager = await login("manager@factory.com", "manager123");
const supervisor = await login("supervisor@factory.com", "supervisor123");
const maint = await login("maintenance@factory.com", "maintenance123");
const worker = await login("worker@factory.com", "worker123");

const schedules = (await planner("/api/schedules")).json;
const draft = schedules.find((s) => s.status === "DRAFT");
const active = schedules.find((s) => s.status === "APPROVED");
const machines = (await planner("/api/machines")).json;
const M = (n) => machines.find((m) => m.name === n);

// --- Excel TC-01..03: seed'deki DRAFT-01 taslağı
const conf = (await planner(`/api/schedules/${draft.id}/conflicts`)).json;
const kinds = [...new Set(conf.map((c) => c.type))].sort().join(",");
check("DRAFT-01: TC-01/02/03 conflicts are found (OVERLAP, MAINTENANCE, SHIFT)", kinds === "MAINTENANCE,OVERLAP,SHIFT", kinds);
const sub = await planner(`/api/schedules/${draft.id}/submit`, "POST");
check("Lab5 TC-05: a draft with conflicts cannot be submitted", sub.status === 409);

// --- NFR-04 / AE-06-02: 5 yetkisiz işlem reddedilir, kayıt değişmez
const before = (await planner(`/api/schedules/${active.id}`)).json;
const forbidden = [
  ["Supervisor cannot create work orders", await supervisor("/api/work-orders", "POST", { code: "X-1", description: "x", durationHours: 1 })],
  ["Worker cannot approve schedules", await worker(`/api/schedules/${draft.id}/approve`, "POST")],
  ["Planner cannot approve own schedule", await planner(`/api/schedules/${draft.id}/approve`, "POST")],
  ["Maintenance engineer cannot add assignments", await maint(`/api/schedules/${draft.id}/assignments`, "POST", { workOrderId: "x", machineId: M("CNC-01").id, startTime: new Date().toISOString() })],
  ["Worker cannot list users", await worker("/api/users")],
  ["Supervisor cannot see draft conflicts", await supervisor(`/api/schedules/${draft.id}/conflicts`)],
  ["Maintenance engineer cannot rename machines (status only)", await maint(`/api/machines/${M("CNC-01").id}`, "PUT", { name: "HACK" })],
];
for (const [name, r] of forbidden.slice(0, 6)) check(`NFR-04: ${name}`, r.status === 403 || r.status === 404, String(r.status));
const renamed = (await planner("/api/machines")).json.find((m) => m.id === M("CNC-01").id);
check("NFR-04: maintenance engineer rename is not applied", renamed.name === "CNC-01");
const after = (await planner(`/api/schedules/${active.id}`)).json;
check("NFR-04: active schedule unchanged", after.status === "APPROVED" && after.assignments.length === before.assignments.length);

// --- NFR-07 / BR-04: geçersiz atama girdileri reddedilir
const wos = (await planner("/api/work-orders")).json;
const wo1001 = wos.find((w) => w.code === "WO-1001");
const nextMon = new Date(draft.weekStart);
const tue = (h) => new Date(+nextMon + 24 * 3600_000 + h * 3600_000).toISOString();
const pad = (n) => String(n).padStart(2, "0");
const localDate = `${nextMon.getFullYear()}-${pad(nextMon.getMonth() + 1)}-${pad(nextMon.getDate())}`; // tarayıcıdaki tarih alanı gibi
const created = (await planner("/api/schedules", "POST", { weekStart: localDate })).json;
const bad1 = await planner(`/api/schedules/${created.id}/assignments`, "POST", { workOrderId: wo1001.id, machineId: M("CNC-01").id, startTime: tue(12), endTime: tue(11) });
check("NFR-07: end < start is rejected", bad1.status === 400, bad1.json?.error);
const bad2 = await planner(`/api/schedules/${created.id}/assignments`, "POST", { workOrderId: wo1001.id, machineId: M("CNC-01").id, startTime: new Date(+nextMon + 40 * 24 * 3600_000).toISOString() });
check("BR-04: outside the 31-day horizon is rejected", bad2.status === 400, bad2.json?.error);
const bad3 = await planner(`/api/schedules/${created.id}/assignments`, "POST", { workOrderId: wo1001.id, machineId: "yok", startTime: tue(12) });
check("NFR-07: unknown machine is rejected", bad3.status === 400, bad3.json?.error);

// --- Lab5 TC-06 + BR-06: temiz taslak onaylanır, önceki aktif sürüm SUPERSEDED olur
const ok = await planner(`/api/schedules/${created.id}/assignments`, "POST", { workOrderId: wo1001.id, machineId: M("CNC-01").id, startTime: tue(12) });
check("Valid assignment is added (WO-1001, CNC-01, Tue 12:00–14:00)", ok.status === 201, ok.json?.error);
const dup = await planner(`/api/schedules/${created.id}/assignments`, "POST", { workOrderId: wo1001.id, machineId: M("CNC-02").id, startTime: tue(8) });
check("Same work order cannot be added twice to a schedule", dup.status === 409);
check("Clean draft is submitted", (await planner(`/api/schedules/${created.id}/submit`, "POST")).status === 200);
const appr = await manager(`/api/schedules/${created.id}/approve`, "POST");
check("Manager approves conflict-free schedule", appr.status === 200 && appr.json.status === "APPROVED", appr.json?.error);
const all = (await planner("/api/schedules")).json;
check("BR-06: only one active approved schedule", all.filter((s) => s.status === "APPROVED").length === 1);
check("BR-06: previous active schedule became SUPERSEDED", all.find((s) => s.id === active.id).status === "SUPERSEDED");
const supView = (await supervisor("/api/schedules")).json;
check("FR-08: supervisor sees only the new active schedule", supView.length === 1 && supView[0].id === created.id);

// --- FR-05/FR-06: bakım mühendisi bakım girer, etkilenen atama raporlanır
const mt = await maint(`/api/machines/${M("CNC-01").id}/maintenance`, "POST", { startTime: tue(13), endTime: tue(15), description: "Test maintenance" });
check("FR-05: maintenance engineer records maintenance", mt.status === 201, mt.json?.error);
check("FR-06: affected assignment is returned (WO-1001)", mt.json?.affected?.length === 1 && mt.json.affected[0].workOrder === "WO-1001");
const planNotes = await planner("/api/schedules");
check("FR-06: maintenance conflict shows on the active schedule", (await planner(`/api/schedules/${created.id}/conflicts`)).json.some((c) => c.type === "MAINTENANCE") && planNotes.status === 200);

// --- FR-08: şef ilerleme günceller, başka alan değiştiremez
const prog = await supervisor(`/api/work-orders/${wo1001.id}`, "PUT", { status: "DELAYED" });
check("FR-08: supervisor reports a delay", prog.status === 200 && prog.json.status === "DELAYED");
const noField = await supervisor(`/api/work-orders/${wo1001.id}`, "PUT", { description: "changed" });
check("FR-08: supervisor cannot change the description", noField.status === 400);

// --- FR-02: CSV içe aktarma; hatalı dosyada hiçbir kayıt eklenmez
const csvOk = "WorkOrderID,ProductType,Quantity,EstimatedMinutes,Priority,DueDate,RequiredMachineType\nIMP-1,Shaft Z,10,90,High,2026-12-30,CNC\nIMP-2,Box Y,5,60,Low,2026-12-30,Packaging";
const csvBad = csvOk + "\nIMP-3,Bad,0,-1,High,2026-12-30,CNC";
const badImp = await planner("/api/work-orders/import", "POST", { csv: csvBad });
const countAfterBad = (await planner("/api/work-orders")).json.filter((w) => w.code.startsWith("IMP-")).length;
check("NFR-07: nothing is added from an invalid CSV", badImp.status === 400 && countAfterBad === 0, badImp.json?.error);
const goodImp = await planner("/api/work-orders/import", "POST", { csv: csvOk });
check("FR-02: valid CSV is imported (with 1 warning)", goodImp.status === 201 && goodImp.json.count === 2 && goodImp.json.warnings.length === 1);
const again = await planner("/api/work-orders/import", "POST", { csv: csvOk });
check("FR-02: the same file cannot be imported twice (duplicate code)", again.status === 400);

// --- Atölye: parça siparişi, otomatik planlama, izin, üretim girişi
const parts = (await planner("/api/parts")).json;
const valve = parts.find((p) => p.code === "P-301");
check("Part cards and routings are listed", parts.length >= 11 && valve.operations.length === 2);
const ord = await planner(`/api/parts/${valve.id}/orders`, "POST", { quantity: 50, priority: "HIGH", dueDate: new Date(+nextMon + 4 * 24 * 3600_000).toISOString() });
check("Order opens sequenced work orders per routing (op10 → op20)", ord.status === 201 && ord.json.workOrders.length === 2, ord.json?.error);
check("Apprentice/operator cannot open orders", (await worker(`/api/parts/${valve.id}/orders`, "POST", { quantity: 5, dueDate: new Date().toISOString() })).status === 403);
const staff = (await planner("/api/staff")).json;
const yusuf = staff.find((s) => s.email === "yusuf@factory.com");
check("Staff are listed with positions (setter, operator, apprentice)", ["USTA", "OPERATOR", "CIRAK"].every((p) => staff.some((s) => s.position === p)));
const absDay = new Date(+nextMon + 7 * 24 * 3600_000 + 2 * 24 * 3600_000).toISOString();
const abs = await planner("/api/absences", "POST", { userId: yusuf.id, date: absDay, reason: "Test leave" });
check("Leave is saved; same day cannot be saved twice", abs.status === 201 && (await planner("/api/absences", "POST", { userId: yusuf.id, date: absDay })).status === 409);
const weekAfter = new Date(+nextMon + 7 * 24 * 3600_000);
const plan2 = (await planner("/api/schedules", "POST", { weekStart: `${weekAfter.getFullYear()}-${pad(weekAfter.getMonth() + 1)}-${pad(weekAfter.getDate())}` })).json;
const ap = await planner(`/api/schedules/${plan2.id}/auto-plan`, "POST");
check("Auto-planning fills the draft", ap.status === 200 && ap.json.assignments > 10, `${ap.json?.assignments} assignments, ${ap.json?.warnings?.length} warnings`);
const det = (await planner(`/api/schedules/${plan2.id}`)).json;
const chunks = det.assignments.filter((a) => !a.isRemoved);
check("Every auto-planned chunk is within 08:00–19:00 and staffed", chunks.every((a) => new Date(a.startTime).getHours() >= 8 && new Date(a.endTime) <= new Date(new Date(a.endTime).setHours(19, 0, 0, 0)) && a.operators.length > 0));
check("No work is given to an absent employee that day", !chunks.some((a) => new Date(a.startTime).toDateString() === new Date(absDay).toDateString() && a.operators.some((o) => o.user.id === yusuf.id)));
const ap2 = (await planner(`/api/schedules/${plan2.id}/conflicts`)).json;
check("Auto-plan has no conflicts", Array.isArray(ap2) && ap2.length === 0, ap2.map?.((c) => c.type).join(","));
const op10 = ord.json.workOrders[0];
const prodBad = await worker(`/api/work-orders/${op10.id}/production`, "PUT", { producedQty: 10, scrapQty: 0 });
check("Operator cannot report production for a job not on their machine", prodBad.status === 403);
const prod = await supervisor(`/api/work-orders/${op10.id}/production`, "PUT", { producedQty: 50, scrapQty: 3 });
check("With scrap the good quantity falls short and the job continues", prod.status === 200 && prod.json.status === "IN_PROGRESS" && prod.json.remaining === 3, prod.json?.error);
const prodDone = await supervisor(`/api/work-orders/${op10.id}/production`, "PUT", { producedQty: 53, scrapQty: 3 });
check("Job completes when the good quantity is reached", prodDone.json?.status === "COMPLETED");

// --- FR-10: e-posta küçük harfe çevrilir; admin kendi rolünü değiştiremez
const admin = await login("admin@factory.com", "admin123");
const email = `Test.${Date.now()}@Factory.com`;
const u = await admin("/api/users", "POST", { name: "Test User", email, password: "secret-pass-1", role: "WORKER" });
check("FR-10: new user is saved with lower-case email", u.status === 201 && u.json.email === email.toLowerCase());
let newUser = null; try { newUser = await login(email, "secret-pass-1"); } catch { /* giriş başarısız */ }
check("FR-10: user created with upper-case email can sign in", !!newUser);
const me = (await admin("/api/users")).json.find((x) => x.email === "admin@factory.com");
check("FR-10: admin cannot demote own role", (await admin(`/api/users/${me.id}`, "PUT", { role: "WORKER" })).status === 400);
if (newUser) {
  const asWorker = await newUser("/api/users");
  await admin(`/api/users/${u.json.id}`, "PUT", { role: "ADMIN" });
  const asAdmin = await newUser("/api/users");
  await admin(`/api/users/${u.json.id}`, "DELETE");
  const afterDelete = await newUser("/api/work-orders");
  check("NFR-04: role change applies immediately in the same session (403 → 200)", asWorker.status === 403 && asAdmin.status === 200, `${asWorker.status} → ${asAdmin.status}`);
  check("NFR-04: deleted user's old token is rejected", afterDelete.status === 401, String(afterDelete.status));
}

// --- UC-09 (BR-09): sipariş yapılabilirlik kontrolü — veritabanına yazmadan karar verir
const partList = (await planner("/api/parts")).json;
const P = (c) => partList.find((p) => p.code === c);
const woCount = (await planner("/api/work-orders")).json.length;
const day = (n) => new Date(Date.now() + n * 24 * 3600_000).toISOString();
const small = await planner("/api/feasibility", "POST", { partId: P("P-401").id, quantity: 50, dueDate: day(28) });
check("UC-09: small order with a far due date is feasible", small.status === 200 && small.json.verdict === "FEASIBLE", small.json?.verdict ?? small.json?.error);
const huge = await planner("/api/feasibility", "POST", { partId: P("P-302").id, quantity: 20000, dueDate: day(3) });
check("UC-09: huge order with a near due date is not feasible", huge.json?.verdict === "NOT_FEASIBLE", huge.json?.verdict);
check("UC-09: not-feasible result offers overtime scenarios", Array.isArray(huge.json?.overtime) && huge.json.overtime.length === 1);
const short = await planner("/api/feasibility", "POST", { partId: P("P-301").id, quantity: 300, dueDate: day(28) });
check("UC-09/D: short raw material is reported", short.json?.material?.enough === false && short.json.verdict !== "FEASIBLE", short.json?.verdict);
check("UC-09: past due date is rejected", (await planner("/api/feasibility", "POST", { partId: P("P-101").id, quantity: 5, dueDate: day(-1) })).status === 400);
check("UC-09: check does not create work orders", (await planner("/api/work-orders")).json.length === woCount);
check("UC-09: supervisor cannot run the check", (await supervisor("/api/feasibility", "POST", { partId: P("P-101").id, quantity: 5, dueDate: day(5) })).status === 403);
const heat = (await planner("/api/capacity")).json;
check("Capacity heatmap has 4 weeks per machine type", heat.weeks?.length === 4 && heat.cells.length === heat.weeks.length * heat.categories.length);

// --- UC-03 (FR-01, Lab5 TC-01/TC-02): iş emri oluşturma
const woCode = `WO-T${Date.now() % 100000}`;
const okWo = await planner("/api/work-orders", "POST", { code: woCode, description: "Shaft A", quantity: 10, durationHours: 2, priority: "MEDIUM", dueDate: day(10), machineCategory: "CNC" });
check("UC-03 / TC-01: valid work order is saved as PENDING (unscheduled)", okWo.status === 201 && okWo.json.status === "PENDING");
const badWo = await planner("/api/work-orders", "POST", { code: "WO-INV", description: "x", quantity: 0, durationHours: -1 });
const invCount = (await planner("/api/work-orders")).json.filter((w) => w.code === "WO-INV").length;
check("UC-03 / TC-02: quantity 0 and duration −1 h are rejected, nothing stored", badWo.status === 400 && invCount === 0, badWo.json?.error);

check("UC-06: maintenance with end before start is rejected", (await maint(`/api/machines/${M("CNC-01").id}/maintenance`, "POST", { startTime: day(2), endTime: day(1), type: "PLANNED" })).status === 400);

// --- UC-07 (FR-06): acil arıza bildirimi
const emg = await maint("/api/emergency", "POST", { machineId: M("CNC-02").id, description: "Spindle alarm 2041 during cycle" });
check("UC-07: breakdown creates an URGENT BREAKDOWN work order and blocks the machine", emg.status === 201 && emg.json.workOrder.type === "BREAKDOWN" && emg.json.workOrder.priority === "URGENT");
check("UC-07: affected assignments are counted for the planner", typeof emg.json?.affectedAssignments === "number", String(emg.json?.affectedAssignments));
check("UC-07: too-short description is rejected", (await maint("/api/emergency", "POST", { machineId: M("CNC-02").id, description: "x" })).status === 400);

// --- Makine / parça ekleme-çıkarma
const mName = `LATHE-T${Date.now() % 10000}`;
const nm = await planner("/api/machines", "POST", { name: mName, category: "LATHE", operatorsRequired: 1, maxBarDiameter: 32 });
check("Planner can add a machine", nm.status === 201 && nm.json.name === mName);
check("Duplicate machine name is rejected", (await planner("/api/machines", "POST", { name: mName, category: "LATHE" })).status === 409);
const delM = await planner(`/api/machines/${nm.json.id}`, "DELETE");
check("Machine without history is deleted", delM.json?.mode === "deleted");
const retire = await planner(`/api/machines/${M("PRESS-02").id}`, "DELETE");
check("Machine with history is retired, not deleted", retire.json?.mode === "retired" && (await planner("/api/machines")).json.some((m) => m.name === "PRESS-02" && !m.isActive));
const np = await planner("/api/parts", "POST", { code: `P-T${Date.now() % 10000}`, name: "Test elbow", material: "brass", complexity: "MEDIUM", operations: [{ name: "Turn", machineCategory: "LATHE", cycleSeconds: 60, setupMinutes: 40 }, { name: "Drill", machineCategory: "CNC", cycleSeconds: 80, setupMinutes: 50 }] });
check("Planner can add a part with a 2-step routing", np.status === 201 && np.json.operations.map((o) => o.seq).join() === "10,20");
check("Part with an empty routing is rejected", (await planner("/api/parts", "POST", { code: "P-EMPTY", name: "x", material: "x", operations: [] })).status === 400);
check("Part with orders cannot be deleted", (await planner(`/api/parts/${P("P-301").id}`, "DELETE")).status === 409);
check("New part without orders can be deleted", (await planner(`/api/parts/${np.json.id}`, "DELETE")).status === 200);

// --- UC-10: çalışan ekleme / çıkarma
const sEmail = `op.${Date.now()}@factory.com`;
const ns = await planner("/api/staff", "POST", { name: "New Operator", email: sEmail, password: "secret-pass-1", position: "OPERATOR", lunchGroup: "B", skills: "LATHE,CNC" });
check("UC-10: planner adds an operator", ns.status === 201 && ns.json.position === "OPERATOR");
check("UC-10: duplicate email is rejected", (await planner("/api/staff", "POST", { name: "X", email: sEmail, password: "secret-pass-1", position: "OPERATOR" })).status === 409);
const ali = (await planner("/api/staff")).json.find((s) => s.email === "worker@factory.com");
const deact = await planner(`/api/staff/${ali.id}`, "DELETE");
check("UC-10: employee with history is deactivated", deact.json?.mode === "deactivated", JSON.stringify(deact.json));
check("UC-10: deactivated employee's session is rejected", (await worker("/api/work-orders")).status === 401);
let blocked = false; try { await login("worker@factory.com", "worker123"); } catch { blocked = true; }
check("UC-10: deactivated employee cannot sign in", blocked);
await planner(`/api/staff/${ali.id}`, "PUT", { isActive: true });
check("UC-10: new employee without history is deleted", (await planner(`/api/staff/${ns.json.id}`, "DELETE")).json?.mode === "deleted");

// --- E: dışa aktarma
const csv = await fetch(`${BASE}/api/export/work-orders`);
check("Export requires sign-in", csv.status === 401);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
