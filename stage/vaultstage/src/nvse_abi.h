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

// ---- S-02a: script commands (engine ladder rung 2) --------------------------------------------------------
enum : UInt32 { kInterface_Script = 6 };
enum : UInt32 { kInterface_EventManager = 8 };  // PluginAPI.h:36-58 (... Script 6, Data 7, EventManager 8)

// 0.6.0: xNVSE's event manager, only the members we call. PluginAPI.h:1042-1250 (NVSEEventManagerInterface):
// RegisterEvent, DispatchEvent, DispatchEventAlt, SetNativeEventHandler, RemoveNativeEventHandler, in that order.
// A native handler gets (nullptr, void* params[2]) with params[0] = the reference whose event list was marked and
// params[1] = the other form (EventManager.cpp:750-758, HandleGameEvent 1250-1299). Game events are deduplicated by
// xNVSE: the same (source, object, event) twice in a row is dropped (EventManager.cpp:1262).
struct NVSEEventManagerInterface {
  typedef void (*NativeEventHandler)(void* thisObj, void* parameters);
  void* RegisterEvent;
  void* DispatchEvent;
  void* DispatchEventAlt;
  bool (*SetNativeEventHandler)(const char* eventName, NativeEventHandler func);
  bool (*RemoveNativeEventHandler)(const char* eventName, NativeEventHandler func);
};
constexpr unsigned kTESObjectREFR_Pos = 0x30;  // float posX, posY, posZ (xNVSE GameObjects.h:142)

// 0.6.0: the engine's own noises. Each high-process actor keeps the last noise it made: HighProcess
// +0x3dc pActorsGeneratedDetectionEvent (decomp HighProcess.h:151; xNVSE GameProcess.h:1086 "detectionEvent 3DC").
// HighProcess::SetActorsDetectionEvent (0x00903e40, src/fallout/ai/highprocess.cpp) replaces it with a new one:
// iActionValue = the sound level argument, Location, fTimeStamp = combat timer, pRef. Layout from the constructor
// DetectionEvent::DetectionEvent (0x008fdb10) and DetectionEvent::LoadGame (0x008d72e0): 0x1C bytes.
constexpr unsigned kHigh_GeneratedEvent = 0x3DC;
constexpr unsigned kNoise_Action = 0x00;  // int (the "action" term of the detection formula's SOUND part)
constexpr unsigned kNoise_Pos = 0x04;     // NiPoint3
constexpr unsigned kNoise_Time = 0x10;    // float, CombatTimer_GetTimer() when made
constexpr unsigned kNoise_Type = 0x14;    // int iDetectionEventType (constructor: -1)
constexpr unsigned kNoise_Ref = 0x18;     // TESObjectREFR* (may be null)
// Where to find the high-process actors: ProcessLists, a global at 0x011e0e80 (decomp ProcessLists.h:4), holds
// MobileObjectProcessArray at +0x04 = NiTPrimitiveArray (vtable, T* m_pBase +4, u16 max/size/esize/grow +8..+0xe;
// NiTArray.h:16-17) then u32 head[4] and tail[4] indices per process level (MobileObjectProcessArray.h).
constexpr unsigned kProcessLists = 0x011E0E80;
constexpr unsigned kPL_Base = 0x04 + 0x04;    // MobileObject** m_pBase
constexpr unsigned kPL_Max = 0x04 + 0x08;     // u16 m_usMaxSize
constexpr unsigned kPL_HeadHigh = 0x04 + 0x10; // u32 head index, level 0 (high)
constexpr unsigned kPL_TailHigh = 0x04 + 0x20; // u32 tail index, level 0  // PluginAPI.h:36-58 (Serialization 0 ... ArrayVar 5, Script 6);
                                          // handed out by PluginManager.cpp:447-462 (runtime only)

struct NVSEConsoleInterface {  // PluginAPI.h:96-111, kVersion 3
  UInt32 version;
  bool (*RunScriptLine)(const char* buf, void* object);
  // v3: calling ref (or null) and optionally no console output while it runs
  bool (*RunScriptLine2)(const char* buf, void* callingRefr, bool bSuppressConsoleOutput);
};

