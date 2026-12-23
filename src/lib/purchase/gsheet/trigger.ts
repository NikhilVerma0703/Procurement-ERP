// The register's event-driven sync (docs/17): every PO write that answered ok asks for a
// sync after its response, so a PO approved in the ERP shows Approved in the Google Sheet
// within seconds instead of waiting for the 2-minute run (owner, 18-12-2026).
//
// Never in the way of the write itself: it runs inside next/server's after(), does nothing
// while Google is not connected, and a failure is only recorded (status page, sheet row 2).
import "server-only";
import { after } from "next/server";
import { googleConfigured } from "./google";
import { syncRegister } from "./sync";

/** A bulk Approve asks once for each PO: one sync, not yet begun, answers them all. */
let waitingSince = 0;
/** A wait older than this never began (its request was cut off): ask again. */
const WAIT_MS = 10_000;

export function syncRegisterAfter(reason: string): void {
  if (Date.now() - waitingSince < WAIT_MS) return;
  waitingSince = Date.now();
  const run = async () => {
    waitingSince = 0;
    try {
      const c = await googleConfigured();
      if (!c.client || !c.token) return;
      await syncRegister(reason, { changedOnly: true });
    } catch (e) {
      console.error("[gsheet] event sync failed", e);
    }
  };
  try {
    after(run);
  } catch {
    // Outside a request (a script): run it now, unawaited.
    void run();
  }
}
