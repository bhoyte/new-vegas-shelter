// File bridge (ADR-003, stage-protocol.md "Files"): an IO thread that tails vault_cmd.jsonl and appends to
// vault_events.jsonl. It touches files only, never game objects. Lines cross threads through two
// mutex-guarded queues: commands in (IO -> main), events out (main -> IO).
#pragma once
#include <atomic>
#include <deque>
#include <mutex>
#include <string>
#include <thread>

namespace vs {

class Bridge {
 public:
  // dir ends with a backslash. Creates it, recreates vault_events.jsonl empty, and starts reading
  // vault_cmd.jsonl from its current end (commands written before this game started are skipped).
  bool start(const std::wstring& dir, int pollMs = 10);
  void stop();  // writes whatever is queued, then joins the thread

  bool popCommand(std::string& line);  // main thread
  void pushEvent(std::string line);    // main thread (or anywhere); one JSON object, no newline

  void log(const std::string& text);   // VaultStage.log, any thread
  // Called on the IO thread once per poll (before writing events). Must touch no game objects.
  void setTick(void (*tick)()) { tick_ = tick; }
  std::wstring dir() const { return dir_; }

 private:
  void run();
  void readCommands();
  void writeEvents();
  std::wstring dir_, cmdPath_, evtPath_, logPath_;
  int pollMs_ = 10;
  long long cmdOffset_ = 0;
  std::string partial_;
  void* evt_ = nullptr;  // HANDLE, kept open for the session (shared read so Tower can tail it)
  void (*tick_)() = nullptr;
  std::thread thread_;
  std::atomic<bool> stop_{false};
  std::mutex inM_, outM_, logM_;
  std::deque<std::string> in_, out_;
};

}  // namespace vs
