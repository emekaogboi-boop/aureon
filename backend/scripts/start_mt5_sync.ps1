$ErrorActionPreference = "Stop"
$RepoRoot = "C:\Users\Emeka Ogboi\Desktop\aureon"
Set-Location $RepoRoot

Get-Content ".env.supabase" | ForEach-Object {
    if ($_ -match '^\s*([^#][^=]+?)\s*=\s*(.+?)\s*$') {
        [System.Environment]::SetEnvironmentVariable($matches[1], $matches[2], "Process")
    }
}

& "$RepoRoot\.venv\Scripts\python.exe" "$RepoRoot\backend\scripts\mt5_supabase_sync.py"
