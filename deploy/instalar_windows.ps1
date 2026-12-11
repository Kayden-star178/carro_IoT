<#
Instala y publica la API en una instancia Windows Server de Amazon EC2.

Uso (PowerShell como Administrador, dentro de la carpeta del repositorio, con .env ya creado):
    powershell -ExecutionPolicy Bypass -File deploy\instalar_windows.ps1 -Dominio tu-subdominio.duckdns.org

Se puede ejecutar de nuevo sin problema.
#>
param(
    [Parameter(Mandatory = $true)][string]$Dominio
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # descargas mucho mas rapidas en PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Dir = Split-Path -Parent $PSScriptRoot
$CaddyDir = "C:\caddy"
$Tarea = "VehiculoIoT-API"

function Paso($texto) { Write-Host "`n==> $texto" -ForegroundColor Cyan }

# ---------- comprobaciones ----------
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
         ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Abre PowerShell con 'Ejecutar como administrador'." }
if (-not (Test-Path (Join-Path $Dir ".env"))) {
    throw "Falta $Dir\.env. Crealo con: copy .env.example .env ; notepad .env"
}

# ---------- Python ----------
Paso "Python"
$Python = "C:\Program Files\Python312\python.exe"
if (-not (Test-Path $Python)) {
    $instalador = Join-Path $env:TEMP "python-3.12.8-amd64.exe"
    Invoke-WebRequest -UseBasicParsing "https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe" -OutFile $instalador
    Start-Process $instalador -Wait -ArgumentList "/quiet", "InstallAllUsers=1", "PrependPath=1", "Include_test=0"
}
& $Python --version

# ---------- entorno virtual y dependencias ----------
Paso "Entorno virtual y dependencias"
if (-not (Test-Path (Join-Path $Dir ".venv\Scripts\python.exe"))) {
    & $Python -m venv (Join-Path $Dir ".venv")
}
$VenvPython = Join-Path $Dir ".venv\Scripts\python.exe"
& $VenvPython -m pip install --upgrade pip --quiet
& $VenvPython -m pip install -r (Join-Path $Dir "requirements.txt") --quiet
if ($LASTEXITCODE -ne 0) { throw "Fallo pip install." }

# ---------- certificado de RDS ----------
Paso "Certificado de AWS para TLS con RDS"
$Pem = Join-Path $Dir "rds-global-bundle.pem"   # *.pem esta en .gitignore
Invoke-WebRequest -UseBasicParsing "https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem" -OutFile $Pem
Write-Host "En .env usa: DB_SSL_CA=$($Pem -replace '\\','/')"

# ---------- Caddy (HTTPS/WSS) ----------
Paso "Caddy para $Dominio"
New-Item -ItemType Directory -Force -Path $CaddyDir | Out-Null
$CaddyExe = Join-Path $CaddyDir "caddy.exe"
if (-not (Test-Path $CaddyExe)) {
    Invoke-WebRequest -UseBasicParsing "https://caddyserver.com/api/download?os=windows&arch=amd64" -OutFile $CaddyExe
}
$plantilla = Get-Content (Join-Path $Dir "deploy\Caddyfile") -Raw
# UTF-8 sin BOM
[IO.File]::WriteAllText((Join-Path $CaddyDir "Caddyfile"), $plantilla.Replace("__DOMINIO__", $Dominio))

if (Get-Service caddy -ErrorAction SilentlyContinue) {
    Stop-Service caddy -Force
} else {
    # C:\caddy no tiene espacios: binPath sin comillas internas (PowerShell 5.1 las pierde).
    sc.exe create caddy start= auto binPath= "$CaddyExe run --config $CaddyDir\Caddyfile --adapter caddyfile" | Out-Null
    sc.exe failure caddy reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null
}
Start-Service caddy

# ---------- Firewall de Windows ----------
Paso "Firewall de Windows (80 y 443)"
foreach ($puerto in 80, 443) {
    $nombre = "Vehiculo IoT TCP $puerto"
    if (-not (Get-NetFirewallRule -DisplayName $nombre -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $nombre -Direction Inbound -Protocol TCP `
            -LocalPort $puerto -Action Allow | Out-Null
    }
}

# ---------- tarea programada de la API ----------
Paso "Tarea programada $Tarea (inicia con Windows, cuenta SYSTEM)"
$accion = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Dir\deploy\iniciar_api.ps1`""
$disparador = New-ScheduledTaskTrigger -AtStartup
$cuenta = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$ajustes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $Tarea -Action $accion -Trigger $disparador -Principal $cuenta `
    -Settings $ajustes -Force | Out-Null

Stop-ScheduledTask -TaskName $Tarea -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName $Tarea

# ---------- comprobacion ----------
Paso "Comprobacion local"
$respuesta = $null
for ($i = 0; $i -lt 20 -and -not $respuesta; $i++) {
    Start-Sleep -Seconds 3
    try { $respuesta = Invoke-RestMethod "http://127.0.0.1:8000/salud" -TimeoutSec 10 } catch { }
}
if ($respuesta) {
    $respuesta | ConvertTo-Json -Compress
    Write-Host "`nListo:" -ForegroundColor Green
    Write-Host "  Swagger UI : https://$Dominio/docs"
    Write-Host "  WebSocket  : wss://$Dominio/ws/vehiculos/{id_vehiculo}"
} else {
    Write-Host "`nLa API no respondio. Revisa: Get-Content $Dir\logs\api.log -Tail 40" -ForegroundColor Red
    exit 1
}
