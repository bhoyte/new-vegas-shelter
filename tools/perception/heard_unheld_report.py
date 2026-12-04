"""Unheld-listener hearing arms: was the listener calm before the noise, and when did it hear / turn / see / fight."""
import json, sys, math
for f in sys.argv[1:]:
    d = json.load(open(f)); S = d['samples']; lab = d['name'][3:]
    if not S: print(lab, 'no samples', d.get('error')); continue
    held = [s for s in S if s['label'].endswith('held')]; before = [s for s in S if s['label'].endswith('before')]
    after = [s for s in S if s['label'].endswith('after')]
    if not after: print(lab, 'no after samples', d.get('error')); continue
    t0 = after[0]['t']; h0 = (before or held)[-1]['pair']['subjectPos']['heading']; p0 = (before or held)[-1]['pair']['subjectPos']
    calm = not any(s['pair']['combat'] for s in held + before)
    def first(c):
        for s in after:
            if c(s['pair']): return round(s['t'] - t0, 1)
    dh = lambda p: abs((p['subjectPos']['heading'] - h0 + 540) % 360 - 180)
    moved = max(math.hypot(s['pair']['subjectPos']['x'] - p0['x'], s['pair']['subjectPos']['y'] - p0['y']) for s in after)
    print(f"{lab:14} calm-before={calm!s:5} heard(-19)@{first(lambda p: p['value'] == -19)} turned>45@{first(lambda p: dh(p) > 45)} "
          f"saw@{first(lambda p: (p['value'] or -1) > 0)} combat@{first(lambda p: p['combat'])} moved={moved:.0f}")
