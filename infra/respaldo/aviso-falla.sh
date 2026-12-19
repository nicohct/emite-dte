#!/usr/bin/env bash
# Aviso por correo cuando falla el respaldo de una instalación de Emite DTE.
#
#   infra/respaldo/aviso-falla.sh <proyecto-compose> [--prueba]
#
# Lo corre systemd (OnFailure= de facturador-respaldo@.service, a través de
# facturador-respaldo-aviso@.service). Manda con curl, sin Docker: si el respaldo falló porque
# Docker o la base no responden, el aviso igual sale. Usa el SMTP_* del .env del clon (el mismo
# que el correo de los DTE) y lo dirige a AVISO_CORREO (varias direcciones separadas por coma);
# sin AVISO_CORREO, a la dirección de SMTP_FROM. El cuerpo lleva las últimas líneas del journal
# del respaldo. Con --prueba manda un aviso de prueba sin que nada haya fallado.
set -euo pipefail

PROYECTO="${1:?uso: aviso-falla.sh <proyecto-compose> [--prueba]}"
PRUEBA="${2:-}"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# Sin `source .env`: una contraseña con `}` o espacios lo rompe. Sólo se leen las claves propias.
leer() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- || true; }
SMTP_HOST="$(leer SMTP_HOST)"
SMTP_PORT="$(leer SMTP_PORT)"
SMTP_USER="$(leer SMTP_USER)"
SMTP_PASS="$(leer SMTP_PASS)"
SMTP_FROM="$(leer SMTP_FROM)"
AVISO_CORREO="${AVISO_CORREO:-$(leer AVISO_CORREO)}"

# "Nombre <casilla@dominio>" → casilla@dominio
direccion() { local d="$1"; d="${d##*<}"; d="${d%%>*}"; echo "${d//[[:space:]]/}"; }
DE="$(direccion "$SMTP_FROM")"
PARA="${AVISO_CORREO:-$DE}"
if [ -z "$SMTP_HOST" ] || [ -z "$DE" ] || [ -z "$PARA" ]; then
  echo "aviso $PROYECTO: sin SMTP_HOST, SMTP_FROM o AVISO_CORREO en el .env; no se avisó" >&2
  exit 1
fi

UNIDAD="facturador-respaldo@$PROYECTO.service"
EQUIPO="$(hostname)"
if [ "$PRUEBA" = "--prueba" ]; then
  ASUNTO="Prueba del aviso de respaldo de Emite DTE ($PROYECTO, $EQUIPO)"
  RESUMEN="Esto es una prueba: el aviso de falla del respaldo llega a esta dirección."
else
  ASUNTO="FALLÓ el respaldo de Emite DTE ($PROYECTO, $EQUIPO)"
  RESUMEN="El respaldo diario de $PROYECTO falló. Mientras no se corrija no hay copia nueva de la base, ni local ni en Google Drive."
fi
DETALLE="$(journalctl -u "$UNIDAD" -n 40 --no-pager -o short-iso 2>&1 || echo "(sin acceso al journal)")"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
umask 077

# Asunto con acentos: codificado como palabra MIME (RFC 2047).
ASUNTO_MIME="=?UTF-8?B?$(printf '%s' "$ASUNTO" | base64 -w0)?="
{
  printf 'From: Emite DTE <%s>\n' "$DE"
  printf 'To: %s\n' "$PARA"
  printf 'Subject: %s\n' "$ASUNTO_MIME"
  printf 'Date: %s\n' "$(LC_ALL=C date -R)"
  printf 'MIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: 8bit\n\n'
  printf '%s\n\n' "$RESUMEN"
  printf 'Equipo: %s\nFecha: %s\n\n' "$EQUIPO" "$(date '+%Y-%m-%d %H:%M:%S %Z')"
  printf 'Revisar en el servidor:\n  journalctl -u %s -n 100\n  bash infra/respaldo/respaldo.sh %s   (desde la carpeta del clon)\n\n' "$UNIDAD" "$PROYECTO"
  printf 'Si falla rclone (p. ej. Google revocó el permiso), rehacer el token de gdrive según docs/07,\n«Copia en Google Drive».\n\n'
  printf 'Últimas líneas del journal:\n\n%s\n' "$DETALLE"
} | sed 's/$/\r/' > "$TMP/mensaje"

# La clave va en un archivo de configuración de curl, no en la línea de comandos (se vería en ps).
escapar() { local v="${1//\\/\\\\}"; echo "${v//\"/\\\"}"; }
{
  if [ -n "$SMTP_USER" ]; then printf 'user = "%s:%s"\n' "$(escapar "$SMTP_USER")" "$(escapar "$SMTP_PASS")"; fi
} > "$TMP/curl.conf"

case "${SMTP_PORT:-587}" in
  465) URL="smtps://$SMTP_HOST:465"; TLS=() ;;
  587) URL="smtp://$SMTP_HOST:587"; TLS=(--ssl-reqd) ;;
  *) URL="smtp://$SMTP_HOST:${SMTP_PORT}"; TLS=(--ssl) ;;
esac
RCPT=()
IFS=',' read -ra DESTINOS <<< "$PARA"
for d in "${DESTINOS[@]}"; do RCPT+=(--mail-rcpt "$(direccion "$d")"); done

curl --silent --show-error --max-time 60 "${TLS[@]}" --url "$URL" -K "$TMP/curl.conf" \
  --mail-from "$DE" "${RCPT[@]}" --upload-file "$TMP/mensaje"
echo "aviso $PROYECTO: enviado a $PARA"
