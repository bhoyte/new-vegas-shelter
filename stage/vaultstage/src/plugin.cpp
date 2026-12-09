// VaultStage: the xNVSE plugin side of the stage protocol (S-01: sys.*, hb, ack over files).
//
// Threads (AGENTS.md rule 4, ADR-003): the IO thread (bridge.cpp) touches files only. Everything else,
// including every future game-object call, runs in OnMainGameLoop, which xNVSE calls on the game's main
// thread once per frame (kMessage_MainGameLoop, PluginAPI.h:271). Game memory is read in two places only, both
// with cited offsets in nvse_abi.h and inside __try: TESForm id/type (S-02a) and detection records (0.4.0). 0.5.0 also
// listens to JohnnyGuitarNVSE's plugin messages (dialogue lines, subtitles, deaths, process changes).

#include <windows.h>

#include <atomic>
#include <map>
#include <memory>
#include <mutex>
#include <string>

#include "bridge.h"
#include "json.h"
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

// ---- 0.5.0: world events from JohnnyGuitar's plugin messages (nvse_abi.h kJG_*) -------------------------------
// JohnnyGuitar calls us from inside game code (dialogue menu update, HUD subtitles, AI), on the main thread. We only
// copy the data (in __try: the pointers are the game's) into a small queue under its own lock and return; the
// MainGameLoop drain writes the events. Never take g_emitM here: a script.run inside the drain (which holds it) can
// start dialogue and land us back here on the same thread. Lock order: g_emitM, then g_worldM.
std::mutex g_worldM;
std::vector<vs::WorldEvent> g_world;
constexpr size_t kMaxWorld = 256;
unsigned g_worldDropped = 0;
bool g_dialogueSpeakerWanted = false;  // a Said waits for its speaker (read in the drain: GetMenuTargetRef 1009)

