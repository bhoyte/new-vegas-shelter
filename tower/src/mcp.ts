// MCP (Model Context Protocol) server for Tower's tools: JSON-RPC 2.0 over HTTP POST /mcp ("Streamable HTTP"
// transport, answered with plain application/json; no server-sent stream, no sessions). Hand-written, no
// dependencies, like the rest of Tower. Methods: initialize, ping, tools/list, tools/call (+ notifications).
// Claude Code: `claude mcp add --transport http tower http://localhost:7078/mcp` (or the repo's .mcp.json).

import { Toolbox, ToolError, type ToolCtx } from "./tools.ts";

export const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "tower", title: "Tower (new-vegas-shelter)", version: "0.1.0" };
const INSTRUCTIONS =
  "Tower runs a chat-driven Fallout: New Vegas show. These tools read and drive the running game through the VaultStage " +
  "plugin (script.eval / script.run, ~30 ms a call), the camera, and the Vault database. Start with tower_brief. Game tools " +
  "fail while the game isn't running; the game only draws while it is the front window (camera moves and screenshots " +
  "need it in front, script evals answer either way). Runtime refs are named with BuildRef in expressions: use the expr " +
  "field game_refs_near returns. Findings belong in the repo's wiki (wiki/engine-facts.md), as observations.";

type Id = string | number | null;
interface Req { jsonrpc?: string; id?: Id; method?: string; params?: any }
export interface RpcResponse { jsonrpc: "2.0"; id: Id; result?: unknown; error?: { code: number; message: string; data?: unknown } }

const ok = (id: Id, result: unknown): RpcResponse => ({ jsonrpc: "2.0", id, result });
const fail = (id: Id, code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

/** One JSON-RPC message (or a batch). Returns null when nothing should be sent back (notifications only). */
export async function handleMcp(body: unknown, tools: Toolbox, ctx: ToolCtx, onCall?: (name: string, ok: boolean, ms: number) => void): Promise<RpcResponse | RpcResponse[] | null> {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => one(m, tools, ctx, onCall)))).filter((r): r is RpcResponse => !!r);
    return out.length ? out : null;
  }
  return one(body, tools, ctx, onCall);
}

async function one(m: unknown, tools: Toolbox, ctx: ToolCtx, onCall?: (name: string, ok: boolean, ms: number) => void): Promise<RpcResponse | null> {
  const r = (m ?? {}) as Req;
  const id: Id = r.id ?? null;
  const notification = r.id === undefined;
  if (r.jsonrpc !== "2.0" || typeof r.method !== "string") return notification ? null : fail(id, -32600, "invalid request");
  if (notification) return null; // notifications/initialized, notifications/cancelled: nothing to answer
  switch (r.method) {
    case "initialize": {
      const asked = String(r.params?.protocolVersion ?? "");
      return ok(id, {
        protocolVersion: MCP_VERSIONS.includes(asked) ? asked : MCP_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: tools.list(ctx.scopes).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description + (t.needsGame ? " Needs the game running." : ""),
          inputSchema: t.input,
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = String(r.params?.name ?? "");
      if (!tools.get(name) || !tools.list(ctx.scopes).some((t) => t.name === name)) return fail(id, -32602, `unknown tool: ${name}`);
      const t0 = Date.now();
      try {
        const res = await tools.call(name, r.params?.arguments ?? {}, ctx);
        onCall?.(name, true, Date.now() - t0);
        const content: unknown[] = [{ type: "text", text: res.data === undefined ? res.text : `${res.text}\n\n${JSON.stringify(res.data, null, 1)}` }];
        for (const im of res.images ?? []) content.push({ type: "image", data: im.base64, mimeType: im.mime });
        const out: Record<string, unknown> = { content, isError: false };
        if (res.data !== undefined && typeof res.data === "object" && res.data !== null && !Array.isArray(res.data)) out.structuredContent = res.data;
        return ok(id, out);
      } catch (err) {
        onCall?.(name, false, Date.now() - t0);
        // tool failures go back as results the model can read (MCP spec), not protocol errors
        const msg = err instanceof ToolError || err instanceof Error ? err.message : String(err);
        return ok(id, { content: [{ type: "text", text: msg }], isError: true });
      }
    }
  }
  return fail(id, -32601, `method not found: ${r.method}`);
}
