"""Prepare an offline DC sensitivity model from the supplied GIST-style CSVs."""
import csv
import json
import math
import os
import re
import sys
from pathlib import Path

# Limit BLAS threads for the one-time matrix solve.
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"
import numpy as np

if len(sys.argv) != 3:
    raise SystemExit("Usage: python prepare-grid.py <csv-folder> <output.json>")
folder, target = Path(sys.argv[1]), Path(sys.argv[2])
BASE = 100.0
DEST = ["수도권", "충청", "영남", "강원"]

def read(name):
    with (folder / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))

def num(value, default=0.0):
    if value is None or value == "":
        return default
    value = float(value)
    if not math.isfinite(value):
        raise ValueError("Non-finite input")
    return value

bus_rows = read("bus.csv")
ids = {r["bus"]: i for i, r in enumerate(bus_rows)}
if len(ids) != len(bus_rows):
    raise ValueError("Duplicate bus IDs")
buses = [[r["name"], r["area_name"], num(r["base_kv"]),
          num(r["lat"]), num(r["lon"]), r["region"]] for r in bus_rows]
angles = [math.radians(num(r["va_deg"])) for r in bus_rows]
edges = []
dc_lines = []

def add(a, b, kind, name, kv, r, x, rate, km=0, shift=0, tap=1, cable=0):
    if abs(x) < 1e-12 or tap <= 0:
        raise ValueError("Zero reactance or invalid tap")
    weight = BASE / (x * tap)
    f0 = weight * (angles[a] - angles[b] - math.radians(shift))
    # Edge format is documented in README. Virtual three-winding nodes are not mapped.
    edges.append([a, b, kind, name, kv, r, x, rate, km, f0, weight, cable])

for row in read("line.csv"):
    if row.get("in_service", "1") != "1":
        continue
    a, b = ids[row["from_bus"]], ids[row["to_bus"]]
    # Some exports also contain an AC-shaped placeholder for each DC link.
    # The actual DC links have separate dcline/vscdcline records. Keep these
    # endpoints for display, but never apply an AC angle law to them.
    if "HVDC" in row["name"].upper():
        dc_lines.append([a, b, row["name"], num(row["rate_a_mva"]), num(row["length_km"])])
        continue
    add(a, b, 0, row["name"], buses[a][2], num(row["r_pu"]), num(row["x_pu"]),
        num(row["rate_a_mva"]), num(row["length_km"]), cable=num(row.get("cable_km")))

for row in read("trafo2w.csv"):
    if row.get("in_service", "1") != "1":
        continue
    a, b = ids[row["hv_bus"]], ids[row["lv_bus"]]
    add(a, b, 1, row["name"], buses[a][2], num(row["r_pu"]), num(row["x_pu"]),
        num(row["rate_a_mva"]) or num(row["sn_mva"]),
        shift=num(row["shift_deg"]), tap=num(row["ratio"], 1) or 1)

for row in read("trafo3w.csv"):
    if row.get("in_service", "1") != "1":
        continue
    ends = [ids[row[k + "_bus"]] for k in ("hv", "mv", "lv")]
    def star(prefix):
        hm = num(row[prefix + "_hv_mv_pu"])
        ml = num(row[prefix + "_mv_lv_pu"])
        lh = num(row[prefix + "_lv_hv_pu"])
        return [(hm + lh - ml) / 2, (hm + ml - lh) / 2, (lh + ml - hm) / 2]
    rs, xs = star("r"), star("x")
    taps = [num(row["ratio_" + k], 1) or 1 for k in ("hv", "mv", "lv")]
    shifts = [0, -num(row["shift_mv_deg"]), -num(row["shift_lv_deg"])]
    weights = [1 / (xs[i] * taps[i]) for i in range(3)]
    star_angle = sum(weights[i] * (angles[ends[i]] - math.radians(shifts[i]))
                     for i in range(3)) / sum(weights)
    virtual = len(angles)
    angles.append(star_angle)
    for i, k in enumerate(("hv", "mv", "lv")):
        add(ends[i], virtual, 2, row["name"] + " " + k, buses[ends[i]][2],
            rs[i], xs[i], num(row["rate_" + k + "_mva"]), shift=shifts[i], tap=taps[i])