// NVSEArrayVarInterface::Element, PluginAPI.h:389-410: an 8-byte union then a type byte. Read as plain data: we
// never run its destructor (which would free strings on the game heap, FormHeap_Free, not cited yet).
struct Element {
  union {
    char* str;
    void* arr;
    void* form;  // TESForm*
    double num;
  };
  unsigned char type;  // 0 invalid, 1 numeric, 2 form, 3 string, 4 array (PluginAPI.h:399-406)
};
static_assert(sizeof(Element) == 16, "Element layout");

struct NVSEScriptInterface {  // PluginAPI.h:585-622 (no version field; runtime only)
  bool (*CallFunction)(void* funcScript, void* callingObj, void* container, Element* result, unsigned char numArgs, ...);
  UInt32 (*GetFunctionParams)(void* funcScript, unsigned char* paramTypesOut);
  void* ExtractArgsEx;            // not used
  void* ExtractFormatStringArgs;  // not used
  bool (*CallFunctionAlt)(void* funcScript, void* callingObj, unsigned char numArgs, ...);
  void* (*CompileScript)(const char* scriptText);
  void* (*CompileExpression)(const char* expression);  // one line, result via CallFunction
};

// TESForm field offsets (the only game-object memory VaultStage reads in S-02a).
// ref/fnv_decomp/include/TESForm.h:19-27: TESForm (size 0x18) after BaseFormComponent's vtable (+0x00):
// cFormType +0x04, iFormFlags +0x08 (the FUN_00460340 note reads flags at +8), iFormID +0x0C.
// Agrees with xNVSE GameForms.h:333 (typeID at 004). Probe: `script.eval player` must return form 0x14.
constexpr unsigned kTESForm_FormType = 0x04;
constexpr unsigned kTESForm_FormID = 0x0C;

// ---- 0.4.0: detection records (rung 3, our plugin reading engine memory; wiki/perception.md) -----------------
// Every offset is cited twice, the decomp and JIP LN (github.com/jazzisparis/JIP-LN-NVSE nvse/GameProcess.h, which
// reads the same fields for GetDetectedActors / GetDetectionValue). The probe that proves them: the value at
// +0x08 must equal script GetDetectionValue for the same pair (perception.md).
constexpr unsigned char kFormType_ActorRef = 0x3B;     // ACHR, xNVSE GameForms.h enum FormType (59; seen for player)
constexpr unsigned char kFormType_CreatureRef = 0x3C;  // ACRE (60; seen for bighorners and the raven)
// MobileObject::pCurrentProcess +0x68 (decomp include/MobileObject.h:24, XBOX_RETAIL_PDB; JIP Actor::baseProcess,
// and its CanBePushed reads [ecx+0x68]).
constexpr unsigned kActor_Process = 0x68;
// BaseProcess (pdb size 0x30): m_eProcessType is the last member but one (+0x28, m_pCachedValues +0x2C;
// decomp include/BaseProcess.h:1107, PROCESS_TYPE.h: -1 none, 0 high, 1 middle high, 2 middle low, 3 low).
// JIP: BaseProcess::processLevel +0x28 ("cmp byte ptr [eax+0x28], 0" in CanBePushed).
constexpr unsigned kProcess_Level = 0x28;
// HighProcess: BSSimpleList<DetectionViewData*>* at +0x25C (actors it detects) and +0x260 (actors detecting it)
// (decomp include/HighProcess.h:47-48, PDB offsets; the decomp's element type there is wrong, BaseProcess.h:642
// gives DetectionViewData. JIP: tList<DetectionData> *detectedActors 25C, *detectingActors 260).
constexpr unsigned kHigh_Detected = 0x25C;
constexpr unsigned kHigh_Detecting = 0x260;
// BSSimpleList node: {T m_item +0x00, BSSimpleList* m_pkNext +0x04} (decomp include/BSSimpleList.h:7-8); the
// list pointer points at the head node itself.
constexpr unsigned kList_Item = 0x00;
constexpr unsigned kList_Next = 0x04;
// DetectionViewData (JIP's DetectionData, 0x24 bytes; the decomp has no layout, only the level enum
// BaseProcess.h:425-436: 0 lost, 1 unseen, 2 noticed, 3 seen):
constexpr unsigned kDet_Actor = 0x00;     // Actor*
constexpr unsigned kDet_Level = 0x04;     // UInt8 detectionLevel
constexpr unsigned kDet_Value = 0x08;     // SInt32 detectionValue
constexpr unsigned kDet_Location = 0x0C;  // NiPoint3 detectedLocation: where it believes the other actor is
constexpr unsigned kDet_Time = 0x18;      // float fTimeStamp (clock not identified yet)
constexpr unsigned kDet_InLOS = 0x1E;     // bool inLOS

