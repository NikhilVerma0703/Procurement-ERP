// India Compliance's titlecase (gst_india/utils/__init__.py titlecase): Python's `titlecase` package
// (2.4.x, pinned "titlecase~=2.3" by India Compliance 14) with India Compliance's callback, which keeps
// GST abbreviations (SEZ, GST, CGST, …) in capitals and an all-caps word ending in IDC (GIDC, MIDC) as
// it is. The GST portal answers in capitals ("RAJKAMAL BAR-SCAN SYSTEMS PRIVATE LIMITED"); this is
// what turned that into "Rajkamal Bar-Scan Systems Private Limited" on the old site. A line-for-line
// port of the package's titlecase(), its branch without the `regex` module, which is the one the old
// site ran: its autofilled addresses read "Plot NO.111, Sy NO.27 and 32" (the inline-period rule over
// \w, digits included), as only that branch writes. Python's \w is Unicode: [\p{L}\p{N}_] here. Pure.

/** gst_india/constants ABBREVIATIONS. */
const ABBREVIATIONS = new Set(["SEZ", "GST", "CGST", "SGST", "IGST", "CESS", "HSN"]);

const SMALL = String.raw`a|an|and|as|at|but|by|en|for|if|in|of|on|or|the|to|v\.?|via|vs\.?`;
// The package's PUNCT, escaped for a Unicode-mode character class.
const PUNCT = "!\"“#$%&'‘()*+,\\-–‒—―./:;?@\\[\\\\\\]_`{|}~";

const SMALL_WORDS = new RegExp(`^(${SMALL})$`, "iu");
const SMALL_FIRST = new RegExp(`^([${PUNCT}]*)(${SMALL})\\b`, "iu");
const SMALL_LAST = new RegExp(`\\b(${SMALL})[${PUNCT}]?$`, "iu");
const SUBPHRASE = new RegExp(`([:.;?!\\-–‒—―][ ])(${SMALL})`, "gu");
const MAC_MC = /^([Mm]c|MC)([\p{L}\p{N}_].+)/u;
const MR_MRS_MS_DR = /^((m((rs?)|s))|Dr)$/iu;
const W = "[\\p{L}\\p{N}_]";
const INLINE_PERIOD = new RegExp(`${W}[.]${W}`, "iu");
const UC_ELSEWHERE = new RegExp(`^[${PUNCT}]*?[a-zA-Z]+[A-Z]+?`, "u");
const CAPFIRST = new RegExp(`^[${PUNCT}]*?(${W})`, "u");
const APOS_SECOND = new RegExp(`^[dol]['‘]${W}+(?:['s]{2})?$`, "iu");
const UC_INITIALS = /^(?:[A-Z]\.|[A-Z]\.[A-Z])+$/;
const ALL_CONSONANTS = /^[bcdfghjklmnpqrstvwxz]+$/i;

/** Python's str.capitalize(): the first character upper case, the rest lower. */
const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : s);

/** India Compliance's get_titlecase_version: an abbreviation, or nothing. */
function icCallback(word: string, allCaps: boolean): string | null {
  let w = word;
  if (!allCaps) w = w.toUpperCase();
  else if (w.endsWith("IDC")) return w;
  return ABBREVIATIONS.has(w) ? w : null;
}

/** The package's titlecase(text, callback, small_first_last). */
function tc(text: string, smallFirstLast: boolean): string {
  const processed: string[] = [];
  for (const line of text.split(/[\r\n]+/)) {
    const allCaps = line.toUpperCase() === line;
    const split = line.split(/(\s)/);
    const words = split.filter((_, i) => i % 2 === 0);
    const spaces = split.filter((_, i) => i % 2 === 1);
    const out: { w: string; immutable: boolean }[] = [];
    for (let word of words) {
      const fromCallback = icCallback(word, allCaps);
      if (fromCallback) {
        out.push({ w: fromCallback, immutable: true });
        continue;
      }
      const push = (w: string) => out.push({ w, immutable: false });
      if (allCaps && UC_INITIALS.test(word)) {
        push(word);
        continue;
      }
      if (APOS_SECOND.test(word)) {
        if (!"aeiouAEIOU".includes(word[0]!)) word = word[0]!.toLowerCase() + word[1] + word[2]!.toUpperCase() + word.slice(3);
        else word = word[0]!.toUpperCase() + word[1] + word[2]!.toUpperCase() + word.slice(3);
        push(word);
        continue;
      }
      const mac = MAC_MC.exec(word);
      if (mac) {
        push(capitalize(mac[1]!) + tc(mac[2]!, true));
        continue;
      }
      if (MR_MRS_MS_DR.test(word)) {
        push(word[0]!.toUpperCase() + word.slice(1));
        continue;
      }
      if (INLINE_PERIOD.test(word) || (!allCaps && UC_ELSEWHERE.test(word))) {
        push(word);
        continue;
      }
      if (SMALL_WORDS.test(word)) {
        push(word.toLowerCase());
        continue;
      }
      if (word.includes("/") && !word.includes("//")) {
        push(word.split("/").map((t) => tc(t, false)).join("/"));
        continue;
      }
      if (word.includes("-")) {
        push(word.split("-").map((t) => tc(t, false)).join("-"));
        continue;
      }
      if (allCaps) word = word.toLowerCase();
      // A term of consonants only is an acronym, unless it is short ("St").
      if (ALL_CONSONANTS.test(word) && word.length > 2) {
        push(word.toUpperCase());
        continue;
      }
      push(word.replace(CAPFIRST, (m) => m.toUpperCase()));
    }

    if (smallFirstLast && out.length) {
      const first = out[0]!;
      if (!first.immutable) first.w = first.w.replace(SMALL_FIRST, (_m, p: string, s: string) => p + capitalize(s));
      const last = out[out.length - 1]!;
      if (!last.immutable) last.w = last.w.replace(SMALL_LAST, (m) => capitalize(m));
    }

    let result = "";
    out.forEach((o, i) => {
      result += o.w + (spaces[i] ?? "");
    });
    result = result.replace(SUBPHRASE, (_m, p: string, s: string) => p + capitalize(s));
    processed.push(result);
  }
  return processed.join("\n");
}

/** India Compliance's titlecase(value). */
export function titlecase(value: string | null | undefined): string {
  return tc(String(value ?? ""), true);
}
