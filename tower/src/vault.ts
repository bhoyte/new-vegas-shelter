// The Vault: enlisting, Vault Rep, tiers, packages, candidates vs citizens, presence, the draft and
// mission results (wiki/vault-rep.md, host design 2026-11-22). Tower's database is the source of
// truth (ADR-003): every change goes through here, in SQLite via node:sqlite (no dependencies).
//
// No I/O besides the database, and every call takes `now` (ms) so the simulation (sim.ts) can run
// three hours in a second on the same code the show runs. Every number is in RULES: starting
// values, not law; tune them with sim.ts, then real shows.

import { DatabaseSync } from "node:sqlite";
import { STATS, type Stat } from "./chat.ts";

// ---- rules ------------------------------------------------------------------------------------
export interface Rules {
  startVr: number; // new dweller
  tierStep: number; // VR per tier
  tiers: number; // T1..Tn, the top tier is open-ended
  award: { success: number; failed: number; mvp: number };
  presenceMs: number; // chatted within this long = present (draftable)
  minViewers: number; // a tier needs this many present waiting viewers to run; otherwise the mission stars AI
  chosen: [number, number]; // the enlisted stat rolls in this range
  other: [number, number]; // the other six roll in this range
  respecBudget: number; // citizens re-allocate SPECIAL with this many points between campaigns
  statMax: number;
  mvpObjWeight: number; // MVP score = damage + this x objective actions (formula is open: wiki/vault-rep.md)
  // Starvation guard (host, 2026-11-22: on, 5): a tier with enough present viewers that has not run
  // in the last maxSkip viewer missions runs next (the one idle longest first). Without it a small
  // top tier never runs (T-02 simulation). 0 = off (pure "most present waiting viewers"). (A wall-clock "aging" lever
  // was measured and rejected 2026-11-22: across streams every returning viewer has waited days.)
  maxSkip: number;
  // Fresh-first (host, 2026-11-22: on, 4 h): dwellers with no mission in this long (or none at all)
  // are drafted before anyone who played more recently ("hasn't played this stream goes first").
  // At 200 viewers it takes coverage from 50% to 78% (T-02). 0 = off (pure longest wait).
  freshFirstMs: number;
  // Session wait (host, 2026-11-22: on, 2 h): a viewer's wait counts from the later of their last
  // mission and the start of their current chat session (first line after this long without one).
  // Stops a regular who last played days ago from going ahead of today's newcomers: at 200 viewers,
  // newcomers drafted 44% -> 78% (T-02, finding 7). 0 = off.
  sessionGapMs: number;
}
export const RULES: Rules = {
  startVr: 1000,
  tierStep: 250,
  tiers: 5,
  award: { success: 60, failed: 20, mvp: 20 },
  presenceMs: 15 * 60_000,
  minViewers: 2,
  chosen: [8, 10],
  other: [2, 7],
  respecBudget: 40,
  statMax: 10,
  mvpObjWeight: 100,
  maxSkip: 5,
  freshFirstMs: 4 * 60 * 60_000,
  sessionGapMs: 2 * 60 * 60_000,
};

export const JOBS: Record<Stat, string> = { S: "Power", P: "Water", E: "Security", C: "Radio", I: "Medical", A: "Food", L: "Salvage" };

/** Gear the Vault trusts each tier with. Display labels only: the stage resolves real items from the census (S-05). */
export const PACKAGES: { tier: number; name: string; gear: string }[] = [
  { tier: 1, name: "Volunteer", gear: "pistol, jumpsuit, 1 stimpak" },
  { tier: 2, name: "Scavenger", gear: "varmint rifle, leather armour, 2 stimpaks" },
  { tier: 3, name: "Guard", gear: "service rifle, security armour, 3 stimpaks" },
  { tier: 4, name: "Regulator", gear: "carbine or shotgun, metal armour, grenade" },
  { tier: 5, name: "Ranger", gear: "combat armour, best weapons" },
];

