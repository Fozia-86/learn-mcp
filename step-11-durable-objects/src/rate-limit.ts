// Two guards for the tools that write, for each user in each company:
// - at most 20 write calls a minute (the limit from the step);
// - the same call at most 3 times in a row (our own extra rule), because a call that keeps
//   coming back is stuck, and waiting doesn't help it.
// Every tool that writes wraps its work in limited(). The count is in the user's own
// Durable Object, so it is exact, even when many calls arrive at the same moment.
// Reading tools have no limit here.
import { logFailure, toolError } from "./sales";
import type { TenantContext } from "./tenant";
import { REPEAT_LIMIT, userState, WRITE_LIMIT } from "./user-state";

// A short code for "this tool with this input". The object keeps the code, not the input,
// which can be long or hold an email address.
async function fingerprintOf(tool: string, input: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([tool, input])));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function limited<Input, Result>(who: TenantContext, tool: string, work: (input: Input) => Promise<Result>) {
  return async (input: Input): Promise<Result | ReturnType<typeof toolError>> => {
    try {
      const turn = await userState(who).takeWriteCall(await fingerprintOf(tool, input));
      if (!turn.ok && turn.why === "repeated") {
        return toolError(
          `This same call has now come more than ${REPEAT_LIMIT} times in a row, so it looks stuck. It did nothing this time. Don't send it again. Tell the user what you were trying to do and what the earlier answers said, and ask how to go on.`,
        );
      }
      if (!turn.ok) {
        // Says what happened, that nothing was done, and when to try again.
        return toolError(
          `Too many changes: this user can make ${WRITE_LIMIT} a minute. This call did nothing. Wait ${turn.retryAfterSeconds} seconds, then send it again. Tell the user if they have to wait.`,
        );
      }
    } catch (error) {
      // We can't count, so we don't write: a limit that fails open is no limit.
      logFailure(tool, who, error);
      return toolError("The server can't check the write limit right now, so nothing was changed. Try again in a minute.");
    }
    return work(input);
  };
}
