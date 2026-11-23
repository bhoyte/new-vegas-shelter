// T-02 simulation: a mock crowd over a simulated stream (or a whole campaign of streams), driven
// through the show's own code (desk.ts -> vault.ts, the real Outbox) on a virtual clock. Checks the
// roadmap's pass conditions independently and prints the numbers for the host.
//
//   node src/sim.ts [--viewers 200] [--hours 3] [--seeds 5] [--seed 1] [--streams 1] [--pool N]
//                   [--max-skip <missions>] [--fresh-first <min>] [--session-gap <min>] [--tier-step 250] [--min-viewers 2] [--squad 6-8] [--every 8-10]
//                   [--quiet] [--json]
//
// The crowd model is assumptions, printed with the results (CROWD below). Change them here, not in
// the show code. Mission outcomes are assumptions too (OUTCOME): the stage will report real ones.

import { Vault, RULES, tierOf, type Rules, type MissionEnd, type Mission } from "./vault.ts";
import { Desk, type Platform } from "./desk.ts";
import { Outbox, STATS, type Stat, type ChatMessage } from "./chat.ts";
import { YT_MAX_LEN } from "./youtube.ts";

// ---- args ---------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf("--" + k); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const has = (k: string) => argv.includes("--" + k);
const range = (s: string): [number, number] => { const [a, b] = s.split("-").map(Number); return [a, b ?? a]; };

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** T-02 pass condition (host, 2026-11-22): nobody present and waiting this long (minutes) goes without a seat. */
export const LEFT_OUT_MIN = 30;

// ---- assumptions ----------------------------------------------------------------------------------
export const CROWD = {
  earlyShare: 0.3, // arrive in the first 5 minutes
  wholeStreamShare: 0.15, // stay to the end
  meanStayMin: 50, // the rest stay an exponential time with this mean (min 5)
  types: [ // chat lines per minute while watching
    { key: "lurker", share: 0.3, perMin: 1 / 40 },
    { key: "casual", share: 0.5, perMin: 1 / 8 },
    { key: "chatty", share: 0.2, perMin: 1 / 2 },
  ],
  enlistShare: 0.85, // viewers who ever type a stat
  enlistDelayMin: [0, 3] as [number, number], // after arriving
  cardShare: 0.04, // a later line is a stat command again (shows the card)
  reEnlistShare: 0.7, // a viewer whose candidate died enlists again (if still watching)
  youtubeShare: 0.2,
};
export const OUTCOME = {
  success: [0.8, 0.75, 0.7, 0.65, 0.6], // by tier
  death: [0.02, 0.03, 0.05, 0.07, 0.09], // per viewer seat, by tier; x2.5 when the mission fails
  failDeathMult: 2.5,
  capsPerTier: 40,
};

// ---- seeded randomness --------------------------------------------------------------------------
const mulberry = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const uni = (r: () => number, a: number, b: number) => a + (b - a) * r();
const expo = (r: () => number, mean: number) => -Math.log(1 - r()) * mean;
const pct = (xs: number[], p: number) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// ---- event queue --------------------------------------------------------------------------------
type Ev = { t: number; k: number; f: () => void };
class Queue {
  private h: Ev[] = [];
  private k = 0;
  push(t: number, f: () => void) {
    const e = { t, k: this.k++, f };
    const h = this.h;
    h.push(e);
    let i = h.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (h[p].t < e.t || (h[p].t === e.t && h[p].k < e.k)) break; h[i] = h[p]; i = p; }
    h[i] = e;
  }
  pop(): Ev | undefined {
    const h = this.h;
    if (!h.length) return undefined;
    const top = h[0], last = h.pop()!;
    if (h.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        const lt = (a: Ev, b: Ev) => a.t < b.t || (a.t === b.t && a.k < b.k);
        const cur = m === i ? last : h[m];
        let best = cur;
        if (l < h.length && lt(h[l], best)) { m = l; best = h[l]; }
        if (r < h.length && lt(h[r], best)) { m = r; best = h[r]; }
        if (m === i) break;
        h[i] = h[m];
        i = m;
      }
      h[i] = last;
    }
    return top;
  }
  get size() { return this.h.length; }
}

