"""Summarise hearing runs: per distance and loudness, the subject's value of the stimulus before the noise and over the 12 s after."""
import json, sys
from collections import defaultdict
rows = defaultdict(list)
for f in sys.argv[1:]:
    for s in json.load(open(f))['samples']:
        p = s['pair']; rec = p.get('record') or {}
        rows[s['label']].append((round(s['t'], 1), p.get('value'), rec.get('level'), rec.get('value'), rec.get('off'), p.get('los'), p.get('combat'), round(p.get('dist') or 0)))
for k, v in rows.items():
    vals = [x[1] for x in v]; lv = [x[2] for x in v]
    print(f"{k:22} n={len(v):2} dist~{v[-1][7]:5} los={v[-1][5]} combat={sorted(set(x[6] for x in v))} value {vals[:3]}..{vals[-3:]} max {max(x for x in vals if x is not None) if any(x is not None for x in vals) else None} level {sorted(set(lv), key=str)} off {[x[4] for x in v][:2]}..{[x[4] for x in v][-2:]}")
