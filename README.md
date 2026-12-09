# Factory Production Scheduling System

SDST group project of team **Masked Five** — Mert Türkoğlu, Arda Efe Turhan, Beren Fıçıcı, Serhat Nazım Yeşilyurt, Eren Göktaş.

A web application that replaces Excel/whiteboard production planning with one shared, conflict-checked schedule: work orders and part routings, machine and crew assignment, automatic planning, maintenance and breakdowns, two-step approval, shop-floor progress, reports and capacity/feasibility checks.

> **Reviewers start here:** [`docs/`](docs/README.md) holds the merged team documentation (Labs 2–7) and each member's individual Lab 7 detailed design (Word + PDF), all diagrams and the test evidence.

## Documentation

| Document | Content |
|---|---|
| [Team documentation](docs/team/SDST_FactoryScheduling_Complete_Team_Documentation.pdf) ([.docx](docs/team/SDST_FactoryScheduling_Complete_Team_Documentation.docx)) | Vision, FR/BR, NFR, use cases, stories and tests, architecture (C4 L1/L2, deployment, ADRs), domain model, implementation overview, traceability, open decisions, contributions |
| [Individual Lab 7 designs](docs/individual/) | One folder per member: two use cases each, with use case spec, C4 L3, UML class + sequence (alt), operation contract, business rule, data/integrity, entry point and success/failure demo |
| [Diagrams](docs/diagrams/) | All diagrams as SVG |
| [Evidence](docs/evidence/) | Latest unit test and end-to-end acceptance runs |

### Who owns what (Lab 7)

| Member | Use cases | Requirement area |
|---|---|---|
| Mert Türkoğlu | UC-03 Create work order · UC-04 Import work orders from CSV | FR-01, FR-02 |
| Arda Efe Turhan | UC-01 Assign work order and resolve conflicts · UC-05 Auto-plan a draft | FR-03, FR-04 |
| Beren Fıçıcı | UC-06 Register planned maintenance · UC-07 Report a machine breakdown | FR-05, FR-06 |
| Serhat Nazım Yeşilyurt | UC-02 Approve and publish schedule · UC-08 Report production progress | FR-07, FR-08 |
| Eren Göktaş | UC-09 Check new order feasibility · UC-10 Manage workshop staff | FR-09, FR-10 |

## Features

- **Work orders** — manual entry and all-or-nothing CSV import; parts carry an operation routing (op10 → op20) and opening an order creates chained work orders.
- **Planning board** — Gantt timeline with drag & drop, live conflict detection (overlap, maintenance, breakdown, outside shift, staff absence, skills, predecessor, horizon) and suggested free slots.
- **Auto-Plan** — fills a draft with staffed, conflict-free jobs: shifts 08:00–19:00 Mon–Fri, breaks 10:00 / 16:30, lunch groups A/B, bar-fed machines run through breaks, a setter does every setup, absences respected.
- **Maintenance & breakdowns** — planned maintenance (also from running-hour counters), emergency breakdown reports that block the machine and notify people.
- **Approval** — planner submits, manager approves in one transaction; exactly one active schedule; changes are highlighted.
- **Shop floor** — supervisors and operators report produced and scrap quantities; jobs complete at good quantity.
- **Reports** — utilisation, OEE, delayed jobs, MTBF/MTTR, CSV export and print/PDF.
- **Capacity & order check** — 4-week load heatmap, delivery forecast for open orders, capable-to-promise check with overtime scenarios and raw-material stock.
- **Master data** — add/retire machines, add/edit parts with a routing editor, raw-material stock, add/deactivate staff, user roles.

## Tech stack

Next.js 14 (App Router, React, Tailwind) · NextAuth v5 · Prisma 5 + SQLite · zod · Vitest. Route handlers act as the scheduling service (ADR-001/ADR-002 in the team document).

## Run locally

```bash
npm install
cp .env.example .env            # Windows: copy .env.example .env
npx prisma db push
npx tsx prisma/seed.ts          # demo data
npm run dev                     # http://localhost:3000
```

Demo accounts (local seed data only):

| E-mail | Password | Role |
|---|---|---|
| planner@factory.com | planner123 | Production Planner |
| manager@factory.com | manager123 | Factory Manager |
| supervisor@factory.com | supervisor123 | Shift Supervisor |
| maintenance@factory.com | maintenance123 | Maintenance Engineer |
| worker@factory.com | worker123 | Operator |
| admin@factory.com | admin123 | System Administrator |

## Tests

```bash
npm test                        # 68 unit tests
npm run lint
node scripts/acceptance.mjs     # 74 end-to-end checks; needs `npm run dev`; changes data
npm run db:reset                # restore demo data afterwards
```

## Project layout

```
src/app/(auth)/     pages (dashboard, work-orders, schedules, machines, parts, staff, capacity, reports, …)
src/app/api/        route handlers (the scheduling service)
src/lib/            domain logic: planner, auto-plan, conflicts, calendar, schedule, feasibility, export
src/components/     UI components (GanttBoard, forms, cards)
prisma/             schema.prisma and seed.ts
tests/              unit tests (Vitest)
scripts/            acceptance.mjs end-to-end checks
docs/               documentation, diagrams, evidence
```

Machine photos in `public/images` come from manufacturer websites and are used for an educational demo only.
