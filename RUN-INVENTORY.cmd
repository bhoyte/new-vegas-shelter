@echo off
rem S-00: read-only inventory of the Fallout: New Vegas install. Writes .agent\out\000-fnv-inventory.log
title FNV inventory (read-only)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\fnv-inventory.ps1"
echo.
echo Log written to %~dp0.agent\out\000-fnv-inventory.log
pause
