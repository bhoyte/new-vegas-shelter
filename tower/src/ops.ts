// Ops: Tower's built-in job runner (same folder protocol as tools/agent-runner.ps1).
//
//   .agent/queue/<job>.ps1   a job to run (claimed by renaming it into .agent/done/)
//   .agent/queue/<job>.stop  stop request for a running job
//   .agent/out/<job>.log     combined output, written by the job process itself
//   .agent/out/<job>.exit    exit code, written by the job process itself when it ends
//   .agent/out/<job>.pid     process id (written by Tower at launch)
//   .agent/tower-ops.json    heartbeat while Tower's runner is active
//
// Jobs are detached and write their own output, so they keep running and keep logging
// across a Tower restart. If the standalone runner (tools/agent-runner.ps1) is running,
// Tower stays passive so a job never runs twice.

import * as fs from "node:fs";
import * as path from "node:path";
import { spawn, execFile } from "node:child_process";

export interface JobInfo {
  name: string;
  status: "running" | "done" | "failed" | "stopped" | "unknown";
  exit: number | null;
  started: number | null; // ms
  ended: number | null;
  pid: number | null;
  logBytes: number;
}

const WIN = process.platform === "win32";
const JOB_EXT = WIN ? [".ps1"] : [".ps1", ".sh"];

export class Ops {
  readonly root: string;
  readonly agent: string;
  readonly queue: string;
  readonly out: string;
  readonly done: string;
  mode: "active" | "passive" = "active";
  private timer: NodeJS.Timeout | null = null;
  private started = new Date().toISOString();
  onChange: (() => void) | null = null;

  constructor(root: string) {
    this.root = root;
    this.agent = path.join(root, ".agent");
    this.queue = path.join(this.agent, "queue");
    this.out = path.join(this.agent, "out");
    this.done = path.join(this.agent, "done");
    for (const d of [this.agent, this.queue, this.out, this.done]) fs.mkdirSync(d, { recursive: true });
  }

  start() {
    this.timer = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Is the standalone PowerShell runner alive? (its heartbeat file is fresh) */
  standaloneRunnerAlive(): boolean {
    try {
      const st = fs.statSync(path.join(this.agent, "runner.json"));
      return Date.now() - st.mtimeMs < 4000;
    } catch {
      return false;
    }
  }

  /** Submit a job by content (used by the API; loopback-only there). */
  submit(name: string, script: string, kind: "ps1" | "sh" = "ps1"): string {
    const safe = name.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 60) || "job";
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
    const file = `${stamp}-${safe}.${kind}`;
    const tmp = path.join(this.agent, file + ".tmp");
    fs.writeFileSync(tmp, script, "utf8");
    fs.renameSync(tmp, path.join(this.queue, file));
    return path.basename(file, "." + kind);
  }

  requestStop(name: string) {
    fs.writeFileSync(path.join(this.queue, name + ".stop"), "");
  }

