# Ayuda de Halyon

La documentación de ayuda del CRM (primera capa, 29/09/2026). Es **una sola fuente** para tres usos:

1. **La leen los clientes** (dueños de negocios y sus equipos, no técnicos) en el sitio de ayuda, que se arma con Docus en `crm/ayuda-sitio/` leyendo esta carpeta directamente (no se copia nada).
2. **La usa Pipo** como base para responder preguntas de ayuda (P5): contesta desde acá, lleva con un link a la pantalla y, si no alcanza, deriva. Nunca inventa.
3. **La mantiene el equipo** editando estos Markdown.

Este README y `PENDIENTES.md` son para quien mantiene la ayuda: **no se publican** en el sitio.

## Cómo está organizada

Un archivo Markdown por tema, en **dos grandes partes** (pedido de Maxi, 30/09):

- **General** (`01.general/`): lo que sirve para todos los negocios.
- **Por rubro** (`02.rubros/`): una carpeta por rubro, cada una con su **portada** (`00.index.md`, "Si tenés un negocio de …, esto es lo tuyo"), sus guías y **sus problemas frecuentes propios**.

Reglas del orden:
- Los números del principio (`01.`, `02.`…) solo dan **el orden del menú**: en el sitio no se ven (`01.general/02.uso-diario/02.chats.md` se publica como `/general/uso-diario/chats`).
- `00.index.md` es la portada de su carpeta (se publica con la dirección de la carpeta, por ejemplo `/rubros/turnos`).
- Cada carpeta tiene un `.navigation.yml` con el nombre y el ícono de la sección en el menú.
- **Lo que sirve para varios rubros no se duplica.** Las guías compartidas por turnos, clases y mesas (configurar, feriados, página pública, confirmación por WhatsApp, fidelización, corregir la asistencia y sus problemas) viven **una sola vez** en `02.rubros/01.turnos/`, con `rubros: [turnos, clases, mesas]`, y las portadas de Clases y Mesas las enlazan en "Compartidas con turnos". Lo mismo el embudo (`rubros: [ventas, inmobiliaria]`, en Ventas, enlazado desde Inmobiliarias).

En el sitio, arriba hay dos pestañas (**General** y **Por rubro**) y al costado, lo de la parte elegida. En el celular, "Menú" abre lo mismo.

Este es el árbol (archivo → dirección en el sitio):

### General (`01.general/` → `/general`)

- [Lo básico para todos](01.general/00.index.md) → `/general`
- **Empezar**
  - [Qué es Halyon](01.general/01.empezar/01.que-es.md) → `/general/empezar/que-es`
  - [Crear tu cuenta](01.general/01.empezar/02.crear-tu-cuenta.md) → `/general/empezar/crear-tu-cuenta`
  - [Primer ingreso](01.general/01.empezar/03.primer-ingreso.md) → `/general/empezar/primer-ingreso`
  - [Conectar WhatsApp](01.general/01.empezar/04.conectar-whatsapp.md) → `/general/empezar/conectar-whatsapp`
  - [Instalar la app en el celular y activar los avisos](01.general/01.empezar/05.instalar-app-y-avisos.md) → `/general/empezar/instalar-app-y-avisos`
  - [Conectar Google Calendar y la casilla de mail](01.general/01.empezar/06.conexiones.md) → `/general/empezar/conexiones`
  - [Entrar, contraseña y verificación en dos pasos](01.general/01.empezar/07.entrar-y-seguridad.md) → `/general/empezar/entrar-y-seguridad`
