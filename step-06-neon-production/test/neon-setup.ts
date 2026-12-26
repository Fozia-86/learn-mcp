// Runs once before all the tests, in Node.js: makes a database that this test
// run owns, applies every migration to it from zero, and deletes it at the end.
// A real Postgres, not a mock, because a mock can't catch a wrong SQL statement.
//
// Normally it is a new Neon branch (sign in once with `npx neonctl login`).
// If TEST_POSTGRES_URL is set, it uses that local Postgres server instead.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { setConnectorPassword } from "../scripts/connector-password.ts";
import { runMigrations } from "../scripts/migrate.ts";

declare module "vitest" {
  export interface ProvidedContext {
    ownerUrl: string;
  }
}

const NEONCTL = path.join(import.meta.dirname, "..", "node_modules", "neonctl", "bin", "cli.js");
function neonctl(...args: string[]): string {
  return execFileSync(process.execPath, [NEONCTL, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
}

async function sql(url: string, statement: string): Promise<void> {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query(statement);
  } finally {
    await db.end();
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const name = `test_${Date.now()}`;
  const localServer = process.env.TEST_POSTGRES_URL;
  if (!localServer) {
    // If the run is killed before it can clean up, Neon deletes the branch in an hour.
    const inOneHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    neonctl("branches", "create", "--name", name, "--parent", "step-06", "--expires-at", inOneHour, "--output", "json");
  }

  const cleanUp = async () => {
    if (localServer) await sql(localServer, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    else neonctl("branches", "delete", name);
  };

  try {
    const serverUrl =
      localServer ?? neonctl("connection-string", name, "--database-name", "neondb", "--role-name", "neondb_owner", "--ssl", "verify-full");
    // A new, empty database, so the migrations are proved from the very first one.
    await sql(serverUrl, `CREATE DATABASE ${name}`);
    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    await runMigrations(url.href);
    project.provide("ownerUrl", url.href);
    // The tools connect as the connector role. The HYPERDRIVE binding reads its
    // local database from this variable. The password exists only in this test run.
    process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = await setConnectorPassword(url.href);
  } catch (error) {
    await cleanUp();
    throw error;
  }
  return cleanUp;
}
