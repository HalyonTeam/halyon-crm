# Halyon CRM · API

Node 22 + Supabase (service key) + Firebase Auth. Sin framework: un router propio (`src/app.js`) y módulos por dominio.

```
src/
  server.js        arranque (escucha el puerto y prende el polling de mail)
  app.js           router: rutas públicas (webhooks, reservas, links) + privadas con login
  config.js        variables de entorno (sin dominios fijos)
  auth.js          login con Firebase, empresa y rol de cada usuario, invitaciones
  db.js            cliente de Supabase
  lib/             http (JSON, CORS, límites), validar (zod), zernio, google, email, meta
  canales/         la capa de proveedores de WhatsApp, Instagram y Facebook
  ia/              modelos, proveedores y topes de gasto de la IA
  routes/          un archivo por dominio; cada uno exporta sus `rutas`
  services/        lógica compartida: canales, bot, actividad, reuniones
test/              node:test contra la base de desarrollo + emulador de login
test-base/         garantías de la base sobre un Postgres en memoria (sin claves; lo corre el CI)
```

## Comandos

```bash
pnpm dev     # local, recarga sola (lee .env)
pnpm test    # todas las pruebas (necesitan la base de desarrollo; levanta el emulador de login si hace falta)
pnpm test:ci # las que no necesitan nada prendido
pnpm lint    # ESLint
```

## Variables

Ver `.env.example`. En local, `crm/api/.env` apunta a tu proyecto de desarrollo de Supabase, usa el emulador de Firebase y deja los canales, la IA, los mails y Google en modo simulado (no sale nada a internet). Paso a paso en [`crm/dev/README.md`](../dev/README.md).

## Reglas

- Toda ruta privada filtra por la empresa del usuario (`wsId(user)`); los tests de aislamiento lo verifican.
- Lo que entra se valida con zod (`lib/validar.js`): solo campos conocidos.
- Los errores internos no se le muestran al usuario (`supaErr`, manejador del router).
- Webhooks con firma obligatoria en producción.
