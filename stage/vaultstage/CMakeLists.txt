# VaultStage: xNVSE plugin for FalloutNV.exe 1.4.0.525 (32-bit). Build: tools\build-vaultstage.cmd
cmake_minimum_required(VERSION 3.20)
project(VaultStage CXX)

if(NOT CMAKE_SIZEOF_VOID_P EQUAL 4)
  message(FATAL_ERROR "VaultStage must be built 32-bit (x86): run from vcvars32.bat")
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# Static CRT: the plugin doesn't depend on which VC++ runtime the PC has.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
add_compile_options(/W4 /permissive- /utf-8 /EHsc /Zi)
add_compile_definitions(WIN32_LEAN_AND_MEAN NOMINMAX _CRT_SECURE_NO_WARNINGS)

add_library(vs_protocol STATIC src/protocol.cpp)
target_include_directories(vs_protocol PUBLIC src)

add_library(VaultStage SHARED src/plugin.cpp src/bridge.cpp src/exports.def)
target_link_libraries(VaultStage PRIVATE vs_protocol)
target_link_options(VaultStage PRIVATE /DEBUG /OPT:REF /OPT:ICF)

add_executable(protocol_test test/protocol_test.cpp)
target_link_libraries(protocol_test PRIVATE vs_protocol)

add_executable(bridge_test test/bridge_test.cpp src/bridge.cpp)
target_include_directories(bridge_test PRIVATE src)
