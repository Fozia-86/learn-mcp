// ⚠️ A DELIBERATELY BADLY DESIGNED TOOL, kept only for comparison.
// It is NOT registered on the server (index.ts never imports this file).
// See tool-design-comparison.md for why each choice below hurts.
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadNotesTool(server: McpServer): void {
  server.registerTool(
    "do_stuff", // 1. Vague name: no user word like "note" for the client to match
    {
      // 2. No description: the model must guess when to call it
      inputSchema: z.object({
        action: z.string(), // 3. Free text: "list", "List", "show all", "remove"... all allowed
        data: z.any().optional(), // 4. Anything at all, no limits, no required fields
      }),
      // 5. No outputSchema and 6. no annotations: the host can't tell that
      //    this one tool can also delete data
    },
    async ({ action }) => {
      // 7. A useless error the model can't recover from
      if (action !== "list" && action !== "get" && action !== "create" && action !== "delete") {
        return { content: [{ type: "text", text: "ERR_400" }] };
      }
      return { content: [{ type: "text", text: "ok" }] };
    },
  );
}
