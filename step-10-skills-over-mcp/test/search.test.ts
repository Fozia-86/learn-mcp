// Step 08 instruction 5: search that cites its source or abstains, in one company only.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { embedCompany } from "../db/embed-company";
import { seedCompany } from "../db/seed-company";
import megaDiscounts from "../policies/mega-mart/discounts.md?raw";
import megaReturns from "../policies/mega-mart/returns.md?raw";
import noorDiscounts from "../policies/noor-traders/discounts.md?raw";
import noorReturns from "../policies/noor-traders/returns.md?raw";
import { withDb } from "../src/db";
import { testEmbedder } from "../src/embed";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";
import type { User } from "./two-companies";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
let noor: User;
let mega: User; // here in the shared database too, so only the company keeps them apart
let empty: User;

beforeAll(async () => {
  noor = await signUpAndConnect("Noor");
  mega = await signUpAndConnect("Mega");
  empty = await signUpAndConnect("Empty");
  await withDb(env.TEST_OWNER_URL, async (db) => {
    for (const [user, discounts, returns] of [[noor, noorDiscounts, noorReturns], [mega, megaDiscounts, megaReturns]] as const) {
      await seedCompany(db, user.orgId);
      await embedCompany(db, user.orgId, [{ documentId: "discounts", text: discounts }, { documentId: "returns", text: returns }], testEmbedder);
    }
  });
});

const search = async (question: string, user: User) => (await callTool("search_sales_policy", { question }, user.token)).structuredContent;

describe("search_sales_policy", () => {
  it("finds the rule from other words, and says where it is", async () => {
    const { abstained, passages } = await search("Will you take back an unsealed box?", noor);
    expect(abstained).toBe(false);
    expect(passages.length).toBeLessThanOrEqual(3);
    expect(passages[0]).toMatchObject({ document: "Returns policy", documentId: "returns", line: 4, content: "Opened items cannot be returned." });
  });

  it("abstains when the policies don't cover the question", async () => {
    const result = await callTool("search_sales_policy", { question: "Who won the cricket match?" }, noor.token);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ abstained: true, passages: [] });
    expect(result.content[0].text).toContain("don't cover");
  });

  it("abstains for a company with no documents", async () => {
    expect(await search("Can opened items be returned?", empty)).toMatchObject({ abstained: true, passages: [] });
  });

  it("answers each company from its own rules only", async () => {
    const question = "How much discount can a new customer get?";
    const [ours, theirs] = [await search(question, noor), await search(question, mega)];
    expect(ours.passages[0].content).toContain("up to 5%");
    expect(theirs.passages[0].content).toContain("up to 15%");
    // Every passage must be a line of the company's own files.
    for (const { content } of ours.passages) expect(noorDiscounts + noorReturns).toContain(content);
    for (const { content } of theirs.passages) expect(megaDiscounts + megaReturns).toContain(content);
  });

  it("never compares the question with another model's embeddings", async () => {
    await withDb(env.TEST_OWNER_URL, (db) => db.query("UPDATE policy_passages SET embedding_model = 'old-model' WHERE org_id = $1 AND document_id = 'returns'", [mega.orgId]));
    const { passages } = await search("Can opened items be returned?", mega);
    expect(passages.filter((p: { documentId: string }) => p.documentId === "returns")).toEqual([]);
  });
});

describe("find_products", () => {
  it("finds a product by what it is, best first", async () => {
    const { products } = (await callTool("find_products", { description: "sweetener from bees", limit: 3 }, noor.token)).structuredContent;
    expect(products).toHaveLength(3);
    expect(products[0].name).toBe("Honey 500g");
    expect(products[0].similarity).toBeGreaterThan(products[1].similarity);
  });
});

it("says the search is unavailable when the model fails, and never guesses", async () => {
  const embed = vi.spyOn(testEmbedder, "embed").mockRejectedValue(new Error("secret detail"));
  try {
    for (const [tool, args] of [["search_sales_policy", { question: "Any discount?" }], ["find_products", { description: "tea" }]] as const) {
      const result = await callTool(tool, args, noor.token);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("didn't answer");
      expect(result.content[0].text).not.toContain("secret detail");
    }
  } finally {
    embed.mockRestore();
  }
});
