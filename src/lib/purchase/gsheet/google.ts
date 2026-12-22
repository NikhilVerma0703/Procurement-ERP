// Google access for the PO Tracking Register (docs/17-google-sheet-register.md).
//
// Owner decision (18-12-2026): the register lives in the Google Drive of
// procurement@pacific-surfaces.com, and the ERP writes to it as that account
// through OAuth 2.0. The scope is drive.file: the ERP can open only the sheets
// it made itself, nothing else in that Drive. One-way: nothing here reads a
// value from the sheet back into the ERP.
//
// The credentials never sit in the code or in git:
//   - the OAuth client (Google Cloud › Clients › Desktop app) is the JSON file
//     data/google/oauth-client.json, or GSHEET_OAUTH_CLIENT_ID / _SECRET;
//   - the refresh token is written by `npm run gsheet:connect` to
//     data/google/oauth-token.json, or GSHEET_OAUTH_REFRESH_TOKEN.
// data/ is gitignored (company data). On a server the env variables are used.
// Server only; no Google library: two endpoints and fetch.
import "server-only";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/** The account the owner named for the register (18-12-2026). */
export const REGISTER_ACCOUNT = "procurement@pacific-surfaces.com";

export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/drive.file", "openid", "email"] as const;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

export const credentialsDir = () => path.join(process.cwd(), "data", "google");
export const clientFile = () => path.join(credentialsDir(), "oauth-client.json");
export const tokenFile = () => path.join(credentialsDir(), "oauth-token.json");

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

export interface GoogleToken {
  refreshToken: string;
  /** The Google account the token belongs to (from the sign-in), when known. */
  account: string | null;
}

/** Why a Google call failed, in the words the status page and the sheet's status line show. */
export type GoogleErrorKind = "not-configured" | "auth" | "not-found" | "forbidden" | "quota" | "network" | "api";

export class GoogleSheetError extends Error {
  constructor(message: string, readonly kind: GoogleErrorKind, readonly status?: number) {
    super(message);
    this.name = "GoogleSheetError";
  }
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * The client file in data/google: oauth-client.json, or the file as Google Cloud names it
 * (client_secret_<id>.apps.googleusercontent.com.json) dropped there unrenamed, or the
 * ".json.json" Windows makes when the name is typed with extensions hidden (owner's setup, 18-12-2026).
 */
async function clientFileFound(): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(credentialsDir());
  } catch {
    return null;
  }
  const exact = names.find((n) => n.toLowerCase() === "oauth-client.json") ?? names.find((n) => /^oauth-client(\.json)+$/i.test(n));
  if (exact) return path.join(credentialsDir(), exact);
  const google = names.filter((n) => /^client_secret.*\.json$/i.test(n));
  return google.length === 1 ? path.join(credentialsDir(), google[0]!) : null;
}

/** The OAuth client: the env pair first, else the JSON file Google Cloud downloads ("installed" for a Desktop app). */
export async function loadClient(): Promise<GoogleClient | null> {
  const id = process.env.GSHEET_OAUTH_CLIENT_ID?.trim();
  const secret = process.env.GSHEET_OAUTH_CLIENT_SECRET?.trim();
  if (id && secret) return { clientId: id, clientSecret: secret };
  const file = await clientFileFound();
  const json = file ? await readJson(file) : null;
  const c = (json?.installed ?? json?.web) as { client_id?: unknown; client_secret?: unknown } | undefined;
  if (typeof c?.client_id === "string" && typeof c?.client_secret === "string") return { clientId: c.client_id, clientSecret: c.client_secret };
  return null;
}

export async function loadToken(): Promise<GoogleToken | null> {
  const env = process.env.GSHEET_OAUTH_REFRESH_TOKEN?.trim();
  if (env) return { refreshToken: env, account: process.env.GSHEET_ACCOUNT?.trim() || null };
  const json = await readJson(tokenFile());
  if (typeof json?.refresh_token !== "string") return null;
  return { refreshToken: json.refresh_token, account: typeof json.account === "string" ? json.account : null };
}

/** Saved by `npm run gsheet:connect`: readable by this Windows user only in practice (data/ is local). */
export async function saveToken(t: GoogleToken & { scope: string }): Promise<void> {
  await mkdir(credentialsDir(), { recursive: true });
  const body = { refresh_token: t.refreshToken, account: t.account, scope: t.scope, connected_at: new Date().toISOString() };
  await writeFile(tokenFile(), JSON.stringify(body, null, 2), { encoding: "utf8", mode: 0o600 });
}

/** Is the ERP connected to Google at all (client and token present)? Nothing is called. */
export async function googleConfigured(): Promise<{ client: boolean; token: boolean; account: string | null }> {
  const [client, token] = await Promise.all([loadClient(), loadToken()]);
  return { client: !!client, token: !!token, account: token?.account ?? null };
}

