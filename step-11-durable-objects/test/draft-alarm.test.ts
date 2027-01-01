// Step 11 instruction 6: a draft that nobody touches for 24 hours is cleared.
// The tests don't wait for a day: runDurableObjectAlarm() runs the alarm now.
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { DRAFT_LIFETIME_MS, userState } from "../src/user-state";

const box = (userId: string) => userState({ orgId: "org_A", userId });
const honey = { product: "Honey 500g", quantity: 2 };
const alarmOf = (userId: string) => runInDurableObject(box(userId), (_, state) => state.storage.getAlarm());

describe("the draft's alarm", () => {
  it("is set for 24 hours after the last change", async () => {
    const before = Date.now();
    await box("sara").setItem(honey, "Rabia Cafe");
    const due = (await alarmOf("sara"))!;
    expect(due).toBeGreaterThanOrEqual(before + DRAFT_LIFETIME_MS);
    expect(due).toBeLessThanOrEqual(Date.now() + DRAFT_LIFETIME_MS);
  });

  it("starts again at every change, but not when the draft is only read", async () => {
    await box("moves").setItem(honey, "Rabia Cafe");
    // Pretend that 23 hours have passed: one hour is left.
    const oneHour = Date.now() + 60 * 60 * 1000;
    await runInDurableObject(box("moves"), (_, state) => state.storage.setAlarm(oneHour));
    await box("moves").getDraft();
    expect(await alarmOf("moves")).toBe(oneHour);
    await box("moves").setItem({ ...honey, quantity: 3 });
    expect(await alarmOf("moves")).toBeGreaterThan(oneHour);
  });

  it("clears the draft, and leaves other users' drafts alone", async () => {
    await box("old").setItem(honey, "Rabia Cafe");
    await box("other").setItem(honey, "Rabia Cafe");
    expect(await runDurableObjectAlarm(box("old"))).toBe(true);
    expect((await box("old").getDraft()).items).toEqual([]);
    expect((await box("other").getDraft()).items).toEqual([honey]);
  });

  it("is gone once the draft is cleared or submitted", async () => {
    await box("done").setItem(honey, "Rabia Cafe");
    await box("done").clearDraft();
    expect(await alarmOf("done")).toBeNull();
    await box("done").setItem(honey, "Rabia Cafe");
    await box("done").startSubmit();
    await box("done").endSubmit(true);
    expect(await alarmOf("done")).toBeNull();
  });

  it("waits while an order is being submitted", async () => {
    await box("busy").setItem(honey, "Rabia Cafe");
    await box("busy").startSubmit();
    await runDurableObjectAlarm(box("busy"));
    expect((await box("busy").getDraft()).items).toEqual([honey]);
    expect(await alarmOf("busy")).not.toBeNull();
  });
});
