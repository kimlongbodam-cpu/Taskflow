// Helpers for the Node scripts that prepare data in D1 through wrangler.
import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Must match src/auth.ts.
const ITERATIONS = 30_000;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
  return `pbkdf2-sha256$${ITERATIONS}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export const uuid = () => randomUUID();

/** SQL literal for strings, numbers, booleans and null. */
export function q(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** `--remote` targets the deployed database; the default is the local one used by `npm run dev`. */
export function target(argv) {
  return argv.includes("--remote") ? "--remote" : "--local";
}

function wrangler(args) {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

/** Runs one read query and returns its rows. */
export function query(sql, where) {
  const out = wrangler(["d1", "execute", "teamflow", where, "--json", "--command", sql]);
  const parsed = JSON.parse(out.slice(out.indexOf("[")));
  return parsed[0]?.results ?? [];
}

/** Executes a list of statements from a file (kept out of git). */
export function execute(statements, where, file) {
  const path = join(ROOT, file);
  writeFileSync(path, statements.join(";\n") + ";\n");
  wrangler(["d1", "execute", "teamflow", where, "--file", path, "-y"]);
}

export function searchable(...parts) {
  return parts.filter(Boolean).join("\n").toLocaleLowerCase("vi");
}
