// VaultStage: the xNVSE plugin side of the stage protocol (S-01: sys.*, hb, ack over files).
//
// Threads (AGENTS.md rule 4, ADR-003): the IO thread (bridge.cpp) touches files only. Everything else,
// including every future game-object call, runs in OnMainGameLoop, which xNVSE calls on the game's main
// thread once per frame (kMessage_MainGameLoop, PluginAPI.h:271). S-01 reads no game memory and uses no
// offsets: only the xNVSE API in nvse_abi.h.

#include <windows.h>

#include <atomic>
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
  info->version = 1;  // 0.1.0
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
  g_bridge.setTick(OnIoTick);
  if (!g_bridge.start(pluginDir + L"VaultStage\\")) return false;
  g_bridge.log(std::string("VaultStage ") + vs::kVersion + " loaded, protocol " + std::to_string(vs::kProtocol) +
               ", xNVSE " + std::to_string(nvse->nvseVersion) + ", root " + root);
  if (!g_msg->RegisterListener(g_handle, "NVSE", OnMessage)) {
    g_bridge.log("RegisterListener failed");
    return false;
  }
  return true;
}

}  // extern "C"
