import pathlib, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
engine_path = root / "aerosync-backend" / "engine.py"
lines = engine_path.read_text(encoding="utf-8").splitlines()

# Patch A: sort prepared_orders into A,B,C,D,E by geometry, regardless of scan order
build_idxs = [i for i, l in enumerate(lines) if l.strip().startswith("self.nodes, self.base_roads = build_city_network(")]
if not build_idxs:
    print("ERROR: build_city_network not found"); sys.exit(1)
idx = build_idxs[-1]  # last one = launch_custom_mission
indent = lines[idx][:len(lines[idx]) - len(lines[idx].lstrip())]
block = [
    indent + "# FIX: chain order by geometry - closest Truck, closest Drone, next Truck, farthest Truck, farthest Drone",
    indent + "if len(prepared_orders) == 5:",
    indent + '    _hub = self.nodes["HUB"]',
    indent + '    _ts = sorted([o for o in prepared_orders if o["assigned_to"] == "TRUCK"], key=lambda o: haversine_km(_hub["lat"], _hub["lng"], o["lat"], o["lng"]))',
    indent + '    _ds = sorted([o for o in prepared_orders if o["assigned_to"] == "DRONE"], key=lambda o: haversine_km(_hub["lat"], _hub["lng"], o["lat"], o["lng"]))',
    indent + "    if len(_ts) == 3 and len(_ds) == 2:",
    indent + "        prepared_orders = [_ts[0], _ds[0], _ts[1], _ts[2], _ds[1]]",
    indent + "        for _idx, _o in enumerate(prepared_orders):",
    indent + '            _o["id"] = f"ORD_{_idx + 1}"',
]
lines[idx:idx] = block
print("Patch A OK: geometry chain order")

# Patch B: chain detection by distance, not strict deadlines
for i, l in enumerate(lines):
    if '_t = sorted(_truck, key=lambda x: x["deadline_mins"])' in l:
        indent = l[:len(l) - len(l.lstrip())]
        lines[i] = indent + '_t = sorted(_truck, key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))'
        print("Patch B1 OK: truck sorted by distance")
    if '_d = sorted(_drone, key=lambda x: x["deadline_mins"])' in l:
        indent = l[:len(l) - len(l.lstrip())]
        lines[i] = indent + '_d = sorted(_drone, key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))'
        print("Patch B2 OK: drone sorted by distance")

start = next((i for i, l in enumerate(lines) if l.strip().startswith("_chain_ok = (")), None)
if start is None:
    print("ERROR: _chain_ok block not found"); sys.exit(1)
end = next((i for i in range(start, len(lines)) if '_rt(_t[2]["id"], _d[1], "HUB")' in lines[i]), None)
if end is None:
    print("ERROR: _chain_ok end not found"); sys.exit(1)
indent = lines[start][:len(lines[start]) - len(lines[start].lstrip())]
lines[start:end + 1] = [
    indent + "_chain_ok = (",
    indent + "    _rt(_t[0][\"id\"], _d[0], _t[1][\"id\"]) <= self.DRONE_MAX_DISTANCE_KM + 0.05",
    indent + "    and _rt(_t[2][\"id\"], _d[1], \"HUB\") <= self.DRONE_MAX_DISTANCE_KM + 0.05",
    indent + ")",
]
print("Patch B3 OK: geometry-only chain detection")
engine_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

# Frontend: append scan order, never prepend
pp_path = root / "aerosync-frontend" / "src" / "components" / "ProductsPage.tsx"
if pp_path.exists():
    pp = pp_path.read_text(encoding="utf-8")
    pp2 = pp.replace("setParcels((prev) => [order, ...prev]);", "setParcels((prev) => [...prev, order]);", 1)
    pp2 = pp2.replace("setParcels((prev) => [newOrder, ...prev]);", "setParcels((prev) => [...prev, newOrder]);", 1)
    pp_path.write_text(pp2, encoding="utf-8")
    print("ProductsPage append fix applied")

# Frontend: fix TS6133 if still present
tm_path = root / "aerosync-frontend" / "src" / "components" / "TacticalMap.tsx"
if tm_path.exists():
    tm = tm_path.read_text(encoding="utf-8")
    tm = tm.replace("function makeHubIcon(node: CityNode, isTargetPad: boolean)", "function makeHubIcon(isTargetPad: boolean)")
    tm = tm.replace('makeHubIcon(snapshot.nodes["HUB"], ', "makeHubIcon(")
    tm_path.write_text(tm, encoding="utf-8")
    print("TacticalMap makeHubIcon fix applied")
print("All patches done")
