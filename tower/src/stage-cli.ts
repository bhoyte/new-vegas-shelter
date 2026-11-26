// Stage CLI (S-01): talk to VaultStage over the file bridge without the rest of Tower.
//
//   node src/stage-cli.ts ping [--n 20] [--gap-ms 250]   round-trip times for sys.ping (S-01: < 200 ms)
//   node src/stage-cli.ts hello                          sys.hello, prints stage.hello
//   node src/stage-cli.ts watch [--hb]                   print events as they arrive (heartbeats with --hb)
//   node src/stage-cli.ts run "<console line>"          script.run (S-02a)
//   node src/stage-cli.ts eval "<expression>"           script.eval, prints the typed result
//   node src/stage-cli.ts probe                          the S-02a probe set (load a save first)
//   node src/stage-cli.ts lost                           wait for the stage, then time how long until it's declared
//                                                        lost after the game dies (kill the game while it runs)
//   [--stage-dir <path>] defaults to the game's Data\NVSE\Plugins\VaultStage
//
// Safe to run next to Tower: each StageLink has its own sid, both tail the same events file.

import { StageLink, DEFAULT_MOD_DIR, type StageEvent } from "./stage-link.ts";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf("--" + k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const has = (k: string) => argv.includes("--" + k);
const cmd = argv[0] ?? "help";
const link = new StageLink(opt("stage-dir", process.env.VAULTSTAGE_DIR ?? DEFAULT_MOD_DIR));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];

async function waitForStage(ms = 15_000): Promise<StageEvent> {
  if (link.lastHb && link.stageAlive) return link.lastHb;
  if (!link.installed) console.log(`waiting for ${link.modDir} (is VaultStage installed and the game running?)`);
  return link.waitFor("hb", () => true, ms);
}

