// The GSTIN lookup (docs/purchase/16-gstin-autofill.md): the transform of the GST portal's taxpayer record
// into a party's details as India Compliance made it on the old site, the titlecase it wrote names and
// addresses in, the status rules, the Appyflow client (wired in) and the India Compliance client (the
// seam's other provider) with `fetch` mocked, and the memory with the database mocked. No real API is
// called and no key is real. The Rajkamal answer is the old site's own (get_gstin_info("27AAACR6721N1Z2"),
// 30-11-2026); its raw portal fields are made to give that answer. Appyflow's answer wraps that record in
// taxpayerInfo, as its docs show (appyflow.in/verify-gst, 30-11-2026).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sql = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), fail: false, writes: 0 }));
vi.mock("@/lib/purchase/server/db", () => ({
  db: {
    $queryRaw: vi.fn(async (_s: TemplateStringsArray, gstin: string) => {
      if (sql.fail) throw new Error('relation "purchase_gstins" does not exist');
      const r = sql.rows.get(gstin);
      return r ? [r] : [];
    }),
    $executeRaw: vi.fn(async (_s: TemplateStringsArray, ...v: unknown[]) => {
      if (sql.fail) throw new Error('relation "purchase_gstins" does not exist');
      sql.writes++;
      const [gstin, status, registration_date, cancelled_date, is_blocked, last_updated_on, info, info_fetched_at] = v as [string, string, string | null, string | null, boolean, Date, string, Date];
      sql.rows.set(gstin, {
        gstin, status, is_blocked, last_updated_on, info: JSON.parse(info), info_fetched_at,
        registration_date: registration_date ? new Date(`${registration_date}T00:00:00Z`) : null,
        cancelled_date: cancelled_date ? new Date(`${cancelled_date}T00:00:00Z`) : null,
      });
      return 1;
    }),
  },
}));

import { GST_PROVIDER, resetGstServerDown, searchGstin, gstApiConfigured } from "@/lib/purchase/gst-api/client";
import { indiaComplianceProvider } from "@/lib/purchase/gst-api/india-compliance";
import {
  addressByPincode, archiveFresh, extractAddressLines, gstinFieldProblem, gstinInfoFromResult, panFieldProblem, partyTypeFromPan,
  statusRefreshRequired, statusRowFromResult, statusTone, transactionGstinProblem, GST_API_NOT_SET_UP,
} from "@/lib/purchase/gst-api/rules";
import { gstinStatus, lookedUpGstCategory, lookupGstinInfo, readGstinStatus } from "@/lib/purchase/gst-api/store";
import { titlecase } from "@/lib/purchase/gst-api/titlecase";

const RAJKAMAL = "27AAACR6721N1Z2";
/** The portal's answer for Rajkamal, as India Compliance's search returns it (fields made to match the old site's output). */
const RAJKAMAL_RESULT = {
  gstin: RAJKAMAL,
  lgnm: "RAJKAMAL BAR-SCAN SYSTEMS PRIVATE LIMITED",
  tradeNam: "RAJKAMAL BARSCAN",
  ctb: "Private Limited Company",
  dty: "Regular",
  sts: "Active",
  rgdt: "01/07/2017",
  cxdt: "",
  pradr: { addr: { bno: "A 36", flno: "FIRST FLOOR", bnm: "GIRIRAJ INDUSTRIAL ESTATE", st: "MAHAKALI CAVES ROAD", loc: "ANDHERI EAST", dst: "Mumbai Suburban", stcd: "Maharashtra", pncd: "400093", city: "" }, ntr: "Supplier of Services" },
  adadr: [
    { addr: { bno: "UNIT 4", flno: "", bnm: "SAGAR TECH PLAZA", st: "SAKINAKA JUNCTION", loc: "ANDHERI EAST", dst: "Mumbai Suburban", stcd: "Maharashtra", pncd: "400072", city: "" } },
    { addr: { bno: "12", flno: "", bnm: "MIDC", st: "", loc: "BHOSARI", dst: "Pune", stcd: "Maharashtra", pncd: "411026", city: "PUNE" } },
  ],
};

