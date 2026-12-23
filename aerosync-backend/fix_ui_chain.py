import pathlib, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
engine_path = root / "aerosync-backend" / "engine.py"
lines = engine_path.read_text(encoding="utf-8").splitlines()

# Patch 1: assignment is weight-based, never trusted from UI
idx = next((i for i, l in enumerate(lines) if 'requested_mode = str(item.get("assigned_to"' in l), None)
if idx is None or "if weight > self.MAX_PAYLOAD_KG" not in lines[idx + 1] or 'requested_mode = "TRUCK"' not in lines[idx + 2]:
    print("ERROR: Patch 1 context not found"); sys.exit(1)
indent = lines[idx][:len(lines[idx]) - len(lines[idx].lstrip())]
lines[idx:idx + 3] = [indent + 'requested_mode = "DRONE" if weight <= self.MAX_PAYLOAD_KG else "TRUCK"']
print("Patch 1 OK: weight-based assignment")

# Patch 2: remove ETA renumbering in generic planner (keep input order titles)
idx2 = next((i for i, l in enumerate(lines) if 'for rank, o in enumerate(sorted(self.orders.values(), key=lambda x: (x["estimated_delivery_mins"]' in l), None)
if idx2 is None or 'o["sequence_number"] = rank' not in lines[idx2 + 1]:
    print("ERROR: Patch 2 context not found"); sys.exit(1)
indent2 = lines[idx2][:len(lines[idx2]) - len(lines[idx2].lstrip())]
lines[idx2:idx2 + 2] = [indent2 + "# Titles preserve input order (Delivery 1 = first scanned)."]
print("Patch 2 OK: ETA renumbering removed")

# Patch 3: _refresh must never group multiple orders into one display_label
start = next((i for i, l in enumerate(lines) if l.lstrip().startswith("def _refresh_node_roles_and_labels(self):")), None)
if start is None:
    print("ERROR: Patch 3 function not found"); sys.exit(1)
end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("    def ")), len(lines))
new_func = [
    '    def _refresh_node_roles_and_labels(self):',
    '        for nid, ndata in self.nodes.items():',
    '            if nid == "HUB":',
    '                ndata["display_label"] = "Central Hub"; ndata["role"] = "HUB"',
    '            elif nid == "SAFE_PAD_1":',
    '                ndata["display_label"] = "Safe Ground Pad"; ndata["role"] = "GROUND_PAD"',
    '            elif ndata["type"] == "CUSTOMER_STOP":',
    '                order = self.orders.get(nid)',
    '                ndata["display_label"] = order["delivery_title"] if order else ndata["name"]',
    '                ndata["role"] = "DELIVERY_STOP"',
    '            else:',
    '                ndata["display_label"] = ndata.get("display_label", ndata["name"])',
    '                ndata["role"] = "INACTIVE"',
]
lines[start:end] = new_func
print("Patch 3 OK: non-grouping _refresh")
engine_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

# Frontend: fix TS6133 build error
tm_path = root / "aerosync-frontend" / "src" / "components" / "TacticalMap.tsx"
if tm_path.exists():
    tm = tm_path.read_text(encoding="utf-8")
    tm = tm.replace("function makeHubIcon(node: CityNode, isTargetPad: boolean)", "function makeHubIcon(isTargetPad: boolean)")
    tm = tm.replace('makeHubIcon(snapshot.nodes["HUB"], ', "makeHubIcon(")
    tm_path.write_text(tm, encoding="utf-8")
    print("TacticalMap makeHubIcon fix applied")

# Frontend: preserve scan order (append, do not prepend)
pp_path = root / "aerosync-frontend" / "src" / "components" / "ProductsPage.tsx"
if pp_path.exists():
    pp = pp_path.read_text(encoding="utf-8")
    pp2 = pp.replace("setParcels((prev) => [order, ...prev]);", "setParcels((prev) => [...prev, order]);", 1)
    pp2 = pp2.replace("setParcels((prev) => [newOrder, ...prev]);", "setParcels((prev) => [...prev, newOrder]);", 1)
    if pp2 != pp:
        pp_path.write_text(pp2, encoding="utf-8")
        print("ProductsPage append-order fix applied")
    else:
        print("ProductsPage: prepend pattern not found - check addOrder manually")
print("All patches done")
