// The GST lookup's provider in use: Appyflow (the owner, 30-11-2026: "the GST lookup must use APPYFLOW
// TECHNOLOGIES' GST verification API"). provider.ts is the seam; india-compliance.ts, the old site's own
// service, is the other implementation and is not wired in. Server only.
import "server-only";
import { appyflowProvider } from "./appyflow";
import type { GstProvider } from "./provider";

export const GST_PROVIDER: GstProvider = appyflowProvider;

/** Is the lookup set up (its key set)? Only this, never the key, leaves the server. */
export const gstApiConfigured = () => GST_PROVIDER.configured();
export const gstServerDown = (now = Date.now()) => GST_PROVIDER.serverDown(now);
export const resetGstServerDown = () => GST_PROVIDER.resetServerDown();
/** How long a lookup a person asked for may take; a lookup inside a save is given less (store.ts). */
export const GST_API_TIMEOUT_MS = 20_000;
/** The portal's taxpayer record for one checked GSTIN (GstApiError on failure). */
export const searchGstin = (gstin: string, opts: { timeoutMs?: number } = {}) => GST_PROVIDER.search(gstin, { timeoutMs: opts.timeoutMs ?? GST_API_TIMEOUT_MS });
