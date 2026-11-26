// Stage CLI (S-01): talk to VaultStage over the file bridge without the rest of Tower.
//
//   node src/stage-cli.ts ping [--n 20] [--gap-ms 250]   round-trip times for sys.ping (S-01: < 200 ms)
//   node src/stage-cli.ts hello                          sys.hello, prints stage.hello
//   node src/stage-cli.ts watch [--hb]                   print events as they arrive (heartbeats with --hb)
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
        console.log("usage: node src/stage-cli.ts ping [--n 20] | hello | watch [--hb] | lost   [--stage-dir <path>]");
    }
  } catch (err) {
    console.error(String((err as Error).message ?? err));
    process.exitCode = 1;
  } finally {
    if (cmd !== "watch") link.stop();
  }
}
void main();
