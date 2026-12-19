# Emite DTE — imagen única para api y worker (distinto comando).
# Etapas: deps (instala con lockfile) → build (compila todo) → runtime (sólo producción).

FROM node:22-alpine AS base
# Prisma necesita OpenSSL para elegir su motor (sin él cae en openssl-1.1, que alpine ya no trae).
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/dte-core/package.json packages/dte-core/
COPY packages/database/package.json packages/database/
COPY packages/templates/package.json packages/templates/
RUN pnpm install --frozen-lockfile

FROM deps AS build
ARG GIT_SHA=unknown
COPY . .
RUN pnpm -r build
# Instalación de producción podada, con los paquetes del workspace ya compilados.
RUN pnpm --filter @emite-dte/api --prod deploy /out/api
# pnpm deploy copia los paquetes limpios del almacén, sin el cliente de Prisma que `pnpm -r build`
# generó en el workspace (y `prisma generate` dentro de lo desplegado intenta reinstalar el cliente
# con npm). Se copia ese cliente generado, con su motor para esta misma imagen, al mismo paquete de
# la instalación desplegada. El CLI de Prisma queda en la imagen para el servicio `migrar`.
RUN for generado in /app/node_modules/.pnpm/@prisma+client@*/node_modules/.prisma; do \
      paquete="$(basename "$(dirname "$(dirname "$generado")")")"; \
      cp -r "$generado" "/out/api/node_modules/.pnpm/$paquete/node_modules/"; \
    done \
    && ls /out/api/node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/libquery_engine-linux-musl-openssl-3.0.x.so.node

FROM node:22-alpine AS runtime
ARG GIT_SHA=unknown
ENV NODE_ENV=production \
    TZ=America/Santiago \
    GIT_SHA=$GIT_SHA \
    WEB_DIST=/app/public
RUN apk add --no-cache tzdata openssl
WORKDIR /app
COPY --from=build /out/api ./
COPY --from=build /app/apps/web/dist ./public
RUN mkdir -p /data/archivos && chown -R node:node /data /app
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
