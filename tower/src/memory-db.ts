// Two-tier persistent character memory (Gap 5, ADR-006): SQLite (node:sqlite) keyed by durable character ID,
// paired with runtime FormID binding so characters keep their memories, scars, and relationships across save reloads
// and respawns (when FNV assigns a fresh FFxxxxxx ref). Short-term raw sensor logs stay in perception-log.ts.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { line as memLine, type LogEntry } from "./perception-log.ts";
import { getSign, personaLines, signFor } from "./persona.ts";
import { buildPersonaLine, rollBuild, type CharacterBuild } from "./builds.ts";

export interface CharacterRow {
  id: string;
  name: string;
  role: string | null;
  sign: string | null;
  bio: string | null;
  voice: string | null;
  mood: string | null;
  build: CharacterBuild | null;
  alive: boolean;
  deaths: number;
  scars: string[];
  updatedAt: number;
}
export interface EpisodeRow {
  id: number;
  charId: string;
  at: number;
  importance: number; // 1=minor, 2=notable, 3=major (deaths, betrayals, scars)
  kind: string;
  text: string;
  tags: string[];
}
export interface RelationRow {
  charId: string;
  otherId: string;
  otherName: string | null;
  affinity: number; // -100..+100
  note: string | null;
  updatedAt: number;
}

