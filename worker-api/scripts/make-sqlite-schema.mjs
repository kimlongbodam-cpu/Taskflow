// Derive the D1 (SQLite) Prisma schema from the canonical Postgres schema in backend/.
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8");
let out = src
  .replace(/generator client \{[\s\S]*?\n\}/, `generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["driverAdapters", "queryCompiler"]
  output          = "../generated/prisma"
}`)
  .replace(/datasource db \{[\s\S]*?\n\}/, `datasource db {
  provider = "sqlite"
  url      = "file:./dev.db"
}`)
  .replace(/\s@db\.[A-Za-z]+(\([^)]*\))?/g, "")
  // SQLite has no scalar lists: store string arrays as JSON.
  .replace(/String\[\] @default\(\[\]\)/g, 'Json     @default("[]")');
writeFileSync(new URL("../prisma/schema.prisma", import.meta.url), out);
console.log("wrote prisma/schema.prisma");
