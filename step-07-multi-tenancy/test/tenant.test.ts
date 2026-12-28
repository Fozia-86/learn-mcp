// The tenant module's helpers: names and envelopes always carry the company.
import { describe, expect, it } from "vitest";
import { tenantEnvelope, tenantFrom, tenantKey, tenantObjectName } from "../src/tenant";

const ali = { orgId: "org_A", userId: "user_1", role: "admin", tier: "shared", database: "HYPERDRIVE" } as const;
const zara = { ...ali, orgId: "org_B" }; // the same person in another company

describe("tenantKey (KV)", () => {
  it("starts with the company", () => {
    expect(tenantKey(ali, "settings")).toBe("org:org_A:settings");
    expect(tenantKey(ali, "cache", "orders")).toBe("org:org_A:cache:orders");
  });
  it("gives two companies two different keys for the same thing", () => {
    expect(tenantKey(ali, "settings")).not.toBe(tenantKey(zara, "settings"));
  });
  it("lets no part pretend to be another part", () => {
    expect(tenantKey(ali, "a:b")).not.toBe(tenantKey(ali, "a", "b"));
    expect(tenantKey({ orgId: "org_A:settings" }, "x")).not.toBe(tenantKey(ali, "settings", "x"));
  });
  it("refuses a missing company or a missing part", () => {
    expect(() => tenantKey({ orgId: "" }, "settings")).toThrow("empty part");
    expect(() => tenantKey(ali, "")).toThrow("empty part");
    expect(() => tenantKey(ali)).toThrow("what the key is for");
  });
});

describe("tenantObjectName (Durable Objects)", () => {
  it("is one object per user per company", () => {
    expect(tenantObjectName(ali)).toBe("org:org_A:user:user_1");
    expect(tenantObjectName(zara)).toBe("org:org_B:user:user_1");
  });
  it("refuses a missing user", () => {
    expect(() => tenantObjectName({ orgId: "org_A", userId: "" })).toThrow("empty part");
  });
});

describe("tenantEnvelope (background work)", () => {
  it("carries company, user and request, and leaves the role out", () => {
    expect(tenantEnvelope(ali, "req_1")).toEqual({ orgId: "org_A", userId: "user_1", requestId: "req_1" });
  });
  it("makes a new request ID when none is given", () => {
    expect(tenantEnvelope(ali).requestId).not.toBe(tenantEnvelope(ali).requestId);
  });
});

it("a request with no verified company stops here", () => {
  expect(() => tenantFrom(undefined)).toThrow("No verified company");
});
