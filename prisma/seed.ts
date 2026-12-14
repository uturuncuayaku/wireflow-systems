/**
 * @file prisma/seed.ts
 * @description Idempotent database seed script using Prisma upsert for baseline Wireflow / Wireflow users, documents, and shares.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Upsert seeded users idempotently (no destructive deleteMany)
  const alice = await prisma.user.upsert({
    where: { id: "user-alice" },
    update: { name: "Alice Johnson", email: "alice@wireflow.local" },
    create: {
      id: "user-alice",
      name: "Alice Johnson",
      email: "alice@wireflow.local",
    },
  });

  const bob = await prisma.user.upsert({
    where: { id: "user-bob" },
    update: { name: "Bob Smith", email: "bob@wireflow.local" },
    create: {
      id: "user-bob",
      name: "Bob Smith",
      email: "bob@wireflow.local",
    },
  });

  const charlie = await prisma.user.upsert({
    where: { id: "user-charlie" },
    update: { name: "Charlie Davis", email: "charlie@wireflow.local" },
    create: {
      id: "user-charlie",
      name: "Charlie Davis",
      email: "charlie@wireflow.local",
    },
  });

  // 1. Alice Doc 1: Welcome to Wireflow Docs
  const doc1Content = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Welcome to Wireflow Docs" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "This is a collaborative document editor built for Wireflow LLC. You can create, edit, and share documents with your team.",
              },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Core Capabilities" }],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", marks: [{ type: "bold" }], text: "Rich Text Editing" },
                      { type: "text", text: " — Bold, italic, underline, headings, and lists." },
                    ],
                  },
                ],
              },
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", marks: [{ type: "bold" }], text: "File Import" },
                      { type: "text", text: " — Convert .txt and .md files into live drafts." },
                    ],
                  },
                ],
              },
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", marks: [{ type: "bold" }], text: "Access Control" },
                      { type: "text", text: " — Share documents with Viewer vs Editor permissions." },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
  const doc1 = await prisma.document.upsert({
    where: { id: "doc-alice-welcome" },
    update: { title: "Welcome to Wireflow Docs", content: doc1Content, ownerId: alice.id },
    create: {
      id: "doc-alice-welcome",
      title: "Welcome to Wireflow Docs",
      content: doc1Content,
      ownerId: alice.id,
    },
  });

  // 2. Alice Doc 2: Product Strategy & Guidelines
  const docAlice2Content = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Product Strategy & Team Principles" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Our core mission is delivering rapid, AI-native internal tools with clear scope and uncompromising quality.",
              },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Guiding Principles" }],
          },
          {
            type: "orderedList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Prioritize depth in critical workflows over superficial breadth." }] }],
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Maintain strict type safety and zero-downtime database migrations." }] }],
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Design intuitive interfaces matching Wireflow's dark aesthetic." }] }],
              },
            ],
          },
        ],
      });
  const docAlice2 = await prisma.document.upsert({
    where: { id: "doc-alice-strategy" },
    update: { title: "Product Strategy & Guidelines", content: docAlice2Content, ownerId: alice.id },
    create: {
      id: "doc-alice-strategy",
      title: "Product Strategy & Guidelines",
      content: docAlice2Content,
      ownerId: alice.id,
    },
  });

  // 3. Bob Doc: Project Roadmap Q1
  const doc2Content = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Project Roadmap — Q1 2027" }],
          },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Key milestones and deliverables for the engineering team." },
            ],
          },
          {
            type: "orderedList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Scaffolding & DB Schema completion" }] }],
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "File upload (.txt/.md) parser integration" }] }],
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Vercel production verification" }] }],
              },
            ],
          },
        ],
      });
  const doc2 = await prisma.document.upsert({
    where: { id: "doc-bob-roadmap" },
    update: { title: "Project Roadmap Q1", content: doc2Content, ownerId: bob.id },
    create: {
      id: "doc-bob-roadmap",
      title: "Project Roadmap Q1",
      content: doc2Content,
      ownerId: bob.id,
    },
  });

  // 4. Charlie Doc: Design Feedback & UI System
  const docCharlieContent = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Design System & UI Notes" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Review of the Wireflow website design tokens: background swirl canvas, sky blue highlights (#97c2f8), and slide-out persona drawer.",
              },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Feedback Summary" }],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Canvas waves maintain 60 FPS performance." }] }],
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Glassmorphism cards provide strong visual contrast." }] }],
              },
            ],
          },
        ],
      });
  const docCharlie = await prisma.document.upsert({
    where: { id: "doc-charlie-design" },
    update: { title: "Design System & UX Feedback", content: docCharlieContent, ownerId: charlie.id },
    create: {
      id: "doc-charlie-design",
      title: "Design System & UX Feedback",
      content: docCharlieContent,
      ownerId: charlie.id,
    },
  });

  // Upsert shares idempotently on composite unique key
  const shares = [
    { documentId: doc1.id, userId: bob.id, permission: "editor" },
    { documentId: doc1.id, userId: charlie.id, permission: "viewer" },
    { documentId: docAlice2.id, userId: bob.id, permission: "viewer" },
    { documentId: doc2.id, userId: alice.id, permission: "viewer" },
    { documentId: doc2.id, userId: charlie.id, permission: "viewer" },
    { documentId: docCharlie.id, userId: alice.id, permission: "editor" },
    { documentId: docCharlie.id, userId: bob.id, permission: "editor" },
  ];

  for (const s of shares) {
    await prisma.share.upsert({
      where: { documentId_userId: { documentId: s.documentId, userId: s.userId } },
      update: { permission: s.permission },
      create: s,
    });
  }

  console.log("✅ Seeded users:", [alice.name, bob.name, charlie.name]);
  console.log("✅ Seeded documents across all 3 personas: 4 documents total");
  console.log("✅ Seeded shares: 7");
  console.log("🎉 Database seeding complete!");
}

main()
  .catch((e) => {
    console.error("❌ Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