// ---- 0.5.0: JohnnyGuitar NVSE's plugin messages (a published interface, not engine memory) ----------------------
// JohnnyGuitarNVSE (plugin name in nvse.log: "JohnnyGuitarNVSE", version 528) Dispatch()es every one of its events
// to all listeners: JG/events/JohnnyMessageData.hpp, identical at tag 5.28 and on master (checked 2026-11-29).
// The hooks behind NPCResponse (0x7630FD) and GeneralSubtitle (0x7052B8) are installed unconditionally at load
// (JG/events/JohnnyEvents.cpp at 5.28, lines 692-695), so no script handler is needed for the messages to flow.
constexpr const char* kJohnnySender = "JohnnyGuitarNVSE";
enum : UInt32 {  // JG_NVSE_MESSAGE_ID: JG_EVENT_BASE = 10000, then in order
  kJG_OnDying = 10001,          // data: Actor*
  kJG_OnPLChange = 10017,       // data: ProcessLevelChangeData
  kJG_OnNPCResponse = 10022,    // data: NPCResponseData
  kJG_OnGeneralSubtitle = 10023 // data: GeneralSubtitleData
};
struct JG_ProcessLevelChangeData { void* actor; UInt32 oldLevel; UInt32 newLevel; };
struct JG_NPCResponseData { UInt32 emotionId; UInt32 emotionValue; UInt32 responseNumber; const char* text; const char* voicePath; };
struct JG_GeneralSubtitleData { const char* text; void* target; float x, y, z; };  // target "usually the player"

struct PluginInfo {  // PluginAPI.h:1306-1316
  enum : UInt32 { kInfoVersion = 1 };
  UInt32 infoVersion;
  const char* name;
  UInt32 version;
};

// ---- 0.7.0: bulk scene snapshot + 60 Hz head-following subtitles (ADR-006, 2026-12-08) -------------------------
// Every offset is cited from ref/fnv_decomp (include/*.h, build/units.json) and ref/xNVSE (nvse/nvse/*.h).
// TESObjectREFR (fnv_decomp PlacedObjectInfo.h / TESObjectREFR.h; xNVSE GameObjects.h:139-142, STATIC_ASSERT baseForm==0x20):
constexpr unsigned kTESObjectREFR_BaseForm = 0x20;    // TESForm* baseForm
constexpr unsigned kTESObjectREFR_RotZ = 0x2C;        // float rotZ (radians)
constexpr unsigned kTESObjectREFR_ParentCell = 0x40;  // TESObjectCELL* pParentCell

// Actor (fnv_decomp Actor.h:99-129 XBOX_RETAIL_PDB; xNVSE GameObjects.h:486-494):
constexpr unsigned kActor_AVOwner = 0xA4;        // ActorValueOwner avOwner (xNVSE GameForms.h:1325-1330: vtable slot 3 GetCurrentActorValue, slot 8 GetPermanentActorValue)
constexpr unsigned kActor_MyKiller = 0xC0;       // Actor* pMyKiller
constexpr unsigned kActor_InCombat = 0x104;      // bool bInCombat
constexpr unsigned kActor_LifeState = 0x108;     // ACTOR_LIFE_STATE eLifeState (1=dying, 2=dead)
constexpr unsigned kActor_CombatTarget = 0x128;  // Actor* pCurrentCombatTarget
constexpr unsigned kFn_Actor_IsSneaking = 0x004997B0;  // bool __thiscall Actor::IsSneaking() (units.json)

