@echo off
rem Builds stage\vaultstage (32-bit Release) and runs its native tests. Output: stage\vaultstage\build\VaultStage.dll
rem Needs VS 2022 Build Tools (wiki/host-stack.md "Build side").
setlocal
set "ROOT=%~dp0.."
rem Jobs started by Tower can arrive without System32 on PATH; vcvars then cannot run reg.exe and finds no Windows SDK
rem (2026-12-04: windows.h / stdio.h not found). Put it first.
if not defined SystemRoot set "SystemRoot=C:\Windows"
set "PATH=%SystemRoot%\system32;%SystemRoot%;%SystemRoot%\System32\Wbem;%PATH%"
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars32.bat" >nul 2>nul
if errorlevel 1 (echo vcvars32 failed & exit /b 1)
cmake -G Ninja -S "%ROOT%\stage\vaultstage" -B "%ROOT%\stage\vaultstage\build" -DCMAKE_BUILD_TYPE=Release >nul || exit /b 1
cmake --build "%ROOT%\stage\vaultstage\build" || exit /b 1
"%ROOT%\stage\vaultstage\build\protocol_test.exe" || exit /b 1
"%ROOT%\stage\vaultstage\build\bridge_test.exe" || exit /b 1
dumpbin /headers "%ROOT%\stage\vaultstage\build\VaultStage.dll" | findstr /c:"machine (x86)" >nul || (echo VaultStage.dll is not x86 & exit /b 1)
dumpbin /exports "%ROOT%\stage\vaultstage\build\VaultStage.dll" | findstr /r /c:"NVSEPlugin_Query" /c:"NVSEPlugin_Load"
echo VaultStage build ok
