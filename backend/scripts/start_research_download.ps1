# Run on the Windows VPS in the isolated development checkout. No MT5/Supabase access.
param(
    [ValidateSet("XAUUSD","EURUSD","BTCUSD","NASDAQ100")][string]$Symbol = "XAUUSD",
    [string]$Start = "2021-12-18",
    [string]$End = "2026-12-18",
    [string]$Root = "data/research-v3",
    [string]$Python = "python",
    [ValidateRange(1,4)][int]$Workers = 2,
    [int]$Divisor = 0,
    [switch]$RetryMissing
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "../..")
$BaseArgs = @("-m","backend.app.backtester.research_cli","download","--symbol",$Symbol,"--start",$Start,"--end",$End,"--root",$Root,"--workers","$Workers")
if ($Divisor -gt 0) { $BaseArgs += @("--divisor","$Divisor") }
if ($RetryMissing) { $BaseArgs += "--retry-missing" }
Write-Host "Starting resumable download to $Root. This does not trade. Interrupt/resume with the same command."
& $Python @BaseArgs
exit $LASTEXITCODE
