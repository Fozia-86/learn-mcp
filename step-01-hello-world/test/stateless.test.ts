// Proves the server keeps no state between requests: 20 concurrent greet
// calls, each with a different name, must each get back their own name.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL = "2026-07-28";

// Build one MCP tools/call request, the way a 2026-07-28 client sends it:
// no session, no initialize; the protocol version travels with the request.
function callGreet(id: number, name: string): Request {
  return new Request("http://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL,
      "Mcp-Method": "tools/call",
      "Mcp-Name": "greet",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "greet",
        arguments: { name },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

describe("stateless server", () => {
  it("answers 20 concurrent greet calls, each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User${i + 1}`);

    // Fire all 20 at once, not one after another.
    const responses = await Promise.all(
      names.map((name, i) => exports.default.fetch(callGreet(i + 1, name))),
    );

    for (const [i, response] of responses.entries()) {
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        id: number;
        result: { structuredContent: { greeting: string } };
      };
      expect(body.id).toBe(i + 1);
      // Each reply must contain its own name and nobody else's.
      expect(body.result.structuredContent.greeting).toContain(`Hello, ${names[i]}!`);
    }
  });

  it("refuses an empty name with a clear error", async () => {
    const response = await exports.default.fetch(callGreet(99, "   "));
    const body = (await response.json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]?.text).toContain("name must not be empty");
  });
});
