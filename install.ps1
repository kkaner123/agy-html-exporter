$ErrorActionPreference = 'Stop'

$SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-html-exporter'

Write-Host "Installing agy-html-exporter..." -ForegroundColor Cyan
Write-Host "  From: $SourceDir"
Write-Host "  To:   $TargetDir"

if (-not (Test-Path $TargetDir)) {
  New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
}

$Items = @('plugin.json', 'README.md', 'assets', 'skills', 'scripts', 'sidecars')
foreach ($item in $Items) {
  $src = Join-Path $SourceDir $item
  $dst = Join-Path $TargetDir $item
  if (-not (Test-Path $src)) { continue }
  if ((Get-Item $src).PSIsContainer) {
    if (-not (Test-Path $dst)) { New-Item -ItemType Directory -Path $dst -Force | Out-Null }
    Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
  } else {
    Copy-Item -Path $src -Destination $dst -Force
  }
}

Write-Host "`nInstalled successfully!" -ForegroundColor Green
Write-Host "Next steps:"
Write-Host "  1. Open Antigravity -> Customizations / Plugins"
Write-Host "  2. Enable or refresh 'HTML Conversation Exporter' (restart if the panel does not appear yet)"
Write-Host "  3. Open 'HTML Export' in the right side pane, or run /export-html in chat."
