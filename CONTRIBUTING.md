# Cómo aportar

¡Gracias por querer sumar! Antes, dos cosas claras:

- **Sin soporte.** El proyecto se entrega tal cual. Los issues y los pull requests se leen cuando se puede,
  sin plazos ni compromiso de respuesta.
- **Issues para errores concretos** (con pasos para reproducirlos). Para dudas de instalación, primero
  [`INSTALAR.md`](INSTALAR.md) y la sección «Problemas comunes». Para seguridad, [`SECURITY.md`](SECURITY.md).

## Armar el entorno

Todo está en [`crm/dev/README.md`](crm/dev/README.md): base de desarrollo, login simulado y los tres procesos.

## Antes de mandar un pull request

En `crm/app` y en `crm/api`:

```bash
pnpm build
pnpm lint
pnpm test        # en crm/api alcanza con pnpm test:ci si no tenés base de desarrollo
```

- **Un cambio por pull request**, chico y con su prueba: si arregla un error, una prueba que falle sin el
  arreglo.
- **Cambios de base:** siempre una migración nueva en `crm/db/migrations/` (`NNNN_que_hace.sql`). No se
  editan las que ya existen.
- **Nada de secretos** en el código ni en las pruebas: claves, tokens o mails reales van en `.env`, que
  nunca se sube.
- **La marca en un solo lugar:** el nombre y los datos de contacto salen de `MARCA` (`crm/app/src/lib/marca.ts`
  y `crm/api/src/config.js`). No escribas «Halyon» a mano: hay pruebas que lo frenan.
- **Textos en español rioplatense** (vos), como el resto de la app.
- El aviso «Desarrollado por Halyon Team» no se toca (ver [`ATRIBUCION.md`](ATRIBUCION.md)).

## Licencia de los aportes

Al mandar un aporte confirmás que es tuyo (o que tenés derecho a darlo) y aceptás que se publique bajo la
licencia del proyecto, **AGPL-3.0** con los términos de [`ATRIBUCION.md`](ATRIBUCION.md). Además le das a
Halyon Team permiso para usarlo también en su versión en la nube (halyon.app) y en otras versiones que
publique, bajo otras condiciones.
