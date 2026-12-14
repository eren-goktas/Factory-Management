// One-time local setup: creates .env, the SQLite database and the demo data.
// Usage: npm run setup            (keeps an existing database)
//        npm run setup -- --reset (wipes the database and reloads the demo data;
//                                  the old database is backed up to backups/ first)
import { existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { backupDatabase, databasePath } from "./db-backup.mjs";

const reset = process.argv.includes("--reset");
const run = (cmd) => execSync(cmd, { stdio: "inherit" });

if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  console.log("Created .env from .env.example");
}

const hasDb = existsSync(databasePath());
if (reset && hasDb) {
  const saved = backupDatabase("before-reset");
  console.log(`Previous database saved as ${path.relative(process.cwd(), saved)} (restore with: npm run db:restore -- <file>)`);
}
run(reset ? "npx prisma db push --force-reset --skip-generate" : "npx prisma db push --skip-generate");

if (reset || !hasDb) {
  run("npx tsx prisma/seed.ts");
  console.log("Demo data loaded.");
} else {
  console.log("Existing database kept. Use `npm run setup -- --reset` to reload the demo data.");
}

console.log("\nReady. Start the app with `npm run dev` and open http://localhost:3000");
console.log("Demo login: planner@factory.com / planner123 (more accounts in README.md)");
