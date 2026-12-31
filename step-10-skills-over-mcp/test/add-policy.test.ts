// Step 08 instruction 6: admins add and replace the company's policy documents.
import { env } from "cloudflare:workers";
import { beforeAll, expect, it, vi } from "vitest";
import { testEmbedder } from "../src/embed";
import { LIMITS } from "../src/policies";
import { callTool } from "./helpers";
import { signUpAndConnect } from "./oauth";
import type { User } from "./two-companies";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
let admin: User;
beforeAll(async () => {
  admin = await signUpAndConnect("Noor");
});

const add = (text: string, documentId = "returns") => callTool("add_policy_document", { documentId, text }, admin.token);
const search = async (question: string) => (await callTool("search_sales_policy", { question }, admin.token)).structuredContent;
const OLD = "# Returns policy\n\n1. Opened items cannot be returned.\n2. Damaged goods must be reported within 2 days.";

it("stores a document that can be searched at once", async () => {
  expect((await add(OLD)).structuredContent).toEqual({ documentId: "returns", title: "Returns policy", passages: 2, replaced: false });
  expect((await search("Can opened items be returned?")).passages[0]).toMatchObject({ line: 3, content: "Opened items cannot be returned." });
});

it("replaces the whole old version", async () => {
  expect((await add("# Returns policy\n\n1. Opened items can be returned within 7 days.")).structuredContent).toMatchObject({ passages: 1, replaced: true });
  const { passages } = await search("Can opened or damaged items be returned?");
  expect(passages.map((p: { content: string }) => p.content)).toEqual(["Opened items can be returned within 7 days."]);
});

it("keeps the old version when the model or the database fails", async () => {
  const before = await search("Can opened items be returned?");
  const embed = vi.spyOn(testEmbedder, "embed").mockRejectedValueOnce(new Error("secret detail"));
  const noModel = await add(OLD);
  expect(noModel.isError).toBe(true);
  expect(noModel.content[0].text).toContain("Nothing was stored");
  expect(noModel.content[0].text).not.toContain("secret detail");
  // 1,023 numbers: Postgres refuses the INSERT after the DELETE has already run.
  embed.mockImplementationOnce(async (texts) => texts.map(() => Array(1023).fill(1)));
  expect((await add(OLD)).isError).toBe(true);
  embed.mockRestore();
  expect(await search("Can opened items be returned?")).toEqual(before);
});

it.each([
  ["no title", "1. A rule", "needs a title"],
  ["no rules", "# Returns\nWe are nice.", "no numbered rules"],
  ["too many characters", `# Returns\n1. ${"a ".repeat(LIMITS.characters / 2)}`, "too large: 20,013 characters, and the limit is 20,000"],
  ["too many rules", `# Returns\n${"1. A rule\n".repeat(101)}`, "too large: 101 rules, and the limit is 100"],
  ["a title that is too long", `# ${"a".repeat(121)}\n1. A rule`, "The title is too long"],
  ["a rule that is too long", `# Returns\n1. ${"a".repeat(2001)}`, "The rule on line 2 is too long"],
])("refuses a document with %s, and says why", async (_, text, message) => {
  const result = await add(text, "refused");
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("Nothing was stored.");
  expect(result.content[0].text).toContain(message);
});

it("refuses a member with a clear 403, and changes nothing", async () => {
  const before = await search("Can opened items be returned?");
  const setRole = (role: string) =>
    env.AUTH_DB.prepare("update member set role = ? where userId = ? and organizationId = ?").bind(role, admin.userId, admin.orgId).run();
  await setRole("member");
  const result = await add(OLD);
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("403 Forbidden");
  expect(await search("Can opened items be returned?")).toEqual(before); // a member can still search
  await setRole("admin");
});
