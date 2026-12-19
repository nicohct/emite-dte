# Procedimientos de operación

Cómo se opera una instalación de Emite DTE en el día a día: CAF y folios, certificado, envío al
SII, intercambio, respaldo, cuadratura y contingencia. Describe lo que el sistema hace hoy; lo que
falta está marcado **Falta**. El despliegue y los respaldos del servidor están en
`docs/07-despliegue.md`.

## CAF y folios

- **Un CAF vale 6 meses desde su autorización** (rechazo CAF-3-517 del SII):
  Folios lo marca «vencido» y la emisión responde `CAF_VENCIDO`. Pedir folios nuevos con «Pedir
  folios al SII» y anular el sobrante del vencido (el SII lo descuenta del cupo). Pedir rangos
  para 6 meses, no más.

- **Pedir el CAF** en «Folios y certificado» → «Pedir folios al SII» (ADR-028), con el certificado
  activo, en el ambiente del emisor: Palena para producción, Maullin para certificación.
  1. «Consultar» muestra cuántos folios autoriza el SII por vez y los rangos sin usar.
  2. Al pedir, el worker baja el CAF y lo carga solo; el resultado queda en «Trámites de folios con
     el SII».
  3. **No repetir una solicitud que falló sin respuesta clara** (`INDETERMINADO`, `RED`,
     `INTERRUMPIDA`): el SII pudo haber autorizado igual. Usar «Recuperar del SII», que vuelve a
     bajar el rango sin gastar cupo.

  También se puede pedir a mano en sii.cl (timbraje electrónico) y cargar el XML. El SII numera
  cada rango nuevo después del último folio autorizado para ese tipo, aunque lo haya pedido otro
  software.
- **Cargarlo** a mano en «Folios y certificado» → «Cargar CAF» (o `POST /emisores/{id}/caf`). Se rechaza
  si es de otro RUT (`CAF_DE_OTRO_RUT`), de otro ambiente que el emisor (`CAF_DE_OTRO_AMBIENTE`) o
  si el rango ya estaba cargado (`CAF_DUPLICADO`). `folioInicial` permite empezar a mitad del rango
  (por ejemplo, si parte del rango se usó en otro sistema). El XML queda cifrado con la `MASTER_KEY`.
- **Asignación:** al emitir se toma el CAF activo de menor rango, con la fila bloqueada; se saltan
  los folios que ya existen como documento o como documento sin XML. Un CAF que se acaba pasa a
  `agotado`; sin ninguno activo la emisión responde `SIN_FOLIOS` (409) y no firma nada.
- **Vigilar:** la pantalla de folios avisa cuando quedan menos de 20 de un tipo y marca los CAF con
  folios sin usar a 30 días o menos de vencer. Pedir el rango siguiente antes de que se acabe el
  actual.
- **Aviso por correo** (sólo emisores en producción): el worker revisa cada hora y manda a
  `AVISO_CORREO` (o a `SMTP_FROM`) un solo correo con todo lo vigente: tipos con menos de 20 folios
  o sin ninguno, CAF con folios sin usar a 30 días o menos de vencer o ya vencido, y el certificado
  a 60 días o menos. Sale cuando algo es nuevo o empeoró (un CAF pasa a 7 días o vence, un tipo se
  queda sin folios) y se repite cada semana mientras siga igual; con el certificado a 15 días o
  menos, o vencido, cada día. Al resolverse deja de llegar. En certificación no se avisa: los CAF de
  prueba viven vencidos o con un folio.
- **Folios que no se usarán** (cambio de software, CAF antiguo, huecos): se anulan con «Anular en el
  SII». El botón aparece en «Continuidad de folios», para los huecos, y en la consulta de «Pedir
  folios al SII», para los rangos sin usar que lista el SII, como el resto de un rango usado en otro sistema.
  - Sólo se anulan tramos sin documento, sin asignar y fuera de la parte sin usar de un CAF activo.
  - Lo anulado queda registrado y la emisión lo salta.
  - Lo que el SII ya recibió no se anula y queda indicado en el resultado.
  - Los anulados de los últimos 6 meses bajan el cupo de timbraje: anular sólo lo que no se usará.

  Lo anulado a mano en sii.cl se registra con «Registrar anulación». **Falta:** desactivar un CAF
  desde el sistema.
