// Native tests for the protocol layer (no game): build\protocol_test.exe, run by tools\build-vaultstage.cmd.
#include <cstdio>
#include <limits>
#include <string>
#include <vector>

#include "json.h"
#include "protocol.h"

static int g_fail = 0, g_pass = 0;
#define CHECK(cond)                                                    \
  do {                                                                 \
    if (cond) g_pass++;                                                \
    else { g_fail++; std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond); } \
  } while (0)

static json::Value parse(const std::string& s) {
  json::Value v;
  bool ok = json::Parser(s).parse(v);
  if (!ok) std::printf("  (parse failed: %s)\n", s.c_str());
  return v;
}

int main() {
  long long now = 1795000000000LL;  // ms
  double since = 0;
  vs::Stage st("b00t1d00", vs::Clock{[&] { return now; }, [&] { return since; }});

  // json round trip, escapes, unicode, nesting
  {
    json::Value v = parse(R"({"a":"x\"y\\z\né😀","b":[1,2.5,-3e2,true,null],"c":{"d":{}}})");
    CHECK(v.getStr("a") == "x\"y\\z\n\xC3\xA9\xF0\x9F\x98\x80");
    CHECK(v.get("b") && v.get("b")->arr.size() == 5 && v.get("b")->arr[2].num == -300);
    CHECK(json::dump(*v.get("b")) == "[1,2.5,-300,true,null]");
    json::Value bad;
    CHECK(!json::Parser("{\"a\":1,}").parse(bad));
    CHECK(!json::Parser("{\"a\":1} junk").parse(bad));
    CHECK(!json::Parser("{\"a\":\"unterminated}").parse(bad));
    CHECK(json::quote("a\x01") == "\"a\\u0001\"");
  }

  // envelope: ev, n increasing, boot, t, ts
  {
    since = 1.5;
    json::Value e = parse(st.hello());
    CHECK(e.getStr("ev") == "stage.hello");
    CHECK(e.getNum("n") == 1);
    CHECK(e.getStr("boot") == "b00t1d00");
    CHECK(e.getNum("t") == 1.5);
    CHECK(e.getNum("ts") == (double)now);
    CHECK(e.getNum("protocol") == 3);
    CHECK(e.getStr("state") == "BOOT");
    CHECK(e.getStr("game") == "fnv");
  }

  // sys.ping: ack (ok, echo, state) then pong
  {
    auto out = st.onCommand(R"({"sid":"s1","seq":1,"cmd":"sys.ping","args":{"echo":{"k":[1,"two"]}},"expires":1795000010})");
    CHECK(out.size() == 2);
    json::Value a = parse(out[0]);
    CHECK(a.getStr("ev") == "ack" && a.getStr("sid") == "s1" && a.getNum("seq") == 1 && a.getStr("cmd") == "sys.ping");
    CHECK(a.get("ok") && a.get("ok")->b);
    CHECK(a.get("data") && json::dump(*a.get("data")->get("echo")) == R"({"k":[1,"two"]})");
    CHECK(parse(out[1]).getStr("ev") == "pong");
    CHECK(st.lastSeq() == 1);
  }

  // replay of an old seq: ignored; a new sid starts its own sequence
  {
    CHECK(st.onCommand(R"({"sid":"s1","seq":1,"cmd":"sys.ping"})").empty());
    CHECK(st.onCommand(R"({"sid":"s1","seq":0,"cmd":"sys.ping"})").empty());
    CHECK(st.onCommand(R"({"sid":"s2","seq":1,"cmd":"sys.ping"})").size() == 2);
  }

  // expired, wrong state, unknown command, bad input
  {
    auto e = st.onCommand(R"({"sid":"s1","seq":2,"cmd":"sys.ping","expires":1794999999})");
    CHECK(e.size() == 1 && parse(e[0]).getStr("err") == "expired" && !parse(e[0]).get("ok")->b);
    auto w = st.onCommand(R"({"sid":"s1","seq":3,"cmd":"sys.ping","expect_state":"VAULT"})");
    CHECK(w.size() == 1 && parse(w[0]).getStr("err").find("wrong_state") == 0);
    st.state = "VAULT";
    CHECK(st.onCommand(R"({"sid":"s1","seq":4,"cmd":"sys.ping","expect_state":"VAULT"})").size() == 2);
    auto u = st.onCommand(R"({"sid":"s1","seq":5,"cmd":"room.prepare","args":{}})");
    CHECK(u.size() == 1 && parse(u[0]).getStr("err") == "unknown_command");
    auto b = st.onCommand("not json");
    CHECK(b.size() == 1 && parse(b[0]).getStr("ev") == "error" && parse(b[0]).getStr("code") == "bad_json");
    auto m = st.onCommand(R"({"cmd":"sys.ping"})");
    CHECK(m.size() == 1 && parse(m[0]).getStr("code") == "bad_envelope");
  }

  // sys.hello: ack then stage.hello with the plugin list
  {
    st.plugins = {"jip_nvse.dll", "VaultStage.dll"};
    auto h = st.onCommand(R"({"sid":"s1","seq":6,"cmd":"sys.hello"})");
    CHECK(h.size() == 2 && parse(h[1]).getStr("ev") == "stage.hello");
    CHECK(parse(h[1]).get("plugins")->arr.size() == 2);
    CHECK(parse(h[1]).getStr("state") == "VAULT");
  }

  // heartbeat: state, fps rounded to 0.1, last_seq, err only when set
  {
    json::Value hb = parse(st.heartbeat(59.94));
    CHECK(hb.getStr("ev") == "hb" && hb.getStr("state") == "VAULT" && hb.getNum("fps") == 59.9 && hb.getNum("last_seq") == 6);
    CHECK(hb.get("err") != nullptr);  // the "not json" line above set lastError
    // every event line is one parseable object with a strictly increasing n
    double lastN = 0;
    for (int k = 0; k < 5; k++) { double n = parse(st.heartbeat(60)).getNum("n"); CHECK(n > lastN); lastN = n; }
  }

  // stalled keepalive (IO thread, main loop silent): an hb with fps 0 and stalled_ms, same numbering
  {
    st.state = "LOADING";
    json::Value k = parse(st.stalledBeat(4500));
    CHECK(k.getStr("ev") == "hb" && k.getStr("state") == "LOADING" && k.getNum("fps") == 0 && k.getNum("stalled_ms") == 4500);
    json::Value next = parse(st.heartbeat(60));
    CHECK(next.get("stalled_ms") == nullptr);  // a normal beat never carries stalled_ms
    CHECK(next.getNum("n") == k.getNum("n") + 1);
  }

  // script.run / script.eval through a fake host: args, results, errors, refusals
  {
    vs::Stage sc("b2", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto one = [&](const std::string& line) { auto o = sc.onCommand(line); return o.empty() ? json::Value{} : parse(o[0]); };
    json::Value u = one(R"({"sid":"t","seq":1,"cmd":"script.run","args":{"line":"tgm"}})");
    CHECK(u.getStr("err") == "unsupported");
    std::vector<std::string> ran;
    sc.scripts.run = [&](const std::string& l, std::string& err) { ran.push_back(l); if (l == "bogus") { err = "nope"; return false; } return true; };
    sc.scripts.eval = [&](const std::string& e, vs::EvalResult& r, std::string& err) {
      if (e == "player") { r.type = 2; r.formId = 0x14; r.formType = 0x3B; r.addr = 0x186D65D4; return true; }
      if (e == "player.GetPos X") { r.type = 1; r.num = -70420.5; return true; }
      if (e == "GetName") { r.type = 3; r.str = "Courier \"6\""; return true; }
      err = "does not compile"; return false;
    };
    json::Value ok = one(R"({"sid":"t","seq":2,"cmd":"script.run","args":{"line":"player.moveto GSMarker"}})");
    CHECK(ok.get("ok")->b && ran.size() == 1 && ran[0] == "player.moveto GSMarker" && ok.get("data")->get("us"));
    json::Value bad = one(R"({"sid":"t","seq":3,"cmd":"script.run","args":{"line":"bogus"}})");
    CHECK(!bad.get("ok")->b && bad.getStr("err") == "nope");
    json::Value f = one(R"({"sid":"t","seq":4,"cmd":"script.eval","args":{"expr":"player"}})");
    CHECK(f.get("ok")->b && f.get("data")->getStr("type") == "form" && f.get("data")->getStr("form_id") == "00000014" && f.get("data")->getNum("form_type") == 0x3B);
    CHECK(f.get("data")->getStr("addr") == "186D65D4");  // 0.6.1: the form's address, for crash logs
    json::Value n = one(R"({"sid":"t","seq":5,"cmd":"script.eval","args":{"expr":"player.GetPos X"}})");
    CHECK(n.get("data")->getStr("type") == "number" && n.get("data")->getNum("num") == -70420.5);
    json::Value s3 = one(R"({"sid":"t","seq":6,"cmd":"script.eval","args":{"expr":"GetName"}})");
    CHECK(s3.get("data")->getStr("str") == "Courier \"6\"");
    json::Value e = one(R"({"sid":"t","seq":7,"cmd":"script.eval","args":{"expr":"1 +"}})");
    CHECK(!e.get("ok")->b && e.getStr("err") == "does not compile");
    json::Value miss = one(R"({"sid":"t","seq":8,"cmd":"script.eval","args":{}})");
    CHECK(miss.getStr("err") == "args.expr required");
    sc.state = "LOADING";
    json::Value l = one(R"({"sid":"t","seq":9,"cmd":"script.run","args":{"line":"tgm"}})");
    CHECK(l.getStr("err") == "loading" && ran.size() == 2);  // refused, not run
  }

  // mem.trace: on/off, frames defaults to true
  {
    vs::Stage ms("m", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto a = ms.onCommand(R"({"sid":"m","seq":1,"cmd":"mem.trace","args":{"on":true,"frames":false}})");
    CHECK(a.size() == 1 && a[0].find("\"ok\":true") != std::string::npos && ms.memTrace && !ms.memTraceFrames);
    auto b = ms.onCommand(R"({"sid":"m","seq":2,"cmd":"mem.trace","args":{"on":false}})");
    CHECK(b.size() == 1 && !ms.memTrace && ms.memTraceFrames && ms.memTraceCommands);
    ms.onCommand(R"({"sid":"m","seq":3,"cmd":"mem.trace","args":{"on":true,"commands":false}})");
    CHECK(ms.memTrace && ms.memTraceFrames && !ms.memTraceCommands);
    auto c = ms.onCommand(R"({"sid":"m","seq":4,"cmd":"mem.trace","args":{}})");
    CHECK(c.size() == 1 && c[0].find("\"ok\":false") != std::string::npos);
  }
  // input.watch: key names validated, stored; replaced by the next call
  {
    CHECK(vs::VirtualKey("F10") == 0x79 && vs::VirtualKey("F1") == 0x70 && vs::VirtualKey("K") == 'K' && vs::VirtualKey("Numpad5") == 0x65);
    CHECK(vs::VirtualKey("F13") == 0 && vs::VirtualKey("Banana") == 0 && vs::VirtualKey("") == 0);
    vs::Stage ks("b3", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto a = ks.onCommand(R"({"sid":"k","seq":1,"cmd":"input.watch","args":{"keys":["F10","Home"]}})");
    CHECK(a.size() == 1 && parse(a[0]).get("ok")->b && ks.watchKeys.size() == 2);
    auto b = ks.onCommand(R"({"sid":"k","seq":2,"cmd":"input.watch","args":{"keys":["F99"]}})");
    CHECK(!parse(b[0]).get("ok")->b && parse(b[0]).getStr("err") == "unknown key: F99" && ks.watchKeys.size() == 2);
    ks.onCommand(R"({"sid":"k","seq":3,"cmd":"input.watch","args":{"keys":[]}})");
    CHECK(ks.watchKeys.empty());
  }

  // npc.detection through a fake host: records as JSON, NaN as null, refusals and errors
  {
    vs::Stage dt("b4", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto one = [&](const std::string& line) { auto o = dt.onCommand(line); return o.empty() ? json::Value{} : parse(o[0]); };
    json::Value un = one(R"({"sid":"d","seq":1,"cmd":"npc.detection","args":{"expr":"player"}})");
    CHECK(!un.get("ok")->b && un.getStr("err") == "unsupported");
    dt.scripts.detect = [](const std::string& expr, vs::DetectResult& r, std::string& err) {
      if (expr == "(BuildRef 0 1)") { err = "not an actor (form type 32)"; return false; }
      if (expr == "(BuildRef 0 2)") { r.process = -1; return true; }
      r.process = 0;
      vs::DetectEntry e;
      e.formId = 0x14; e.level = 3; e.value = 42; e.x = -72075.f; e.y = 2309.5f; e.z = 8377.f; e.time = 1234.5f; e.los = true;
      r.detected.push_back(e);
      e.formId = 0x14C448; e.level = 1; e.value = -24; e.x = std::numeric_limits<float>::quiet_NaN(); e.los = false;
      r.detecting.push_back(e);
      return true;
    };
    json::Value a = one(R"J({"sid":"d","seq":2,"cmd":"npc.detection","args":{"expr":"(BuildRef 0 1068810)"}})J");
    CHECK(a.get("ok") && a.get("ok")->b);
    const json::Value* d = a.get("data");
    CHECK(d && d->getNum("process") == 0);
    const json::Value* det = d ? d->get("detected") : nullptr;
    CHECK(det && det->arr.size() == 1 && det->arr[0].getStr("form_id") == "00000014" && det->arr[0].getNum("level") == 3 &&
          det->arr[0].getNum("value") == 42 && det->arr[0].get("los")->b && det->arr[0].getNum("time") == 1234.5);
    CHECK(det && det->arr[0].get("pos")->arr.size() == 3 && det->arr[0].get("pos")->arr[1].num == 2309.5);
    const json::Value* by = d ? d->get("detecting") : nullptr;
    CHECK(by && by->arr.size() == 1 && by->arr[0].getStr("form_id") == "0014C448" && by->arr[0].get("pos")->arr[0].type == json::Value::Null);
    json::Value low = one(R"J({"sid":"d","seq":3,"cmd":"npc.detection","args":{"expr":"(BuildRef 0 2)"}})J");
    CHECK(low.get("ok")->b && low.get("data")->getNum("process") == -1 && low.get("data")->get("detected")->arr.empty());
    json::Value bad = one(R"J({"sid":"d","seq":4,"cmd":"npc.detection","args":{"expr":"(BuildRef 0 1)"}})J");
    CHECK(!bad.get("ok")->b && bad.getStr("err") == "not an actor (form type 32)" && !bad.get("data"));
    json::Value miss = one(R"({"sid":"d","seq":5,"cmd":"npc.detection","args":{}})");
    CHECK(miss.getStr("err") == "args.expr required");
    dt.state = "LOADING";
    json::Value ld = one(R"({"sid":"d","seq":6,"cmd":"npc.detection","args":{"expr":"player"}})");
    CHECK(ld.getStr("err") == "loading");
  }

  {  // 0.5.0 world events
    vs::Stage ws("w0r1d000", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto parse = [](const std::string& s) { json::Value v; CHECK(json::Parser(s).parse(v)); return v; };
    vs::WorldEvent w;
    w.kind = vs::WorldEvent::Said; w.text = "Name's Chet. \"Welcome\"\nto my store."; w.voice = "sound\\voice\\falloutnv.esm\\maleold01\\x.ogg";
    w.emotion = 1; w.emotionValue = 50; w.response = 2; w.form = 0x104C79;
    json::Value s = parse(ws.world(w));
    CHECK(s.getStr("ev") == "npc.said" && s.getStr("text") == w.text && s.getStr("voice") == w.voice);
    CHECK(s.getNum("emotion") == 1 && s.getNum("emotion_value") == 50 && s.getNum("response") == 2 && s.getStr("speaker") == "00104C79");
    w.form = 0;
    CHECK(parse(ws.world(w)).get("speaker")->type == json::Value::Null);
    vs::WorldEvent t;
    t.kind = vs::WorldEvent::Subtitle; t.text = "Stay out of trouble."; t.form = 0x14; t.x = -71000.5f; t.y = 3000.f;
    t.z = std::numeric_limits<float>::quiet_NaN();
    json::Value st = parse(ws.world(t));
    CHECK(st.getStr("ev") == "world.subtitle" && st.getStr("target") == "00000014" && st.get("pos")->arr.size() == 3 &&
          st.get("pos")->arr[0].num == -71000.5 && st.get("pos")->arr[2].type == json::Value::Null);
    vs::WorldEvent d; d.kind = vs::WorldEvent::Dying; d.form = 0x11D58B;
    CHECK(parse(ws.world(d)).getStr("ev") == "actor.dying" && parse(ws.world(d)).getStr("form_id") == "0011D58B");
    vs::WorldEvent p; p.kind = vs::WorldEvent::Process; p.form = 0x104C80; p.oldLevel = 1; p.newLevel = 0;
    json::Value pv = parse(ws.world(p));
    CHECK(pv.getStr("ev") == "actor.process" && pv.getNum("old") == 1 && pv.getNum("new") == 0);
    CHECK(pv.getNum("n") == 6);  // numbered with every other event (said x2, subtitle, dying x2, process)
  }

  {  // 0.6.0 game events (xNVSE event manager)
    vs::Stage gs("g4me0000", vs::Clock{[&] { return now; }, [&] { return since; }});
    vs::WorldEvent f; f.kind = vs::WorldEvent::Game; f.game = "fire"; f.form = 0xFF00131F; f.other = 0x4B6C2; f.x = -73092.f; f.y = 1086.5f; f.z = 8705.f;
    json::Value fv; CHECK(json::Parser(gs.world(f)).parse(fv));
    CHECK(fv.getStr("ev") == "world.fire" && fv.getStr("source") == "FF00131F" && fv.getStr("other") == "0004B6C2");
    CHECK(fv.get("pos")->arr.size() == 3 && fv.get("pos")->arr[1].num == 1086.5);
    f.game = "death"; f.other = 0;
    json::Value dv; CHECK(json::Parser(gs.world(f)).parse(dv));
    CHECK(dv.getStr("ev") == "world.death" && dv.get("other")->type == json::Value::Null);
    f.game = "noise"; f.action = 2; f.noiseType = 1; f.stamp = 12.5f;
    json::Value nv; CHECK(json::Parser(gs.world(f)).parse(nv));
    CHECK(nv.getStr("ev") == "world.noise" && nv.getNum("action") == 2 && nv.getNum("type") == 1 && nv.getNum("stamp") == 12.5);
    CHECK(!fv.get("action"));  // only noises carry action/type/stamp
  }

  {  // 0.7.0 scene.snapshot + line.follow / line.clear
    vs::Stage st("sn4p0000", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto one = [&](const std::string& line) {
      auto evs = st.onCommand(line);
      CHECK(evs.size() == 1);
      json::Value v;
      CHECK(json::Parser(evs[0]).parse(v));
      return v;
    };
    CHECK(one(R"({"sid":"s","seq":1,"cmd":"scene.snapshot"})").getStr("err") == "unsupported");
    CHECK(one(R"({"sid":"s","seq":2,"cmd":"line.follow","args":{"tile":"VSLine1","actor":"FF001320"}})").getStr("err") == "unsupported");
    CHECK(one(R"({"sid":"s","seq":3,"cmd":"line.clear"})").getStr("err") == "unsupported");

    bool gotWithDetect = false;
    st.scripts.snapshot = [&](bool withDetect, vs::SnapshotResult& out, std::string&) {
      gotWithDetect = withDetect;
      vs::SnapshotActor a;
      a.formId = 0xFF001320; a.formType = 59; a.baseId = 0x104C79; a.cellId = 0x000DA726;
      a.x = -57164.5f; a.y = -15667.f; a.z = 6463.f; a.heading = 90.f;
      a.inCombat = true; a.combatTarget = 0xFF001321; a.weaponDrawn = true; a.sneaking = false;
      a.hp = 120.f; a.hpMax = 150.f; a.perception = 6.f; a.sneak = 18.f;
      a.limbs[4] = 0.f;  // crippled left leg
      a.deadSeen.push_back(0xFF001322);
      if (withDetect) a.detected.push_back({0xFF001321, 3, 88, 1.f, 2.f, 3.f, 10.f, true});
      out.actors.push_back(a);
      return true;
    };
    std::string lastCleared; bool lastHasHid = false, lastHid = false;
    st.scripts.lineFollow = [](const vs::LineFollowSpec& sp, vs::LineFollowResult& out, std::string&) {
      CHECK(sp.tile == "VSLineFF001320" && sp.actorId == 0xFF001320 && sp.headZ == 145.f);
      out.onScreen = true; out.x = 853.f; out.y = 420.f; out.sx = 0.5f; out.sy = 0.52f; out.sz = 0.8f;
      return true;
    };
    st.scripts.lineClear = [&](const std::string& tile, bool hasHid, bool hid, std::string&) {
      lastCleared = tile; lastHasHid = hasHid; lastHid = hid; return true;
    };

    json::Value sn = one(R"({"sid":"s","seq":4,"cmd":"scene.snapshot"})");
    CHECK(sn.get("ok")->b && gotWithDetect);
    const json::Value* d = sn.get("data");
    CHECK(d && d->getNum("count") == 1 && d->get("actors")->arr.size() == 1);
    const json::Value& a0 = d->get("actors")->arr[0];
    CHECK(a0.getStr("form_id") == "FF001320" && a0.get("in_combat")->b && a0.get("weapon_drawn")->b &&
          a0.getNum("hp") == 120 && a0.get("limbs")->arr[4].num == 0 &&
          a0.get("dead_seen")->arr[0].str == "FF001322" && a0.get("detected")->arr.size() == 1);

    json::Value snNoDet = one(R"({"sid":"s","seq":5,"cmd":"scene.snapshot","args":{"detect":false}})");
    CHECK(snNoDet.get("ok")->b && !gotWithDetect && snNoDet.get("data")->get("actors")->arr[0].get("detected")->arr.empty());

    json::Value lf = one(R"({"sid":"s","seq":6,"cmd":"line.follow","args":{"tile":"VSLineFF001320","actor":"FF001320","head_z":145,"ms":4000}})");
    CHECK(lf.get("ok")->b && lf.get("data")->get("following")->b && lf.get("data")->get("on_screen")->b && lf.get("data")->getNum("x") == 853);
    CHECK(one(R"({"sid":"s","seq":7,"cmd":"line.follow","args":{"tile":"VSLine1"}})").getStr("err") == "args.actor required" ||
          one(R"({"sid":"s","seq":8,"cmd":"line.follow","args":{"tile":"VSLine1"}})").getStr("err") == "args.tile and args.actor required");

    json::Value lc = one(R"({"sid":"s","seq":9,"cmd":"line.clear","args":{"hidden":true}})");
    CHECK(lc.get("ok")->b && lastCleared.empty() && lastHasHid && lastHid);
    json::Value lc2 = one(R"({"sid":"s","seq":10,"cmd":"line.clear","args":{"tile":"VSLineFF001320"}})");
    CHECK(lc2.get("ok")->b && lastCleared == "VSLineFF001320" && !lastHasHid);
  }

  {  // 0.8.0 Item 8: nav.cover, nav.path, combat.cover
    vs::Stage s8("i8em0000", vs::Clock{[&] { return now; }, [&] { return since; }});
    auto one = [&](const std::string& line) {
      auto evs = s8.onCommand(line);
      CHECK(evs.size() == 1);
      json::Value v;
      CHECK(json::Parser(evs[0]).parse(v));
      return v;
    };
    CHECK(one(R"({"sid":"s","seq":1,"cmd":"nav.cover","args":{"x":0,"y":0,"z":0}})").getStr("err") == "unsupported");
    CHECK(one(R"({"sid":"s","seq":2,"cmd":"nav.path","args":{"from":[0,0,0],"to":[100,0,0]}})").getStr("err") == "unsupported");
    CHECK(one(R"({"sid":"s","seq":3,"cmd":"combat.cover"})").getStr("err") == "unsupported");

    s8.scripts.navCover = [](const vs::NavCoverSpec& sp, vs::NavCoverResult& out, std::string&) {
      CHECK(sp.radius == 600.f && sp.hasThreat && sp.threatX == 500.f);
      out.onNavMesh = true; out.triIndex = 42; out.flags = 0x00120040; out.coverBits = 0x00120000;
      out.preferred = true; out.navmeshesChecked = 2;
      out.spots.push_back({100.f, 200.f, 0.f, 223.6f, 0x00120040, 0x00120000, 1.f, 0.f, true});
      return true;
    };
    s8.scripts.navPath = [](const vs::NavPathSpec& sp, vs::NavPathResult& out, std::string&) {
      CHECK(sp.fromX == 0.f && sp.toX == 500.f);
      out.reachable = true; out.reason = "ok"; out.dist = 540.5f; out.hops = 7; out.navmeshesUsed = 1;
      out.waypoints = {{0.f, 0.f, 0.f}, {250.f, 50.f, 0.f}, {500.f, 0.f, 0.f}};
      return true;
    };
    s8.scripts.combatCover = [](vs::CombatCoverResult& out, std::string&) {
      out.reservedCount = 3;
      vs::CombatCoverActor a;
      a.formId = 0xFF001320; a.procType = 7; a.coverState = 1; a.hasCoverPos = true;
      a.coverX = 10.f; a.coverY = 20.f; a.coverZ = 30.f; a.fireX = 15.f; a.fireY = 25.f; a.fireZ = 30.f;
      out.actors.push_back(a);
      return true;
    };

    json::Value nc = one(R"({"sid":"s","seq":4,"cmd":"nav.cover","args":{"x":0,"y":0,"z":0,"radius":600,"threat_x":500,"threat_y":0}})");
    CHECK(nc.get("ok")->b && nc.get("data")->get("on_navmesh")->b && nc.get("data")->get("has_cover")->b &&
          nc.get("data")->get("spots")->arr.size() == 1 && nc.get("data")->get("spots")->arr[0].get("faces_threat")->b);

    json::Value np = one(R"({"sid":"s","seq":5,"cmd":"nav.path","args":{"from":[0,0,0],"to":[500,0,0]}})");
    CHECK(np.get("ok")->b && np.get("data")->get("reachable")->b && np.get("data")->getNum("hops") == 7 &&
          np.get("data")->get("waypoints")->arr.size() == 3);
    CHECK(one(R"({"sid":"s","seq":6,"cmd":"nav.path","args":{"from":[0,0]}})") .getStr("err") == "args.from[3] and args.to[3] required");

    json::Value cc = one(R"({"sid":"s","seq":7,"cmd":"combat.cover"})");
    CHECK(cc.get("ok")->b && cc.get("data")->getNum("reserved_count") == 3 &&
          cc.get("data")->get("actors")->arr[0].getStr("procedure") == "be_in_cover" &&
          cc.get("data")->get("actors")->arr[0].getStr("cover_state") == "waiting_behind_cover");
  }

  std::printf("protocol_test: %d passed, %d failed\n", g_pass, g_fail);
  return g_fail ? 1 : 0;
}
