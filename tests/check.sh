#!/usr/bin/env bash
# Everything that can be checked without the game. Run before every delivery.
#   bash tests/check.sh
# Adapted from cp2077-live/tests/check.sh (2026-11-22): no Lua here; adds the PowerShell parse
# check (AGENTS.md rule 8) and a short simulation smoke run.
set -u
cd "$(dirname "$0")/.."
fail=0
if [ -e tower/node_modules/typescript/bin/tsc ]; then
  (cd tower && node node_modules/typescript/bin/tsc --noEmit -p . && echo "tower typecheck ok") || fail=1
else
  echo "tower typecheck SKIPPED: TypeScript is not installed (npm install in tower/ needs the host's OK)"
fi
(cd tower && node --test --test-reporter=dot test/*.test.ts && echo "tower tests ok") || fail=1
(cd tower && node src/sim.ts --viewers 60 --hours 1 --seeds 1 --quiet && echo "sim smoke ok") || fail=1
if [ -e "/c/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/VC/Auxiliary/Build/vcvars32.bat" ]; then
  # the plugin build + its native tests (protocol_test, bridge_test); exit code is the build's, not grep's
  out=$(powershell.exe -NoProfile -Command "& cmd.exe /d /c '$(cygpath -w "$PWD/tools/build-vaultstage.cmd")'; exit \$LASTEXITCODE" 2>&1); rc=$?
  echo "$out" | tr -d '' | grep -E "passed|failed|build ok|error|FAIL"
  [ $rc -eq 0 ] || { echo "VaultStage build FAILED"; fail=1; }
else
  echo "VaultStage build SKIPPED: no VS 2022 Build Tools"
fi
ps1=$(ls tools/*.ps1 .agent/queue/*.ps1 2>/dev/null)
if [ -n "$ps1" ]; then
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/ps-parse-check.ps1 $ps1 | tr -d '\r' || fail=1
fi
[ $fail -eq 0 ] && echo "ALL CHECKS PASSED" || echo "CHECKS FAILED"
exit $fail
