import json, sys, math
for f in sys.argv[1:]:
    d = json.load(open(f)); S = d['samples']
    if not S: print(d['name'], 'no samples', d.get('error')); continue
    a0 = S[0]['pair']['subjectPos']; b0 = S[0]['pair']['stimulusPos']
    gmove = max(math.hypot(s['pair']['stimulusPos']['x'] - b0['x'], s['pair']['stimulusPos']['y'] - b0['y']) for s in S)
    tmove = max(math.hypot(s['pair']['subjectPos']['x'] - a0['x'], s['pair']['subjectPos']['y'] - a0['y']) for s in S)
    gz = [round(s['pair']['stimulusPos']['z']) for s in S]
    free = [s for s in S if not s['label'].endswith('held')]; t0 = free[0]['t'] if free else 0
    comb = next((round(s['t'] - t0, 1) for s in free if s['pair']['combat']), None)
    heldcomb = any(s['pair']['combat'] for s in S if s['label'].endswith('held'))
    vals = sorted(set(s['pair']['value'] for s in S))
    print(f"{d["name"]:18} dist0={S[0]['pair']['dist']} trooper moved {tmove:.0f}, ganger moved {gmove:.0f} (z {gz[0]}..{gz[-1]}), "
          f"combat while held={heldcomb} combat after release @{comb}  values {vals[:4]}..{vals[-2:]}")
