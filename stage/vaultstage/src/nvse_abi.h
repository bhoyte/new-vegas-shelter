// The slice of the xNVSE plugin ABI that VaultStage uses, and nothing else.
//
// Copied from ref/xNVSE/nvse/nvse/PluginAPI.h at tag 6.4.9 (github.com/xNVSE/NVSE), so VaultStage builds
// without xNVSE's internal headers. Layouts must match exactly; each block cites its source lines:
//   PluginHandle, kInterface_*      PluginAPI.h:24, 36-58
//   NVSEInterface (prefix)          PluginAPI.h:62-81   (we only read fields up to GetRuntimeDirectory)
//   NVSEMessagingInterface          PluginAPI.h:200-307
//   PluginInfo                      PluginAPI.h:1306-1316
//   RUNTIME_VERSION_1_4_0_525       nvse_plugin_example.vcxproj RUNTIME_VERSION=0x040020D0
//                                   (= MAKE_NEW_VEGAS_VERSION(4, 0, 525), nvse_version.h:13-14)
// All callbacks use the default calling convention (__cdecl), as in PluginAPI.h.
#pragma once
#include <cstdint>

namespace nvse {

using UInt32 = std::uint32_t;
using PluginHandle = UInt32;  // PluginAPI.h:24
constexpr PluginHandle kPluginHandle_Invalid = 0xFFFFFFFF;

enum : UInt32 {  // PluginAPI.h:36-58
  kInterface_Serialization = 0,
  kInterface_Console,
  kInterface_Messaging,
  kInterface_CommandTable,
};

constexpr UInt32 RUNTIME_VERSION_1_4_0_525 = 0x040020D0;

struct NVSEInterface {  // PluginAPI.h:62-81, prefix only: never read past GetRuntimeDirectory
  UInt32 nvseVersion;
  UInt32 runtimeVersion;
  UInt32 editorVersion;
  UInt32 isEditor;
  bool (*RegisterCommand)(void* info);
  void (*SetOpcodeBase)(UInt32 opcode);
  void* (*QueryInterface)(UInt32 id);
  PluginHandle (*GetPluginHandle)(void);
  bool (*RegisterTypedCommand)(void* info, UInt32 retnType);
  const char* (*GetRuntimeDirectory)();
  UInt32 isNogore;
};

struct NVSEMessagingInterface {  // PluginAPI.h:200-307
  struct Message {
    const char* sender;
    UInt32 type;
    UInt32 dataLen;
    void* data;
  };
  typedef void (*EventCallback)(Message* msg);
  enum : UInt32 {
    kMessage_PostLoad,          // 0
    kMessage_ExitGame,          // 1: exit to Windows from a menu
    kMessage_ExitToMainMenu,    // 2
    kMessage_LoadGame,          // 3
    kMessage_SaveGame,          // 4
    kMessage_ScriptPrecompile,  // 5
    kMessage_PreLoadGame,       // 6
    kMessage_ExitGame_Console,  // 7: 'qqq'
    kMessage_PostLoadGame,      // 8: data = bool, true if the load succeeded
    kMessage_PostPostLoad,      // 9
    kMessage_RuntimeScriptError,
    kMessage_DeleteGame,
    kMessage_RenameGame,
    kMessage_RenameNewGame,
    kMessage_NewGame,           // 14
    kMessage_DeleteGameName,
    kMessage_RenameGameName,
    kMessage_RenameNewGameName,
    kMessage_DeferredInit,      // 18
    kMessage_ClearScriptDataCache,
    kMessage_MainGameLoop,      // 20: "called each game loop"
  };
  UInt32 version;
  bool (*RegisterListener)(PluginHandle listener, const char* sender, EventCallback handler);
  bool (*Dispatch)(PluginHandle sender, UInt32 messageType, void* data, UInt32 dataLen, const char* receiver);
};

struct PluginInfo {  // PluginAPI.h:1306-1316
  enum : UInt32 { kInfoVersion = 1 };
  UInt32 infoVersion;
  const char* name;
  UInt32 version;
};

}  // namespace nvse
