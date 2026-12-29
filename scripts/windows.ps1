param([switch]$Release,[switch]$Msix)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location "$PSScriptRoot/.."
$target="src-tauri/target"
if (!(Test-Path "$target/voice/small.bin") -or !(Test-Path "$target/voice/vad.bin") -or !(Test-Path "$target/voice/base.bin") -or !(Test-Path "$target/voice/whisper-cli.exe")) {
 & "$PSScriptRoot/voice.ps1"
}
npm.cmd run build
$profile=if($Release){'release'}else{'dev'}
cargo build --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol --profile $profile
$folder=if($Release){'release'}else{'debug'}
$dest="$target/windows"
New-Item -ItemType Directory -Force "$dest/voice" | Out-Null
Copy-Item "$target/$folder/tec.exe" "$dest/TEC.exe" -Force
Copy-Item "$target/voice/*" "$dest/voice/" -Force
if($Msix){
 $tool=Get-ChildItem "${env:ProgramFiles(x86)}/Windows Kits/10/bin/*/x64/makeappx.exe" | Sort-Object FullName -Descending | Select-Object -First 1
 if(!$tool){throw "Windows SDK MakeAppx is required."}
 $pkg="$target/msix"
 New-Item -ItemType Directory -Force "$pkg/Assets" | Out-Null
 Copy-Item "$dest/*" $pkg -Recurse -Force
 Copy-Item packaging/AppxManifest.xml $pkg -Force
 Copy-Item packaging/Assets/* "$pkg/Assets/" -Force
 & $tool.FullName pack /d $pkg /p "$target/TEC.msix" /o
}
