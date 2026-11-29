// VaultStage: the xNVSE plugin side of the stage protocol (S-01: sys.*, hb, ack over files).
//
// Threads (AGENTS.md rule 4, ADR-003): the IO thread (bridge.cpp) touches files only. Everything else,
// including every future game-object call, runs in OnMainGameLoop, which xNVSE calls on the game's main
// thread once per frame (kMessage_MainGameLoop, PluginAPI.h:271). Game memory is read in two places only, both
// with cited offsets in nvse_abi.h and inside __try: TESForm id/type (S-02a) and detection records (0.4.0).

#include <windows.h>

#include <atomic>
#include <map>
#include <memory>
#include <mutex>
#include <string>

#include "bridge.h"
#include "nvse_abi.h"
#include "protocol.h"

using namespace nvse;

namespace {

PluginHandle g_handle = kPluginHandle_Invalid;
NVSEMessagingInterface* g_msg = nullptr;
vs::Bridge g_bridge;
std::unique_ptr<vs::Stage> g_stage;
LARGE_INTEGER g_qpf, g_qpcStart;
DWORD g_mainThread = 0;
bool g_helloSent = false, g_stopped = false;
double g_hbAt = 0;
unsigned g_frames = 0;
constexpr int kMaxCommandsPerFrame = 64;

double SinceBoot() {
  LARGE_INTEGER q;
  QueryPerformanceCounter(&q);
  return double(q.QuadPart - g_qpcStart.QuadPart) / double(g_qpf.QuadPart);
}
long long UnixMs() {
  FILETIME ft;
  GetSystemTimePreciseAsFileTime(&ft);
  ULARGE_INTEGER u;
  u.LowPart = ft.dwLowDateTime;
  u.HighPart = ft.dwHighDateTime;
  return (long long)((u.QuadPart - 116444736000000000ULL) / 10000ULL);
}

std::string BootId() {
  LARGE_INTEGER q;
  QueryPerformanceCounter(&q);
  unsigned long long x = (unsigned long long)q.QuadPart ^ ((unsigned long long)GetCurrentProcessId() << 32) ^ GetTickCount64();
  x ^= x >> 33; x *= 0xff51afd7ed558ccdULL; x ^= x >> 33;
  char b[16];
  snprintf(b, sizeof b, "%08x", (unsigned)(x & 0xffffffff));
  return b;
}

std::string Narrow(const std::wstring& w) {
  int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string s(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), s.data(), n, nullptr, nullptr);
  return s;
}

// One lock for every event: numbering (Stage::event) and queueing happen together, so "n" in the events file
// only ever goes up even though two threads emit (main loop + IO-thread keepalive). Lock order: g_emitM, then
// the bridge's queue lock. Never held across Bridge::stop() (which joins the IO thread).
std::mutex g_emitM;
std::atomic<long long> g_lastTickMs{0};  // UnixMs of the last MainGameLoop; 0 until the loop first runs
long long g_lastKeepaliveMs = 0;         // IO thread only
constexpr long long kStallAfterMs = 1000;

void SetState(const char* s) {
  std::lock_guard<std::mutex> g(g_emitM);
  if (!g_stage || g_stopped || g_stage->state == s) return;
  g_stage->state = s;
  g_bridge.pushEvent(g_stage->event("stage.state", std::string("\"state\":\"") + s + "\""));
  g_bridge.log(std::string("state ") + s);
}

void OnMainGameLoop() {
  if (!g_stage) return;
  std::lock_guard<std::mutex> g(g_emitM);
  if (g_stopped) return;
  if (!g_mainThread) {
    g_mainThread = GetCurrentThreadId();
    g_bridge.log("main loop running on thread " + std::to_string(g_mainThread));
  }
  long long nowMs = UnixMs();
  long long last = g_lastTickMs.exchange(nowMs);
  if (last && nowMs - last > kStallAfterMs) g_bridge.log("main loop resumed after " + std::to_string(nowMs - last) + " ms");
  if (!g_helloSent) {
    g_helloSent = true;
    g_bridge.pushEvent(g_stage->hello());
  }
  std::string line;
  for (int k = 0; k < kMaxCommandsPerFrame && g_bridge.popCommand(line); k++)
    for (auto& e : g_stage->onCommand(line)) g_bridge.pushEvent(std::move(e));
  // Watched keys (input.watch): report a press (up -> down) while the game is the front window. Win32 only, no game memory.
  {
    static std::map<int, bool> down;
    HWND fg = GetForegroundWindow();
    DWORD pid = 0;
    if (fg) GetWindowThreadProcessId(fg, &pid);
    bool focused = pid == GetCurrentProcessId();
    for (auto& name : g_stage->watchKeys) {
      int vk = vs::VirtualKey(name);
      bool isDown = focused && vk && (GetAsyncKeyState(vk) & 0x8000) != 0;
      if (isDown && !down[vk]) g_bridge.pushEvent(g_stage->event("input.key", "\"key\":\"" + name + "\""));
      down[vk] = isDown;
    }
  }
  g_frames++;
  double now = SinceBoot();
  if (now - g_hbAt >= 1.0) {
    double fps = g_hbAt > 0 ? g_frames / (now - g_hbAt) : 0;
    g_bridge.pushEvent(g_stage->heartbeat(fps));
    g_hbAt = now;
    g_frames = 0;
  }
}

