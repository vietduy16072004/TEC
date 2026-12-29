$ErrorActionPreference='Stop'
$target=Join-Path $PSScriptRoot '../src-tauri/target'
if(Test-Path "$PSScriptRoot/TEC.exe"){ $target=$PSScriptRoot }
$dir=Join-Path $target 'voice'
New-Item -ItemType Directory -Force $dir | Out-Null
function Get-VerifiedAsset($url,$file,$sha) {
 if(!(Test-Path $file) -or (Get-FileHash $file).Hash -ne $sha) {
  curl.exe -fsSL --retry 3 $url -o $file
  if($LASTEXITCODE -or (Get-FileHash $file).Hash -ne $sha){throw "Invalid download: $file"}
 }
}
Get-VerifiedAsset 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' "$target/whisper.zip" 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
Expand-Archive "$target/whisper.zip" -DestinationPath "$target/whisper" -Force
Get-ChildItem "$target/whisper" -Recurse -File -Include *.dll,whisper-cli.exe | Copy-Item -Destination $dir -Force
Get-VerifiedAsset 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin' "$dir/base.bin" '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'
Get-VerifiedAsset 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin' "$dir/small.bin" 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'
Get-VerifiedAsset 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin' "$dir/vad.bin" '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf'
Get-ChildItem $dir
