// OBS remote control (host, 2026-11-21): the "technical difficulties" card goes up by itself when
// the game stops answering, and comes down when the next round spawns (the game is back in the
// arena by then). Talks to OBS's built-in WebSocket server, protocol v5
// (github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md), over Node's own
// WebSocket client: no dependencies. Settings in data/obs.json (git-ignored); the password never
// appears in the API.

import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";

type Log = (level: "info" | "warn" | "error", text: string) => void;

export interface ObsFile {
  url: string;
  password: string;
  card: string; // the technical-difficulties scene
  auto: boolean; // put the card up on a crash, take it down at the next spawn
}

const sha = (s: string) => createHash("sha256").update(s).digest("base64");
/** obs-websocket v5 auth string from the password and the server's salt + challenge. */
export function obsAuth(password: string, salt: string, challenge: string): string {
  return sha(sha(password + salt) + challenge);
}

export class ObsLink {
  cfg: ObsFile = { url: "ws://127.0.0.1:4455", password: "", card: "Technical Difficulties", auto: true };
  status: "off" | "connecting" | "connected" | "wrong password" | "unreachable" = "off";
  scenes: string[] = [];
  current = "";
  cardUp = false; // we put the card up (so we know to take it down)
  returnTo = ""; // the scene that was on air before the card
  lastError = "";
  private ws: WebSocket | null = null;
  private waiting = new Map<string, { res: (d: any) => void; rej: (e: Error) => void; t: ReturnType<typeof setTimeout> }>();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private file: string;
  private log: Log;
  private wanted = false;

  constructor(dataDir: string, log: Log) {
    this.file = path.join(dataDir, "obs.json");
    this.log = log;
    try { Object.assign(this.cfg, JSON.parse(fs.readFileSync(this.file, "utf8"))); this.wanted = true; } catch { /* not set up */ }
    if (this.wanted) this.connect();
  }

  view() {
    return { status: this.status, url: this.cfg.url, hasPassword: !!this.cfg.password, card: this.cfg.card, auto: this.cfg.auto, scenes: this.scenes, current: this.current, cardUp: this.cardUp, returnTo: this.returnTo, cardExists: this.scenes.includes(this.cfg.card), error: this.lastError };
  }

