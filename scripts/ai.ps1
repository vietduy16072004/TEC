$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
$target="src-tauri/target/windows/ai"
New-Item -ItemType Directory -Path $target -Force | Out-Null
function Get-TecAsset($Url,$Path,$Hash){
 if(!(Test-Path -LiteralPath $Path)){
  curl.exe -fsSL --retry 3 --connect-timeout 20 --max-time 600 -o "$Path.partial" $Url
  if($LASTEXITCODE -or (Get-FileHash -LiteralPath "$Path.partial").Hash -ne $Hash){throw "Cannot verify $Path"}
  Move-Item -LiteralPath "$Path.partial" -Destination $Path
 }
 if((Get-FileHash -LiteralPath $Path).Hash -ne $Hash){throw "Unexpected contents at $Path"}
}
Get-TecAsset 'https://github.com/ggml-org/llama.cpp/releases/download/b13735/llama-b13735-bin-win-cpu-x64.zip' 'src-tauri/target/llama-b13735.zip' '00c6c040dd4937e81dd1a0c9960a2e7c26d6b72eb80c0c69d4c42e1f679c21fc'
Expand-Archive -LiteralPath src-tauri/target/llama-b13735.zip -DestinationPath $target -Force
Get-TecAsset 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf' "$target/model.gguf" '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
Invoke-WebRequest 'https://raw.githubusercontent.com/ggml-org/llama.cpp/b13735/LICENSE' -OutFile "$target/LICENSE-llama.cpp.txt"
Invoke-WebRequest 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/LICENSE' -OutFile "$target/LICENSE-Qwen.txt"
Write-Output 'AI assets ready'