// ---- the crowd ------------------------------------------------------------------------------------
interface Viewer {
  idx: number;
  chatterId: string; // platform id (Twitch numeric, YouTube UC...)
  user: string; // Tower's id
  login: string;
  name: string;
  platform: Platform;
  perMin: number;
  type: string;
  enlister: boolean;
  stat: Stat;
  loyalty: number; // campaign mode: how likely to attend a stream
}
function makePool(n: number, rnd: () => number): Viewer[] {
  const out: Viewer[] = [];
  for (let i = 0; i < n; i++) {
    let x = rnd(), type = CROWD.types[0];
    for (const t of CROWD.types) { if (x < t.share) { type = t; break; } x -= t.share; }
    const yt = rnd() < CROWD.youtubeShare;
    const chatterId = yt ? "UCsim" + String(i).padStart(6, "0") : String(300000000 + i);
    const login = "viewer" + i + (yt ? "_yt" : "");
    out.push({ idx: i, chatterId, user: yt ? "yt:" + chatterId : "tw:" + chatterId, login, name: "Viewer" + i, platform: yt ? "yt" : undefined, perMin: type.perMin, type: type.key,
      enlister: rnd() < CROWD.enlistShare, stat: STATS[Math.floor(rnd() * 7)], loyalty: 0.15 + 0.85 * rnd() ** 0.7 });
  }
  return out;
}

// ---- one run ----------------------------------------------------------------------------------------
export interface SimOpts { viewers: number; hours: number; seed: number; streams: number; pool: number; maxSkip: number; freshMin: number; sessionGapMin: number; tierStep: number; minViewers: number; squad: [number, number]; every: [number, number] }
interface StreamStats {
  stream: number;
  attendees: number;
  enlisted: number; // viewers with an active dweller at some point this stream
  missions: number;
  aiOnly: number;
  byTier: number[]; // missions per tier
  seats: number;
  viewerSeats: number;
  drafted: number; // distinct viewers drafted at least once
  coverage: { bucket: string; viewers: number; drafted: number }[];
  firstWaitMin: number[]; // enlist (or stream arrival for returning dwellers) -> first draft, per drafted viewer
  neverDrafted: { presentMin: number; tier: number; type: string; user: string; arriveMin: number; sessionMin: number | null; waitStartMin: number | null; enlistedMin: number | null }[];
  newcomers: number; // enlisted during this stream
  newDrafted: number;
  returning: number; // had a dweller from an earlier stream
  retDrafted: number;
  longUndrafted: number; // present and waiting 60+ min, never drafted this stream
  deaths: number;
  reEnlists: number;
  presenceBlockedAvg: number; // average idle dwellers not present at draft time (gone quiet)
  bot: { tw: BotStats; yt: BotStats };
  enlistBurstPeak: number; // most enlists in any 60 s
}
interface BotStats { messages: number; maxPer30: number; longest: number; overflow: number; stale: number; pieces: number }
export interface RunResult {
  opts: SimOpts;
  streams: StreamStats[];
  checks: { tierMix: number; notPresent: number; doubleBooked: number; vrMismatch: number; mvpMismatch: number; applied: number };
  end: { tiers: number[]; topVr: number; dwellers: number; caps: number; missionsByTier: number[] };
}

