import pathlib, sys
p = pathlib.Path("engine.py")
lines = p.read_text(encoding="utf-8").splitlines()

def indent_of(line):
    return len(line) - len(line.lstrip(" \t"))

def find_defs(name):
    return [i for i, l in enumerate(lines) if l.lstrip().startswith(f"def {name}")]

idxs = find_defs("_run_dynamic_synchronization")
print("Found defs at lines (1-based):", [i + 1 for i in idxs])
if not idxs:
    print("ERROR: function not found"); sys.exit(1)

while len(idxs) > 1:
    print(f"Removing duplicate def, keeping last")
    del lines[idxs[0]:idxs[1]]
    idxs = find_defs("_run_dynamic_synchronization")
print("After dedup:", [i + 1 for i in idxs])

def_idx = idxs[0]
next_idx = len(lines)
for i in range(def_idx + 1, len(lines)):
    if lines[i].lstrip().startswith("def inject_traffic"):
        next_idx = i
        break
print(f"Function block: lines {def_idx + 1} to {next_idx}")

def_indent = indent_of(lines[def_idx])
first_body = next((i for i in range(def_idx + 1, next_idx) if lines[i].strip()), None)
if first_body is None:
    print("ERROR: empty function body"); sys.exit(1)
first_body_indent = indent_of(lines[first_body])
print(f"def indent={def_indent}, first body indent={first_body_indent}")

if first_body_indent <= def_indent:
    shift_body = 8 - first_body_indent
    print(f"Body not indented enough - shifting body by {shift_body}, def to 4")
    lines[def_idx] = "    " + lines[def_idx].lstrip()
    for i in range(def_idx + 1, next_idx):
        if lines[i].strip():
            lines[i] = " " * (indent_of(lines[i]) + shift_body) + lines[i].lstrip()
else:
    shift = 4 - def_indent
    if shift != 0:
        print(f"Body already deeper - shifting block by {shift} to def indent 4")
        for i in range(def_idx, next_idx):
            if lines[i].strip():
                lines[i] = " " * (indent_of(lines[i]) + shift) + lines[i].lstrip()
    else:
        print("Indentation already correct - no change needed")

p.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Fixed. Now run py_compile.")
