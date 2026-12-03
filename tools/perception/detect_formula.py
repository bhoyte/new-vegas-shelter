"""NPC-vs-NPC sight detection value, from fnv_decomp AiFormulas::GetActorDetectedTarget (0x00642ed0)
and Actor::GetDetectionLevelAgainstActor (0x008a0d10). Default GMSTs read from the running game 2026-12-02.
Usage: python3 detect_formula.py <bench run json>...   (scores every saved sample against the formula)"""
import json, math, sys

G = dict(base=-35, maxd=2500, extmult=2, exp=2, sounds=1.6, soundlos=0.1, action=2, lightmult=1.4, lightmod=0,
         lightmove=0.01, lightrun=0.2, bootbase=12, bootmult=0.5, runmult=1.5, skillmult=0.5, permin=10, permax=90,
         alert=0.2, sleep=-1, combat=-0.4, cone=190, startbonus=50, levelbonus=5, startpenalty=10)

def value(dist, light, los, in_cone, per=5, exterior=True, sneaking=False, sneak=0, tlvl=1, olvl=1, armor=0,
          moving=False, running=False, boot=0, action=0, obs_combat=False, sleeping=False, other_target=False,
          invisible=False, parts=False):
    R = G['maxd'] * (G['extmult'] if exterior else 1)
    att = max((R - dist) / R, 0.0) ** G['exp']
    att_s = att if los else att * G['soundlos']
    move = (G['bootbase'] + G['bootmult'] * boot) * (G['runmult'] if running else 1) if moving else 0
    sound = max(att_s * G['sounds'] * (int(G['action']) * action + move), 0)
    vis_flag = 0 if invisible else (1 if (los and in_cone) else 0)
    vis = max(vis_flag * att * (1 + moving * G['lightmove'] + running * G['lightrun'])
              * (G['lightmod'] + light) * G['lightmult'], 0)
    pm = (G['permin'] + (G['permax'] - G['permin']) * per / 10) * (1 + obs_combat * G['alert'] + sleeping * G['sleep']
                                                                   + other_target * G['combat'])
    ded = (sneak + G['levelbonus'] * (tlvl - olvl) + max(G['startbonus'] - tlvl * G['startpenalty'], 0) - armor) if sneaking else 0
    skill = G['skillmult'] * (pm * att - ded)
    c = G['base'] + sound + vis + skill
    v = 1 if 0 < c < 1 else int(c)
    return (v, dict(att=att, sound=sound, visual=vis, skill=skill)) if parts else v

def in_cone(sub, stim):
    a = math.degrees(math.atan2(stim['x'] - sub['x'], stim['y'] - sub['y']))   # Bethesda heading: 0 = +y, clockwise
    d = (a - sub['heading'] + 540) % 360 - 180
    return abs(d) <= G['cone'] / 2, d

if __name__ == '__main__':
    n = ok = 0; worst = []
    for f in sys.argv[1:]:
        for s in json.load(open(f)).get('samples', []):
            p = s.get('pair') or {}
            if p.get('value') is None or not p.get('subjectPos') or p.get('dist') is None or p.get('light') is None: continue
            if p.get('sneaking'): continue
            cone, ang = in_cone(p['subjectPos'], p['stimulusPos'])
            pred = value(p['dist'], p['light'], p['los'], cone)
            n += 1; err = pred - p['value']; ok += abs(err) <= 1
            worst.append((abs(err), f.split('/')[-1][:30], s['label'], round(p['dist']), p['light'], p['los'], round(ang), p['value'], pred))
    print(f'{n} samples, {ok} within 1 ({100*ok/max(n,1):.0f}%)')
    for w in sorted(worst, reverse=True)[:15]: print(w)