// BaseProcess / MiddleHighProcess (fnv_decomp MiddleHighProcess.h:75-108 XBOX_RETAIL_PDB; xNVSE GameProcess.h:97,705):
constexpr unsigned kProcess_CurrentPackage = 0x04;   // PackageInfo.package (TESPackage*)
constexpr unsigned kMidHigh_DeadDetectList = 0xC8;   // BSSimpleList<TESObjectREFR*> DeadDetectList (not a pointer: embedded head node!)
constexpr unsigned kMidHigh_WeaponDrawn = 0x135;     // bool bWeaponDrawn
constexpr unsigned kMidHigh_SitSleepState = 0x13D;   // unsigned char cSitSleepState

// ActorValue::Index (fnv_decomp include/ActorValue.h:14-48):
constexpr int kAV_Perception = 6;
constexpr int kAV_Health = 16;
constexpr int kAV_PerceptionCond = 25;   // head
constexpr int kAV_EnduranceCond = 26;    // torso
constexpr int kAV_LeftAttackCond = 27;   // left arm
constexpr int kAV_RightAttackCond = 28;  // right arm
constexpr int kAV_LeftMobilityCond = 29; // left leg
constexpr int kAV_RightMobilityCond = 30;// right leg
constexpr int kAV_Sneak = 42;

// World camera & projection (fnv_decomp units.json, NiNode.h:22 size 0xAC, BSSceneGraph.h:5 5 members, SceneGraph.h:7 size 0xC0; xNVSE NiObjects.h:275,286):
constexpr unsigned kFn_Main_GetWorldSceneGraph = 0x0045C670;  // SceneGraph* __cdecl Main_GetWorldSceneGraph()
constexpr unsigned kSceneGraph_Camera = 0xAC;                 // NiCamera* camera (first of 5 BSSceneGraph members after 0xAC NiNode)
constexpr unsigned kFn_NiCamera_WorldPtToScreenPt3 = 0x00A6FDB0;  // bool __thiscall(const float pt[3], float& x, float& y, float& z, float tol)

// HUDMainMenu tile lookup & update (fnv_decomp Tile.h:228-230; xNVSE GameUI.cpp:45, GameUI.h:91-95, GameTiles.h:35-37,160,250-260, GameTiles.cpp:91):
constexpr unsigned kAddr_TileMenuArray = 0x011F350C;  // TileMenu*** g_tileMenuArray
constexpr unsigned kHUDMainMenuIdx = 3;               // kMenuType_HUDMain (1004) - kMenuType_Min (1001)
constexpr unsigned kTile_ChildHead = 0x04;            // Tile::ChildNode* head (DList<Tile> / NiTPointerList<Tile*>)
constexpr unsigned kTileNode_Next = 0x00;             // ChildNode* next
constexpr unsigned kTileNode_Data = 0x08;             // Tile* data
constexpr unsigned kTile_NamePtr = 0x20;              // BSStringT<char>::m_data (const char*)
constexpr unsigned kFn_Tile_SetFloatValue = 0x00A012D0;  // void __thiscall(UInt32 traitID, float val, bool propagate)
constexpr unsigned kTileVal_X = 0x0FA1;
constexpr unsigned kTileVal_Y = 0x0FA2;
constexpr unsigned kTileVal_Visible = 0x0FA3;

// ---- 0.8.0: Item 8 — NavMesh cover & A* pathing, CombatCoverMap, DialogMenu player choices (2026-12-08) -----
// All offsets dual-cited from ref/fnv_decomp (include/*.h, build/units.json) and ref/xNVSE (nvse/nvse/*.h).
// TES singleton & loaded cells (fnv_decomp units.json:906 g_TES=0x011DEA10, TES.h:79 pInteriorCell=+0x34,
// units.json:37077 TES_GetCellForPoint=0x004519D0; xNVSE GameForms.h:69 kFormType_TESObjectCELL=0x39,
// GameForms.h:3589 STATIC_ASSERT(offsetof(TESObjectCELL, navmeshes) == 0x64)):
constexpr unsigned kAddr_TES = 0x011DEA10;                     // TES** g_TES
constexpr unsigned kTES_InteriorCell = 0x34;                   // TESObjectCELL* pInteriorCell
constexpr unsigned kFn_TES_GetCellForPoint = 0x004519D0;       // TESObjectCELL* __thiscall(NiPoint3 pt)
constexpr unsigned char kFormType_Cell = 0x39;                 // TESObjectCELL (57)
constexpr unsigned kCell_NavMeshes = 0x64;                     // BSSimpleArray<NavMesh*, 1024>*

