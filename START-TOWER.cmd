@echo off
rem Starts Tower (new-vegas-shelter) (show control window + built-in job runner) under a small supervisor
rem that restarts it after updates or crashes. Keep this console open (minimize it).
rem Closing it stops Tower; the game keeps running.
title NV Tower (supervisor)
set AUTOSTART=
if /i "%~1"=="/autostart" set AUTOSTART=-Autostart
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\tower-supervisor.ps1" %AUTOSTART%
