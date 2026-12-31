// Creates a Hyperdrive config for one tenant database: the database's address comes from
// the owner file and the password from the connector file, so neither is typed, pasted or
// printed. Query caching is off, because a cached answer could skip the company check. Run it with:
//   npm run db:hyperdrive -- --env-file <owner file> --password-file <connector file> --name <name>
//   add --database DATABASE_URL_MEGA_MART for a dedicated company, and --dry-run to only rehearse
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { databaseUrlFrom, option } from "./migrate.ts";

const CF = path.join(import.meta.dirname, "..", "node_modules", "cf", "bin", "cf");

function required(name: string): string {
  const value = option(name);
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

try {
  const owner = new URL(databaseUrlFrom(required("--env-file")));
  const passwordFile = required("--password-file");
  const password = parseEnv(readFileSync(passwordFile, "utf8")).CONNECTOR_PASSWORD;
  if (!password) throw new Error(`${passwordFile} has no CONNECTOR_PASSWORD. Run db:connector first.`);
  console.log(`Database: ${owner.hostname}`);

  const body = JSON.stringify({
    name: required("--name"),
    origin: {
      scheme: "postgres",
      host: owner.hostname,
      port: 5432,
      database: owner.pathname.slice(1),
      // Never the owner role, which skips row-level security.
      user: "sales_connector",
      password,
    },
    caching: { disabled: true },
  });
  // Node starts cf itself, so no shell can change the quotes inside the JSON.
  const rehearsal = process.argv.includes("--dry-run") ? ["--dry-run"] : [];
  const { status } = spawnSync(process.execPath, [CF, "hyperdrive", "create", "--body", body, ...rehearsal], { stdio: "inherit" });
  process.exitCode = status ?? 1;
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
