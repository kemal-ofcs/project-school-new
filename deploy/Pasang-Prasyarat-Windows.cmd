@echo off
rem Wizard otomatis pemasangan prasyarat Windows (WSL 2, Docker, Cloudflared, Tailscale).
rem Klik kanan berkas ini lalu pilih "Run as administrator".
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pasang-prasyarat-windows.ps1" %*
echo.
pause
