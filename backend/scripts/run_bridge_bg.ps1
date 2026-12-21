# Test-only restart loop. No automatic entry arming or frontend secret loading.
$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RepoRoot
$env:AUREON_DEMO_ENTRY_ENABLED = "false"
while ($true) {
  & (Join-Path $RepoRoot ".venv\Scripts\python.exe") (Join-Path $RepoRoot "backend\scripts\mt5_supabase_sync.py")
  Start-Sleep -Seconds 5
}
