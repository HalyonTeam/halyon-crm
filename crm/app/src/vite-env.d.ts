/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL de la API (ej. https://api.tudominio.com). En local: http://localhost:3000 */
  readonly VITE_API_URL?: string;
  /** Dominio de las direcciones propias de las páginas de turnos (negocio.tudominio.com). */
  readonly VITE_DOMINIO_PAGINAS?: string;
  /** Si está, el login usa el Firebase Auth Emulator (solo desarrollo). */
  readonly VITE_FIREBASE_AUTH_EMULATOR?: string;
  /** Dominio de login de Firebase (en producción, el propio: app.tudominio.com). */
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_DOMINIOS_LOGIN_PROPIO?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** Dónde vive la app (para links desde la página propia de un negocio). Por defecto, crm.<dominio de las páginas>. */
  readonly VITE_APP_URL?: string;
  /** Marca (ON6): nombre comercial, nombre corto, empresa, su web, soporte y WhatsApp de ventas. */
  readonly VITE_MARCA_NOMBRE?: string;
  readonly VITE_MARCA_NOMBRE_CORTO?: string;
  readonly VITE_MARCA_EMPRESA?: string;
  readonly VITE_MARCA_URL_EMPRESA?: string;
  readonly VITE_MARCA_SOPORTE?: string;
  readonly VITE_MARCA_WHATSAPP?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * ¿Esta compilación trae el login de prueba del emulador? Se decide al
 * compilar (vite.config.ts), nunca en el navegador: en producción es false y
 * el código de prueba no se publica (AU-09).
 */
declare const __LOGIN_DEV__: boolean;

/** Versión de la compilación (vite.config.ts). 'dev' en local. */
declare const __HALYON_VERSION__: string;
