// Recorder: archives everything the stage says, one file per mission, and notes.
//   data/events/<date>.jsonl     every stage event (heartbeats skipped), plus Tower's vault.* events
//   data/missions/<id>.json      the events between vault.draft and mission.end for that mission
//   data/notes.jsonl             notes from the host or agents, tied to a mission when one is live
// Replaces cp2077-live's round recorder (its per-round kill stats don't apply here). Results and VR
// live in the database (vault.ts); this is the evidence trail for tuning and post-mortems.

import * as fs from "node:fs";
import * as path from "node:path";

export class Recorder {
  readonly dir: string;
  private current: { id: string; startedAt: string; events: Record<string, unknown>[] } | null = null;
  private lastEnded: string | null = null;
  constructor(dataDir: string) {
    this.dir = dataDir;
    fs.mkdirSync(path.join(dataDir, "events"), { recursive: true });
    fs.mkdirSync(path.join(dataDir, "missions"), { recursive: true });
  }

  onEvent(e: Record<string, unknown>) {
    if (e.ev === "hb") return;
    const at = new Date();
    const line = JSON.stringify({ at: at.toISOString(), ...e }) + "\n";
    try {
      fs.appendFileSync(path.join(this.dir, "events", at.toISOString().slice(0, 10) + ".jsonl"), line);
    } catch {
      /* disk trouble must never stop the show */
    }
    if (e.ev === "vault.draft") {
      this.flush();
      this.current = { id: String(e.mission), startedAt: at.toISOString(), events: [] };
    }
    if (this.current) this.current.events.push({ at: at.toISOString(), ...e });
    if (this.current && ((e.ev === "vault.result" && e.mission === this.current.id) || (e.ev === "vault.abort" && e.mission === this.current.id))) {
      this.flush();
    }
  }
  private flush() {
    if (!this.current) return;
    try {
      fs.writeFileSync(path.join(this.dir, "missions", this.current.id + ".json"), JSON.stringify(this.current, null, 1));
    } catch {
      /* see above */
    }
    this.lastEnded = this.current.id;
    this.current = null;
  }
  mission(id: string): unknown | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, "missions", path.basename(id) + ".json"), "utf8"));
    } catch {
      return null;
    }
  }
  /** A note goes to the live mission, else the one that just ended (notes are usually post-mortems). */
  note(text: string, by: string, mission = "auto") {
    const target = mission !== "auto" ? mission : this.current?.id ?? this.lastEnded;
    const n = { at: new Date().toISOString(), by, mission: target, text };
    fs.appendFileSync(path.join(this.dir, "notes.jsonl"), JSON.stringify(n) + "\n");
    return n;
  }
  noteTarget() {
    return this.current?.id ?? this.lastEnded;
  }
}
