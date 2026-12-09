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
  if (cmd == "scene.snapshot") {
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.snapshot) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    const json::Value* detArg = args ? args->get("detect") : nullptr;
    bool withDetect = !detArg || detArg->type != json::Value::Bool || detArg->b;
    SnapshotResult r;
    std::string err;
    double t0 = clock_.sinceBoot();
    bool ok = scripts.snapshot(withDetect, r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    auto hex = [](unsigned id) {
      if (!id) return std::string("null");
      char b[16];
      std::snprintf(b, sizeof b, "\"%08X\"", id);
      return std::string(b);
    };
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    std::string actors = "[";
    for (size_t i = 0; i < r.actors.size(); i++) {
      const SnapshotActor& a = r.actors[i];
      if (i) actors += ",";
      actors += "{\"form_id\":" + hex(a.formId) + ",\"form_type\":" + std::to_string(a.formType) +
                ",\"base_id\":" + hex(a.baseId) + ",\"cell_id\":" + hex(a.cellId) +
                ",\"pos\":[" + fnum(a.x) + "," + fnum(a.y) + "," + fnum(a.z) + "],\"heading\":" + fnum(a.heading) +
                ",\"life_state\":" + std::to_string(a.lifeState) + ",\"dead\":" + (a.dead ? "true" : "false") +
                ",\"in_combat\":" + (a.inCombat ? "true" : "false") + ",\"combat_target\":" + hex(a.combatTarget) +
                ",\"killer\":" + hex(a.killer) + ",\"weapon_drawn\":" + (a.weaponDrawn ? "true" : "false") +
                ",\"sit_sleep\":" + std::to_string(a.sitSleep) + ",\"package_id\":" + hex(a.packageId) +
                ",\"sneaking\":" + (a.sneaking ? "true" : "false") +
                ",\"hp\":" + fnum(a.hp) + ",\"hp_max\":" + fnum(a.hpMax) +
                ",\"perception\":" + fnum(a.perception) + ",\"sneak\":" + fnum(a.sneak) +
                ",\"limbs\":[" + fnum(a.limbs[0]) + "," + fnum(a.limbs[1]) + "," + fnum(a.limbs[2]) + "," +
                fnum(a.limbs[3]) + "," + fnum(a.limbs[4]) + "," + fnum(a.limbs[5]) + "],\"dead_seen\":[";
      for (size_t k = 0; k < a.deadSeen.size(); k++) { if (k) actors += ","; actors += hex(a.deadSeen[k]); }
      actors += "],\"detected\":[";
      for (size_t k = 0; k < a.detected.size(); k++) {
        const DetectEntry& d = a.detected[k];
        if (k) actors += ",";
        actors += "{\"form_id\":" + hex(d.formId) + ",\"level\":" + std::to_string(d.level) + ",\"value\":" +
                  std::to_string(d.value) + ",\"pos\":[" + fnum(d.x) + "," + fnum(d.y) + "," + fnum(d.z) +
                  "],\"time\":" + fnum(d.time) + ",\"los\":" + (d.los ? "true" : "false") + "}";
      }
      actors += "]}";
    }
    actors += "]";
    std::string data = "{\"us\":" + std::to_string(us) + ",\"count\":" + std::to_string(r.actors.size()) +
                       ",\"actors\":" + actors + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "snapshot failed" : err, ok ? data : ""));
    return out;
  }
  if (cmd == "line.follow") {
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.lineFollow) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    std::string tile = args ? args->getStr("tile") : "";
    std::string actorHex = args ? args->getStr("actor") : "";
    if (tile.empty() || actorHex.empty()) { out.push_back(ack(sid, seq, cmd, false, "args.tile and args.actor required")); return out; }
    unsigned long aid = std::strtoul(actorHex.c_str(), nullptr, 16);
    if (!aid) { out.push_back(ack(sid, seq, cmd, false, "invalid args.actor hex id")); return out; }
    LineFollowSpec sp;
    sp.tile = tile;
    sp.actorId = (unsigned)aid;
    sp.headZ = (float)(args ? args->getNum("head_z", 140.0) : 140.0);
    sp.uiW = (float)(args ? args->getNum("ui_w", 1706.67) : 1706.67);
    sp.uiH = (float)(args ? args->getNum("ui_h", 960.0) : 960.0);
    sp.wrapW = (float)(args ? args->getNum("wrap_w", 420.0) : 420.0);
    sp.tileH = (float)(args ? args->getNum("tile_h", 36.0) : 36.0);
    sp.gap = (float)(args ? args->getNum("gap", 8.0) : 8.0);
    sp.ms = (long long)(args ? args->getNum("ms", 5000.0) : 5000.0);
    LineFollowResult r;
    std::string err;
    bool ok = scripts.lineFollow(sp, r, err);
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    std::string data = std::string("{\"following\":true,\"on_screen\":") + (r.onScreen ? "true" : "false") +
                       ",\"x\":" + fnum(r.x) + ",\"y\":" + fnum(r.y) + ",\"sx\":" + fnum(r.sx) +
                       ",\"sy\":" + fnum(r.sy) + ",\"sz\":" + fnum(r.sz) +
                       (r.why.empty() ? std::string() : ",\"why\":" + json::quote(r.why)) + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "line.follow failed" : err, ok ? data : ""));
    return out;
  }
  if (cmd == "line.clear") {
    if (!scripts.lineClear) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    std::string tile = args ? args->getStr("tile") : "";
    const json::Value* hid = args ? args->get("hidden") : nullptr;
    bool hasHidden = hid && hid->type == json::Value::Bool;
    bool hidden = hasHidden && hid->b;
    std::string err;
    bool ok = scripts.lineClear(tile, hasHidden, hidden, err);
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "line.clear failed" : err, "{\"ok\":true}"));
    return out;
  }
  if (cmd == "nav.cover") {
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.navCover) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    NavCoverSpec sp;
    std::string actorHex = args ? args->getStr("actor") : "";
    if (!actorHex.empty()) sp.actorId = (unsigned)std::strtoul(actorHex.c_str(), nullptr, 16);
    sp.x = (float)(args ? args->getNum("x", 0.0) : 0.0);
    sp.y = (float)(args ? args->getNum("y", 0.0) : 0.0);
    sp.z = (float)(args ? args->getNum("z", 0.0) : 0.0);
    sp.radius = (float)(args ? args->getNum("radius", 800.0) : 800.0);
    if (sp.radius < 64.f) sp.radius = 64.f;
    if (sp.radius > 4000.f) sp.radius = 4000.f;
    sp.maxSpots = (int)(args ? args->getNum("max", 8.0) : 8.0);
    if (sp.maxSpots < 1) sp.maxSpots = 1;
    if (sp.maxSpots > 24) sp.maxSpots = 24;
    if (args && args->get("threat_x") && args->get("threat_y")) {
      sp.hasThreat = true;
      sp.threatX = (float)args->getNum("threat_x", 0.0);
      sp.threatY = (float)args->getNum("threat_y", 0.0);
    }
    NavCoverResult r;
    std::string err;
    double t0 = clock_.sinceBoot();
    bool ok = scripts.navCover(sp, r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    auto uhex = [](unsigned v) { char b[16]; std::snprintf(b, sizeof b, "\"0x%08X\"", v); return std::string(b); };
    std::string spots = "[";
    for (size_t i = 0; i < r.spots.size(); i++) {
      const auto& s = r.spots[i];
      if (i) spots += ",";
      spots += "{\"pos\":[" + fnum(s.x) + "," + fnum(s.y) + "," + fnum(s.z) + "],\"dist\":" + fnum(s.dist) +
               ",\"flags\":" + uhex(s.flags) + ",\"cover_bits\":" + uhex(s.coverBits) +
               ",\"edge_dir\":[" + fnum(s.edgeDirX) + "," + fnum(s.edgeDirY) + "]" +
               ",\"faces_threat\":" + (s.facesThreat ? "true" : "false") + "}";
    }
    spots += "]";
    std::string data = "{\"us\":" + std::to_string(us) + ",\"on_navmesh\":" + (r.onNavMesh ? "true" : "false") +
                       ",\"tri\":" + std::to_string(r.triIndex) + ",\"flags\":" + uhex(r.flags) +
                       ",\"cover_bits\":" + uhex(r.coverBits) + ",\"has_cover\":" + (r.coverBits ? "true" : "false") +
                       ",\"water\":" + (r.water ? "true" : "false") + ",\"preferred\":" + (r.preferred ? "true" : "false") +
                       ",\"no_large\":" + (r.noLarge ? "true" : "false") +
                       ",\"navmeshes\":" + std::to_string(r.navmeshesChecked) + ",\"spots\":" + spots + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "nav.cover failed" : err, ok ? data : ""));
    return out;
  }
  if (cmd == "nav.path") {
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.navPath) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    const json::Value* fv = args ? args->get("from") : nullptr;
    const json::Value* tv = args ? args->get("to") : nullptr;
    if (!fv || fv->type != json::Value::Arr || fv->arr.size() < 3 ||
        !tv || tv->type != json::Value::Arr || tv->arr.size() < 3) {
      out.push_back(ack(sid, seq, cmd, false, "args.from[3] and args.to[3] required"));
      return out;
    }
    NavPathSpec sp;
    sp.fromX = (float)fv->arr[0].num; sp.fromY = (float)fv->arr[1].num; sp.fromZ = (float)fv->arr[2].num;
    sp.toX = (float)tv->arr[0].num; sp.toY = (float)tv->arr[1].num; sp.toZ = (float)tv->arr[2].num;
    sp.maxNodes = (int)(args ? args->getNum("max_nodes", 4096.0) : 4096.0);
    if (sp.maxNodes < 64) sp.maxNodes = 64;
    if (sp.maxNodes > 16384) sp.maxNodes = 16384;
    NavPathResult r;
    std::string err;
    double t0 = clock_.sinceBoot();
    bool ok = scripts.navPath(sp, r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    std::string wps = "[";
    for (size_t i = 0; i < r.waypoints.size(); i++) {
      if (i) wps += ",";
      wps += "[" + fnum(r.waypoints[i].x) + "," + fnum(r.waypoints[i].y) + "," + fnum(r.waypoints[i].z) + "]";
    }
    wps += "]";
    std::string data = "{\"us\":" + std::to_string(us) + ",\"reachable\":" + (r.reachable ? "true" : "false") +
                       ",\"reason\":" + json::quote(r.reason) + ",\"dist\":" + fnum(r.dist) +
                       ",\"hops\":" + std::to_string(r.hops) + ",\"water_crossed\":" + (r.waterCrossed ? "true" : "false") +
                       ",\"navmeshes\":" + std::to_string(r.navmeshesUsed) + ",\"waypoints\":" + wps + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "nav.path failed" : err, ok ? data : ""));
    return out;
  }
  if (cmd == "combat.cover") {
    if (state == "LOADING") { out.push_back(ack(sid, seq, cmd, false, "loading")); return out; }
    if (!scripts.combatCover) { out.push_back(ack(sid, seq, cmd, false, "unsupported")); return out; }
    CombatCoverResult r;
    std::string err;
    double t0 = clock_.sinceBoot();
    bool ok = scripts.combatCover(r, err);
    long long us = (long long)((clock_.sinceBoot() - t0) * 1e6);
    auto hex = [](unsigned id) { char b[16]; std::snprintf(b, sizeof b, "\"%08X\"", id); return std::string(b); };
    auto fnum = [](float f) { return f == f && f < 3e38f && f > -3e38f ? json::num(f) : std::string("null"); };
    static const char* kProcNames[] = {"attack_ranged", "attack_melee", "attack_grenade", "attack_low", "evade",
                                       "switch_weapon", "move_to_location", "be_in_cover", "activate_object",
                                       "hide_from_target", "search", "use_combat_item"};
    static const char* kCovNames[] = {"initializing", "waiting_behind_cover", "moving_out", "waiting_out_of_cover",
                                      "firing_out_of_cover", "moving_in", "moving_in_and_rotate", "holding_ground"};
    std::string acts = "[";
    for (size_t i = 0; i < r.actors.size(); i++) {
      const auto& a = r.actors[i];
      if (i) acts += ",";
      std::string pn = (a.procType >= 0 && a.procType < 12) ? kProcNames[a.procType] : "none";
      acts += "{\"form_id\":" + hex(a.formId) + ",\"proc_type\":" + std::to_string(a.procType) +
              ",\"procedure\":" + json::quote(pn);
      if (a.coverState >= 0 && a.coverState < 8) {
        acts += ",\"cover_state\":" + json::quote(kCovNames[a.coverState]);
      }
      if (a.hasCoverPos) {
        acts += ",\"cover_pos\":[" + fnum(a.coverX) + "," + fnum(a.coverY) + "," + fnum(a.coverZ) + "]" +
                ",\"fire_pos\":[" + fnum(a.fireX) + "," + fnum(a.fireY) + "," + fnum(a.fireZ) + "]";
      }
      acts += "}";
    }
    acts += "]";
    std::string data = "{\"us\":" + std::to_string(us) + ",\"reserved_count\":" + std::to_string(r.reservedCount) +
                       ",\"actors\":" + acts + "}";
    out.push_back(ack(sid, seq, cmd, ok, err.empty() ? "combat.cover failed" : err, ok ? data : ""));
    return out;
  }
  out.push_back(ack(sid, seq, cmd, false, "unknown_command"));
  return out;
}

}  // namespace vs
