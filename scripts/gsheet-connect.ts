// npm run gsheet:connect — the one-time Google sign-in for the PO Tracking Register
// (docs/17-google-sheet-register.md).
//
// Opens Google's consent page in the browser; you sign in as procurement@pacific-surfaces.com
// and press Allow. Google sends the answer back to this script on 127.0.0.1 (the "loopback"
// flow Google offers Desktop-app clients), which saves the refresh token to
// data/google/oauth-token.json (gitignored). The token is never printed.
//
//   npm run gsheet:connect                  # sign in (must be procurement@pacific-surfaces.com)
//   npm run gsheet:connect -- --any-account # accept another account (testing only)
//   npm run gsheet:connect -- --no-open     # only print the address, to open in a browser of your choice
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { authUrl, clientFile, exchangeCode, loadClient, REGISTER_ACCOUNT, saveToken, tokenFile } from "../src/lib/purchase/gsheet/google";

const anyAccount = process.argv.includes("--any-account");
const noOpen = process.argv.includes("--no-open");

function openBrowser(url: string) {
  try {
    if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url.replace(/&/g, "^&")], { detached: true, stdio: "ignore" }).unref();
    else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  } catch {
    // The URL is printed as well.
  }
}

function page(title: string, text: string) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;padding:40px;max-width:640px"><h2>${title}</h2><p>${text}</p></body>`;
}

async function main() {
  const client = await loadClient();
  if (!client) {
    console.error(
      `No OAuth client found. Put the JSON downloaded from Google Cloud (Clients › Desktop app; its name starts client_secret_)\n` +
        `into this folder, under its own name or as oauth-client.json:\n  ${path.dirname(clientFile())}`,
    );
    process.exit(1);
  }

  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("hex");

  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const url = authUrl(client, redirectUri, challenge, state);

  const done = new Promise<number>((resolve) => {
    const timer = setTimeout(() => {
      console.error("No answer from Google within 10 minutes; nothing was saved.");
      resolve(1);
    }, 10 * 60_000);

    server.on("request", async (req, res) => {
      const u = new URL(req.url ?? "/", redirectUri);
      if (u.pathname !== "/") {
        res.writeHead(404).end();
        return;
      }
      const send = (code: number, title: string, text: string) => res.writeHead(code, { "content-type": "text/html; charset=utf-8" }).end(page(title, text));
      if (u.searchParams.get("state") !== state) return send(400, "Not this sign-in", "This answer does not belong to the sign-in that was started. Close this tab.");
      const error = u.searchParams.get("error");
      if (error) {
        send(400, "Not connected", `Google answered: ${error}. Nothing was saved.`);
        clearTimeout(timer);
        console.error(`Google answered: ${error}. Nothing was saved.`);
        return resolve(1);
      }
      const code = u.searchParams.get("code");
      if (!code) return send(400, "Not connected", "Google sent no code.");
      try {
        const token = await exchangeCode(client, code, redirectUri, verifier);
        if (!anyAccount && token.account !== REGISTER_ACCOUNT) {
          send(400, "Wrong account", `You signed in as ${token.account ?? "an unknown account"}. The register belongs to ${REGISTER_ACCOUNT}. Run the command again and pick that account. Nothing was saved.`);
          console.error(`Signed in as ${token.account ?? "unknown"}, not ${REGISTER_ACCOUNT}. Nothing was saved.`);
          clearTimeout(timer);
          return resolve(1);
        }
        await saveToken(token);
        send(200, "Connected", `The Procurement ERP may now keep the PO Tracking Register in the Google Drive of ${token.account}. You can close this tab.`);
        console.log(`Connected as ${token.account}. Token saved to ${tokenFile()}.`);
        console.log("Next: npm run gsheet:sync   (the first run makes the sheet and fills it).");
        clearTimeout(timer);
        resolve(0);
      } catch (e) {
        send(500, "Not connected", (e as Error).message);
        console.error((e as Error).message);
        clearTimeout(timer);
        resolve(1);
      }
    });
  });

  console.log(`Sign in as ${REGISTER_ACCOUNT} and press Allow. If no browser opens, open this address:\n\n${url}\n`);
  if (!noOpen) openBrowser(url);
  const exit = await done;
  server.close();
  process.exit(exit);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
