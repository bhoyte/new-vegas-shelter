// Stage protocol v3 (wiki/stage-protocol.md), the game-independent part: command lines in, event lines out.
// Pure logic with an injected clock, so it is unit-tested outside the game (test/protocol_test.cpp).
// Not thread-safe by design: the plugin calls it under one emit lock (plugin.cpp), so every event is numbered
// and queued in one step and "n" in vault_events.jsonl only ever goes up (Tower drops lines whose n goes back).
#pragma once
#include <cstdint>
#include <functional>
#include <map>
#include <string>
#include <vector>

namespace vs {

constexpr int kProtocol = 3;
// 0.2.0 script.run/eval; 0.3.0 input.watch -> input.key; 0.4.0 npc.detection;
// 0.5.0 world events; 0.6.0 game events + noise; 0.6.2 heap watch; 0.7.0 scene.snapshot + 60 Hz line.follow;
// 0.8.0 nav.cover + nav.path (A* over live NavMesh) + combat.cover + player.choice (DialogMenu)
constexpr const char* kVersion = "0.8.0";

// 0.5.0: something happened in the world (JohnnyGuitarNVSE messages, plugin.cpp). Strings are copied when the
// message arrives; the event is written on the next main-loop frame.
struct WorldEvent {
  enum Kind { Said, Subtitle, Dying, Process, Game } kind = Said;
  std::string text, voice;        // Said: the response text and voice file; Subtitle: the text
  int emotion = 0, emotionValue = 0, response = 0;  // Said
  unsigned form = 0;              // Said: the dialogue partner (0 = unknown); Subtitle: the target; Dying/Process: the actor
  float x = 0, y = 0, z = 0;      // Subtitle: where the line comes from
  int oldLevel = 0, newLevel = 0; // Process
  std::string game;                // Game: fire, hit, open, close, combat, death (xNVSE events) or noise (engine memory)
  int action = 0, noiseType = 0;  // noise: the event's action value (sound level) and type
  float stamp = 0;                 // noise: the engine's combat-timer stamp
  unsigned other = 0;             // Game: the second form (fire: the weapon; hit: the attacker; combat: the target; death: the killer; open/close: who)
};

// The game side of script.run / script.eval (plugin.cpp: xNVSE console + script interfaces; tests: a fake).
struct EvalResult {
  int type = 0;  // 0 invalid, 1 number, 2 form, 3 string, 4 array (Element types)
  double num = 0;
  unsigned formId = 0;
  unsigned addr = 0;  // 0.6.1: the form's address in game memory, to match against a crash log's bad pointer
  int formType = 0;
  std::string str;
};
// npc.detection: one actor's detection records, read from its HighProcess (plugin.cpp, nvse_abi.h offsets).
struct DetectEntry {
  unsigned formId = 0;  // the other actor
  int level = 0;        // 0 lost, 1 unseen, 2 noticed, 3 seen
  int value = 0;        // the detection number (script GetDetectionValue)
  float x = 0, y = 0, z = 0;  // where this actor believes the other one is
  float time = 0;       // the record's timestamp (raw engine clock)
  bool los = false;     // line of sight at the last update
};
struct DetectResult {
  int process = -1;  // -1 none, 0 high (only high has records), 1-3 lower
  std::vector<DetectEntry> detected, detecting;  // whom it detects; who detects it
};
// 0.7.0 scene.snapshot: one main-thread read of every high-process actor (ADR-006).
struct SnapshotActor {
  unsigned formId = 0, baseId = 0, cellId = 0, combatTarget = 0, killer = 0, packageId = 0;
  int formType = 0, lifeState = 0, sitSleep = 0;
  bool dead = false, inCombat = false, weaponDrawn = false, sneaking = false;
  float x = 0, y = 0, z = 0, heading = 0;
  float hp = 0, hpMax = 0, perception = 0, sneak = 0;
  float limbs[6] = {100, 100, 100, 100, 100, 100};  // head, torso, lArm, rArm, lLeg, rLeg
  std::vector<unsigned> deadSeen;
  std::vector<DetectEntry> detected;
};
struct SnapshotResult {
  std::vector<SnapshotActor> actors;
};
// 0.7.0 line.follow: 60 Hz head-following subtitle spec updated in OnMainGameLoop.
struct LineFollowSpec {
  std::string tile;
  unsigned actorId = 0;
  float headZ = 140.f, uiW = 1706.67f, uiH = 960.f, wrapW = 420.f, tileH = 36.f, gap = 8.f;
  long long ms = 5000;
};
struct LineFollowResult {
  bool onScreen = false;
  float x = 0, y = 0, sx = 0, sy = 0, sz = 0;
  std::string why;
};
// 0.8.0 Item 8: NavMesh cover query, side-effect-free NavMesh A* pathing, and live CombatCoverMap reader.
struct NavCoverSpec {
  unsigned actorId = 0;  // optional: read actor pos + cell when non-zero
  float x = 0, y = 0, z = 0;
  float radius = 800.f;
  int maxSpots = 8;
  bool hasThreat = false;
  float threatX = 0, threatY = 0;
};
struct NavCoverSpot {
  float x = 0, y = 0, z = 0;
  float dist = 0;
  unsigned flags = 0;
  unsigned coverBits = 0;
  float edgeDirX = 0, edgeDirY = 0;
  bool facesThreat = false;
};
struct NavCoverResult {
  bool onNavMesh = false;
  int triIndex = -1;
  unsigned flags = 0;
  unsigned coverBits = 0;
  bool water = false, preferred = false, noLarge = false;
  int navmeshesChecked = 0;
  std::vector<NavCoverSpot> spots;
};
struct NavPathSpec {
  float fromX = 0, fromY = 0, fromZ = 0;
  float toX = 0, toY = 0, toZ = 0;
  int maxNodes = 4096;
};
struct NavPathPoint { float x = 0, y = 0, z = 0; };
struct NavPathResult {
  bool reachable = false;
  std::string reason;
  float dist = 0;
  int hops = 0;
  bool waterCrossed = false;
  int navmeshesUsed = 0;
  std::vector<NavPathPoint> waypoints;
};
struct CombatCoverActor {
  unsigned formId = 0;
  int procType = -1;
  int coverState = -1;
  bool hasCoverPos = false;
  float coverX = 0, coverY = 0, coverZ = 0;
  float fireX = 0, fireY = 0, fireZ = 0;
};
struct CombatCoverResult {
  int reservedCount = 0;
  std::vector<CombatCoverActor> actors;
};
struct ScriptHost {
  std::function<bool(const std::string& line, std::string& err)> run;
  std::function<bool(const std::string& expr, EvalResult& out, std::string& err)> eval;
  // expr names the actor (e.g. "(BuildRef 0 1068810)"); false + err if it isn't an actor or a read faults
  std::function<bool(const std::string& expr, DetectResult& out, std::string& err)> detect;
  std::function<bool(bool withDetect, SnapshotResult& out, std::string& err)> snapshot;
  std::function<bool(const LineFollowSpec& spec, LineFollowResult& out, std::string& err)> lineFollow;
  std::function<bool(const std::string& tile, bool hasHidden, bool hidden, std::string& err)> lineClear;
  std::function<bool(const NavCoverSpec& spec, NavCoverResult& out, std::string& err)> navCover;
  std::function<bool(const NavPathSpec& spec, NavPathResult& out, std::string& err)> navPath;
  std::function<bool(CombatCoverResult& out, std::string& err)> combatCover;
};

// Key names Tower may ask VaultStage to watch -> Windows virtual-key codes (0 = unknown name).
// F1-F12, A-Z, 0-9, Numpad0-9, Home, End, Insert, Delete, PageUp, PageDown, Backslash, Tilde.
int VirtualKey(const std::string& name);

struct Clock {
  std::function<long long()> unixMs;  // wall clock, for "ts" and "expires"
  std::function<double()> sinceBoot;  // seconds since the plugin loaded, for "t"
};

class Stage {
 public:
  Stage(std::string boot, Clock clock) : boot_(std::move(boot)), clock_(std::move(clock)) {}

