/**
 * Términos y política de privacidad de ejemplo para una instalación propia.
 * Quien opera la instalación (MARCA_EMPRESA, MARCA_SOPORTE) es el responsable
 * de los datos: tiene que revisar este texto y adaptarlo a su caso y a la ley
 * de su país. Por eso se muestra marcado como borrador.
 * La parte de Google Calendar es la que Google pide para verificar el permiso
 * calendar.events (con la frase de «Uso Limitado»).
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { HalyonFirma, HalyonLetras } from '@/components/brand';
import { MARCA, tituloDePagina } from '@/lib/marca';

const ACTUALIZADO = '8 de diciembre de 2026';

function Pagina({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  useEffect(() => {
    document.title = tituloDePagina(`${titulo}`);
  }, [titulo]);
  return (
    <div className="min-h-dvh bg-paper">
      <div className="mx-auto flex max-w-[720px] flex-col px-5 pt-10 pb-12">
        <Link to="/login" className="inline-flex">
          <HalyonLetras className="block h-5" />
        </Link>
        <span className="mt-8 inline-flex w-fit items-center gap-1.5 rounded-full bg-ambar-bg px-2.5 py-1 text-2xs font-semibold text-ambar" data-borrador>
          Borrador, revisar
        </span>
        <h1 className="mt-3 text-2xl leading-[1.15] font-semibold tracking-[-0.03em]">{titulo}</h1>
        <p className="mt-2 text-2sm text-ink-soft">Última actualización: {ACTUALIZADO}. Texto de ejemplo: {MARCA.empresa} lo tiene que revisar y adaptar antes de que quede definitivo.</p>
        <div className="prose-halyon mt-8 flex flex-col gap-6 text-base leading-relaxed text-ink">{children}</div>
        <nav className="mt-10 flex gap-4 text-2sm">
          <Link to="/terminos" className="underline underline-offset-2">
            Términos
          </Link>
          <Link to="/privacidad" className="underline underline-offset-2">
            Privacidad
          </Link>
          <Link to="/login" className="underline underline-offset-2">
            Entrar
          </Link>
        </nav>
        <HalyonFirma className="mt-10" />
      </div>
    </div>
  );
}

function S({ t, children }: { t: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">{t}</h2>
      {children}
    </section>
  );
}

export function TerminosPage() {
  return (
    <Pagina titulo="Términos de uso">
      <p>
        Esta instalación de {MARCA.nombre} la opera <strong>{MARCA.empresa}</strong>, que es quien da el servicio y responde por él. Sirve para que negocios y equipos
        atiendan sus canales (WhatsApp, Instagram, Facebook y mail), sigan sus clientes y ventas, den turnos y usen un asistente con inteligencia artificial. Al usarla
        aceptás estos términos.
      </p>
      <S t="1. Tu cuenta y tu empresa">
        <p>
          Quien se registra crea una empresa en el CRM y es su dueño: puede invitar a su equipo, definir qué ve cada persona y conectar sus canales. Sos responsable de lo que
          hace tu equipo dentro de tu empresa y de mantener el acceso a tu mail, que es la llave para entrar.
        </p>
      </S>
      <S t="2. Condiciones del servicio">
        <p>
          Las condiciones comerciales (si el uso es gratis o pago, cuánto cuesta y cómo se cobra) las define {MARCA.empresa} y te las tiene que informar antes de que
          las aceptes. El programa {MARCA.nombre} es software libre (licencia AGPL-3.0) y se entrega tal cual, sin garantías de sus autores: quien responde por esta
          instalación es {MARCA.empresa}.
        </p>
      </S>
      <S t="3. Uso permitido">
        <p>
          No se puede usar {MARCA.nombre} para mandar mensajes no pedidos, hacerse pasar por otro, cargar contenido ilegal o que dañe a terceros, ni para intentar entrar a datos de
          otras empresas. Los canales conectados se usan según las reglas de cada red (por ejemplo, las políticas de WhatsApp y Meta).
        </p>
      </S>
      <S t="4. Inteligencia artificial">
        <p>
          El agente y el copiloto (Pipo) proponen respuestas y acciones a partir de lo que hay en tu CRM. Son sugerencias: revisalas antes de usarlas. {MARCA.empresa} no garantiza que
          sean exactas y no se hace responsable por decisiones tomadas solo a partir de ellas.
        </p>
      </S>
      <S t="5. Disponibilidad y cambios">
        <p>
          Trabajamos para que el servicio esté siempre disponible, pero puede haber cortes por mantenimiento o por fallas de terceros (redes sociales, proveedores de mail,
          alojamiento). Podemos mejorar o cambiar funciones; si un cambio te afecta de forma importante, te avisamos antes.
        </p>
      </S>
      <S t="6. Baja">
        <p>
          Podés pedir la baja de tu empresa cuando quieras escribiéndonos; te damos tus datos exportados y después se eliminan. También podemos suspender una empresa que use el
          servicio contra estos términos, avisando el motivo.
        </p>
      </S>
      <S t="7. Servicios conectados">
        <p>
          Si conectás servicios de terceros (WhatsApp, Instagram, Facebook, tu casilla de mail o Google Calendar), el CRM los usa solo para lo que se explica en la{' '}
          <Link to="/privacidad" className="underline underline-offset-2">
            política de privacidad
          </Link>
          , y los podés desconectar cuando quieras. Cada uno tiene además sus propias reglas.
        </p>
      </S>
      <S t="8. Ley aplicable">
        <p>Estos términos se rigen por las leyes del país donde {MARCA.empresa} tiene su domicilio.</p>
      </S>
      <p className="text-2sm text-ink-soft">
        Dudas: escribinos a <a className="underline underline-offset-2" href={`mailto:${MARCA.soporte}`}>{MARCA.soporte}</a>.
      </p>
    </Pagina>
  );
}

export function PrivacidadPage() {
  return (
    <Pagina titulo="Política de privacidad">
      <p>
        Esta política explica qué datos guarda {MARCA.nombre}, para qué y cómo los cuida. Vale para quien usa el CRM (vos y tu equipo) y para los datos de tus clientes que cargás o
        que entran por tus canales.
      </p>
      <S t="1. Qué datos guardamos">
        <ul className="list-disc ps-5">
          <li>De tu cuenta: nombre, mail, teléfono y el nombre y rubro de tu negocio.</li>
          <li>De tu operación: contactos, conversaciones y archivos de los canales conectados, oportunidades, turnos, tareas, notas y lo que cargue tu equipo.</li>
          <li>De uso: cuándo se entra, qué funciones se usan y el consumo de inteligencia artificial, para operar el servicio y cuidar los límites del plan.</li>
        </ul>
      </S>
      <S t="2. Para qué los usamos">
        <p>
          Solo para dar el servicio: mostrar tus datos a tu equipo, responder con el agente cuando lo prendés, mandar avisos que pediste (mail y notificaciones) y ayudarte con
          soporte. No vendemos datos ni los usamos para publicidad de terceros.
        </p>
      </S>
      <S t="3. Con quién se comparten">
        <p>
          Con los proveedores que hacen funcionar el servicio: alojamiento y base de datos, envío de mails, el proveedor que conecta con WhatsApp, Instagram y Facebook, y el
          modelo de inteligencia artificial que procesa los textos cuando usás el agente o el copiloto. Cada uno recibe solo lo necesario para su parte.
        </p>
      </S>
      <S t="4. Cómo los cuidamos">
        <p>
          Cada empresa ve únicamente lo suyo: los datos están separados por empresa en la base y en la API. El acceso es con tu mail y tu contraseña (la guarda cifrada
          el servicio de login de Google, nosotros nunca la vemos) o con Google, y podés sumar la verificación en dos pasos. Las copias de resguardo las organiza {MARCA.empresa}.
        </p>
      </S>
      <S t="5. Tus derechos">
        <p>
          Podés pedir ver, corregir, exportar o borrar tus datos y los de tu empresa escribiéndonos. Si alguien te escribe por tus canales, sos vos quien responde por sus datos
          dentro del CRM: nosotros los procesamos por tu cuenta.
        </p>
      </S>
      <S t="6. Cuánto tiempo">
        <p>Mientras tu empresa esté activa. Si pedís la baja, se eliminan después de entregarte la exportación, salvo lo que la ley obligue a conservar.</p>
      </S>
      <S t="7. Google Calendar">
        <p data-privacidad-google>
          Conectar Google Calendar es opcional. Si lo conectás, le das permiso a {MARCA.nombre} para ver y editar los eventos de tu calendario principal (el permiso de Google
          "calendar.events"), y lo usamos solo para esto:
        </p>
        <ul className="list-disc ps-5">
          <li>Crear, cambiar y borrar en tu calendario los eventos de las reuniones que agendás en el CRM (vos o tu agente de WhatsApp), con su link de Google Meet y la invitación a los invitados.</li>
          <li>Leer a qué horas estás ocupado, para no dar un turno o una reunión que se pise con algo tuyo. Para eso se usan solo el inicio, el fin y si el evento te ocupa; no el título, la descripción ni los invitados.</li>
          <li>Mostrarte tus eventos en la Agenda del CRM. Se leen de Google en el momento y no se guardan: solo guardamos la conexión (para no pedirte permiso cada vez) y el número de los eventos que creó el CRM, para poder cambiarlos o borrarlos.</li>
        </ul>
        <p>
          No usamos los datos de tu calendario para publicidad, no los vendemos, no se los pasamos a nadie y no se usan para entrenar modelos de inteligencia artificial.
          Ninguna persona los lee, salvo que nos lo pidas para darte soporte, por seguridad o si la ley lo exige.
        </p>
        <p>
          El uso y la transferencia a cualquier otra aplicación de la información recibida de las API de Google se ajusta a la{' '}
          <a className="underline underline-offset-2" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Política de Datos del Usuario de los Servicios de API de Google
          </a>
          , incluidos los requisitos de Uso Limitado.
        </p>
        <p>
          Lo desconectás cuando quieras desde Configuración → Conexiones → Google Calendar, o desde los permisos de tu cuenta de Google. Al desconectarlo borramos la conexión;
          los eventos que ya estaban en tu calendario quedan ahí.
        </p>
      </S>
      <p className="text-2sm text-ink-soft">
        Responsable de los datos: {MARCA.empresa}. Contacto: <a className="underline underline-offset-2" href={`mailto:${MARCA.soporte}`}>{MARCA.soporte}</a>.
      </p>
    </Pagina>
  );
}
