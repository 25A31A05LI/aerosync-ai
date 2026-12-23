import pathlib, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
engine_path = root / "aerosync-backend" / "engine.py"
text = engine_path.read_text(encoding="utf-8")
lines = text.splitlines()

# Patch A - weight-based assignment (skip if already applied)
if 'requested_mode = "DRONE" if weight' in text:
    print("Patch A already applied: weight-based assignment")
else:
    idx = next((i for i, l in enumerate(lines) if 'requested_mode = str(item.get("assigned_to"' in l), None)
    if idx is None:
        print("ERROR: Patch A - neither old nor new assignment found. Context:")
        start = next((i for i, l in enumerate(lines) if l.strip().startswith("def launch_custom_mission")), None)
        if start is not None:
            for j in range(start, min(start + 40, len(lines))):
                print(j + 1, repr(lines[j]))
        sys.exit(1)
    if idx + 2 >= len(lines) or 'if weight' not in lines[idx + 1] or 'requested_mode = "TRUCK"' not in lines[idx + 2]:
        print("ERROR: Patch A - unexpected 3-line block"); sys.exit(1)
    indent = lines[idx][:len(lines[idx]) - len(lines[idx].lstrip())]
    lines[idx:idx + 3] = [indent + 'requested_mode = "DRONE" if weight <= self.MAX_PAYLOAD_KG else "TRUCK"']
    text = "\n".join(lines) + "\n"
    lines = text.splitlines()
    print("Patch A OK: weight-based assignment")

# Patch B - chain plan sorts by distance from HUB, not deadline
try:
    s_idx = text.index("def _generate_chain_plan")
    e_idx = text.index("def _generate_coupled_plan", s_idx)
    seg = text[s_idx:e_idx]
    if 'key=lambda x: x["deadline_mins"]' in seg:
        seg_new = seg.replace('key=lambda x: x["deadline_mins"]', 'key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"])')
        text = text[:s_idx] + seg_new + text[e_idx:]
        lines = text.splitlines()
        print("Patch B OK: chain plan sorts by distance")
    else:
        print("Patch B already applied")
except ValueError as e:
    print("ERROR: Patch B functions not found", e); sys.exit(1)

# Patch C - force chain plan by count only: 5 orders, 3 TRUCK + 2 DRONE
lines = text.splitlines()
start = next((i for i, l in enumerate(lines) if 'if len(self.orders) == 5 and len(_truck) == 3' in l), None)
if start is None:
    print("ERROR: chain detection if not found"); sys.exit(1)
call = next((i for i in range(start, len(lines)) if 'self._generate_chain_plan()' in lines[i]), None)
if call is None:
    print("ERROR: _generate_chain_plan() call not found"); sys.exit(1)
ret = next((i for i in range(call + 1, min(call + 4, len(lines))) if lines[i].strip() == 'return'), None)
if ret is None:
    print("ERROR: return after chain call not found"); sys.exit(1)
indent = lines[start][:len(lines[start]) - len(lines[start].lstrip())]
lines[start:ret + 1] = [
    indent + 'if len(self.orders) == 5 and len(_truck) == 3 and len(_drone) == 2:',
    indent + '    self._generate_chain_plan()',
    indent + '    return',
]
print("Patch C OK: count-only chain detection")
engine_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Patched OK")

# Frontend: append scan order, never prepend
pp_path = root / "aerosync-frontend" / "src" / "components" / "ProductsPage.tsx"
if pp_path.exists():
    pp = pp_path.read_text(encoding="utf-8")
    pp2 = pp.replace("setParcels((prev) => [order, ...prev]);", "setParcels((prev) => [...prev, order]);", 1)
    pp2 = pp2.replace("setParcels((prev) => [newOrder, ...prev]);", "setParcels((prev) => [...prev, newOrder]);", 1)
    if pp2 != pp:
        pp_path.write_text(pp2, encoding="utf-8")
        print("ProductsPage append fix applied")
    else:
        print("ProductsPage: prepend pattern not found (may already be fixed)")

# Frontend: fix TS6133 if still present
tm_path = root / "aerosync-frontend" / "src" / "components" / "TacticalMap.tsx"
if tm_path.exists():
    tm = tm_path.read_text(encoding="utf-8")
    tm2 = tm.replace("function makeHubIcon(node: CityNode, isTargetPad: boolean)", "function makeHubIcon(isTargetPad: boolean)")
    tm2 = tm2.replace('makeHubIcon(snapshot.nodes["HUB"], ', "makeHubIcon(")
    if tm2 != tm:
        tm_path.write_text(tm2, encoding="utf-8")
        print("TacticalMap makeHubIcon fix applied")
    else:
        print("TacticalMap: already fixed")
