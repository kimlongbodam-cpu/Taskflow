@echo off
cd /d "%~dp0"
if not exist "dist-run\main.js" (
  echo Building backend...
  call npx.cmd nest build
  if errorlevel 1 exit /b 1
)
echo Starting TeamFlow API on http://localhost:4000/api/v1
node dist-run\main.js
