// Step 08 instruction 3: the tables for search by meaning.
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { beforeAll, expect, it } from "vitest";
import { companyTransaction, withDb } from "../src/db";

const RABIA = `org_rabia_${crypto.randomUUID()}`;
const NOOR = `org_noor_${crypto.randomUUID()}`;

// A vector of 1,024 numbers that starts with these two. The rest are 0, so we can draw it as an arrow.
const arrow = (x: number, y: number) => `[${[x, y, ...Array(1022).fill(0)].join(",")}]`;

const as = <T>(orgId: string, work: (db: Client) => Promise<T>) =>
  withDb(env.HYPERDRIVE.connectionString, (db) => companyTransaction(db, orgId, () => work(db)));

const addPassage = (db: Client, orgId: string, line: number, content: string, embedding: string) =>
  db.query("INSERT INTO policy_passages VALUES ($1, 'returns', $2, $3, $4::vector, 'test')", [orgId, line, content, embedding]);

beforeAll(async () => {
  await as(RABIA, async (db) => {
    await db.query("INSERT INTO policy_documents (org_id, document_id, title) VALUES ($1, 'returns', 'Returns policy')", [RABIA]);
    await addPassage(db, RABIA, 1, "near", arrow(9, 1));
    await addPassage(db, RABIA, 2, "far", arrow(1, 9));
  });
});

it("puts the passage nearest to the question first", async () => {
  // No company in the query, on purpose: row-level security keeps the search in one company.
  const search = (orgId: string) =>
    as(orgId, async (db) => {
      const { rows } = await db.query(
        "SELECT content, round((1 - (embedding <=> $1::vector))::numeric, 2)::float8 AS similarity FROM policy_passages ORDER BY embedding <=> $1::vector LIMIT 3",
        [arrow(8, 2)],
      );
      return rows;
    });
  expect(await search(RABIA)).toEqual([
    { content: "near", similarity: 0.99 },
    { content: "far", similarity: 0.35 },
  ]);
  expect(await search(NOOR)).toEqual([]);
});

it("refuses an embedding that doesn't have 1,024 numbers", async () => {
  await expect(as(RABIA, (db) => addPassage(db, RABIA, 3, "short", "[1,2,3]"))).rejects.toThrow("expected 1024 dimensions, not 3");
});

it("refuses a passage for a document the company doesn't have", async () => {
  // Rabia's company has a "returns" document. Noor's doesn't, and can't borrow it.
  await expect(as(NOOR, (db) => addPassage(db, NOOR, 1, "borrowed", arrow(1, 1)))).rejects.toThrow("violates foreign key constraint");
});

it("deletes a document's passages with it", async () => {
  await as(RABIA, async (db) => {
    await db.query("INSERT INTO policy_documents (org_id, document_id, title) VALUES ($1, 'old', 'Old policy')", [RABIA]);
    await db.query("INSERT INTO policy_passages VALUES ($1, 'old', 1, 'old rule', $2::vector, 'test')", [RABIA, arrow(1, 1)]);
    await db.query("DELETE FROM policy_documents WHERE org_id = $1 AND document_id = 'old'", [RABIA]);
    expect((await db.query("SELECT 1 FROM policy_passages WHERE org_id = $1 AND document_id = 'old'", [RABIA])).rowCount).toBe(0);
  });
});

it("describes every sample product", async () => {
  const missing = await withDb(env.TEST_OWNER_URL, (db) =>
    db.query("SELECT name FROM products WHERE org_id = 'org_demo' AND description IS NULL"),
  );
  expect(missing.rows).toEqual([]);
});
