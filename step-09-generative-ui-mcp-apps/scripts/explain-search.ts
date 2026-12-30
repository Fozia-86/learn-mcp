// Shows how Postgres runs the policy search, and what the passages cost to store. Run it with:
//   npm run db:explain -- --org <company ID> --env-file <owner file>
//   add --database DATABASE_URL_MEGA_MART for a company with its own database
//
// It only reads. The "question" is one of the company's own passages, so it needs no model.
import { Client } from "pg";
import { companyTransaction } from "../src/db.ts";
import { databaseUrlFrom, option } from "./migrate.ts";

try {
  const orgId = option("--org");
  if (!orgId) throw new Error("Add the company's ID: --org <id>");
  const db = new Client({ connectionString: databaseUrlFrom(option("--env-file") ?? ".env.owner") });
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  await db.connect();
  try {
    await companyTransaction(db, orgId, async () => {
      const { rows: [question] } = await db.query<{ embedding: string }>("SELECT embedding::text FROM policy_passages WHERE org_id = $1 LIMIT 1", [orgId]);
      if (!question) throw new Error("This company has no passages. Run npm run embed first.");
      const plan = await db.query<{ "QUERY PLAN": string }>(
        `EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF)
         SELECT document_id, line FROM policy_passages WHERE org_id = $1
          ORDER BY embedding <=> $2::vector, document_id, line LIMIT 3`,
        [orgId, question.embedding],
      );
      // The question is 1,024 numbers long: show it as [...].
      for (const row of plan.rows) console.log(row["QUERY PLAN"].replace(/'\[[^\]]*\]'/g, "'[...]'"));
      const { rows: [size] } = await db.query(
        `SELECT count(*)::int AS passages, pg_size_pretty(pg_table_size('policy_passages')) AS table_size,
                pg_size_pretty(COALESCE(pg_relation_size(to_regclass('policy_passages_embedding_hnsw')), 0)) AS index_size
           FROM policy_passages WHERE org_id = $1`,
        [orgId],
      );
      console.log(`\n${size.passages} passages of this company. The whole table: ${size.table_size}. The HNSW index: ${size.index_size}.`);
    }, { readOnly: true });
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
