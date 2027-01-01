// Measures search by meaning with a fixed set of questions. Used by npm run
// eval:retrieval (the real model) and test/retrieval.test.ts (the test embedder, in CI).
//
// It loads the policy files for made-up companies, asks every question with the
// server's own query, and then undoes everything. So it needs no company ID, and it
// never changes a real company's documents.
import type { Client } from "pg";
import { companyTransaction } from "../src/db.ts";
import { type Embedder, toVector } from "../src/embed.ts";
import { embedPassages, type FoundPassage, nearestPassages, savePolicy, splitPolicy } from "../src/policies.ts";

export type Policies = Record<string, { documentId: string; text: string }[]>; // by company
export interface Question {
  company: string;
  question: string;
  expected: string; // "returns:4" is line 4 of returns.md; "abstain" is not covered
}
export interface Answer extends Question {
  nearest: FoundPassage[]; // up to three, before the threshold
}

class Undo extends Error {}
async function inThrowawayCompany(db: Client, name: string, work: (orgId: string) => Promise<void>): Promise<void> {
  const orgId = `eval_${name}_${crypto.randomUUID()}`;
  await companyTransaction(db, orgId, async () => {
    await work(orgId);
    throw new Undo(); // companyTransaction answers with a ROLLBACK
  }).catch((error) => {
    if (!(error instanceof Undo)) throw error;
  });
}

export async function askAll(db: Client, embedder: Embedder, policies: Policies, questions: Question[]): Promise<Answer[]> {
  const asked = await embedder.embed(questions.map((q) => q.question));
  const answers: Answer[] = [];
  for (const [company, files] of Object.entries(policies)) {
    const documents: { documentId: string; policy: Parameters<typeof savePolicy>[3] }[] = [];
    for (const { documentId, text } of files) {
      const { title, passages } = splitPolicy(text);
      documents.push({ documentId, policy: { title, passages, embeddings: await embedPassages(embedder, title, passages), model: embedder.model } });
    }
    await inThrowawayCompany(db, company, async (orgId) => {
      for (const { documentId, policy } of documents) await savePolicy(db, orgId, documentId, policy);
      for (const [n, question] of questions.entries()) {
        if (question.company === company) answers.push({ ...question, nearest: await nearestPassages(db, orgId, asked[n], embedder.model) });
      }
    });
  }
  if (answers.length !== questions.length) throw new Error("A question names a company that has no policies.");
  return answers;
}

// What the tool would return at this threshold, and whether that is right.
export function isRight({ expected, nearest }: Answer, threshold: number): boolean {
  const returned = nearest.filter((passage) => passage.similarity >= threshold);
  if (expected === "abstain") return returned.length === 0;
  return returned.some((passage) => `${passage.documentId}:${passage.line}` === expected);
}

export function score(answers: Answer[], threshold: number) {
  const right = (group: Answer[]) => group.filter((answer) => isRight(answer, threshold)).length;
  const covered = answers.filter((answer) => answer.expected !== "abstain");
  const offTopic = answers.filter((answer) => answer.expected === "abstain");
  return { found: right(covered), covered: covered.length, abstained: right(offTopic), offTopic: offTopic.length };
}

// ---------- The trial: product codes, by meaning and by words ----------

export interface CodeTrial {
  products: { name: string; description: string }[];
  questions: { question: string; expected: string }[];
}

// The place of the right product in each list: 1 is first, 0 is not in the top three.
export async function tryProductCodes(db: Client, embedder: Embedder, { products, questions }: CodeTrial) {
  const embeddings = await embedder.embed(products.map((p) => `${p.name}: ${p.description}`));
  const asked = await embedder.embed(questions.map((q) => q.question));
  const results: { question: string; byMeaning: number; byWords: number }[] = [];
  await inThrowawayCompany(db, "codes", async (orgId) => {
    await db.query("INSERT INTO categories (org_id, name) VALUES ($1, 'Filters')", [orgId]);
    await db.query(
      `INSERT INTO products (org_id, category_id, name, price, description, description_embedding, description_embedding_model)
       SELECT $1, (SELECT category_id FROM categories WHERE org_id = $1), name, 100, description, embedding::vector, $5
         FROM unnest($2::text[], $3::text[], $4::text[]) AS p (name, description, embedding)`,
      [orgId, products.map((p) => p.name), products.map((p) => p.description), embeddings.map(toVector), embedder.model],
    );
    const place = async (expected: string, sql: string, value: string) => {
      const { rows } = await db.query<{ name: string }>(sql, [orgId, value]);
      return rows.findIndex((row) => row.name === expected) + 1;
    };
    for (const [n, { question, expected }] of questions.entries()) {
      results.push({
        question,
        byMeaning: await place(expected, "SELECT name FROM products WHERE org_id = $1 ORDER BY description_embedding <=> $2::vector, product_id LIMIT 3", toVector(asked[n])),
        // Postgres's own search by words. "|" is OR: any word of the question may match.
        byWords: await place(
          expected,
          `SELECT name FROM products, (SELECT replace(plainto_tsquery('english', $2)::text, '&', '|')::tsquery AS words) AS q
            WHERE org_id = $1 AND to_tsvector('english', name || ' ' || description) @@ words
            ORDER BY ts_rank(to_tsvector('english', name || ' ' || description), words) DESC, product_id LIMIT 3`,
          question,
        ),
      });
    }
  });
  return results;
}
