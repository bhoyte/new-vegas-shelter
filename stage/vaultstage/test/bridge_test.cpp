// Native test for the file bridge: old commands skipped, new ones read (incl. a line split across writes),
// events appended and readable while the bridge holds the file, rotation (file shrinks) handled.
#include <windows.h>

#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "bridge.h"

static int g_fail = 0, g_pass = 0;
#define CHECK(c) do { if (c) g_pass++; else { g_fail++; std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #c); } } while (0)

static std::wstring tempDir() {
  wchar_t t[MAX_PATH];
  GetTempPathW(MAX_PATH, t);
  std::wstring d = std::wstring(t) + L"vs_bridge_test_" + std::to_wstring(GetCurrentProcessId()) + L"\\";
  CreateDirectoryW(d.c_str(), nullptr);
  return d;
}
static void append(const std::wstring& f, const std::string& s) { std::ofstream o(f, std::ios::binary | std::ios::app); o << s; }
static std::string readAll(const std::wstring& f) { std::ifstream i(f, std::ios::binary); std::stringstream ss; ss << i.rdbuf(); return ss.str(); }
static volatile long g_ticks = 0;
static void onTick() { g_ticks = g_ticks + 1; }
static bool waitPop(vs::Bridge& b, std::string& line) { for (int k = 0; k < 100; k++) { if (b.popCommand(line)) return true; Sleep(5); } return false; }

int main() {
  std::wstring dir = tempDir();
  std::wstring cmd = dir + L"vault_cmd.jsonl", evt = dir + L"vault_events.jsonl";
  append(cmd, "{\"old\":1}\n");      // written before the game started
  append(evt, "stale events\n");     // from a previous session
  vs::Bridge b;
  b.setTick(onTick);
  CHECK(b.start(dir, 2));
  CHECK(readAll(evt).empty());       // events recreated empty
  std::string line;
  Sleep(30);
  CHECK(!b.popCommand(line));        // old command skipped
  append(cmd, "{\"a\":1}\r\n{\"b\":");
  CHECK(waitPop(b, line) && line == "{\"a\":1}");
  CHECK(!b.popCommand(line));        // half a line: not yet
  append(cmd, "2}\n");
  CHECK(waitPop(b, line) && line == "{\"b\":2}");
  b.pushEvent("{\"ev\":\"x\"}");
  b.pushEvent("{\"ev\":\"y\"}");
  Sleep(40);
  CHECK(readAll(evt) == "{\"ev\":\"x\"}\n{\"ev\":\"y\"}\n");  // readable while the bridge has it open
  // rotation: Tower renames the big command file away and starts a new one
  MoveFileW(cmd.c_str(), (cmd + L".old").c_str());
  append(cmd, "{\"c\":3}\n");
  CHECK(waitPop(b, line) && line == "{\"c\":3}");
  CHECK(g_ticks > 5);                // the IO thread called the tick hook on every poll
  b.pushEvent("{\"ev\":\"last\"}");
  b.stop();                          // flushes what is queued
  CHECK(readAll(evt).find("last") != std::string::npos);
  CHECK(readAll(dir + L"VaultStage.log").find("bridge stopped") != std::string::npos);
  std::printf("bridge_test: %d passed, %d failed\n", g_pass, g_fail);
  return g_fail ? 1 : 0;
}
