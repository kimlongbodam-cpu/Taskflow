# Stop TeamFlow API (4000) + Frontend (3000)
foreach ($port in 4000, 3000) {
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object {
      if ($_.OwningProcess) {
        Write-Host "Stopping PID $($_.OwningProcess) on port $port"
        taskkill /PID $_.OwningProcess /T /F 2>$null | Out-Null
      }
    }
}
Write-Host "Done."
