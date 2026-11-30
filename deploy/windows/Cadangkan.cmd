@echo off
rem Cadangan folder data. Aplikasi dihentikan sebentar supaya berkas database
rem utuh, folder data dikemas ke cadangan\, lalu aplikasi dinyalakan lagi.
rem Hanya 14 salinan terbaru yang disimpan.
rem Pasang-otomatis.cmd menjadwalkannya setiap hari pukul 02.00.
cd /d "%~dp0"
set KOS_JALAN=0
if exist "data\mulai.pid" set KOS_JALAN=1
if "%KOS_JALAN%"=="1" call Hentikan.cmd
if not exist "cadangan" mkdir "cadangan"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $nama='cadangan\data-'+(Get-Date -Format 'yyyyMMdd-HHmm')+'.zip'; Compress-Archive -Path 'data\*' -DestinationPath $nama -Force; Get-ChildItem 'cadangan\data-*.zip' | Sort-Object Name -Descending | Select-Object -Skip 14 | Remove-Item; Write-Output ('Tersimpan: '+$nama)"
set KOS_HASIL=%errorlevel%
rem Dinyalakan lagi walau pengemasan gagal, supaya aplikasi tidak tertinggal mati.
if "%KOS_JALAN%"=="1" (
  schtasks /Query /TN "Manajemen Sekolah" >nul 2>&1
  if errorlevel 1 (
    start "" "%~dp0Mulai.cmd"
  ) else (
    schtasks /Run /TN "Manajemen Sekolah" >nul
  )
)
if not "%KOS_HASIL%"=="0" echo Cadangan gagal dibuat.
exit /b %KOS_HASIL%