async function main() {
  link.start({ pollMs: 5 });
  try {
    switch (cmd) {
      case "ping": {
        const hb = await waitForStage();
        console.log(`stage up: state=${hb.state} fps=${hb.fps} boot=${hb.boot}`);
        const n = Number(opt("n", "20")), gap = Number(opt("gap-ms", "250"));
        const rtt: number[] = [];
        let failed = 0;
        for (let i = 0; i < n; i++) {
          const t0 = performance.now();
          const a = await link.send("sys.ping", { echo: i }, { timeoutMs: 3000 });
          const ms = performance.now() - t0;
          if (!a.ok || (a.data as any)?.echo !== i) { failed++; console.log(`  #${i} FAILED ${a.err ?? "bad echo"}`); }
          else rtt.push(ms);
          await sleep(gap);
        }
        if (rtt.length) console.log(`sys.ping x${n}: ok ${rtt.length}, failed ${failed}; ms min ${Math.min(...rtt).toFixed(1)} median ${pct(rtt, 0.5).toFixed(1)} p95 ${pct(rtt, 0.95).toFixed(1)} max ${Math.max(...rtt).toFixed(1)}  (S-01 needs < 200)`);
        process.exitCode = failed || !rtt.length || Math.max(...rtt) >= 200 ? 1 : 0;
        break;
      }
      case "hello": {
        await waitForStage();
        const got = link.waitFor("stage.hello", () => true, 5000);
        const a = await link.send("sys.hello");
        console.log("ack", JSON.stringify(a));
        console.log("hello", JSON.stringify(await got));
        break;
      }
      case "run":
      case "eval": {
        await waitForStage();
        const text = argv[1] ?? "";
        const a = await link.send(cmd === "run" ? "script.run" : "script.eval", cmd === "run" ? { line: text } : { expr: text }, { timeoutMs: 5000 });
        console.log(a.ok ? "ok" : `FAILED: ${a.err}`, JSON.stringify(a.data ?? {}));
        process.exitCode = a.ok ? 0 : 1;
        break;
      }
      case "probe": {
        const hb = await waitForStage();
        console.log(`stage: state=${hb.state} fps=${hb.fps}${hb.state !== "VAULT" ? "  (load a save first: most probes need the player in the world)" : ""}`);
        const ev = (expr: string) => link.send("script.eval", { expr }, { timeoutMs: 5000 });
        const run = (line: string) => link.send("script.run", { line }, { timeoutMs: 5000 });
        const res: [string, boolean, string][] = [];
        const check = (name: string, ok: boolean, detail: string) => { res.push([name, ok, detail]); console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${detail}`); };
        const p = await ev("player");
        check("eval player = form 0x14 (TESForm iFormID at +0x0C)", p.ok && (p.data as any)?.form_id === "00000014", JSON.stringify(p.data ?? p.err));
        const pos: number[] = [];
        for (const ax of ["X", "Y", "Z"]) { const r = await ev(`player.GetPos ${ax}`); pos.push(Number((r.data as any)?.num)); }
        check("eval player.GetPos X/Y/Z", pos.every((x) => Number.isFinite(x)), pos.map((x) => x.toFixed(1)).join(", "));
        const before = await ev("player.GetAngle Z");
        const target = Math.round(((Number((before.data as any)?.num) || 0) + 90) % 360);
        const r1 = await run(`player.SetAngle Z ${target}`);
        await sleep(100);
        const after = await ev("player.GetAngle Z");
        const got = Number((after.data as any)?.num);
        check(`run player.SetAngle Z ${target}, then eval GetAngle Z`, r1.ok && Math.abs(((got - target + 540) % 360) - 180) < 1, `before ${Number((before.data as any)?.num).toFixed(1)}, after ${got.toFixed(1)}`);
        // Found in game 2026-11-26: xNVSE's console interface reports success even for an unknown command, so
        // script.run can't flag a bad line. What we can check: it does no harm and the stage keeps answering.
        const bad = await run("thisisnotacommand 1 2 3");
        check("run of a bad line: no crash (console reports ok even for unknown commands)", bad.ev === "ack", `ok=${bad.ok}${bad.err ? " " + bad.err : ""}`);
        const bad2 = await ev("1 +");
        check("eval that doesn't compile fails cleanly", !bad2.ok, String(bad2.err));
        const alive = await ev("player");
        check("stage still answers after the bad lines", alive.ok, "");
        const us: number[] = [], rtt: number[] = [];
        for (let i = 0; i < 50; i++) {
          const t0 = performance.now();
          const r = await ev("player.GetPos X");
          rtt.push(performance.now() - t0);
          us.push(Number((r.data as any)?.us));
        }
        check("eval cost (cached), 50 calls", us.every(Number.isFinite), `in game median ${pct(us, 0.5)} us, max ${Math.max(...us)} us; round trip median ${pct(rtt, 0.5).toFixed(1)} ms, max ${Math.max(...rtt).toFixed(1)} ms`);
        const fails = res.filter((x) => !x[1]).length;
        console.log(`S-02a probe: ${res.length - fails}/${res.length} passed`);
        process.exitCode = fails ? 1 : 0;
        break;
      }
      case "watch": {
        link.on("event", (e: StageEvent) => { if (e.ev !== "hb" || has("hb")) console.log(JSON.stringify(e)); });
        link.on("stage.lost", (x) => console.log(`-- stage LOST ${JSON.stringify(x)}`));
        link.on("stage.found", () => console.log("-- stage found"));
        link.on("stage.restarted", (x) => console.log(`-- stage restarted ${JSON.stringify(x)}`));
        await new Promise(() => {});
        break;
      }
      case "lost": {
        const hb = await waitForStage(120_000);
        console.log(`stage up (boot ${hb.boot}); now kill the game (Task Manager > End task on FalloutNV.exe)`);
        let lastHbAt = Date.now();
        link.on("hb", () => { lastHbAt = Date.now(); });
            let bye: string | null = null;
        await new Promise<void>((r) => link.once("stage.lost", (x: { bye: string | null }) => { bye = x.bye; r(); }));
        console.log(`stage declared lost ${((Date.now() - lastHbAt) / 1000).toFixed(2)} s after its last heartbeat${bye ? ` (normal exit: ${bye})` : " (no stage.bye: crash/kill)"} (S-01: TECH_DIFF card within 3 s)`);
        break;
      }
      default:
        console.log("usage: node src/stage-cli.ts ping [--n 20] | hello | run <line> | eval <expr> | probe | watch [--hb] | lost   [--stage-dir <path>]");
    }
  } catch (err) {
    console.error(String((err as Error).message ?? err));
    process.exitCode = 1;
  } finally {
    if (cmd !== "watch") link.stop();
  }
}
void main();
