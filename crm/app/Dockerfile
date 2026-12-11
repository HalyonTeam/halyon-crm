# La app del CRM: se compila con las variables VITE_* (van adentro del código
# público, así que no son secretos) y la sirve Caddy, que también pone HTTPS
# solo y le pasa a la API lo que es de la API. Se arma desde docker-compose.yml.

# ─── 1. Compilar ─────────────────────────────────────────────────────────────
FROM node:22-alpine AS compilar
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

ARG VITE_API_URL
ARG VITE_APP_URL
ARG VITE_DOMINIO_PAGINAS
ARG VITE_DOMINIOS_LOGIN_PROPIO
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_SENDER_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_TURNSTILE_SITE_KEY
ARG VITE_MARCA_NOMBRE
ARG VITE_MARCA_NOMBRE_CORTO
ARG VITE_MARCA_EMPRESA
ARG VITE_MARCA_URL_EMPRESA
ARG VITE_MARCA_SOPORTE
ARG VITE_MARCA_WHATSAPP
ARG VITE_MARCA_AYUDA

# Vite toma como "definida" una variable vacía: se pasan solo las que tienen valor.
RUN set -e; for v in $(env | grep -o '^VITE_[A-Z_]*'); do [ -n "$(printenv "$v")" ] || unset "$v"; done; \
    pnpm exec vite build && node scripts/revisar-build.mjs

# ─── 2. Servir ───────────────────────────────────────────────────────────────
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=compilar /app/dist /srv
