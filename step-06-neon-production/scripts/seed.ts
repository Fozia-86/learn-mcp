// Copies the demo company's sales into your own company. Run it with:
//   npm run db:seed -- --org <your company's ID>
//   npm run db:seed -- --org <your company's ID> --env-file <path>
import { Client } from "pg";
import { seedCompany } from "../db/seed-company.ts";
import { databaseUrlFrom } from "./migrate.ts";

function option(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

try {
  const orgId = option("--org");
  if (!orgId) throw new Error("Add your company's ID: npm run db:seed -- --org <id>");
  const url = databaseUrlFrom(option("--env-file") ?? ".dev.vars");
  console.log(`Database: ${new URL(url).hostname}`);
  const db = new Client({ connectionString: url });
  db.on("error", (error) => console.error("Neon connection error:", error.message));
  await db.connect();
  try {
    for (const [table, rows] of Object.entries(await seedCompany(db, orgId))) console.log(`  ${table}: ${rows} rows`);
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
