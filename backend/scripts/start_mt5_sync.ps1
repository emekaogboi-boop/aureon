# Single, explicitly bound demo bridge. Keep entry opt-ins false.
$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RepoRoot
$env:AUREON_DEMO_ENTRY_ENABLED = "false"
& (Join-Path $RepoRoot ".venv\Scripts\python.exe") (Join-Path $RepoRoot "backend\scripts\mt5_supabase_sync.py")