const APPY = (taxpayerInfo: unknown) => new Response(JSON.stringify({ taxpayerInfo, filing: [], compliance: { filingFrequency: null } }), { status: 200 });
const ok = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  sql.rows.clear();
  sql.fail = false;
  sql.writes = 0;
  resetGstServerDown();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("APPYFLOW_GST_KEY_SECRET", "test-key-not-real");
  vi.stubEnv("INDIA_COMPLIANCE_API_SECRET", "ic-test-key-not-real");
  indiaComplianceProvider.resetServerDown();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("titlecase (India Compliance's, the package's branch the old site ran)", () => {
  it("writes the portal's capitals as the old site's names and addresses", () => {
    expect(titlecase("RAJKAMAL BAR-SCAN SYSTEMS PRIVATE LIMITED")).toBe("Rajkamal Bar-Scan Systems Private Limited");
    expect(titlecase("PLOT NO.111, SY NO.27 AND 32, BANDENALLASANDRA INDUSTRIAL LAYOUT")).toBe("Plot NO.111, Sy NO.27 and 32, Bandenallasandra Industrial Layout");
    expect(titlecase("MIDC ROAD, SEZ AREA")).toBe("MIDC Road, SEZ Area");
    expect(titlecase("Sez unit of gst")).toBe("SEZ Unit of GST");
    expect(titlecase("")).toBe("");
  });
});

describe("the search's answer as the party's details (gstin_info.py)", () => {
  it("gives the old site's Rajkamal answer", () => {
    const info = gstinInfoFromResult(RAJKAMAL_RESULT);
    expect(info).toMatchObject({ gstin: RAJKAMAL, business_name: "Rajkamal Bar-Scan Systems Private Limited", gst_category: "Registered Regular", status: "Active" });
    expect(info.permanent_address).toEqual({
      address_line1: "A 36, First Floor, Giriraj Industrial Estate",
      address_line2: "Mahakali Caves Road, Andheri East",
      city: "Mumbai Suburban",
      state: "Maharashtra",
      pincode: "400093",
      country: "India",
    });
    expect(info.all_addresses).toHaveLength(3);
    expect(info.all_addresses![0]).toEqual(info.permanent_address);
    expect(addressByPincode(info, "411026")).toMatchObject({ address_line1: "12, MIDC", city: "Pune" });
    expect(addressByPincode(info, "4110")).toBeNull();
  });

  it("names a proprietor by trade name, maps the taxpayer type, and has no address without pradr", () => {
    const info = gstinInfoFromResult({ gstin: "X", lgnm: "RAVI KUMAR", tradeNam: "SHREE BALAJI TRADERS", ctb: "Proprietorship", dty: "Composition", sts: "Active" });
    expect(info).toEqual({ gstin: "X", business_name: "Shree Balaji Traders", gst_category: "Registered Composition", status: "Active" });
    expect(gstinInfoFromResult({ dty: "SEZ Developer" }).gst_category).toBe("SEZ");
    expect(gstinInfoFromResult({ dty: "Something New" }).gst_category).toBe("");
  });

  it("merges and divides an address into two lines, dropping repeats", () => {
    // The city repeats the district: dropped. The street goes to the shorter line, even an empty one
    // (Python's own trailing ", "); a two-letter word of consonants is not an acronym.
    expect(extractAddressLines({ bno: "5", bnm: "", st: "MG ROAD", loc: "", dst: "Pune", city: "Pune" })).toEqual(["5", "Mg Road, "]);
    expect(extractAddressLines({ bno: "A WING, 1201", bnm: "TOWER", st: "LBS MARG", loc: "GHATKOPAR", city: "" })).toEqual(["A Wing, 1201, Tower", "LBS Marg, Ghatkopar"]);
    expect(extractAddressLines({ bno: ",12,", st: "" })).toEqual(["12", ""]);
  });
});

