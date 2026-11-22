// The desk: chat lines in, Vault changes, bot lines out. Sits between the chat transports
// (chathub.ts) and the Vault (vault.ts), and is what the simulation (sim.ts) drives, so the show
// and the simulation share one code path. Takes `now` on every call; no timers, no I/O.
//
// Bot rules carried over from cp2077-live (wiki/chat-queue.md there): batch pieces into few
// messages, a viewer's latest piece replaces their earlier one, each chat hears only about its
// own viewers (Twitch simulcast rules), the overlay is the full record so the bot can stay terse.

import { parseCommand, handleFor, type ChatMessage } from "./chat.ts";
import { Vault, packageFor, type Applied, type Mission, type MissionEnd } from "./vault.ts";

export type Platform = "yt" | undefined; // undefined = Twitch
export interface DeskDeps {
  vault: Vault;
  /** Queue a piece on that platform's outbox (Outbox.add semantics). */
  say: (platform: Platform, group: string, piece: string, key?: string, urgent?: boolean) => void;
  feed?: (e: Record<string, unknown>) => void;
  rnd?: () => number;
}

const USER_GAP_MS = 1500; // a viewer's commands closer than this are ignored (spam, double-taps)
const CARD_COOLDOWN_MS = 30_000; // the card of an existing dweller, at most once per 30 s per viewer
const HELP_COOLDOWN_MS = 30_000; // the how-to line, at most once per 30 s per platform

/** Tower's opaque id (stage-protocol.md): tw:<id> or yt:<channelId>. YouTube ids arrive prefixed already. */
export const userId = (m: Pick<ChatMessage, "chatter_user_id" | "platform">) =>
  m.platform === "yt" ? (m.chatter_user_id.startsWith("yt:") ? m.chatter_user_id : "yt:" + m.chatter_user_id) : "tw:" + m.chatter_user_id;
export const platformOf = (user: string): Platform => (user.startsWith("yt:") ? "yt" : undefined);

export const HOW_TO = "Join the Vault: type one SPECIAL stat: !strength !perception !endurance !charisma !intelligence !agility !luck (or !str !per !end !cha !int !agi !lck). It sets your job and rolls 8-10.";

export class Desk {
  stats = { lines: 0, commands: 0, enlisted: 0, cards: 0, ignored: 0, help: 0 };
  recent: { at: number; handle: string; text: string }[] = []; // overlay ticker
  private lastCmd = new Map<string, number>();
  private lastCard = new Map<string, number>();
  private lastHelp = new Map<string, number>();
  private d: DeskDeps;
  constructor(d: DeskDeps) {
    this.d = d;
  }
  get vault() {
    return this.d.vault;
  }

  onChat(m: ChatMessage, now: number) {
    this.stats.lines++;
    const user = userId(m);
    let handle = handleFor(m);
    // two viewers whose names clean to the same handle (often Twitch + YouTube): the later one gets their login
    if (this.d.vault.handleTaken(handle, user)) handle = "@" + m.chatter_user_login.slice(0, 25);
    this.d.vault.noteChat(user, handle, now);
    const c = parseCommand(String(m.message?.text ?? "").slice(0, 500));
    if (!c) return;
    this.stats.commands++;
    if (now - (this.lastCmd.get(user) ?? -1e15) < USER_GAP_MS) { this.stats.ignored++; return; }
    this.lastCmd.set(user, now);
    if (this.lastCmd.size > 20_000) this.lastCmd.clear();
    const p: Platform = m.platform;
    if (c.cmd === "vault") {
      const k = p ?? "tw";
      if (now - (this.lastHelp.get(k) ?? -1e15) < HELP_COOLDOWN_MS) return;
      this.lastHelp.set(k, now);
      this.stats.help++;
      this.d.say(p, "_help", HOW_TO);
      return;
    }
    const r = this.d.vault.enlist(user, handle, c.stat, now, this.d.rnd);
    if (r.kind === "card") {
      if (now - (this.lastCard.get(user) ?? -1e15) < CARD_COOLDOWN_MS) return;
      this.lastCard.set(user, now);
      this.stats.cards++;
      this.d.say(p, "_card", this.d.vault.card(r.dweller), user);
      return;
    }
    this.stats.enlisted++;
    this.d.say(p, "_enlist", this.d.vault.card(r.dweller), user);
    this.ticker(handle, `enlisted: ${r.dweller.job}`);
    this.d.feed?.({ ev: "vault.enlist", user, handle, job: r.dweller.job, stat: r.dweller.stat, special: r.dweller.special, vr: r.dweller.vr, kind: r.dweller.kind });
  }

  private ticker(handle: string, text: string) {
    this.recent.push({ at: Date.now(), handle, text });
    if (this.recent.length > 40) this.recent.splice(0, this.recent.length - 40);
  }

  /** Draft the next squad and tell each chat who of theirs is going. */
  draftNext(now: number, size: number, opts: { tier?: number; template?: string | null } = {}): Mission {
    const m = this.d.vault.draft({ now, size, tier: opts.tier, template: opts.template });
    const pkg = packageFor(m.tier).name;
    const labor = m.squad.filter((s) => s.dayLabor).length;
    for (const p of [undefined, "yt"] as Platform[]) {
      const mine = m.squad.filter((s) => !s.dayLabor && platformOf(s.user) === p).map((s) => this.d.vault.dweller(s.user)?.handle ?? s.name);
      if (mine.length) this.d.say(p, `Drafted, T${m.tier} ${pkg} mission:`, mine.join(" ") + (labor ? ` (+${labor} day labor)` : ""), "draft", true);
    }
    this.d.feed?.({ ev: "vault.draft", mission: m.id, tier: m.tier, aiOnly: m.aiOnly, squad: m.squad.map((s) => ({ user: s.user, name: s.name, dayLabor: s.dayLabor })) });
    return m;
  }

  /** Apply mission.end and give each chat a one-line result for its own viewers. */
  applyEnd(end: MissionEnd, now: number): Applied {
    const a = this.d.vault.apply(end, now);
    if (a.duplicate) return a;
    const head = `Mission ${a.result === "success" ? "complete" : a.result === "wiped" ? "wiped" : "failed"} (T${a.tier}).`;
    for (const p of [undefined, "yt"] as Platform[]) {
      const mine = a.changes.filter((c) => platformOf(c.user) === p);
      if (!mine.length) continue;
      const parts: string[] = [];
      const mvp = mine.find((c) => c.user === a.mvp);
      if (mvp) parts.push(`MVP ${mvp.handle}`);
      const gained = mine.filter((c) => c.outcome === "survived").map((c) => `${c.handle} +${c.delta}`);
      if (gained.length) parts.push(gained.join(" "));
      const up = mine.filter((c) => c.tierUp).map((c) => `${c.handle} T${c.tierUp}`);
      if (up.length) parts.push("Tier up: " + up.join(" "));
      const lost = mine.filter((c) => c.outcome === "killed").map((c) => c.handle);
      if (lost.length) parts.push(`Lost: ${lost.join(" ")} (type a stat to enlist again)`);
      const rec = mine.filter((c) => c.outcome === "recovered").map((c) => c.handle);
      if (rec.length) parts.push(`Recovered: ${rec.join(" ")}`);
      this.d.say(p, "_result", `${head} ${parts.join(" · ")}`, "result:" + a.mission, true);
    }
    this.d.feed?.({ ev: "vault.result", ...a });
    return a;
  }
}
