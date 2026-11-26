// OBS remote (obs.ts) against a tiny stand-in for obs-websocket v5.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import type { Duplex } from "node:stream";
import { ObsLink, obsAuth } from "../src/obs.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms = 5000) {
  const t = Date.now();
  while (!f()) { if (Date.now() - t > ms) throw new Error("timed out"); await wait(20); }
}

test("auth string: SHA256 of password+salt, base64, + challenge, SHA256, base64 (published worked example)", () => {
  assert.equal(obsAuth("testtest", "Ue+UWGL1GUN4b7SWTcGJ+7b9rjwmWtRVdOIqzt5qfkc=", "l5BYHeT6ajjiU50aAt97PKzvYJXMVCOwjRn4AWRylXk="), "VXGXqUbOxTwxICHvnObyZv9+2o4OLuXH5qxJ7AupzaY=");
});

// ---- minimal obs-websocket: text frames only ----
function frame(text: string, opcode = 1): Buffer {
  const b = Buffer.from(text);
  const head = b.length < 126 ? Buffer.from([0x80 | opcode, b.length]) : Buffer.from([0x80 | opcode, 126, b.length >> 8, b.length & 255]);
  return Buffer.concat([head, b]);
}
function closeFrame(code: number) { const b = Buffer.alloc(2); b.writeUInt16BE(code); return Buffer.concat([Buffer.from([0x88, 2]), b]); }
function readFrames(buf: Buffer): { msgs: string[]; rest: Buffer } {
  const msgs: string[] = [];
  while (buf.length >= 2) {
    let len = buf[1] & 127, off = 2;
    if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
    const masked = buf[1] & 128;
    const need = off + (masked ? 4 : 0) + len;
    if (buf.length < need) break;
    const mask = masked ? buf.subarray(off, off + 4) : null;
    const body = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
    if (mask) for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
    if ((buf[0] & 15) === 1) msgs.push(body.toString());
    buf = buf.subarray(need);
  }
  return { msgs, rest: buf };
}
class MockObs {
  password = "hunter2hunter2";
  scenes = ["Game", "Technical Difficulties", "Ad Break"];
  current = "Game";
  socks = new Set<Duplex>();
  server = http.createServer();
  constructor() {
    this.server.on("upgrade", (req, sock: Duplex) => {
      const key = String(req.headers["sec-websocket-key"]);
      const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: obswebsocket.json\r\n\r\n`);
      this.socks.add(sock);
      sock.on("close", () => this.socks.delete(sock));
      sock.on("error", () => {});
      const salt = "c2FsdA==", challenge = "Y2hhbGxlbmdl";
      sock.write(frame(JSON.stringify({ op: 0, d: { rpcVersion: 1, authentication: { salt, challenge } } })));
      let buf: Buffer = Buffer.alloc(0);
      sock.on("data", (d: Buffer) => {
        const r = readFrames(Buffer.concat([buf, d]));
        buf = r.rest;
        for (const raw of r.msgs) {
          const m = JSON.parse(raw);
          if (m.op === 1) {
            if (m.d.authentication !== obsAuth(this.password, salt, challenge)) { sock.write(closeFrame(4009)); sock.end(); return; }
            sock.write(frame(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } })));
          } else if (m.op === 6) {
            const { requestType: t, requestId: id, requestData: q } = m.d;
            let data: unknown = {}, ok = true;
            if (t === "GetSceneList") data = { currentProgramSceneName: this.current, scenes: [...this.scenes].reverse().map((n, i) => ({ sceneName: n, sceneIndex: i })) };
            else if (t === "GetCurrentProgramScene") data = { currentProgramSceneName: this.current };
            else if (t === "SetCurrentProgramScene") { if (this.scenes.includes(q.sceneName)) this.current = q.sceneName; else ok = false; }
            sock.write(frame(JSON.stringify({ op: 7, d: { requestType: t, requestId: id, requestStatus: { result: ok, code: ok ? 100 : 600 }, responseData: data } })));
          }
        }
      });
    });
  }
}

test("OBS: wrong password is reported; right one connects; card up remembers the scene and goes back", async () => {
  const m = new MockObs();
  await new Promise<void>((r) => m.server.listen(0, "127.0.0.1", () => r()));
  const url = `ws://127.0.0.1:${(m.server.address() as any).port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "obs-"));
  const logs: string[] = [];
  const o = new ObsLink(dir, (_l, t) => logs.push(t));
  try {
    o.setup({ url, password: "wrong-password" });
    await until(() => o.status === "wrong password");
    assert.match(o.lastError, /password/);

    o.setup({ password: m.password });
    await until(() => o.status === "connected" && o.scenes.length === 3);
    assert.deepEqual(o.scenes, ["Game", "Technical Difficulties", "Ad Break"]);
    assert.equal(o.view().cardExists, true);
    assert.equal(JSON.stringify(o.view()).includes(m.password), false, "the password never leaves obs.json");

    await o.cardOn("test crash");
    assert.equal(m.current, "Technical Difficulties");
    assert.equal(o.returnTo, "Game");
    await o.cardOff("next round");
    assert.equal(m.current, "Game");

    // the host already switched away by hand: leave OBS alone
    await o.cardOn("again");
    m.current = "Ad Break";
    assert.match(await o.cardOff("next round"), /left alone/);
    assert.equal(m.current, "Ad Break");

    // a missing card scene is a clear error, not a silent no-op
    o.setup({ card: "Nope" });
    await assert.rejects(o.cardOn("x"), /no scene named "Nope"/);

    // a fresh Tower reads obs.json and reconnects by itself
    o.close();
    const o2 = new ObsLink(dir, () => {});
    await until(() => o2.status === "connected");
    o2.forget();
    assert.equal(fs.existsSync(path.join(dir, "obs.json")), false);
  } finally {
    o.close();
    for (const s of m.socks) s.destroy();
    m.server.close();
  }
});
