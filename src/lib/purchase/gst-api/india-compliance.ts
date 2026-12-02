// THE INDIA COMPLIANCE PROVIDER — NOT WIRED IN. The owner chose Appyflow on 30-11-2026 (appyflow.ts is the one
// client.ts uses); this stays as the other implementation of the seam, for the old site's own service.
//
// India Compliance's GST Public API, called the way India Compliance 14 called it (api_classes/base.py
// BaseAPI, public.py PublicAPI.get_gstin_info): GET https://asp.resilient.tech/commonapi/search
// ?action=TP&gstin=…, with the account's key in `x-api-key` and a fresh `requestid`. The answer's
// `result` comes back; every failure becomes a GstApiError carrying India Compliance's own message.
//
// THE KEY IS SERVER ONLY. It is read from INDIA_COMPLIANCE_API_SECRET (the old site's api_secret, or
// its site config's ic_api_secret) on every call, sent only in the request header, never returned,
// thrown or logged: errors are built from the status code and the answer's own message, never from the
// request. Without the key nothing is called (gstApiConfigured() is false). Server only.
import "server-only";
import { randomBytes } from "node:crypto";
import { assertNotViewingAs } from "../server/write";
import { GSP_SERVER_DOWN, GstApiError, httpCodeError, httpStatusMessage, searchAnswer, GATEWAY_TIMEOUT } from "./rules";
import type { GstProvider } from "./provider";

const GST_API_ENV = "INDIA_COMPLIANCE_API_SECRET";
const GST_API_NOT_SET_UP = `The GST lookup is not set up yet: ${GST_API_ENV} is not set.`;

/** BaseAPI's BASE_URL and PublicAPI's BASE_PATH (sandbox mode was off on the old site). */
export const GST_API_BASE_URL = "https://asp.resilient.tech";
export const GST_SEARCH_PATH = "commonapi/search";
const GST_API_TIMEOUT_MS = 20_000;

/** The India Compliance API key, or null when the lookup is not set up. */
function apiKey(): string | null {
  const k = process.env[GST_API_ENV];
  return k && k.trim() ? k.trim() : null;
}

/** Is the lookup set up (India Compliance's is_api_enabled)? */
const configured = () => apiKey() !== null;

/** After a GSP/GST server failure the old site left the API alone for 60 seconds (cache "gst_server_error"). */
let serverDownUntil = 0;

/** The public search for one GSTIN (already checked): the answer's `result`. Throws GstApiError. */
async function searchGstin(gstin: string, opts: { timeoutMs?: number } = {}, retried = false): Promise<Record<string, unknown>> {
  const key = apiKey();
  if (!key) throw new GstApiError(GST_API_NOT_SET_UP);
  const url = `${GST_API_BASE_URL}/${GST_SEARCH_PATH}?${new URLSearchParams({ action: "TP", gstin }).toString()}`;
  // A paid request that sends a GSTIN to a third party: refused inside a View-as, as OCR is.
  await assertNotViewingAs("the GST lookup, India Compliance");
  let res: Response;
  try {
    res = await fetch(url, {
      method: "GET",
      // frappe.generate_hash(length=12): a random hex request id, which some endpoints require.
      headers: { "x-api-key": key, requestid: randomBytes(6).toString("hex"), accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? GST_API_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    // Our own wait running out counts as the gateway timeout (a GSP server error); a failed connection does not.
    if (timedOut) throw down(new GstApiError(GATEWAY_TIMEOUT, true));
    throw new GstApiError("Could not reach India Compliance's GST service. Check the connection and try again.");
  }

  const body = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
  } catch {
    /* not JSON: handled below */
  }

  const special = httpCodeError(res.status, json);
  if (special) throw special.serverDown ? down(special) : special;
  if (!res.ok) throw new GstApiError(httpStatusMessage(res.status, res.statusText, url));
  if (!json) throw new GstApiError(`Error parsing response: ${body.slice(0, 500)}`);
  // The API asks again with a fresh public key (BaseAPI._make_request).
  if (json.error_type === "invalid_public_key" && !retried) return searchGstin(gstin, opts, true);

  const a = searchAnswer(json, gstin);
  if ("error" in a) throw a.error.serverDown ? down(a.error) : a.error;
  return a.result;
}

function down(e: GstApiError): GstApiError {
  if (e.serverDown || e.message === GSP_SERVER_DOWN) serverDownUntil = Date.now() + 60_000;
  return e;
}

export const indiaComplianceProvider: GstProvider = {
  name: "India Compliance",
  envKey: GST_API_ENV,
  configured,
  serverDown: (now = Date.now()) => now < serverDownUntil,
  resetServerDown: () => {
    serverDownUntil = 0;
  },
  search: searchGstin,
};
