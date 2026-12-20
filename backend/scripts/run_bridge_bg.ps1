while ($true) {
  Get-Content .env.supabase,.env,frontend\.env.local -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') {
      [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim().Trim([char]34).Trim([char]39), 'Process')
    }
  }
  .\.venv\Scripts\python.exe .\backend\scripts\mt5_supabase_sync.py
  Start-Sleep -Seconds 5
}
