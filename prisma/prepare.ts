/**
 * @file prisma/prepare.ts
 * @description Synchronizes .env DATABASE_URL and configures Prisma datasource provider for PostgreSQL or SQLite.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import fs from "fs";
import path from "path";

const schemaPath = path.join(process.cwd(), "prisma", "schema.prisma");
const envPath = path.join(process.cwd(), ".env");
let schema = fs.readFileSync(schemaPath, "utf8");

function readEnvDatabaseUrl(): string {
  if (!fs.existsSync(envPath)) return "";
  const content = fs.readFileSync(envPath, "utf8");
  const match = content.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
  return match ? match[1].trim() : "";
}

let databaseUrl =
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  readEnvDatabaseUrl() ||
  "";

if (!databaseUrl) {
  databaseUrl = "postgresql://wireflow:wireflow_dev@localhost:5432/wireflow?schema=editor";
  process.env.DATABASE_URL = databaseUrl;
}

if (!fs.existsSync(envPath)) {
  fs.writeFileSync(envPath, `DATABASE_URL="${databaseUrl}"\n`, "utf8");
}

console.log(
  `🔑 Using DATABASE_URL=${
    databaseUrl.startsWith("postgres") ? "postgres://[secured]" : databaseUrl
  }`
);

if (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://")) {
  console.log("⚡ Detected PostgreSQL DATABASE_URL. Configuring Prisma for PostgreSQL...");
  schema = schema.replace(/provider\s*=\s*"sqlite"/g, 'provider = "postgresql"');
} else {
  console.log("📁 Detected SQLite DATABASE_URL. Configuring Prisma for SQLite...");
  schema = schema.replace(/provider\s*=\s*"postgresql"/g, 'provider = "sqlite"');
}

fs.writeFileSync(schemaPath, schema, "utf8");
console.log("✅ prisma/schema.prisma updated successfully.");
