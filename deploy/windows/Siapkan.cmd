@echo off
rem Wizard persiapan otomatis server Windows Manajemen Sekolah.
rem Disarankan: klik kanan berkas ini lalu pilih "Run as administrator"
rem agar Firewall, RDP, dan jadwal cadangan otomatis ikut terpasang.
cd /d "%~dp0"
"runtime\node.exe" siapkan.mjs %*
echo.
pause