export function tierOf(vr: number, r: Rules = RULES): number {
  return Math.max(1, Math.min(r.tiers, 1 + Math.floor((vr - r.startVr) / r.tierStep)));
}
export const packageFor = (tier: number) => PACKAGES[Math.max(0, Math.min(PACKAGES.length - 1, tier - 1))];

// ---- types ------------------------------------------------------------------------------------
export type Special = Record<Stat, number>;
export type Kind = "candidate" | "citizen";
export interface Dweller {
  id: number;
  user: string; // tw:<id> | yt:<channelId> (Tower's opaque id, stage-protocol.md)
  handle: string; // "@Name" as chat sees it
  name: string; // nameplate: ASCII, max 24
  kind: Kind;
  status: "active" | "dead" | "retired";
  stat: Stat;
  job: string;
  special: Special;
  vr: number;
  tier: number;
  campaign: number;
  enlistedAt: number;
  lastMissionAt: number | null;
  missions: number;
  onMission: string | null;
  bobbleheads: number;
  respecOpen: boolean;
}
export interface Seat {
  user: string; // labor:<n> for day labor
  name: string;
  dweller: number | null;
  special: Special | null;
  package: string;
  dayLabor: boolean;
}
export interface Mission {
  id: string;
  tier: number;
  template: string | null;
  size: number;
  squad: Seat[];
  aiOnly: boolean; // no tier had enough present viewers
  status: "drafted" | "ended" | "aborted";
  draftedAt: number;
}
/** The stage's mission.end (stage-protocol.md), as Tower applies it. */
export interface MissionEnd {
  mission_id: string;
  result: "success" | "failed" | "wiped";
  squad: { user: string; kills?: number; dmg?: number; obj_actions?: number; alive: boolean }[];
  caps?: number;
  bobbleheads?: { user: string; stat: Stat }[];
}
export interface Change {
  user: string;
  handle: string;
  kind: Kind;
  before: number;
  after: number;
  delta: number;
  reasons: string[];
  outcome: "survived" | "killed" | "recovered" | "missing";
  tierUp?: number;
}
export interface Applied {
  mission: string;
  result: MissionEnd["result"];
  tier: number;
  mvp: string | null;
  changes: Change[];
  caps: number;
  bobbleheads: { user: string; stat: Stat; value: number }[];
  duplicate?: boolean;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campaigns (id INTEGER PRIMARY KEY, started_at INTEGER NOT NULL, ended_at INTEGER);
CREATE TABLE IF NOT EXISTS viewers (user TEXT PRIMARY KEY, handle TEXT NOT NULL, member INTEGER NOT NULL DEFAULT 0, last_chat INTEGER, session_start INTEGER);
CREATE TABLE IF NOT EXISTS dwellers (
  id INTEGER PRIMARY KEY, user TEXT NOT NULL, handle TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL, stat TEXT NOT NULL,
  s INTEGER, p INTEGER, e INTEGER, c INTEGER, i INTEGER, a INTEGER, l INTEGER,
  vr INTEGER NOT NULL, campaign INTEGER NOT NULL, enlisted_at INTEGER NOT NULL, last_mission_at INTEGER,
  missions INTEGER NOT NULL DEFAULT 0, on_mission TEXT, bobbleheads INTEGER NOT NULL DEFAULT 0,
  respec_open INTEGER NOT NULL DEFAULT 0, ended_at INTEGER, end_reason TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS dwellers_one_active ON dwellers(user) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, dweller INTEGER NOT NULL, mission TEXT, delta INTEGER NOT NULL,
  reason TEXT NOT NULL, vr_after INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY, tier INTEGER NOT NULL, template TEXT, size INTEGER NOT NULL, squad TEXT NOT NULL,
  ai_only INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, drafted_at INTEGER NOT NULL, ended_at INTEGER,
  result TEXT, mvp TEXT, caps INTEGER);
`;

const COLS: Record<Stat, string> = { S: "s", P: "p", E: "e", C: "c", I: "i", A: "a", L: "l" };
const roll = (lo: number, hi: number, rnd: () => number) => lo + Math.floor(rnd() * (hi - lo + 1));
export const nameplate = (handle: string) => (handle.replace(/^@/, "").replace(/[^\x20-\x7e]/g, "").trim() || "Dweller").slice(0, 24);
export const specialText = (sp: Special) => STATS.map((k) => k + sp[k]).join(" ");

export function rollSpecial(stat: Stat, rnd: () => number, r: Rules = RULES): Special {
  const sp = {} as Special;
  for (const k of STATS) sp[k] = k === stat ? roll(r.chosen[0], r.chosen[1], rnd) : roll(r.other[0], r.other[1], rnd);
  return sp;
}

// ---- the Vault ----------------------------------------------------------------------------------
export class Vault {
  readonly db: DatabaseSync;
  readonly rules: Rules;
  private presence = new Map<string, number>(); // user -> last chat (ms); authoritative while running
  private presenceSaved = new Map<string, number>();
  private session = new Map<string, number>(); // user -> first chat of the current session (ms)
  private laborSeq = 0;

  /** file: a path, or ":memory:" for tests and the simulation. */
  constructor(file: string, rules: Rules = RULES, now = Date.now()) {
    this.rules = rules;
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    this.db.exec(SCHEMA);
    if (!this.db.prepare("SELECT id FROM campaigns WHERE ended_at IS NULL").get()) {
      this.db.prepare("INSERT INTO campaigns (started_at) VALUES (?)").run(now);
    }
    // databases from before session_start existed
    if (!(this.db.prepare("SELECT 1 FROM pragma_table_info('viewers') WHERE name = 'session_start'").get())) this.db.exec("ALTER TABLE viewers ADD COLUMN session_start INTEGER");
    for (const row of this.db.prepare("SELECT user, last_chat, session_start FROM viewers WHERE last_chat IS NOT NULL").all() as any[]) {
      this.presence.set(row.user, row.last_chat);
      this.presenceSaved.set(row.user, row.last_chat);
      if (row.session_start !== null) this.session.set(row.user, row.session_start);
    }
    // A mission drafted before a restart never reported back: nobody's turn is used up.
    for (const m of this.db.prepare("SELECT id FROM missions WHERE status = 'drafted'").all() as any[]) this.abort(m.id, now);
  }
  close() {
    this.db.close();
  }

  private tx<T>(f: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = f();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
  private meta(key: string, d: string): string {
    return ((this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as any)?.value as string) ?? d;
  }
  private setMeta(key: string, value: string) {
    this.db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
  campaign(): number {
    return (this.db.prepare("SELECT id FROM campaigns WHERE ended_at IS NULL").get() as any).id;
  }
  caps(): number {
    return Number(this.meta("caps", "0"));
  }

  private row(r: any): Dweller {
    const special = {} as Special;
    for (const k of STATS) special[k] = r[COLS[k]];
    return {
      id: r.id, user: r.user, handle: r.handle, name: r.name, kind: r.kind, status: r.status, stat: r.stat, job: JOBS[r.stat as Stat],
      special, vr: r.vr, tier: tierOf(r.vr, this.rules), campaign: r.campaign, enlistedAt: r.enlisted_at,
      lastMissionAt: r.last_mission_at ?? null, missions: r.missions, onMission: r.on_mission ?? null,
      bobbleheads: r.bobbleheads, respecOpen: !!r.respec_open,
    };
  }
  dweller(user: string): Dweller | null {
    const r = this.db.prepare("SELECT * FROM dwellers WHERE user = ? AND status = 'active'").get(user);
    return r ? this.row(r) : null;
  }
  dwellerById(id: number): Dweller | null {
    const r = this.db.prepare("SELECT * FROM dwellers WHERE id = ?").get(id);
    return r ? this.row(r) : null;
  }
  active(): Dweller[] {
    return (this.db.prepare("SELECT * FROM dwellers WHERE status = 'active'").all() as any[]).map((r) => this.row(r));
  }
  /** Is this handle already on another viewer's active dweller (case-insensitive)? */
  handleTaken(handle: string, user: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM dwellers WHERE status = 'active' AND lower(handle) = lower(?) AND user <> ?").get(handle, user);
  }
  isMember(user: string): boolean {
    return !!(this.db.prepare("SELECT member FROM viewers WHERE user = ?").get(user) as any)?.member;
  }

  // ---- presence ----
  /** Every chat line (command or not). Saved to the database at most once a minute per viewer. */
  noteChat(user: string, handle: string, now: number) {
    const last = this.presence.get(user);
    const gap = this.rules.sessionGapMs > 0 ? this.rules.sessionGapMs : 2 * 3_600_000;
    const newSession = last === undefined || now - last >= gap;
    if (newSession) this.session.set(user, now);
    this.presence.set(user, now);
    const saved = this.presenceSaved.get(user);
    if (newSession || saved === undefined || now - saved >= 60_000) {
      this.presenceSaved.set(user, now);
      this.db.prepare("INSERT INTO viewers (user, handle, last_chat, session_start) VALUES (?, ?, ?, ?) ON CONFLICT(user) DO UPDATE SET handle = excluded.handle, last_chat = excluded.last_chat, session_start = excluded.session_start")
        .run(user, handle, now, this.session.get(user) ?? now);
    }
  }
  /** First chat of the viewer's current session (a gap of sessionGapMs, default 2 h, starts a new one). */
  sessionStart(user: string): number | null {
    return this.session.get(user) ?? null;
  }
  /** When this dweller's wait started: last mission (or enlisting); with sessionGapMs on, never before this session began. */
  waitStart(d: Dweller): number {
    const since = d.lastMissionAt ?? d.enlistedAt;
    return this.rules.sessionGapMs > 0 ? Math.max(since, this.session.get(d.user) ?? since) : since;
  }
  lastChat(user: string): number | null {
    return this.presence.get(user) ?? null;
  }
  present(user: string, now: number): boolean {
    const t = this.presence.get(user);
    return t !== undefined && now - t <= this.rules.presenceMs;
  }

  // ---- enlisting ----
  /** !<stat>: a new dweller, or the card of the one you have (wiki/vault-rep.md section 1). */
  enlist(user: string, handle: string, stat: Stat, now: number, rnd: () => number = Math.random): { kind: "new" | "card"; dweller: Dweller } {
    this.noteChat(user, handle, now);
    const cur = this.dweller(user);
    if (cur) return { kind: "card", dweller: cur };
    const sp = rollSpecial(stat, rnd, this.rules);
    const kind: Kind = this.isMember(user) ? "citizen" : "candidate";
    const id = this.tx(() => {
      const r = this.db.prepare(`INSERT INTO dwellers (user, handle, name, kind, status, stat, s, p, e, c, i, a, l, vr, campaign, enlisted_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        user, handle, nameplate(handle), kind, stat, sp.S, sp.P, sp.E, sp.C, sp.I, sp.A, sp.L, this.rules.startVr, this.campaign(), now);
      const did = Number(r.lastInsertRowid);
      this.db.prepare("INSERT INTO ledger (dweller, mission, delta, reason, vr_after, at) VALUES (?, NULL, ?, 'enlisted', ?, ?)").run(did, this.rules.startVr, this.rules.startVr, now);
      return did;
    });
    return { kind: "new", dweller: this.dwellerById(id)! };
  }

  /** "@name: Vault Candidate, Power. S9 P4 E6 C3 I5 A7 L2. VR 1000." */
  card(d: Dweller): string {
    const extra = d.onMission ? " On a mission." : d.tier > 1 ? ` T${d.tier} ${packageFor(d.tier).name}.` : "";
    return `${d.handle}: Vault ${d.kind === "citizen" ? "Citizen" : "Candidate"}, ${d.job}. ${specialText(d.special)}. VR ${d.vr}.${extra}`;
  }

  // ---- membership and campaigns ----
  /** Member status from Twitch subs / YouTube memberships (S-09). A candidate who joins becomes a citizen now. */
  setMember(user: string, on: boolean, handle = user) {
    this.db.prepare("INSERT INTO viewers (user, handle, member) VALUES (?, ?, ?) ON CONFLICT(user) DO UPDATE SET member = excluded.member").run(user, handle, on ? 1 : 0);
    if (on) this.db.prepare("UPDATE dwellers SET kind = 'citizen' WHERE user = ? AND status = 'active'").run(user);
  }

  /**
   * End the campaign: candidates (and citizens whose membership lapsed: an open question, see
   * wiki/vault-rep.md) are retired with their VR; citizens keep VR, get a fresh SPECIAL roll on
   * their job stat and may re-allocate it once (respec) before their next mission.
   */
  rollover(now: number, rnd: () => number = Math.random): { retired: number; kept: number; campaign: number } {
    return this.tx(() => {
      const old = this.campaign();
      this.db.prepare("UPDATE campaigns SET ended_at = ? WHERE id = ?").run(now, old);
      const id = Number(this.db.prepare("INSERT INTO campaigns (started_at) VALUES (?)").run(now).lastInsertRowid);
      let retired = 0, kept = 0;
      for (const d of this.active()) {
        if (d.kind === "citizen" && this.isMember(d.user)) {
          const sp = rollSpecial(d.stat, rnd, this.rules);
          this.db.prepare("UPDATE dwellers SET s=?, p=?, e=?, c=?, i=?, a=?, l=?, campaign = ?, respec_open = 1, on_mission = NULL WHERE id = ?")
            .run(sp.S, sp.P, sp.E, sp.C, sp.I, sp.A, sp.L, id, d.id);
          kept++;
        } else {
          this.db.prepare("UPDATE dwellers SET status = 'retired', ended_at = ?, end_reason = 'campaign end', on_mission = NULL WHERE id = ?").run(now, d.id);
          retired++;
        }
      }
      this.db.prepare("UPDATE missions SET status = 'aborted', ended_at = ? WHERE status = 'drafted'").run(now);
      return { retired, kept, campaign: id };
    });
  }

  /** A citizen re-allocates SPECIAL: every stat 1..statMax, exactly respecBudget points, once per campaign. */
  respec(user: string, sp: Special): Dweller {
    const d = this.dweller(user);
    if (!d || d.kind !== "citizen") throw new Error("only citizens re-allocate SPECIAL");
    if (!d.respecOpen) throw new Error("SPECIAL can be re-allocated once, between campaigns, before the first mission");
    let sum = 0;
    for (const k of STATS) {
      const v = sp[k];
      if (!Number.isInteger(v) || v < 1 || v > this.rules.statMax) throw new Error(`${k} must be 1..${this.rules.statMax}`);
      sum += v;
    }
    if (sum !== this.rules.respecBudget) throw new Error(`SPECIAL must add up to ${this.rules.respecBudget} (got ${sum})`);
    this.db.prepare("UPDATE dwellers SET s=?, p=?, e=?, c=?, i=?, a=?, l=?, respec_open = 0 WHERE id = ?").run(sp.S, sp.P, sp.E, sp.C, sp.I, sp.A, sp.L, d.id);
    return this.dweller(user)!;
  }

  // ---- the draft ----
  /** Present, active, not on a mission; longest wait first (since the last mission, or since enlisting). */
  waiting(now: number): Dweller[] {
    const since = (d: Dweller) => this.waitStart(d);
    const ff = this.rules.freshFirstMs;
    const fresh = (d: Dweller) => (ff > 0 && (d.lastMissionAt === null || now - d.lastMissionAt >= ff) ? 0 : 1);
    return this.active()
      .filter((d) => !d.onMission && this.present(d.user, now))
      .sort((a, b) => fresh(a) - fresh(b) || since(a) - since(b) || a.id - b.id);
  }
  waitingByTier(now: number): Map<number, Dweller[]> {
    const m = new Map<number, Dweller[]>();
    for (const d of this.waiting(now)) {
      const g = m.get(d.tier) ?? [];
      g.push(d);
      m.set(d.tier, g);
    }
    return m;
  }

  /**
   * Which tier runs next: the tier with the most present waiting viewers, if it has at least
   * minViewers; ties go to the tier whose front viewer has waited longest. With maxSkip on, a
   * qualifying tier that has sat out the last maxSkip viewer missions goes first.
   * No tier qualifies: an AI-only mission at T1.
   */
  pickTier(now: number): { tier: number; aiOnly: boolean; why: string } {
    const by = this.waitingByTier(now);
    const since = (d: Dweller) => this.waitStart(d);
    const ok = [...by.entries()].filter(([, ds]) => ds.length >= this.rules.minViewers);
    if (!ok.length) return { tier: 1, aiOnly: true, why: `no tier has ${this.rules.minViewers}+ present viewers` };
    if (this.rules.maxSkip > 0) {
      const recent = (this.db.prepare("SELECT tier FROM missions WHERE ai_only = 0 AND status <> 'aborted' ORDER BY drafted_at DESC, id DESC LIMIT ?").all(this.rules.maxSkip) as any[]).map((r) => r.tier as number);
      if (recent.length >= this.rules.maxSkip) {
        const idle = ok.filter(([t]) => !recent.includes(t));
        if (idle.length) {
          const lastRun = (t: number) => ((this.db.prepare("SELECT MAX(drafted_at) AS at FROM missions WHERE ai_only = 0 AND tier = ?").get(t) as any)?.at as number | null) ?? -Infinity;
          idle.sort((a, b) => lastRun(a[0]) - lastRun(b[0]) || b[1].length - a[1].length);
          return { tier: idle[0][0], aiOnly: false, why: `T${idle[0][0]} sat out the last ${this.rules.maxSkip} missions` };
        }
      }
    }
    ok.sort((a, b) => b[1].length - a[1].length || since(a[1][0]) - since(b[1][0]));
    return { tier: ok[0][0], aiOnly: false, why: `T${ok[0][0]} has ${ok[0][1].length} waiting` };
  }

  /** Draft a squad: only that tier's present viewers, longest wait first; day labor fills the rest. */
  draft(opts: { now: number; size: number; tier?: number; template?: string | null }): Mission {
    const { now } = opts;
    const size = Math.max(1, Math.min(8, Math.round(opts.size)));
    const pick = opts.tier !== undefined ? { tier: opts.tier, aiOnly: false } : this.pickTier(now);
    const tier = Math.max(1, Math.min(this.rules.tiers, pick.tier));
    const pool = pick.aiOnly ? [] : (this.waitingByTier(now).get(tier) ?? []);
    const pkg = packageFor(tier).name;
    const squad: Seat[] = pool.slice(0, size).map((d) => ({ user: d.user, name: d.name, dweller: d.id, special: d.special, package: pkg, dayLabor: false }));
    while (squad.length < size) {
      const n = ++this.laborSeq;
      squad.push({ user: `labor:${n}`, name: `Day Labor ${n}`, dweller: null, special: null, package: pkg, dayLabor: true });
    }
    const seq = Number(this.meta("mission_seq", "0")) + 1;
    const id = `M${String(seq).padStart(5, "0")}`;
    const viewers = squad.filter((s) => !s.dayLabor).length;
    return this.tx(() => {
      this.setMeta("mission_seq", String(seq));
      this.db.prepare("INSERT INTO missions (id, tier, template, size, squad, ai_only, status, drafted_at) VALUES (?, ?, ?, ?, ?, ?, 'drafted', ?)")
        .run(id, tier, opts.template ?? null, size, JSON.stringify(squad), viewers ? 0 : 1, now);
      for (const s of squad) if (s.dweller !== null) this.db.prepare("UPDATE dwellers SET on_mission = ? WHERE id = ?").run(id, s.dweller);
      return { id, tier, template: opts.template ?? null, size, squad, aiOnly: viewers === 0, status: "drafted" as const, draftedAt: now };
    });
  }

  mission(id: string): (Mission & { result: string | null; mvp: string | null; caps: number | null; endedAt: number | null }) | null {
    const r = this.db.prepare("SELECT * FROM missions WHERE id = ?").get(id) as any;
    if (!r) return null;
    return { id: r.id, tier: r.tier, template: r.template, size: r.size, squad: JSON.parse(r.squad), aiOnly: !!r.ai_only, status: r.status, draftedAt: r.drafted_at, result: r.result ?? null, mvp: r.mvp ?? null, caps: r.caps ?? null, endedAt: r.ended_at ?? null };
  }
  missions(limit = 20) {
    return (this.db.prepare("SELECT id FROM missions ORDER BY drafted_at DESC, id DESC LIMIT ?").all(limit) as any[]).map((r) => this.mission(r.id)!);
  }

  /** The mission never ran (stage refused it, crash, host abort): release the squad, no VR change. */
  abort(id: string, now: number): boolean {
    const m = this.mission(id);
    if (!m || m.status !== "drafted") return false;
    this.tx(() => {
      this.db.prepare("UPDATE missions SET status = 'aborted', ended_at = ? WHERE id = ?").run(now, id);
      this.db.prepare("UPDATE dwellers SET on_mission = NULL WHERE on_mission = ?").run(id);
    });
    return true;
  }

  /** MVP in code: damage + weight x objective actions among surviving viewers; ties: kills, then VR. */
  mvp(end: MissionEnd): string | null {
    let best: { user: string; score: number; kills: number; vr: number } | null = null;
    for (const s of end.squad) {
      if (!s.alive || s.user.startsWith("labor:")) continue;
      const d = this.dweller(s.user);
      if (!d) continue;
      const c = { user: s.user, score: (s.dmg ?? 0) + this.rules.mvpObjWeight * (s.obj_actions ?? 0), kills: s.kills ?? 0, vr: d.vr };
      if (!best || c.score > best.score || (c.score === best.score && (c.kills > best.kills || (c.kills === best.kills && c.vr > best.vr)))) best = c;
    }
    return best && best.score > 0 ? best.user : null;
  }

  /**
   * Apply the stage's mission.end (wiki/vault-rep.md section 2). Idempotent: a second report for
   * the same mission changes nothing. Survived: +60 on success, +20 on failure, +20 more for the
   * MVP. Candidate killed: dweller and VR gone. Citizen downed: recovered, +0.
   */
  apply(end: MissionEnd, now: number): Applied {
    const m = this.mission(end.mission_id);
    if (!m) throw new Error(`no such mission: ${end.mission_id}`);
    if (m.status !== "drafted") return { mission: m.id, result: (m.result as MissionEnd["result"]) ?? end.result, tier: m.tier, mvp: m.mvp, changes: [], caps: 0, bobbleheads: [], duplicate: true };
    const R = this.rules;
    return this.tx(() => {
      const mvp = this.mvp(end);
      const changes: Change[] = [];
      const reported = new Map(end.squad.map((s) => [s.user, s]));
      for (const seat of m.squad) {
        if (seat.dweller === null) continue;
        const d = this.dwellerById(seat.dweller);
        if (!d || d.status !== "active" || d.onMission !== m.id) continue;
        const s = reported.get(seat.user);
        const ledger = (delta: number, reason: string, after: number) =>
          this.db.prepare("INSERT INTO ledger (dweller, mission, delta, reason, vr_after, at) VALUES (?, ?, ?, ?, ?, ?)").run(d.id, m.id, delta, reason, after, now);
        const c: Change = { user: d.user, handle: d.handle, kind: d.kind, before: d.vr, after: d.vr, delta: 0, reasons: [], outcome: "survived" };
        if (!s) {
          c.outcome = "missing"; // the stage did not report this seat: no change, turn not used up
          this.db.prepare("UPDATE dwellers SET on_mission = NULL WHERE id = ?").run(d.id);
          changes.push(c);
          continue;
        }
        if (s.alive) {
          const base = end.result === "success" ? R.award.success : R.award.failed;
          c.delta += base;
          c.reasons.push(end.result === "success" ? "objective completed" : "objective failed");
          ledger(base, c.reasons[0], d.vr + c.delta);
          if (mvp === d.user) {
            c.delta += R.award.mvp;
            c.reasons.push("MVP");
            ledger(R.award.mvp, "MVP", d.vr + c.delta);
          }
          c.after = d.vr + c.delta;
          if (tierOf(c.after, R) > d.tier) c.tierUp = tierOf(c.after, R);
          this.db.prepare("UPDATE dwellers SET vr = ?, missions = missions + 1, last_mission_at = ?, on_mission = NULL, respec_open = 0 WHERE id = ?").run(c.after, now, d.id);
        } else if (d.kind === "citizen") {
          c.outcome = "recovered";
          c.reasons.push("downed, recovered");
          ledger(0, "downed, recovered", d.vr);
          this.db.prepare("UPDATE dwellers SET missions = missions + 1, last_mission_at = ?, on_mission = NULL, respec_open = 0 WHERE id = ?").run(now, d.id);
        } else {
          c.outcome = "killed";
          c.after = 0;
          c.delta = -d.vr;
          c.reasons.push("killed: recovery not authorized");
          ledger(-d.vr, "killed", 0);
          this.db.prepare("UPDATE dwellers SET status = 'dead', vr = 0, missions = missions + 1, last_mission_at = ?, on_mission = NULL, ended_at = ?, end_reason = 'killed' WHERE id = ?").run(now, now, d.id);
        }
        changes.push(c);
      }
      const bobbleheads: Applied["bobbleheads"] = [];
      for (const b of end.bobbleheads ?? []) {
        const d = this.dweller(b.user);
        if (!d || d.kind !== "citizen" || !STATS.includes(b.stat)) continue; // citizen-only loot
        const v = Math.min(R.statMax, d.special[b.stat] + 1);
        this.db.prepare(`UPDATE dwellers SET ${COLS[b.stat]} = ?, bobbleheads = bobbleheads + 1 WHERE id = ?`).run(v, d.id);
        bobbleheads.push({ user: d.user, stat: b.stat, value: v });
      }
      const caps = Math.max(0, Math.round(end.caps ?? 0));
      this.setMeta("caps", String(this.caps() + caps));
      this.db.prepare("UPDATE missions SET status = 'ended', ended_at = ?, result = ?, mvp = ?, caps = ? WHERE id = ?").run(now, end.result, mvp, caps, m.id);
      return { mission: m.id, result: end.result, tier: m.tier, mvp, changes, caps, bobbleheads };
    });
  }

  ledger(user: string) {
    return this.db.prepare("SELECT l.* FROM ledger l JOIN dwellers d ON d.id = l.dweller WHERE d.user = ? ORDER BY l.id").all(user);
  }

  // ---- views ----
  summary(now: number) {
    const act = this.active();
    const byTier = Array.from({ length: this.rules.tiers }, (_, i) => ({ tier: i + 1, package: packageFor(i + 1).name, dwellers: 0, present: 0, waiting: 0 }));
    for (const d of act) {
      const t = byTier[d.tier - 1];
      t.dwellers++;
      if (this.present(d.user, now)) {
        t.present++;
        if (!d.onMission) t.waiting++;
      }
    }
    const jobs: Record<string, number> = {};
    for (const d of act) jobs[d.job] = (jobs[d.job] ?? 0) + 1;
    return { campaign: this.campaign(), caps: this.caps(), dwellers: act.length, byTier, jobs, next: this.pickTier(now) };
  }
}
