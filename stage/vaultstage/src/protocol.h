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
constexpr const char* kVersion = "0.1.0";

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
