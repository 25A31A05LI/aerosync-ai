import pathlib, re, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
ep = root / "aerosync-backend" / "engine.py"
text = ep.read_text(encoding="utf-8")
lines = text.splitlines()

# Patch 1: remove ETA renumbering (titles keep input order)
found1 = False
for i, l in enumerate(lines):
    if "for rank, o in enumerate" in l and "estimated_delivery_mins" in l:
        print("Patch 1 found at line", i + 1, repr(l))
        indent_for = len(l) - len(l.lstrip())
        del lines[i]
        found1 = True
        while i < len(lines) and lines[i].strip() and (len(lines[i]) - len(lines[i].lstrip()) > indent_for) and ("sequence_number" in lines[i] or "delivery_title" in lines[i]):
            print("  deleting renumber line:", repr(lines[i]))
            del lines[i]
        break
if found1:
    print("OK: ETA renumbering removed")
else:
    print("WARN: ETA renumbering not found - continuing")
text = "\n".join(lines) + "\n"

# Patch 2: add _initial_truck_sequence helper
if "def _initial_truck_sequence" not in text:
    marker = "    def _generate_coupled_plan(self):"
    if marker not in text:
        print("ERROR: _generate_coupled_plan not found"); sys.exit(1)
    pos = text.index(marker)
    helper = '''    def _initial_truck_sequence(self, G, truck_stops):
        if len(truck_stops) <= 4:
            ordered = sorted(truck_stops, key=lambda s: haversine_km(self.nodes["HUB"]["lat"], self.nodes["HUB"]["lng"], self.nodes[s]["lat"], self.nodes[s]["lng"]))
            dist_total = 0.0
            fuel_total = 0.0
            prev = "HUB"
            for s in ordered + ["HUB"]:
                _, dd, df = self._path_time_dist_fuel(G, prev, s)
                dist_total += dd
                fuel_total += df
                prev = s
            return ordered + ["HUB"], round(dist_total, 2), round(fuel_total, 3)
        return self._optimize_truck_stops_fuel_and_deadlines(G, "HUB", truck_stops, start_time=0.0)

'''
    text = text[:pos] + helper + text[pos:]
    print("OK: _initial_truck_sequence added")
else:
    print("Patch 2 already present")

# Patch 3: use closest-first route (handles 1-line and 2-line call)
pattern = r'sequence,\s*planned_dist_km,\s*planned_fuel_l\s*=\s*self\._optimize_truck_stops_fuel_and_deadlines\(\s*G,\s*"HUB",\s*truck_stops,\s*start_time=0\.0\s*\)'
text_new, n = re.subn(pattern, 'sequence, planned_dist_km, planned_fuel_l = self._initial_truck_sequence(G, truck_stops)', text, count=1)
if n == 0:
    print("ERROR: generic planner call not found (regex)")
    for idx, line in enumerate(text.splitlines()):
        if "_optimize_truck_stops_fuel_and_deadlines" in line:
            print(f"  line {idx+1}: {line!r}")
            for k in range(idx + 1, min(idx + 3, len(text.splitlines()))):
                print(f"    line {k+1}: {text.splitlines()[k]!r}")
    sys.exit(1)
text = text_new
print("OK: generic planner uses closest-first route")

# Patch 4: drone launch tolerance
if "if t_launch + 0.01 < drone_free_time:" in text:
    text = text.replace("if t_launch + 0.01 < drone_free_time:", "if t_launch + 0.6 < drone_free_time:", 1)
    print("OK: drone launch tolerance 0.6 min")
else:
    print("WARN: launch tolerance pattern not found")

ep.write_text(text, encoding="utf-8")
print("engine.py written")

# Frontend: ProductsPage append order
pp = root / "aerosync-frontend" / "src" / "components" / "ProductsPage.tsx"
if pp.exists():
    t = pp.read_text(encoding="utf-8")
    t2 = t.replace("setParcels((prev) => [order, ...prev])", "setParcels((prev) => [...prev, order])")
    t2 = t2.replace("setParcels((prev) => [newOrder, ...prev])", "setParcels((prev) => [...prev, newOrder])")
    pp.write_text(t2, encoding="utf-8")
    print("ProductsPage append fix applied")
else:
    print("WARN: ProductsPage.tsx not found")

# Frontend: TacticalMap TS6133 + fit-bounds
tm_path = root / "aerosync-frontend" / "src" / "components" / "TacticalMap.tsx"
if tm_path.exists():
    tm = tm_path.read_text(encoding="utf-8")
    tm = tm.replace("function makeHubIcon(node: CityNode, isTargetPad: boolean)", "function makeHubIcon(isTargetPad: boolean)")
    tm = tm.replace('makeHubIcon(snapshot.nodes["HUB"], ', "makeHubIcon(")
    if "FitBoundsToDeliveries" not in tm:
        rec = tm.find("const RecenterOnCity")
        if rec == -1:
            print("ERROR: RecenterOnCity not found"); sys.exit(1)
        marker = "  return null;\n};"
        end = tm.find(marker, rec)
        if end == -1:
            print("ERROR: RecenterOnCity end not found"); sys.exit(1)
        comp_lines = [
            "",
            "",
            "// Fit HUB + all real deliveries on one screen (refit only when points change)",
            "const FitBoundsToDeliveries: React.FC<{ points: [number, number][]; pointsKey: string }> = ({ points, pointsKey }) => {",
            "  const map = useMap();",
            "  useEffect(() => {",
            "    if (points.length === 0) return;",
            "    if (points.length === 1) { map.setView(points[0], 14); return; }",
            "    const bounds = L.latLngBounds(points.map((p) => L.latLng(p[0], p[1])));",
            "    map.fitBounds(bounds, { padding: [70, 70], maxZoom: 14 });",
            "    const t = setTimeout(() => map.invalidateSize(), 200);",
            "    return () => clearTimeout(t);",
            "    // eslint-disable-next-line react-hooks/exhaustive-deps",
            "  }, [pointsKey, map]);",
            "  return null;",
            "};",
        ]
        tm = tm[:end + len(marker)] + "\n".join(comp_lines) + tm[end + len(marker):]
        tmap = tm.find("export const TacticalMap")
        ret = tm.find("\n  return (", tmap)
        if ret == -1:
            print("ERROR: TacticalMap return not found"); sys.exit(1)
        calc = (
            '\n  const hubNode = snapshot.nodes["HUB"];\n'
            "  const mapPoints: [number, number][] = [];\n"
            "  if (hubNode) mapPoints.push([hubNode.lat, hubNode.lng]);\n"
            "  snapshot.orders.forEach((o) => mapPoints.push([o.lat, o.lng]));\n"
            '  const mapPointsKey = mapPoints.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|") + `|${snapshot.orders.length}`;\n'
        )
        tm = tm[:ret] + calc + tm[ret:]
        tm, n = re.subn(r"<RecenterOnCity[^>]*/?>", "<FitBoundsToDeliveries points={mapPoints} pointsKey={mapPointsKey} />", tm)
        if n == 0:
            print("ERROR: RecenterOnCity usage not replaced"); sys.exit(1)
        print("OK: TacticalMap fit-bounds added")
    else:
        print("TacticalMap fit-bounds already present")
    tm_path.write_text(tm, encoding="utf-8")
else:
    print("WARN: TacticalMap.tsx not found")
print("All patches done")