- **Uso diario**
  - [Hoy](01.general/02.uso-diario/01.hoy.md) → `/general/uso-diario/hoy`
  - [Chats](01.general/02.uso-diario/02.chats.md) → `/general/uso-diario/chats`
  - [Contactos](01.general/02.uso-diario/03.contactos.md) → `/general/uso-diario/contactos`
  - [Agenda](01.general/02.uso-diario/04.agenda.md) → `/general/uso-diario/agenda`
  - [Tareas](01.general/02.uso-diario/05.tareas.md) → `/general/uso-diario/tareas`
  - [Pipo, el copiloto](01.general/02.uso-diario/06.pipo.md) → `/general/uso-diario/pipo`
  - [Cuánta IA te queda este mes](01.general/02.uso-diario/07.uso-de-la-ia.md) → `/general/uso-diario/uso-de-la-ia`
  - [Tu plan y pagos](01.general/02.uso-diario/08.tu-plan-y-pagos.md) → `/general/uso-diario/tu-plan-y-pagos`
- **El agente**
  - [Prender el agente en un número](01.general/03.el-bot/01.prender-el-bot.md) → `/general/el-bot/prender-el-bot`
  - [Pasar la charla a una persona](01.general/03.el-bot/02.pasar-a-una-persona.md) → `/general/el-bot/pasar-a-una-persona`
  - [Plantillas de WhatsApp y la ventana de 24 horas](01.general/03.el-bot/03.plantillas-y-ventana-24-horas.md) → `/general/el-bot/plantillas-y-ventana-24-horas`
  - [Laboratorio de Pipo](01.general/03.el-bot/04.laboratorio-de-pipo.md) → `/general/el-bot/laboratorio-de-pipo`
  - [Días para reuniones](01.general/03.el-bot/05.dias-para-reuniones.md) → `/general/el-bot/dias-para-reuniones`
- **Equipo y permisos**
  - [Sumar al equipo y elegir qué ve cada uno](01.general/04.equipo-y-permisos/01.equipo-y-roles.md) → `/general/equipo-y-permisos/equipo-y-roles`
- **Problemas frecuentes**
  - [No puedo conectar el número de WhatsApp](01.general/05.problemas/01.no-puedo-conectar-whatsapp.md) → `/general/problemas/no-puedo-conectar-whatsapp`
  - [El WhatsApp aparece desconectado](01.general/05.problemas/02.whatsapp-desconectado.md) → `/general/problemas/whatsapp-desconectado`
  - [El agente no responde](01.general/05.problemas/03.el-bot-no-responde.md) → `/general/problemas/el-bot-no-responde`
  - [No me llegan los avisos al celular](01.general/05.problemas/04.no-llegan-avisos.md) → `/general/problemas/no-llegan-avisos`
  - [No puedo mandar un mensaje porque pasaron 24 horas](01.general/05.problemas/05.pasaron-24-horas.md) → `/general/problemas/pasaron-24-horas`
  - [La plantilla fue rechazada](01.general/05.problemas/06.plantilla-rechazada.md) → `/general/problemas/plantilla-rechazada`
  - [Una persona del equipo no ve algo](01.general/05.problemas/07.permisos.md) → `/general/problemas/permisos`
  - [Pipo dice que la IA está apagada o que se terminó el cupo](01.general/05.problemas/08.ia-apagada-o-sin-cupo.md) → `/general/problemas/ia-apagada-o-sin-cupo`
  - [No puedo conectar Google Calendar](01.general/05.problemas/09.google-calendar.md) → `/general/problemas/google-calendar`
  - [No puedo entrar](01.general/05.problemas/10.no-puedo-entrar.md) → `/general/problemas/no-puedo-entrar`
- [Glosario](01.general/06.glosario.md) → `/general/glosario`

### Por rubro (`02.rubros/` → `/rubros`)

