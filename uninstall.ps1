$ErrorActionPreference = 'Stop'

$TargetDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-html-exporter'

if (Test-Path $TargetDir) {
  Remove-Item -Path $TargetDir -Recurse -Force
  Write-Host "Removed $TargetDir" -ForegroundColor Green
  Write-Host "Restart Antigravity (or refresh Plugins) to unload the plugin completely."
} else {
  Write-Host "Plugin directory not found: $TargetDir" -ForegroundColor Yellow
}
