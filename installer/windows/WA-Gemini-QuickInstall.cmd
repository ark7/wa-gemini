@echo off
setlocal
title WA-Gemini - Unduh & Install Otomatis
echo ==================================================
echo   WA-Gemini - Installer 1-Klik (Windows x64)
echo ==================================================
echo.
echo Mengambil rilis installer terbaru dari GitHub (ark7/wa-gemini)...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/ark7/wa-gemini/releases/latest' -Headers @{'User-Agent'='WA-Gemini-Bootstrapper'};" ^
  "$exe = $rel.assets | Where-Object { $_.name -like 'WA-Gemini-Setup-*.exe' } | Select-Object -First 1;" ^
  "if (-not $exe) { throw 'Aset installer .exe belum tersedia pada GitHub Release terbaru.' }" ^
  "$out = Join-Path $env:TEMP $exe.name;" ^
  "Write-Host ('Mengunduh ' + $exe.name + ' ...');" ^
  "Invoke-WebRequest -Uri $exe.browser_download_url -OutFile $out -UseBasicParsing;" ^
  "Write-Host 'Menjalankan installer WA-Gemini...';" ^
  "Start-Process -FilePath $out"

if %errorlevel% neq 0 (
  echo.
  echo [INFO] Rilis .exe GitHub belum tersedia atau koneksi gagal.
  echo Membuka halaman GitHub Releases untuk download manual...
  start https://github.com/ark7/wa-gemini/releases
  pause
  exit /b 1
)

exit /b 0
