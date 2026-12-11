# Halyon

[Español](README.md) · **English**

**The open-source CRM for small businesses that sell and book over WhatsApp.** WhatsApp, Instagram, Facebook
and email conversations in one inbox, contacts and sales, appointments and classes, orders and an online
store, plus an AI assistant that proposes and you confirm.

Free software (AGPL-3.0), made in Argentina by [Halyon Team](https://halyon.team). Download it, run it on your
computer or install it on your own server.

> **Heads-up: the interface is in Spanish** (Argentina and Latin America). Dates, phone numbers, holidays and
> the "vos/tú" wording adapt to each company's country.
>
> **Don't want to install anything?** There is a hosted version, ready to use: [halyon.app](https://halyon.app).

## What's inside

- **Shared inbox:** WhatsApp, Instagram and Facebook (through [Zernio](https://zernio.com)) and your own
  mailbox, with team assignment, internal notes and several accounts per company.
- **AI agent:** answers on WhatsApp with your business information, books appointments and hands over to a
  person when needed. Each number has its own bot.
- **Pipo, the copilot:** summarizes chats, drafts replies, tasks and contacts. It never acts on its own: it
  proposes and a person taps Confirm.
- **Contacts and sales pipeline**, tasks, calendar and reports.
- **One system per business type:** one-on-one appointments, classes with capacity, table bookings, orders
  with point of sale and web store, and real estate with a property catalog.
- **Public pages** for each business to book, buy or ask, with loyalty (stamp cards and gift cards).
- **Google Calendar**, phone and desktop notifications (installable app), team roles and permissions.
- **Many companies in one install**, with an administration panel (Super Admin).

## How it's built

| Part | Technology |
|---|---|
| App | React 19, Vite, Tailwind 4 (`crm/app`) |
| API | Node 22 (`crm/api`) |
| Database and files | Supabase / Postgres 17 (`crm/db`) |
| Login | Firebase Authentication |
| Channels | Zernio (WhatsApp, Instagram, Facebook) and IMAP/SMTP for email |
| AI | OpenAI, with models and spending caps set by environment variables |
| Server | Docker Compose with Caddy (automatic HTTPS) |

## Getting started

The guides are in Spanish:

- **Install it on your server:** [`INSTALAR.md`](INSTALAR.md). Docker, a domain, a Supabase project and a
  Firebase project (both have free plans).
- **Never set up a server before?** Follow the [step-by-step guide](GUIA-PASO-A-PASO.md): what you need,
  every screen and how to check each step worked.
- **Try it or change it on your computer:** [`crm/dev/README.md`](crm/dev/README.md). Simulated login, nothing
  real gets sent.
- **Database, migrations and backups:** [`crm/db/README.md`](crm/db/README.md).

## No support

Provided **as is**, with no warranty and no support. If something fails, check the guide and the logs
(`docker compose logs`). Concrete bugs can be reported as issues; security issues privately:
[`SECURITY.md`](SECURITY.md). To contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

[AGPL-3.0](LICENSE), with two additional terms ([`ATRIBUCION.md`](ATRIBUCION.md), English summary at the
end):

- The **"Desarrollado por Halyon Team · Hecho en Argentina"** notice and its link must stay visible in the
  footer of the app, the public pages and the emails.
- The **Halyon** name and logo are not licensed: if you offer it to others, use your own brand. Pipo can stay
  inside the program, but its name and artwork are not to be used outside it: [`MARCA.md`](MARCA.md).

In short: you can use it, change it and install it for anyone, including for a fee. If you modify it and
offer it over a network, you must publish your code under the same license.

## Support the project

If it helps you, you can buy us a coffee:

- ☕ [Cafecito](https://cafecito.app/halyonteam) (in pesos, from Argentina)
- 🌎 [Ko-fi](https://ko-fi.com/halyonteam) (in dollars, from anywhere)

Or use the hosted version, [halyon.app](https://halyon.app), which also funds the project.

---

Desarrollado por **[Halyon Team](https://halyon.team)** · Hecho en Argentina 🇦🇷
