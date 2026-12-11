# Instalar Halyon CRM en tu servidor

Esta guía te lleva de cero a tu propio CRM andando en un servidor (VPS), con HTTPS.
Se entrega tal cual y **sin soporte**: si algo no anda, revisá los registros
(`docker compose logs`) y los pasos de abajo.

Es la versión corta, para quien ya instaló cosas con Docker. Si es tu primera vez, seguí la
[guía paso a paso](GUIA-PASO-A-PASO.md): explica cada pantalla y cómo saber si cada paso salió bien.

## Cómo está armado

| Pieza | Dónde corre | Para qué |
|---|---|---|
| **API** (Node) | tu servidor, en Docker | toda la lógica, los bots, los mails y los avisos |
| **App** (React) + **Caddy** | tu servidor, en Docker | la pantalla del CRM; Caddy pone HTTPS solo y le pasa a la API lo suyo |
| **Supabase** | en la nube (tiene plan gratis) | la base de datos y los archivos |
| **Firebase Authentication** | en la nube (gratis) | el login con Google o con mail y contraseña |
| Zernio, OpenAI, Resend… | en la nube (opcionales) | WhatsApp/Instagram/Facebook, la IA y los mails |

## Lo que necesitás

- Un **servidor** con Linux (Ubuntu 22.04 o 24.04), 2 GB de RAM o más, y los puertos 80 y 443 abiertos.
- Un **dominio** donde puedas crear registros DNS.
- Cuentas en **Supabase** (supabase.com) y **Firebase** (firebase.google.com).
- En tu compu: **Node 22 o más nuevo** y git (solo para preparar la base la primera vez).

## 1. Los dominios

Elegí dos direcciones, por ejemplo `app.tudominio.com` (la app) y `api.tudominio.com` (la API).
En tu proveedor de DNS creá un **registro A** para cada una con la IP de tu servidor.
Si usás Cloudflare, dejalos en "solo DNS" (nube gris) al principio, para que Caddy pueda pedir los certificados.

## 2. La base de datos (Supabase)

1. Creá un proyecto nuevo en supabase.com. Anotá:
   - la **referencia** del proyecto (la parte `abcd…` de `https://abcd….supabase.co`);
   - en *Project Settings → API Keys*: la **URL** y la clave **secreta** (*Secret key*, empieza con
     `sb_secret_`). En proyectos viejos se llamaba `service_role`: Supabase avisó que va a dar de baja
     esas claves viejas, así que usá la secreta nueva. Va en `SUPABASE_SERVICE_KEY`.
2. En *Account → Access Tokens* creá un **token de acceso** (lo usa el script de migraciones).
   Ese token maneja **toda tu cuenta de Supabase**: guardalo solo en tu compu (ver el paso 5).
3. En tu compu, cloná el repositorio, copiá `.env.example` como `.env` y completá
   `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROD_REF` (la referencia).
4. Creá las tablas (corre todas las migraciones en orden; se puede repetir sin problema).
   La primera vez la base está vacía y migra directo; en las actualizaciones hace una copia antes:

   ```bash
   node --env-file=.env crm/db/scripts/migrate.mjs TU-REFERENCIA
   ```

   Para ver qué falta aplicar sin cambiar nada: agregá `--estado` al final.

## 3. El login (Firebase)

1. Creá un proyecto en console.firebase.google.com (no hace falta Analytics).
2. *Authentication → Sign-in method*: prendé **Google** y **Correo electrónico/contraseña**.
3. *Authentication → Settings → Authorized domains*: agregá tu `app.tudominio.com`.
4. *Project settings → General → Your apps*: agregá una app **web**. De la configuración que te muestra,
   copiá al `.env`: `projectId` → `FIREBASE_PROYECTO`, `apiKey` → `VITE_FIREBASE_API_KEY`,
   `messagingSenderId` → `VITE_FIREBASE_SENDER_ID` y `appId` → `VITE_FIREBASE_APP_ID`.
