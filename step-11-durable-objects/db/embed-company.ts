// Loads one company's policy documents and gives its products their embeddings.
// Used by scripts/embed.ts and the tests.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";
import { companyTransaction } from "../src/db.ts";
import { type Embedder, toVector } from "../src/embed.ts";
import { embedPassages, savePolicy, splitPolicy } from "../src/policies.ts";

export interface PolicyFile {
  documentId: string; // the file's name: returns.md is "returns"
  text: string;
}

export function readPolicies(folder: string): PolicyFile[] {
  const files = readdirSync(folder).filter((name) => name.endsWith(".md")).sort();
  if (!files.length) throw new Error(`${folder} has no .md files.`);
  return files.map((name) => ({ documentId: path.basename(name, ".md"), text: readFileSync(path.join(folder, name), "utf8") }));
}

export async function embedCompany(db: Client, orgId: string, files: PolicyFile[], embedder: Embedder) {
  // Ask the model first, then open the transaction, so it never waits for the network.
  const documents: ({ documentId: string } & Parameters<typeof savePolicy>[3])[] = [];
  for (const { documentId, text } of files) {
    const { title, passages } = splitPolicy(text);
    documents.push({ documentId, title, passages, embeddings: await embedPassages(embedder, title, passages), model: embedder.model });
  }
  const products = await companyTransaction(db, orgId, async () => {
    const { rows } = await db.query<{ product_id: number; text: string }>(
      "SELECT product_id, name || ': ' || description AS text FROM products WHERE org_id = $1 AND description IS NOT NULL ORDER BY product_id",
      [orgId],
    );
    return rows;
  });
  const productEmbeddings = await embedder.embed(products.map((product) => product.text));

  await companyTransaction(db, orgId, async () => {
    for (const { documentId, ...document } of documents) await savePolicy(db, orgId, documentId, document);
    await db.query(
      `UPDATE products AS p
          SET description_embedding = e.embedding::vector, description_embedding_model = $4
         FROM unnest($2::int[], $3::text[]) AS e (product_id, embedding)
        WHERE p.org_id = $1 AND p.product_id = e.product_id`,
      [orgId, products.map((p) => p.product_id), productEmbeddings.map(toVector), embedder.model],
    );
  });
  return { documents: documents.map((d) => ({ documentId: d.documentId, passages: d.passages.length })), products: products.length };
}
