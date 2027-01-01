// UserState: one small Durable Object for each signed-in user in each company. It will
// hold the user's draft order (instruction 4) and count their write calls (instruction 5).
//
// The Worker forgets everything between two requests. This object doesn't: every request
// for one name reaches the same object, and it has its own storage, so the next message
// finds what the last one wrote. Saved orders are NOT here. They are in Neon.
import { DurableObject, env } from "cloudflare:workers";
import { tenantObjectName, type TenantContext } from "./tenant";

export interface Draft {
  customer: string | null;
  items: { product: string; quantity: number }[];
}

const EMPTY: Draft = { customer: null, items: [] };

export class UserState extends DurableObject<Env> {
  // Read from storage each time, never from a class field: Cloudflare can stop an idle
  // object at any moment, and a field would be lost.
  getDraft(): Draft {
    return this.ctx.storage.kv.get<Draft>("draft") ?? EMPTY;
  }

  saveDraft(draft: Draft): void {
    this.ctx.storage.kv.put("draft", draft);
  }
}

// The only way to reach an object. The name is org:<orgId>:user:<userId>, and both IDs come
// from the verified token. If a tool took a name or an ID as input, the model (or a person
// who tricks it) could open somebody else's box.
export function userState(who: Pick<TenantContext, "orgId" | "userId">) {
  // The config names this Worker by its name, so TypeScript can't see the class: we say it here.
  const objects = env.USER_STATE as DurableObjectNamespace<UserState>;
  return objects.getByName(tenantObjectName(who));
}
