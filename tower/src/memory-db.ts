// Two-tier persistent character memory (Gap 5, ADR-006): SQLite (node:sqlite) keyed by durable character ID,
// paired with runtime FormID binding so characters keep their memories, scars, and relationships across save reloads
// and respawns (when FNV assigns a fresh FFxxxxxx ref). Short-term raw sensor logs stay in perception-log.ts.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { line as memLine, type LogEntry } from "./perception-log.ts";

export interface CharacterRow {
  id: string;
  name: string;
  role: string | null;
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
  }

  close() { this.db.close(); }

  /** Bind a live engine FormID (`FF001234` or `00104C78`) to a persistent character ID. */
  bind(ref: string, charId: string, name?: string, role?: string | null, now = Date.now()) {
    const r = ref.toUpperCase();
    this.refToChar.set(r, charId);
    const existing = this.getCharacter(charId);
    if (!existing) {
      this.db.prepare("INSERT INTO characters (id, name, role, alive, deaths, scars, updated_at) VALUES (?, ?, ?, 1, 0, '[]', ?)")
        .run(charId, name || charId, role ?? null, now);
    } else if (name && name !== existing.name) {
      this.db.prepare("UPDATE characters SET name = ?, updated_at = ? WHERE id = ?").run(name, now, charId);
    }
  }

  unbind(ref: string) { this.refToChar.delete(ref.toUpperCase()); }
  charOf(ref: string): string | null { return this.refToChar.get(ref.toUpperCase()) ?? null; }

  getCharacter(charId: string): CharacterRow | null {
    const r = this.db.prepare("SELECT * FROM characters WHERE id = ?").get(charId) as any;
    if (!r) return null;
    return {
      id: r.id, name: r.name, role: r.role ?? null, alive: r.alive === 1,
      deaths: r.deaths, scars: JSON.parse(r.scars || "[]"), updatedAt: r.updated_at,
    };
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
