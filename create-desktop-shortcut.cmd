@echo off
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0launch-route2.ps1" -CreateShortcut
if errorlevel 1 (
    pause
    exit /b 1
)
