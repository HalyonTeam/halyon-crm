# Guía paso a paso: tu propio Halyon CRM, sin experiencia previa

Esta guía es para quien **nunca instaló nada en un servidor**. Va de a un paso por vez: qué pantalla abrir,
qué copiar, dónde pegarlo y cómo darte cuenta de que salió bien antes de seguir.

Si ya instalaste cosas con Docker, te alcanza con la versión corta: [`INSTALAR.md`](INSTALAR.md).

Se entrega **tal cual y sin soporte**: nadie te va a responder consultas de instalación. Por eso la guía
trae al final una sección de [problemas comunes](#problemas-comunes) y cómo leer los registros.

> **Qué está probado.** La instalación con Docker se probó de punta a punta en una compu: base nueva,
> HTTPS, primer ingreso y primera empresa. Las pantallas de Supabase, Firebase y Google se describen según
> su documentación a diciembre de 2026: **los nombres de los menús pueden cambiar**. Si un botón no se llama
> igual, buscá el que más se parezca.

## Índice

- [Antes de empezar](#antes-de-empezar)
- [Paso 0. Prepará tu compu](#paso-0-prepará-tu-compu)
- [Paso 1. El servidor y los dominios](#paso-1-el-servidor-y-los-dominios)
- [Paso 2. La base de datos (Supabase)](#paso-2-la-base-de-datos-supabase)
- [Paso 3. El login (Firebase)](#paso-3-el-login-firebase)
- [Paso 4. Completar el archivo `.env`](#paso-4-completar-el-archivo-env)
- [Paso 5. Prender todo en el servidor](#paso-5-prender-todo-en-el-servidor)
- [Paso 6. Primer ingreso y primera empresa](#paso-6-primer-ingreso-y-primera-empresa)
- [Paso 7. Lo que sigue (todo opcional)](#paso-7-lo-que-sigue-todo-opcional)
- [Probalo primero en tu compu](#probalo-primero-en-tu-compu)
- [Problemas comunes](#problemas-comunes)

## Antes de empezar

### Qué necesitás

| Qué | Para qué | Detalle |
|---|---|---|
| Un **servidor** con Linux | Ahí corre el CRM, prendido todo el día | Ubuntu 22.04 o 24.04, **2 GB de memoria o más**, con los puertos 80 y 443 abiertos. Se alquila por mes a un proveedor de servidores (suelen llamarlo VPS). |
| Un **dominio** | La dirección para entrar (`app.tudominio.com`) | Tiene que ser tuyo y tenés que poder crearle registros DNS (se explica en el paso 1). |
| Una cuenta de **Supabase** | Guarda los datos y los archivos | supabase.com. Tiene plan gratis. |
| Una cuenta de **Firebase** | El ingreso con Google o con mail y contraseña | firebase.google.com. Se entra con una cuenta de Google. Tiene plan gratis. |
| Una **compu** con Node 22 y git | Preparar la base la primera vez y en cada actualización | Windows, Mac o Linux. Se instalan en el paso 0. |

Los precios y los límites de cada servicio cambian: miralos en el sitio de cada uno antes de empezar.
El servidor y el dominio se pagan a quien se los contrates.

### Cuánto tiempo lleva

A ojo, **una tarde** la primera vez. Casi todo el tiempo se va en crear cuentas y copiar datos de un lado a
otro, no en esperar. Lo único que no depende de vos son los dominios: a veces tardan un rato (de minutos a
algunas horas) en empezar a funcionar.

### Qué es opcional

Con los pasos 0 a 6 ya tenés el CRM andando: contactos, ventas, tareas, turnos, pedidos y páginas públicas.
Lo que sigue se puede sumar después, cuando lo necesites (paso 7):

- **WhatsApp, Instagram y Facebook** (por Zernio).
- **Inteligencia artificial** (el agente que responde y el asistente): hace falta una clave de OpenAI.
- **Mails del sistema** (invitaciones, crear o recuperar la contraseña, avisos).
- **Copia de seguridad diaria** automática.
- Avisos al celular, Google Calendar y que cualquiera se registre solo.

### Palabras que vas a ver

- **Servidor (o VPS):** una computadora alquilada que está siempre prendida y conectada a internet.
- **IP:** el número que identifica a tu servidor en internet (por ejemplo `203.0.113.10`).
- **Dominio:** un nombre como `tudominio.com`. **DNS** es la «guía telefónica» que dice a qué IP lleva cada
  nombre. Un **registro A** es un renglón de esa guía: «`app.tudominio.com` lleva a esta IP».
- **Terminal:** la ventana donde se escriben comandos. Se pega el comando y se aprieta Enter.
- **SSH:** la forma de abrir la terminal de tu servidor desde tu compu.
- **Docker:** un programa que prende el CRM con todo lo que necesita adentro, sin que instales cada cosa a
  mano. **Docker Compose** prende varias partes juntas con un solo comando.
- **Repositorio:** la carpeta con el código, guardada en GitHub. **git** es el programa que la baja y la
  actualiza.
- **Archivo `.env`:** un archivo de texto con la configuración: un dato por renglón, con la forma
  `NOMBRE=valor`. Ahí van tus claves.
- **Clave (o token):** una contraseña larga que usa un programa para entrar a un servicio. Quien la tiene
  puede hacer lo mismo que vos: **no se comparte, no se manda por chat y no se sube a internet**.
- **HTTPS (el candado):** la conexión cifrada. Acá se configura sola.
- **Migraciones:** los archivos que crean las tablas de la base de datos, en orden.

### Cómo leer esta guía

- Cada comando dice **dónde** se corre: «En tu compu» o «En el servidor». No es lo mismo.
- Los comandos se copian tal cual. Lo que está en MAYÚSCULAS o dice `tudominio.com` se cambia por lo tuyo.
- Cada paso termina con **«Cómo sé que salió bien»**. Si no te da lo que dice, no sigas: buscá el problema
  en ese paso.
- Los paneles de Supabase, Firebase y Google pueden estar en inglés o en castellano. Acá van los nombres en
  inglés; en castellano son la traducción directa (por ejemplo, *Sign-in method* es *Método de acceso*).

### Tus datos, en un solo lugar

Vas a juntar estos datos a lo largo de la guía. Todos terminan en el archivo `.env` (paso 4). Mientras
tanto, guardalos en un gestor de contraseñas o en un archivo que no compartas.

| Dato | Sale del paso | Va en |
|---|---|---|
| La IP del servidor | 1 | Los registros DNS |
| Los dos dominios | 1 | `APP_DOMINIO` y `API_DOMINIO` |
| La referencia del proyecto de Supabase | 2 | `SUPABASE_PROD_REF` y `SUPABASE_URL` |
| La clave secreta de Supabase (`sb_secret_…`) | 2 | `SUPABASE_SERVICE_KEY` |
| El token de acceso de Supabase | 2 | `SUPABASE_ACCESS_TOKEN` (**solo en tu compu**) |
| El id del proyecto de Firebase | 3 | `FIREBASE_PROYECTO` |
| `apiKey`, `messagingSenderId` y `appId` de Firebase | 3 | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_SENDER_ID`, `VITE_FIREBASE_APP_ID` |
| El archivo de la cuenta de servicio de Firebase | 3 | `FIREBASE_SERVICE_ACCOUNT_JSON` |
| Dos claves al azar | 4 | `OAUTH_STATE_SECRET` y `CLAVE_CIFRADO` |

---

## Paso 0. Prepará tu compu

**1. Abrí la terminal.** En Windows se llama *PowerShell* (buscala en el menú Inicio). En Mac, *Terminal*
(en Aplicaciones → Utilidades). En Linux, *Terminal*.

**2. Instalá Node** (versión 22 o más nueva) desde nodejs.org: bajá el instalador que dice LTS y seguí los
pasos. Cerrá la terminal, abrila de nuevo y comprobá:

```bash
node --version
```

Tiene que mostrar `v22` o un número más alto.

**3. Instalá git** desde git-scm.com (en Mac, la primera vez que escribas `git` te ofrece instalarlo).
Comprobá:

```bash
git --version
```

**4. Bajá el código.** En la página del repositorio en GitHub tocá el botón verde **Code** y copiá la
dirección que empieza con `https://`. En tu compu:

```bash
git clone LA-DIRECCION-DEL-REPOSITORIO crm
cd crm
```

Todos los comandos «En tu compu» de esta guía se corren desde esa carpeta `crm`.

**5. Creá tu archivo `.env`** a partir del ejemplo:

```bash
cp .env.example .env
```

**6. Abrilo con un editor de texto simple.** En Windows: `notepad .env`. En Mac: `open -e .env`.
No uses Word ni nada que le cambie el formato. Vas a ir completándolo en los pasos 2, 3 y 4.

Cómo se escribe el `.env`:

- Un dato por renglón, con la forma `NOMBRE=valor`, **sin espacios** alrededor del `=`.
- Los renglones que empiezan con `#` son explicaciones o datos apagados. Para prender uno, borrale el `#`.
- Si un valor tiene el signo `$` (pasa con algunas contraseñas), ponelo entre comillas simples:
  `CLAVE='abc$123'`. Sin las comillas, Docker corta el valor en el `$`.

> El `.env` va a tener todas tus claves. No lo subas a ningún lado ni lo mandes por chat. El repositorio ya
> está preparado para que git no lo suba.

**Cómo sé que salió bien:** `node --version` muestra 22 o más, y en la carpeta `crm` hay un archivo `.env`
que podés abrir y editar.

---

## Paso 1. El servidor y los dominios

**1. Contratá el servidor.** En cualquier proveedor de servidores, elegí uno con **Ubuntu 22.04 o 24.04** y
**2 GB de memoria o más**. Al crearlo te dan dos cosas; anotalas:

- la **IP** del servidor;
- cómo entrar: un usuario (casi siempre `root`) y una contraseña o una llave.

**2. Abrí los puertos.** Muchos proveedores traen un «firewall» (cortafuegos) en su panel. Tienen que
estar permitidos el **22** (para entrar vos), el **80** y el **443** (para que la gente entre al CRM).

**3. Elegí dos direcciones** dentro de tu dominio. Las de siempre:

- `app.tudominio.com`: lo que abre la gente (la app).
- `api.tudominio.com`: lo que usa la app por atrás (la API).

**4. Creá los registros DNS.** Entrá al panel donde administrás tu dominio (donde lo compraste, o Cloudflare
si lo tenés ahí), buscá la parte de **DNS** y agregá dos registros:

| Tipo | Nombre | Valor |
|---|---|---|
| A | `app` | la IP de tu servidor |
| A | `api` | la IP de tu servidor |

Si usás Cloudflare, dejalos en «solo DNS» (la nube gris) al principio: así el servidor puede pedir los
certificados del candado.

**5. Esperá y comprobá.** En tu compu:

```bash
nslookup app.tudominio.com
nslookup api.tudominio.com
```

**6. Probá entrar al servidor.** En tu compu (cambiá la IP por la tuya):

```bash
ssh root@LA-IP-DE-TU-SERVIDOR
```

La primera vez pregunta si confiás en ese servidor: escribí `yes`. Después pide la contraseña (al
escribirla no se ve nada: es normal). Para salir, escribí `exit`.

**Cómo sé que salió bien:** los dos `nslookup` muestran la IP de tu servidor (si muestran otra cosa o un
error, esperá un rato y repetí), y con `ssh` pudiste entrar y salir.

---

## Paso 2. La base de datos (Supabase)

**1. Creá la cuenta y el proyecto.** Entrá a supabase.com, creá tu cuenta y tocá **New project**:

- ponele un nombre (por ejemplo `crm`);
- te pide una contraseña de la base (*Database password*): generala y guardala. Esta guía no la usa, pero
  no se puede volver a ver;
- elegí la región más cercana a tus clientes.

Esperá a que termine de crearse (tarda unos minutos).

**2. Anotá la referencia del proyecto.** Es el código de letras que aparece en la dirección del panel:
`supabase.com/dashboard/project/ESTE-CODIGO`. Con ese código completá dos renglones del `.env`:

```bash
SUPABASE_URL=https://ESTE-CODIGO.supabase.co
SUPABASE_PROD_REF=ESTE-CODIGO
```

**3. Copiá la clave secreta.** En el panel del proyecto: **Project Settings → API Keys**, pestaña
**Publishable and secret API keys**. Si aparece un botón **Create new API keys**, tocalo. En *Secret keys*
copiá la que se llama `default` (empieza con `sb_secret_`) y pegala en el `.env`:

```bash
SUPABASE_SERVICE_KEY=sb_secret_…
```

Ojo: la que sirve es la **secreta**, no la *publishable*. En proyectos viejos existía otra llamada
`service_role`: Supabase avisó que la va a dar de baja, usá la secreta nueva.

> Esta clave entra a **todos** los datos de tu CRM. Solo va en el `.env`.

**4. Creá un token de acceso.** Es otra clave distinta: la usa el programa que crea las tablas. Tocá tu
foto (arriba a la derecha) → **Account** → **Access Tokens** (o entrá directo a
`supabase.com/dashboard/account/tokens`) → **Generate new token**. Ponele un nombre, copialo en el momento
(no se vuelve a mostrar) y pegalo en el `.env`:

```bash
SUPABASE_ACCESS_TOKEN=sbp_…
```

Si al crearlo te deja elegir permisos (es una opción nueva que no todas las cuentas tienen), dejalo con
acceso completo: el programa necesita poder cambiar la base.

> **Este token maneja toda tu cuenta de Supabase, no solo este proyecto. Queda solo en el `.env` de tu
> compu: nunca va al servidor** (en el paso 5 se saca). Si querés quedarte más tranquilo, borralo de
> Supabase cuando termines y creá otro el día que actualices.

**5. Creá las tablas.** En tu compu, desde la carpeta `crm`:

```bash
node --env-file=.env crm/db/scripts/migrate.mjs prod
```

Va mostrando un renglón por cada archivo, terminado en `ok`. Son más de cien y tarda unos minutos. Si se
corta por un problema de conexión, corré el mismo comando otra vez: sigue desde donde quedó y no repite lo
que ya hizo.

**Cómo sé que salió bien:** corré el mismo comando con `--estado` al final. No cambia nada, solo cuenta:

```bash
node --env-file=.env crm/db/scripts/migrate.mjs prod --estado
```

Tiene que terminar en **`0 pendientes`**. Además, en el panel de Supabase, en **Table Editor**, ahora hay
una lista larga de tablas.

---

## Paso 3. El login (Firebase)

Firebase es de Google: se entra con una cuenta de Google en console.firebase.google.com.

**1. Creá el proyecto.** Tocá **Create a project** (o *Add project*), ponele un nombre y seguí. Cuando
pregunte por Google Analytics, no hace falta: apagalo.

**2. Anotá el id del proyecto.** Tocá el engranaje (arriba a la izquierda) → **Project settings** →
pestaña **General**. Copiá el **Project ID** (ojo: es el id, no el nombre) al `.env`:

```bash
FIREBASE_PROYECTO=el-id-de-tu-proyecto
```

**3. Prendé las formas de entrar.** En el menú de la izquierda: **Authentication** → **Get started** →
pestaña **Sign-in method**:

- **Google** → activalo (*Enable*), elegí tu mail como mail de asistencia y **Save**.
- **Email/Password** → activalo y **Save**.

**4. Autorizá tu dominio.** En **Authentication → Settings → Authorized domains** tocá **Add domain** y
agregá `app.tudominio.com` (el tuyo, sin `https://`).

**5. Registrá la app web.** En **Project settings → General**, en la parte **Your apps**, tocá el ícono
web (`</>`), ponele un apodo y **Register app**. No hace falta marcar Firebase Hosting. Te muestra un
bloque de configuración (`firebaseConfig`); después lo encontrás en ese mismo lugar. Copiá tres valores al
`.env`:

| En Firebase | En el `.env` |
|---|---|
| `apiKey` | `VITE_FIREBASE_API_KEY` |
| `messagingSenderId` | `VITE_FIREBASE_SENDER_ID` |
| `appId` | `VITE_FIREBASE_APP_ID` |

Se copia solo lo que está entre comillas, sin las comillas. Estos tres no son secretos.

**6. Bajá la cuenta de servicio.** Es la clave con la que tu servidor comprueba quién entra, y **sí es
secreta**. En **Project settings → Service accounts** tocá **Generate new private key**: baja un archivo
que termina en `.json`.

El `.env` lo necesita **en un solo renglón**. Mové el archivo a la carpeta `crm`, cambiale el nombre a
`cuenta.json` y corré en tu compu:

```bash
node -e "console.log(JSON.stringify(require('./cuenta.json')))"
```

Muestra un renglón larguísimo que empieza con `{` y termina con `}`. Copialo entero y pegalo en el `.env`,
todo en la misma línea:

```bash
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account", … }
```

Después **borrá `cuenta.json`** de la carpeta (o guardalo en tu gestor de contraseñas).

**7. Para que el ingreso con Google ande en Safari y en el iPhone.** Entrá a console.cloud.google.com,
elegí arriba el mismo proyecto de Firebase y andá a **APIs & Services → Credentials** (en algunas cuentas
aparece como *Google Auth Platform → Clients*). Abrí el cliente que se llama **Web client (auto created by
Google Service)** y en **Authorized redirect URIs** agregá:

```
https://app.tudominio.com/__/auth/handler
```

Guardá. Si salteás este punto, el ingreso con Google funciona en Chrome pero falla en Safari y en el
iPhone.

**Cómo sé que salió bien:** en *Sign-in method* figuran Google y Email/Password como activados
(*Enabled*), tu dominio aparece en *Authorized domains*, y el `.env` tiene completos `FIREBASE_PROYECTO`,
los tres `VITE_FIREBASE_…` y `FIREBASE_SERVICE_ACCOUNT_JSON` en un solo renglón. El ingreso en sí se
prueba en el paso 6.

---

## Paso 4. Completar el archivo `.env`

Ya completaste lo de Supabase y lo de Firebase. Falta esto:

**1. Los dominios** del paso 1, sin `https://`:

```bash
APP_DOMINIO=app.tudominio.com
API_DOMINIO=api.tudominio.com
```

**2. Quién administra la instalación.** Tu mail, el de la cuenta de Google con la que vas a entrar:

```bash
SUPER_ADMIN_EMAILS=tu-mail-real
```

Ponelo antes de prender nada: quien entre con ese mail es el administrador de toda la instalación. Los
mails de ejemplo (los que terminan en `@tudominio.com` o `@example.com`) se ignoran a propósito.

**3. Dos claves al azar.** Corré este comando **dos veces** en tu compu. Cada vez muestra una clave
distinta:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Pegá una en cada renglón:

```bash
OAUTH_STATE_SECRET=la-primera
CLAVE_CIFRADO=la-segunda
```

Guardá una copia de `CLAVE_CIFRADO` en un lugar seguro: con ella se cifran las contraseñas de las casillas
de mail y los permisos de Google Calendar que se conecten. Si se pierde, hay que volver a conectarlos.

**4. Quién opera la instalación (obligatorio).** Tu empresa y tu mail de contacto:

```bash
MARCA_EMPRESA=El nombre de tu empresa
MARCA_SOPORTE=tu-mail-de-contacto
```

Sos el responsable de los datos que se carguen en tu instalación: estos dos datos aparecen en los términos,
en la privacidad y en los mails. **Sin ellos, Docker no arranca.**

**5. Dejá como está** `IA_TOPE_GLOBAL_USD_MES=30`: es el techo de gasto de inteligencia artificial por mes.
No gasta nada mientras no cargues una clave de IA.

Todo lo demás del archivo es opcional y se ve en el paso 7.

**Cómo sé que salió bien:** repasá que estos renglones tengan valor y no empiecen con `#`:

- [ ] `APP_DOMINIO` y `API_DOMINIO`
- [ ] `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` y `SUPABASE_PROD_REF`
- [ ] `FIREBASE_PROYECTO`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_SENDER_ID`, `VITE_FIREBASE_APP_ID`
- [ ] `FIREBASE_SERVICE_ACCOUNT_JSON` (un solo renglón)
- [ ] `SUPER_ADMIN_EMAILS`
- [ ] `OAUTH_STATE_SECRET` y `CLAVE_CIFRADO` (distintas entre sí)
- [ ] `MARCA_EMPRESA` y `MARCA_SOPORTE`

---

## Paso 5. Prender todo en el servidor

**1. Entrá al servidor.** En tu compu:

```bash
ssh root@LA-IP-DE-TU-SERVIDOR
```

Desde acá, todo lo que escribas corre **en el servidor**, hasta que pongas `exit`.

**2. Instalá Docker** (con el instalador oficial de Docker):

```bash
curl -fsSL https://get.docker.com | sh
```

Comprobá que quedó:

```bash
docker compose version
```

**3. Bajá el código** (la misma dirección del paso 0):

```bash
git clone LA-DIRECCION-DEL-REPOSITORIO crm
cd crm
```

**4. Llevá tu `.env` al servidor, sin el token de Supabase.** En el servidor, abrí un archivo nuevo:

```bash
nano .env
```

En tu compu, abrí tu `.env`, copiá todo y pegalo en esa ventana. Antes de guardar, **borrá el renglón
`SUPABASE_ACCESS_TOKEN`**: ese token es de toda tu cuenta de Supabase y el servidor no lo necesita.
Guardá con `Ctrl+O` y Enter, y salí con `Ctrl+X`.

Comprobá que el token no quedó y dejá el archivo cerrado para los demás usuarios del servidor:

```bash
grep -c SUPABASE_ACCESS_TOKEN .env   # tiene que mostrar 0
chmod 600 .env
```

**5. Prendé todo:**

```bash
docker compose up -d --build
```

La primera vez tarda varios minutos: baja lo que necesita y compila la app. Mientras, podés mirar:

```bash
docker compose ps            # qué está prendido
docker compose logs -f api   # lo que va diciendo la API (se sale con Ctrl+C)
```

Si corta enseguida con un mensaje como `Completá MARCA_EMPRESA en el .env`, te está diciendo qué dato falta:
completalo con `nano .env` y repetí el comando.

**Cómo sé que salió bien:**

1. `docker compose ps` muestra `api` y `web` prendidos (*running* o *Up*).
2. En el navegador, `https://api.tudominio.com/health` muestra `"ok":true` y `"database":true`.
3. `https://app.tudominio.com` abre la pantalla de entrada, con el candado.

El candado puede tardar un minuto la primera vez (el servidor pide los certificados solo). Si no aparece,
mirá [problemas comunes](#problemas-comunes).

---

## Paso 6. Primer ingreso y primera empresa

**1. Entrá** a `https://app.tudominio.com` **con Google**, usando el mail que pusiste en
`SUPER_ADMIN_EMAILS`. La primera vez conviene Google: con mail y contraseña, el mail tiene que estar
confirmado, y para eso hacen falta los mails del sistema (paso 7).

**2. Vas a ver «Super Admin»**: es el panel de administración de la instalación. Todavía no hay ninguna
empresa.

**3. Creá tu empresa.** En **Empresas → Empresa nueva**. Son tres pantallas: Empresa, Plan y Dueño.

- **La primera empresa que creás es la de la instalación.** Ahí llegan los pedidos de acceso de quien entra
  sin empresa y los avisos del sistema. Por eso creá primero la tuya, y después las de tus clientes.
- **Elegí un solo rubro.** El formulario trae *Ventas* marcado: si elegís otro (por ejemplo Turnos),
  desmarcá Ventas. Combinar rubros es solo del plan Personalizado; con cualquier otro plan avisa el error
  unos segundos y no la crea.
- En **Dueño**, poné tu nombre y tu mail.

**4. Elegí tu empresa en el menú** y configurala: horarios, equipo y lo que use tu rubro.

**Cómo sé que salió bien:** entraste, ves Super Admin, tu empresa aparece en la lista y al elegirla se
abre su pantalla de inicio.

Dos cosas para saber:

- **El registro viene cerrado:** las empresas las creás vos desde Super Admin. Abrirlo para que cualquiera
  se registre solo es opcional (paso 7).
- **Las páginas públicas de cada negocio** (reservar un turno, la tienda, las propiedades) viven en la app:
  `https://app.tudominio.com/reservar/negocio`.

---

## Paso 7. Lo que sigue (todo opcional)

Cada cosa de esta lista se prende agregando renglones al `.env` **del servidor** y volviendo a armar:

```bash
nano .env
docker compose up -d --build
```

Usá siempre `--build`: algunos datos quedan adentro de la app al compilarla, y sin eso no se enteran del
cambio. Copiá el mismo cambio al `.env` de tu compu, para que los dos queden iguales (salvo el token).

Cada bloque está explicado en `.env.example`; la lista completa de variables está en
`crm/api/.env.example`.

### Mails del sistema

Invitaciones, crear o recuperar la contraseña y avisos. Sin esto el CRM anda, pero no sale ningún mail.
Hay dos formas:

- **Un servicio de envío** (Resend o Brevo): creás una cuenta ahí, verificás tu dominio como te indiquen y
  completás `EMAIL_PROVEEDOR=http`, `EMAIL_API_FORMATO`, `EMAIL_API_KEY`, `EMAIL_REMITENTE` y
  `EMAIL_REMITENTE_NOMBRE`.
- **Una casilla común** (SMTP): `INFO_EMAIL_USER`, `INFO_EMAIL_PASSWORD` e `INFO_EMAIL_SMTP_HOST`. El
  servidor de tu proveedor de mail es obligatorio: no hay ninguno por defecto.

### WhatsApp, Instagram y Facebook

Los canales pasan por **Zernio** (zernio.com), un servicio aparte con su propia cuenta. Creá una clave de
API ahí y cargala en `ZERNIO_API_KEY`. En Zernio configurá el webhook (el aviso de mensajes nuevos)
apuntando a `https://api.tudominio.com/webhooks/zernio` y copiá su secreto en `ZERNIO_WEBHOOK_SECRET`.
Después, cada empresa conecta sus cuentas en *Configuración → Canales*.

### Inteligencia artificial

El agente que responde y el asistente usan OpenAI: creá una clave en su plataforma y cargala en
`OPENAI_API_KEY`. Se paga por uso a OpenAI. Dejá puesto `IA_TOPE_GLOBAL_USD_MES`: es el techo de gasto de
todas las empresas juntas por mes. Sin clave, el bot y el asistente quedan apagados y el resto anda igual.

### Copias de seguridad

Tus datos están en Supabase. Igual conviene tener una copia tuya:

- **A mano, desde tu compu** (necesita el token de Supabase en el `.env` de tu compu):

  ```bash
  node --env-file=.env crm/db/scripts/backup.mjs
  ```

  Queda en la carpeta `backups/`. Tiene datos de tus clientes: guardala en un lugar seguro.

- **Diaria y automática, en el servidor:** hace falta un espacio de archivos compatible con S3 (por
  ejemplo Cloudflare R2 o Backblaze B2). Completá las variables `R2_*` del `.env` y prendela con:

  ```bash
  docker compose --profile backup up -d --build
  ```

  El detalle está en [`crm/db/README.md`](crm/db/README.md).

### Otras cosas

- **Avisos al celular y a la compu:** las claves `VAPID_*` (el `.env.example` dice cómo generarlas).
- **Que cualquiera se registre solo:** `REGISTRO_PROPIO=abierto`. En un servidor solo se abre si además
  cargás el «no soy un robot» de Cloudflare Turnstile: `TURNSTILE_SECRET_KEY` y `VITE_TURNSTILE_SITE_KEY`.
  Sin esas dos, el registro sigue cerrado.
- **Tu marca:** `MARCA_NOMBRE` y las demás `MARCA_*`. El pie «Desarrollado por Halyon Team» queda siempre:
  lo pide la licencia ([`ATRIBUCION.md`](ATRIBUCION.md)).
- **Términos y privacidad** (`/terminos` y `/privacidad`): vienen con un texto de ejemplo a nombre de
  `MARCA_EMPRESA`, marcado como borrador. Revisalo con alguien que sepa de la ley de tu país antes de
  abrirle la instalación a otros. Se cambia en `crm/app/src/auth/legales-page.tsx`.
- **Google Calendar, Google Maps y lo demás:** en `crm/api/.env.example`.

### Actualizar a una versión nueva

Primero la base y después el servidor, siempre en este orden:

```bash
# En tu compu, en la carpeta crm
git pull
node --env-file=.env crm/db/scripts/migrate.mjs prod
```

```bash
# En el servidor, en la carpeta crm
git pull
docker compose up -d --build
```

En las actualizaciones, el programa de migraciones hace una copia de la base antes de cambiar nada
(queda en `backups/`, en tu compu).

---

## Probalo primero en tu compu

Si querés verlo andar antes de alquilar un servidor, podés prenderlo en tu compu con los mismos pasos. La
base y el login siguen en la nube, así que lo que cargues queda guardado: cuando tengas el servidor, usás
el mismo `.env` cambiando los dominios.

1. Hacé los pasos **0, 2, 3 y 4**. En el punto 4 del paso 3 agregá también el dominio `localhost` (los
   proyectos nuevos de Firebase ya no lo traen autorizado).
2. Instalá **Docker Desktop** (docker.com) y abrilo.
3. En el `.env` poné:

   ```bash
   APP_DOMINIO=localhost
   API_DOMINIO=api.localhost
   ```

4. En tu compu, desde la carpeta `crm`:

   ```bash
   docker compose up -d --build
   ```

5. En tu compu el candado usa un certificado propio que el navegador no conoce. Abrí primero
   `https://api.localhost/health` y aceptá el aviso; después abrí `https://localhost` y aceptalo de nuevo.
   Usá **Chrome**.
6. Seguí con el paso 6 (primer ingreso), entrando a `https://localhost`.

Para apagarlo: `docker compose down`.

Lo que se probó de este camino es Docker, el candado y la app en `localhost`. El ingreso con una cuenta
real de Google en `localhost` depende de tu proyecto de Firebase (el punto 1).

Si lo que querés es **cambiar el código**, hay otro camino, con ingreso simulado y sin mandar nada real:
[`crm/dev/README.md`](crm/dev/README.md). Pide más herramientas (pnpm) y está pensado para programar.

---

## Problemas comunes

Antes que nada, mirá los registros en el servidor. Casi siempre dicen qué falta:

```bash
docker compose ps
docker compose logs api
docker compose logs web
```

**En tu compu**

- **`node: bad option: --env-file`**: tu Node es viejo. Instalá la versión 22 o más nueva.
- **`Falta SUPABASE_ACCESS_TOKEN`**: no está en el `.env` de tu compu, o no estás parado en la carpeta
  `crm`.
- **Un error de Supabase con `401` o `403` al crear las tablas**: el token está mal copiado o vencido, o la
  referencia de `SUPABASE_PROD_REF` no es la de tu proyecto.
- **Una migración da `ERROR`**: copiá el mensaje, revisá que el proyecto de Supabase sea nuevo y esté
  vacío, y corré el comando otra vez. No sigas al paso siguiente hasta que `--estado` diga `0 pendientes`.

**Al prender el servidor**

- **`Completá … en el .env`**: falta ese dato. Completalo y repetí `docker compose up -d --build`.
- **No aparece el candado, o el navegador dice que el sitio no es seguro**: los registros A todavía no
  llevan a tu servidor, los puertos 80 y 443 están cerrados, o en Cloudflare quedó la nube naranja. Mirá
  `docker compose logs web`.
- **`/health` muestra `"database":false`**: la API anda pero no llega a la base. Revisá `SUPABASE_URL` y
  `SUPABASE_SERVICE_KEY` (tiene que ser la secreta) y que el paso 2 haya terminado en `0 pendientes`.
- **La API no arranca**: mirá `docker compose logs api`. Si dice `FIREBASE_SERVICE_ACCOUNT_JSON inválido`,
  ese dato quedó cortado o en más de un renglón: repetí el punto 6 del paso 3.
- **El armado se corta sin un mensaje claro**: puede ser falta de memoria en un servidor chico. Probá de
  nuevo, o con un servidor de más memoria.

**Al entrar**

- **El ingreso se abre y se cierra, o dice «dominio no autorizado»** (`auth/unauthorized-domain`): falta
  tu dominio en *Authorized domains* de Firebase (paso 3, punto 4).
- **Anda en Chrome pero no en Safari o en el iPhone:** falta el punto 7 del paso 3.
- **Entré pero no veo Super Admin:** el mail con el que entraste no es exactamente el de
  `SUPER_ADMIN_EMAILS`, o entraste con mail y contraseña sin confirmar el mail. Entrá con Google. Si
  corregiste el `.env`, repetí `docker compose up -d --build`.
- **No me deja crear la empresa:** quedaron dos rubros marcados. Dejá uno solo (paso 6).
- **La app carga pero no muestra datos, o cambié un dato del `.env` y no pasa nada:** la app se compila
  con los datos del `.env`. Volvé a armarla con `docker compose up -d --build`.

**Con el tiempo**

- **Un día deja de mostrar datos, sin que hayas tocado nada:** en el plan gratis, Supabase pausa los
  proyectos con poca actividad. Se reactiva desde su panel (**Resume project**); después de mucho tiempo
  pausado ya no se puede, así que no lo dejes meses sin uso. Los planes pagos no se pausan.
- **Perdí el `.env`:** las claves de Supabase y de Firebase se pueden volver a crear en sus paneles. La
  `CLAVE_CIFRADO` no: sin ella hay que volver a conectar las casillas de mail y Google Calendar.

---

## Licencia y atribución

El código es **AGPL-3.0** ([`LICENSE`](LICENSE)) con atribución: el pie «Desarrollado por Halyon Team ·
Hecho en Argentina» tiene que quedar visible ([`ATRIBUCION.md`](ATRIBUCION.md)). El nombre y el logo de
Halyon no están incluidos: si se lo ofrecés a otros, usá tu propia marca ([`MARCA.md`](MARCA.md)).

---

Desarrollado por **[Halyon Team](https://halyon.team)** · Hecho en Argentina 🇦🇷