// BSSimpleArray<T> (fnv_decomp BSSimpleArray.h:20-22: vtable +0x00, pBuffer +0x04, iSize +0x08, capacity +0x0C):
constexpr unsigned kArr_Buf = 0x04;
constexpr unsigned kArr_Size = 0x08;

// NavMesh (fnv_decomp NavMesh.h:169-175, size 0x108 matching xNVSE GameForms.h:3711):
constexpr unsigned kNavMesh_Vertices = 0x28;                   // BSSimpleArray<float[3]> (12 B each)
constexpr unsigned kNavMesh_Triangles = 0x38;                  // BSSimpleArray<NavMeshTriangle> (16 B each)
constexpr unsigned kNavMesh_CoverArray = 0x78;                 // BSSimpleArray<uint16_t> cover triangle indices
// NavMeshTriangle (fnv_decomp NavMeshTriangle.h:13-30, size 0x10, no vtable):
//   +0x00 uint16_t Vertices[3], +0x06 uint16_t Triangles[3], +0x0C uint32_t TriangleFlags
constexpr unsigned kNavTri_CoverMask = 0x0FBE0000;             // NavMeshTriangle::HasFlags 0x00690770
constexpr unsigned kNavTri_NoLarge = 0x00000010;
constexpr unsigned kNavTri_Preferred = 0x00000040;
constexpr unsigned kNavTri_Water = 0x00000200;

// CombatManager & CombatCoverMap (fnv_decomp units.json:49382 g_CombatManager=0x011F1958, CombatManager.h:31
// pCoverMap=+0x18, NiTMapBase.h:44-46 m_uiCount=+0x0C, units.json:32942 Actor_GetCombatController=0x008A02D0,
// CombatController.h:84 m_pkCurrentProcedure=+0x84, CombatProcedure.h:59 GetType=vtbl[13],
// CombatProcedureBeInCover.h:46-49 eState=+0x10, CurrentCoverPosition=+0x18, CurrentFirePosition=+0x24):
constexpr unsigned kAddr_CombatManager = 0x011F1958;           // CombatManager**
constexpr unsigned kCombatMgr_CoverMap = 0x18;                 // CombatCoverMap* (NiTMapBase)
constexpr unsigned kNiTMap_Count = 0x0C;                       // unsigned int m_uiCount
constexpr unsigned kFn_Actor_GetCombatController = 0x008A02D0; // CombatController* __thiscall()
constexpr unsigned kCombatCtrl_CurProc = 0x84;                 // CombatProcedure*
constexpr unsigned kCombatProc_VtblGetType = 13;               // virtual int GetType() (7 == BE_IN_COVER)
constexpr unsigned kBeInCover_State = 0x10;                    // COVER_STATE eState (0..7)
constexpr unsigned kBeInCover_CoverPos = 0x18;                 // float[3] CurrentCoverPosition
constexpr unsigned kBeInCover_FirePos = 0x24;                  // float[3] CurrentFirePosition

// DialogMenu player choice observer (xNVSE GameUI.h:91,98 kMenuType_Dialog=0x3F1 -> idx 8 in g_tileMenuArray,
// GameTiles.h:296 TileMenu::menu=+0x3C; fnv_decomp DialogMenu.h:47-54):
constexpr unsigned kDialogMenuIdx = 8;                         // kMenuType_Dialog (1009) - kMenuType_Min (1001)
constexpr unsigned kTileMenu_Menu = 0x3C;                      // Menu* menu
constexpr unsigned kDialog_State = 0x28;                       // DialogState eDialogState (3 = ePlaySpeech)
constexpr unsigned kDialog_Speaker = 0x80;                     // MobileObject* pSpeaker
constexpr unsigned kDialog_CurrTopicID = 0x84;                 // char strCurrTopicID[128]

}  // namespace nvse
