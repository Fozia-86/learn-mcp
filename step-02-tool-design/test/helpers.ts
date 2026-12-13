// Shared helper: build and send one MCP request the way a 2026-07-28 client
// does (no session, no initialize; the protocol version travels with it).
import { exports } from "cloudflare:workers";

const PROTOCOL = "2026-07-28";
let nextId = 1;

export async function mcp(method: string, params: Record<string, unknown> = {}, name?: string) {
  const id = nextId++;
  const response = await exports.default.fetch(
    new Request("http://example.com/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": PROTOCOL,
        "Mcp-Method": method,
        ...(name ? { "Mcp-Name": name } : {}),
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper reads loose JSON-RPC bodies
  return (await response.json()) as any;
}

// Call one tool and return its result.
export async function callTool(name: string, args: Record<string, unknown>) {
  const body = await mcp("tools/call", { name, arguments: args }, name);
  return body.result ?? body;
}
