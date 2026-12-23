"""Convert the supplied KEPCO transmission statistics CSV to a browser module."""
import csv
import json
import sys
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit("Usage: python import-stats.py <transmission.csv>")
raw = Path(sys.argv[1]).read_bytes()
for encoding in ("utf-8-sig", "cp949"):
    try:
        content = raw.decode(encoding)
        break
    except UnicodeDecodeError:
        pass
else:
    raise SystemExit("Unsupported CSV encoding")
rows = list(csv.reader(content.splitlines()))
if len(rows) < 3 or rows[0][:2] != ["연도", "구분"]:
    raise SystemExit("Unexpected CSV header")
records = []
for row in rows[2:]:
    if len(row) != 30 or not row[0].isdigit() or not row[1].endswith(" kV"):
        raise SystemExit("Unexpected CSV row")
    def values(start, end):
        return [float(v) if v else None for v in row[start:end]]
    records.append({
        "year": int(row[0]), "kv": int(row[1].split()[0]),
        "route": values(2, 6), "circuit": values(6, 10),
        "conductor": values(10, 14), "supports": values(14, 21),
        "insulators": values(21, 30)
    })
target = Path(__file__).with_name("statistics.js")
target.write_text("export const TRANSMISSION_STATS = " + json.dumps(records, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
print(f"Wrote {len(records)} records to {target.name}")
