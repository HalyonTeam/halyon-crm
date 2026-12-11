# Entorno local del CRM

Para probarlo o cambiarlo en tu compu. Para instalarlo en un servidor, mirá [`INSTALAR.md`](../../INSTALAR.md).

Necesitás Node 22 o más nuevo, [pnpm](https://pnpm.io) y un proyecto de Supabase para desarrollo (el plan gratis alcanza). El login usa el **emulador de Firebase**: no hace falta crear un proyecto de Firebase para probar en local.

## 1. Base de desarrollo

1. Creá un proyecto en Supabase y anotá su referencia (la parte `xxxx` de `https://xxxx.supabase.co`).
2. En la raíz del repo, un `.env.local` con:

   ```bash
   SUPABASE_ACCESS_TOKEN=   # Supabase → Account → Access Tokens
   SUPABASE_DEV_REF=        # la referencia del proyecto de desarrollo
   ```

3. Armá la estructura y cargá los datos de ejemplo:

   ```bash
   node crm/db/scripts/migrate.mjs dev
   node crm/db/scripts/seed.mjs dev-base
   node crm/db/scripts/seed.mjs dev-demo   # opcional: un negocio de turnos con datos inventados
   ```

## 2. Variables

- **API:** copiá `crm/api/.env.example` a `crm/api/.env` y completá `SUPABASE_URL` y `SUPABASE_SERVICE_KEY` (Supabase → Project Settings → API). Para local sumá:

  ```bash
  NODE_ENV=development
  APP_URL=http://localhost:5173
  CORS_ORIGIN=http://localhost:5173
  FIREBASE_PROJECT_ID=demo-halyon
  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
  SUPER_ADMIN_EMAILS=dueno@halyon.test
  ZERNIO_MODE=simulado
  IA_MODE=simulado
  EMAIL_MODE=simulado
  PUSH_MODE=simulado
  ```

  Con los modos `simulado` no sale nada a internet: ni WhatsApp, ni mails, ni avisos, ni pedidos a la IA. Los mails se ven en `http://localhost:3000/dev/mails`.

- **App:** copiá `crm/app/.env.example` a `crm/app/.env.local` y poné:

  ```bash
  VITE_API_URL=http://localhost:3000
  VITE_FIREBASE_PROJECT_ID=demo-halyon
  VITE_FIREBASE_API_KEY=demo-clave-de-prueba
  VITE_FIREBASE_AUTH_DOMAIN=demo-halyon.firebaseapp.com
  VITE_FIREBASE_AUTH_EMULATOR=http://127.0.0.1:9099
  ```

## 3. Prender todo

Tres procesos, cada uno en su terminal, desde la raíz del repo:

```bash
# Login de desarrollo (emulador de Firebase; no toca ningún Firebase real)
npx -y firebase-tools@14 emulators:start --only auth --project demo-halyon \
  --config crm/dev/firebase.json --import crm/dev/auth-seed
```

```bash
pnpm --dir crm/api install && pnpm --dir crm/api dev
```

```bash
pnpm --dir crm/app install && pnpm --dir crm/app dev
```

Abrí `http://localhost:5173`. En la pantalla de login aparecen botones «Entrar como…» con los usuarios de prueba.

## Usuarios de prueba

Solo existen en el emulador (`auth-seed/`). La contraseña está en `crm/app/src/auth/login-dev.tsx`. Los botones de «Entrar como…» aparecen únicamente si la app corre en `localhost` con `VITE_FIREBASE_AUTH_EMULATOR` **y** fue compilada para eso (`pnpm dev` o `pnpm build:emulador`). La compilación normal (`pnpm build`) los deja afuera, y `scripts/revisar-build.mjs` frena la compilación si los mails de prueba, la contraseña o el emulador aparecen en `dist/`.

| Usuario | Mail | Empresa | Rol |
|---|---|---|---|
| `dev-dueno` | dueno@halyon.test | La empresa de `dev-base` | Dueño + Super Admin |
| `dev-ventas` | ventas@halyon.test | La empresa de `dev-base` | Vendedora |
| `dev-demo` | duena@demo.test | Estudio Sol (`dev-demo`, turnos) | Dueña |
| `dev-inmo` | inmo@demo.test | Inmobiliaria del Lago (`dev-inmobiliaria`) | Dueña |
| `dev-clases` | clases@demo.test | Casa Yoga (`dev-turnos-tipos`, clases con cupo) | Dueña |
| `dev-resto` | resto@demo.test | La Esquina Bistró (`dev-turnos-tipos`, mesas) | Dueño |
| `dev-nueva` | nueva@demo.test | Ninguna: la da de alta el Super Admin | Dueña |
| `dev-invitado` | invitado@halyon.test | Invitación pendiente | Se vincula solo al entrar |

## Pruebas

```bash
pnpm --dir crm/app test          # la app (no necesita nada prendido)
pnpm --dir crm/api test:ci       # la API sobre una base Postgres en memoria (sin claves)
pnpm --dir crm/api test          # todas: usan la base de desarrollo y el emulador
```

- `test:ci` es lo que corre en GitHub Actions (`.github/workflows/crm.yml`).
- `test` levanta el emulador solo si está apagado y crea y borra sus propias empresas `test-*` en la base de desarrollo. **Apagá la API local antes**: usa la misma base y su bandeja de trabajos puede tomar los trabajos de una prueba.

## Canales en local

- Con `ZERNIO_MODE=simulado`, «Conectar WhatsApp» abre una página de la API que hace de ventana de Meta y deja una cuenta de mentira conectada. Esas cuentas viven en la memoria de la API: si se reinicia, se pierden.
- Para probar con WhatsApp de verdad hace falta una cuenta de [Zernio](https://zernio.com) (`ZERNIO_API_KEY` y `ZERNIO_WEBHOOK_SECRET`) y un túnel para que los mensajes lleguen a tu compu (por ejemplo `cloudflared tunnel --url http://localhost:3000` y `ZERNIO_WEBHOOK_URL` con esa dirección).

## Seguridad

- La API se niega a arrancar si `FIREBASE_AUTH_EMULATOR_HOST` está puesto con `NODE_ENV=production`. Los modos `simulado` tampoco valen en producción: la API no arranca o los ignora.
- La app solo se conecta al emulador si corre en `localhost`.
