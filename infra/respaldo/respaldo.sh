#!/usr/bin/env bash
# Respaldo de una instalación de Emite DTE: base (pg_dump), volumen de XML y PDF, y .env.
#
#   infra/respaldo/respaldo.sh <proyecto-compose>      p. ej. facturador-prod
#
# Se corre desde la carpeta del clon (la del .env y docker-compose.prod.yml); el timer de systemd
# (facturador-respaldo@.timer) lo hace a diario. Deja en RESPALDO_DIR (por omisión
# /var/backups/<proyecto>):
#   db_<fecha>.dump        pg_dump -Fc, verificado con pg_restore --list
#   archivos_<fecha>.tar.gz  volumen de XML y PDF (los XML se conservan 6 años)
#   env_<fecha>            copia del .env (incluye MASTER_KEY: sin ella los CAF y el PFX no se leen)
# Todo con permisos 600. Conserva RESPALDO_DIAS días (30). Si RESPALDO_RCLONE está definido
# (un remoto crypt de rclone, p. ej. respaldo-cifrado:facturador-prod), sube la base y el .env ahí:
# la copia fuera del servidor es obligatoria en producción (docs/07).
set -euo pipefail

PROYECTO="${1:?uso: respaldo.sh <proyecto-compose>}"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# Sin `source .env`: una contraseña con `}` o espacios lo rompe. Sólo se leen las claves propias.
leer() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- || true; }
RESPALDO_DIR="${RESPALDO_DIR:-$(leer RESPALDO_DIR)}"
RESPALDO_DIAS="${RESPALDO_DIAS:-$(leer RESPALDO_DIAS)}"
RESPALDO_RCLONE="${RESPALDO_RCLONE:-$(leer RESPALDO_RCLONE)}"

COMPOSE=(docker compose -p "$PROYECTO" -f docker-compose.prod.yml)
FECHA="$(date +%Y%m%d-%H%M%S)"
DESTINO="${RESPALDO_DIR:-/var/backups/$PROYECTO}"
DIAS="${RESPALDO_DIAS:-30}"
umask 077
mkdir -p "$DESTINO"

falla() {
  echo "respaldo $PROYECTO: FALLÓ en $1" >&2
  exit 1
}

# 1) Base: formato propio de pg_dump. Un archivo no vacío no prueba que sirva; leer su índice sí.
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U emite -Fc "$POSTGRES_DB"' >"$DESTINO/db_$FECHA.dump" \
  || falla "pg_dump"
[ -s "$DESTINO/db_$FECHA.dump" ] || falla "pg_dump (vacío)"
"${COMPOSE[@]}" exec -T postgres pg_restore --list < "$DESTINO/db_$FECHA.dump" > /dev/null \
  || falla "pg_dump (pg_restore no puede leer el índice)"

# 2) XML y PDF: el volumen del compose, leído en un contenedor desechable.
docker run --rm -v "${PROYECTO}_archivos:/datos:ro" -v "$DESTINO:/respaldo" alpine \
  sh -c "tar -czf /respaldo/archivos_$FECHA.tar.gz -C /datos . && chown $(id -u):$(id -g) /respaldo/archivos_$FECHA.tar.gz && chmod 600 /respaldo/archivos_$FECHA.tar.gz" \
  || falla "tar de archivos"

# 3) Configuración.
cp .env "$DESTINO/env_$FECHA" || falla "copia del .env"

# 4) Retención local.
find "$DESTINO" -maxdepth 1 -type f \( -name 'db_*' -o -name 'archivos_*' -o -name 'env_*' \) \
  -mtime +"$DIAS" -delete

# 5) Fuera del servidor, si está configurado (docs/07). Sólo la base y el .env: los PDF se rehacen
#    desde los XML, que están en la base. El remoto debe ser de tipo crypt: el .env lleva la
#    MASTER_KEY y la base, el certificado y los CAF cifrados con ella.
#    - diarios/: cada respaldo, borrados a los 31 días;
#    - mensuales/: el primero de cada mes, borrados a los 6 años (lo que se conservan los XML).
#    Copia y borrado por antigüedad, nunca `sync`: si la carpeta local se perdiera, un sync
#    vaciaría también el remoto.
if [ -n "${RESPALDO_RCLONE:-}" ]; then
  REMOTO="${RESPALDO_RCLONE%/}"
  ESTE=(--include "db_$FECHA.dump" --include "env_$FECHA")
  rclone copy "$DESTINO" "$REMOTO/diarios" "${ESTE[@]}" || falla "rclone (diarios)"
  if ! rclone lsf "$REMOTO/mensuales" --include "db_$(date +%Y%m)*" 2>/dev/null | grep -q .; then
    rclone copy "$DESTINO" "$REMOTO/mensuales" "${ESTE[@]}" || falla "rclone (mensuales)"
  fi
  rclone delete "$REMOTO/diarios" --min-age 31d || falla "rclone (retención de diarios)"
  rclone delete "$REMOTO/mensuales" --min-age 2200d || falla "rclone (retención de mensuales)"
  # Lo subido debe poder leerse: se compara con el original (descifrando, si es crypt).
  rclone check "$DESTINO" "$REMOTO/diarios" "${ESTE[@]}" --one-way --download \
    || falla "rclone (verificación)"
fi

echo "respaldo $PROYECTO: listo ($FECHA, $(du -sh "$DESTINO" | cut -f1) en $DESTINO)"