describe("the forms' rules", () => {
  it("checks the GSTIN as it is typed: nothing until complete, then its message", () => {
    expect(gstinFieldProblem("27AAACR67")).toBeNull();
    expect(gstinFieldProblem(RAJKAMAL)).toBeNull();
    expect(gstinFieldProblem(RAJKAMAL.toLowerCase())).toBeNull();
    expect(gstinFieldProblem(`${RAJKAMAL}9`)).toBe("GSTIN/UIN should be 15 characters long");
    expect(gstinFieldProblem("27AAACR6721N1Z3")).toBe("Invalid GSTIN! The check digit validation has failed. Please ensure you've typed the GSTIN correctly.");
  });

  it("checks a PAN and reads the party type from it", () => {
    expect(panFieldProblem("AAACR672")).toBeNull();
    expect(panFieldProblem("AAACR6721N")).toBeNull();
    expect(panFieldProblem("AAAC16721N")).toBe("Invalid PAN format");
    expect(panFieldProblem("AAACR6721NX")).toBe("PAN should be 10 characters long");
    expect(partyTypeFromPan("AAACR6721N")).toBe("Company");
    expect(partyTypeFromPan("AAAFR6721N")).toBe("Partnership");
    expect(partyTypeFromPan("AAAPR6721N")).toBe("Individual");
  });

  it("colours the status line as get_gstin_status_desc did", () => {
    expect(statusTone("Active")).toBe("green");
    expect(statusTone("Cancelled")).toBe("red");
    expect(statusTone("Not Available")).toBe("gray");
    expect(statusTone("Inactive")).toBe("orange");
  });

  it("stops a draft PO as transaction.js did: before registration, after cancellation, or not Active", () => {
    const base = { gstin: RAJKAMAL, status: "Active", registrationDate: "2017-07-01", cancelledDate: null };
    expect(transactionGstinProblem(base, "2026-11-30")).toBeNull();
    expect(transactionGstinProblem(null, "2026-11-30")).toBeNull();
    expect(transactionGstinProblem(base, "2017-06-30")).toEqual({ title: "Invalid Party GSTIN", message: "Supplier GSTIN is Registered on 01-07-2017. Please make sure that the Date is on or after 01-07-2017" });
    const cancelled = { ...base, status: "Cancelled", cancelledDate: "2025-04-01" };
    expect(transactionGstinProblem(cancelled, "2025-03-31")).toBeNull();
    expect(transactionGstinProblem(cancelled, "2025-04-01")).toEqual({ title: "Invalid Party GSTIN", message: "Supplier GSTIN is Cancelled from 01-04-2025. Please make sure that the Date is before 01-04-2025" });
    expect(transactionGstinProblem({ ...base, status: "Inactive" }, "2026-11-30")).toEqual({ title: "Invalid GSTIN Status", message: "Status of Supplier GSTIN is Inactive" });
    expect(transactionGstinProblem({ ...base, status: "Invalid", registrationDate: null }, "2026-11-30")?.message).toBe(`Registration date not found for party GSTIN ${RAJKAMAL}. Please make sure GSTIN is registered.`);
  });

  it("refreshes a status only for a dated draft, with the API on, when missing, unsettled or 30 days old", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    const fresh = { status: "Active", lastUpdatedOn: "2026-11-20T10:00:00Z" };
    const ctx = { apiEnabled: true, transactionDate: "2026-11-30", docstatus: 0 };
    expect(statusRefreshRequired(fresh, now, ctx)).toBe(false);
    expect(statusRefreshRequired(null, now, ctx)).toBe(true);
    expect(statusRefreshRequired({ ...fresh, status: "Suspended" }, now, ctx)).toBe(true);
    expect(statusRefreshRequired({ ...fresh, lastUpdatedOn: "2026-10-31T10:00:00Z" }, now, ctx)).toBe(true);
    expect(statusRefreshRequired(null, now, { ...ctx, apiEnabled: false })).toBe(false);
    expect(statusRefreshRequired(null, now, { ...ctx, transactionDate: null })).toBe(false);
    expect(statusRefreshRequired(null, now, { ...ctx, docstatus: 1 })).toBe(false);
  });

  it("keeps a lookup for 7 days", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    expect(archiveFresh("2026-11-24T10:00:01Z", now)).toBe(true);
    expect(archiveFresh("2026-11-23T10:00:00Z", now)).toBe(false);
    expect(archiveFresh(null, now)).toBe(false);
  });

  it("reads the status row a search leaves (GSTIN.before_save)", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    expect(statusRowFromResult({ gstin: RAJKAMAL, sts: "Cancelled", rgdt: "01/07/2017", cxdt: "" }, RAJKAMAL, now)).toEqual({
      gstin: RAJKAMAL, status: "Cancelled", registrationDate: "2017-07-01", cancelledDate: "2017-07-01", isBlocked: false, lastUpdatedOn: now.toISOString(),
    });
    expect(statusRowFromResult({ sts: "ACT", rgdt: "31/02/2020" }, RAJKAMAL, now)).toMatchObject({ status: "Active", registrationDate: null });
  });
});

