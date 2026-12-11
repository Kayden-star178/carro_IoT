#!/usr/bin/env bash
# Instala y publica la API en una instancia Ubuntu 24.04 de Amazon EC2.
#
# Uso (dentro de la carpeta del repositorio clonado, con el .env ya creado):
#     bash deploy/instalar_ec2.sh tu-subdominio.duckdns.org
#
# Se puede ejecutar de nuevo sin problema (por ejemplo, después de un git pull).

set -euo pipefail

DOMINIO="${1:-}"
if [[ -z "$DOMINIO" ]]; then
    echo "Uso: bash deploy/instalar_ec2.sh tu-subdominio.duckdns.org" >&2
    exit 1
fi

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USUARIO="$(whoami)"

if [[ ! -f "$DIR/.env" ]]; then
    echo "Falta $DIR/.env. Créalo a partir de .env.example (nano .env) y vuelve a ejecutar." >&2
    exit 1
fi
chmod 600 "$DIR/.env"

echo "==> Paquetes del sistema (Python, Caddy)"
sudo apt-get update -y
sudo apt-get install -y python3-venv python3-pip caddy curl

echo "==> Certificado de AWS para conexión TLS con RDS"
curl -fsSL -o "$HOME/rds-global-bundle.pem" \
    https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem

echo "==> Entorno virtual y dependencias"
python3 -m venv "$DIR/.venv"
"$DIR/.venv/bin/pip" install --upgrade pip
"$DIR/.venv/bin/pip" install -r "$DIR/requirements.txt"

echo "==> Servicio systemd vehiculo-iot"
sed -e "s|__USUARIO__|$USUARIO|g" -e "s|__DIR__|$DIR|g" "$DIR/deploy/vehiculo-iot.service" \
    | sudo tee /etc/systemd/system/vehiculo-iot.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable vehiculo-iot
sudo systemctl restart vehiculo-iot

echo "==> Caddy (HTTPS/WSS) para $DOMINIO"
sed "s|__DOMINIO__|$DOMINIO|g" "$DIR/deploy/Caddyfile" | sudo tee /etc/caddy/Caddyfile > /dev/null
sudo systemctl enable caddy
sudo systemctl restart caddy

echo "==> Comprobación local"
sleep 4
if curl -fsS http://127.0.0.1:8000/salud; then
    echo
    echo "Listo:"
    echo "  Swagger UI : https://$DOMINIO/docs"
    echo "  WebSocket  : wss://$DOMINIO/ws/vehiculos/{id_vehiculo}"
else
    echo
    echo "La API no respondió. Revisa el registro con:" >&2
    echo "  sudo journalctl -u vehiculo-iot -n 50 --no-pager" >&2
    exit 1
fi
