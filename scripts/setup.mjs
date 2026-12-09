// One-time local setup: creates .env, the SQLite database and the demo data.
// Usage: npm run setup            (keeps an existing database)
//        npm run setup -- --reset (wipes the database and reloads the demo data)
import { existsSync, copyFileSync } from "node:fs";
import { execSync } from "node:child_process";

const reset = process.argv.includes("--reset");
const run = (cmd) => execSync(cmd, { stdio: "inherit" });

if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  console.log("Created .env from .env.example");
}

const hasDb = existsSync("prisma/dev.db");
run(reset ? "npx prisma db push --force-reset --skip-generate" : "npx prisma db push --skip-generate");

if (reset || !hasDb) {
  run("npx tsx prisma/seed.ts");
  console.log("Demo data loaded.");
} else {
  console.log("Existing database kept. Use `npm run setup -- --reset` to reload the demo data.");
}

console.log("\nReady. Start the app with `npm run dev` and open http://localhost:3000");
console.log("Demo login: planner@factory.com / planner123 (more accounts in README.md)");
