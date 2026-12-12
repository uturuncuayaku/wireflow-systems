/**
 * @file src/tests/helpers/schema-isolation.ts
 * @description Per-file PostgreSQL schema isolation helper for parallel Vitest execution.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

export function buildIsolatedDatabaseUrl(baseUrl: string, namespace: string): string {
  const safeSuffix = createHash("sha256")
    .update(namespace)
    .digest("hex")
    .slice(0, 12);
  const schemaName = `vitest_${safeSuffix}`;

  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);

  return url.toString();
}

export function getSchemaName(isolatedUrl: string): string {
  return new URL(isolatedUrl).searchParams.get("schema") ?? "public";
}

export async function initIsolatedSchema(
  baseUrl: string,
  namespace: string
): Promise<{ databaseUrl: string; schemaName: string; prisma: PrismaClient }> {
  const databaseUrl = buildIsolatedDatabaseUrl(baseUrl, namespace);
  const schemaName = getSchemaName(databaseUrl);

  execSync("npx prisma db push --skip-generate", {
    stdio: "pipe",
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
    },
  });

  const prisma = new PrismaClient({
    datasources: {
      db: { url: databaseUrl },
    },
  });

  return { databaseUrl, schemaName, prisma };
}

export async function dropIsolatedSchema(
  baseUrl: string,
  schemaName: string,
  prisma: PrismaClient
): Promise<void> {
  await prisma.$disconnect();

  const adminPrisma = new PrismaClient({
    datasources: {
      db: { url: baseUrl },
    },
  });

  try {
    await adminPrisma.$executeRawUnsafe(
      `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE;`
    );
  } finally {
    await adminPrisma.$disconnect();
  }
}
