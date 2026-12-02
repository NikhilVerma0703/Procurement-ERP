"""Excel import, 25 Nov 2026: the old ERPNext site's Excel export -> one JSON-lines file per sheet.

The export's writer leaves out cell addresses, which the Node readers refuse; openpyxl reads it.
Usage: python3 -I scripts/xlsx-to-jsonl.py <export.xlsx> <out-dir>
Each <out-dir>/<sheet>.jsonl holds one JSON array per row (row 1 the headers); index.json maps
sheet -> doctype from the Index sheet. Values are the cells' text; empty cells are null.
"""
import json, os, sys, datetime, warnings
warnings.filterwarnings("ignore")
import openpyxl

def text(v):
    if v is None: return None
    if isinstance(v, str): return v if v != "" else None
    if isinstance(v, bool): return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(int(v)) if isinstance(v, float) and v.is_integer() and abs(v) < 1e15 else str(v)
    if isinstance(v, datetime.datetime): return v.strftime("%Y-%m-%d %H:%M:%S.%f")
    if isinstance(v, datetime.date): return v.strftime("%Y-%m-%d")
    if isinstance(v, datetime.time): return v.strftime("%H:%M:%S")
    return str(v)

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
index, types = {}, {}
for ws in wb.worksheets:
    safe = ws.title.replace("/", "_")
    n = 0
    with open(os.path.join(out, safe + ".jsonl"), "w", encoding="utf-8") as f:
        head = None
        for row in ws.iter_rows(values_only=True):
            vals = list(row)
            for v in vals:
                if v is not None and not isinstance(v, str): types[type(v).__name__] = types.get(type(v).__name__, 0) + 1
            vals = [text(v) for v in vals]
            if head is None:
                head = vals
                while head and head[-1] is None: head.pop()
            elif ws.title == "Index" and len(vals) > 2 and vals[1] and vals[2]:
                index[vals[2]] = vals[1]
            f.write(json.dumps(vals[: len(head)] if head else vals, ensure_ascii=False) + "\n")
            n += 1
    print(f"{ws.title}\t{n - 1}", flush=True)
json.dump({"sheets": index, "nonTextCells": types}, open(os.path.join(out, "index.json"), "w"), ensure_ascii=False, indent=1)
print("non-text cells:", types)
