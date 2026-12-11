<#
Trae la ultima version desde GitHub y reinicia la API (Windows Server).
Uso (PowerShell como Administrador, dentro de la carpeta del repositorio):
    powershell -ExecutionPolicy Bypass -File deploy\actualizar_windows.ps1
#>
$ErrorActionPreference = "Stop"
$Dir = Split-Path -Parent $PSScriptRoot
Set-Location $Dir

git pull
& (Join-Path $Dir ".venv\Scripts\python.exe") -m pip install -r requirements.txt --quiet

Stop-ScheduledTask -TaskName "VehiculoIoT-API" -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-ScheduledTask -TaskName "VehiculoIoT-API"
Restart-Service caddy

Start-Sleep -Seconds 6
Invoke-RestMethod "http://127.0.0.1:8000/salud" | ConvertTo-Json -Compress
