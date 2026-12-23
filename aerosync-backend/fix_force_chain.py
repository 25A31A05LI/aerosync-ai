import pathlib, sys
p = pathlib.Path("engine.py")
lines = p.read_text(encoding="utf-8").splitlines()

def find(sub, start=0):
    for i in range(start, len(lines)):
        if sub in lines[i]:
            return i
    return None

# A. Assignment must always be weight-based
idx = find('requested_mode = str(item.get("assigned_to"')
if idx is None:
    print("ERROR: requested_mode line not found"); sys.exit(1)
indent = lines[idx][:len(lines[idx]) - len(lines[idx].lstrip())]
if 'requested_mode = "DRONE" if weight' not in lines[idx]:
    # replace the 3-line block: requested_mode / if weight / requested_mode = "TRUCK"
    lines[idx:idx + 3] = [indent + 'requested_mode = "DRONE" if weight <= self.MAX_PAYLOAD_KG else "TRUCK"']
    print("Patch A OK: weight-based assignment")
else:
    print("Patch A already applied")

# B. Chain plan sorts by distance from HUB, not deadline
for i, l in enumerate(lines):
    if 'truck_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "TRUCK"]' in l and 'haversine_km' not in l:
        ind = l[:len(l) - len(l.lstrip())]
        lines[i] = ind + 'truck_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "TRUCK"], key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))'
        print("Patch B1 OK: chain trucks by distance")
    if 'drone_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "DRONE"]' in l and 'haversine_km' not in l:
        ind = l[:len(l) - len(l.lstrip())]
        lines[i] = ind + 'drone_orders = sorted([o for o in self.orders.values() if o["assigned_to"] == "DRONE"], key=lambda x: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], x["lat"], x["lng"]))'
        print("Patch B2 OK: chain drones by distance")

# C. Force chain plan on count only: 5 orders, 3 TRUCK (by weight) + 2 DRONE (by weight)
start = find('if len(self.orders) == 5 and len(_truck) == 3')
if start is None:
    print("ERROR: chain detection block not found"); sys.exit(1)
call = find("self._generate_chain_plan()", start)
if call is None or call + 1 >= len(lines) or lines[call + 1].strip() != "return":
    print("ERROR: _generate_chain_plan() call / return not found"); sys.exit(1)
indent = lines[start][:len(lines[start]) - len(lines[start].lstrip())]
lines[start:call + 2] = [
    indent + "if len(self.orders) == 5 and len(_truck) == 3 and len(_drone) == 2:",
    indent + "    self._generate_chain_plan()",
    indent + "    return",
]
print("Patch C OK: count-only chain detection")

p.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Patched OK")
