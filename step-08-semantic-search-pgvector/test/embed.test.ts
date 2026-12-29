// Step 08 instruction 4: embeddings, splitting a policy into passages, and loading them.
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { describe, expect, it, vi } from "vitest";
import { embedCompany } from "../db/embed-company";
import { seedCompany } from "../db/seed-company";
import noorReturns from "../policies/noor-traders/returns.md?raw";
import { companyTransaction, withDb } from "../src/db";
import { createEmbedder, DIMENSIONS, testEmbedder, WORKERS_AI_MODEL, workersAiEmbedder } from "../src/embed";
import { splitPolicy } from "../src/policies";

const good = Array<number>(DIMENSIONS).fill(0.5);
const similarity = (a: number[], b: number[]) => {
  const dot = (x: number[], y: number[]) => x.reduce((sum, value, i) => sum + value * y[i], 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};

describe("the embedder", () => {
  it("uses the test embedder here, and refuses a value it doesn't know", () => {
    expect(createEmbedder(env).model).toBe("test-embedder-v1");
    expect(createEmbedder({ ...env, EMBEDDER: "workers-ai" }).model).toBe(WORKERS_AI_MODEL);
    expect(() => createEmbedder({ ...env, EMBEDDER: "" })).toThrow('EMBEDDER must be "workers-ai" or "test"');
  });

  it("sends at most 100 texts at a time, and keeps their order", async () => {
    const run = vi.fn(async (text: string[]) => ({ data: text.map((t) => [Number(t), ...good.slice(1)]) }));
    const vectors = await workersAiEmbedder(run).embed(Array.from({ length: 250 }, (_, n) => String(n)));
    expect(run.mock.calls.map(([text]) => text.length)).toEqual([100, 100, 50]);
    expect(vectors.map((vector) => vector[0])).toEqual(Array.from({ length: 250 }, (_, n) => n));
  });

  it.each([
    ["1,023 numbers", { data: [good.slice(1)] }, "must be 1024 numbers, not 1023"],
    ["a number that isn't one", { data: [[NaN, ...good.slice(1)]] }, "must be 1024 numbers"],
    ["one embedding too few", { data: [] }, "0 embeddings for 1 texts"],
    ["no data at all", {}, "no embeddings for 1 texts"],
  ])("fails loudly on %s", async (_, answer, message) => {
    await expect(workersAiEmbedder(async () => answer).embed(["a rule"])).rejects.toThrow(message);
  });

  it("has a test embedder that always gives the same answer, and knows a few synonyms", async () => {
    const [question, rule, other] = await testEmbedder.embed(["Can I give back an unsealed box?", "Opened items cannot be returned.", "Payment is due."]);
    expect(await testEmbedder.embed(["Can I give back an unsealed box?"])).toEqual([question]);
    expect(similarity(question, rule)).toBeGreaterThan(0.3);
    expect(similarity(question, other)).toBeLessThan(0.1);
  });
});

describe("splitting a policy", () => {
  it("makes one passage per numbered rule, with its line in the document", () => {
    const { title, passages } = splitPolicy(noorReturns);
    expect(title).toBe("Returns policy");
    expect(passages).toHaveLength(4);
    expect(passages[1]).toEqual({ line: 4, content: "Opened items cannot be returned." });
    // The citation is only useful if that line really holds the rule.
    for (const { line, content } of passages) expect(noorReturns.split(/\r?\n/)[line - 1]).toContain(content);
  });

  it("joins a rule that goes on to the next line, and leaves out other text", () => {
    const { passages } = splitPolicy("# Returns\r\nAn introduction.\r\n\r\n1. Opened items\r\n   cannot be returned.\r\n\r\nA note.\r\n2) Keep the invoice.");
    expect(passages).toEqual([
      { line: 4, content: "Opened items cannot be returned." },
      { line: 8, content: "Keep the invoice." },
    ]);
  });

  it.each([
    ["1. A rule", "needs a title"],
    ["# Returns\nNo rules here.", "no numbered rules"],
  ])("refuses %j", (text, message) => {
    expect(() => splitPolicy(text)).toThrow(message);
  });
});

it("loads a company's policies and products, and replaces them the second time", async () => {
  const org = `org_embed_${crypto.randomUUID()}`;
  const load = (text: string) =>
    withDb(env.TEST_OWNER_URL, (db) => embedCompany(db, org, [{ documentId: "returns", text }], testEmbedder));
  const read = <T extends object>(sql: string) =>
    withDb(env.HYPERDRIVE.connectionString, (db: Client) => companyTransaction(db, org, async () => (await db.query<T>(sql)).rows));

  await withDb(env.TEST_OWNER_URL, (db) => seedCompany(db, org));
  expect(await load(noorReturns)).toEqual({ documents: [{ documentId: "returns", passages: 4 }], products: 13 });
  expect(await read("SELECT count(*)::int AS missing FROM products WHERE description_embedding_model IS DISTINCT FROM 'test-embedder-v1'")).toEqual([{ missing: 0 }]);

  await load("# Returns policy\n\n1. Everything can be returned.");
  expect(await read("SELECT line, content, embedding_model FROM policy_passages")).toEqual([
    { line: 3, content: "Everything can be returned.", embedding_model: "test-embedder-v1" },
  ]);
});
