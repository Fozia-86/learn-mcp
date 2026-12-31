// The skills: cards that tell the model how to do a job with the tools. The SDK answers
// skills/list, skills/get and the resources/read of each file, and works out every file's
// size and fingerprint. This file decides which skills a caller gets, and how long an
// app may keep the answer.
import type { McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension, skillEntry } from "@modelcontextprotocol/server/ext/skills";
import monthlySalesReview from "./skills/monthly-sales-review/SKILL.md?raw";
import type { TenantContext } from "./tenant";

// A skill's files: the path inside its folder, and the text.
type Files = Record<string, string>;

// The same text for every company, so it holds no company's data.
const SHARED: Record<string, Files> = {
  "monthly-sales-review": { "SKILL.md": monthlySalesReview },
};

// Every skill this caller may see. `who` comes from the token, never from the address.
async function skillsFor(_who: TenantContext): Promise<Record<string, Files>> {
  return SHARED;
}

export function registerSkills(server: McpServer, who: TenantContext): void {
  const extension = new SkillsExtension({
    source: {
      async list() {
        const skills = await skillsFor(who);
        return { skills: await Promise.all(Object.entries(skills).map(([name, files]) => skillEntry(name, files))) };
      },
      async get(uri) {
        for (const [name, files] of Object.entries(await skillsFor(who))) {
          if (uri === `skill://${name}/SKILL.md`) return skillEntry(name, files);
        }
        return undefined; // the SDK answers "unknown skill"
      },
      async read(uri) {
        for (const [name, files] of Object.entries(await skillsFor(who))) {
          for (const [path, text] of Object.entries(files)) {
            if (uri === `skill://${name}/${path}`) return { text, mimeType: "text/markdown" };
          }
        }
        return undefined;
      },
    },
    // private: the list depends on who asks, so no shared cache may keep it for others.
    // Five minutes: an app sees a changed skill soon, without asking on every message.
    cacheHint: { ttlMs: 5 * 60 * 1000, cacheScope: "private" },
    strict: true, // a broken skill is an error in the tests, not a warning nobody reads
  });
  extension.attach(server);
}