- [¿Qué tipo de negocio tenés?](02.rubros/00.index.md) → `/rubros`
- **Turnos y estética**
  - [Turnos y estética](02.rubros/01.turnos/00.index.md) → `/rubros/turnos`
  - [Configurar turnos](02.rubros/01.turnos/01.configurar.md) → `/rubros/turnos/configurar`
  - [Qué servicios hace cada profesional](02.rubros/01.turnos/01.servicios-por-profesional.md) → `/rubros/turnos/servicios-por-profesional` (lleva el mismo número que Configurar para quedar justo debajo sin renumerar las demás)
  - [Dar, confirmar y mover turnos](02.rubros/01.turnos/02.dia-a-dia.md) → `/rubros/turnos/dia-a-dia`
  - [Feriados, cierres y vacaciones](02.rubros/01.turnos/03.feriados-y-cierres.md) → `/rubros/turnos/feriados-y-cierres`
  - [Tu página para sacar turno](02.rubros/01.turnos/04.pagina-publica.md) → `/rubros/turnos/pagina-publica`
  - [Confirmación y avisos por WhatsApp](02.rubros/01.turnos/05.confirmacion-por-whatsapp.md) → `/rubros/turnos/confirmacion-por-whatsapp`
  - [Fidelización y gift cards](02.rubros/01.turnos/06.fidelizacion.md) → `/rubros/turnos/fidelizacion`
  - [Corregir un turno o la asistencia](02.rubros/01.turnos/07.corregir-asistencia.md) → `/rubros/turnos/corregir-asistencia`
  - [Un cliente no recibió la confirmación del turno](02.rubros/01.turnos/08.cliente-sin-confirmacion.md) → `/rubros/turnos/cliente-sin-confirmacion`
  - [No aparece un feriado o quiero abrir un feriado](02.rubros/01.turnos/09.abrir-un-feriado.md) → `/rubros/turnos/abrir-un-feriado`
- **Clases**
  - [Clases](02.rubros/02.clases/00.index.md) → `/rubros/clases`
  - [Clases con cupo](02.rubros/02.clases/01.clases-con-cupo.md) → `/rubros/clases/clases-con-cupo`
  - [Clases fijas y planes por semana](02.rubros/02.clases/02.clases-fijas-y-planes.md) → `/rubros/clases/clases-fijas-y-planes`
  - [El link del alumno](02.rubros/02.clases/03.link-del-alumno.md) → `/rubros/clases/link-del-alumno`
  - [No puedo anotar a alguien fijo en un horario](02.rubros/02.clases/04.no-puedo-anotar-fijo.md) → `/rubros/clases/no-puedo-anotar-fijo`
- **Ventas y servicios**
  - [Ventas y servicios](02.rubros/03.ventas/00.index.md) → `/rubros/ventas`
  - [El embudo de ventas](02.rubros/03.ventas/01.embudo.md) → `/rubros/ventas/embudo`
  - [Productos y mandar el link](02.rubros/03.ventas/02.productos.md) → `/rubros/ventas/productos`
  - [Una oportunidad aparece fría o "para poner al día"](02.rubros/03.ventas/03.oportunidad-fria.md) → `/rubros/ventas/oportunidad-fria`
- **Inmobiliarias**
  - [Inmobiliarias](02.rubros/04.inmobiliarias/00.index.md) → `/rubros/inmobiliarias`
  - [Cartera de propiedades](02.rubros/04.inmobiliarias/01.cartera.md) → `/rubros/inmobiliarias/cartera`
  - [Una propiedad no aparece en "Quiénes la buscan"](02.rubros/04.inmobiliarias/02.no-aparece-quien-la-busca.md) → `/rubros/inmobiliarias/no-aparece-quien-la-busca`
- **Mesas y restaurantes**
  - [Mesas y restaurantes](02.rubros/05.mesas/00.index.md) → `/rubros/mesas`
  - [Reservas de mesa](02.rubros/05.mesas/01.reservas-de-mesa.md) → `/rubros/mesas/reservas-de-mesa`

## El encabezado de cada archivo

```yaml
---
title: Conectar WhatsApp                          # el título (lo usan Docus, el buscador y Pipo)
description: Las dos formas de conectar el número de tu negocio, paso a paso.   # una línea, debajo del título
seccion: General · Empezar                        # la parte y la sección: "General · Uso diario", "Por rubro · Clases", "Por rubro · Clases · Problemas frecuentes"…
rubros: [todos]                                   # todos, ventas, turnos, clases, mesas, inmobiliaria (uno o varios)
palabras_clave: [conectar whatsapp, vincular número]   # cómo lo buscaría alguien
pantalla: /crm/ajustes?seccion=canales            # la ruta de la app donde se hace (para el link de Pipo)
estado: listo                                     # listo · revisar-tras-bloque-16 (hoy todas están listas)
actualizado: 2026-09-30
solo_gestion: true                                # true si solo lo hacen dueños y administradores
---
```