int SehCopyStr(const char* s, char* out, int cap) {
  __try {
    int i = 0;
    if (s) for (; i < cap - 1 && s[i]; i++) out[i] = s[i];
    out[i] = 0;
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { out[0] = 0; return (int)GetExceptionCode(); }
}
int SehFormId(const void* form, unsigned* id) {
  __try { *id = form ? *(const unsigned*)((const char*)form + kTESForm_FormID) : 0; return 0; }
  __except (EXCEPTION_EXECUTE_HANDLER) { *id = 0; return (int)GetExceptionCode(); }
}
int SehCopyBytes(const void* src, void* dst, size_t n) {
  __try { memcpy(dst, src, n); return 0; }
  __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

void OnJohnny(NVSEMessagingInterface::Message* msg) {
  if (!msg || !msg->data) return;
  vs::WorldEvent w;
  static char buf[2048];
  int ex = 0;
  bool good = false;
  switch (msg->type) {
    case kJG_OnNPCResponse: {
      JG_NPCResponseData d{};
      if (msg->dataLen != sizeof d || (ex = SehCopyBytes(msg->data, &d, sizeof d))) break;
      w.kind = vs::WorldEvent::Said; good = true;
      w.emotion = (int)d.emotionId; w.emotionValue = (int)d.emotionValue; w.response = (int)d.responseNumber;
      ex = SehCopyStr(d.text, buf, sizeof buf); w.text = buf;
      if (!ex) { ex = SehCopyStr(d.voicePath, buf, sizeof buf); w.voice = buf; }
      break;
    }
    case kJG_OnGeneralSubtitle: {
      JG_GeneralSubtitleData d{};
      if (msg->dataLen != sizeof d || (ex = SehCopyBytes(msg->data, &d, sizeof d))) break;
      w.kind = vs::WorldEvent::Subtitle; good = true;
      w.x = d.x; w.y = d.y; w.z = d.z;
      ex = SehCopyStr(d.text, buf, sizeof buf); w.text = buf;
      if (!ex) ex = SehFormId(d.target, &w.form);
      break;
    }
    case kJG_OnDying:  // data is the Actor* itself
      w.kind = vs::WorldEvent::Dying; good = true;
      ex = SehFormId(msg->data, &w.form);
      break;
    case kJG_OnPLChange: {
      JG_ProcessLevelChangeData d{};
      if (msg->dataLen != sizeof d || (ex = SehCopyBytes(msg->data, &d, sizeof d))) break;
      w.kind = vs::WorldEvent::Process; good = true;
      w.oldLevel = (int)d.oldLevel; w.newLevel = (int)d.newLevel;
      ex = SehFormId(d.actor, &w.form);
      break;
    }
    default: return;
  }
  std::lock_guard<std::mutex> g(g_worldM);
  if (ex || !good) { g_worldDropped++; return; }  // a bad read, or a data size we don't know
  if (g_world.size() >= kMaxWorld) { g_worldDropped++; return; }
  if (w.kind == vs::WorldEvent::Said) g_dialogueSpeakerWanted = true;
  g_world.push_back(std::move(w));
}

// ---- 0.6.0: game events from xNVSE's event manager (nvse_abi.h NVSEEventManagerInterface) ------------------------
// Native handlers run inside game code, possibly off the main thread (AI tasks): same rule as OnJohnny, copy the form
// ids and the source's position under SEH, queue under g_worldM, return. Fire and hit are throttled to one per source
// per 250 ms (automatic weapons, shotgun pellets); a listener only needs the first shot of a burst.
NVSEEventManagerInterface* g_events = nullptr;
std::map<unsigned long long, unsigned long long> g_lastGame;  // (event index << 32 | source) -> tick ms, under g_worldM
static const char* const kGameEv[][2] = {{"onfire", "fire"},   {"onhit", "hit"},           {"onopen", "open"},
                                         {"onclose", "close"}, {"onstartcombat", "combat"}, {"ondeath", "death"}};

int SehReadPos(const void* ref, float* x, float* y, float* z) {
  __try {
    const float* p = (const float*)((const char*)ref + kTESObjectREFR_Pos);
    *x = p[0]; *y = p[1]; *z = p[2];
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

void OnGameEvent(int idx, void* params) {
  if (!params) return;
  void* src = nullptr;
  void* oth = nullptr;
  int ex = SehCopyBytes(params, &src, sizeof src);
  if (!ex) ex = SehCopyBytes((const char*)params + sizeof(void*), &oth, sizeof oth);
  vs::WorldEvent w;
  w.kind = vs::WorldEvent::Game;
  if (!ex) ex = SehFormId(src, &w.form);
  if (!ex) ex = SehFormId(oth, &w.other);
  if (!ex && src) ex = SehReadPos(src, &w.x, &w.y, &w.z);
  w.game = kGameEv[idx][1];
  std::lock_guard<std::mutex> g(g_worldM);
  if (ex || !w.form) { g_worldDropped++; return; }
  if (idx <= 1) {
    const unsigned long long key = ((unsigned long long)idx << 32) | w.form, now = GetTickCount64();
    auto it = g_lastGame.find(key);
    if (it != g_lastGame.end() && now - it->second < 250) return;
    if (g_lastGame.size() > 512) g_lastGame.clear();
    g_lastGame[key] = now;
  }
  if (g_world.size() >= kMaxWorld) { g_worldDropped++; return; }
  g_world.push_back(std::move(w));
}
template <int I> void GameHandler(void*, void* params) { OnGameEvent(I, params); }
const NVSEEventManagerInterface::NativeEventHandler kGameHandlers[] = {GameHandler<0>, GameHandler<1>, GameHandler<2>,
                                                                       GameHandler<3>, GameHandler<4>, GameHandler<5>};

// The engine's own noises: scan the high-process actors every few frames (main thread) and report each new
// pActorsGeneratedDetectionEvent (a new object or a new stamp). Reads only; SEH guards a list changing under us.
struct NoiseRead { unsigned actor, ref; const void* ev; int action, type; float x, y, z, t; };
std::map<unsigned, std::pair<const void*, float>> g_noiseSeen;  // main thread only
int SehScanNoises(NoiseRead* out, int cap, int* n) {
  *n = 0;
  __try {
    const char* pl = (const char*)(uintptr_t)kProcessLists;
    const char* const* base = *(const char* const* const*)(pl + kPL_Base);
    const unsigned max = *(const unsigned short*)(pl + kPL_Max);
    const unsigned head = *(const unsigned*)(pl + kPL_HeadHigh), tail = *(const unsigned*)(pl + kPL_TailHigh);
    if (!base) return 0;
    for (unsigned i = head; i <= tail && i < max && *n < cap; i++) {
      const char* a = base[i];
      if (!a) continue;
      const unsigned char ft = *(const unsigned char*)(a + kTESForm_FormType);
      if (ft != kFormType_ActorRef && ft != kFormType_CreatureRef) continue;
      const char* proc = *(const char* const*)(a + kActor_Process);
      if (!proc || *(const unsigned*)(proc + kProcess_Level) != 0) continue;
      const char* ev = *(const char* const*)(proc + kHigh_GeneratedEvent);
      if (!ev) continue;
      NoiseRead& r = out[(*n)++];
      r.actor = *(const unsigned*)(a + kTESForm_FormID);
      r.ev = ev;
      r.action = *(const int*)(ev + kNoise_Action);
      const float* p = (const float*)(ev + kNoise_Pos);
      r.x = p[0]; r.y = p[1]; r.z = p[2];
      r.t = *(const float*)(ev + kNoise_Time);
      r.type = *(const int*)(ev + kNoise_Type);
      const char* ref = *(const char* const*)(ev + kNoise_Ref);
      r.ref = ref ? *(const unsigned*)(ref + kTESForm_FormID) : 0;
    }
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
void ScanNoises() {
  static unsigned frame = 0;
  static bool warned = false;
  if (++frame % 3) return;  // ~20 times a second at 60 fps
  static NoiseRead buf[128];
  int n = 0;
  if (int ex = SehScanNoises(buf, 128, &n)) {
    if (!warned) { warned = true; g_bridge.log("noise scan: exception " + std::to_string(ex) + " (reported once)"); }
    return;
  }
  if (g_noiseSeen.size() > 1024) g_noiseSeen.clear();
  std::lock_guard<std::mutex> g(g_worldM);
  for (int i = 0; i < n; i++) {
    const NoiseRead& r = buf[i];
    auto& seen = g_noiseSeen[r.actor];
    if (seen.first == r.ev && seen.second == r.t) continue;
    const bool first = seen.first == nullptr;
    seen = {r.ev, r.t};
    if (first && frame <= 3) continue;  // what was already there when we started is old news
    if (g_world.size() >= kMaxWorld) { g_worldDropped++; continue; }
    vs::WorldEvent w;
    w.kind = vs::WorldEvent::Game; w.game = "noise";
    w.form = r.actor; w.other = r.ref; w.x = r.x; w.y = r.y; w.z = r.z;
    w.action = r.action; w.noiseType = r.type; w.stamp = r.t;
    g_world.push_back(std::move(w));
  }
}

void ListenGameEvents() {
  if (!g_events || !g_events->SetNativeEventHandler) { g_bridge.log("game events: NOT available (no event manager)"); return; }
  std::string on, off;
  for (int i = 0; i < 6; i++) (g_events->SetNativeEventHandler(kGameEv[i][0], kGameHandlers[i]) ? on : off) += std::string(" ") + kGameEv[i][1];
  g_bridge.log("game events: listening to" + (on.empty() ? std::string(" nothing") : on) + (off.empty() ? "" : "; refused:" + off));
}

bool EvalElement(const std::string& expr, Element& r, bool* ok, std::string& err);  // below
int SehReadForm(const void* form, unsigned* id, int* type);                         // below
void TickFollowedLines();                                                           // below (0.7.0)

// ---- 0.6.2 heap watch (2026-12-06; host: "Do what you need to with vaultstage") ----
// Six crashes on 2026-12-06 were the main heap's allocator (top frame 0x00aaa60a, AbstractHeap code) tripping over
// its own damaged bookkeeping, and CrashLogger then could not read heap 0's stats ("Failed to get stats for heap 0").
// The damage is done earlier, and nothing showed when. So every kHeapEverySec the main thread asks heap 0 for its full
// stats, the same call CrashLogger makes at crash time (yUI-NVSE CrashLogger/Memory.cpp: MemoryManager::GetHeapStats
// (i, true, &stats) inside try/catch), here inside __try. The first failure dates the damage to within kHeapEverySec.
// Addresses and layouts (cited, AGENTS.md rule 4; the running game is the proof):
//   g_memoryManager = 0x011f6238: fnv_decomp build/units.json "?g_memoryManager@@3VMemoryManager@@A" (the object
//     itself, not a pointer); yUI-NVSE CommonLib/Bethesda/MemoryManager.cpp GetSingleton() returns 0x11F6238.
//   MemoryManager: u16 iNumHeaps at +0x2, IMemoryHeap** ppHeaps at +0x8 (fnv_decomp include/MemoryManager.h).
//   IMemoryHeap vtable slot 6 = GetHeapStats(MemoryHeapStats*, bool full), __thiscall (fnv_decomp include/IMemoryHeap.h;
//     AbstractHeap::GetHeapStats 0x00aaa0e0 in units.json).
//   MemoryHeapStats: yUI-NVSE CommonLib/Bethesda/IMemoryHeap.hpp HeapStats (0x3C bytes); padded here in case it's larger.
//   AbstractHeap's CRITICAL_SECTION: CriticalSectionO, the last member (fnv_decomp include/AbstractHeap.h); our layout
//     puts it at +0x20d8, the pdb size (0x20f4 vs 0x20f0 here) leaves room for +0x20dc. If the walk faults while
//     holding it, we must not leave it held: every allocation would wait forever. After a fault we release it only if
//     its OwningThread is this thread, at either offset.
// Cost: a full walk of the default heap's blocks on the main thread; measured and reported in every mem.heap event.
struct HeapStatsX {
  const char* name;
  DWORD size, committed, allocatedToBlocks, numBlocks, numFreeBlocks, freeInBlocks, usedInBlocks, smallestFree, largestFree,
      heapOverhead, freeListOverhead, blockOverhead, unk34, totalFree;
  DWORD pad[32];
};
using GetHeapStatsFn = void(__thiscall*)(void* heap, HeapStatsX* stats, bool full);
constexpr double kHeapEverySec = 5.0;
std::atomic<bool> g_inHeapCheck{false};
std::atomic<bool> g_heapHangLogged{false};

void* HeapAt(unsigned idx) {
  __try {
    auto mm = (const unsigned char*)0x011f6238;
    unsigned n = *(const unsigned short*)(mm + 2);
    if (idx >= n) return nullptr;
    return (*(void* const* const*)(mm + 8))[idx];
  } __except (EXCEPTION_EXECUTE_HANDLER) { return nullptr; }
}
int SehHeapStats(void* heap, HeapStatsX* s) {
  __try {
    auto fn = (GetHeapStatsFn)(*(void* const* const*)heap)[6];
    fn(heap, s, true);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}
// After a fault inside the walk: if the heap's lock is held by this thread, let go of it. Returns how many times.
int ReleaseHeapLockIfOurs(void* heap) {
  int released = 0;
  const unsigned offs[2] = {0x20d8u, 0x20dcu};
  for (unsigned off : offs) {
    __try {
      auto cs = (CRITICAL_SECTION*)((char*)heap + off);
      if ((DWORD)(ULONG_PTR)cs->OwningThread != GetCurrentThreadId() || cs->RecursionCount <= 0 || cs->RecursionCount > 64) continue;
      while (cs->RecursionCount > 0 && (DWORD)(ULONG_PTR)cs->OwningThread == GetCurrentThreadId()) { LeaveCriticalSection(cs); released++; }
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
  }
  return released;
}

// One check of heap 0, timed. Main thread, g_emitM held. Pushes a mem.heap event (with `after` when tracing) and keeps
// the run of failures; logs the first failure of a run and the recovery.
int g_heapBadRun = 0;
bool HeapCheckNow(const std::string& after) {
  static bool codeDumped = false;
  void* heap = HeapAt(0);
  if (!heap) { if (!g_heapBadRun++) g_bridge.log("heap watch: no heap 0 (a heap replacer?)"); return true; }
  if (!codeDumped) {  // the function as the game runs it (the exe on disk is encrypted): kept to check it against the decomp
    codeDumped = true;
    unsigned char b[64] = {};
    char hex[64 * 2 + 1] = {};
    if (SehCopyBytes((const void*)0x00aaa0e0, b, sizeof b) == 0)
      for (int i = 0; i < 64; i++) snprintf(hex + i * 2, 3, "%02x", b[i]);
    void *vtbl = nullptr, *slot6 = nullptr;
    if (SehCopyBytes(heap, &vtbl, sizeof vtbl) == 0 && vtbl) SehCopyBytes((const char*)vtbl + 6 * sizeof(void*), &slot6, sizeof slot6);
    char vt[32];
    snprintf(vt, sizeof vt, "%p", slot6);
    g_bridge.log(std::string("heap watch on: heap 0 at ") + std::to_string((unsigned)(ULONG_PTR)heap) + ", GetHeapStats " + vt +
                 ", code at 0x00aaa0e0: " + hex);
  }
  HeapStatsX s{};
  LARGE_INTEGER a, z;
  QueryPerformanceCounter(&a);
  g_inHeapCheck = true;
  int rc = SehHeapStats(heap, &s);
  g_inHeapCheck = false;
  QueryPerformanceCounter(&z);
  long long us = (z.QuadPart - a.QuadPart) * 1000000 / g_qpf.QuadPart;
  std::string tail = after.empty() ? "" : ",\"after\":" + json::quote(after);
  if (rc == 0) {
    if (g_heapBadRun) g_bridge.log("heap watch: heap 0 readable again after " + std::to_string(g_heapBadRun) + " failed check(s)");
    g_heapBadRun = 0;
    g_bridge.pushEvent(g_stage->event("mem.heap", "\"heap\":0,\"ok\":true,\"used\":" + std::to_string(s.usedInBlocks) +
                                                      ",\"size\":" + std::to_string(s.size) + ",\"committed\":" + std::to_string(s.committed) +
                                                      ",\"blocks\":" + std::to_string(s.numBlocks) + ",\"free_blocks\":" + std::to_string(s.numFreeBlocks) +
                                                      ",\"largest_free\":" + std::to_string(s.largestFree) + ",\"us\":" + std::to_string(us) + tail));
    return true;
  }
  int released = ReleaseHeapLockIfOurs(heap);
  g_heapBadRun++;
  char code[16];
  snprintf(code, sizeof code, "0x%08X", (unsigned)rc);
  if (g_heapBadRun == 1)
    g_bridge.log(std::string("heap watch: heap 0 stats FAILED (") + code + ") after " + std::to_string(us) + " us" +
                 (after.empty() ? "" : ", checked after: " + after) + (released ? ", released its lock " + std::to_string(released) + "x" : ""));
  g_bridge.pushEvent(g_stage->event("mem.heap", std::string("\"heap\":0,\"ok\":false,\"code\":\"") + code + "\",\"run\":" +
                                                    std::to_string(g_heapBadRun) + ",\"released\":" + std::to_string(released) + ",\"us\":" + std::to_string(us) + tail));
  return false;
}

// mem.trace: the last checks that passed, so the first failure can say what came between.
std::vector<std::string> g_traceRing;
bool g_traceFailed = false;
void TraceCheck(const std::string& after) {
  if (g_traceFailed) return;  // found it: stop paying for checks until mem.trace is turned on again
  bool ok = HeapCheckNow(after);
  if (ok) {
    g_traceRing.push_back(after);
    if (g_traceRing.size() > 12) g_traceRing.erase(g_traceRing.begin());
    return;
  }
  g_traceFailed = true;
  std::string list;
  for (auto& l : g_traceRing) list += "\n    ok after: " + l;
  g_bridge.log("mem.trace: heap 0 first failed checked after: " + after + "\n  the checks before it (oldest first):" + list);
}

// Main thread, inside OnMainGameLoop (g_emitM held): the every-5-s watch.
void CheckHeap(double now) {
  static double at = 0;
  if (now - at < kHeapEverySec) return;
  at = now;
  HeapCheckNow("");
}

// Main thread, inside OnMainGameLoop (g_emitM held): write the queued world events.
void DrainWorld() {
  std::vector<vs::WorldEvent> batch;
  unsigned dropped = 0;
  bool wantSpeaker = false;
  {
    std::lock_guard<std::mutex> g(g_worldM);
    if (g_world.empty() && !g_worldDropped) return;
    batch.swap(g_world);
    dropped = g_worldDropped; g_worldDropped = 0;
    wantSpeaker = g_dialogueSpeakerWanted; g_dialogueSpeakerWanted = false;
  }
  unsigned speaker = 0;
  if (wantSpeaker && g_stage->scripts.eval) {  // the dialogue partner: JIP GetMenuTargetRef 1009 (DialogMenu::partnerRef)
    Element r{};
    bool ok = false;
    std::string err;
    int type = 0;
    if (EvalElement("GetMenuTargetRef 1009", r, &ok, err) && ok && r.type == 2 && r.form) SehReadForm(r.form, &speaker, &type);
  }
  for (auto& w : batch) {
    if (w.kind == vs::WorldEvent::Said) w.form = speaker;
    g_bridge.pushEvent(g_stage->world(w));
  }
  if (dropped) g_bridge.log("world events: " + std::to_string(dropped) + " dropped (queue full or a bad read)");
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
  static bool tracing = false;
  if (g_stage->memTrace && !tracing) { g_traceRing.clear(); g_traceFailed = false; g_bridge.log("mem.trace on"); }
  if (!g_stage->memTrace && tracing) g_bridge.log("mem.trace off");
  tracing = g_stage->memTrace;
  static std::string lastFrameCmds;
  if (tracing && g_stage->memTraceFrames) TraceCheck("frame start (the game's own work since the last check; the commands run last frame: " + (lastFrameCmds.empty() ? std::string("none") : lastFrameCmds) + ")");
  lastFrameCmds.clear();
  std::string line;
  for (int k = 0; k < kMaxCommandsPerFrame && g_bridge.popCommand(line); k++) {
    for (auto& e : g_stage->onCommand(line)) g_bridge.pushEvent(std::move(e));
    if (g_stage->memTrace && g_stage->memTraceCommands) TraceCheck(line.size() > 300 ? line.substr(0, 300) : line);
    if (g_stage->memTrace && lastFrameCmds.size() < 4000) lastFrameCmds += (lastFrameCmds.empty() ? "" : " | ") + (line.size() > 160 ? line.substr(0, 160) : line);
  }
  ScanNoises();
  DrainWorld();
  TickFollowedLines();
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
  CheckHeap(now);
}

// IO thread, once per poll: while the main loop is silent (loading screen, hang), keep the stage visibly alive
// once a second with a "stalled" heartbeat. Reads only atomics and the clock; touches no game objects.
void OnIoTick() {
  long long last = g_lastTickMs.load();
  if (!last) return;  // the loop hasn't started yet: nothing to vouch for
  long long nowMs = UnixMs();
  // A walk of a damaged heap can loop for ever on the main thread, which holds g_emitM: say so without that lock.
  if (g_inHeapCheck && nowMs - last > 3000 && !g_heapHangLogged.exchange(true))
    g_bridge.log("heap watch: the main thread has been inside the heap 0 walk for " + std::to_string(nowMs - last) + " ms");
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
    case NVSEMessagingInterface::kMessage_PostLoad:  // every plugin is loaded now, so the sender can be found by name
      g_bridge.log(std::string("JohnnyGuitar world events: ") +
                   (g_msg->RegisterListener(g_handle, kJohnnySender, OnJohnny) ? "listening" : "NOT available (JohnnyGuitarNVSE not loaded?)"));
      ListenGameEvents();
      break;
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
    else out.addr = (unsigned)(uintptr_t)r.form;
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

// ---- 0.7.0: bulk scene.snapshot + 60 Hz head-following subtitles (ADR-006, 2026-12-08) --------------------------
// Pure POD buffers inside __try (no C++ destructors in SEH functions). Every offset is cited in nvse_abi.h.
constexpr int kMaxSnapActors = 64;
constexpr int kMaxDeadSeen = 16;
struct RawSnapActor {
  unsigned formId, baseId, cellId, combatTarget, killer, packageId;
  int formType, lifeState, sitSleep;
  unsigned char dead, inCombat, weaponDrawn, sneaking;
  float x, y, z, heading;
  float hp, hpMax, perception, sneak;
  float limbs[6];
  int nDeadSeen;
  unsigned deadSeen[kMaxDeadSeen];
  int nDet;
  RawDet det[kMaxDet];
};

using GetAVFloatFn = float(__thiscall*)(void* avOwner, int av);
using IsSneakingFn = bool(__thiscall*)(const void* actor);

int SehReadSceneSnapshot(bool withDetect, RawSnapActor* out, int cap, int* nOut) {
  *nOut = 0;
  __try {
    const char* pl = (const char*)(uintptr_t)kProcessLists;
    const char* const* base = *(const char* const* const*)(pl + kPL_Base);
    const unsigned max = *(const unsigned short*)(pl + kPL_Max);
    const unsigned head = *(const unsigned*)(pl + kPL_HeadHigh), tail = *(const unsigned*)(pl + kPL_TailHigh);
    if (!base) return 0;
    auto isSneakFn = (IsSneakingFn)(uintptr_t)kFn_Actor_IsSneaking;
    for (unsigned i = head; i <= tail && i < max && *nOut < cap; i++) {
      const char* a = base[i];
      if (!a) continue;
      const unsigned char ft = *(const unsigned char*)(a + kTESForm_FormType);
      if (ft != kFormType_ActorRef && ft != kFormType_CreatureRef) continue;
      const char* proc = *(const char* const*)(a + kActor_Process);
      if (!proc || *(const int*)(proc + kProcess_Level) != 0) continue;

      RawSnapActor& r = out[(*nOut)++];
      memset(&r, 0, sizeof r);
      r.formId = *(const unsigned*)(a + kTESForm_FormID);
      r.formType = ft;
      const char* bf = *(const char* const*)(a + kTESObjectREFR_BaseForm);
      r.baseId = bf ? *(const unsigned*)(bf + kTESForm_FormID) : 0;
      const char* cell = *(const char* const*)(a + kTESObjectREFR_ParentCell);
      r.cellId = cell ? *(const unsigned*)(cell + kTESForm_FormID) : 0;

      const float* pos = (const float*)(a + kTESObjectREFR_Pos);
      r.x = pos[0]; r.y = pos[1]; r.z = pos[2];
      float deg = (*(const float*)(a + kTESObjectREFR_RotZ)) * 57.2957795f;
      while (deg < 0.f) deg += 360.f;
      while (deg >= 360.f) deg -= 360.f;
      r.heading = deg;

      r.inCombat = *(const unsigned char*)(a + kActor_InCombat) ? 1 : 0;
      r.lifeState = *(const int*)(a + kActor_LifeState);
      r.dead = (r.lifeState == 1 || r.lifeState == 2) ? 1 : 0;
      const char* ct = *(const char* const*)(a + kActor_CombatTarget);
      r.combatTarget = ct ? *(const unsigned*)(ct + kTESForm_FormID) : 0;
      const char* kl = *(const char* const*)(a + kActor_MyKiller);
      r.killer = kl ? *(const unsigned*)(kl + kTESForm_FormID) : 0;

      const char* pkg = *(const char* const*)(proc + kProcess_CurrentPackage);
      r.packageId = pkg ? *(const unsigned*)(pkg + kTESForm_FormID) : 0;
      r.weaponDrawn = *(const unsigned char*)(proc + kMidHigh_WeaponDrawn) ? 1 : 0;
      r.sitSleep = *(const unsigned char*)(proc + kMidHigh_SitSleepState);
      r.sneaking = isSneakFn(a) ? 1 : 0;

      void* avOwner = (void*)(a + kActor_AVOwner);
      void* const* vtbl = *(void* const* const*)avOwner;
      if (vtbl) {
        auto getCur = (GetAVFloatFn)vtbl[3];   // xNVSE GameForms.h:1325 GetActorValue
        auto getPerm = (GetAVFloatFn)vtbl[8];  // xNVSE GameForms.h:1330 GetPermanentActorValue
        r.hp = getCur(avOwner, kAV_Health);
        r.hpMax = getPerm(avOwner, kAV_Health);
        r.perception = getCur(avOwner, kAV_Perception);
        r.sneak = getCur(avOwner, kAV_Sneak);
        const int limbAvs[6] = {kAV_PerceptionCond, kAV_EnduranceCond, kAV_LeftAttackCond,
                                kAV_RightAttackCond, kAV_LeftMobilityCond, kAV_RightMobilityCond};
        for (int k = 0; k < 6; k++) r.limbs[k] = getCur(avOwner, limbAvs[k]);
      }

      // Embedded BSSimpleList<TESObjectREFR*> DeadDetectList at MiddleHighProcess +0xC8
      const char* dnode = proc + kMidHigh_DeadDetectList;
      for (int steps = 0; dnode && steps < 128 && r.nDeadSeen < kMaxDeadSeen;
           steps++, dnode = *(const char* const*)(dnode + kList_Next)) {
        const char* body = *(const char* const*)(dnode + kList_Item);
        if (!body) continue;
        unsigned bid = *(const unsigned*)(body + kTESForm_FormID);
        if (bid) r.deadSeen[r.nDeadSeen++] = bid;
      }

      if (withDetect) {
        int nd = 0;
        const char* node = *(const char* const*)(proc + kHigh_Detected);
        for (int steps = 0; node && steps < 512 && nd < kMaxDet; steps++, node = *(const char* const*)(node + kList_Next)) {
          const char* d = *(const char* const*)(node + kList_Item);
          if (!d) continue;
          const char* other = *(const char* const*)(d + kDet_Actor);
          if (!other) continue;
          RawDet& de = r.det[nd++];
          de.formId = *(const unsigned*)(other + kTESForm_FormID);
          de.level = *(const unsigned char*)(d + kDet_Level);
          de.value = *(const int*)(d + kDet_Value);
          de.x = *(const float*)(d + kDet_Location);
          de.y = *(const float*)(d + kDet_Location + 4);
          de.z = *(const float*)(d + kDet_Location + 8);
          de.time = *(const float*)(d + kDet_Time);
          de.los = *(const unsigned char*)(d + kDet_InLOS);
        }
        r.nDet = nd;
      }
    }
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

bool ReadSceneSnapshot(bool withDetect, vs::SnapshotResult& out, std::string& err) {
  static RawSnapActor buf[kMaxSnapActors];
  int n = 0;
  if (int ex = SehReadSceneSnapshot(withDetect, buf, kMaxSnapActors, &n)) {
    err = "exception " + Hex(ex) + " reading scene.snapshot";
    g_bridge.log("scene.snapshot EXCEPTION " + Hex(ex));
    return false;
  }
  out.actors.reserve(n);
  for (int i = 0; i < n; i++) {
    const RawSnapActor& r = buf[i];
    vs::SnapshotActor a;
    a.formId = r.formId; a.formType = r.formType; a.baseId = r.baseId; a.cellId = r.cellId;
    a.x = r.x; a.y = r.y; a.z = r.z; a.heading = r.heading;
    a.lifeState = r.lifeState; a.dead = r.dead != 0; a.inCombat = r.inCombat != 0;
    a.combatTarget = r.combatTarget; a.killer = r.killer; a.packageId = r.packageId;
    a.weaponDrawn = r.weaponDrawn != 0; a.sitSleep = r.sitSleep; a.sneaking = r.sneaking != 0;
    a.hp = r.hp; a.hpMax = r.hpMax; a.perception = r.perception; a.sneak = r.sneak;
    for (int k = 0; k < 6; k++) a.limbs[k] = r.limbs[k];
    for (int k = 0; k < r.nDeadSeen; k++) a.deadSeen.push_back(r.deadSeen[k]);
    for (int k = 0; k < r.nDet; k++) {
      vs::DetectEntry d;
      d.formId = r.det[k].formId; d.level = r.det[k].level; d.value = r.det[k].value;
      d.x = r.det[k].x; d.y = r.det[k].y; d.z = r.det[k].z; d.time = r.det[k].time; d.los = r.det[k].los != 0;
      a.detected.push_back(d);
    }
    out.actors.push_back(std::move(a));
  }
  return true;
}

// ---- 0.7.0: 60 Hz head-following subtitles (main thread only; never caches raw Actor* or Tile* across frames) ----
struct ActiveFollow {
  vs::LineFollowSpec spec;
  long long expiresMs = 0;
};
std::map<std::string, ActiveFollow> g_follows;
bool g_linesHidden = false;
constexpr size_t kMaxFollows = 16;

using GetSceneGraphFn = void*(__cdecl*)();
using WorldToScreenFn = bool(__thiscall*)(void* cam, const float* pt, float* ox, float* oy, float* oz, float tol);
using TileSetFloatFn = void(__thiscall*)(void* tile, unsigned traitId, float val, bool propagate);

// Look up a child tile directly under HUDMainMenu by name; returns nullptr if missing or on fault.
// xNVSE GameUI.cpp:45,67: 0x011F350C is TileMenu*** g_tileMenuArray -> *g_tileMenuArray is TileMenu** (NiTArray.m_pBase).
void* SehFindHudTile(const char* tileName) {
  __try {
    void** arr = *(void***)(uintptr_t)kAddr_TileMenuArray;
    if (!arr) return nullptr;
    char* hud = (char*)arr[kHUDMainMenuIdx];
    if (!hud) return nullptr;
    const char* node = *(const char* const*)(hud + kTile_ChildHead);
    for (int steps = 0; node && steps < 512; steps++, node = *(const char* const*)(node + kTileNode_Next)) {
      char* child = *(char* const*)(node + kTileNode_Data);
      if (!child) continue;
      const char* nm = *(const char* const*)(child + kTile_NamePtr);
      if (nm && _stricmp(nm, tileName) == 0) return child;
    }
    return nullptr;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return nullptr; }
}

int SehHideHudTile(const char* tileName) {
  __try {
    void* t = SehFindHudTile(tileName);
    if (!t) return 0;
    auto setF = (TileSetFloatFn)(uintptr_t)kFn_Tile_SetFloatValue;
    setF(t, kTileVal_Visible, 0.f, true);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

// Find actor by FormID in ProcessLists high band, project its head through NiCamera::WorldPtToScreenPt3, update HUD tile.
// whyCode: 0=ok, 1=no_tile, 2=hidden, 3=no_actor, 4=no_cam, 5=off_screen
int SehUpdateFollowOne(unsigned actorId, const char* tileName, float headZ, float uiW, float uiH, float wrapW,
                       float tileH, float gap, bool hidden, bool* onScreen, float* outX, float* outY,
                       float* outSx, float* outSy, float* outSz, int* whyCode) {
  *onScreen = false; *outX = 0; *outY = 0; *outSx = 0; *outSy = 0; *outSz = 0; *whyCode = 0;
  __try {
    void* tile = SehFindHudTile(tileName);
    if (!tile) { *whyCode = 1; return 0; }
    auto setF = (TileSetFloatFn)(uintptr_t)kFn_Tile_SetFloatValue;
    if (hidden) { setF(tile, kTileVal_Visible, 0.f, true); *whyCode = 2; return 0; }

    // Find live Actor* in ProcessLists high-process band (zero stale pointers)
    const char* actor = nullptr;
    const char* pl = (const char*)(uintptr_t)kProcessLists;
    const char* const* base = *(const char* const* const*)(pl + kPL_Base);
    const unsigned max = *(const unsigned short*)(pl + kPL_Max);
    const unsigned head = *(const unsigned*)(pl + kPL_HeadHigh), tail = *(const unsigned*)(pl + kPL_TailHigh);
    if (base) {
      for (unsigned i = head; i <= tail && i < max; i++) {
        const char* a = base[i];
        if (a && *(const unsigned*)(a + kTESForm_FormID) == actorId) { actor = a; break; }
      }
    }
    if (!actor) { setF(tile, kTileVal_Visible, 0.f, true); *whyCode = 3; return 0; }

    auto getSG = (GetSceneGraphFn)(uintptr_t)kFn_Main_GetWorldSceneGraph;
    char* sg = (char*)getSG();
    void* cam = sg ? *(void* const*)(sg + kSceneGraph_Camera) : nullptr;
    if (!cam) { setF(tile, kTileVal_Visible, 0.f, true); *whyCode = 4; return 0; }

    const float* p = (const float*)(actor + kTESObjectREFR_Pos);
    float pt[3] = {p[0], p[1], p[2] + headZ};
    float sx = 0, sy = 0, sz = 0;
    auto proj = (WorldToScreenFn)(uintptr_t)kFn_NiCamera_WorldPtToScreenPt3;
    bool ok = proj(cam, pt, &sx, &sy, &sz, 1e-5f);
    *outSx = sx; *outSy = sy; *outSz = sz;
    if (!ok || sz <= 0.f || sz >= 1.f || sx < 0.f || sx > 1.f || sy < 0.f || sy > 1.f) {
      setF(tile, kTileVal_Visible, 0.f, true);
      *whyCode = 5;
      return 0;
    }
    float x = sx * uiW;
    float minX = wrapW * 0.5f, maxX = uiW - minX;
    if (x < minX) x = minX;
    if (x > maxX) x = maxX;
    float y = (1.f - sy) * uiH - tileH - gap;
    if (y < 0.f) y = 0.f;
    *onScreen = true; *outX = x; *outY = y;
    setF(tile, kTileVal_X, x, true);
    setF(tile, kTileVal_Y, y, true);
    setF(tile, kTileVal_Visible, 1.f, true);
    return 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return (int)GetExceptionCode(); }
}

void TickFollowedLines() {
  if (g_follows.empty()) return;
  long long now = UnixMs();
  static bool warned = false;
  for (auto it = g_follows.begin(); it != g_follows.end(); ) {
    if (it->second.expiresMs > 0 && now >= it->second.expiresMs) {
      SehHideHudTile(it->first.c_str());
      it = g_follows.erase(it);
      continue;
    }
    const auto& s = it->second.spec;
    bool on = false; float x = 0, y = 0, sx = 0, sy = 0, sz = 0; int why = 0;
    if (int ex = SehUpdateFollowOne(s.actorId, s.tile.c_str(), s.headZ, s.uiW, s.uiH, s.wrapW, s.tileH, s.gap,
                                    g_linesHidden, &on, &x, &y, &sx, &sy, &sz, &why)) {
      if (!warned) { warned = true; g_bridge.log("line.follow tick EXCEPTION " + Hex(ex) + " (reported once)"); }
    }
    ++it;
  }
}

bool FollowLine(const vs::LineFollowSpec& spec, vs::LineFollowResult& out, std::string& err) {
  if (g_follows.size() >= kMaxFollows && !g_follows.count(spec.tile)) { err = "too many followed lines"; return false; }
  ActiveFollow f;
  f.spec = spec;
  f.expiresMs = spec.ms > 0 ? UnixMs() + spec.ms : 0;
  g_follows[spec.tile] = f;
  int why = 0;
  if (int ex = SehUpdateFollowOne(spec.actorId, spec.tile.c_str(), spec.headZ, spec.uiW, spec.uiH, spec.wrapW,
                                  spec.tileH, spec.gap, g_linesHidden, &out.onScreen, &out.x, &out.y,
                                  &out.sx, &out.sy, &out.sz, &why)) {
    err = "exception " + Hex(ex) + " in line.follow";
    g_bridge.log("line.follow EXCEPTION " + Hex(ex) + ": " + spec.tile);
    g_follows.erase(spec.tile);
    return false;
  }
  static const char* kWhy[] = {"ok", "no_tile", "hidden", "no_actor", "no_cam", "off_screen"};
  out.why = (why >= 0 && why <= 5) ? kWhy[why] : "unknown";
  return true;
}

bool ClearLine(const std::string& tile, bool hasHidden, bool hidden, std::string&) {
  if (hasHidden) {
    g_linesHidden = hidden;
    for (auto& kv : g_follows) {
      if (hidden) SehHideHudTile(kv.first.c_str());
    }
    if (tile.empty()) return true;
  }
  if (tile.empty()) {
    for (auto& kv : g_follows) SehHideHudTile(kv.first.c_str());
    g_follows.clear();
  } else {
    SehHideHudTile(tile.c_str());
    g_follows.erase(tile);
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
  info->version = 10;  // 0.7.1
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
  g_events = (NVSEEventManagerInterface*)nvse->QueryInterface(kInterface_EventManager);
  if (g_console) g_stage->scripts.run = ScriptRun;
  if (g_script && g_script->CompileExpression && g_script->CallFunction) {
    g_stage->scripts.eval = ScriptEval;
    g_stage->scripts.detect = ReadDetection;
  }
  g_stage->scripts.snapshot = ReadSceneSnapshot;
  g_stage->scripts.lineFollow = FollowLine;
  g_stage->scripts.lineClear = ClearLine;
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