- Certificación y producción nunca comparten base ni CAF (son instalaciones distintas).

## Certificado

- Renovarlo antes del vencimiento: la pantalla de folios avisa 60 días antes y el worker manda el
  aviso por correo descrito en «CAF y folios» (cada semana; cada día desde 15 días antes). Cargar
  el PFX nuevo en «Folios y certificado» → «Cargar certificado»: queda activo y el anterior se
  desactiva (se conserva). Emitir un documento de prueba en certificación con el nuevo.
- Guardar el PFX y su clave fuera del servidor (gestor de contraseñas), junto con la `MASTER_KEY`.

## Envío al SII

- **Emitir no espera al SII:** la emisión firma, asigna el folio y encola el envío. El worker sube el
  sobre (cola `enviar_sii`: 8 reintentos con espera que se duplica desde 60 s) y consulta el estado
  (primera consulta a los 10 s; luego cada vez más espaciado, hasta 10 minutos, 40 consultas).
- **Estados:** `emitido` → `enviado_sii` → `aceptado` (EPR), `aceptado_reparos` (RPR) o `rechazado`
  (RCT, RCH, RSC, RFR, RCR). La traza está en `GET /dtes/{id}/eventos` y en el detalle del
  documento.
- **El estado del sobre no es el del documento:** un sobre «EPR - Envío Procesado» puede traer
  documentos rechazados (CAF vencido, firma, esquema). El worker lee la estadística por tipo de la
  respuesta del SII y, si no alcanza, consulta cada documento (`QueryEstDte`); sólo entonces marca
  `aceptado` y manda el correo al receptor. Un documento rechazado dentro de un sobre procesado
  queda `rechazado` con su estado (FAU, FNA…) y el motivo detallado llega **por correo** a la
  casilla de contacto registrada en el SII (`DTEMAIL<trackid>`): guardarlo con el documento.
- **Reverificar lo aceptado** (tras un incidente o una migración):
  `pnpm --filter @emite-dte/api reverificar-sii -- --desde AAAA-MM-DD` muestra lo que el SII no
  tiene; con `--aplicar` lo deja `rechazado` con su evento. Una pausa entre consultas.
- **Ver lo pendiente:** «Envíos pendientes» en el menú (ver «Contingencia»), o en Documentos el
  filtro de estado «En proceso» (emitido o enviado al SII); `GET /envios-sii` lista los últimos envíos con intentos y último error. Logs: `docker compose -p
  <proyecto> -f docker-compose.prod.yml logs -f worker`.
- **Reenviar a mano:** «Reenviar al SII» en el documento (emitido o rechazado), o
  `POST /dtes/{id}/reenviar-sii`. Forzar una consulta: `POST /envios-sii/{id}/consultar-estado`.
- **Rechazado:** leer la glosa en la traza, corregir la causa (datos del emisor, CAF, certificado) y
  reenviar; si el error está en el contenido del documento, el XML firmado no se edita: se emite otro
  documento (y, si el rechazado llegó al cliente, una nota de crédito no corresponde porque el SII
  no lo aceptó).

## Intercambio y correo

- **Al cliente:** el XML y el PDF salen por correo sólo cuando el SII acepta (EPR o RPR), a los
  correos DTE del cliente. Sin `SMTP_HOST` no se envía y queda anotado. Reenviar: «Reenviar por
  correo» en el documento (`POST /dtes/{id}/enviar-correo`) o el envío masivo desde Documentos.
- **Recibidos:** el worker lee la casilla de intercambio por IMAP cada `IMAP_INTERVALO_SEGUNDOS`
  (300) sin marcar ni mover correos; la primera lectura parte en `IMAP_DESDE`. Responde el acuse de recibo (RespuestaDTE) solo, hasta 20 por hora.
