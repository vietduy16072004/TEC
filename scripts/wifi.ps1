#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [string]$Program = "$PSScriptRoot/../src-tauri/target/TEC-Local/TEC.exe",
    [string]$InterfaceAlias = 'Wi-Fi',
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$names = @('TEC-Sandbox-WiFi-48191','TEC-Sandbox-mDNS-5353')
if ($Remove) {
    foreach ($name in $names) {
        Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    }
    return
}
$exe = (Resolve-Path -LiteralPath $Program).Path
if ([IO.Path]::GetFileName($exe) -ne 'TEC.exe') { throw 'Select the TEC sandbox executable.' }
$ip = Get-NetIPAddress -InterfaceAlias $InterfaceAlias -AddressFamily IPv4 -AddressState Preferred |
    Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object -First 1
if (!$ip -or $ip.PrefixLength -lt 8) { throw 'Connect to a trusted IPv4 Wi-Fi network first.' }
$bytes = [ipaddress]::Parse($ip.IPAddress).GetAddressBytes()
for ($i=0; $i -lt 4; $i++) {
    $bits = [Math]::Clamp([int]$ip.PrefixLength - 8*$i,0,8)
    $bytes[$i] = $bytes[$i] -band (255 -shl (8-$bits))
}
$subnet = ($bytes -join '.') + '/' + $ip.PrefixLength
$profile = (Get-NetConnectionProfile -InterfaceIndex $ip.InterfaceIndex).NetworkCategory.ToString()
if ($profile -notin @('Private','Public')) { throw 'Use a trusted non-domain Wi-Fi network.' }
$params = @{
    Direction='Inbound'; Action='Allow'; Program=$exe; InterfaceAlias=$InterfaceAlias
    Profile=$profile; RemoteAddress=$subnet; EdgeTraversalPolicy='Block'
}
foreach ($index in 0,1) {
    $name=$names[$index]
    Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    $protocol=@('TCP','UDP')[$index]
    $port=@(48191,5353)[$index]
    New-NetFirewallRule @params -Name $name -DisplayName $name -Protocol $protocol -LocalPort $port |
        Select-Object DisplayName,Enabled,Profile
}
Write-Host "TEC Wi-Fi access is limited to $exe on $InterfaceAlias ($profile), from $subnet. Run with -Remove after testing."
