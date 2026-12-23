import pathlib, shutil, sys
root = pathlib.Path(r"C:\Users\RK\OneDrive\Desktop\aerosync-ai")
ep = root / "aerosync-backend" / "engine.py"
backup = root / "aerosync-backend" / "engine.py.bak"
if not backup.exists():
    shutil.copy2(ep, backup)
    print(f"Backup created: {backup}")

lines = ep.read_text(encoding="utf-8").splitlines()

def find_func(name, start=0):
    for i in range(start, len(lines)):
        if lines[i].startswith(f"    def {name}"):
            return i
    return None

coupled_start = find_func("_generate_coupled_plan")
if coupled_start is None:
    print("ERROR: _generate_coupled_plan not found"); sys.exit(1)
coupled_end = len(lines)
for i in range(coupled_start + 1, len(lines)):
    if lines[i].startswith("    def "):
        coupled_end = i
        break
print(f"_generate_coupled_plan lines {coupled_start + 1} to {coupled_end}")

# Find the ETA renumber loop INSIDE _generate_coupled_plan only
target = None
for i in range(coupled_start, coupled_end):
    if "for rank, o in enumerate" in lines[i]:
        window = "\n".join(lines[i:i + 3])
        if "estimated_delivery_mins" in window:
            target = i
            break
        print(f"  line {i+1} is a rank loop but not ETA renumber - skipping")

if target is None:
    print("ETA renumbering NOT found in _generate_coupled_plan - already removed, nothing to do")
    sys.exit(0)

# Header may span multiple lines until a line ending with ":"
j = target
while not lines[j].rstrip().endswith(":"):
    j += 1
print("Deleting ETA renumber block:")
for k in range(target, j + 1):
    print(f"  line {k+1}: {lines[k]}")

indent_header = len(lines[target]) - len(lines[target].lstrip())
k = j + 1
while k < len(lines) and lines[k].strip() and (len(lines[k]) - len(lines[k].lstrip()) > indent_header) and ("sequence_number" in lines[k] or "delivery_title" in lines[k]):
    print(f"  deleting assignment line {k+1}: {lines[k]}")
    k += 1

del lines[target:k]
text = "\n".join(lines) + "\n"

# Verify syntax before saving
try:
    compile(text, "engine.py", "exec")
except SyntaxError as e:
    print("ERROR: syntax check failed after deletion:", e)
    sys.exit(1)

ep.write_text(text, encoding="utf-8")
print("Fixed: ETA renumbering removed - titles keep input order")

# Confirm no ETA renumber remains in coupled planner
lines2 = text.splitlines()
cs = find_func("_generate_coupled_plan", 0)
ce = len(lines2)
for i in range(cs + 1, len(lines2)):
    if lines2[i].startswith("    def "):
        ce = i; break
remaining = [i + 1 for i in range(cs, ce) if "for rank, o in enumerate" in lines2[i] and "estimated_delivery_mins" in "\n".join(lines2[i:i + 3])]
print("Remaining ETA renumber loops in coupled planner:", remaining)
print("Done - now run py_compile and the 6-order test")
