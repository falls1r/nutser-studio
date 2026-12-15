param(
    [ValidateSet("x64", "x86", "arm64")]
    [string[]]$Arch = @("x64", "x86", "arm64")
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$fetch = Join-Path $PSScriptRoot "fetch-assets.ps1"
if (Test-Path $fetch) {
    $nsisAsset = Join-Path $root "src-tauri\nsis\makensis.exe"
    $runtimeAsset = Join-Path $root "src-tauri\runtimes\win-x64\nutser.exe"
    if (-not (Test-Path $nsisAsset) -or -not (Test-Path $runtimeAsset)) {
        & $fetch
    }
}
$targets = @{
    "x64"   = "x86_64-pc-windows-msvc"
    "x86"   = "i686-pc-windows-msvc"
    "arm64" = "aarch64-pc-windows-msvc"
}

foreach ($arch in $Arch) {
    $target = $targets[$arch]
    Write-Host "==> Windows $arch ($target)"
    rustup target add $target
    Push-Location $root
    try {
        cmd /c "npm run tauri build -- --target $target"
        if ($LASTEXITCODE -ne 0) {
            throw "Сборка для $target завершилась ошибкой."
        }
    }
    finally {
        Pop-Location
    }

    $bundle = Join-Path $root "src-tauri\target\$target\release\bundle\nsis"
    if (Test-Path $bundle) {
        $buildDir = Join-Path $root "build"
        New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
        Get-ChildItem $bundle -Filter "*.exe" | ForEach-Object {
            Copy-Item $_.FullName (Join-Path $buildDir $_.Name) -Force
            Write-Host "готово: build\$($_.Name)"
        }
    }
}
