// Measure the search with the real model. Run it with:
//   npm run eval:retrieval -- --env-file <owner file> --ai-file <token file>
//
// It prints each question, the two numbers that matter, and the same numbers for other
// thresholds, so you choose the threshold from evidence. Nothing is left in the database.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { readPolicies } from "../db/embed-company.ts";
import { databaseUrlFrom, option } from "../scripts/migrate.ts";
import { workersAiFrom } from "../scripts/workers-ai.ts";
import { askAll, isRight, type Question, score, tryProductCodes } from "./measure.ts";

const here = import.meta.dirname;
const json = (name: string) => JSON.parse(readFileSync(path.join(here, name), "utf8"));

try {
  const embedder = workersAiFrom(option("--ai-file") ?? ".env.ai");
  const questions: Question[] = json("retrieval.json");
  const companies = [...new Set(questions.map((q) => q.company))];
  const policies = Object.fromEntries(companies.map((company) => [company, readPolicies(path.join(here, "..", "policies", company))]));

  const db = new Client({ connectionString: databaseUrlFrom(option("--env-file") ?? ".env.owner") });
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  await db.connect();
  try {
    const answers = await askAll(db, embedder, policies, questions);
    for (const answer of answers) {
      const nearest = answer.nearest.map((p) => `${p.documentId}:${p.line} ${p.similarity.toFixed(2)}`).join(", ");
      console.log(`${isRight(answer, embedder.threshold) ? "ok   " : "WRONG"} ${answer.company}: ${answer.question}\n        expected ${answer.expected}; nearest: ${nearest}`);
    }

    console.log("\nthreshold  found in top 3  abstained correctly");
    const thresholds = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7];
    for (const threshold of [...new Set([...thresholds, embedder.threshold])].sort()) {
      const s = score(answers, threshold);
      console.log(`${threshold.toFixed(2)}       ${`${s.found} of ${s.covered}`.padEnd(14)}  ${s.abstained} of ${s.offTopic}${threshold === embedder.threshold ? "   <- in use" : ""}`);
    }

    console.log("\nProduct codes: the place of the right product (0 = not in the top 3)");
    for (const { question, byMeaning, byWords } of await tryProductCodes(db, embedder, json("product-codes.json"))) {
      console.log(`  by meaning ${byMeaning}, by words ${byWords}: ${question}`);
    }
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