n = len(angles)
aa = np.array([e[0] for e in edges], dtype=int)
bb = np.array([e[1] for e in edges], dtype=int)
ww = np.array([e[10] for e in edges], dtype=float)
B = np.zeros((n, n), dtype=float)
np.add.at(B, (aa, aa), ww)
np.add.at(B, (bb, bb), ww)
np.add.at(B, (aa, bb), -ww)
np.add.at(B, (bb, aa), -ww)
parent = list(range(n))
def root(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i
for a, b in zip(aa, bb):
    parent[root(int(a))] = root(int(b))
components = {}
for i in range(n):
    components.setdefault(root(i), []).append(i)
refs = [next((i for i in part if i < len(bus_rows) and bus_rows[i]["type"] == "REF"), part[0])
        for part in components.values()]

renewable_name = re.compile(r"태양광|풍력|solar|wind|photovoltaic|\bpv\b", re.I)
thermal_name = re.compile(r"lng|가스|복합|석탄|화력|기력|유연탄", re.I)
exclude_name = re.compile(r"원자력|원전|nuclear|한빛|한울|고리|새울|신한울|월성|태양|풍력|solar|wind|연료전지|수력|양수|바이오|조력|폐기물", re.I)
headroom = np.zeros(len(bus_rows))
down = {region: np.zeros(len(bus_rows)) for region in DEST}
screen_down = {region: np.zeros(len(bus_rows)) for region in DEST}
counts = {region: {"matched": 0, "eligible": 0} for region in DEST}
for row in read("gen.csv"):
    if row.get("in_service", "1") == "1":
        i = ids[row["bus"]]
        region, name = buses[i][1], row["name"]
        if region == "호남" and renewable_name.search(name):
            headroom[i] += max(0, num(row["p_max_mw"]) - num(row["p_mw"]))
        if region in down and thermal_name.search(name) and not exclude_name.search(name):
            counts[region]["matched"] += 1
            p, minimum = num(row["p_mw"]), num(row["p_min_mw"])
            if minimum > 0 and p >= minimum:
                counts[region]["eligible"] += 1
                down[region][i] += p - minimum
                if region != "영남" or bus_rows[i]["region"] == "부산광역시":
                    screen_down[region][i] += p - minimum
if headroom.sum() <= 0:
    raise ValueError("No named online Honam solar/wind headroom")
loads = {region: np.zeros(len(bus_rows)) for region in DEST}
for row in read("load.csv"):
    if row.get("in_service", "1") == "1":
        i = ids[row["bus"]]
        region = buses[i][1]
        if region in loads:
            loads[region][i] += max(0, num(row["p_mw"]) +
                num(row.get("const_i_p_mw")) + num(row.get("const_z_p_mw")))
if any(v.sum() <= 0 for v in loads.values()):
    raise ValueError("A destination has no positive load")
if any(v.sum() <= 0 for v in down.values()):
    raise ValueError("A destination has no screened thermal downward headroom")
screen_loads = {region: np.zeros(len(bus_rows)) for region in DEST}
for row in read("load.csv"):
    if row.get("in_service", "1") == "1":
        i = ids[row["bus"]]
        region = buses[i][1]
        # The historical Yeongnam inbound constraint refers to Busan.
        if region in screen_loads and (region != "영남" or bus_rows[i]["region"] == "부산광역시"):
            screen_loads[region][i] += max(0, num(row["p_mw"]) +
                num(row.get("const_i_p_mw")) + num(row.get("const_z_p_mw")))
if any(v.sum() <= 0 for v in screen_loads.values()):
    raise ValueError("A screened destination has no positive load")
source_modes = [("호남 전체 비례", headroom)]
for province in ("전라남도", "전북특별자치도", "광주광역시"):
    values = headroom * np.array([r["region"] == province for r in bus_rows])
    if values.sum() > 0:
        source_modes.append((province, values))
rhs = np.zeros((n, (1 + len(source_modes)) * len(DEST)))
for j, region in enumerate(DEST):
    rhs[:len(bus_rows), j] = headroom / headroom.sum() - down[region] / down[region].sum()
    for k, (_, source_values) in enumerate(source_modes):
        if screen_down[region].sum() > 0:
            rhs[:len(bus_rows), (1 + k) * len(DEST) + j] = (
                source_values / source_values.sum() - screen_down[region] / screen_down[region].sum())
for part in components.values():
    if np.max(np.abs(rhs[part].sum(axis=0))) > 1e-8:
        raise ValueError("An incremental transfer crosses disconnected AC islands")
keep = np.ones(n, dtype=bool)
keep[refs] = False
theta = np.zeros_like(rhs)
theta[keep] = np.linalg.solve(B[np.ix_(keep, keep)], rhs[keep])
residual = float(np.max(np.abs(B @ theta - rhs)))
if residual > 1e-6:
    raise ValueError(f"DC sensitivity residual too large: {residual}")
H = ww[:, None] * (theta[aa] - theta[bb])

# Omit weights from the browser payload after calculating sensitivities.
packed = []
for i, e in enumerate(edges):
    packed.append([*e[:10], *[round(float(v), 10) for v in H[i, :len(DEST)]], e[11],
                   *[round(float(v), 10) for v in H[i, len(DEST):]]])
case = {r["key"]: r["value"] for r in read("case.csv")}
# One static screening indicator per region. Count an AC line once per
# incident region, including interregional lines. This is not event frequency.
stress = {region: {"lines": 0, "high": 0} for region in DEST}
for e in edges:
    if e[2] != 0 or e[7] <= 0:
        continue
    for region in {buses[e[0]][1], buses[e[1]][1]}:
        if region in stress:
            stress[region]["lines"] += 1
            stress[region]["high"] += int(abs(e[9]) / e[7] >= 0.8)
model = {
    "schema": 2, "model": case.get("model_id", "korea"),
    "version": case.get("model_version", "unknown"), "baseMva": BASE,
    "frequency": num(case.get("freq_hz"), 60), "buses": buses, "edges": packed,
    "destinations": DEST, "sourceHeadroom": float(headroom.sum()),
    "allocationBasis": "thermal-down-v2", "regionalStress": stress,
    "constraintScreen": {"basis": "local-replacement-v1",
        "loadMW": [float(screen_loads[r].sum()) for r in DEST],
        "downMW": [float(screen_down[r].sum()) for r in DEST],
        "sourceModes": [{"label": label, "headroomMW": float(values.sum())}
                        for label, values in source_modes],
        "targets": ["수도권", "충청", "부산", "강원"]},
    "regionalDownward": {k: {**counts[k], "downMW": float(down[k].sum()),
        "loadMW": float(loads[k].sum()), "capMW": float(min(down[k].sum(), loads[k].sum()))}
        for k in DEST},
    "regionalLoad": {k: float(v.sum()) for k, v in loads.items()},
    "virtualBuses": n - len(bus_rows), "residual": residual,
    "dcLines": dc_lines, "acIslands": len(components),
    "sourceFiles": ["bus.csv", "line.csv", "trafo2w.csv", "trafo3w.csv",
                    "gen.csv", "load.csv", "case.csv"]
}
target.write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"Prepared {len(buses)} buses and {len(edges)} AC branches; residual {residual:.3g}")