- `title` y `description` se llaman así (en inglés) porque es lo que leen Docus y su buscador. Antes eran `titulo` y no había descripción.
- **Si un valor tiene dos puntos seguidos de espacio (`: `), va entre comillas.** Si no, el encabezado se lee mal y la página no carga.
- El cuerpo **no lleva título `#`**: el título sale de `title`. Se arranca directo con el texto o con un `##`.
- Los links entre guías son relativos y con el nombre real del archivo (por ejemplo, `../05.problemas/03.el-bot-no-responde.md`). El sitio los convierte solo en `/general/problemas/el-bot-no-responde`.
- Las portadas pueden llevar `navigation: { title: … }` para el nombre corto en el menú ("Empezá acá"), o `navigation: false` para no aparecer.
- "En desarrollo" (Mesas y restaurantes) se marca con una cita al principio: `> **En desarrollo.** …`.
- `rubros`: `turnos` es "turnos de a uno"; `clases` es "clases con cupo"; `mesas` es "reserva de mesas".
- `pantalla`: siempre una ruta interna de la app (sin dominio), porque el dominio cambia en cada instalación.
- El sitio revisa estos campos al armarse (`crm/ayuda-sitio/content.config.ts`): un valor que no corresponde da error.

## Cómo cargarla en Pipo

El punto de entrada ya existe: `crm/api/src/services/pipo-guia.js` (constante `GUIA`). Espera secciones con esta forma (no cambió):

```js
{ id, titulo, rubros: ['ventas' | 'inmobiliaria' | 'turnos'] | null, solo_gestion, texto, link }
```

Para pasar de estos archivos a esa forma:
- `id`: la dirección del sitio, sin los números (por ejemplo, `general/problemas/el-bot-no-responde` o `rubros/turnos/abrir-un-feriado`). Así coincide con el link del sitio.
- `titulo`: `title` (y, si sirve, sumarle `description`).
- `rubros`: `todos` → `null`; `clases` y `mesas` → `turnos` (en `pipo-guia.js` son tipos dentro del rubro turnos); `ventas` e `inmobiliaria` quedan igual.
- `solo_gestion`: `solo_gestion`.
- `texto`: el cuerpo del Markdown (sin el encabezado).
- `link`: `pantalla` (la pantalla del CRM donde se hace). Si además se quiere mandar a la guía, el link del sitio es el `id`.

Son 59 archivos (52 guías y 7 portadas). Para Pipo conviene leer todos los `.md` de `01.general/` y `02.rubros/` (no este README ni `PENDIENTES.md`); las portadas (`00.index.md`) sirven para "¿por dónde empiezo?". Meter todo en las instrucciones es mucho: conviene lo que ya sugiere `pipo-guia.js`, una herramienta `buscar_en_la_guia` que busque por `palabras_clave`, `title` y `description`, filtre por `rubros` y `solo_gestion`, y devuelva las 2 o 3 guías que sirven. El filtro por rubro ya alcanza para que una peluquería no reciba lo de inmobiliarias: la carpeta no hace falta.

**La reorganización del 30/09 no cambió los campos:** cambiaron las rutas (ver el árbol). `pipo-guia.js` todavía no lee estos archivos (`GUIA` está vacía), así que no se rompió nada.

`pipo-guia.js` ya deriva al mail de soporte (`MAIL_SOPORTE`), como la ayuda.

## El sitio de ayuda

Está en `crm/ayuda-sitio/` (Docus 5, Nuxt 4, pnpm). Lee esta carpeta con Nuxt Content (`content.config.ts`): **para cambiar la ayuda se edita acá, nunca allá.**

