// UserState: one small Durable Object for each signed-in user in each company. It holds the
// user's draft order and counts their write calls.
//
// The Worker forgets everything between two requests. This object doesn't: every request
// for one name reaches the same object, and it has its own storage, so the next message
// finds what the last one wrote. Saved orders are NOT here. They are in Neon.
import { DurableObject, env } from "cloudflare:workers";
import { tenantObjectName, type TenantContext } from "./tenant";

export interface DraftItem {
  product: string;
  quantity: number;
}
export interface Draft {
  customer: string | null;
  items: DraftItem[];
}

const EMPTY: Draft = { customer: null, items: [] };
export const MAX_PRODUCTS = 20; // create_order's own limit
// A submit that never reported back (its request died) stops blocking the draft after this.
const SUBMIT_TIMEOUT_MS = 60_000;
export const WRITE_LIMIT = 20;
const WRITE_WINDOW_MS = 60_000;
// The same call, with the same input, this many times in a row is a loop, not a wish.
export const REPEAT_LIMIT = 3;
const REPEAT_MEMORY_MS = 5 * 60_000; // after 5 quiet minutes the same call is new again
export const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Every method answers with a value, also when it says no: then the tool can explain it.
export type Change = { ok: true; draft: Draft } | { ok: false; why: "other_customer" | "no_customer" | "too_many" | "submitting"; draft: Draft };

// The answer to "may this user make one more write call now?"
export type WriteTurn = { ok: true } | { ok: false; why: "repeated" } | { ok: false; why: "limit"; retryAfterSeconds: number };

// No method below waits for anything between reading and writing the storage. So two calls
// that arrive together run one after the other, and neither works with an old draft.
export class UserState extends DurableObject<Env> {
  // Read from storage each time, never from a class field: Cloudflare can stop an idle
  // object at any moment, and a field would be lost.
  getDraft(): Draft {
    return this.ctx.storage.kv.get<Draft>("draft") ?? EMPTY;
  }

  // Sets the quantity, it doesn't add to it. If an app sends the same call twice because the
  // network failed, the draft is still right. Quantity 0 takes the product out.
  setItem(item: DraftItem, customer?: string): Change {
    const draft = this.getDraft();
    if (this.isSubmitting()) return { ok: false, why: "submitting", draft };
    if (customer && draft.customer && !same(customer, draft.customer)) return { ok: false, why: "other_customer", draft };
    const name = draft.customer ?? customer;
    if (!name) return { ok: false, why: "no_customer", draft };

    const items = draft.items.filter((other) => !same(other.product, item.product));
    if (item.quantity > 0) items.push(item);
    if (items.length > MAX_PRODUCTS) return { ok: false, why: "too_many", draft };
    const changed = { customer: name, items };
    this.ctx.storage.kv.put("draft", changed);
    // An object has one alarm, so this replaces the last one: every change starts a new 24 hours.
    this.ctx.storage.setAlarm(Date.now() + DRAFT_LIFETIME_MS);
    return { ok: true, draft: changed };
  }

  clearDraft(): Change {
    const draft = this.getDraft();
    if (this.isSubmitting()) return { ok: false, why: "submitting", draft };
    this.removeDraft();
    return { ok: true, draft: EMPTY };
  }

  // Submitting takes three steps, because the order is saved in Neon, not here:
  // startSubmit (closes the draft), then Neon, then endSubmit. A second submit that arrives
  // in between is refused, so one draft can't become two orders.
  startSubmit(): Change {
    const draft = this.getDraft();
    if (this.isSubmitting()) return { ok: false, why: "submitting", draft };
    if (draft.items.length > 0) this.ctx.storage.kv.put("submittingSince", Date.now());
    return { ok: true, draft };
  }

  // saved: clear the draft. Not saved: keep it, so the user loses nothing.
  endSubmit(saved: boolean): void {
    if (saved) this.removeDraft();
    this.ctx.storage.kv.delete("submittingSince");
  }

  // Two checks. First: is this the same call again, more than 3 times in a row? Any other
  // write call in between starts the count again.
  // Second: 20 calls a minute. It remembers when the last calls came, and looks back one
  // minute from this moment. (Starting a new count at every full minute would let 40
  // through: 20 just before it and 20 just after.) A refused call isn't counted.
  takeWriteCall(fingerprint: string): WriteTurn {
    const now = Date.now();
    const last = this.ctx.storage.kv.get<{ fingerprint: string; times: number; at: number }>("lastWriteCall");
    const isSame = last !== undefined && last.fingerprint === fingerprint && now - last.at < REPEAT_MEMORY_MS;
    const times = isSame ? last.times + 1 : 1;
    if (times > REPEAT_LIMIT) return { ok: false, why: "repeated" };

    const recent = (this.ctx.storage.kv.get<number[]>("writeCalls") ?? []).filter((time) => now - time < WRITE_WINDOW_MS);
    if (recent.length >= WRITE_LIMIT) {
      return { ok: false, why: "limit", retryAfterSeconds: Math.ceil((recent[0] + WRITE_WINDOW_MS - now) / 1000) };
    }
    this.ctx.storage.kv.put("writeCalls", [...recent, now]);
    this.ctx.storage.kv.put("lastWriteCall", { fingerprint, times, at: now });
    return { ok: true };
  }

  // Cloudflare calls this when the alarm is due, even if nobody has used the object since.
  // It can run twice, and that does no harm: the second time there is nothing to delete.
  alarm(): void {
    if (this.isSubmitting()) {
      // The order may not be saved yet, so look again when the submit must be over.
      this.ctx.storage.setAlarm(Date.now() + SUBMIT_TIMEOUT_MS);
      return;
    }
    this.removeDraft();
  }

  private removeDraft(): void {
    this.ctx.storage.kv.delete("draft");
    this.ctx.storage.deleteAlarm(); // nothing left to clean up
  }

  private isSubmitting(): boolean {
    const since = this.ctx.storage.kv.get<number>("submittingSince");
    return since !== undefined && Date.now() - since < SUBMIT_TIMEOUT_MS;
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
