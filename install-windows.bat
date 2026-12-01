@echo off
setlocal
title Installer WA-Gemini (Windows)
cd /d "%~dp0"

echo ==================================================
echo   WA-Gemini - Installer Otomatis untuk Windows
echo ==================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js belum terinstall!
  echo Silakan download dan install Node.js 22 LTS dari:
  echo   https://nodejs.org/
  echo Lalu jalankan ulang file install-windows.bat ini.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo Terdeteksi Node.js versi %NODE_VER%
echo.

echo [1/4] Menginstall dependensi root...
call npm install
if %errorlevel% neq 0 goto :fail

echo [2/4] Menginstall dependensi server...
call npm --prefix server install
if %errorlevel% neq 0 goto :fail

echo [3/4] Menginstall dependensi client...
call npm --prefix client install
if %errorlevel% neq 0 goto :fail

echo [4/4] Membuild aplikasi (server + frontend)...
call npm run build
if %errorlevel% neq 0 goto :fail

echo.
echo ==================================================
echo   INSTALASI BERHASIL!
echo   Langkah selanjutnya:
echo   1. Jalankan 9Router di CMD lain:  9router
echo   2. Klik ganda file: start-windows.bat
echo   3. Buka Panduan Setup di browser.
echo ==================================================
pause
exit /b 0

:fail
echo.
echo [GAGAL] Terjadi error saat instalasi. Periksa koneksi internet Anda dan coba lagi.
pause
exit /b 1
