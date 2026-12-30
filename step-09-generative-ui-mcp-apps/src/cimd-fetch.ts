// Fetches a Client ID Metadata Document (an AI app's description of itself,
// such as https://chatgpt.com/oauth/client.json) for the cimd() plugin.
//
// Better Auth ships a fetcher for Node.js only (it uses node:dns to pin the
// address). On Workers, outgoing fetch() runs on Cloudflare's network, which
// can't reach private or internal addresses, so we use plain fetch() and add
// the rules that are ours to keep:
// - HTTPS only.
// - Never follow a redirect: a metadata URL that redirects could send us to
//   a document the app doesn't own.
// - 304 Not Modified is NOT a redirect. The plugin revalidates a cached
//   document with If-None-Match, and 304 means "your copy is still good".
// - Give up after 5 seconds, so a slow host can't hold a sign-in open.
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const TIMEOUT_MS = 5_000;

export async function fetchClientMetadata(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.protocol !== "https:") {
    throw new TypeError(`Client metadata must be fetched over HTTPS, not ${url.protocol}`);
  }
  const response = await fetch(input, {
    ...init,
    redirect: "manual",
    signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  });
  if (REDIRECT_STATUSES.has(response.status)) {
    throw new TypeError(`Client metadata at ${url.href} answered with a redirect (${response.status}), which is refused`);
  }
  return response;
}
