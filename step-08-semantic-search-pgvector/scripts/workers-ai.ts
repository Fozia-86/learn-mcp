// The real model for scripts on your computer. There is no AI binding here, so it calls
// Workers AI over the internet with the token in aiFile (see .env.example).
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { type Embedder, WORKERS_AI_MODEL, workersAiEmbedder } from "../src/embed.ts";

export function workersAiFrom(aiFile: string): Embedder {
  const { WORKERS_AI_ACCOUNT_ID: account, WORKERS_AI_API_TOKEN: token } = parseEnv(readFileSync(aiFile, "utf8"));
  if (!account || !token) throw new Error(`${aiFile} needs WORKERS_AI_ACCOUNT_ID and WORKERS_AI_API_TOKEN.`);
  return workersAiEmbedder(async (text) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${WORKERS_AI_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    // The status is enough to find the cause. Never print the request: it holds the token.
    if (!response.ok) throw new Error(`Workers AI answered ${response.status}. 401 or 403: check the token and the account ID. 429: today's free allowance is used up.`);
    return ((await response.json()) as { result: unknown }).result;
  });
}
