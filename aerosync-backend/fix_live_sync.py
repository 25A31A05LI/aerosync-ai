import pathlib, re, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
ep = root / "aerosync-backend" / "engine.py"
lines = ep.read_text(encoding="utf-8").splitlines()

# --- 1. Remove ETA renumbering in the generic planner (titles keep input order)
for i, l in enumerate(lines):
    if 'for rank, o in enumerate(sorted(self.orders.values(), key=lambda x: (x["estimated_delivery_mins"]' in l:
        if i + 1 < len(lines) and 'o["sequence_number"] = rank' in lines[i + 1]:
            del lines[i:i + 2]
            print("OK: ETA renumbering removed")
            break
else:
    print("WARN: ETA renumbering not found")

text = "\n".join(lines) + "\n"

# --- 2. Add _initial_truck_sequence (closest-first for <=4 truck stops)
if "def _initial_truck_sequence" not in text:
    marker = "    def _generate_coupled_plan(self):"
    pos = text.index(marker)
    helper = (
        "    def _initial_truck_sequence(self, G, truck_stops):\n"
        "        if len(truck_stops) <= 4:\n"
        "            ordered = sorted(truck_stops, key=lambda s: haversine_km(self.nodes[\"HUB\"][\"lat\"], self.nodes[\"HUB\"][\"lng\"], self.nodes[s][\"lat\"], self.nodes[s][\"lng\"]))\n"
        "            dist_total = 0.0; fuel_total = 0.0; prev = \"HUB\"\n"
        "            for s in ordered + [\"HUB\"]:\n"
        "                _, dd, df = self._path_time_dist_fuel(G, prev, s)\n"
        "                dist_total += dd; fuel_total += df; prev = s\n"
        "            return ordered + [\"HUB\"], round(dist_total, 2), round(fuel_total, 3)\n"
        "        return self._optimize_truck_stops_fuel_and_deadlines(G, \"HUB\", truck_stops, start_time=0.0)\n\n"
    )
    text = text[:pos] + helper + text[pos:]
    print("OK: _initial_truck_sequence added")

# --- 3. Use closest-first route in the generic planner
old_call = 'sequence, planned_dist_km, planned_fuel_l = self._optimize_truck_stops_fuel_and_deadlines(G, "HUB", truck_stops, start_time=0.0)'
if old_call in text:
    text = text.replace(old_call, 'sequence, planned_dist_km, planned_fuel_l = self._initial_truck_sequence(G, truck_stops)', 1)
    print("OK: generic planner uses closest-first route")
else:
    print("ERROR: generic planner call not found"); sys.exit(1)

# --- 4. Allow a 0.6 min truck wait when the drone lands at the next launch stop
if "if t_launch + 0.01 < drone_free_time:" in text:
    text = text.replace("if t_launch + 0.01 < drone_free_time:", "if t_launch + 0.6 < drone_free_time:", 1)
    print("OK: drone launch tolerance 0.6 min")
else:
    print("WARN: launch tolerance pattern not found")

ep.write_text(text, encoding="utf-8")

# --- 5. ProductsPage: append scans, never prepend
pp = root / "aerosync-frontend" / "src" / "components" / "ProductsPage.tsx"
if pp.exists():
    t = pp.read_text(encoding="utf-8")
    t2 = t.replace("setParcels((prev) => [order, ...prev]);", "setParcels((prev) => [...prev, order]);", 1)
    t2 = t2.replace("setParcels((prev) => [newOrder, ...prev]);", "setParcels((prev) => [...prev, newOrder]);", 1)
    pp.write_text(t2, encoding="utf-8")
    print("OK: ProductsPage append order")
else:
    print("WARN: ProductsPage.tsx not found")

# --- 6. TacticalMap: fix TS6133 + fit-bounds (all deliveries on one screen)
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
        comp = (
            "\n\n// Fit HUB + all real deliveries on one screen (refit only when points change)\n"
            "const FitBoundsToDeliveries: React.FC<{ points: [number, number][]; pointsKey: string }> = ({ points, pointsKey }) => {\n"
            "  const map = useMap();\n"
            "  useEffect(() => {\n"
            "    if (points.length === 0) return;\n"
            "    if (points.length === 1) { map.setView(points[0], 14); return; }\n"
            "    const bounds = L.latLngBounds(points.map((p) => L.latLng(p[0], p[1])));\n"
            "    map.fitBounds(bounds, { padding: [70, 70], maxZoom: 14 });\n"
            "    const t = setTimeout(() => map.invalidateSize(), 200);\n"
            "    return () => clearTimeout(t);\n"
            "    // eslint-disable-next-line react-hooks/exhaustive-deps\n"
            "  }, [pointsKey, map]);\n"
            "  return null;\n"
            "};"
        )
        tm = tm[:end + len(marker)] + comp + tm[end + len(marker):]
        tmap = tm.find("export const TacticalMap")
        ret = tm.find("\n  return (", tmap)
        if ret == -1:
            print("ERROR: TacticalMap return not found"); sys.exit(1)
        calc = (
            "\n  const hubNode = snapshot.nodes[\"HUB\"];\n"
            "  const mapPoints: [number, number][] = [];\n"
            "  if (hubNode) mapPoints.push([hubNode.lat, hubNode.lng]);\n"
            "  snapshot.orders.forEach((o) => mapPoints.push([o.lat, o.lng]));\n"
            "  const mapPointsKey = mapPoints.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(\"|\") + `|${snapshot.orders.length}`;\n"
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
