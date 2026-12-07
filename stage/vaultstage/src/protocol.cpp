#include "protocol.h"

#include "json.h"

namespace vs {

int VirtualKey(const std::string& n) {
  if (n.size() == 1 && n[0] >= 'A' && n[0] <= 'Z') return n[0];
  if (n.size() == 1 && n[0] >= '0' && n[0] <= '9') return n[0];
  if (n.size() >= 2 && n.size() <= 3 && n[0] == 'F') {
    int k = std::atoi(n.c_str() + 1);
    if (k >= 1 && k <= 12) return 0x70 + k - 1;
  }
  if (n.rfind("Numpad", 0) == 0 && n.size() == 7 && n[6] >= '0' && n[6] <= '9') return 0x60 + (n[6] - '0');
  static const struct { const char* name; int vk; } kNamed[] = {
      {"Home", 0x24}, {"End", 0x23}, {"Insert", 0x2D}, {"Delete", 0x2E}, {"PageUp", 0x21}, {"PageDown", 0x22},
      {"Backslash", 0xDC}, {"Tilde", 0xC0}};
  for (auto& k : kNamed) if (n == k.name) return k.vk;
  return 0;
}

std::string Stage::event(const std::string& ev, const std::string& fields) {
  std::string o = "{\"ev\":" + json::quote(ev) + ",\"n\":" + std::to_string(++n_) + ",\"boot\":" + json::quote(boot_) +
                  ",\"t\":" + json::num(clock_.sinceBoot()) + ",\"ts\":" + std::to_string(clock_.unixMs());
  if (!fields.empty()) o += "," + fields;
  return o + "}";
}

std::string Stage::world(const WorldEvent& w) {
  auto hex = [](unsigned id) {
    if (!id) return std::string("null");
    char b[16];
    std::snprintf(b, sizeof b, "\"%08X\"", id);
    return std::string(b);
  };
  auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
  switch (w.kind) {
    case WorldEvent::Said:
      return event("npc.said", "\"text\":" + json::quote(w.text) + ",\"voice\":" + json::quote(w.voice) +
                                   ",\"emotion\":" + std::to_string(w.emotion) + ",\"emotion_value\":" +
                                   std::to_string(w.emotionValue) + ",\"response\":" + std::to_string(w.response) +
                                   ",\"speaker\":" + hex(w.form));
    case WorldEvent::Subtitle:
      return event("world.subtitle", "\"text\":" + json::quote(w.text) + ",\"target\":" + hex(w.form) + ",\"pos\":[" +
                                         fnum(w.x) + "," + fnum(w.y) + "," + fnum(w.z) + "]");
    case WorldEvent::Dying: return event("actor.dying", "\"form_id\":" + hex(w.form));
    case WorldEvent::Process:
      return event("actor.process", "\"form_id\":" + hex(w.form) + ",\"old\":" + std::to_string(w.oldLevel) +
                                        ",\"new\":" + std::to_string(w.newLevel));
    case WorldEvent::Game:  // 0.6.0: world.fire / world.hit / world.open / world.close / world.combat / world.death
      return event("world." + w.game, "\"source\":" + hex(w.form) + ",\"other\":" + hex(w.other) + ",\"pos\":[" +
                                          fnum(w.x) + "," + fnum(w.y) + "," + fnum(w.z) + "]" +
                                          (w.game == "noise" ? ",\"action\":" + std::to_string(w.action) + ",\"type\":" +
                                                                   std::to_string(w.noiseType) + ",\"stamp\":" + fnum(w.stamp)
                                                             : std::string()));
  }
  return event("world.unknown");
}

std::string Stage::ack(const std::string& sid, long long seq, const std::string& cmd, bool ok, const std::string& err,
                       const std::string& dataJson) {
  std::string f = "\"sid\":" + json::quote(sid) + ",\"seq\":" + std::to_string(seq) + ",\"cmd\":" + json::quote(cmd) +
                  ",\"ok\":" + (ok ? "true" : "false");
  if (!ok) f += ",\"err\":" + json::quote(err);
  if (!dataJson.empty()) f += ",\"data\":" + dataJson;
  return event("ack", f);
}

std::string Stage::heartbeat(double fps) {
  std::string f = "\"state\":" + json::quote(state) + ",\"fps\":" + json::num((double)(long long)(fps * 10 + 0.5) / 10) +
                  ",\"last_seq\":" + std::to_string(lastSeqAny_);
  if (!lastError.empty()) f += ",\"err\":" + json::quote(lastError);
  return event("hb", f);
}

std::string Stage::stalledBeat(long long stalledMs) {
  return event("hb", "\"state\":" + json::quote(state) + ",\"fps\":0,\"last_seq\":" + std::to_string(lastSeqAny_) +
                         ",\"stalled_ms\":" + std::to_string(stalledMs));
}

std::string Stage::hello() {
  std::string p = "[";
  for (size_t i = 0; i < plugins.size(); i++) { if (i) p += ","; p += json::quote(plugins[i]); }
  p += "]";
  return event("stage.hello", "\"protocol\":" + std::to_string(kProtocol) + ",\"state\":" + json::quote(state) +
                                  ",\"game\":\"fnv\",\"exe\":\"1.4.0.525\",\"vaultstage\":" + json::quote(kVersion) +
                                  ",\"plugins\":" + p);
}

std::vector<std::string> Stage::onCommand(const std::string& line) {
  std::vector<std::string> out;
  json::Value v;
  if (!json::Parser(line).parse(v) || v.type != json::Value::Obj) {
    lastError = "bad command line (not a JSON object)";
    out.push_back(event("error", "\"code\":\"bad_json\",\"detail\":" + json::quote(line.substr(0, 200))));
    return out;
  }
  std::string sid = v.getStr("sid"), cmd = v.getStr("cmd");
  long long seq = (long long)v.getNum("seq", -1);
  if (sid.empty() || cmd.empty() || seq < 0) {
    out.push_back(event("error", "\"code\":\"bad_envelope\",\"detail\":\"sid, seq and cmd are required\""));
    return out;
  }
  // seq <= last seen for this sid is a replay (Tower restarted the same session, or a re-read): ignore silently
  auto it = lastSeq_.find(sid);
  if (it != lastSeq_.end() && seq <= it->second) return out;
  lastSeq_[sid] = seq;
  lastSeqAny_ = seq;

  double expires = v.getNum("expires", 0);
  if (expires > 0 && expires * 1000.0 < (double)clock_.unixMs()) {
    out.push_back(ack(sid, seq, cmd, false, "expired"));
    return out;
  }
  std::string expect = v.getStr("expect_state");
  if (!expect.empty() && expect != state) {
    out.push_back(ack(sid, seq, cmd, false, "wrong_state: expected " + expect + ", stage is " + state));
    return out;
  }
  const json::Value* args = v.get("args");
  if (cmd == "sys.ping") {
    std::string echo = args && args->get("echo") ? json::dump(*args->get("echo")) : "null";
    out.push_back(ack(sid, seq, cmd, true, "", "{\"echo\":" + echo + ",\"state\":" + json::quote(state) + "}"));
    out.push_back(event("pong", "\"echo\":" + echo));
    return out;
  }
  if (cmd == "sys.hello") {
    out.push_back(ack(sid, seq, cmd, true, ""));
    out.push_back(hello());
    return out;
  }
  if (cmd == "input.watch") {
    std::vector<std::string> keys;
    const json::Value* arr = args ? args->get("keys") : nullptr;
    if (arr && arr->type == json::Value::Arr)
      for (auto& k : arr->arr) {
        if (k.type != json::Value::Str || !VirtualKey(k.str)) { out.push_back(ack(sid, seq, cmd, false, "unknown key: " + (k.type == json::Value::Str ? k.str : std::string("?")))); return out; }
        keys.push_back(k.str);
      }
    watchKeys = keys;
    std::string list = "[";
    for (size_t i = 0; i < keys.size(); i++) { if (i) list += ","; list += json::quote(keys[i]); }
    out.push_back(ack(sid, seq, cmd, true, "", "{\"keys\":" + list + "]}"));
    return out;
  }
  if (cmd == "mem.trace") {
    const json::Value* on = args ? args->get("on") : nullptr;
    const json::Value* fr = args ? args->get("frames") : nullptr;
    if (!on || on->type != json::Value::Bool) { out.push_back(ack(sid, seq, cmd, false, "args.on (true/false) required")); return out; }
    memTrace = on->b;
    memTraceFrames = !fr || fr->type != json::Value::Bool || fr->b;
    const json::Value* cm = args ? args->get("commands") : nullptr;
    memTraceCommands = !cm || cm->type != json::Value::Bool || cm->b;
    out.push_back(ack(sid, seq, cmd, true, "", std::string("{\"on\":") + (memTrace ? "true" : "false") + ",\"frames\":" + (memTraceFrames ? "true" : "false") + ",\"commands\":" + (memTraceCommands ? "true" : "false") + "}"));
    return out;
  }
  if (cmd == "script.run" || cmd == "script.eval") {
    bool isRun = cmd == "script.run";
    std::string text = args ? args->getStr(isRun ? "line" : "expr") : "";
    if (text.empty()) { out.push_back(ack(sid, seq, cmd, false, isRun ? "args.line required" : "args.expr required")); return out; }
    if (text.size() > 4000) { out.push_back(ack(sid, seq, cmd, false, "too long (4000 chars max)")); return out; }
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (isRun ? !scripts.run : !scripts.eval) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    std::string err;
    double t0 = clock_.sinceBoot();
    if (isRun) {
      bool ok = scripts.run(text, err);
      std::string data = "{\"us\":" + std::to_string((long long)((clock_.sinceBoot() - t0) * 1e6)) + "}";
      out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "run failed" : err, data));
      return out;
    }
    EvalResult r;
    bool ok = scripts.eval(text, r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    std::string data = "{\"us\":" + std::to_string(us);
    static const char* kTypes[] = {"invalid", "number", "form", "string", "array"};
    data += ",\"type\":" + json::quote(r.type >= 0 && r.type <= 4 ? kTypes[r.type] : "unknown");
    if (r.type == 1) data += ",\"num\":" + json::num(r.num);
    if (r.type == 2) {
      char hex[16];
      std::snprintf(hex, sizeof hex, "%08X", r.formId);
      data += ",\"form_id\":\"" + std::string(hex) + "\",\"form_type\":" + std::to_string(r.formType);
      if (r.addr) { char ad[16]; std::snprintf(ad, sizeof ad, "%08X", r.addr); data += ",\"addr\":\"" + std::string(ad) + "\""; }
    }
    if (r.type == 3) data += ",\"str\":" + json::quote(r.str);
    data += "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "eval failed" : err, data));
    return out;
  }
  if (cmd == "npc.detection") {
    std::string expr = args ? args->getStr("expr") : "";
    if (expr.empty()) { out.push_back(ack(sid, seq, cmd, false, "args.expr required")); return out; }
    if (expr.size() > 400) { out.push_back(ack(sid, seq, cmd, false, "too long (400 chars max)")); return out; }
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.detect) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    DetectResult r;
    std::string err;
    double t0 = clock_.sinceBoot();
    bool ok = scripts.detect(expr, r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    // engine memory can hold anything: a NaN or infinity becomes null, never invalid JSON
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    auto list = [&](const std::vector<DetectEntry>& es) {
      std::string s = "[";
      for (size_t i = 0; i < es.size(); i++) {
        const DetectEntry& e = es[i];
        char hex[16];
        std::snprintf(hex, sizeof hex, "%08X", e.formId);
        if (i) s += ",";
        s += "{\"form_id\":\"" + std::string(hex) + "\",\"level\":" + std::to_string(e.level) + ",\"value\":" +
             std::to_string(e.value) + ",\"pos\":[" + fnum(e.x) + "," + fnum(e.y) + "," + fnum(e.z) +
             "],\"time\":" + fnum(e.time) + ",\"los\":" + (e.los ? "true" : "false") + "}";
      }
      return s + "]";
    };
    std::string data = "{\"us\":" + std::to_string(us) + ",\"process\":" + std::to_string(r.process) +
                       ",\"detected\":" + list(r.detected) + ",\"detecting\":" + list(r.detecting) + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "detection failed" : err, ok ? data : ""));
    return out;
  }
  out.push_back(ack(sid, seq, cmd, false, "unknown_command"));
  return out;
}

}  // namespace vs
