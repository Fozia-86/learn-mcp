// Step 10: the skills, read the way an AI app reads them: the list first, then each
// file, checked against its size and fingerprint.
import { describe, expect, it } from "vitest";
import { mcp, mcpResponse } from "./helpers";

const REVIEW = "skill://monthly-sales-review/SKILL.md";

interface Entry {
  uri: string;
  frontmatter: { name: string; description: string };
  resources: { uri: string; digest: string; size: number }[];
}
const listSkills = async (token?: string) => (await mcp("skills/list", {}, undefined, token)).result as { skills: Entry[]; cacheScope: string; ttlMs: number };
const readFile = async (uri: string, token?: string) => (await mcp("resources/read", { uri }, uri, token)).result;

async function fingerprint(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256:${[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

describe("the skills", () => {
  it("says that this server has skills", async () => {
    const { result } = await mcp("server/discover");
    expect(result.capabilities.extensions).toHaveProperty("io.modelcontextprotocol/skills");
  });

  it("lists monthly-sales-review, with a description that says when to use it", async () => {
    const { skills } = await listSkills();
    const review = skills.find((skill) => skill.uri === REVIEW);
    expect(review?.frontmatter.name).toBe("monthly-sales-review");
    expect(review?.frontmatter.description).toContain("Use when");
  });

  it("gives the same entry by address, and an error for an address nobody has", async () => {
    const { skills } = await listSkills();
    expect((await mcp("skills/get", { uri: REVIEW }, REVIEW)).result.skill).toEqual(skills.find((skill) => skill.uri === REVIEW));
    expect((await mcp("skills/get", { uri: "skill://no-such-skill/SKILL.md" }, "skill://no-such-skill/SKILL.md")).error.code).toBe(-32602);
  });

  it("serves every file with exactly the size and fingerprint in the list", async () => {
    for (const { resources } of (await listSkills()).skills) {
      for (const { uri, digest, size } of resources) {
        const { text } = (await readFile(uri)).contents[0];
        expect(new TextEncoder().encode(text).length).toBe(size);
        expect(await fingerprint(text)).toBe(digest);
      }
    }
  });

  it("lets no shared cache keep an answer, because the list depends on the caller", async () => {
    const answers = [await listSkills(), (await mcp("skills/get", { uri: REVIEW }, REVIEW)).result, await readFile(REVIEW)];
    expect(answers.map((answer) => answer.cacheScope)).toEqual(["private", "private", "private"]);
  });

  it("names only tools that exist", async () => {
    const { text } = (await readFile(REVIEW)).contents[0];
    const tools: string[] = (await mcp("tools/list")).result.tools.map((tool: { name: string }) => tool.name);
    const named = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(0);
    expect(tools).toEqual(expect.arrayContaining(named));
  });

  it("shows nothing to a caller who isn't signed in", async () => {
    expect((await mcpResponse("skills/list", {}, undefined, null)).status).toBe(401);
  });
});