// ---- the one-time sign-in (scripts/gsheet-connect.ts) ----

export function authUrl(client: GoogleClient, redirectUri: string, codeChallenge: string, state: string): string {
  const q = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    // offline + consent: Google hands a refresh token, so the sync keeps working without anyone signed in.
    access_type: "offline",
    prompt: "consent select_account",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
  });
  return `${AUTH_URL}?${q.toString()}`;
}

/** The email inside Google's id_token (it comes straight from Google's token endpoint over TLS). */
function emailOf(idToken: unknown): string | null {
  if (typeof idToken !== "string") return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: unknown };
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function exchangeCode(client: GoogleClient, code: string, redirectUri: string, codeVerifier: string): Promise<GoogleToken & { scope: string }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new GoogleSheetError(`Google refused the sign-in: ${String(body.error_description ?? body.error ?? res.statusText)}`, "auth", res.status);
  if (typeof body.refresh_token !== "string") {
    throw new GoogleSheetError("Google sent no refresh token. Remove the app's access at myaccount.google.com › Security › Third-party access, then connect again.", "auth");
  }
  return { refreshToken: body.refresh_token, account: emailOf(body.id_token), scope: String(body.scope ?? "") };
}

// ---- calls ----

let cached: { token: string; expiresAt: number; refreshToken: string } | null = null;

async function accessToken(force: boolean): Promise<string> {
  const [client, token] = await Promise.all([loadClient(), loadToken()]);
  if (!client) throw new GoogleSheetError("Google is not set up: the OAuth client file data/google/oauth-client.json is missing.", "not-configured");
  if (!token) throw new GoogleSheetError("Google is not connected yet: run `npm run gsheet:connect` and sign in as " + REGISTER_ACCOUNT + ".", "not-configured");
  if (!force && cached && cached.refreshToken === token.refreshToken && cached.expiresAt > Date.now() + 60_000) return cached.token;

  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: token.refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new GoogleSheetError(`Google could not be reached (${(e as Error).message}).`, "network");
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    cached = null;
    if (body.error === "invalid_grant") {
      throw new GoogleSheetError(
        `The Google authorisation has expired or was withdrawn. Run \`npm run gsheet:connect\` again and sign in as ${REGISTER_ACCOUNT}.`,
        "auth",
        res.status,
      );
    }
    if (body.error === "invalid_client" || body.error === "unauthorized_client") {
      throw new GoogleSheetError("The OAuth client is no longer valid (deleted or changed in Google Cloud). Download its JSON again into data/google/oauth-client.json.", "auth", res.status);
    }
    throw new GoogleSheetError(`Google refused the token refresh: ${String(body.error_description ?? body.error ?? res.statusText)}`, "auth", res.status);
  }
  cached = { token: String(body.access_token), expiresAt: Date.now() + Number(body.expires_in ?? 3600) * 1000, refreshToken: token.refreshToken };
  return cached.token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One Google API call, JSON in and out. A 401 refreshes the token once; 429 and 5xx
 * (Google's quota and its own hiccups) are retried with a growing wait; anything else
 * throws a GoogleSheetError worded for the person reading the status page.
 */
export async function googleFetch<T>(url: string, init: { method?: "GET" | "POST" | "PUT"; body?: unknown } = {}): Promise<T> {
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(refreshed);
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method ?? "GET",
        headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) {
      if (attempt < 3) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw new GoogleSheetError(`Google could not be reached (${(e as Error).message}).`, "network");
    }
    if (res.ok) return (await res.json()) as T;

    const err = (await res.json().catch(() => null)) as { error?: { message?: string; status?: string } } | null;
    const message = err?.error?.message ?? res.statusText;
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      cached = null;
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep(2 ** attempt * 1500 + Math.floor(Math.random() * 500));
      continue;
    }
    if (res.status === 404) throw new GoogleSheetError("The Google Sheet was not found: it was deleted, or the ERP lost access to it.", "not-found", 404);
    if (res.status === 403) {
      if (/has not been used|is disabled|SERVICE_DISABLED/i.test(message)) {
        throw new GoogleSheetError("The Google Sheets API is not switched on in the Google Cloud project (APIs & Services › Library › Google Sheets API › Enable).", "forbidden", 403);
      }
      throw new GoogleSheetError(`Google refused access: ${message}`, "forbidden", 403);
    }
    if (res.status === 429) throw new GoogleSheetError("Google's request limit was reached; the next sync tries again.", "quota", 429);
    throw new GoogleSheetError(`Google answered ${res.status}: ${message}`, "api", res.status);
  }
}