// IO thread, once per poll: while the main loop is silent (loading screen, hang), keep the stage visibly alive
// once a second with a "stalled" heartbeat. Reads only atomics and the clock; touches no game objects.
void OnIoTick() {
  long long last = g_lastTickMs.load();
  if (!last) return;  // the loop hasn't started yet: nothing to vouch for
  long long nowMs = UnixMs();
  if (nowMs - last <= kStallAfterMs || nowMs - g_lastKeepaliveMs < 1000) return;
  std::lock_guard<std::mutex> g(g_emitM);
  if (g_stopped || !g_stage) return;
  g_lastKeepaliveMs = nowMs;
  g_bridge.pushEvent(g_stage->stalledBeat(nowMs - last));
}

void Stop(const char* why) {
  {
    std::lock_guard<std::mutex> g(g_emitM);
    if (g_stopped || !g_stage) return;
    g_bridge.pushEvent(g_stage->event("stage.bye", std::string("\"why\":\"") + why + "\""));
    g_stopped = true;
  }
  g_bridge.stop();
}

void OnMessage(NVSEMessagingInterface::Message* msg) {
  switch (msg->type) {
    case NVSEMessagingInterface::kMessage_MainGameLoop: OnMainGameLoop(); break;
    case NVSEMessagingInterface::kMessage_PreLoadGame: SetState("LOADING"); break;
    case NVSEMessagingInterface::kMessage_PostLoadGame:
      // the bool is passed as the pointer value itself: Dispatch_Message(..., (void*)bLoadSucceeded, 1, ...)
      // (ref/xNVSE/nvse/nvse/Serialization.cpp:763)
      if (msg->data != nullptr) SetState("VAULT");
      else { SetState("BOOT"); g_bridge.log("PostLoadGame: load failed"); }
      break;
    case NVSEMessagingInterface::kMessage_NewGame: SetState("VAULT"); break;
    case NVSEMessagingInterface::kMessage_ExitToMainMenu: SetState("BOOT"); break;
    case NVSEMessagingInterface::kMessage_ExitGame: Stop("exit"); break;
    case NVSEMessagingInterface::kMessage_ExitGame_Console: Stop("qqq"); break;
    default: break;
  }
}

// ---- S-02a: script commands (rung 2). Main thread only (called from onCommand in the MainGameLoop drain). ----
NVSEConsoleInterface* g_console = nullptr;
NVSEScriptInterface* g_script = nullptr;
std::map<std::string, void*> g_exprCache;  // compiled expressions (game forms, never freed)