5. *Project settings → Service accounts → Generate new private key*: baja un JSON.
   Pegalo en `FIREBASE_SERVICE_ACCOUNT_JSON` **en una sola línea** (por ejemplo con `jq -c . archivo.json`).
6. Para que el login con Google ande en Safari y el iPhone: en console.cloud.google.com, proyecto de Firebase,
   *APIs y servicios → Credenciales*, abrí el cliente OAuth "Web client" y sumá en
   *URIs de redireccionamiento autorizados*: `https://app.tudominio.com/__/auth/handler`.

## 4. El resto del `.env`

- `APP_DOMINIO` y `API_DOMINIO`: los dos dominios del paso 1.
- `SUPER_ADMIN_EMAILS`: tu mail. Con ese mail entrás como administrador de la instalación.
- `MARCA_EMPRESA` y `MARCA_SOPORTE` (**obligatorias**): tu empresa y tu mail de soporte. Sos el responsable
  de los datos que se cargan en tu instalación, y estos dos datos aparecen en los términos, la privacidad y
  los mails. Sin ellas, Docker no arranca.
- `OAUTH_STATE_SECRET` y `CLAVE_CIFRADO`: dos claves al azar distintas (`openssl rand -base64 32`).
- **Mails** (invitaciones, recuperar contraseña, avisos): un servicio como Resend o Brevo, o una casilla SMTP.
  Con una casilla, `INFO_EMAIL_SMTP_HOST` es obligatorio (el servidor de tu proveedor de mail: no hay
  ninguno por defecto). Sin mails configurados, el CRM anda pero no sale ninguno.
- **Guías de ayuda** (opcional): las guías están en `crm/ayuda/`. Si las publicás en un sitio tuyo, poné su
  dirección en `MARCA_AYUDA`; sin eso, la app y el asistente no muestran links a guías.
- Opcionales: Zernio (canales), OpenAI (IA), avisos push y tu marca. Todo está explicado en `.env.example`;
  la lista completa de variables está en `crm/api/.env.example`.

## 5. Prender todo en el servidor

```bash
# Docker (si no lo tenés)
curl -fsSL https://get.docker.com | sh

git clone <la-url-de-este-repositorio> crm && cd crm
# Copiá acá tu .env (por ejemplo con scp desde tu compu), sin el token de Supabase (ver abajo)
docker compose up -d --build
```

**Antes de copiar el `.env` al servidor, borrale la línea `SUPABASE_ACCESS_TOKEN`.** Ese token es de toda tu
cuenta de Supabase y solo lo usan los scripts que corrés desde tu compu (migraciones y copias a mano). El
servidor no lo necesita, y Docker le pasa el `.env` entero a la API.

La primera vez tarda unos minutos (compila la app). Para ver cómo va:

```bash
docker compose ps
docker compose logs -f api
```

Comprobá que la API responda en `https://api.tudominio.com/health` y entrá a `https://app.tudominio.com`.

## 6. Primer ingreso

1. Entrá a la app con **Google** usando el mail de `SUPER_ADMIN_EMAILS`.
2. Vas a ver **Super Admin**. En *Empresas → Empresa nueva* creá tu empresa y poné tu mail como dueño.
   **La primera empresa que creás es la de la instalación:** ahí llegan los pedidos de acceso de quien entra
   sin empresa y los avisos del sistema. Por eso creá primero la tuya, y después las de tus clientes.
   Elegí **un solo rubro**: el formulario trae *Ventas* marcado, así que desmarcalo si elegís otro
   (combinar rubros es solo del plan Personalizado; si no, avisa el error y no la crea).
3. Listo: elegí tu empresa en el menú y configurala (canales, horarios, equipo).

Por defecto el registro está **cerrado**: las empresas las creás vos. Para que cualquiera se registre solo,
poné `REGISTRO_PROPIO=abierto` en el `.env` junto con las claves del «no soy un robot» de Cloudflare
Turnstile (`TURNSTILE_SECRET_KEY` y `VITE_TURNSTILE_SITE_KEY`; sin ellas sigue cerrado) y volvé a armar
(`docker compose up -d --build`).

