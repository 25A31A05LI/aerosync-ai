import pathlib, sys
p = pathlib.Path("engine.py")
lines = p.read_text(encoding="utf-8").splitlines()

start = next((i for i, l in enumerate(lines) if l.strip().startswith("_chain_ok = (")), None)
if start is None:
    print("ERROR: _chain_ok not found"); sys.exit(1)
print("_chain_ok at line", start + 1)
for i in range(start, min(start + 10, len(lines))):
    print(i + 1, repr(lines[i]))

def indent_of(s):
    return len(s) - len(s.lstrip())

ci = indent_of(lines[start])
closing = [i for i in range(start + 1, min(start + 12, len(lines)))
           if lines[i].strip() == ")" and indent_of(lines[i]) == ci]
print("closing paren candidates:", [i + 1 for i in closing])

if len(closing) >= 2:
    print(f"Removing duplicate closing paren at line {closing[1] + 1}")
    del lines[closing[1]]
    p.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Fixed")
elif len(closing) == 1:
    print("Only one closing paren - error is elsewhere, paste context above")
else:
    print("No closing paren found")
