// Runs before each test file: creates Better Auth's tables in the local test D1.
import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";

await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
