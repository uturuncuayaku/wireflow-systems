/**
 * @file src/tests/helpers/worker-db.ts
 * @description Worker-slot PrismaClient factory and TRUNCATE CASCADE reset helper.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const DEFAULT_BASE_URL =
  "postgresql://wireflow:wireflow_dev@localhost:5432/wireflow_test?schema=public";

function buildSchemaUrl(baseUrl: string, schemaName: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  return url.toString();
}

export function getWorkerSchemaName(fileKey: string): string {
  const rawList = process.env.VITEST_WORKER_SCHEMAS;
  const schemas: string[] = rawList
    ? JSON.parse(rawList)
    : ["vitest_worker_1"];

  // VITEST_POOL_ID is strictly bounded to 1..maxWorkers and reused across files,
  // whereas VITEST_WORKER_ID can keep incrementing past maxWorkers.
  const workerHint =
    process.env.VITEST_POOL_ID ?? process.env.VITEST_WORKER_ID ?? fileKey;
  const numericId = Number(workerHint);
  const idx =
    Number.isInteger(numericId) && numericId > 0
      ? (numericId - 1) % schemas.length
      : createHash("sha256").update(String(workerHint)).digest().readUInt32BE(0) %
        schemas.length;

  return schemas[idx];
}

export function createWorkerPrismaClient(fileKey: string): {
  schemaName: string;
  databaseUrl: string;
  prisma: PrismaClient;
} {
  const baseUrl = process.env.VITEST_DB_BASE_URL ?? DEFAULT_BASE_URL;
  const schemaName = getWorkerSchemaName(fileKey);
  const databaseUrl = buildSchemaUrl(baseUrl, schemaName);

  process.env.DATABASE_URL = databaseUrl;

  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });

  return { schemaName, databaseUrl, prisma };
}

export async function resetWorkerSchemaData(
  prisma: PrismaClient,
  schemaName: string
): Promise<void> {
  if (!/^vitest_worker_\d+$/.test(schemaName)) {
    throw new Error(`Refusing to truncate unexpected schema: ${schemaName}`);
  }

  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "${schemaName}"."ConsumedPkceAttempt",
      "${schemaName}"."Share",
      "${schemaName}"."AssetRef",
      "${schemaName}"."Document",
      "${schemaName}"."User"
    RESTART IDENTITY CASCADE;
  `);
}
