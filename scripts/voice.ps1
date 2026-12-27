$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
$dir='src-tauri/target/voice'
New-Item -ItemType Directory -Force $dir | Out-Null
function Get-VerifiedAsset($url,$file,$sha) {
 if(!(Test-Path $file) -or (Get-FileHash $file).Hash -ne $sha) {
  curl.exe -fsSL --retry 3 $url -o $file
  if($LASTEXITCODE -or (Get-FileHash $file).Hash -ne $sha){throw "Invalid download: $file"}
 }
}
Get-VerifiedAsset 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' 'src-tauri/target/whisper.zip' 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
Expand-Archive src-tauri/target/whisper.zip -DestinationPath src-tauri/target/whisper -Force
Get-ChildItem src-tauri/target/whisper -Recurse -File -Include *.dll,whisper-cli.exe | Copy-Item -Destination $dir -Force
Get-VerifiedAsset 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin' "$dir/base.bin" '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'
Get-ChildItem $dir
