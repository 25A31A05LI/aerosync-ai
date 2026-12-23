import pathlib, sys
p = pathlib.Path("engine.py")
lines = p.read_text(encoding="utf-8").splitlines()

# --- Patch 1: chain return at 24 km/h (slower than truck, so truck reaches C first)
patched_speed = False
for i, line in enumerate(lines):
    if 'self.drone["speed_kmh"] = min(self.drone["speed_kmh"]' in line:
        indent = line[:len(line) - len(line.lstrip())]
        lines[i] = indent + 'self.drone["speed_kmh"] = 24.0'
        patched_speed = True
        break
print("Patch 1 (slow return 24 km/h):", patched_speed)

# --- Patch 2: truck proceeds at C (planned recovery) instead of waiting, so drone redirects to D
idx = next((i for i, l in enumerate(lines) if "is_launch_for_queued or drone_dist <= 0.6" in l), None)
if idx is None:
    print("ERROR: wait-condition line not found"); sys.exit(1)

indent = lines[idx][:len(lines[idx]) - len(lines[idx].lstrip())]
insert = [
    indent + 'is_chain_first_recovery = bool(m.get("slow_return")) and arrived_node == m.get("original_recovery_pad") and len(self.truck["remaining_stops"]) > 0',
    indent + 'if is_chain_first_recovery:',
    indent + '    self._log("TRUCK_PROCEED", f"Truck at {self.nodes[arrived_node].get(chr(39) + "display_label" + chr(39), arrived_node)} - chain recovery, proceeding to next stop; drone will redirect (drone {drone_dist:.2f} km away).")',
    indent + '    self._advance_truck_to_next_edge()',
    indent + '    self._run_dynamic_synchronization(reason=f"Truck proceeding from {arrived_node}")',
    indent + 'elif is_launch_for_queued or drone_dist <= 0.6 or self.drone["stage"] == "HOVERING_AT_PAD":',
]
# Replace the original "if ..." line with the elif, inserting the chain check before it
lines[idx:idx+1] = insert
print("Patch 2 (truck proceeds at C):", True)

if not patched_speed:
    print("ERROR: slow-return line not found"); sys.exit(1)

p.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Patched OK")
