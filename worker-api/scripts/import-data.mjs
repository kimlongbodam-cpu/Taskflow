// Usage: node scripts/import-data.mjs <baseUrl> <token> [data/export.json]
import { readFileSync } from "node:fs";
const [base, token, from = "", file = "data/export.json"] = process.argv.slice(2);
let started = !from;
const SKIP = new Set(["refreshToken", "idempotencyKey", "outboxEvent"]);
for (const t of JSON.parse(readFileSync(file, "utf8"))) {
  if (t.model === from) started = true;
  if (!started || SKIP.has(t.model) || !t.rows.length) continue;
  for (let i = 0; i < t.rows.length; i += 20) {
    const res = await fetch(`${base}/__import`, { method: "POST", headers: { "content-type": "application/json", "x-import-token": token }, body: JSON.stringify({ ...t, rows: t.rows.slice(i, i + 20) }) });
    const body = await res.text();
    if (!res.ok) { console.error(t.model, res.status, body.slice(0, 500)); process.exit(1); }
  }
  console.log(t.model, t.rows.length);
}
