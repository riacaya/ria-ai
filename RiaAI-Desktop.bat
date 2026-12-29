@echo off
setlocal
cd /d "%~dp0app"

echo Starting Ria AI Desktop...
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm tidak ditemukan. Install Node.js dulu.
  pause
  exit /b 1
)

call npm run desktop
if errorlevel 1 (
  echo.
  echo [ERROR] Gagal menjalankan desktop.
  echo Coba: cd /d "%~dp0app" ^&^& npm run desktop:install
  pause
  exit /b 1
)
