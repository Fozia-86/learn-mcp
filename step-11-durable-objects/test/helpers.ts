// Shared helper: build and send one MCP request the way a 2026-07-28 client
// does (no session, no initialize; the protocol version travels with it).
// From step 04 every request carries an access token.
import { exports } from "cloudflare:workers";
import { BASE, signUpAndConnect } from "./oauth";

const PROTOCOL = "2026-07-28";
let nextId = 1;

// One signed-in test user per test file, made on first use.
let defaultToken: Promise<string> | undefined;
function getDefaultToken(): Promise<string> {
  defaultToken ??= signUpAndConnect("Ali").then((user) => user.token);
  return defaultToken;
}

// The raw HTTP response, for tests that check status codes and headers.
// token: a string, null for no Authorization header, or omitted for the default user.
export async function mcpResponse(
  method: string,
  params: Record<string, unknown> = {},
  name?: string,
  token?: string | null,
): Promise<Response> {
  const bearer = token === undefined ? await getDefaultToken() : token;
  const id = nextId++;
  return exports.default.fetch(
    new Request(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        // Real clients always send Host; the MCP handler checks it on localhost.
        Host: "localhost",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": PROTOCOL,
        "Mcp-Method": method,
        ...(name ? { "Mcp-Name": name } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": PROTOCOL,
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
}

export async function mcp(method: string, params: Record<string, unknown> = {}, name?: string, token?: string | null) {
  const response = await mcpResponse(method, params, name, token);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper reads loose JSON-RPC bodies
  return (await response.json()) as any;
}

// Call one tool and return its result.
export async function callTool(name: string, args: Record<string, unknown>, token?: string | null) {
  const body = await mcp("tools/call", { name, arguments: args }, name, token);
  return body.result ?? body;
}

// A shared database that dies in the middle of a request: the router's lookup still
// works, then the tool can't connect. (If the lookup itself fails, the answer is a 503
// before any tool runs: see router.test.ts.)
export function failsAfterLookup(real: { connectionString: string }) {
  let uses = 0;
  return {
    get connectionString() {
      return uses++ === 0 ? real.connectionString : "postgres://nobody:hidden-password@127.0.0.1:1/none";
    },
  };
}
