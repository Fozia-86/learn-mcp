// Turns text into an embedding: 1,024 numbers that stand for its meaning. The Worker
// (questions), npm run embed (passages and products) and the tests all come through here,
// because the question and the passages must be embedded by the SAME model. Two models are
// two different maps: a place on one means nothing on the other.

export const DIMENSIONS = 1024; // the vector(1024) columns of migration 0009
export const WORKERS_AI_MODEL = "@cf/baai/bge-m3";
// Measured with evals/retrieval.json on 29 December 2026: off-topic questions reached 0.43
// at most, and the right rules 0.60 at least. 0.5 is between them. Measure again
// (npm run eval:retrieval) after a change of model, splitting or documents.
const WORKERS_AI_THRESHOLD = 0.5;
const MAX_BATCH = 100; // the most texts that bge-m3 takes in one call

export interface Embedder {
  model: string; // saved beside every embedding, so a search never compares two models
  threshold: number; // the lowest similarity that counts as an answer; each model has its own
  embed(texts: string[]): Promise<number[][]>;
}

// Fail loudly. A list that is short, missing or broken would give wrong answers later,
// far from the cause.
export function checkVectors(vectors: unknown, expected: number): number[][] {
  if (!Array.isArray(vectors) || vectors.length !== expected) {
    throw new Error(`The model returned ${Array.isArray(vectors) ? vectors.length : "no"} embeddings for ${expected} texts.`);
  }
  for (const vector of vectors) {
    if (!Array.isArray(vector) || vector.length !== DIMENSIONS || !vector.every(Number.isFinite)) {
      throw new Error(`An embedding must be ${DIMENSIONS} numbers, not ${Array.isArray(vector) ? vector.length : "nothing"}.`);
    }
  }
  return vectors;
}

// run sends one batch to bge-m3: through the AI binding in the Worker, or over the
// internet with an API token in scripts/embed.ts.
export function workersAiEmbedder(run: (text: string[]) => Promise<unknown>): Embedder {
  return {
    model: WORKERS_AI_MODEL,
    threshold: WORKERS_AI_THRESHOLD,
    async embed(texts) {
      const vectors: number[][] = [];
      for (let start = 0; start < texts.length; start += MAX_BATCH) {
        const batch = texts.slice(start, start + MAX_BATCH);
        const answer = (await run(batch)) as { data?: unknown } | null;
        vectors.push(...checkVectors(answer?.data, batch.length));
      }
      return vectors;
    },
  };
}

// ---------- The test embedder: free, no network, and the same answer every time ----------

// It is not a real model. It knows only that the words in one line below mean the same.
const SAME_MEANING = [
  "return returned returns back refund refunds wapas",
  "opened open unsealed seal unwrapped",
  "damaged broken faulty defective leaking",
  "discount discounts off cheaper reduction",
  "new first",
  "customer customers buyer client shop",
  "pay paid payment payments due owe settle",
  "credit loan udhaar",
  "late overdue missed",
  "days day week weeks",
  "large big bulk wholesale",
  "manager approval approve approves approved permission",
  "sweet sweetener sugar",
  "drink drinks beverage",
  "clean cleaning wash washing cleans",
];
const NOT_IMPORTANT = new Set(
  "a an and any are at be by can do does for from get give has have how i if in is it may me my need no not of on or our some someone something than that the their them they this to up us we what when which who will with you your".split(" "),
);
const MEANING = new Map(SAME_MEANING.flatMap((line, n) => line.split(" ").map((word) => [word, `meaning-${n}`] as const)));

// Which of the 1,024 places a word uses. The same word always gets the same place.
function place(word: string): number {
  let hash = 2166136261;
  for (const letter of word) hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  return (hash >>> 0) % (DIMENSIONS - 1);
}

export const testEmbedder: Embedder = {
  model: "test-embedder-v1",
  threshold: 0.3,
  embed: async (texts) =>
    texts.map((text) => {
      const vector = Array<number>(DIMENSIONS).fill(0);
      // Never all zeros, because a list of zeros has no direction to compare.
      vector[DIMENSIONS - 1] = 0.01;
      for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
        if (!NOT_IMPORTANT.has(word)) vector[place(MEANING.get(word) ?? word)] = 1;
      }
      return vector;
    }),
};

// The Worker's embedder. EMBEDDER is "workers-ai" in cloudflare.config.ts and "test" in
// vitest.config.ts. Any other value stops here, instead of quietly picking one.
export function createEmbedder(env: { EMBEDDER: string; AI: Pick<Ai, "run"> }): Embedder {
  if (env.EMBEDDER === "test") return testEmbedder;
  if (env.EMBEDDER === "workers-ai") return workersAiEmbedder((text) => env.AI.run(WORKERS_AI_MODEL, { text }));
  throw new Error(`EMBEDDER must be "workers-ai" or "test", not "${env.EMBEDDER}".`);
}

// pgvector reads an embedding as text, such as [0.12,-0.03,...].
export const toVector = (embedding: number[]): string => `[${embedding.join(",")}]`;