  /** Save settings (password kept when left blank) and (re)connect. */
  setup(p: { url?: string; password?: string; card?: string; auto?: boolean }) {
    if (p.url !== undefined) {
      const u = String(p.url).trim() || "ws://127.0.0.1:4455";
      if (!/^wss?:\/\/[^\s]+$/.test(u)) throw new Error("OBS address looks like ws://127.0.0.1:4455");
      this.cfg.url = u;
    }
    if (p.password) this.cfg.password = String(p.password);
    if (p.card !== undefined && String(p.card).trim()) this.cfg.card = String(p.card).trim();
    if (p.auto !== undefined) this.cfg.auto = !!p.auto;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 1));
    this.wanted = true;
    if (p.url !== undefined || p.password) this.connect();
    return this.view();
  }
  forget() {
    this.wanted = false;
    this.close();
    this.status = "off";
    try { fs.unlinkSync(this.file); } catch { /* gone */ }
  }

  connect() {
    this.close();
    if (!this.wanted) return;
    this.status = "connecting";
    let ws: WebSocket;
    try { ws = new WebSocket(this.cfg.url, "obswebsocket.json"); } catch (e) { this.status = "unreachable"; this.lastError = String(e); return this.later(); }
    this.ws = ws;
    ws.onmessage = (ev) => this.onMessage(ws, String(ev.data));
    ws.onerror = () => { if (this.status === "connecting") { this.status = "unreachable"; this.lastError = "OBS isn't answering: is OBS open with the WebSocket server enabled?"; } };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      for (const w of this.waiting.values()) { clearTimeout(w.t); w.rej(new Error("OBS connection closed")); }
      this.waiting.clear();
      if (ev.code === 4009) { this.status = "wrong password"; this.lastError = "OBS rejected the password (Tools → WebSocket Server Settings → Show Connect Info)"; return; }
      if (this.status === "connected") this.log("warn", "OBS connection lost; retrying");
      if (this.status !== "wrong password") this.status = "unreachable";
      this.later();
    };
  }
  private later() {
    if (this.retry) clearTimeout(this.retry);
    if (this.wanted) this.retry = setTimeout(() => this.connect(), 10_000);
  }
  close() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* already closed */ }
  }

  private onMessage(ws: WebSocket, raw: string) {
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    const d = m.d ?? {};
    switch (m.op) {
      case 0: { // Hello
        const a = d.authentication;
        if (a && !this.cfg.password) { this.status = "wrong password"; this.lastError = "OBS wants a password: paste it from Show Connect Info"; ws.close(); return; }
        // eventSubscriptions 4 = Scenes: we hear when the host switches scenes by hand
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 4, ...(a ? { authentication: obsAuth(this.cfg.password, a.salt, a.challenge) } : {}) } }));
        return;
      }
      case 2: // Identified
        this.status = "connected";
        this.lastError = "";
        this.log("info", "OBS connected");
        void this.refresh();
        return;
      case 5: // Event
        if (d.eventType === "CurrentProgramSceneChanged") this.current = String(d.eventData?.sceneName ?? "");
        if (d.eventType === "SceneListChanged" || d.eventType === "SceneNameChanged" || d.eventType === "SceneCreated" || d.eventType === "SceneRemoved") void this.refresh();
        return;
      case 7: { // RequestResponse
        const w = this.waiting.get(d.requestId);
        if (!w) return;
        this.waiting.delete(d.requestId);
        clearTimeout(w.t);
        if (d.requestStatus?.result) w.res(d.responseData ?? {});
        else w.rej(new Error(d.requestStatus?.comment ?? `OBS refused ${d.requestType} (${d.requestStatus?.code})`));
        return;
      }
    }
  }

  request(type: string, data?: Record<string, unknown>): Promise<any> {
    const ws = this.ws;
    if (!ws || this.status !== "connected") return Promise.reject(new Error("OBS is not connected"));
    const id = randomUUID();
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.waiting.delete(id); rej(new Error("OBS did not answer " + type)); }, 5000);
      this.waiting.set(id, { res, rej, t });
      ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, ...(data ? { requestData: data } : {}) } }));
    });
  }

  async refresh() {
    try {
      const r = await this.request("GetSceneList");
      this.scenes = (r.scenes ?? []).map((s: any) => String(s.sceneName)).reverse(); // OBS lists bottom-up
      this.current = String(r.currentProgramSceneName ?? "");
      if (!this.scenes.includes(this.cfg.card)) this.lastError = `no scene named "${this.cfg.card}" in OBS yet`;
    } catch (e) { this.lastError = String((e as Error).message); }
  }

  /** Card up: remember what was on air, switch to the card scene. */
  async cardOn(why: string): Promise<string> {
    if (this.status !== "connected") throw new Error("OBS is not connected");
    if (!this.scenes.includes(this.cfg.card)) await this.refresh();
    if (!this.scenes.includes(this.cfg.card)) throw new Error(`OBS has no scene named "${this.cfg.card}"`);
    const cur = String((await this.request("GetCurrentProgramScene")).currentProgramSceneName ?? "");
    if (cur !== this.cfg.card) this.returnTo = cur;
    await this.request("SetCurrentProgramScene", { sceneName: this.cfg.card });
    this.cardUp = true;
    this.log("warn", `OBS: technical difficulties card up (${why})`);
    return `card up; back to "${this.returnTo || "?"}" afterwards`;
  }
  /** Card down: back to the scene that was on air before (only if the card is still showing). */
  async cardOff(why: string): Promise<string> {
    if (this.status !== "connected") throw new Error("OBS is not connected");
    const cur = String((await this.request("GetCurrentProgramScene")).currentProgramSceneName ?? "");
    this.cardUp = false;
    if (cur !== this.cfg.card) return `the card is not on air (OBS shows "${cur}"): left alone`;
    if (!this.returnTo || !this.scenes.includes(this.returnTo)) throw new Error("don't know which scene to go back to: switch in OBS by hand");
    await this.request("SetCurrentProgramScene", { sceneName: this.returnTo });
    this.log("info", `OBS: back on air on "${this.returnTo}" (${why})`);
    return `back on "${this.returnTo}"`;
  }
}
