// Gives the connector role a new random password and lets it sign in. The
// password goes straight into a git-ignored file and is never printed. Run it with:
//   npm run db:connector                                      (dev branch: saved in .env for cf dev)
//   npm run db:connector -- --env-file <owner file> --save-to <file outside the repo>
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Client } from "pg";
import { databaseUrlFrom, option } from "./migrate.ts";

const ROLE = "sales_connector";
// cf dev reads the HYPERDRIVE binding's local database from this variable.
const LOCAL_VARIABLE = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

export async function setConnectorPassword(ownerUrl: string): Promise<string> {
  // Letters, digits, - and _ only, so it needs no escaping inside a URL.
  const password = randomBytes(32).toString("base64url");
  const owner = new Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    // ALTER ROLE takes no $1 parameters, so pg quotes the value safely instead.
    await owner.query(`ALTER ROLE ${ROLE} LOGIN PASSWORD ${owner.escapeLiteral(password)}`);
  } finally {
    await owner.end();
  }
  const url = new URL(ownerUrl);
  url.username = ROLE;
  url.password = password;
  return url.href;
}

// Sign in as the connector and ask Postgres what this role may do.
async function describeConnector(connectorUrl: string) {
  const db = new Client({ connectionString: connectorUrl });
  await db.connect();
  try {
    const { rows } = await db.query<{ role: string; bypassrls: boolean; creates: boolean }>(
      `SELECT current_user AS role, rolbypassrls AS bypassrls,
              has_schema_privilege('public', 'CREATE') AS creates
         FROM pg_roles WHERE rolname = current_user`,
    );
    return rows[0];
  } finally {
    await db.end();
  }
}

// Replace our line and keep any other line that is already in the file.
function saveLine(file: string, name: string, value: string): void {
  const others = existsSync(file)
    ? readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith(`${name}=`))
    : [];
  writeFileSync(file, [...others, `${name}=${value}`, ""].join("\n"));
}

if (import.meta.main) {
  try {
    const ownerFile = option("--env-file") ?? ".env.owner";
    const saveTo = option("--save-to");
    // Without this check, a production password could land in the dev file.
    if ((ownerFile !== ".env.owner" || option("--database")) && !saveTo) throw new Error("--env-file or --database also needs --save-to <file>");
    const ownerUrl = databaseUrlFrom(ownerFile);
    console.log(`Database: ${new URL(ownerUrl).hostname}`);
    const connectorUrl = await setConnectorPassword(ownerUrl);
    if (saveTo) saveLine(saveTo, "CONNECTOR_PASSWORD", new URL(connectorUrl).password);
    else saveLine(".env", LOCAL_VARIABLE, connectorUrl);
    console.log(`New password saved in ${saveTo ?? ".env"} (not shown here)`);
    const { role, bypassrls, creates } = await describeConnector(connectorUrl);
    console.log(`Signed in as ${role}: skips row-level security = ${bypassrls}, can create tables = ${creates}`);
  } catch (error) {
    console.error(`Stopped: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