```bash
cd crm/ayuda-sitio
pnpm install          # la primera vez
pnpm dev              # http://localhost:3200, se actualiza al guardar un .md
pnpm generate         # sitio estático en .output/public
pnpm preview          # sirve lo generado en http://localhost:3200
pnpm capturas         # con el sitio levantado: recorrido en 1440 y 390 px, capturas en docs/capturas/crm/ayuda-sitio/
```

Detalle y decisiones en `crm/ayuda-sitio/README.md`.

## Reglas para escribir y mantener

- **Español neutro, con "tú"**, igual que el sitio de venta (decisión de Maxi del 02/10/2026; antes era con "vos"). El producto se llama **Halyon**, sin "CRM". Textos cortos. Sin jerga técnica.
- **Los textos de la pantalla se citan tal cual**, aunque la app todavía hable de vos (por ejemplo **Conectá tu WhatsApp** o "Mandame otro código"): si la guía dice otra cosa, el cliente no encuentra el botón. Cuando la app pase a tú, se cambian acá también.
- Pasos numerados con **los nombres exactos de los botones** en negrita, tal como aparecen en la pantalla. Si cambia un botón en el código, se cambia acá.
- **Nunca se nombra al proveedor de canales** ni detalles internos (base de datos, servidores, claves). Para el cliente es "Conectar WhatsApp".
- **El soporte es por mail:** cada problema frecuente termina en "Escríbenos a **{{soporte}}**" (la API lo cambia por MARCA_SOPORTE). El WhatsApp de Halyon no se da como soporte (decisión de Maxi, 29/09).
- Lo que todavía no está hecho no se documenta, o se marca como **Próximamente** (o **En desarrollo**, si es un rubro entero).
- Una guía nueva va en **General** si sirve para todos, o en el rubro que corresponda. Si sirve para varios rubros, en uno solo, con todos en `rubros`, y se enlaza desde las portadas de los otros.
- Cada rubro tiene sus problemas frecuentes al final de su carpeta, con el mismo formato que los generales.
- Al cambiar un archivo, actualizá `actualizado`.
- Sin imágenes por ahora.

## Para revisar más adelante

- **Mesas y restaurantes** (Bloque 21): cuando esté el dibujo del salón, sacar "En desarrollo" de `02.rubros/05.mesas/` y sumar sus guías.
- **B9** (verificación de Google): cuando Google verifique la app, sacar lo de "app no verificada", la lista de cuentas autorizadas y el corte a los 7 días de `01.general/05.problemas/09.google-calendar.md` y `01.general/01.empezar/06.conexiones.md`.
- ~~**Fin de la beta (alta sin aprobación):** sacar "Mientras habilitamos tu cuenta"…~~ Hecho el 09/10: la beta entra en el momento (100 lugares). Cuando cierre la beta, revisar "La beta" en `01.general/01.empezar/02.crear-tu-cuenta.md`, "Se completaron los lugares de la beta" en `01.general/05.problemas/10.no-puedo-entrar.md` y "Durante la beta" en `01.general/02.uso-diario/08.tu-plan-y-pagos.md`.
- ~~**Cobro:** cuando se pueda cambiar de plan desde la app, actualizar "Tu prueba y tu plan"~~ Hecho el 08/10: guía [Tu plan y pagos](01.general/02.uso-diario/08.tu-plan-y-pagos.md).
- **Avisos al celular:** mientras no estén habilitados en el servidor, la pantalla dice que se están preparando (contemplado en `01.general/05.problemas/04.no-llegan-avisos.md`).
- **Wallet:** cuando se habiliten Google Wallet y Apple Wallet, actualizar `02.rubros/01.turnos/06.fidelizacion.md`.
- **Reglas de clases fijas:** son provisorias hasta que Maxi las revise (`02.rubros/02.clases/02.clases-fijas-y-planes.md`, "Reglas por ahora").
- **Anotarse fijo por el agente** (⏭️): cuando esté, actualizar la parte del agente de clases fijas.
