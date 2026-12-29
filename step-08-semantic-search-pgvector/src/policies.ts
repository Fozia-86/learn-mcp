// A company's policy documents: split one into passages, store it with its embeddings,
// and find the passages nearest to a question.
// npm run embed uses this from your computer; an admin's tool uses it from instruction 6 on.
import type { Client } from "pg";
import { type Embedder, toVector } from "./embed.ts";

export interface Passage {
  line: number; // where the rule starts in the document: with the title, this is the citation
  content: string;
}

// Small enough for one call to the model, one short transaction, and the table's own
// limit of 2,000 characters for a rule.
export const LIMITS = { characters: 20_000, rules: 100, ruleCharacters: 2_000, titleCharacters: 120 };

// null when the document fits, or a message that says what is too large and what to do.
export function tooLarge(text: string, { title, passages }: { title: string; passages: Passage[] }): string | null {
  const n = (value: number) => value.toLocaleString("en");
  const split = "Split it into smaller documents, each with its own ID.";
  if (text.length > LIMITS.characters) return `The document is too large: ${n(text.length)} characters, and the limit is ${n(LIMITS.characters)}. ${split}`;
  if (title.length > LIMITS.titleCharacters) return `The title is too long: ${n(title.length)} characters, and the limit is ${n(LIMITS.titleCharacters)}.`;
  if (passages.length > LIMITS.rules) return `The document is too large: ${n(passages.length)} rules, and the limit is ${n(LIMITS.rules)}. ${split}`;
  const long = passages.find((passage) => passage.content.length > LIMITS.ruleCharacters);
  if (long) return `The rule on line ${long.line} is too long: ${n(long.content.length)} characters, and the limit is ${n(LIMITS.ruleCharacters)}. Split it into shorter rules.`;
  return null;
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
): Promise<{ replaced: boolean }> {
  if (embeddings.length !== passages.length) throw new Error("Every passage needs an embedding.");
  // The old passages go with the old document (ON DELETE CASCADE).
  const old = await db.query("DELETE FROM policy_documents WHERE org_id = $1 AND document_id = $2", [orgId, documentId]);
  await db.query("INSERT INTO policy_documents (org_id, document_id, title) VALUES ($1, $2, $3)", [orgId, documentId, title]);
  await db.query(
    `INSERT INTO policy_passages (org_id, document_id, line, content, embedding, embedding_model)
     SELECT $1, $2, line, content, embedding::vector, $6
       FROM unnest($3::int[], $4::text[], $5::text[]) AS p (line, content, embedding)`,
    [orgId, documentId, passages.map((p) => p.line), passages.map((p) => p.content), embeddings.map(toVector), model],
  );
  return { replaced: old.rowCount === 1 };
}

export interface FoundPassage {
  document: string; // the title
  documentId: string;
  line: number;
  content: string;
  similarity: number; // 1 is the same meaning
}
const NEAREST = 3; // passages per answer: enough to be useful, few enough to read

// <=> is the cosine distance, so 1 - distance is the similarity. The query names the
// company itself, and row-level security checks it again. Only embeddings from the same
// model as the question are compared. line breaks a tie, so the order never changes.
export async function nearestPassages(db: Client, orgId: string, embedding: number[], model: string): Promise<FoundPassage[]> {
  // Only matters when Postgres uses the HNSW index (migration 0010). The index gives the
  // nearest passages of ALL companies, and the company filter then drops most of them, so
  // a search could end with fewer than three, or none. This makes it go on looking.
  await db.query("SET LOCAL hnsw.iterative_scan = 'strict_order'");
  const { rows } = await db.query<FoundPassage>(
    `SELECT d.title AS document, p.document_id AS "documentId", p.line, p.content,
            round((1 - (p.embedding <=> $2::vector))::numeric, 3)::float8 AS similarity
       FROM policy_passages AS p
       JOIN policy_documents AS d ON d.org_id = p.org_id AND d.document_id = p.document_id
      WHERE p.org_id = $1 AND p.embedding_model = $3
      ORDER BY p.embedding <=> $2::vector, p.document_id, p.line
      LIMIT ${NEAREST}`,
    [orgId, toVector(embedding), model],
  );
  return rows;
}
