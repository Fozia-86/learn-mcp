// Step 11 instruction 3: every user has a box of their own, in every company.
import { describe, expect, it } from "vitest";
import { userState } from "../src/user-state";

const honey = { product: "Honey 500g", quantity: 2 };
const draft = { customer: "Rabia Cafe", items: [honey] };

describe("UserState", () => {
  it("starts empty and remembers a draft for the next request", async () => {
    const sara = { orgId: "org_A", userId: "sara" };
    expect(await userState(sara).getDraft()).toEqual({ customer: null, items: [] });
    await userState(sara).setItem(honey, "Rabia Cafe");
    // A new call to userState() is what the next request does: same name, same object.
    expect(await userState(sara).getDraft()).toEqual(draft);
  });

  it("gives the same user ID in two companies two different objects", async () => {
    const inA = { orgId: "org_A", userId: "user_1" };
    const inB = { orgId: "org_B", userId: "user_1" };
    await userState(inA).setItem(honey, "Rabia Cafe");
    expect(await userState(inB).getDraft()).toEqual({ customer: null, items: [] });
    expect(userState(inA).id.toString()).not.toBe(userState(inB).id.toString());
  });

  it("gives two users of one company two different objects", async () => {
    await userState({ orgId: "org_A", userId: "ali" }).setItem(honey, "Rabia Cafe");
    expect((await userState({ orgId: "org_A", userId: "zara" }).getDraft()).items).toEqual([]);
  });

  it("can't be tricked by an ID that contains the separator", async () => {
    await userState({ orgId: "org_A", userId: "x:user:y" }).setItem(honey, "Rabia Cafe");
    expect((await userState({ orgId: "org_A:user:x", userId: "y" }).getDraft()).items).toEqual([]);
  });
});
