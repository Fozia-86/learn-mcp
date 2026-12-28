// Step 05 instruction 3: the Worker reaches a real Postgres through src/db.ts.
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { withDb } from "../src/db";

describe("withDb", () => {
  it("runs a query with a parameter", async () => {
    const rows = await withDb(env.TEST_OWNER_URL, async (db) => (await db.query("SELECT $1::int + 1 AS answer", [1])).rows);
    expect(rows).toEqual([{ answer: 2 }]);
  });

  it("reports wrong SQL, which a mock would not", async () => {
    await expect(withDb(env.TEST_OWNER_URL, (db) => db.query("SELECT name FROM custmers"))).rejects.toThrow(
      'relation "custmers" does not exist',
    );
  });

  it("logs a dropped connection instead of crashing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await withDb(env.TEST_OWNER_URL, async (db) => {
      db.emit("error", new Error("connection dropped"));
    }, "org:org_A");
    expect(log).toHaveBeenCalledWith("Neon connection error (org:org_A):", "connection dropped");
    log.mockRestore();
  });

  it("runs on a database that has the migrations table", async () => {
    const rows = await withDb(
      env.TEST_OWNER_URL,
      async (db) =>
        (
          await db.query(
            `SELECT column_name FROM information_schema.columns
              WHERE table_name = 'schema_migrations' ORDER BY ordinal_position`,
          )
        ).rows,
    );
    expect(rows.map((row) => row.column_name)).toEqual(["name", "sha256", "applied_at"]);
  });
});
