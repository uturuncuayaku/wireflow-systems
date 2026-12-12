/**
 * @file src/tests/global-setup.ts
 * @description Vitest globalSetup hook provisioning and tearing down pre-pushed worker schemas in wireflow_test.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const DEFAULT_BASE_URL =
  "postgresql://wireflow:wireflow_dev@localhost:5432/wireflow_test?schema=public";

const WORKER_SCHEMA_COUNT = Number(process.env.VITEST_DB_SCHEMAS ?? "8");

function schemaNameForSlot(slot: number): string {
  return `vitest_worker_${slot}`;
}

function buildSchemaUrl(baseUrl: string, schemaName: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  return url.toString();
}

export default async function setup(): Promise<() => Promise<void>> {
  const baseUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_BASE_URL;
  const schemas: string[] = [];

  for (let i = 1; i <= WORKER_SCHEMA_COUNT; i++) {
    const schemaName = schemaNameForSlot(i);
    const schemaUrl = buildSchemaUrl(baseUrl, schemaName);
    schemas.push(schemaName);

    execSync("npx prisma db push --skip-generate", {
      stdio: "pipe",
      env: {
        ...process.env,
        DATABASE_URL: schemaUrl,
      },
    });
  }

  process.env.VITEST_WORKER_SCHEMAS = JSON.stringify(schemas);
  process.env.VITEST_DB_BASE_URL = baseUrl;

  return async function teardown() {
    const adminPrisma = new PrismaClient({
      datasources: { db: { url: baseUrl } },
    });

    try {
      for (const schemaName of schemas) {
        if (!/^vitest_worker_\d+$/.test(schemaName)) {
          throw new Error(`Refusing to drop unexpected schema: ${schemaName}`);
        }
        await adminPrisma.$executeRawUnsafe(
          `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE;`
        );
      }
    } finally {
      await adminPrisma.$disconnect();
    }
  };
}