// Structured-exception guards: a bad line during probing fails the command instead of the game. No C++ objects
// with destructors inside __try. The game may still be left in a bad state after an exception: log it loudly.
int SehRun(const char* line, bool* ok) {
  __try {
    *ok = g_console->version >= 3 && g_console->RunScriptLine2 ? g_console->RunScriptLine2(line, nullptr, true)
                                                              : g_console->RunScriptLine(line, nullptr);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
int SehCompile(const char* expr, void** out) {
  __try { *out = g_script->CompileExpression(expr); return 0; }
  __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
int SehCall(void* script, Element* r, bool* ok) {
  __try { *ok = g_script->CallFunction(script, nullptr, nullptr, r, 0); return 0; }
  __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
int SehReadForm(const void* form, unsigned* id, int* type) {
  __try {
    *id = *(const unsigned*)((const char*)form + kTESForm_FormID);      // nvse_abi.h: TESForm.h:19-27
    *type = *(const unsigned char*)((const char*)form + kTESForm_FormType);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
std::string Hex(int code) { char b[16]; snprintf(b, sizeof b, "0x%08X", (unsigned)code); return b; }

bool ScriptRun(const std::string& line, std::string& err) {
  bool ok = false;
  if (int ex = SehRun(line.c_str(), &ok)) { err = "exception " + Hex(ex); g_bridge.log("script.run EXCEPTION " + Hex(ex) + ": " + line); return false; }
  if (!ok) err = "the line did not run (unknown command or bad syntax)";
  return ok;
}

// Compile (cached) and evaluate one expression into a raw Element. false + err on a compile failure or a fault;
// true with *ok = the script call's own result.
bool EvalElement(const std::string& expr, Element& r, bool* ok, std::string& err) {
  void* script = nullptr;
  auto it = g_exprCache.find(expr);
  if (it != g_exprCache.end()) script = it->second;
  else {
    if (int ex = SehCompile(expr.c_str(), &script)) { err = "exception " + Hex(ex) + " compiling"; g_bridge.log("script.eval compile EXCEPTION: " + expr); return false; }
    if (!script) { err = "does not compile"; return false; }
    if (g_exprCache.size() < 2000) g_exprCache[expr] = script;
  }
  r = Element{};
  r.type = 0;
  *ok = false;
  if (int ex = SehCall(script, &r, ok)) { err = "exception " + Hex(ex); g_bridge.log("script.eval EXCEPTION " + Hex(ex) + ": " + expr); return false; }
  return true;
}

bool ScriptEval(const std::string& expr, vs::EvalResult& out, std::string& err) {
  Element r{};
  bool ok = false;
  if (!EvalElement(expr, r, &ok, err)) return false;
  out.type = r.type;
  if (r.type == 1) out.num = r.num;
  if (r.type == 2) {
    if (!r.form) { out.formId = 0; }
    else if (int ex = SehReadForm(r.form, &out.formId, &out.formType)) { err = "exception " + Hex(ex) + " reading the form"; return false; }
  }
  if (r.type == 3 && r.str) out.str = r.str;  // copied, not freed (see nvse_abi.h Element)
  if (!ok) err = "the expression did not evaluate";
  return ok;
}

// ---- 0.4.0: detection records (ADR-004 rung 3: our plugin reads engine memory). Main thread only. ----------
// What script can't give (wiki/perception.md): the detection level, where the actor believes the other one is, the
// timestamp. Offsets and their citations: nvse_abi.h. The actor comes from a script expression (its Element.form
// is the TESForm*), so no lookup address is needed. Every read sits in __try: a wrong offset fails the command.
struct RawDet { unsigned formId; int level; int value; float x, y, z, time; int los; };
constexpr int kMaxDet = 64;

// The actor's form type and process level (-1 without a process). Returns an exception code, or 0.
int SehActorProcess(const char* actor, int* type, const char** proc, int* level) {
  __try {
    *type = *(const unsigned char*)(actor + kTESForm_FormType);
    *proc = nullptr;
    *level = -1;
    if (*type != kFormType_ActorRef && *type != kFormType_CreatureRef) return 0;
    *proc = *(const char* const*)(actor + kActor_Process);
    if (*proc) *level = *(const int*)(*proc + kProcess_Level);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

// One BSSimpleList<DetectionViewData*> from a HighProcess field; at most kMaxDet records, 512 nodes.
int SehWalkDetection(const char* proc, unsigned field, RawDet* out, int* n) {
  __try {
    *n = 0;
    const char* node = *(const char* const*)(proc + field);
    for (int steps = 0; node && steps < 512 && *n < kMaxDet; steps++, node = *(const char* const*)(node + kList_Next)) {
      const char* d = *(const char* const*)(node + kList_Item);
      if (!d) continue;  // an empty head node
      const char* other = *(const char* const*)(d + kDet_Actor);
      if (!other) continue;
      RawDet& r = out[(*n)++];
      r.formId = *(const unsigned*)(other + kTESForm_FormID);
      r.level = *(const unsigned char*)(d + kDet_Level);
      r.value = *(const int*)(d + kDet_Value);
      r.x = *(const float*)(d + kDet_Location);
      r.y = *(const float*)(d + kDet_Location + 4);
      r.z = *(const float*)(d + kDet_Location + 8);
      r.time = *(const float*)(d + kDet_Time);
      r.los = *(const unsigned char*)(d + kDet_InLOS);
    }
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

bool ReadDetection(const std::string& expr, vs::DetectResult& out, std::string& err) {
  Element r{};
  bool ok = false;
  if (!EvalElement(expr, r, &ok, err)) return false;
  if (r.type != 2 || !r.form) { err = "not a form: " + expr; return false; }
  int type = 0, level = -1;
  const char* proc = nullptr;
  if (int ex = SehActorProcess((const char*)r.form, &type, &proc, &level)) {
    err = "exception " + Hex(ex) + " reading the actor";
    g_bridge.log("npc.detection EXCEPTION " + Hex(ex) + " (actor): " + expr);
    return false;
  }
  if (type != kFormType_ActorRef && type != kFormType_CreatureRef) { err = "not an actor (form type " + std::to_string(type) + ")"; return false; }
  out.process = level;
  if (level != 0) return true;  // only a high process keeps detection records
  static RawDet buf[kMaxDet];
  const unsigned fields[2] = {kHigh_Detected, kHigh_Detecting};
  for (int k = 0; k < 2; k++) {
    int n = 0;
    if (int ex = SehWalkDetection(proc, fields[k], buf, &n)) {
      err = "exception " + Hex(ex) + " reading detection records";
      g_bridge.log("npc.detection EXCEPTION " + Hex(ex) + " (list " + std::to_string(k) + "): " + expr);
      return false;
    }
    auto& dst = k == 0 ? out.detected : out.detecting;
    for (int i = 0; i < n; i++) {
      vs::DetectEntry e;
      e.formId = buf[i].formId; e.level = buf[i].level; e.value = buf[i].value;
      e.x = buf[i].x; e.y = buf[i].y; e.z = buf[i].z; e.time = buf[i].time; e.los = buf[i].los != 0;
      dst.push_back(e);
    }
  }
  return true;
}

std::vector<std::string> ListPlugins(const std::wstring& pluginDir) {
  std::vector<std::string> out;
  WIN32_FIND_DATAW fd;
  HANDLE h = FindFirstFileW((pluginDir + L"*.dll").c_str(), &fd);
  if (h == INVALID_HANDLE_VALUE) return out;
  do out.push_back(Narrow(fd.cFileName));
  while (FindNextFileW(h, &fd));
  FindClose(h);
  return out;
}

}  // namespace

extern "C" {

bool NVSEPlugin_Query(const NVSEInterface* nvse, PluginInfo* info) {
  info->infoVersion = PluginInfo::kInfoVersion;
  info->name = "VaultStage";
  info->version = 4;  // 0.4.0
  if (nvse->isEditor) return false;  // game only
  if (nvse->runtimeVersion != RUNTIME_VERSION_1_4_0_525) return false;  // the decomp's and our pinned exe
  if (nvse->isNogore) return false;
  return true;
}

bool NVSEPlugin_Load(const NVSEInterface* nvse) {
  if (nvse->isEditor) return false;
  QueryPerformanceFrequency(&g_qpf);
  QueryPerformanceCounter(&g_qpcStart);
  g_handle = nvse->GetPluginHandle();
  g_msg = (NVSEMessagingInterface*)nvse->QueryInterface(kInterface_Messaging);
  if (!g_msg || g_msg->version < 4) return false;  // kMessage_MainGameLoop needs messaging v4 (xNVSE)

  std::string root = nvse->GetRuntimeDirectory ? nvse->GetRuntimeDirectory() : "";
  int n = MultiByteToWideChar(CP_ACP, 0, root.c_str(), (int)root.size(), nullptr, 0);
  std::wstring wroot(n, L'\0');
  MultiByteToWideChar(CP_ACP, 0, root.c_str(), (int)root.size(), wroot.data(), n);
  if (!wroot.empty() && wroot.back() != L'\\') wroot += L'\\';
  std::wstring pluginDir = wroot + L"Data\\NVSE\\Plugins\\";

  g_stage = std::make_unique<vs::Stage>(BootId(), vs::Clock{UnixMs, SinceBoot});
  g_stage->plugins = ListPlugins(pluginDir);
  g_console = (NVSEConsoleInterface*)nvse->QueryInterface(kInterface_Console);
  g_script = (NVSEScriptInterface*)nvse->QueryInterface(kInterface_Script);
  if (g_console) g_stage->scripts.run = ScriptRun;
  if (g_script && g_script->CompileExpression && g_script->CallFunction) {
    g_stage->scripts.eval = ScriptEval;
    g_stage->scripts.detect = ReadDetection;
  }
  g_bridge.setTick(OnIoTick);
  if (!g_bridge.start(pluginDir + L"VaultStage\\")) return false;
  g_bridge.log(std::string("script.run ") + (g_console ? "on (console v" + std::to_string(g_console->version) + ")" : "OFF") +
               ", script.eval " + (g_stage->scripts.eval ? "on" : "OFF"));
  g_bridge.log(std::string("VaultStage ") + vs::kVersion + " loaded, protocol " + std::to_string(vs::kProtocol) +
               ", xNVSE " + std::to_string(nvse->nvseVersion) + ", root " + root);
  if (!g_msg->RegisterListener(g_handle, "NVSE", OnMessage)) {
    g_bridge.log("RegisterListener failed");
    return false;
  }
  return true;
}

}  // extern "C"
