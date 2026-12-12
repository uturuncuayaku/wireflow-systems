/**
 * @file src/app/api/users/route.ts
 * @description Next.js App Router API handler for listing workspace users.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSeeded } from "@/lib/seedHelper";

export async function GET() {
  try {
    await ensureSeeded(prisma);

    const users = await prisma.user.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            ownedDocuments: true,
            shares: true,
          },
        },
      },
    });
    return NextResponse.json(users);
  } catch (error: any) {
    console.error("Error fetching users:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch users",
        details: error?.message || String(error),
      },
      { status: 500 }
    );
  }
}
