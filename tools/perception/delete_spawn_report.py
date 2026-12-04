"""delete/spawn cycle runs: status, cycles completed, and whether a spawn got an id that was deleted earlier."""
import json, sys, re
for f in sys.argv[1:]:
    d = json.load(open(f)); deleted = {}; reuse = []; spawns = 0; clears = 0
    for i, row in enumerate(d['log']):
        st, note = row.get('step', ''), row.get('note', '') or ''
        if st.startswith('spawn'):
            m = re.search(r'= (FF[0-9A-F]{6})', note)
            if m:
                spawns += 1
                if m[1] in deleted: reuse.append((m[1], round(row['t'] - deleted[m[1]], 1)))
        if st.startswith('clear'):
            clears += 1
            for ref in re.findall(r'(FF[0-9A-F]{6})', note): deleted[ref] = row['t']
    print(f"{d['name']:22} status={d['status']:7} spawns={spawns} clears={clears} id reused after delete: {len(reuse)} {reuse[:6]} err={d.get('error')}")
