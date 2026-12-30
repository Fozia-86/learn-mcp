// What every widget needs: connect to the AI app (Claude or ChatGPT), take its colours
// and fonts, and wait for the result of the tool that opened the page.
import { useHostStyles, useApp, type App } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";

// The parts of a tool's result that a page reads.
type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };

// A failed tool explains itself in its text (toolError in src/sales.ts), so show that.
export function errorText(result: ToolResult): string | null {
  if (!result.isError) return null;
  return result.content?.find((part) => part.type === "text")?.text ?? "Something went wrong. Please try again.";
}

export function useWidget<Data>(name: string): { app: App | null; data: Data | null; error: string | null } {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const { app, error } = useApp({
    appInfo: { name, version: "1.0.0" },
    capabilities: {},
    // Set before the page says hello to the app, so a fast result is never missed.
    onAppCreated: (created) => {
      created.ontoolresult = (result) => {
        const problem = errorText(result);
        setFailed(problem);
        if (!problem) setData(result.structuredContent as Data);
      };
      created.ontoolcancelled = () => setFailed("The request was stopped, so there is nothing to show.");
    },
  });
  useHostStyles(app, app?.getHostContext());

  return { app, data, error: error ? "This page couldn't connect to the AI app." : failed };
}
