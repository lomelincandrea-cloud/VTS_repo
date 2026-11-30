"""Build indicators.json from the Monitoring framework table (TOP-07.S05) of the manual workbook.

One source: the indicators of the reports and the Tool dashboard are the rows of that table.
IDs are kept stable: a row keeps its ID as long as its Goal matches indicators.json (or a goal renamed in the manual, see RENAMED);
new rows get the next free ID; rows removed from the manual are reported, not silently dropped.
R11 (2026-11-30): renumbered IND-01..IND-08 in table order, no gaps. Old codes (R9: IND-05 laboratory, IND-06..IND-10)
are read by report_model.ind_of from the measured parameter, so stored records keep working.
Columns of the table (batch B, 2026-11-30): Goal | What to check | How | When | Recorded in. Counts, never percentages.

Run:  python build_indicators.py
"""
import json, re, sys
from pathlib import Path
import openpyxl

HERE = Path(__file__).resolve().parent
XLSX = HERE.parent / "manual_builder" / "data" / "VTS_manual_content.xlsx"
OUT = HERE / "indicators.json"
UNIT = [(r"\(%\)", "%"), (r"\(in\)", "in"), (r"\(mg/L\)", "mg/L"), (r"\(yes / no\)", "yes / no"), (r"\(class\)", "class")]
# goals renamed in the manual (batch B): old goal -> new goal, so the row keeps its ID
RENAMED = {"The water leaves cleaner": "The system reduces turbidity", "The system reduced turbidity": "The system reduces turbidity",
           "Plants hold the soil and do their job": "Plants hold the soil", "Problems are fixed": "Problems get fixed",
           "Water reaches the system and successfully moves through the entire system": "Water reaches the system and moves through all of it"}
RETIRED = {}   # IDs never to reuse (none since the R11 renumbering)


def read_framework():
    wb = openpyxl.load_workbook(XLSX, read_only=True)
    ws = wb["Topic_Sections"]
    h = [c.value for c in next(ws.iter_rows(max_row=1))]
    for r in ws.iter_rows(min_row=2, values_only=True):
        d = dict(zip(h, r))
        if d["Key"] == "TOP-07.S05":
            lines = [l for l in d["Table data"].splitlines() if l.strip().startswith("|")]
            cells = lambda l: [c.strip() for c in l.strip().strip("|").split("|")]
            head = cells(lines[0])
            return [dict(zip(head, cells(l))) for l in lines[2:]]
    sys.exit("TOP-07.S05 not found in the workbook")


def main():
    rows = read_framework()
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else []
    by_goal = {RENAMED.get(i["goal"], i["goal"]): i["id"] for i in old if i["id"] not in RETIRED}
    used = {i["id"] for i in old} | set(RETIRED)
    nxt = max([int(i[4:]) for i in used] + [0]) + 1
    out = []
    for r in rows:
        what, how = r.get("What to check", r.get("Indicator")), r.get("How", r.get("Method"))
        iid = by_goal.get(r["Goal"])
        if not iid:
            iid = f"IND-{nxt:02d}"; nxt += 1
        unit = next((u for pat, u in UNIT if re.search(pat, what)), None)
        out.append({"id": iid, "goal": r["Goal"], "indicator": what, "method": how,
                    "frequency": r["When"], "unit": unit, "recorded_in": r["Recorded in"]})
    gone = [i for i in old if i["id"] not in {o["id"] for o in out}]
    for g in gone:
        print(f"{g['id']} is no longer in TOP-07.S05" + (f": {RETIRED[g['id']]}." if g["id"] in RETIRED else f" ({g['indicator']}). Check sample_data.json and the templates."))
    OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(out)} indicators -> {OUT.name}")


if __name__ == "__main__":
    main()
