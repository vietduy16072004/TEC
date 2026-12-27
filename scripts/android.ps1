$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot/.."
if (!$env:ANDROID_HOME) { throw 'Set ANDROID_HOME to your Android SDK first.' }
if (!$env:NDK_HOME) {
    $env:NDK_HOME = Join-Path $env:ANDROID_HOME 'ndk/28.2.13676358'
}
if (!(Test-Path "$env:NDK_HOME/source.properties")) { throw 'Set NDK_HOME to your installed Android NDK.' }
# Keep developer paths out of Rust diagnostics embedded in public APKs.
$maps = @("--remap-path-prefix=$((Get-Location).Path)=/workspace/TEC")
if ($env:USERPROFILE) { $maps += "--remap-path-prefix=$env:USERPROFILE=/home/builder" }
$flags = if ($env:CARGO_ENCODED_RUSTFLAGS) { $env:CARGO_ENCODED_RUSTFLAGS -split [char]31 } else { $env:RUSTFLAGS -split '\s+' }
$env:CARGO_ENCODED_RUSTFLAGS = (@($flags | Where-Object { $_ }) + $maps) -join [char]31
rustup target add aarch64-linux-android x86_64-linux-android
npm.cmd run tauri -- android build --debug --apk --target aarch64 x86_64