export function run(o: SimOpts): RunResult {
  const rnd = mulberry(o.seed);
  const rules: Rules = { ...RULES, tierStep: o.tierStep, maxSkip: o.maxSkip, freshFirstMs: o.freshMin * MIN, sessionGapMs: o.sessionGapMin * MIN, minViewers: o.minViewers };
  const vault = new Vault(":memory:", rules, 0);
  const pool = makePool(o.streams > 1 ? o.pool : o.viewers, rnd);
  const byUser = new Map(pool.map((v) => [v.user, v]));
  let now = 0;
  const q = new Queue();
  const sent: Record<"tw" | "yt", { at: number; len: number }[]> = { tw: [], yt: [] };
  const tw = new Outbox(async (t) => (sent.tw.push({ at: now, len: t.length }), true), undefined, () => now);
  const yt = new Outbox(async (t) => (sent.yt.push({ at: now, len: t.length }), true), { maxPer30: 2, flushMs: 5000, maxLen: YT_MAX_LEN, maxAgeMs: 40_000 }, () => now);
  let pieces = { tw: 0, yt: 0 };
  const desk = new Desk({ vault, rnd, say: (p, g, x, k, u) => { (p === "yt" ? yt : tw).add(g, x, k, u); pieces[p === "yt" ? "yt" : "tw"]++; } });
  const checks = { tierMix: 0, notPresent: 0, doubleBooked: 0, vrMismatch: 0, mvpMismatch: 0, applied: 0 };
  const missionsByTier = [0, 0, 0, 0, 0];
  const streams: StreamStats[] = [];
  let msgSeq = 0;
  const line = (v: Viewer, text: string) => {
    const m: ChatMessage = { message_id: "s" + ++msgSeq, broadcaster_user_id: "b", chatter_user_id: v.chatterId, chatter_user_login: v.login, chatter_user_name: v.name, message: { text }, ...(v.platform ? { platform: v.platform } : {}) };
    desk.onChat(m, now);
  };
  const statCmd = (v: Viewer) => "!" + ["strength", "perception", "endurance", "charisma", "intelligence", "agility", "luck"][STATS.indexOf(v.stat)];

  for (let s = 0; s < o.streams; s++) {
    const t0 = s * (o.hours * HOUR + 2 * DAY);
    const tEnd = t0 + o.hours * HOUR;
    now = t0;
    const sentFrom = { tw: sent.tw.length, yt: sent.yt.length };
    pieces = { tw: 0, yt: 0 };
    const dropped0 = { tw: tw.dropped, yt: yt.dropped };
    // who comes: everyone in a one-stream run; by loyalty in a campaign
    let attendees = pool;
    if (o.streams > 1) {
      const w = pool.map((v) => ({ v, k: rnd() ** (1 / v.loyalty) })).sort((a, b) => b.k - a.k);
      attendees = w.slice(0, o.viewers).map((x) => x.v);
    }
    const arrive = new Map<string, number>(), leave = new Map<string, number>();
    for (const v of attendees) {
      const a = rnd() < CROWD.earlyShare ? t0 + uni(rnd, 0, 5 * MIN) : t0 + uni(rnd, 0, o.hours * HOUR - 10 * MIN);
      const stay = rnd() < CROWD.wholeStreamShare ? Infinity : Math.max(5 * MIN, expo(rnd, CROWD.meanStayMin * MIN));
      arrive.set(v.user, a);
      leave.set(v.user, Math.min(tEnd, a + stay));
      // first line: enlist (or the card, for a returning dweller), else small talk
      const first = a + uni(rnd, CROWD.enlistDelayMin[0] * MIN, CROWD.enlistDelayMin[1] * MIN);
      q.push(first, () => { if (now < leave.get(v.user)!) line(v, v.enlister ? statCmd(v) : "hi chat"); });
      // later lines: Poisson at the viewer's rate while watching
      let t = first;
      for (;;) {
        t += expo(rnd, MIN / v.perMin);
        if (t >= leave.get(v.user)!) break;
        const text = v.enlister && rnd() < CROWD.cardShare ? statCmd(v) : "lol";
        q.push(t, () => line(v, text));
      }
    }
    // bot flushes
    for (let t = t0; t < tEnd + MIN; t += tw.opts.flushMs) q.push(t, () => void tw.flush());
    for (let t = t0; t < tEnd + MIN; t += yt.opts.flushMs) q.push(t, () => void yt.flush());
    // coverage sampling: present minutes with an idle (enlisted, not on a mission) dweller
    const presentMin = new Map<string, number>();
    const enlistedThisStream = new Set<string>();
    const firstDraft = new Map<string, number>();
    const waitFrom = new Map<string, number>();
    const newcomers = new Set<string>(), returning = new Set<string>();
    for (let t = t0; t < tEnd; t += MIN) q.push(t + 30_000, () => {
      for (const v of attendees) {
        const d = vault.dweller(v.user);
        if (!d) continue;
        enlistedThisStream.add(v.user);
        if (!newcomers.has(v.user) && !returning.has(v.user)) (d.enlistedAt >= t0 ? newcomers : returning).add(v.user);
        if (!waitFrom.has(v.user)) waitFrom.set(v.user, Math.max(d.enlistedAt, arrive.get(v.user)!));
        if (!d.onMission && vault.present(v.user, now) && !firstDraft.has(v.user)) presentMin.set(v.user, (presentMin.get(v.user) ?? 0) + 1);
      }
    });
    // missions
    const st: StreamStats = { stream: s + 1, attendees: attendees.length, enlisted: 0, missions: 0, aiOnly: 0, byTier: [0, 0, 0, 0, 0], seats: 0, viewerSeats: 0, drafted: 0, coverage: [], firstWaitMin: [], neverDrafted: [], deaths: 0, reEnlists: 0, presenceBlockedAvg: 0, bot: { tw: null as any, yt: null as any }, enlistBurstPeak: 0, newcomers: 0, newDrafted: 0, returning: 0, retDrafted: 0, longUndrafted: 0 };
    let blocked = 0;
    const draftOne = () => {
      if (now >= tEnd - 5 * MIN) return;
      const idleAbsent = vault.active().filter((d) => !d.onMission && !vault.present(d.user, now) && now < (leave.get(d.user) ?? -1)).length;
      blocked += idleAbsent;
      const size = Math.round(uni(rnd, o.squad[0] - 0.49, o.squad[1] + 0.49));
      const m = desk.draftNext(now, size);
      st.missions++;
      if (m.aiOnly) st.aiOnly++;
      st.byTier[m.tier - 1]++;
      missionsByTier[m.tier - 1]++;
      st.seats += m.squad.length;
      for (const seat of m.squad) {
        if (seat.dayLabor) continue;
        st.viewerSeats++;
        const d = vault.dwellerById(seat.dweller!)!;
        if (tierOf(d.vr, rules) !== m.tier) checks.tierMix++;
        if (!vault.present(d.user, now)) checks.notPresent++;
        if (d.onMission !== m.id) checks.doubleBooked++;
        if (!firstDraft.has(d.user)) { firstDraft.set(d.user, now); st.firstWaitMin.push((now - (waitFrom.get(d.user) ?? d.enlistedAt)) / MIN); }
      }
      q.push(now + uni(rnd, 3 * MIN, 5 * MIN), () => finish(m));
      q.push(now + uni(rnd, o.every[0] * MIN, o.every[1] * MIN), draftOne);
    };
    const finish = (m: Mission) => {
      const ti = m.tier - 1;
      const success = rnd() < OUTCOME.success[ti];
      const pDeath = OUTCOME.death[ti] * (success ? 1 : OUTCOME.failDeathMult);
      const end: MissionEnd = { mission_id: m.id, result: success ? "success" : "failed", caps: success ? OUTCOME.capsPerTier * m.tier : 0,
        squad: m.squad.map((x) => ({ user: x.user, alive: rnd() >= pDeath, dmg: Math.floor(uni(rnd, 0, 300)), obj_actions: Math.floor(uni(rnd, 0, 2.99)), kills: Math.floor(uni(rnd, 0, 4.99)) })) };
      // shadow ledger: what the rules say should happen, computed here, compared after
      const before = new Map<string, { vr: number; kind: string }>();
      for (const x of m.squad) if (!x.dayLabor) { const d = vault.dwellerById(x.dweller!)!; before.set(x.user, { vr: d.vr, kind: d.kind }); }
      let mvp: { user: string; score: number; kills: number; vr: number } | null = null;
      for (const x of end.squad) {
        const b = before.get(x.user);
        if (!x.alive || !b) continue;
        const c = { user: x.user, score: (x.dmg ?? 0) + rules.mvpObjWeight * (x.obj_actions ?? 0), kills: x.kills ?? 0, vr: b.vr };
        if (!mvp || c.score > mvp.score || (c.score === mvp.score && (c.kills > mvp.kills || (c.kills === mvp.kills && c.vr > mvp.vr)))) mvp = c;
      }
      const want = mvp && mvp.score > 0 ? mvp.user : null;
      const a = desk.applyEnd(end, now);
      checks.applied++;
      if (a.mvp !== want) checks.mvpMismatch++;
      for (const x of end.squad) {
        const b = before.get(x.user);
        if (!b) continue;
        const d = vault.dweller(x.user);
        if (x.alive) {
          const exp = b.vr + (success ? rules.award.success : rules.award.failed) + (want === x.user ? rules.award.mvp : 0);
          if (!d || d.vr !== exp) checks.vrMismatch++;
        } else if (b.kind === "candidate") {
          st.deaths++;
          if (d) checks.vrMismatch++; // should be gone
          const v = byUser.get(x.user)!;
          if (v && rnd() < CROWD.reEnlistShare) {
            const t = now + uni(rnd, 0.5 * MIN, 5 * MIN);
            if (t < leave.get(v.user)!) { st.reEnlists++; q.push(t, () => line(v, statCmd(v))); }
          }
        } else if (!d || d.vr !== b.vr) checks.vrMismatch++;
      }
    };
    q.push(t0 + 4 * MIN, draftOne);
    while (q.size) {
      const e = q.pop()!;
      now = e.t;
      e.f();
    }
    // a mission still out at the end of the stream finished inside the loop (results are queued)
    st.enlisted = enlistedThisStream.size;
    st.drafted = firstDraft.size;
    st.newcomers = newcomers.size;
    st.newDrafted = [...newcomers].filter((u) => firstDraft.has(u)).length;
    st.returning = returning.size;
    st.retDrafted = [...returning].filter((u) => firstDraft.has(u)).length;
    st.presenceBlockedAvg = st.missions ? blocked / st.missions : 0;
    const buckets: [string, number, number][] = [["<15", 0, 15], ["15-30", 15, 30], ["30-60", 30, 60], ["60-120", 60, 120], ["120+", 120, Infinity]];
    for (const [label, lo, hi] of buckets) {
      // minutes a viewer spent present and waiting before their first draft (or in total, if never drafted)
      const inB = [...enlistedThisStream].filter((u) => { const pm = presentMin.get(u) ?? 0; return pm >= lo && pm < hi; });
      st.coverage.push({ bucket: label, viewers: inB.length, drafted: inB.filter((u) => firstDraft.has(u)).length });
    }
    for (const u of enlistedThisStream) if (!firstDraft.has(u)) {
      const d = vault.dweller(u);
      const rel = (x: number | null | undefined) => (x === null || x === undefined ? null : Math.round((x - t0) / MIN));
      st.neverDrafted.push({ presentMin: presentMin.get(u) ?? 0, tier: d ? d.tier : 0, type: byUser.get(u)?.type ?? "?", user: u, arriveMin: rel(arrive.get(u))!, sessionMin: rel(vault.sessionStart(u)), waitStartMin: d ? rel(vault.waitStart(d)) : null, enlistedMin: d ? rel(d.enlistedAt) : null });
      if ((presentMin.get(u) ?? 0) >= 60) st.longUndrafted++;
    }
    // enlist burst: most enlists in any 60 s (from the ledger's 'enlisted' rows this stream)
    const ens = (vault.db.prepare("SELECT at FROM ledger WHERE reason = 'enlisted' AND at >= ? AND at < ? ORDER BY at").all(t0, tEnd) as any[]).map((r) => r.at as number);
    let j = 0;
    for (let i = 0; i < ens.length; i++) { while (ens[i] - ens[j] > MIN) j++; st.enlistBurstPeak = Math.max(st.enlistBurstPeak, i - j + 1); }
    const bot = (k: "tw" | "yt", ob: Outbox): BotStats => {
      const xs = sent[k].slice(sentFrom[k]);
      let mx = 0, a = 0;
      for (let b = 0; b < xs.length; b++) { while (xs[b].at - xs[a].at >= 30_000) a++; mx = Math.max(mx, b - a + 1); }
      return { messages: xs.length, maxPer30: mx, longest: xs.reduce((m, x) => Math.max(m, x.len), 0), overflow: 0, stale: ob.dropped - dropped0[k], pieces: pieces[k] };
    };
    st.bot = { tw: bot("tw", tw), yt: bot("yt", yt) };
    streams.push(st);
  }
  const act = vault.active();
  const tiers = [0, 0, 0, 0, 0];
  for (const d of act) tiers[d.tier - 1]++;
  const res: RunResult = { opts: o, streams, checks, end: { tiers, topVr: act.reduce((m, d) => Math.max(m, d.vr), 0), dwellers: act.length, caps: vault.caps(), missionsByTier } };
  vault.close();
  return res;
}

