// Proves that the checks can fail: puts one known bug into the code, runs the data
// matrix and the query check, says which one caught it, and takes the bug out again.
//   npm run plant-bug 1     a policy that lets anyone write (WITH CHECK true)
//   npm run plant-bug 2     a query outside forTenant
//   npm run plant-bug 3     a query with no org_id in its WHERE
// It changes one file here for about a minute and runs only on a test database. If you
// close the window halfway, choose "Discard changes" for that file in GitHub Desktop.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// find: the exact text in the file. Only its first place is changed.
const BUGS: Record<string, { what: string; file: string; edits: { find: string; put: string }[] }> = {
  "1": {
    what: "the policy on customers lets anyone write any company's rows",
    file: "db/migrations/0006_row_level_security.sql",
    edits: [{ find: "WITH CHECK (org_id = current_setting('app.tenant_id', true))", put: "WITH CHECK (true)" }],
  },
  "2": {
    what: "describe_schema reads outside forTenant, so no company is set",
    file: "src/sales.ts",
    edits: [
      {
        find: 'import { forTenant } from "./tenant";',
        put: 'import { forTenant } from "./tenant"; import { withDb } from "./db"; import { env } from "cloudflare:workers";',
      },
      {
        find: "forTenant(who, (db) => describeSchema(db, who.orgId), READ)",
        put: "withDb(env.HYPERDRIVE.connectionString, (db) => describeSchema(db, who.orgId))",
      },
    ],
  },
  "3": {
    what: "list_orders forgets to name the company",
    file: "src/orders.ts",
    edits: [{ find: "WHERE o.org_id = $1", put: "WHERE true" }],
  },
};
const CHECKS = { "data matrix": "test/data-matrix.test.ts", "query check": "test/query-check.test.ts" };

interface Report {
  testResults: { name: string; message?: string; status: string; assertionResults: { status: string; fullName: string }[] }[];
}

const root = path.join(import.meta.dirname, "..");
const bug = BUGS[process.argv[2] ?? ""];
if (!bug) {
  console.error("Say which bug: npm run plant-bug 1 (or 2, or 3)");
  process.exit(1);
}

const file = path.join(root, bug.file);
const original = readFileSync(file);
let planted = original.toString("utf8");
console.log(`Planting: ${bug.what}\n  in ${bug.file}`);
for (const { find, put } of bug.edits) {
  if (!planted.includes(find)) {
    console.error(`Stopped, nothing changed: this text is not in the file any more: ${find}`);
    process.exit(1);
  }
  planted = planted.replace(find, () => put);
  console.log(`  - ${find}\n  + ${put}`);
}

const report = path.join(tmpdir(), `plant-bug-${process.pid}.json`);
try {
  writeFileSync(file, planted);
  console.log("Running both checks. This takes a minute or two ...");
  spawnSync(
    process.execPath,
    [path.join(root, "node_modules", "vitest", "vitest.mjs"), "run", ...Object.values(CHECKS), "--reporter=json", `--outputFile=${report}`],
    { cwd: root, stdio: "ignore" },
  );
} finally {
  writeFileSync(file, original);
  console.log("The bug is out again: the file is exactly as it was.\n");
}

// No report means that the tests never started, which proves nothing about the bug.
const results = existsSync(report) ? (JSON.parse(readFileSync(report, "utf8")) as Report).testResults : [];
rmSync(report, { force: true });
for (const [name, testFile] of Object.entries(CHECKS)) {
  const result = results.find((r) => r.name.replaceAll("\\", "/").endsWith(testFile));
  if (!result) {
    console.log(`${name}: DID NOT RUN. Run npm test to see why.`);
    process.exitCode = 1;
    continue;
  }
  const failed = result.assertionResults.filter((test) => test.status === "failed");
  console.log(`${name}: ${result.status === "failed" ? "CAUGHT the bug" : "passed, so it did not see the bug"}`);
  for (const test of failed) console.log(`  x ${test.fullName}`);
  // A failure while getting ready has no single test to blame, only a message.
  if (result.status === "failed" && failed.length === 0) console.log(`  x ${(result.message ?? "").split("\n")[0]}`);
}
