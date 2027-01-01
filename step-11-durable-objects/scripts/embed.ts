// Loads a company's policies and embeds them and its products with the real model. Run it with:
//   npm run embed -- --org <company ID> --policies noor-traders --env-file <owner file> --ai-file <token file>
//   add --database DATABASE_URL_MEGA_MART for a company with its own database
//
// The token file is git-ignored or outside the repo, and has two lines:
//   WORKERS_AI_ACCOUNT_ID=...
//   WORKERS_AI_API_TOKEN=...
// Not CLOUDFLARE_API_TOKEN: cf would find that name and use this small token for deploys too.
import path from "node:path";
import { Client } from "pg";
import { embedCompany, readPolicies } from "../db/embed-company.ts";
import { databaseUrlFrom, option } from "./migrate.ts";
import { workersAiFrom } from "./workers-ai.ts";

try {
  const orgId = option("--org");
  const folder = option("--policies");
  const aiFile = option("--ai-file") ?? ".env.ai";
  if (!orgId || !folder) throw new Error("Add the company's ID and its folder: --org <id> --policies noor-traders");
  const files = readPolicies(path.join(import.meta.dirname, "..", "policies", folder));

  const embedder = workersAiFrom(aiFile);

  const url = databaseUrlFrom(option("--env-file") ?? ".env.owner");
  console.log(`Database: ${new URL(url).hostname}`);
  const db = new Client({ connectionString: url });
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  await db.connect();
  try {
    const { documents, products } = await embedCompany(db, orgId, files, embedder);
    for (const { documentId, passages } of documents) console.log(`  ${documentId}: ${passages} passages`);
    console.log(`  products: ${products}`);
    console.log(`Embedded with ${embedder.model}, 1024 numbers each.`);
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
