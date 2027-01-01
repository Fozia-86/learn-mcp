// The write limit: 20 calls of writing tools a minute, for each user in each company.
// Every tool that writes wraps its work in limited(). The count is in the user's own
// Durable Object, so it is exact, even when many calls arrive at the same moment.
// Reading tools have no limit here.
import { logFailure, toolError } from "./sales";
import type { TenantContext } from "./tenant";
import { userState, WRITE_LIMIT } from "./user-state";

export function limited<Input, Result>(who: TenantContext, tool: string, work: (input: Input) => Promise<Result>) {
  return async (input: Input): Promise<Result | ReturnType<typeof toolError>> => {
    try {
      const turn = await userState(who).takeWriteCall();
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
