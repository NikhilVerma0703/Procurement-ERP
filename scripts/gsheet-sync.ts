// npm run gsheet:sync — the PO Tracking Register in Google Sheets (docs/17-google-sheet-register.md).
//
//   npm run gsheet:sync                  one sync now (the first one makes the sheet and fills it)
//   npm run gsheet:sync -- --watch       keep it up to date while it runs: a sync every 2 minutes,
//                                        and within ~20 s of any PO change made outside the ERP's
//                                        screens (the screens sync on their own, in seconds)
//   npm run gsheet:sync -- --new-sheet   forget the current sheet and make a fresh one (the old one
//                                        stays in Drive, untouched)
//   npm run gsheet:sync -- --rebuild     lay the sheet out afresh, same link, keeping what was typed in
//                                        Payment Status, Pending Amount and Invoice Receipt Status
//   npm run gsheet:sync -- --live-copy   from now on fill it from the copy of the live ERP's POs in
//                                        data/google/live-pos.json (the local trial, owner 22-12-2026)
//   npm run gsheet:sync -- --from-erp    from now on fill it from this ERP's own database
//   npm run gsheet:sync -- --allow-removals   let this one sync mark or change many rows at once (else refused)
//
// Local tooling (owner, 18-12-2026: build and test locally first). On the Main ERP the 2-minute run
// is a Vercel cron instead (docs/17 §Production). One-way: it never writes a PO.
import { db } from "../src/lib/purchase/server/db";
import { ordersFingerprint } from "../src/lib/purchase/gsheet/source";
import { istStamp, syncRegister, type SyncOptions, type SyncOutcome } from "../src/lib/purchase/gsheet/sync";

const FULL_EVERY_MS = 2 * 60_000;
const LOOK_EVERY_MS = 20_000;

function report(r: SyncOutcome) {
  const when = istStamp(new Date());
  if (r.skipped) console.log(`${when}  not connected: ${r.error}`);
  else if (r.queued) console.log(`${when}  a sync was already running; it runs again to include this`);
  else if (!r.ok) console.log(`${when}  FAILED: ${r.error}`);
  else {
    const c = r.counts!;
    console.log(
      `${when}  ok in ${((r.ms ?? 0) / 1000).toFixed(1)} s · ${c.erpOrders} POs · ${c.added} added · ${c.updatedRows} rows updated (${c.cellsChanged} cells)` +
        (c.removed ? ` · ${c.removed} rows taken out` : "") +
        (c.notInErp || c.duplicates ? ` · ${c.notInErp + c.duplicates} kept for what was typed in them` : ""),
    );
  }
}

async function main() {
  const watch = process.argv.includes("--watch");
  const has = (flag: string) => process.argv.includes(flag);
  const opts: SyncOptions = {
    newSheet: has("--new-sheet"),
    rebuild: has("--rebuild"),
    allowRemovals: has("--allow-removals"),
    source: has("--live-copy") ? "snapshot" : has("--from-erp") ? "erp" : undefined,
  };
  const flags = process.argv.slice(2).filter((a) => a !== "--watch").join(" ");

  const first = await syncRegister(watch ? "Watcher started" : `npm run gsheet:sync${flags ? ` -- ${flags}` : ""}`, opts);
  report(first);
  if (first.spreadsheetUrl) console.log(`Sheet: ${first.spreadsheetUrl}`);
  if (!watch) {
    await db.$disconnect();
    process.exit(first.ok ? 0 : 1);
  }

  console.log(`Watching: a sync every ${FULL_EVERY_MS / 60_000} minutes, and on any PO change (looked at every ${LOOK_EVERY_MS / 1000} s). Ctrl+C stops.`);
  let seen = (await ordersFingerprint("erp")).seen;
  let lastFull = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, LOOK_EVERY_MS));
    try {
      const now = (await ordersFingerprint("erp")).seen;
      if (now !== seen) {
        seen = now;
        report(await syncRegister("PO change seen by the watcher"));
      } else if (Date.now() - lastFull >= FULL_EVERY_MS) {
        lastFull = Date.now();
        report(await syncRegister("Every 2 minutes"));
      }
    } catch (e) {
      console.error(`${istStamp(new Date())}  ${(e as Error).message}`);
    }
  }
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
