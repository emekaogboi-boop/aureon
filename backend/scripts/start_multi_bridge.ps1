$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$PyExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$BridgeScript = Join-Path $RepoRoot "backend\scripts\mt5_supabase_sync.py"

$Terminals = @(
    @{ ProfileId = "exness_demo_primary"; ExePath = "C:\Program Files\MetaTrader 5\terminal64.exe"; Symbols = "XAUUSDm,BTCUSDm,EURUSDm,USTECm" },
    @{ ProfileId = "prop_eval_100k"; ExePath = "C:\Program Files\MetaTrader 5 Prop\terminal64.exe"; Symbols = "XAUUSD,BTCUSD,EURUSD,US100" }
)

foreach ($t in $Terminals) {
    if (Test-Path $t.ExePath) {
        $env:AUREON_PROFILE_ID = $t.ProfileId
        $env:MT5_TERMINAL_PATH = $t.ExePath
        $env:AUREON_SYMBOLS = $t.Symbols
        Start-Process -FilePath $PyExe -ArgumentList "`"$BridgeScript`"" -WorkingDirectory $RepoRoot -WindowStyle Hidden
        Write-Output "Started bridge for $($t.ProfileId) -> $($t.ExePath) [$($t.Symbols)]"
    } else {
        Write-Output "Skipped $($t.ProfileId) (not installed at $($t.ExePath))"
    }
}
