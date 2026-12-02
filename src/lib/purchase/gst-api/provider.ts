// The one seam between the GSTIN lookup (store.ts) and the service that answers it. A provider searches one
// GSTIN and answers the GST portal's taxpayer record (gstin, lgnm, tradeNam, ctb, dty, sts, rgdt, cxdt,
// pradr, adadr …), which rules.ts turns into the party's details the way India Compliance did on the old
// site. client.ts names the provider in use (Appyflow, the owner's choice of 30-11-2026). Types only.

export interface GstProvider {
  /** Shown nowhere but the docs and tests. */
  name: string;
  /** The server-only environment variable that holds the key. */
  envKey: string;
  /** Is the key set? Only this, never the key, may leave the server. */
  configured: () => boolean;
  /** Was the service found down in the last minute (leave it alone)? */
  serverDown: (now?: number) => boolean;
  /** For tests. */
  resetServerDown: () => void;
  /** The portal's taxpayer record for one checked GSTIN. Throws GstApiError with a message fit for the user. */
  search: (gstin: string, opts?: { timeoutMs?: number }) => Promise<Record<string, unknown>>;
}