**Las páginas públicas de cada negocio** (reservar un turno, la tienda, las propiedades) viven en la app:
`https://app.tudominio.com/reservar/negocio`. Si querés que cada negocio tenga su subdominio
(`negocio.tudominio.com`), hace falta DNS comodín, un certificado comodín y `PAGINAS_PROPIAS=si` con
`DOMINIO_PAGINAS`: no viene armado en este Docker.

**Términos y privacidad** (`/terminos` y `/privacidad`): vienen con un texto de ejemplo a nombre de
`MARCA_EMPRESA`, marcado como borrador. Revisalo con alguien que sepa de la ley de tu país y cambialo en
`crm/app/src/auth/legales-page.tsx` antes de abrirlo a otros. Si usás Google Calendar, la parte de Google
es la que Google pide para aprobar el permiso: no la saques.

## 7. WhatsApp, Instagram y Facebook (opcional)

Los canales pasan por **Zernio** (zernio.com). Creá una clave de API y cargala en `ZERNIO_API_KEY`.
En Zernio configurá el webhook apuntando a `https://api.tudominio.com/webhooks/zernio` y copiá su secreto
en `ZERNIO_WEBHOOK_SECRET`. Después, cada empresa conecta sus cuentas en *Configuración → Canales*.

## 8. Copias de seguridad

- **Copia diaria automática** (recomendada): completá las variables `R2_*` del `.env` con un bucket compatible
  con S3 (Cloudflare R2, Backblaze B2…) y prendela con:

  ```bash
  docker compose --profile backup up -d --build
  ```

- **Copia a mano desde tu compu** (estructura y datos en archivos):

  ```bash
  node --env-file=.env crm/db/scripts/backup.mjs
  ```

  Queda en `backups/` (tiene datos de tus clientes: guardala en un lugar seguro).

## 9. Actualizar

```bash
git pull                                               # en tu compu y en el servidor
node --env-file=.env crm/db/scripts/migrate.mjs prod   # desde tu compu: hace una copia y aplica lo nuevo
docker compose up -d --build                          # en el servidor
```

`prod` es la referencia que pusiste en `SUPABASE_PROD_REF`. Primero la base y después el servidor: así el
código nuevo nunca arranca contra una base a la que le faltan cambios.

## Probarlo en tu compu

- **Con Docker**, igual que en el servidor: en el `.env` poné `APP_DOMINIO=localhost` y
  `API_DOMINIO=api.localhost`. Caddy usa certificados propios que el navegador no conoce:
  abrí primero `https://api.localhost/health` y aceptá el aviso, y después `https://localhost`.
- **Para programar** (sin Docker, con login y canales simulados): seguí `crm/dev/README.md`.

## Problemas comunes

- **"No se pudo pedir el certificado"**: los registros A todavía no apuntan al servidor, o los puertos 80/443
  están cerrados. Revisá con `docker compose logs web`.
- **El login abre y se cierra, o dice dominio no autorizado**: falta `APP_DOMINIO` en los dominios autorizados
  de Firebase (paso 3.3).
- **La app carga pero no muestra datos**: la app se compila con las direcciones del `.env`. Si cambiaste un
  dominio, volvé a armarla con `docker compose up -d --build`.
- **La API no arranca**: mirá `docker compose logs api`. Los modos `*_MODE=simulado` y el emulador de login
  no se pueden usar en un servidor (la API se niega a arrancar a propósito).

## Licencia y atribución

El código es **AGPL-3.0** (ver [`LICENSE`](LICENSE)) con atribución: el pie "Desarrollado por Halyon Team ·
Hecho en Argentina" tiene que quedar visible ([`ATRIBUCION.md`](ATRIBUCION.md)). Si cambiás el código y lo
ofrecés a otros por internet, tenés que publicar tus cambios con la misma licencia. El nombre y el logo de
Halyon no están incluidos en la licencia: si lo ofrecés como servicio, usá tu propia marca (variables
`MARCA_*`; ver [`MARCA.md`](MARCA.md)).