- **Aceptar o reclamar** un recibido: la decisión se registra en Recibidos, pero el trámite ante el
  SII (plazo de 8 días) se hace en sii.cl. **Falta:** hacerlo por web service.

## Respaldo

- Diario a las 02:45 (`facturador-respaldo@<proyecto>.timer`): base verificada, archivos y `.env` en
  `/var/backups/<proyecto>` (30 días) y, con `RESPALDO_RCLONE`, copia cifrada externa (31 diarios y
  un mensual por mes durante 6 años). Si falla, llega un correo a `AVISO_CORREO` con las últimas
  líneas del journal.
- **Antes de cada actualización:** `bash infra/respaldo/respaldo.sh <proyecto>` a mano.
- **Si llega el aviso de falla:** `journalctl -u facturador-respaldo@<proyecto> -n 100` en el
  servidor; corregir y correr el respaldo a mano. Si falla rclone por el permiso del almacenamiento, rehacer el
  token del remoto (docs/07, «Copia externa con rclone»).
- **Prueba de restauración cada trimestre** (docs/07, «Copia externa con rclone»): bajar el último
  diario, restaurarlo en un PostgreSQL desechable sin red y comparar conteos con producción.

## Cuadratura con el SII

- **Mensual, antes del F29:** en «Registro de compras y ventas», subir los CSV de «Descargar
  Detalles» de sii.cl (ventas del mes; compras en sus cuatro estados) y traer los totales oficiales
  con el certificado. Cada documento del SII queda cruzado con lo propio; lo propio que el SII no
  tiene aparece aparte. Revisar las diferencias, anotar la propuesta de F29 y comparar el IVA.
- Un documento propio que el SII no lista: revisar su estado de envío (¿quedó en «emitido»?) y
  reenviarlo.

## Contingencia

- **Sin internet o con el SII caído:** se sigue emitiendo; los documentos quedan en «emitido» o
  «enviado al SII» y el worker reintenta. El PDF se puede entregar al cliente (el timbre no depende
  del SII); el correo con el XML sale cuando el SII acepta.
- **Sin red, cada intento falla en segundos** y queda en la traza (`error_envio`) y en «Envíos
  pendientes» con su mensaje (`ENOTFOUND`, `ECONNRESET`…): la biblioteca reintenta sólo una vez
  por paso y cada llamada al SII tiene un tope (150 s la subida, 90 s la consulta), por debajo del
  tiempo máximo del trabajo en la cola.
- **Reintentos:** cada envío se reintenta 8 veces con una espera que se duplica desde 1 minuto
  (unas 4 horas). Si los agota, o si una consulta de estado llega a su tope, el barrido del worker
  (cada minuto) lo vuelve a encolar cuando lleva 30 minutos sin trabajo en la cola ni movimiento:
  sube de nuevo lo que no tiene TrackID y consulta lo que sí lo tiene. Lo emitido hace más de 7
  días ya no se reencola solo.
- **Envíos pendientes** (menú, aparece con un contador sólo si hay alguno; `GET
  /envios-sii/pendientes`): cada documento sin respuesta final, hace cuántas horas, intentos, último
  error y si está en cola; botón «Reenviar al SII» o «Consultar estado».
- **Aviso por correo:** si un documento pasa 24 horas sin respuesta del SII, el worker manda un
  correo a `AVISO_CORREO` (o a `SMTP_FROM`) con la lista, y lo repite cada 24 horas mientras siga
  pendiente; cada aviso queda en la traza del documento (`aviso_pendiente`). Al recibirlo: revisar
  la conexión del servidor y el estado del SII, y la vista de pendientes.
- **Servidor perdido:** levantar otra instalación con el último respaldo externo (docs/07). Los
  folios emitidos después del último respaldo están en el SII y en los correos a los clientes; no
  reutilizar folios: si hay dudas, empezar el CAF en un folio mayor (`folioInicial`).
