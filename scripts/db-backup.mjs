// Backs up and restores the local SQLite database (prisma/dev.db).
//   npm run db:backup                 copy the database to backups/dev-YYYY-MM-DD_HH-mm-ss.db
//   npm run db:restore                restore the newest backup
//   npm run db:restore -- <file>      restore a chosen backup (name or path)
// A restore first backs up the current database, so it can always be undone.
// Stop the app (npm run dev) before restoring.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BACKUP_DIR = path.join(root, "backups");

// DATABASE_URL="file:./dev.db" is relative to the prisma folder, as Prisma reads it.
export function databasePath() {
  let url = process.env.DATABASE_URL;
  const envFile = path.join(root, ".env");
  if (!url && fs.existsSync(envFile)) {
    const line = fs.readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => l.trim().startsWith("DATABASE_URL"));
    if (line) url = line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  }
  url = url || "file:./dev.db";
  if (!url.startsWith("file:")) throw new Error(`Only SQLite file databases can be backed up (DATABASE_URL=${url}).`);
  return path.resolve(path.join(root, "prisma"), url.slice("file:".length));
}

const stamp = () => new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");

export function backupDatabase(label = "") {
  const db = databasePath();
  if (!fs.existsSync(db)) return null;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const target = path.join(BACKUP_DIR, `${path.basename(db, ".db")}-${stamp()}${label ? "-" + label : ""}.db`);
  fs.copyFileSync(db, target);
  return target;
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith(".db")).map((f) => path.join(BACKUP_DIR, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
}

function restoreDatabase(choice) {
  const all = listBackups();
  let source;
  if (choice) {
    source = [choice, path.join(BACKUP_DIR, choice), path.join(BACKUP_DIR, choice + ".db")].map((p) => path.resolve(root, p)).find((p) => fs.existsSync(p));
    if (!source) throw new Error(`Backup not found: ${choice}. Run "npm run db:backups" to see the backups.`);
  } else {
    source = all.find((f) => !f.endsWith("-before-restore.db")) ?? all[0];
    if (!source) throw new Error("No backups yet. Make one with: npm run db:backup");
  }
  const safety = backupDatabase("before-restore");
  fs.copyFileSync(source, databasePath());
  return { source, safety };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const [cmd, arg] = process.argv.slice(2);
    if (cmd === "--restore") {
      const { source, safety } = restoreDatabase(arg);
      console.log(`Restored ${path.relative(root, source)}`);
      if (safety) console.log(`The previous database was saved as ${path.relative(root, safety)}`);
    } else if (cmd === "--list") {
      const all = listBackups();
      console.log(all.length ? all.map((f) => `${path.relative(root, f)}  (${(fs.statSync(f).size / 1024).toFixed(0)} KB)`).join("\n") : "No backups yet.");
    } else {
      const target = backupDatabase();
      console.log(target ? `Backup saved: ${path.relative(root, target)}` : "No database yet: run npm run setup first.");
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
