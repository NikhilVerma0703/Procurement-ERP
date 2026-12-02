// APPYFLOW TECHNOLOGIES' GST verification API (the owner's choice, 30-11-2026; https://appyflow.in/verify-gst/,
// read that day): POST https://appyflow.in/api/verifyGST with `gstNo` and `key_secret` (the docs allow GET with
// a query string or POST with a JSON or form body; POST keeps the key out of every URL and log). Its answer is
// { taxpayerInfo: { the GST portal's record }, filing, compliance }; an error is { error: true, message }.
// The docs give no HTTP codes and no particular messages, so a failure is said with Appyflow's own message,
// else plainly by its status.
//
// THE KEY IS SERVER ONLY: read from APPYFLOW_GST_KEY_SECRET on every call, sent only in the request body,
// never returned, thrown or logged (every message is scrubbed of it besides). Server only.
import "server-only";
import { assertNotViewingAs } from "../server/write";
import { GATEWAY_TIMEOUT, GstApiError } from "./rules";
import type { GstProvider } from "./provider";

export const APPYFLOW_URL = "https://appyflow.in/api/verifyGST";
export const APPYFLOW_ENV = "APPYFLOW_GST_KEY_SECRET";
const TIMEOUT_MS = 20_000;

function apiKey(): string | null {
  const k = process.env[APPYFLOW_ENV];
  return k && k.trim() ? k.trim() : null;
}

let serverDownUntil = 0;
const down = (e: GstApiError) => {
  serverDownUntil = Date.now() + 60_000;
  return e;
};

async function search(gstin: string, opts: { timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
  const key = apiKey();
  if (!key) throw new GstApiError(`The GST lookup is not set up yet: ${APPYFLOW_ENV} is not set.`);
  // Whatever comes back is said without the key, even if a server echoed it.
  const scrub = (m: string) => m.split(key).join("*****");

  // A paid request that sends a GSTIN to a third party: refused inside a View-as, as OCR is.
  await assertNotViewingAs("the GST lookup, Appyflow");
  let res: Response;
  try {
    res = await fetch(APPYFLOW_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ gstNo: gstin, key_secret: key }),
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw down(new GstApiError(GATEWAY_TIMEOUT, true));
    throw new GstApiError("Could not reach Appyflow's GST service. Check the connection and try again.");
  }

  const body = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
  } catch {
    /* not JSON: handled below */
  }

  const message = typeof json?.message === "string" && json.message.trim() ? scrub(json.message.trim()) : null;
  if (json?.error === true || json?.error === "true") throw new GstApiError(message ?? "The GST lookup failed (Appyflow gave no reason).");
  if (!res.ok) {
    const e = new GstApiError(message ?? `The GST lookup failed: Appyflow answered ${res.status}${res.statusText ? ` ${res.statusText}` : ""}.`, res.status >= 500);
    throw res.status >= 500 ? down(e) : e;
  }
  if (!json) throw new GstApiError(scrub(`Error parsing response: ${body.slice(0, 500)}`));
  const info = json.taxpayerInfo;
  if (!info || typeof info !== "object" || Array.isArray(info)) throw new GstApiError(message ?? "Appyflow's answer has no taxpayer details for this GSTIN.");
  return info as Record<string, unknown>;
}

export const appyflowProvider: GstProvider = {
  name: "Appyflow",
  envKey: APPYFLOW_ENV,
  configured: () => apiKey() !== null,
  serverDown: (now = Date.now()) => now < serverDownUntil,
  resetServerDown: () => {
    serverDownUntil = 0;
  },
  search,
};
