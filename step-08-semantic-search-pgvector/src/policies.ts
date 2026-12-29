// A company's policy documents: split one into passages, and store it with its embeddings.
// npm run embed uses this from your computer; an admin's tool uses it from instruction 6 on.
import type { Client } from "pg";
import { type Embedder, toVector } from "./embed.ts";

export interface Passage {
  line: number; // where the rule starts in the document: with the title, this is the citation
  content: string;
}

// One numbered rule = one passage, because a rule is what an answer cites. The first line
// that starts with # is the title. Other text, such as an introduction, is not a rule.
export function splitPolicy(text: string): { title: string; passages: Passage[] } {
  let title = "";
  const passages: Passage[] = [];
  let open = false; // are we still inside the last rule?
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const rule = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (rule) {
      passages.push({ line: index + 1, content: rule[1].trim() });
      open = true;
    } else if (/^#+\s/.test(line)) {
      title ||= line.replace(/^#+\s+/, "").trim();
      open = false;
    } else if (!line.trim()) {
      open = false;
    } else if (open) {
      passages.at(-1)!.content += ` ${line.trim()}`; // a long rule that goes on to the next line
    }
  }
  if (!title) throw new Error("The document needs a title: a first line such as # Returns policy");
  if (!passages.length) throw new Error("The document has no numbered rules. Write each rule on its own line, such as 1. Opened items cannot be returned.");
  return { title, passages };
}

// The title goes with each rule, so that "within 14 days" still says what it is about.
export const embedPassages = (embedder: Embedder, title: string, passages: Passage[]) =>
  embedder.embed(passages.map((passage) => `${title}: ${passage.content}`));

// Replace a document with its new version. Call it inside a transaction with the company
// set: then a search sees the old version or the new one, never half of each.
export async function savePolicy(
  db: Client,
  orgId: string,
  documentId: string,
  { title, passages, embeddings, model }: { title: string; passages: Passage[]; embeddings: number[][]; model: string },
): Promise<void> {
  if (embeddings.length !== passages.length) throw new Error("Every passage needs an embedding.");
  // The old passages go with the old document (ON DELETE CASCADE).
  await db.query("DELETE FROM policy_documents WHERE org_id = $1 AND document_id = $2", [orgId, documentId]);
  await db.query("INSERT INTO policy_documents (org_id, document_id, title) VALUES ($1, $2, $3)", [orgId, documentId, title]);
  await db.query(
    `INSERT INTO policy_passages (org_id, document_id, line, content, embedding, embedding_model)
     SELECT $1, $2, line, content, embedding::vector, $6
       FROM unnest($3::int[], $4::text[], $5::text[]) AS p (line, content, embedding)`,
    [orgId, documentId, passages.map((p) => p.line), passages.map((p) => p.content), embeddings.map(toVector), model],
  );
}
