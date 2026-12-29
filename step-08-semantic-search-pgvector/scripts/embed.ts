// Loads a company's policies and embeds them and its products with the real model. Run it with:
//   npm run embed -- --org <company ID> --policies noor-traders --env-file <owner file> --ai-file <token file>
//   add --database DATABASE_URL_MEGA_MART for a company with its own database
//
// The token file is git-ignored or outside the repo, and has two lines:
//   WORKERS_AI_ACCOUNT_ID=...
//   WORKERS_AI_API_TOKEN=...
// Not CLOUDFLARE_API_TOKEN: cf would find that name and use this small token for deploys too.
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { embedCompany, readPolicies } from "../db/embed-company.ts";
import { WORKERS_AI_MODEL, workersAiEmbedder } from "../src/embed.ts";
import { databaseUrlFrom, option } from "./migrate.ts";

try {
  const orgId = option("--org");
  const folder = option("--policies");
  const aiFile = option("--ai-file") ?? ".env.ai";
  if (!orgId || !folder) throw new Error("Add the company's ID and its folder: --org <id> --policies noor-traders");
  const files = readPolicies(path.join(import.meta.dirname, "..", "policies", folder));

  const { WORKERS_AI_ACCOUNT_ID: account, WORKERS_AI_API_TOKEN: token } = parseEnv(readFileSync(aiFile, "utf8"));
  if (!account || !token) throw new Error(`${aiFile} needs WORKERS_AI_ACCOUNT_ID and WORKERS_AI_API_TOKEN.`);
  const embedder = workersAiEmbedder(async (text) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${WORKERS_AI_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    // The status is enough to find the cause. Never print the request: it holds the token.
    if (!response.ok) throw new Error(`Workers AI answered ${response.status}. 401 or 403: check the token and the account ID. 429: today's free allowance is used up.`);
    return ((await response.json()) as { result: unknown }).result;
  });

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
