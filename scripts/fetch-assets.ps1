param([string]$Release = "v1.0.3-build2")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$nsis = Join-Path $root "src-tauri\nsis\makensis.exe"
$runtime = Join-Path $root "src-tauri\runtimes\win-x64\nutser.exe"

if ((Test-Path $nsis) -and (Test-Path $runtime)) {
    Write-Host "Build assets already present"
    exit 0
}

$url = if ($env:NUTSER_ASSETS_URL) {
    $env:NUTSER_ASSETS_URL
} else {
    "https://github.com/falls1r/nutser-studio/releases/download/$Release/build-assets.zip"
}

$temp = Join-Path ([System.IO.Path]::GetTempPath()) "nutser-build-assets.zip"
Write-Host "Downloading $url"
Invoke-WebRequest -Uri $url -OutFile $temp
Expand-Archive -Path $temp -DestinationPath (Join-Path $root "src-tauri") -Force
Remove-Item -Force $temp
Write-Host "Build assets extracted to src-tauri"
