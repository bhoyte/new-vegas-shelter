#include "bridge.h"

#include <windows.h>

#include <chrono>
#include <vector>

namespace vs {

static std::string nowStamp() {
  SYSTEMTIME st;
  GetLocalTime(&st);
  char b[32];
  snprintf(b, sizeof b, "%02d:%02d:%02d.%03d ", st.wHour, st.wMinute, st.wSecond, st.wMilliseconds);
  return b;
}

void Bridge::log(const std::string& text) {
  std::lock_guard<std::mutex> g(logM_);
  HANDLE h = CreateFileW(logPath_.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return;
  std::string line = nowStamp() + text + "\r\n";
  DWORD w = 0;
  WriteFile(h, line.data(), (DWORD)line.size(), &w, nullptr);
  CloseHandle(h);
}

bool Bridge::start(const std::wstring& dir, int pollMs) {
  dir_ = dir;
  pollMs_ = pollMs;
  cmdPath_ = dir + L"vault_cmd.jsonl";
  evtPath_ = dir + L"vault_events.jsonl";
  logPath_ = dir + L"VaultStage.log";
  CreateDirectoryW(dir.c_str(), nullptr);  // the plugin's own folder under Data\NVSE\Plugins
  // fresh log per session
  HANDLE lh = CreateFileW(logPath_.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (lh != INVALID_HANDLE_VALUE) CloseHandle(lh);
  // events: recreated empty at game start (Tower notices the shrink and the new boot id)
  evt_ = CreateFileW(evtPath_.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                     CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (evt_ == INVALID_HANDLE_VALUE) {
    evt_ = nullptr;
    log("cannot create vault_events.jsonl (error " + std::to_string(GetLastError()) + ")");
    return false;
  }
  // commands: skip what is already there
  WIN32_FILE_ATTRIBUTE_DATA fa;
  if (GetFileAttributesExW(cmdPath_.c_str(), GetFileExInfoStandard, &fa))
    cmdOffset_ = ((long long)fa.nFileSizeHigh << 32) | fa.nFileSizeLow;
  log("bridge started, skipping " + std::to_string(cmdOffset_) + " bytes of old commands");
  stop_ = false;
  thread_ = std::thread([this] { run(); });
  return true;
}

void Bridge::stop() {
  if (!thread_.joinable()) return;
  stop_ = true;
  thread_.join();
  writeEvents();
  if (evt_) CloseHandle((HANDLE)evt_);
  evt_ = nullptr;
  log("bridge stopped");
}

bool Bridge::popCommand(std::string& line) {
  std::lock_guard<std::mutex> g(inM_);
  if (in_.empty()) return false;
  line = std::move(in_.front());
  in_.pop_front();
  return true;
}

void Bridge::pushEvent(std::string line) {
  std::lock_guard<std::mutex> g(outM_);
  out_.push_back(std::move(line));
}

void Bridge::run() {
  while (!stop_) {
    readCommands();
    if (tick_) tick_();
    writeEvents();
    Sleep(pollMs_);
  }
}

void Bridge::readCommands() {
  HANDLE h = CreateFileW(cmdPath_.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                         OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return;  // Tower hasn't written yet
  LARGE_INTEGER size;
  if (!GetFileSizeEx(h, &size)) { CloseHandle(h); return; }
  if (size.QuadPart < cmdOffset_) {  // Tower rotated the file (renamed to .old): start over
    cmdOffset_ = 0;
    partial_.clear();
  }
  if (size.QuadPart > cmdOffset_) {
    long long want = size.QuadPart - cmdOffset_;
    if (want > (1 << 20)) want = 1 << 20;
    std::vector<char> buf((size_t)want);
    LARGE_INTEGER pos;
    pos.QuadPart = cmdOffset_;
    DWORD got = 0;
    if (SetFilePointerEx(h, pos, nullptr, FILE_BEGIN) && ReadFile(h, buf.data(), (DWORD)want, &got, nullptr) && got) {
      cmdOffset_ += got;
      partial_.append(buf.data(), got);
      size_t start = 0, nl;
      std::lock_guard<std::mutex> g(inM_);
      while ((nl = partial_.find('\n', start)) != std::string::npos) {
        std::string line = partial_.substr(start, nl - start);
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (!line.empty()) in_.push_back(std::move(line));
        start = nl + 1;
      }
      partial_.erase(0, start);
    }
  }
  CloseHandle(h);
}

void Bridge::writeEvents() {
  std::deque<std::string> batch;
  {
    std::lock_guard<std::mutex> g(outM_);
    batch.swap(out_);
  }
  if (batch.empty() || !evt_) return;
  std::string all;
  for (auto& l : batch) { all += l; all += '\n'; }
  DWORD w = 0;
  WriteFile((HANDLE)evt_, all.data(), (DWORD)all.size(), &w, nullptr);
}

}  // namespace vs
