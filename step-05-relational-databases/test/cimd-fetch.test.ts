// The Client ID Metadata Document fetcher (src/cimd-fetch.ts). Each test
// replaces fetch() with a fake answer, so nothing leaves the test.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientMetadata } from "../src/cimd-fetch";

const METADATA_URL = "https://chatgpt.com/oauth/client.json";

// Make the next fetch() answer with this status, and remember how it was called.
function fakeFetch(status: number, headers: Record<string, string> = {}) {
  const body = status === 200 ? JSON.stringify({ client_id: METADATA_URL }) : null;
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status, headers }));
}

afterEach(() => vi.restoreAllMocks());

describe("CIMD fetcher", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`refuses a ${status} redirect instead of following it`, async () => {
      fakeFetch(status, { Location: "https://evil.example/client.json" });
      await expect(fetchClientMetadata(METADATA_URL)).rejects.toThrow(`redirect (${status})`);
    });
  }

  it("lets 304 Not Modified through, so a cached document can be revalidated", async () => {
    const spy = fakeFetch(304);
    const response = await fetchClientMetadata(METADATA_URL, { headers: { "If-None-Match": '"v1"' } });
    expect(response.status).toBe(304);
    // The plugin's If-None-Match header reaches the request.
    const init = spy.mock.calls[0][1];
    expect(new Headers(init?.headers).get("If-None-Match")).toBe('"v1"');
  });

  it("returns a 200 document and never lets fetch() follow redirects itself", async () => {
    const spy = fakeFetch(200);
    const response = await fetchClientMetadata(METADATA_URL);
    expect(response.status).toBe(200);
    expect(spy.mock.calls[0][1]?.redirect).toBe("manual");
    expect(spy.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses plain http before sending anything", async () => {
    const spy = fakeFetch(200);
    await expect(fetchClientMetadata("http://chatgpt.com/oauth/client.json")).rejects.toThrow("HTTPS");
    expect(spy).not.toHaveBeenCalled();
  });
});
