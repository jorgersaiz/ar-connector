# Arranca (o para con -Parar, o borra con -Borrar) la instancia de pruebas aislada "arqa".
param([switch]$Parar, [switch]$Borrar)
$root = Split-Path $PSScriptRoot
$args = @('-p','arqa','--project-directory',$root,'--env-file',"$PSScriptRoot\qa.env",'-f',"$root\docker-compose.yml",'-f',"$PSScriptRoot\qa-override.yml")
if ($Borrar) { docker compose @args down -v }
elseif ($Parar) { docker compose @args stop }
else { docker compose @args up --build -d db backend frontend }