describe("the Appyflow client, wired in (fetch mocked)", () => {
  const appy = (taxpayerInfo: unknown) => ok({ taxpayerInfo, filing: [], compliance: { filingFrequency: null } });

  it("is the provider in use, keyed by APPYFLOW_GST_KEY_SECRET", () => {
    expect(GST_PROVIDER.name).toBe("Appyflow");
    expect(GST_PROVIDER.envKey).toBe("APPYFLOW_GST_KEY_SECRET");
    expect(GST_API_NOT_SET_UP).toContain("APPYFLOW_GST_KEY_SECRET");
  });

  it("posts gstNo and key_secret to verifyGST, the key in the body only, and answers taxpayerInfo", async () => {
    fetchMock.mockResolvedValueOnce(appy(RAJKAMAL_RESULT));
    expect(await searchGstin(RAJKAMAL)).toEqual(RAJKAMAL_RESULT);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://appyflow.in/api/verifyGST");
    expect(init!.method).toBe("POST");
    expect(JSON.parse(String(init!.body))).toEqual({ gstNo: RAJKAMAL, key_secret: "test-key-not-real" });
    expect(JSON.stringify(init!.headers)).not.toContain("test-key-not-real");
    expect(url).not.toContain("test-key-not-real");
  });

  it("says plainly that it is not set up, and calls nothing, without the key", async () => {
    vi.stubEnv("APPYFLOW_GST_KEY_SECRET", " ");
    expect(gstApiConfigured()).toBe(false);
    await expect(searchGstin(RAJKAMAL)).rejects.toThrow("The GST lookup is not set up yet: APPYFLOW_GST_KEY_SECRET is not set.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says Appyflow's own message for an error, else its status, never the key", async () => {
    const cases: [Response, string][] = [
      [ok({ error: true, message: "Invalid GST Number" }), "Invalid GST Number"],
      [ok({ error: true, message: "Invalid key_secret test-key-not-real" }), "Invalid key_secret *****"],
      [ok({ error: true }), "The GST lookup failed (Appyflow gave no reason)."],
      [new Response("x", { status: 502, statusText: "Bad Gateway" }), "The GST lookup failed: Appyflow answered 502 Bad Gateway."],
      [new Response("<html>oops</html>", { status: 200 }), "Error parsing response: <html>oops</html>"],
      [ok({ filing: [] }), "Appyflow's answer has no taxpayer details for this GSTIN."],
    ];
    for (const [res, message] of cases) {
      fetchMock.mockResolvedValueOnce(res);
      const err = await searchGstin(RAJKAMAL).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe(message);
      expect((err as Error).message).not.toContain("test-key-not-real");
    }
  });

  it("turns Appyflow's record into the old site's answer", async () => {
    fetchMock.mockResolvedValueOnce(appy(RAJKAMAL_RESULT));
    expect(gstinInfoFromResult(await searchGstin(RAJKAMAL))).toMatchObject({ business_name: "Rajkamal Bar-Scan Systems Private Limited", gst_category: "Registered Regular", status: "Active" });
  });
});

describe("the India Compliance provider (not wired in; fetch mocked)", () => {
  it("calls the old site's endpoint with the key in x-api-key only", async () => {
    fetchMock.mockResolvedValueOnce(ok({ success: true, result: RAJKAMAL_RESULT }));
    expect(await indiaComplianceProvider.search(RAJKAMAL)).toEqual(RAJKAMAL_RESULT);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://asp.resilient.tech/commonapi/search?action=TP&gstin=${RAJKAMAL}`);
    const headers = init!.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("ic-test-key-not-real");
    expect(headers.requestid).toMatch(/^[0-9a-f]{12}$/);
    expect(url).not.toContain("ic-test-key-not-real");
  });

  it("says plainly that it is not set up, and calls nothing, without the key", async () => {
    vi.stubEnv("INDIA_COMPLIANCE_API_SECRET", "");
    expect(indiaComplianceProvider.configured()).toBe(false);
    await expect(indiaComplianceProvider.search(RAJKAMAL)).rejects.toThrow("INDIA_COMPLIANCE_API_SECRET is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers India Compliance's messages for the API's failures, never the key", async () => {
    const cases: [Response, string][] = [
      [ok({ error: "access_denied" }, 403), "Error establishing connection to GSP. Please contact India Compliance API support at api-support@indiacompliance.app."],
      [ok({}, 401), "Error establishing connection to GSP. Please contact India Compliance API support at api-support@indiacompliance.app."],
      [ok({}, 429), "Your India Compliance API credits have exhausted"],
      [ok({}, 403), "Your India Compliance API key is invalid"],
      [ok({ success: false, message: "Invalid GSTIN pattern" }), "Invalid GSTIN pattern"],
      [new Response("<html>oops</html>", { status: 200 }), "Error parsing response: <html>oops</html>"],
      [new Response("x", { status: 500, statusText: "Internal Server Error" }), `500 Server Error: Internal Server Error for url: https://asp.resilient.tech/commonapi/search?action=TP&gstin=${RAJKAMAL}`],
    ];
    for (const [res, message] of cases) {
      fetchMock.mockResolvedValueOnce(res);
      const err = await indiaComplianceProvider.search(RAJKAMAL).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe(message);
      expect((err as Error).message).not.toContain("ic-test-key-not-real");
    }
  });

  it("answers a GSTIN the portal does not know as status Invalid (FO8000)", async () => {
    fetchMock.mockResolvedValueOnce(ok({ success: false, errorCode: "FO8000", message: "No records found" }));
    const r = await indiaComplianceProvider.search(RAJKAMAL);
    expect(r).toMatchObject({ sts: "Invalid", gstin: RAJKAMAL });
    expect(gstinInfoFromResult(r)).toEqual({ gstin: RAJKAMAL, business_name: "", gst_category: "", status: "Invalid" });
  });

  it("asks once more for a new public key", async () => {
    fetchMock.mockResolvedValueOnce(ok({ success: false, error_type: "invalid_public_key", message: "x" })).mockResolvedValueOnce(ok({ success: true, result: RAJKAMAL_RESULT }));
    expect(await indiaComplianceProvider.search(RAJKAMAL)).toEqual(RAJKAMAL_RESULT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("the lookup and its memory (database mocked)", () => {
  const now = new Date("2026-11-30T10:00:00Z");

  it("fetches once, keeps the answer and the status, and uses it again for 7 days", async () => {
    fetchMock.mockImplementation(async () => APPY(RAJKAMAL_RESULT));
    const first = await lookupGstinInfo(RAJKAMAL.toLowerCase(), { throwError: true, now });
    expect(first.business_name).toBe("Rajkamal Bar-Scan Systems Private Limited");
    expect(sql.writes).toBe(1);
    expect(await readGstinStatus(RAJKAMAL)).toMatchObject({ status: "Active", registrationDate: "2017-07-01" });
    await lookupGstinInfo(RAJKAMAL, { throwError: true, now: new Date("2026-12-06T10:00:00Z") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await lookupGstinInfo(RAJKAMAL, { throwError: true, now: new Date("2026-12-08T10:00:00Z") });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("works without the table: every lookup is a fresh call", async () => {
    sql.fail = true;
    fetchMock.mockImplementation(async () => APPY(RAJKAMAL_RESULT));
    expect((await lookupGstinInfo(RAJKAMAL, { throwError: true, now })).status).toBe("Active");
    expect(await readGstinStatus(RAJKAMAL)).toBeNull();
  });

  it("without the table, skips the automatic lookups (a save's category, a draft's status), never the asked ones", async () => {
    sql.fail = true;
    fetchMock.mockImplementation(async () => APPY(RAJKAMAL_RESULT));
    expect(await lookedUpGstCategory(RAJKAMAL)).toBeNull();
    expect(await gstinStatus(RAJKAMAL, { transactionDate: "2026-11-30", now })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await gstinStatus(RAJKAMAL, { force: true, now })).toMatchObject({ status: "Active" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives a lookup inside a save a shorter wait", async () => {
    fetchMock.mockImplementation(async () => APPY(RAJKAMAL_RESULT));
    const spy = vi.spyOn(AbortSignal, "timeout");
    await lookedUpGstCategory(RAJKAMAL);
    expect(spy).toHaveBeenLastCalledWith(8_000);
    sql.rows.clear();
    await lookupGstinInfo(RAJKAMAL, { throwError: true, now });
    expect(spy).toHaveBeenLastCalledWith(20_000);
    spy.mockRestore();
  });

  it("refuses an invalid GSTIN before any call", async () => {
    await expect(lookupGstinInfo("27AAACR6721N1Z3", { throwError: true, now })).rejects.toThrow(/check digit/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never fails a save: the category is null on any failure, or without the key", async () => {
    fetchMock.mockResolvedValueOnce(ok({}, 429));
    expect(await lookedUpGstCategory(RAJKAMAL)).toBeNull();
    fetchMock.mockResolvedValueOnce(APPY({ ...RAJKAMAL_RESULT, dty: "SEZ Unit" }));
    expect(await lookedUpGstCategory(RAJKAMAL)).toBe("SEZ");
    vi.stubEnv("APPYFLOW_GST_KEY_SECRET", "");
    sql.rows.clear();
    expect(await lookedUpGstCategory(RAJKAMAL)).toBeNull();
  });

  it("leaves the API alone for a minute after the service failed on its side", async () => {
    fetchMock.mockResolvedValueOnce(new Response("down", { status: 503, statusText: "Service Unavailable" }));
    await expect(lookupGstinInfo(RAJKAMAL, { throwError: true, now: new Date() })).rejects.toThrow("Appyflow answered 503");
    expect(await lookupGstinInfo(RAJKAMAL, { throwError: false, now: new Date() })).toEqual({});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a status: kept for a party's form, fetched for a dated draft, forced by refresh", async () => {
    fetchMock.mockImplementation(async () => APPY({ ...RAJKAMAL_RESULT, sts: "Cancelled", cxdt: "01/04/2025" }));
    expect(await gstinStatus(RAJKAMAL, { now })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    const fetched = await gstinStatus(RAJKAMAL, { transactionDate: "2026-11-30", docstatus: 0, now });
    expect(fetched).toMatchObject({ status: "Cancelled", cancelledDate: "2025-04-01" });
    expect(transactionGstinProblem(fetched, "2026-11-30")?.message).toBe("Supplier GSTIN is Cancelled from 01-04-2025. Please make sure that the Date is before 01-04-2025");
    // A Cancelled row 1 day old is not fetched again; a forced refresh is.
    await gstinStatus(RAJKAMAL, { transactionDate: "2026-11-30", now: new Date("2026-12-01T10:00:00Z") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await gstinStatus(RAJKAMAL, { force: true, now });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a draft's refresh that fails answers what is kept", async () => {
    sql.rows.set(RAJKAMAL, { gstin: RAJKAMAL, status: "Suspended", registration_date: new Date("2017-07-01T00:00:00Z"), cancelled_date: null, is_blocked: false, last_updated_on: new Date("2026-11-29T00:00:00Z"), info: null, info_fetched_at: null });
    fetchMock.mockResolvedValueOnce(ok({}, 429));
    expect(await gstinStatus(RAJKAMAL, { transactionDate: "2026-11-30", now })).toMatchObject({ status: "Suspended" });
  });
});
