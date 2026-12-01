@echo off
setlocal
title Updater WA-Gemini (Windows)
cd /d "%~dp0"

echo ==================================================
echo   WA-Gemini - Cek & Download Update Repositori
echo ==================================================
echo.

if exist "data\wa-gemini.db" (
  if not exist "data\pre-update-backups" mkdir "data\pre-update-backups"
  copy /Y "data\wa-gemini.db" "data\pre-update-backups\wa-gemini-before-update.db" >nul
  echo [OK] Backup database lokal tersimpan di data\pre-update-backups\
)

where git >nul 2>nul
if %errorlevel% neq 0 (
  echo [INFO] Git tidak ditemukan di PC ini.
  echo Gunakan menu "Setup & Update -> Cek Update Repo" langsung di browser WA-Gemini!
  pause
  exit /b 1
)

if not exist ".git" (
  echo [INFO] Folder ini bukan clone Git.
  echo Gunakan menu "Setup & Update -> Cek Update Repo" di browser untuk download update otomatis!
  pause
  exit /b 1
)

echo [1/4] Mengambil pembaruan dari GitHub...
git pull --ff-only
if %errorlevel% neq 0 (
  echo [GAGAL] git pull gagal. Pastikan tidak ada perubahan lokal atau pastikan login GitHub aktif.
  pause
  exit /b 1
)

echo [2/4] Memperbarui dependensi...
call npm install && call npm --prefix server install && call npm --prefix client install
if %errorlevel% neq 0 (
  echo [GAGAL] npm install gagal.
  pause
  exit /b 1
)

echo [3/4] Membuild ulang aplikasi...
call npm run build
if %errorlevel% neq 0 (
  echo [GAGAL] npm run build gagal.
  pause
  exit /b 1
)

echo.
echo [4/4] UPDATE SELESAI!
echo Silakan tutup jendela start-windows.bat yang lama (jika masih jalan)
echo lalu jalankan ulang start-windows.bat.
pause
exit /b 0
