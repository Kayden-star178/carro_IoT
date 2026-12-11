# Ejecuta la API de forma permanente en Windows Server.
# La lanza la tarea programada "VehiculoIoT-API" (cuenta SYSTEM, al iniciar Windows).
# Si uvicorn se detiene por cualquier motivo, se vuelve a iniciar a los 3 segundos.

$Dir = Split-Path -Parent $PSScriptRoot
Set-Location $Dir
$Logs = Join-Path $Dir "logs"
New-Item -ItemType Directory -Force -Path $Logs | Out-Null
$Python = Join-Path $Dir ".venv\Scripts\python.exe"

while ($true) {
    # Libera el puerto 8000 si quedo ocupado por una ejecucion anterior.
    Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
        ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

    Add-Content -Path (Join-Path $Logs "reinicios.log") -Value "$(Get-Date -Format s) iniciando uvicorn"

    # Un solo worker: los clientes WebSocket y las DEMO viven en la memoria del proceso.
    # Solo escucha en 127.0.0.1; el acceso publico entra por Caddy (HTTPS/WSS).
    Start-Process -FilePath $Python -WorkingDirectory $Dir -NoNewWindow -Wait `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000",
                      "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "127.0.0.1" `
        -RedirectStandardOutput (Join-Path $Logs "api.out.log") `
        -RedirectStandardError (Join-Path $Logs "api.log")

    Start-Sleep -Seconds 3
}
