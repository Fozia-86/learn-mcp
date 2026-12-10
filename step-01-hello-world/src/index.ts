// Step 01: a minimal, stateless remote MCP server on Cloudflare Workers.
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// One Zod schema per input and output: it gives the TypeScript type, the
// runtime check, and the JSON Schema the model reads.
const GreetInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, "name must not be empty")
    .max(100)
    .describe("The person's name, for example 'Fozia'"),
});
const GreetOutput = z.object({ greeting: z.string() });

const GetTimeInput = z.object({
  timezone: z
    .string()
    .max(64)
    .optional()
    .describe("An IANA timezone such as 'Asia/Karachi' or 'Europe/London'. Leave out for UTC."),
});
const GetTimeOutput = z.object({
  timezone: z.string(),
  time: z.string().describe("The current local time in that timezone, ISO-like format"),
});

// True if the runtime knows this IANA timezone name.
function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// The factory runs on EVERY request and builds a brand-new McpServer.
// Nothing about a request is kept in module scope, so two users calling at
// the same moment can never see each other's data.
function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet a person",
      description:
        "Say hello to a person by name. Use this when the user asks you to greet or welcome someone.",
      inputSchema: GreetInput,
      outputSchema: GreetOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom's MCP server.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time, optionally in a given IANA timezone (for example 'Asia/Karachi'). Use this when the user asks what time or date it is somewhere. Defaults to UTC.",
      inputSchema: GetTimeInput,
      outputSchema: GetTimeOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ timezone }) => {
      const tz = timezone ?? "UTC";
      // A clear, recoverable error tells the model how to fix its call.
      if (!isValidTimezone(tz)) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone "${tz}". Use an IANA name such as "Asia/Karachi" or "America/New_York".`,
            },
          ],
        };
      }
      // "sv-SE" formats as YYYY-MM-DD HH:mm:ss, which is easy to read.
      const time = new Date().toLocaleString("sv-SE", { timeZone: tz });
      return {
        content: [{ type: "text", text: `It is ${time} in ${tz}.` }],
        structuredContent: { timezone: tz, time },
      };
    },
  );

  return server;
}

// The handler is created ONCE, when the Worker starts. It holds no request
// data, only a reference to the factory above. It serves /mcp by default.
const mcpHandler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    return mcpHandler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