  // One line from vault_cmd.jsonl -> zero or more event lines (each a complete JSON object, no newline).
  std::vector<std::string> onCommand(const std::string& line);

  std::string heartbeat(double fps);
  // Keepalive from the IO thread while the main loop is silent (loading screen, or a hang): the process is alive,
  // the game loop isn't running. Tower treats it as alive but raises "stalled" past its limit.
  std::string stalledBeat(long long stalledMs);
  std::string hello();
  // Envelope {"ev","n","boot","t","ts", ...fields}; fields is a JSON object body without braces (may be empty).
  std::string event(const std::string& ev, const std::string& fields = "");
  // 0.5.0: one world event as an event line (npc.said / world.subtitle / actor.dying / actor.process).
  std::string world(const WorldEvent& w);

  ScriptHost scripts;  // empty = script.* refused ("unsupported")
  std::vector<std::string> watchKeys;  // input.watch: names to report as input.key while the game has focus
  // 0.6.2 mem.trace: check heap 0 after every command (and at each frame's start if memTraceFrames), to find the
  // command or frame after which it first fails. Costly (~5 ms a check): diagnostic runs only.
  bool memTrace = false, memTraceFrames = true, memTraceCommands = true;  // commands:false = once a frame only (near normal speed)
  std::string state = "BOOT";  // BOOT (main menu) -> LOADING (save loading) -> VAULT (a save is loaded) in S-01
  std::vector<std::string> plugins;  // reported in stage.hello
  std::string lastError;
  long long lastSeq() const { return lastSeqAny_; }
  unsigned long long eventsWritten() const { return n_; }

 private:
  std::string ack(const std::string& sid, long long seq, const std::string& cmd, bool ok, const std::string& err,
                  const std::string& dataJson = "");
  std::string boot_;
  Clock clock_;
  unsigned long long n_ = 0;
  std::map<std::string, long long> lastSeq_;  // per sid
  long long lastSeqAny_ = 0;
};

}  // namespace vs
