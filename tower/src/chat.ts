// Chat: the message shape, the !<stat> command parser, handles and the bot's rate-limited outbox.
//
// Pure logic, no I/O. Transport (EventSub WebSocket + Helix) lives in eventsub.ts, YouTube in
// youtube.ts, the local stand-in for Twitch in mock-twitch.ts; all feed this module the same
// message shape. Copied from cp2077-live/tower (2026-11-22): the Outbox, ChatMessage and
// handleFor are unchanged; the CP2077 archetypes and fair queue are gone (the Vault replaces
// them, vault.ts), and the commands are the enlist verbs from wiki/vault-rep.md.

export const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

// ---- messages ----------------------------------------------------------------------------
/** The subset of an EventSub channel.chat.message event we use (identical in mock and live). */
export interface ChatMessage {
  message_id: string;
  broadcaster_user_id: string;
  chatter_user_id: string;
  chatter_user_login: string;
  chatter_user_name: string;
  message: { text: string };
  badges?: { set_id: string; id?: string }[];
  platform?: "yt"; // absent = Twitch
}

export type Stat = "S" | "P" | "E" | "C" | "I" | "A" | "L";
export const STATS: Stat[] = ["S", "P", "E", "C", "I", "A", "L"];

export type Command =
  | { cmd: "enlist"; stat: Stat }
  | { cmd: "vault" };

/** !strength !str ... !luck !lck (wiki/vault-rep.md section 1), plus !vault for the how-to line. */
const ALIASES: Record<string, Command> = {
  strength: { cmd: "enlist", stat: "S" }, str: { cmd: "enlist", stat: "S" },
  perception: { cmd: "enlist", stat: "P" }, per: { cmd: "enlist", stat: "P" },
  endurance: { cmd: "enlist", stat: "E" }, end: { cmd: "enlist", stat: "E" },
  charisma: { cmd: "enlist", stat: "C" }, cha: { cmd: "enlist", stat: "C" },
  intelligence: { cmd: "enlist", stat: "I" }, int: { cmd: "enlist", stat: "I" },
  agility: { cmd: "enlist", stat: "A" }, agi: { cmd: "enlist", stat: "A" },
  luck: { cmd: "enlist", stat: "L" }, lck: { cmd: "enlist", stat: "L" },
  vault: { cmd: "vault" }, help: { cmd: "vault" }, special: { cmd: "vault" },
};

/** Null for ordinary chat. Only the first word decides; case and stray punctuation don't matter. */
export function parseCommand(text: string): Command | null {
  const t = text.trim();
  if (!t.startsWith("!")) return null;
  const w = t.slice(1).split(/\s+/)[0] ?? "";
  return ALIASES[norm(w)] ?? null;
}

/** Nameplate handle: the display name when it is plain ASCII, else the login (always ASCII). */
export function handleFor(m: Pick<ChatMessage, "chatter_user_login" | "chatter_user_name">): string {
  const n = m.chatter_user_name?.trim() ?? "";
  return "@" + (/^[A-Za-z0-9_]{1,25}$/.test(n) ? n : m.chatter_user_login).slice(0, 25);
}

// ---- the bot's voice -----------------------------------------------------------------------
// Twitch: 20 msgs / 30 s for a regular account, 100 for a mod; going over silences the bot for
// an hour. We batch pieces into one message per flush and stay far below the regular limit even
// when the bot is a mod. When a flush can't fit everything, the rest collapses into "+N more"
// (the overlay shows the full line anyway).
export interface OutboxOpts { maxPer30: number; flushMs: number; maxLen: number; maxAgeMs: number }
export class Outbox {
  private pending = new Map<string, { key: string; text: string; at: number }[]>(); // group -> pieces, flushed in insertion order
  private sentAt: number[] = [];
  sent = 0;
  dropped = 0;
  opts: OutboxOpts;
  private send: (text: string) => Promise<boolean>;
  private now: () => number;
  constructor(send: (text: string) => Promise<boolean>, opts: OutboxOpts = { maxPer30: 8, flushMs: 2500, maxLen: 480, maxAgeMs: 20_000 }, now: () => number = Date.now) {
    this.send = send;
    this.opts = opts;
    this.now = now;
  }

  /** A piece with a key replaces that key's earlier piece in the group (a viewer's latest state wins). */
  private urgent = new Set<string>(); // groups that jump the line (round results, "up next")
  add(group: string, piece: string, key = piece, urgent = false) {
    if (urgent) this.urgent.add(group);
    const g = this.pending.get(group) ?? [];
    const i = g.findIndex((x) => x.key === key);
    if (i >= 0) g[i] = { key, text: piece, at: this.now() };
    else g.push({ key, text: piece, at: this.now() });
    this.pending.set(group, g);
  }
  backlog() {
    let n = 0;
    for (const g of this.pending.values()) n += g.length;
    return n;
  }
  budgetLeft() {
    const t = this.now();
    this.sentAt = this.sentAt.filter((x) => t - x < 30_000);
    return this.opts.maxPer30 - this.sentAt.length;
  }
  /** One message per call at most; call every flushMs. */
  async flush(): Promise<string | null> {
    // a reply older than maxAgeMs is stale (the overlay already showed it): drop it rather than spam late
    const t = this.now();
    for (const [grp, items] of this.pending) {
      const fresh = items.filter((x) => t - x.at <= this.opts.maxAgeMs);
      this.dropped += items.length - fresh.length;
      if (fresh.length) this.pending.set(grp, fresh); else this.pending.delete(grp);
    }
    if (!this.pending.size || this.budgetLeft() <= 0) return null;
    const group = [...this.pending.keys()].find((k) => this.urgent.has(k)) ?? (this.pending.keys().next().value as string);
    const items = this.pending.get(group) as { key: string; text: string; at: number }[];
    const pieces = items.map((x) => x.text);
    this.pending.delete(group);
    const prefix = group.startsWith("_") ? "" : group + " ";
    let text = prefix, used = 0;
    for (const p of pieces) {
      let add = (used ? " · " : "") + p;
      // a single piece longer than the platform allows (YouTube: 200) is cut, not dropped
      if (!used && (text + add).length > this.opts.maxLen - 12) add = add.slice(0, Math.max(0, this.opts.maxLen - 13 - text.length)) + "…";
      if ((text + add).length > this.opts.maxLen - 12) break;
      text += add;
      used++;
    }
    if (used < pieces.length) {
      text += ` · +${pieces.length - used} more`;
      this.dropped += pieces.length - used;
    }
    this.sentAt.push(this.now());
    const ok = await this.send(text);
    if (ok) this.sent++;
    return text;
  }
}