  list(limit = 60): JobInfo[] {
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.out);
    } catch {
      return [];
    }
    const names = new Set<string>();
    for (const f of files) {
      if (f.endsWith(".err.log")) continue;
      const m = f.match(/^(.*)\.(log|exit|pid)$/);
      if (m) names.add(m[1]);
    }
    const jobs = [...names].map((n) => this.info(n));
    jobs.sort((a, b) => (b.started ?? 0) - (a.started ?? 0));
    return jobs.slice(0, limit);
  }

  info(name: string): JobInfo {
    const p = (ext: string) => path.join(this.out, name + ext);
    const stat = (f: string) => {
      try {
        return fs.statSync(f);
      } catch {
        return null;
      }
    };
    const log = stat(p(".log"));
    const ex = stat(p(".exit"));
    const pidS = stat(p(".pid"));
    let exit: number | null = null;
    if (ex) {
      const raw = readText(p(".exit")).trim();
      exit = raw === "" ? 0 : Number(raw);
      if (Number.isNaN(exit)) exit = null;
    }
    let pid: number | null = null;
    if (pidS) pid = Number(readText(p(".pid")).trim()) || null;
    let status: JobInfo["status"] = "unknown";
    if (ex) status = exit === 0 ? "done" : exit === -9 ? "stopped" : "failed";
    else if (pid && alive(pid)) status = "running";
    else if (pid && pidS && Date.now() - pidS.mtimeMs < 8000) status = "running"; // still starting up
    else if (pid) status = "failed"; // process gone without writing an exit code
    const started = pidS?.mtimeMs ?? log?.birthtimeMs ?? null;
    return { name, status, exit, started, ended: ex?.mtimeMs ?? null, pid, logBytes: log?.size ?? 0 };
  }

  /** Last `bytes` of a job log, decoded (UTF-8, with BOM handling; UTF-16 from older runs too). */
  tail(name: string, bytes = 64_000): string {
    const f = path.join(this.out, name.replace(/[\\/]/g, "") + ".log");
    if (!fs.existsSync(f)) return "";
    const size = fs.statSync(f).size;
    const start = Math.max(0, size - bytes);
    const fd = fs.openSync(f, "r");
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    let text = decode(buf);
    const err = path.join(this.out, name + ".err.log");
    if (fs.existsSync(err) && fs.statSync(err).size > 0) text += "\n--- stderr ---\n" + decode(fs.readFileSync(err));
    return text;
  }

  // ---------------------------------------------------------------------------
  private tick() {
    const passive = this.standaloneRunnerAlive();
    const mode = passive ? "passive" : "active";
    if (mode !== this.mode) {
      this.mode = mode;
      this.onChange?.();
    }
    if (passive) return;
    try {
      fs.writeFileSync(path.join(this.agent, "tower-ops.json"), JSON.stringify({ pid: process.pid, started: this.started, now: new Date().toISOString() }));
    } catch {
      /* non-fatal */
    }
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(this.queue).sort();
    } catch {
      return;
    }
    for (const f of entries) {
      const ext = path.extname(f);
      if (ext === ".stop") {
        const name = path.basename(f, ".stop");
        safeUnlink(path.join(this.queue, f));
        this.kill(name);
        continue;
      }
      if (!JOB_EXT.includes(ext)) continue;
      const name = path.basename(f, ext);
      const claimed = path.join(this.done, f);
      try {
        fs.renameSync(path.join(this.queue, f), claimed); // atomic claim
      } catch {
        continue; // someone else took it
      }
      this.launch(name, claimed, ext);
    }
  }

  private launch(name: string, script: string, ext: string) {
    const log = path.join(this.out, name + ".log");
    const exit = path.join(this.out, name + ".exit");
    const pidFile = path.join(this.out, name + ".pid");
    for (const f of [exit, pidFile, path.join(this.out, name + ".err.log")]) safeUnlink(f);
    fs.writeFileSync(log, "");

    // Launcher errors (e.g. PowerShell failing to start the job) land in <job>.err.log.
    const errFd = fs.openSync(path.join(this.out, name + ".err.log"), "a");
    let child;
    if (ext === ".ps1") {
      const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
      const wrapper = path.join(this.done, name + ".wrap.ps1");
      fs.writeFileSync(wrapper, [
        `Set-Content -Path ${q(pidFile)} -Value $PID`,
        `$PSDefaultParameterValues['Out-File:Encoding'] = 'utf8'`,
        `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + $env:Path`,
        `$env:CP_ROOT = ${q(this.root)}`,
        `Set-Location ${q(this.root)}`,
        `$code = 0`,
        `try {`,
        `    & ${q(script)} *>> ${q(log)}`,
        `    $ok = $?`,
        `    if ($LASTEXITCODE) { $code = $LASTEXITCODE } elseif (-not $ok) { $code = 1 }`,
        `} catch {`,
        `    ($_ | Out-String) | Out-File -Append ${q(log)}`,
        `    $code = 1`,
        `}`,
        `Set-Content -Path ${q(exit)} -Value $code`,
        ``,
      ].join("\r\n"), "utf8");
      if (WIN) {
        // Windows PowerShell 5.1 hangs without a console, and Node's detached children get none.
        // `start /min` gives the job its own console (minimized, no focus steal, hidden at once)
        // and lets it outlive Tower. The wrapper writes its real PID into <job>.pid.
        const line = `start "" /min powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${wrapper}"`;
        child = spawn("cmd.exe", ["/d", "/s", "/c", `"${line}"`], {
          cwd: this.root, detached: true, stdio: ["ignore", errFd, errFd], windowsHide: true, windowsVerbatimArguments: true,
        });
      } else {
        child = spawn("pwsh", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", wrapper], {
          cwd: this.root, detached: true, stdio: ["ignore", errFd, errFd],
        });
      }
    } else {
      const sh = `cd "${this.root}"; export CP_ROOT="${this.root}"; bash "${script}" >> "${log}" 2>&1; echo $? > "${exit}"`;
      child = spawn("bash", ["-c", sh], { cwd: this.root, detached: true, stdio: ["ignore", errFd, errFd] });
    }
    fs.closeSync(errFd);
    child.on("error", (err) => {
      fs.appendFileSync(log, `\n[tower ops] failed to start: ${String(err)}\n`);
      fs.writeFileSync(exit, "127");
    });
    if (child.pid && !fs.existsSync(pidFile)) fs.writeFileSync(pidFile, String(child.pid));
    child.unref();
    console.log(`[ops] start ${name} (pid ${child.pid})`);
    this.onChange?.();
  }

  private kill(name: string) {
    const info = this.info(name);
    if (!info.pid || info.status !== "running") return;
    if (WIN) execFile("taskkill.exe", ["/PID", String(info.pid), "/T", "/F"], () => {});
    else {
      try {
        process.kill(-info.pid, "SIGKILL");
      } catch {
        try { process.kill(info.pid, "SIGKILL"); } catch { /* gone */ }
      }
    }
    fs.writeFileSync(path.join(this.out, name + ".exit"), "-9");
    console.log(`[ops] stopped ${name}`);
    this.onChange?.();
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}
function safeUnlink(f: string) {
  try {
    fs.unlinkSync(f);
  } catch {
    /* fine */
  }
}
function readText(f: string): string {
  try {
    return decode(fs.readFileSync(f));
  } catch {
    return "";
  }
}
function decode(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8");
  // heuristic: lots of NULs → UTF-16LE without BOM (a tail read can cut the BOM off)
  let nul = 0;
  for (let i = 1; i < Math.min(buf.length, 400); i += 2) if (buf[i] === 0) nul++;
  if (buf.length > 20 && nul > Math.min(buf.length, 400) / 4) return buf.toString("utf16le");
  return buf.toString("utf8");
}
