// Step 08 instruction 7: the question set, on every run and in CI, with the test
// embedder. It can't tell how good the real model is (npm run eval:retrieval does that).
// It catches a change that breaks the search: the query, the splitting, the threshold,
// a policy file whose lines moved.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { askAll, isRight, type Policies, type Question, score, tryProductCodes } from "../evals/measure";
import codes from "../evals/product-codes.json";
import questions from "../evals/retrieval.json";
import { withDb } from "../src/db";
import { testEmbedder } from "../src/embed";

const files = import.meta.glob("../policies/*/*.md", { eager: true, query: "?raw", import: "default" });
const policies: Policies = {};
for (const [file, text] of Object.entries(files)) {
  const [company, name] = file.split("/").slice(-2);
  (policies[company] ??= []).push({ documentId: name.replace(/\.md$/, ""), text });
}

it("finds the right rule in the top three, and abstains when it should", async () => {
  const answers = await withDb(env.TEST_OWNER_URL, (db) => askAll(db, testEmbedder, policies, questions as Question[]));
  const { found, covered, abstained, offTopic } = score(answers, testEmbedder.threshold);
  const wrong = answers.filter((answer) => !isRight(answer, testEmbedder.threshold)).map((answer) => answer.question);
  expect({ covered, offTopic }).toEqual({ covered: 10, offTopic: 2 });
  // What the test embedder reaches today. It is only a word matcher, so it misses three.
  // Never lower these numbers to make a change pass: find out what the change broke.
  expect(found, `wrong: ${wrong.join(" | ")}`).toBeGreaterThanOrEqual(7);
  expect(abstained, `wrong: ${wrong.join(" | ")}`).toBe(2);
});

it("leaves nothing behind in the database", async () => {
  const left = await withDb(env.TEST_OWNER_URL, (db) => db.query("SELECT 1 FROM policy_documents WHERE org_id LIKE 'eval_%'"));
  expect(left.rows).toEqual([]);
});

it("finds a product code by words", async () => {
  const results = await withDb(env.TEST_OWNER_URL, (db) => tryProductCodes(db, testEmbedder, codes));
  expect(results.map((result) => result.byWords)).toEqual([1, 1, 1]);
});