// ---- report -----------------------------------------------------------------------------------------
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const spread = (xs: number[], d = 0) => { const lo = Math.min(...xs), hi = Math.max(...xs), mean = xs.reduce((a, b) => a + b, 0) / xs.length; return `${mean.toFixed(d)} (${lo.toFixed(d)}-${hi.toFixed(d)})`; };

function report(runs: RunResult[]) {
  const o = runs[0].opts;
  const out: string[] = [];
  const one = o.streams === 1;
  out.push(`T-02 SIMULATION  ${o.viewers} viewers${one ? "" : ` per stream (pool ${o.pool})`}, ${o.hours} h${one ? "" : ` x ${o.streams} streams`}, ${runs.length} seeds (${runs.map((r) => r.opts.seed).join(",")})`);
  out.push(`rules: VR +${RULES.award.success} success / +${RULES.award.failed} failed / +${RULES.award.mvp} MVP; tiers every ${o.tierStep}; present = chatted in ${RULES.presenceMs / MIN} min; tier needs ${o.minViewers}+ viewers; max-skip ${o.maxSkip || "off"}; fresh-first ${o.freshMin ? o.freshMin + " min" : "off"}; session wait ${o.sessionGapMin ? "gap " + o.sessionGapMin + " min" : "off"}; squad ${o.squad.join("-")}; a mission every ${o.every.join("-")} min`);
  const all = runs.flatMap((r) => r.streams);
  const S = (f: (s: StreamStats) => number, d = 0) => spread(all.map(f), d);
  out.push("");
  out.push("PASS CONDITIONS (all seeds, all streams)");
  const c = runs.reduce((a, r) => ({ tierMix: a.tierMix + r.checks.tierMix, notPresent: a.notPresent + r.checks.notPresent, doubleBooked: a.doubleBooked + r.checks.doubleBooked, vrMismatch: a.vrMismatch + r.checks.vrMismatch, mvpMismatch: a.mvpMismatch + r.checks.mvpMismatch, applied: a.applied + r.checks.applied }), { tierMix: 0, notPresent: 0, doubleBooked: 0, vrMismatch: 0, mvpMismatch: 0, applied: 0 });
  const twMax = Math.max(...all.map((s) => s.bot.tw.maxPer30)), ytMax = Math.max(...all.map((s) => s.bot.yt.maxPer30));
  const twLong = Math.max(...all.map((s) => s.bot.tw.longest)), ytLong = Math.max(...all.map((s) => s.bot.yt.longest));
  out.push(`  tiers never mixed .............. ${c.tierMix === 0 ? "PASS" : "FAIL"}  (${c.tierMix} mixed seats)`);
  out.push(`  only present viewers drafted ... ${c.notPresent === 0 && c.doubleBooked === 0 ? "PASS" : "FAIL"}  (${c.notPresent} absent, ${c.doubleBooked} double-booked)`);
  out.push(`  VR moves as specified .......... ${c.vrMismatch === 0 && c.mvpMismatch === 0 ? "PASS" : "FAIL"}  (${c.applied} results checked against a shadow ledger: ${c.vrMismatch} VR, ${c.mvpMismatch} MVP mismatches)`);
  out.push(`  bot under its cap .............. ${twMax <= 8 && ytMax <= 2 && twLong <= 500 && ytLong <= 200 ? "PASS" : "FAIL"}  (Twitch max ${twMax}/30 s, cap 8, Twitch limit 20; YouTube max ${ytMax}/30 s, cap 2; longest ${twLong} / ${ytLong} chars)`);
  // Host, 2026-11-22: replaces "every present viewer drafted" (impossible: late arrivals, fixed seats).
  const cov = all.map((s) => (s.enlisted ? s.drafted / s.enlisted : 1));
  const left = all.flatMap((s) => s.neverDrafted).filter((x) => x.presentMin >= LEFT_OUT_MIN);
  const worst = Math.max(0, ...all.flatMap((s) => s.neverDrafted).map((x) => x.presentMin));
  out.push(`  nobody present ${LEFT_OUT_MIN}+ min left out ${left.length === 0 ? "PASS" : "FAIL"}  (${left.length} viewer-streams over the line; longest present-and-waiting without a seat ${worst} min; ${spread(cov.map((x) => 100 * x), 0)}% of enlisted viewers drafted at least once)`);
  out.push("");
  out.push("PER STREAM  mean (min-max) over seeds" + (one ? "" : " and streams"));
  out.push(`  attendees ${S((s) => s.attendees)} · enlisted ${S((s) => s.enlisted)} · enlist peak ${S((s) => s.enlistBurstPeak)} in 60 s`);
  out.push(`  missions ${S((s) => s.missions)} · AI-only ${S((s) => s.aiOnly)} · seats ${S((s) => s.seats)} · viewer seats ${S((s) => s.viewerSeats)} (${S((s) => (100 * s.viewerSeats) / Math.max(1, s.seats))}% of seats)`);
  out.push(`  missions by tier: ${[0, 1, 2, 3, 4].map((i) => `T${i + 1} ${S((s) => s.byTier[i], 1)}`).join(" · ")}`);
  out.push(`  drafted at least once ${S((s) => s.drafted)} of ${S((s) => s.enlisted)} enlisted · deaths ${S((s) => s.deaths, 1)} · re-enlists ${S((s) => s.reEnlists, 1)}`);
  const sumN = (f: (s: StreamStats) => number) => all.reduce((a, s) => a + f(s), 0);
  const share = (d: number, n: number) => (n ? `${((100 * d) / n).toFixed(0)}%` : "-");
  out.push(`  newcomers (enlisted this stream) drafted ${share(sumN((s) => s.newDrafted), sumN((s) => s.newcomers))} of ${S((s) => s.newcomers)}; returning dwellers drafted ${share(sumN((s) => s.retDrafted), sumN((s) => s.returning))} of ${S((s) => s.returning)}`);
  if (!one) {
    const later = all.filter((s) => s.stream > 1);
    const n = later.reduce((x, s) => x + s.newcomers, 0), d = later.reduce((x, s) => x + s.newDrafted, 0);
    const rn = later.reduce((x, s) => x + s.returning, 0), rd = later.reduce((x, s) => x + s.retDrafted, 0);
    out.push(`  streams 2+ only: newcomers drafted ${share(d, n)} of ${n} · returning drafted ${share(rd, rn)} of ${rn} · 60+ min without a seat ${later.reduce((x, s) => x + s.longUndrafted, 0)} in ${later.length} viewer-streams`);
  }
  out.push(`  present and waiting 60+ min without a seat: ${S((s) => s.longUndrafted, 1)} per stream`);
  const waits = all.flatMap((s) => s.firstWaitMin);
  out.push(`  wait to first draft (min): median ${f1(pct(waits, 0.5))} · p90 ${f1(pct(waits, 0.9))} · max ${f1(Math.max(...waits))}`);
  out.push(`  idle dwellers skipped as not present, per draft: ${S((s) => s.presenceBlockedAvg, 1)}`);
  out.push(`  minutes present and waiting before the first draft (never drafted: in total), drafted / viewers:`);
  for (let b = 0; b < all[0].coverage.length; b++) {
    const v = all.reduce((a, s) => a + s.coverage[b].viewers, 0), d = all.reduce((a, s) => a + s.coverage[b].drafted, 0);
    out.push(`    ${all[0].coverage[b].bucket.padEnd(7)} min: ${d}/${v}${v ? ` (${((100 * d) / v).toFixed(0)}%)` : ""}`);
  }
  const nd = all.flatMap((s) => s.neverDrafted);
  if (nd.length) {
    const byType: Record<string, number> = {};
    for (const x of nd) byType[x.type] = (byType[x.type] ?? 0) + 1;
    out.push(`  never drafted: ${nd.length} viewer-streams; present-and-waiting median ${f1(pct(nd.map((x) => x.presentMin), 0.5))} min, max ${Math.max(...nd.map((x) => x.presentMin))} min; by chat type ${Object.entries(byType).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  }
  out.push(`  bot Twitch: ${S((s) => s.bot.tw.messages)} messages for ${S((s) => s.bot.tw.pieces)} pieces (${S((s) => s.bot.tw.stale)} went stale, older than 20 s); YouTube: ${S((s) => s.bot.yt.messages)} messages for ${S((s) => s.bot.yt.pieces)} pieces (${S((s) => s.bot.yt.stale)} stale)`);
  if (!one) {
    out.push("");
    out.push("CAMPAIGN END  mean (min-max) over seeds");
    out.push(`  dwellers by tier: ${[0, 1, 2, 3, 4].map((i) => `T${i + 1} ${spread(runs.map((r) => r.end.tiers[i]), 0)}`).join(" · ")}`);
    out.push(`  missions by tier over the campaign: ${[0, 1, 2, 3, 4].map((i) => `T${i + 1} ${spread(runs.map((r) => r.end.missionsByTier[i]), 0)}`).join(" · ")}`);
    out.push(`  top VR ${spread(runs.map((r) => r.end.topVr), 0)} · caps ${spread(runs.map((r) => r.end.caps), 0)}`);
    out.push(`  per stream (seed ${runs[0].opts.seed}): ` + runs[0].streams.map((s) => `#${s.stream} ${s.missions}m T${s.byTier.map((n, i) => (n ? `${i + 1}:${n}` : "")).filter(Boolean).join("/")} cov ${s.enlisted ? Math.round((100 * s.drafted) / s.enlisted) : 100}%`).join(" | "));
  }
  out.push("");
  out.push("ASSUMPTIONS (crowd and outcomes; the show code has none of these)");
  out.push(`  arrivals: ${CROWD.earlyShare * 100}% in the first 5 min, the rest spread over the stream; ${CROWD.wholeStreamShare * 100}% stay to the end, the rest ~${CROWD.meanStayMin} min (exponential)`);
  out.push(`  chat: ${CROWD.types.map((t) => `${t.key} ${t.share * 100}% (1 line / ${Math.round(1 / t.perMin)} min)`).join(", ")}; ${CROWD.enlistShare * 100}% enlist within ${CROWD.enlistDelayMin[1]} min of arriving; ${CROWD.youtubeShare * 100}% on YouTube`);
  out.push(`  outcomes: success ${OUTCOME.success.map((x) => Math.round(x * 100) + "%").join("/")} by tier; candidate death ${OUTCOME.death.map((x) => Math.round(x * 100) + "%").join("/")} per seat (x${OUTCOME.failDeathMult} on failure); ${CROWD.reEnlistShare * 100}% of the dead re-enlist`);
  return out.join("\n");
}

// ---- main -------------------------------------------------------------------------------------------
const isMain = process.argv[1] && /sim\.ts$/.test(process.argv[1]);
if (isMain) {
  const viewers = Number(opt("viewers", "200"));
  const streams = Number(opt("streams", "1"));
  const base: Omit<SimOpts, "seed"> = {
    viewers, hours: Number(opt("hours", "3")), streams, pool: Number(opt("pool", String(Math.round(viewers * 1.75)))),
    maxSkip: Number(opt("max-skip", String(RULES.maxSkip))), freshMin: Number(opt("fresh-first", String(RULES.freshFirstMs / MIN))), sessionGapMin: Number(opt("session-gap", String(RULES.sessionGapMs / MIN))), tierStep: Number(opt("tier-step", String(RULES.tierStep))), minViewers: Number(opt("min-viewers", "2")), squad: range(opt("squad", "6-8")), every: range(opt("every", "8-10")),
  };
  const seeds = Number(opt("seeds", "5"));
  const seed0 = Number(opt("seed", "1"));
  const runs = Array.from({ length: seeds }, (_, i) => run({ ...base, seed: seed0 + i }));
  if (has("json")) console.log(JSON.stringify(runs, null, 1));
  else if (!has("quiet")) console.log(report(runs));
  const bad = runs.some((r) => r.checks.tierMix || r.checks.notPresent || r.checks.doubleBooked || r.checks.vrMismatch || r.checks.mvpMismatch)
    || runs.some((r) => r.streams.some((s) => s.bot.tw.maxPer30 > 8 || s.bot.yt.maxPer30 > 2));
  if (has("quiet")) console.log(bad ? "sim: a rule check FAILED (run without --quiet)" : "sim: rule checks pass");
  process.exitCode = bad ? 1 : 0;
}
