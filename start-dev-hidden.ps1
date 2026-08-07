# Start TeamFlow API + Frontend in background (no console windows).
# Usage: right-click → Run with PowerShell, or:
#   powershell -ExecutionPolicy Bypass -File D:\Taskflow\start-dev-hidden.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"

function Stop-Port([int]$Port) {
  Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object {
      if ($_.OwningProcess) {
        taskkill /PID $_.OwningProcess /T /F 2>$null | Out-Null
      }
    }
}

function Start-Hidden([string]$CommandLine, [string]$WorkingDirectory) {
  $class = [wmiclass]"\\.\root\cimv2:Win32_Process"
  $startup = ([wmiclass]"\\.\root\cimv2:Win32_ProcessStartup").CreateInstance()
  $startup.ShowWindow = 0 # SW_HIDE — no terminal window
  return $class.Create($CommandLine, $WorkingDirectory, $startup)
}

Write-Host "Stopping old processes on 4000 / 3000..."
Stop-Port 4000
Stop-Port 3000
Start-Sleep 1

if (-not (Test-Path (Join-Path $Backend "dist-run\main.js"))) {
  Write-Host "Building backend..."
  Push-Location $Backend
  try {
    npx.cmd nest build
    if ($LASTEXITCODE -ne 0) { throw "nest build failed" }
  } finally {
    Pop-Location
  }
}

Write-Host "Starting API (hidden)..."
$apiCmd = "cmd.exe /c `"cd /d `"$Backend`" && node dist-run\main.js >> api.log 2>> api.err.log`""
$api = Start-Hidden $apiCmd $Backend
if ($api.ReturnValue -ne 0) { throw "API start failed ReturnValue=$($api.ReturnValue)" }

Write-Host "Starting Frontend (hidden)..."
$feCmd = "cmd.exe /c `"cd /d `"$Frontend`" && set NEXT_DIST_DIR=.next-dev&& npm.cmd run dev -- -p 3000 >> dev.log 2>> dev.err.log`""
$fe = Start-Hidden $feCmd $Frontend
if ($fe.ReturnValue -ne 0) { throw "Frontend start failed ReturnValue=$($fe.ReturnValue)" }

Write-Host "Waiting for health..."
$apiOk = $false
$feOk = $false
for ($i = 1; $i -le 45; $i++) {
  Start-Sleep 1
  if (-not $apiOk) {
    try {
      if ((Invoke-RestMethod "http://localhost:4000/api/v1/health" -TimeoutSec 2).data.status -eq "ok") {
        $apiOk = $true
      }
    } catch {}
  }
  if (-not $feOk) {
    try {
      if ((Invoke-WebRequest "http://localhost:3000" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) {
        $feOk = $true
      }
    } catch {}
  }
  if ($apiOk -and $feOk) { break }
}

Write-Host ""
Write-Host "API:  $(if ($apiOk) { 'OK' } else { 'DOWN — xem backend\api.err.log' })  http://localhost:4000/api/v1"
Write-Host "Web:  $(if ($feOk) { 'OK' } else { 'DOWN — xem frontend\dev.err.log' })  http://localhost:3000"
Write-Host "Logs: backend\api.log  |  frontend\dev.log"
Write-Host "Stop:  powershell -File $Root\stop-dev.ps1"
