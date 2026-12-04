import json, sys, re
from collections import defaultdict
d = json.load(open(sys.argv[1])); rows = defaultdict(list)
for s in d['samples']: rows[s['label']].append(s['pair']['value'])
for k, v in rows.items():
    m = re.match(r'd(\d+)-n(\d+)-after', k)
    if m:
        b = rows.get(k.replace('after', 'before'), [None])[-1]
        print(f"d={m[1]:5} n={m[2]:4} before {b}  after {v}  heard={'YES' if -19 in v and b != -19 else '-'} ({sum(1 for x in v if x == -19)}s at -19)")
