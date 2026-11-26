#include "protocol.h"

#include "json.h"

namespace vs {

std::string Stage::event(const std::string& ev, const std::string& fields) {
  std::string o = "{\"ev\":" + json::quote(ev) + ",\"n\":" + std::to_string(++n_) + ",\"boot\":" + json::quote(boot_) +
                  ",\"t\":" + json::num(clock_.sinceBoot()) + ",\"ts\":" + std::to_string(clock_.unixMs());
  if (!fields.empty()) o += "," + fields;
  return o + "}";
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
  out.push_back(ack(sid, seq, cmd, false, "unknown_command"));
  return out;
}

}  // namespace vs
