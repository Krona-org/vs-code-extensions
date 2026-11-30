param(
    [ValidateSet("code", "antigravity", "both")]
    [string]$Target = "both"
)

$releasesDir = Join-Path $PSScriptRoot "releases"
$vsixFiles = Get-ChildItem $releasesDir -Filter "*.vsix" | Sort-Object Name

if ($vsixFiles.Count -eq 0) {
    Write-Error "No .vsix files found in $releasesDir. Run: python pack_all.py"
    exit 1
}

function Install-WithCli($cliName) {
    $cmd = Get-Command $cliName -ErrorAction SilentlyContinue
    if (-not $cmd) {
        Write-Warning "CLI '$cliName' not found in PATH, skipping."
        return
    }
    Write-Host "=== Installing $($vsixFiles.Count) extensions via $cliName ===" -ForegroundColor Cyan
    foreach ($f in $vsixFiles) {
        Write-Host " -> $($f.Name)"
        & $cliName --install-extension $f.FullName --force
    }
}

if ($Target -eq "code" -or $Target -eq "both") {
    Install-WithCli "code"
}
if ($Target -eq "antigravity" -or $Target -eq "both") {
    Install-WithCli "antigravity"
}

Write-Host "`nDone! Reload IDE window (Ctrl+Shift+P -> Developer: Reload Window)." -ForegroundColor Green
