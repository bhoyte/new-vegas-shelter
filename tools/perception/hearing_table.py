"""Hearing runs -> one row per distance x level: before value, peak after, how long the peak lasted (s)."""
import json, sys, re
from collections import defaultdict
cells = defaultdict(list)
for f in sys.argv[1:]:
    rows = defaultdict(list)
    for s in json.load(open(f))['samples']:
        rows[s['label']].append((s['t'], s['pair'].get('value'), s['pair'].get('combat'), (s['pair'].get('record') or {}).get('level')))
    for k, v in rows.items():
        m = re.match(r'd(\d+)-l(\w+)-after', k)
        if not m: continue
        before = rows.get(k.replace('after', 'before'), [(0, None, None, None)])[-1][1]
        vals = [x[1] for x in v if x[1] is not None]
        peak = max(vals) if vals else None
        held = sum(1 for x in vals if peak is not None and x == peak and peak != before)
        cells[(int(m[1]), m[2])].append((before, peak, held, any(x[2] for x in v)))
for (d, l), xs in sorted(cells.items(), key=lambda kv: (kv[0][0], str(kv[0][1]))):
    print(f"d={d:5} level={l:5} " + "  ".join(f"{b}->{p} ({h}s{' COMBAT' if c else ''})" for b, p, h, c in xs))