export class CharacterMemory {
  readonly db: DatabaseSync;
  /** Runtime FormID (uppercase hex) -> durable character ID (survives FFxxxxxx respawns when re-bound). */
  private refToChar = new Map<string, string>();

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT,
        sign TEXT,
        bio TEXT,
        voice TEXT,
        mood TEXT,
        build TEXT,
        alive INTEGER NOT NULL DEFAULT 1,
        deaths INTEGER NOT NULL DEFAULT 0,
        scars TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        char_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        importance INTEGER NOT NULL DEFAULT 2,
        kind TEXT NOT NULL DEFAULT 'episode',
        text TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX IF NOT EXISTS idx_memories_char_at ON memories(char_id, at DESC);
      CREATE TABLE IF NOT EXISTS relationships (
        char_id TEXT NOT NULL,
        other_id TEXT NOT NULL,
        other_name TEXT,
        affinity INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (char_id, other_id)
      );
    `);
    // Safe idempotent migration for existing character-memory.db files created before persona/mood/build columns.
    const cols = new Set((this.db.prepare("PRAGMA table_info(characters)").all() as any[]).map((c) => String(c.name)));
    for (const col of ["sign", "bio", "voice", "mood", "build"]) {
      if (!cols.has(col)) this.db.exec(`ALTER TABLE characters ADD COLUMN ${col} TEXT`);
    }
  }

  close() { this.db.close(); }

  /** Bind a live engine FormID (`FF001234` or `00104C78`) to a persistent character ID. */
  bind(ref: string, charId: string, name?: string, role?: string | null, now = Date.now()) {
    const r = ref.toUpperCase();
    this.refToChar.set(r, charId);
    const existing = this.getCharacter(charId);
    if (!existing) {
      const sign = signFor(charId).id;
      this.db.prepare("INSERT INTO characters (id, name, role, sign, bio, voice, mood, alive, deaths, scars, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, NULL, 1, 0, '[]', ?)")
        .run(charId, name || charId, role ?? null, sign, now);
    } else if (name && name !== existing.name) {
      this.db.prepare("UPDATE characters SET name = ?, updated_at = ? WHERE id = ?").run(name, now, charId);
    }
  }

  unbind(ref: string) { this.refToChar.delete(ref.toUpperCase()); }
  charOf(ref: string): string | null { return this.refToChar.get(ref.toUpperCase()) ?? null; }

  getCharacter(charId: string): CharacterRow | null {
    const r = this.db.prepare("SELECT * FROM characters WHERE id = ?").get(charId) as any;
    if (!r) return null;
    let build: CharacterBuild | null = null;
    if (r.build) {
      try { build = JSON.parse(r.build); } catch { build = null; }
    }
    return {
      id: r.id, name: r.name, role: r.role ?? null,
      sign: r.sign ?? null, bio: r.bio ?? null, voice: r.voice ?? null, mood: r.mood ?? null,
      build,
      alive: r.alive === 1, deaths: r.deaths, scars: JSON.parse(r.scars || "[]"), updatedAt: r.updated_at,
    };
  }

  /** Save an explicit rolled CharacterBuild (SPECIAL, traits, skills, perks) and sync the character's sign. */
  setBuild(charId: string, build: CharacterBuild, now = Date.now()): CharacterRow {
    const cur = this.getCharacter(charId);
    if (!cur) this.setPersona(charId, { sign: build.sign }, now);
    this.db.prepare("UPDATE characters SET sign = ?, build = ?, updated_at = ? WHERE id = ?")
      .run(build.sign, JSON.stringify(build), now, charId);
    return this.getCharacter(charId)!;
  }

  /** Return the character's persisted build, or roll and save one for their Wasteland Sign if missing/re-specified. */
  ensureBuild(
    charId: string,
    o: { sign?: string | null; aspect?: string | null; level?: number; forceReroll?: boolean } = {},
    now = Date.now(),
  ): CharacterBuild {
    const cur = this.getCharacter(charId);
    const wantSign = o.sign ? (getSign(o.sign)?.id ?? o.sign) : (cur?.sign ?? signFor(charId).id);
    if (
      !o.forceReroll &&
      cur?.build &&
      cur.build.sign === wantSign &&
      (!o.aspect || cur.build.aspectId === o.aspect) &&
      (!o.level || cur.build.level === o.level)
    ) {
      return cur.build;
    }
    const rolled = rollBuild(wantSign, charId, { aspect: o.aspect, level: o.level });
    this.setBuild(charId, rolled, now);
    return rolled;
  }

  /** Set or update a character's Wasteland Sign, bio, voice, and/or mood (creates the character if new). */
  setPersona(
    charId: string,
    o: { name?: string; role?: string | null; sign?: string | null; bio?: string | null; voice?: string | null; mood?: string | null },
    now = Date.now(),
  ): CharacterRow {
    const cur = this.getCharacter(charId);
    const resolveSign = (s: string | null | undefined, fallback: string | null): string | null => {
      if (s === undefined) return fallback ?? signFor(charId).id;
      if (s === null || s === "") return null;
      if (s === "auto") return signFor(charId).id;
      const found = getSign(s);
      return found ? found.id : s;
    };
    if (!cur) {
      const sign = resolveSign(o.sign, null);
      this.db.prepare(
        "INSERT INTO characters (id, name, role, sign, bio, voice, mood, alive, deaths, scars, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, '[]', ?)"
      ).run(charId, o.name || charId, o.role ?? null, sign, o.bio ?? null, o.voice ?? null, o.mood ?? null, now);
    } else {
      const nextName = o.name ?? cur.name;
      const nextRole = o.role !== undefined ? o.role : cur.role;
      const nextSign = resolveSign(o.sign, cur.sign);
      const nextBio = o.bio !== undefined ? o.bio : cur.bio;
      const nextVoice = o.voice !== undefined ? o.voice : cur.voice;
      const nextMood = o.mood !== undefined ? o.mood : cur.mood;
      this.db.prepare(
        "UPDATE characters SET name = ?, role = ?, sign = ?, bio = ?, voice = ?, mood = ?, updated_at = ? WHERE id = ?"
      ).run(nextName, nextRole, nextSign, nextBio, nextVoice, nextMood, now, charId);
    }
    return this.getCharacter(charId)!;
  }

  setMood(charId: string, mood: string | null, now = Date.now()) {
    const cur = this.getCharacter(charId);
    if (!cur) this.setPersona(charId, { mood }, now);
    else this.db.prepare("UPDATE characters SET mood = ?, updated_at = ? WHERE id = ?").run(mood, now, charId);
  }

  /** Save a mid-battle inner thought & optional spoken callout as a notable memory (`importance = 2`). */
  recordThought(charId: string, thought: string, says: string | null, o: { context?: string; tags?: string[]; at?: number } = {}) {
    const t = thought.trim();
    const s = says?.trim() || null;
    if (!t && !s) return;
    const prefix = o.context ? `[${o.context}] ` : "";
    const text = t && s ? `${prefix}Thought: "${t}" — shouted: "${s}"` : t ? `${prefix}Thought: "${t}"` : `${prefix}Shouted: "${s}"`;
    this.remember(charId, text, { importance: 2, kind: "thought", tags: o.tags ?? ["thought"], at: o.at });
  }

  /** Save a post-battle first-person survivor journal (`importance = 3`), carry-over mood, and relationship updates. */
  recordReflection(
    charId: string,
    o: {
      journal: string;
      mood?: string | null;
      relationships?: { otherId: string; otherName?: string | null; delta: number; reason?: string | null }[];
      battleId?: string;
      at?: number;
    },
  ) {
    const at = o.at ?? Date.now();
    const cur = this.getCharacter(charId);
    if (!cur) this.setPersona(charId, { mood: o.mood ?? null }, at);
    if (o.journal.trim()) {
      this.remember(charId, o.journal.trim(), {
        importance: 3,
        kind: "journal",
        tags: o.battleId ? ["journal", "battle", o.battleId] : ["journal", "battle"],
        at,
      });
    }
    if (o.mood !== undefined) this.setMood(charId, o.mood, at);
    for (const r of o.relationships ?? []) {
      if (!r.otherId) continue;
      this.relate(charId, r.otherId, {
        otherName: r.otherName ?? r.otherId,
        delta: Math.max(-50, Math.min(50, Math.round(r.delta || 0))),
        note: r.reason ?? null,
        at,
      });
    }
  }

  /** Format the character's Wasteland Sign, Calling/build, voice, bio, and current mood for `mind.ts` `packet({ persona })`. */
  personaBlock(refOrCharId: string): string[] {
    const charId = this.refToChar.get(refOrCharId.toUpperCase()) ?? refOrCharId;
    const c = this.getCharacter(charId);
    if (!c) return [];
    const out = personaLines({ sign: c.sign, bio: c.bio, voice: c.voice, mood: c.mood });
    if (c.build) out.push(buildPersonaLine(c.build));
    return out;
  }

  remember(charId: string, text: string, o: { importance?: number; kind?: string; tags?: string[]; at?: number } = {}) {
    const clean = text.trim();
    if (!clean) return;
    const at = o.at ?? Date.now();
    this.db.prepare("INSERT INTO memories (char_id, at, importance, kind, text, tags) VALUES (?, ?, ?, ?, ?, ?)")
      .run(charId, at, o.importance ?? 2, o.kind ?? "episode", clean, JSON.stringify(o.tags ?? []));
  }

  episodes(charId: string, limit = 10, minImportance = 1): EpisodeRow[] {
    const rows = this.db.prepare(
      "SELECT * FROM memories WHERE char_id = ? AND importance >= ? ORDER BY importance DESC, at DESC LIMIT ?"
    ).all(charId, minImportance, limit) as any[];
    return rows.reverse().map((r) => ({
      id: r.id, charId: r.char_id, at: r.at, importance: r.importance,
      kind: r.kind, text: r.text, tags: JSON.parse(r.tags || "[]"),
    }));
  }

  /** Return all pinned private intrigue/backstory secrets (`kind = 'secret'`) so combat logs never crowd them out. */
  secrets(refOrCharId: string, limit = 8): string[] {
    const charId = this.refToChar.get(refOrCharId.toUpperCase()) ?? refOrCharId;
    const rows = this.db.prepare(
      "SELECT text FROM memories WHERE char_id = ? AND kind = 'secret' ORDER BY at ASC LIMIT ?"
    ).all(charId, limit) as any[];
    return rows.map((r) => String(r.text));
  }

  relate(charId: string, otherId: string, o: { otherName?: string | null; delta?: number; note?: string | null; at?: number }) {
    const now = o.at ?? Date.now();
    const prev = this.db.prepare("SELECT * FROM relationships WHERE char_id = ? AND other_id = ?").get(charId, otherId) as any;
    const nextAff = Math.max(-100, Math.min(100, (prev?.affinity ?? 0) + (o.delta ?? 0)));
    const nextName = o.otherName ?? prev?.other_name ?? null;
    const nextNote = o.note !== undefined ? o.note : (prev?.note ?? null);
    this.db.prepare(`
      INSERT INTO relationships (char_id, other_id, other_name, affinity, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(char_id, other_id) DO UPDATE SET
        other_name = excluded.other_name,
        affinity = excluded.affinity,
        note = excluded.note,
        updated_at = excluded.updated_at
    `).run(charId, otherId, nextName, nextAff, nextNote, now);
  }

  relationships(charId: string, limit = 8): RelationRow[] {
    const rows = this.db.prepare(
      "SELECT * FROM relationships WHERE char_id = ? ORDER BY ABS(affinity) DESC, updated_at DESC LIMIT ?"
    ).all(charId, limit) as any[];
    return rows.map((r) => ({
      charId: r.char_id, otherId: r.other_id, otherName: r.other_name ?? null,
      affinity: r.affinity, note: r.note ?? null, updatedAt: r.updated_at,
    }));
  }

  /** Record a death and optional nemesis scar (ADR-006: paying members return with debuffs/scars). */
  recordDeath(charId: string, o: { killer?: string | null; scar?: string | null; revived?: boolean; at?: number } = {}) {
    const now = o.at ?? Date.now();
    const cur = this.getCharacter(charId);
    if (!cur) this.bind(charId, charId, charId, null, now);
    const c = this.getCharacter(charId)!;
    const scars = o.scar && !c.scars.includes(o.scar) ? [...c.scars, o.scar] : c.scars;
    this.db.prepare("UPDATE characters SET alive = ?, deaths = deaths + 1, scars = ?, updated_at = ? WHERE id = ?")
      .run(o.revived ? 1 : 0, JSON.stringify(scars), now, charId);
    const line = o.revived
      ? `You died${o.killer ? ` to ${o.killer}` : ""} and dragged yourself back${o.scar ? ` with a scar (${o.scar})` : ""}.`
      : `Killed${o.killer ? ` by ${o.killer}` : ""}.`;
    this.remember(charId, line, { importance: 3, kind: "death", tags: ["death"], at: now });
  }

  /** Format lasting memories, scars, and relationships as plain lines for `mind.ts` `packet({ longTerm })`. */
  recallLines(refOrCharId: string, limit = 8): string[] {
    const charId = this.refToChar.get(refOrCharId.toUpperCase()) ?? refOrCharId;
    const c = this.getCharacter(charId);
    const out: string[] = [];
    if (c && c.deaths > 0) {
      out.push(`Past deaths: ${c.deaths}${c.scars.length ? `; lasting scars/debuffs: ${c.scars.join(", ")}` : ""}`);
    }
    for (const rel of this.relationships(charId, 5)) {
      const stance = rel.affinity >= 30 ? "trusted ally" : rel.affinity >= 10 ? "friendly" : rel.affinity <= -30 ? "bitter grudge" : rel.affinity <= -10 ? "wary/resentful" : "acquaintance";
      out.push(`Relationship with ${rel.otherName ?? rel.otherId}: ${stance} (${rel.affinity >= 0 ? "+" : ""}${rel.affinity})${rel.note ? ` — ${rel.note}` : ""}`);
    }
    for (const ep of this.episodes(charId, limit)) {
      out.push(ep.text);
    }
    return out;
  }

  /** Automatically distill high-salience perception events into persistent SQLite memories for bound characters. */
  distillFromLog(es: LogEntry[]) {
    for (const e of es) {
      const charId = this.refToChar.get(e.observer.toUpperCase());
      if (!charId) continue;
      const at = Date.parse(e.at) || Date.now();
      const targetChar = this.refToChar.get(e.target.toUpperCase()) ?? e.target;
      if (e.kind === "saw_death") {
        this.remember(charId, memLine(e, false), { importance: 3, kind: "death", tags: [targetChar], at });
      } else if (e.kind === "hit") {
        const ff = !!e.what?.friendlyFire;
        this.remember(charId, memLine(e, false), { importance: ff ? 3 : 2, kind: "hit", tags: [targetChar], at });
        this.relate(charId, targetChar, {
          otherName: e.targetName,
          delta: ff ? -25 : -15,
          note: ff ? "hit me with friendly fire" : "attacked me",
          at,
        });
      } else if (e.kind === "found_corpse") {
        this.remember(charId, memLine(e, false), { importance: 2, kind: "corpse", tags: [targetChar], at });
      }
    }
  }
}
