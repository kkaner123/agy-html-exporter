$ErrorActionPreference = 'Stop'

$SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-html-exporter'

Write-Host "Installing agy-html-exporter..." -ForegroundColor Cyan
Write-Host "  From: $SourceDir"
Write-Host "  To:   $TargetDir"

if (Test-Path $TargetDir) {
  Remove-Item -Path $TargetDir -Recurse -Force
}
New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

$Items = @('plugin.json', 'README.md', 'assets', 'skills', 'scripts', 'sidecars')
foreach ($item in $Items) {
  $src = Join-Path $SourceDir $item
  if (Test-Path $src) {
    Copy-Item -Path $src -Destination $TargetDir -Recurse -Force
  }
}

Write-Host "`nInstalled successfully!" -ForegroundColor Green
Write-Host "Next steps:"
Write-Host "  1. Open Antigravity -> Customizations / Plugins"
Write-Host "  2. Enable or refresh 'HTML Conversation Exporter' (restart if the panel does not appear yet)"
Write-Host "  3. Open 'HTML Export' in the right side pane, or run /export-html in chat."
