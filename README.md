# Halyon

**Español** · [English](README.en.md)

**El CRM para negocios que atienden por WhatsApp.** Charlas de WhatsApp, Instagram, Facebook y mail en un solo
lugar, contactos y ventas, turnos y clases, pedidos y tienda, con un asistente con inteligencia artificial que
propone y vos confirmás.

Código libre (AGPL-3.0), hecho en Argentina por [Halyon Team](https://halyon.team). Lo podés bajar, usar en tu
compu o instalar en tu propio servidor.

> **¿No querés instalar nada?** Está la versión en la nube, lista para usar: [halyon.app](https://halyon.app).

## Qué trae

- **Chats:** WhatsApp, Instagram y Facebook (por [Zernio](https://zernio.com)) y tu casilla de mail, con
  asignación al equipo, notas internas y varias cuentas por empresa.
- **Agente con IA:** responde por WhatsApp con la información de tu negocio, da turnos y pasa a una persona
  cuando hace falta. Cada número tiene su propio bot.
- **Pipo, el copiloto:** resume charlas, propone respuestas, tareas y contactos. Nunca hace nada solo: propone
  y vos tocás Confirmar.
- **Contactos y embudo de ventas**, tareas, agenda y reportes.
- **Un sistema por rubro:** turnos de a uno, clases con cupo, reservas de mesas, pedidos con caja y tienda
  web, e inmobiliarias con su catálogo de propiedades.
- **Páginas públicas** de cada negocio para reservar, comprar o consultar, con fidelización (tarjeta de
  sellos y gift cards).
- **Google Calendar**, avisos al celular y a la compu (se instala como app), equipo con roles y permisos.
- **Varias empresas en una instalación**, con un panel de administración (Super Admin).

## Cómo está hecho

| Parte | Tecnología |
|---|---|
| App | React 19, Vite, Tailwind 4 (`crm/app`) |
| API | Node 22 (`crm/api`) |
| Base de datos y archivos | Supabase / Postgres 17 (`crm/db`) |
| Login | Firebase Authentication |
| Canales | Zernio (WhatsApp, Instagram, Facebook) e IMAP/SMTP para el mail |
| IA | OpenAI, con modelos y topes de gasto por variable |
| Servidor | Docker Compose con Caddy (HTTPS automático) |

## Empezar

- **Instalarlo en tu servidor:** [`INSTALAR.md`](INSTALAR.md). Docker, un dominio, una cuenta de Supabase y
  una de Firebase (las dos tienen plan gratis).
- **¿Nunca instalaste nada en un servidor?** Seguí la [guía paso a paso](GUIA-PASO-A-PASO.md): qué
  necesitás, cada pantalla y cómo saber si salió bien.
- **Probarlo o cambiarlo en tu compu:** [`crm/dev/README.md`](crm/dev/README.md). Con login simulado y sin
  mandar nada real.
- **La base de datos, las migraciones y las copias:** [`crm/db/README.md`](crm/db/README.md).
- **Las guías de uso** (las mismas que lee Pipo): [`crm/ayuda/`](crm/ayuda).

## Sin soporte

Se entrega **tal cual**, sin garantías y sin soporte. Si algo no anda, revisá la guía y los registros
(`docker compose logs`). Los errores concretos se pueden avisar como issue; las fallas de seguridad, en
privado: [`SECURITY.md`](SECURITY.md). Para aportar: [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licencia

[AGPL-3.0](LICENSE), con dos términos adicionales ([`ATRIBUCION.md`](ATRIBUCION.md)):

- El aviso **«Desarrollado por Halyon Team · Hecho en Argentina»** con su enlace tiene que quedar visible en
  el pie de la app, de las páginas públicas y de los mails.
- El nombre **Halyon** y el logo no entran en la licencia: si lo ofrecés a otros, usá tu propia marca. Pipo
  puede quedar adentro del programa, pero su nombre y su dibujo no se usan afuera: [`MARCA.md`](MARCA.md).

En pocas palabras: lo podés usar, cambiar e instalar para quien quieras, también cobrando. Si lo cambiás y lo
ofrecés por internet, tenés que publicar tu código con la misma licencia.

## Apoyar el proyecto

Si te sirve, podés invitar un café:

- ☕ [Cafecito](https://cafecito.app/halyonteam) (en pesos, desde Argentina)
- 🌎 [Ko-fi](https://ko-fi.com/halyonteam) (en dólares, desde cualquier país)

O usar la versión en la nube, [halyon.app](https://halyon.app), que también sostiene el proyecto.

---

Desarrollado por **[Halyon Team](https://halyon.team)** · Hecho en Argentina 🇦🇷
