param([ValidateSet("up","stop","status","backup","mail")][string]$Action="up")
$ErrorActionPreference="Stop"
$PSNativeCommandUseErrorActionPreference=$true
Set-Location "$PSScriptRoot/.."
$dir="infrastructure/local"
New-Item -ItemType Directory -Force "$dir/outbox","$dir/updates","$dir/backups" | Out-Null
if(!(Test-Path "$dir/.env")){Set-Content "$dir/.env" ("TEC_LOCAL_PASSWORD="+[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))}
$compose=@('--context','desktop-linux','compose','--project-name','tec-local','--env-file',"$dir/.env",'-f','infrastructure/docker-compose.yml')
if(!(Test-Path "$dir/public.txt")){node scripts/sign.mjs local | Set-Content "$dir/public.txt"}
switch($Action){
 'up'{docker @compose up --build -d}
 'stop'{docker @compose stop}
 'status'{docker @compose ps}
 'backup'{docker @compose exec -T db pg_dump -U tec -Fc tec_local > "$dir/backups/tec-$(Get-Date -Format yyyyMMdd-HHmmss).dump"}
 'mail'{Get-ChildItem "$dir/outbox/*.json" | Sort-Object LastWriteTime -Descending | Select-Object -First 3 | ForEach-Object {Get-Content -LiteralPath $_.FullName}}
}
