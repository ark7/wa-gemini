@echo off
setlocal
title WA-Gemini - WhatsApp AI Sales & Supervisor
cd /d "%~dp0"

if not exist "server\dist\index.js" (
  echo [INFO] Aplikasi belum di-build. Jalankan install-windows.bat terlebih dahulu!
  pause
  exit /b 1
)

echo ==================================================
echo   Menjalankan WA-Gemini di http://localhost:3001
echo ==================================================
echo.
echo Pastikan 9Router sudah berjalan (port 20128) jika memakai provider 9Router.
echo Jangan tutup jendela ini selama tim Customer Service menggunakan aplikasi.
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3001"
node server\dist\index.js
pause
