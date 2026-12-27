param([string]$Ticket,[string]$Reply)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
$compose=@('--context','desktop-linux','compose','--project-name','tec-local','--env-file','infrastructure/local/.env','-f','infrastructure/docker-compose.yml')
if (!$Ticket) {
 docker @compose exec -T db psql -U tec tec_local -c 'SELECT id,created,body,reply FROM tickets ORDER BY created DESC LIMIT 20'
} else {
 if (!$Reply) {throw 'Supply a reply'}
 "UPDATE tickets SET reply=:'reply' WHERE id=:'ticket';" | docker @compose exec -T db psql -U tec tec_local -v "ticket=$Ticket" -v "reply=$Reply"
}
