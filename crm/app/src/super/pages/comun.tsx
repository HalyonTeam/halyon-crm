/**
 * Piezas que comparten las pantallas de Super Admin: nombres, estados,
 * textos de la actividad y los chips de salud.
 */
import { NOMBRE_ROL } from '@/crm/lib/roles';
import { nombreCanal } from '@/crm/lib/canales';
import { Crown, FlaskConical, Gift } from '@/components/iconos';
import { cambiarSoporte, soporteApi, type Auditoria, type AlertaEmpresa, type EstadoCuenta, type EstadoEmpresa, type PlantillaId } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';
import { Chip } from '@/components/halyon/piezas';
import { Button } from '@/components/ui/button';

export const NOMBRE_PLANTILLA: Record<PlantillaId, string> = {
  ventas: 'Ventas',
  inmobiliaria: 'Inmobiliaria',
  turnos: 'Turnos',
};

/** Los nombres de siempre de los roles, iguales en todas las pantallas (Bloque 17). */
export const ROL: Record<string, string> = NOMBRE_ROL;

export const RED = new Proxy({} as Record<string, string>, { get: (_, id: string) => nombreCanal(id) });

/** Quién conecta la cuenta: acá sí se nombra (solo lo ve Halyon). */
export const PROVEEDOR: Record<string, string> = { zernio: 'Zernio', meta: 'Meta', email: 'Mail', simulado: 'Simulado' };

export const ESTADO_EMPRESA: Record<EstadoEmpresa, { texto: string; tono: 'verde' | 'ambar' | 'rojo' | 'neutro' | 'azul' }> = {
  activa: { texto: 'Activa', tono: 'verde' },
  prueba: { texto: 'En prueba', tono: 'azul' },
  suspendida: { texto: 'Suspendida', tono: 'rojo' },
  archivada: { texto: 'Archivada', tono: 'neutro' },
};

export const ESTADO_CUENTA: Record<EstadoCuenta, { texto: string; tono: 'verde' | 'ambar' | 'rojo' | 'neutro' }> = {
  conectada: { texto: 'Conectada', tono: 'verde' },
  conectando: { texto: 'Falta terminar', tono: 'ambar' },
  vencida: { texto: 'Hay que reconectar', tono: 'rojo' },
  error: { texto: 'Con problemas', tono: 'rojo' },
  desconectada: { texto: 'Desconectada', tono: 'neutro' },
};

/** S5: lo que dice Actividad de cada acción (cada una que registra la API tiene su texto: nunca el código). */
export const ACCION: Record<string, string> = {
  // 10/10: cerrar la sesión en todos los dispositivos (routes/cuenta.js)
  salir_de_todos: 'Cerró la sesión en todos los dispositivos',
  cerrar_sesiones_equipo: 'Cerró la sesión de todo el equipo',
  borrado_pedido: 'Pidió borrar la empresa (en 30 días)',
  borrado_cancelado: 'Canceló el borrado de la empresa',
  ticket_respondido: 'Respondió un ticket de ayuda',
  feedback_beta: 'Cambió el botón de feedback de la beta',
  ia_principal: 'Cambió la IA que contesta primero',
  alta: 'Creó la empresa',
  demo_a_cero: 'Armó o volvió a cero un demo',
  alta_habilitada: 'Habilitó el alta',
  registro: 'Se registró',
  registro_borrado: 'Borró un registro sin terminar',
  prueba: 'Cambió la prueba gratis',
  mcp_consulta: 'Consultaron los números desde Claude',
  mcp_conexion: 'Conectaron Claude para ver los números',
  cambio: 'Cambió la empresa',
  suspension: 'La suspendió',
  reactivacion: 'La reactivó',
  revisar_onboarding: 'Revisó el onboarding como soporte',
  soporte_entrada: 'Entró como soporte',
  soporte_cambio: 'Cambió algo como soporte',
  soporte_salida: 'Salió del modo soporte',
  invitacion: 'Invitó a alguien',
  zernio_cuenta: 'Le asignó una cuenta de Zernio',
  zernio_cuenta_quitada: 'Le sacó una cuenta de Zernio',
  archivo: 'La archivó',
  desarchivo: 'La recuperó',
  eliminacion: 'Eliminó una empresa',
  baja_miembro: 'Sacó a alguien del equipo',
  plan_nuevo: 'Creó un plan',
  plan_cambio: 'Cambió un plan',
  beta_cerrada: 'Cerró la beta',
  solicitudes: 'Ordenó solicitudes de acceso',
  dos_pasos_prendido: 'Prendió la verificación en dos pasos',
  dos_pasos_apagado: 'Apagó la verificación en dos pasos',
  dispositivos_olvidados: 'Pidió el código en sus otros dispositivos',
  contrasena_creada: 'Creó su contraseña',
  contrasena_cambiada: 'Cambió su contraseña',
  soporte_rol_dado: 'Sumó a alguien a Soporte',
  soporte_rol_cambiado: 'Cambió a qué empresas entra un Soporte',
  soporte_rol_quitado: 'Sacó a alguien de Soporte',
};

/** S3: cómo se llama un plan: el nombre del catálogo por su id (la empresa guarda una copia que puede ser vieja). */
export function nombreDelPlan(plan: { id?: string | null; nombre?: string | null } | null | undefined): string {
  if (!plan) return 'Sin plan';
  return (plan.id && NOMBRE_PLAN[plan.id]) || plan.nombre || 'Sin plan';
}

/** Los nombres de los planes por su id (los de siempre; uno nuevo se muestra con su id). */
const NOMBRE_PLAN: Record<string, string> = { prueba: 'Gratis', 'a-medida': 'Personalizado', inicial: 'Inicial', negocio: 'Negocio', pro: 'Pro', beta: 'Beta', dueno: 'Dueño' };

const ACCION_SOLICITUD: Record<string, string> = { rechazar: 'rechazó', ignorar: 'ignoró', aprobar: 'aprobó', limpiar: 'limpió' };

/**
 * 08/10 (Maxi): lo que hizo Halyon como soporte, en castellano y no la dirección
 * técnica ("Invitó a una persona" en vez de "POST /api/team/invite"). Lo que no está
 * en la lista se muestra como antes.
 */
const QUE_HIZO_SOPORTE: [RegExp, string][] = [
  [/^POST \/api\/plan\/pagar$/, 'Abrió el pago de un plan'],
  [/^POST \/api\/plan\/cambiar$/, 'Cambió o vio el cambio de plan'],
  [/^POST \/api\/plan\/cambio\/cancelar$/, 'Canceló un cambio de plan programado'],
  [/^POST \/api\/plan\/baja$/, 'Dio de baja el plan'],
  [/^POST \/api\/plan\/baja\/deshacer$/, 'Deshizo la baja del plan'],
  [/^POST \/api\/plan\/canales$/, 'Cambió o vio los canales extra'],
  [/^POST \/api\/plan\/portal$/, 'Abrió la forma de pago y facturas'],
  [/^POST \/api\/plan\/tarjetas\/agregar$/, 'Abrió la página para cargar una tarjeta'],
  [/^POST \/api\/plan\/tarjetas\/principal$/, 'Cambió la tarjeta principal'],
  [/^POST \/api\/plan\/tarjetas\/quitar$/, 'Quitó la tarjeta de respaldo'],
  [/^POST \/api\/notificaciones\/leidas$/, 'Marcó avisos como leídos'],
  // CV-147 (11/10): las charlas, que son la mayoría de lo que se hace como soporte
  [/^POST \/api\/conversaciones\/[^/]+\/mensajes$/, 'Mandó un mensaje en una charla'],
  [/^POST \/api\/conversaciones\/[^/]+\/archivo$/, 'Mandó un archivo en una charla'],
  [/^POST \/api\/conversaciones\/[^/]+\/plantilla$/, 'Mandó una plantilla de WhatsApp'],
  [/^POST \/api\/conversaciones\/[^/]+\/leida$/, 'Marcó una charla como leída'],
  [/^POST \/api\/conversaciones\/[^/]+\/contacto$/, 'Guardó el contacto de una charla'],
  [/^POST \/api\/conversaciones\/[^/]+\/(sugerir|analizar)$/, 'Le pidió ayuda a Pipo en una charla'],
  [/^PATCH \/api\/conversaciones\/[^/]+$/, 'Cambió una charla (asignar, archivar o pausar el agente)'],
  [/^DELETE \/api\/conversaciones\/[^/]+\/mensajes\/[^/]+$/, 'Borró un mensaje de una charla'],
  [/^DELETE \/api\/conversaciones\/[^/]+$/, 'Borró un mail'],
  [/^POST \/api\/conversaciones\/nuevo-mail$/, 'Mandó un mail nuevo'],
  [/^POST \/api\/conversaciones\/nueva$/, 'Empezó una charla nueva'],
  [/^POST \/api\/asistente/, 'Le preguntó algo a Pipo'],
];

/** CV-147: lo que no está arriba, por la sección ("Cambió un contacto"). */
const SECCION_SOPORTE: Record<string, string> = {
  contacts: 'un contacto',
  contactos: 'un contacto',
  leads: 'una oportunidad',
  oportunidades: 'una oportunidad',
  tasks: 'una tarea',
  tareas: 'una tarea',
  appointments: 'un turno',
  turnos: 'un turno o la agenda',
  clases: 'una clase',
  reservas: 'una reserva',
  mesas: 'el salón',
  projects: 'un proyecto',
  proyectos: 'un proyecto',
  productos: 'un producto',
  propiedades: 'una propiedad',
  conversaciones: 'una charla',
  comentarios: 'un comentario',
  bot: 'el agente',
  agente: 'el agente',
  ajustes: 'la configuración',
  workspace: 'la configuración de la empresa',
  team: 'el equipo',
  equipo: 'el equipo',
  canales: 'los canales',
  whatsapp: 'WhatsApp',
  correo: 'la casilla de mail',
  email: 'la casilla de mail',
  fidelizacion: 'la fidelización',
  servicios: 'los servicios',
  reuniones: 'una reunión',
  calendario: 'el calendario',
  plan: 'el plan',
  laboratorio: 'el Laboratorio de Pipo',
};
const VERBO: Record<string, string> = { POST: 'Creó o mandó algo en', PATCH: 'Cambió', PUT: 'Cambió', DELETE: 'Borró' };

/** "POST /api/contacts/…" → "Creó o mandó algo en un contacto". Si no se reconoce, una frase general. */
export function queHizoSoporte(metodo: string, ruta: string): string {
  const completa = `${metodo} ${ruta}`.trim();
  const fija = QUE_HIZO_SOPORTE.find(([r]) => r.test(completa))?.[1];
  if (fija) return fija;
  const seccion = ruta.replace(/^\/api\//, '').split('/')[0] ?? '';
  const que = SECCION_SOPORTE[seccion];
  const verbo = VERBO[metodo] ?? 'Hizo un cambio en';
  return que ? `${verbo} ${que}` : 'Hizo un cambio en la empresa';
}

/** Qué cambió, en castellano ("Cambió la empresa: plan Negocio"). */
function detalleDe(a: Auditoria): string {
  const d = (a.detalle ?? {}) as Record<string, unknown>;
  switch (a.accion) {
    case 'soporte_cambio': {
      const que = queHizoSoporte(String(d.metodo ?? ''), String(d.ruta ?? ''));
      return `${que}${d.como_dueno_demo ? ' (como dueño, demo)' : ''}${d.sale_afuera ? (d.confirmado === false ? ' (a una cuenta de prueba)' : ' (le llegó al cliente, confirmado)') : ''}`.trim();
    }
    case 'suspension':
      return String(d.motivo ?? '');
    case 'invitacion':
    case 'baja_miembro':
    case 'registro_borrado':
    case 'soporte_rol_quitado':
      return String(d.email ?? '');
    case 'soporte_rol_dado':
    case 'soporte_rol_cambiado':
      return `${d.email ?? ''} · ${d.solo_demos === false ? 'también empresas reales' : 'solo demos'}`;
    case 'alta':
      return [d.dueno, d.plan ? `plan ${d.plan}` : null].filter(Boolean).join(' · ');
    case 'eliminacion':
      return String(d.empresa ?? '');
    case 'plan_nuevo':
    case 'plan_cambio':
      return [d.plan, typeof d.empresas === 'number' ? `${d.empresas} empresas al día` : null].filter(Boolean).join(' · ');
    case 'solicitudes':
      return `${ACCION_SOLICITUD[String(d.accion)] ?? d.accion} ${d.cantidad ?? ''}`.trim();
    case 'cambio': {
      const despues = (d.despues ?? {}) as Record<string, unknown>;
      const partes = [
        despues.plan_id !== undefined ? `plan ${NOMBRE_PLAN[String(despues.plan_id)] ?? despues.plan_id ?? 'Gratis'}` : null,
        despues.a_medida ? 'ajustó el plan Personalizado' : null,
        despues.plan !== undefined ? 'plan a mano' : null,
        despues.extras ? 'agregados' : null,
        despues.nombre ? `nombre "${despues.nombre}"` : null,
        despues.plantillas ? `rubro ${(despues.plantillas as string[]).join(' + ')}` : null,
        despues.ia !== undefined ? `IA ${despues.ia ? 'prendida' : 'apagada'}` : null,
        despues.tope_ia_usd !== undefined ? 'tope de IA' : null,
        despues.ia_extra_usd_mes !== undefined ? 'IA extra del mes' : null,
      ].filter(Boolean);
      return partes.join(', ');
    }
    default:
      return '';
  }
}

export function textoAuditoria(a: Auditoria) {
  const extra = detalleDe(a);
  // CV-147: lo de soporte dice directamente qué hizo ("Mandó un mensaje en una charla, como soporte")
  if (a.accion === 'soporte_cambio' && extra) return `${extra}, como soporte`;
  if (a.accion === 'solicitudes' && (a.detalle as Record<string, unknown> | null)?.accion === 'limpiar') {
    const n = Number((a.detalle as Record<string, unknown>).cantidad ?? 0);
    return `Limpió los pedidos y registros viejos (${n === 1 ? '1 borrado' : `${n} borrados`})`;
  }
  return `${ACCION[a.accion] ?? 'Hizo un cambio'}${extra ? `: ${extra}` : ''}`;
}

/**
 * Entrar a una empresa como soporte (B2): queda en la auditoría y la app
 * trabaja adentro con permisos de dueño y el cartel arriba.
 */
export async function entrarComoSoporte(id: string, volver = `/super/empresas/${id}`) {
  // El mismo camino para el Super Admin y para el equipo de soporte (CV-19): la API revisa quién puede entrar a cuál
  const r = await soporteApi.entrar(id);
  cambiarSoporte({ id: r.empresa.id, nombre: r.empresa.nombre, volver });
  window.location.assign('/crm/hoy');
}

/** B3: la marca de la empresa del dueño (plan "Dueño", sin topes). */
export function MarcaDueno({ className, corta = false }: { className?: string; /** En la tabla (columna angosta): "Del dueño" */ corta?: boolean }) {
  return (
    <Chip tono="violeta" className={className}>
      <Crown className="size-3.5" strokeWidth={2} /> {corta ? 'Del dueño' : `Empresa del dueño (${MARCA.nombreCorto})`}
    </Chip>
  );
}

/** Empresa de prueba en vivo (empresas-demo.mjs): para probar cada rubro sin mezclar. */
export function MarcaDemo({ className }: { className?: string }) {
  return (
    <Chip tono="azul" className={className}>
      <FlaskConical className="size-3.5" strokeWidth={2} /> Demo
    </Chip>
  );
}

/** CV-148: entró en la beta. Al contratar Inicial tiene el precio de la beta y un canal de regalo (se aplica solo). */
export function MarcaBeta({ className }: { className?: string }) {
  return (
    <span title="Entró en la beta: al contratar Inicial tiene el precio de la beta y un canal de regalo. Se aplica solo.">
      <Chip tono="verde" className={className}>
        <Gift className="size-3.5" strokeWidth={2} /> De la beta
      </Chip>
    </span>
  );
}

/** Chips de alertas: rojo = problema, ámbar = atención (PR-10). */
export function Alertas({ alertas, max = 3, className, completas = false }: { alertas: AlertaEmpresa[]; max?: number; className?: string; completas?: boolean }) {
  if (!alertas.length) return null;
  const orden = [...alertas].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'problema' ? -1 : 1));
  const resto = orden.length - max;
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {orden.slice(0, max).map((a, i) => (
        <span key={`${a.tipo}-${i}`} title={a.texto} className="max-w-full min-w-0">
          <Chip tono={a.nivel === 'problema' ? 'rojo' : 'ambar'} className={completas ? 'h-auto min-h-6 py-0.5 whitespace-normal' : 'inline-block max-w-[260px] truncate leading-6'}>
            {a.texto}
          </Chip>
        </span>
      ))}
      {resto > 0 && <Chip>+{resto}</Chip>}
    </span>
  );
}

export function Titulo({ children, bajada, accion }: { children: React.ReactNode; bajada?: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] leading-[2.125rem] font-semibold tracking-[-0.03em] sm:text-[2rem] sm:leading-[2.375rem]">{children}</h1>
        {bajada && <p className="text-2sm text-ink-soft">{bajada}</p>}
      </div>
      {accion}
    </div>
  );
}

export function Bloque({ titulo, children, accion, ayuda }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode; ayuda?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          {ayuda && <p className="text-2sm text-ink-soft">{ayuda}</p>}
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

/**
 * CV-71: filtros rápidos en pastillas, con cuántas hay en cada uno
 * (Empresas y Pedidos). En el celular se deslizan de costado.
 */
export function Pastillas<T extends string>({
  opciones,
  actual,
  onCambio,
  etiqueta,
}: {
  opciones: readonly { id: T; nombre: string; n?: number; tono?: 'rojo' | 'ambar' | 'violeta' }[];
  actual: T | null;
  onCambio: (id: T) => void;
  etiqueta: string;
}) {
  const PUNTO = { rojo: 'bg-rojo-punto', ambar: 'bg-ambar', violeta: 'bg-violeta' } as const;
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label={etiqueta}>
      {opciones.map(({ id, nombre, n, tono }) => {
        const on = actual === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => onCambio(id)}
            data-pastilla={id}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-2sm lg:h-7 font-medium whitespace-nowrap transition-colors',
              on ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
            )}
          >
            {tono && !!n && <span className={cn('size-1.5 rounded-full', PUNTO[tono])} aria-hidden />}
            {nombre}
            {n !== undefined && <span className={cn('tabular-nums', on ? 'text-violeta/80' : 'text-ink-faint')}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Paginado simple: "Anterior · 1 de 4 · Siguiente". */
export function Paginas({ pagina, total, porPagina, onCambiar }: { pagina: number; total: number; porPagina: number; onCambiar: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  return (
    <nav className="flex items-center justify-center gap-3 text-2sm" aria-label="Páginas">
      <Button variant="ghost" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>
        Anterior
      </Button>
      <span className="text-ink-soft tabular-nums">
        {pagina} de {paginas}
      </span>
      <Button variant="ghost" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>
        Siguiente
      </Button>
    </nav>
  );
}

/** S6: las personas de una empresa como las cuenta su plan: "3 de 5 (1 invitación sin aceptar)". */
export function textoPersonas(activos: number, invitadas: number, tope: number | null): string {
  const usadas = activos + invitadas;
  const base = tope ? `${usadas} de ${tope}` : String(usadas);
  return invitadas ? `${base} (${invitadas === 1 ? '1 invitación sin aceptar' : `${invitadas} invitaciones sin aceptar`})` : base;
}

/**
 * S10: el historial de una empresa sin repetidos: las entradas iguales
 * (misma acción, mismo texto, misma persona) seguidas y con menos de 30
 * minutos entre una y otra van en un renglón, con "×N".
 */
export function agruparHistorial<A extends { accion: string; actor_email?: string | null; created_at: string }>(lista: A[], texto: (a: A) => string): { a: A; veces: number; resumen?: string }[] {
  const salida: { a: A; veces: number; ultima: number; soporte?: Map<string, number> }[] = [];
  for (const a of lista) {
    const prev = salida[salida.length - 1];
    const cuando = new Date(a.created_at).getTime();
    // 14/10 (Maxi): una vez que entró como soporte (entrar, los cambios y salir, de la misma persona
    // con menos de 3 horas entre uno y otro) es un solo renglón con lo que más cambió
    if (ES_SOPORTE.has(a.accion)) {
      if (prev?.soporte && prev.a.actor_email === a.actor_email && Math.abs(prev.ultima - cuando) <= 3 * 3_600_000) {
        if (a.accion === 'soporte_cambio') {
          prev.veces++;
          const t = texto(a).replace(/, como soporte$/, '');
          prev.soporte.set(t, (prev.soporte.get(t) ?? 0) + 1);
        }
        prev.ultima = cuando;
        continue;
      }
      const soporte = new Map<string, number>();
      if (a.accion === 'soporte_cambio') soporte.set(texto(a).replace(/, como soporte$/, ''), 1);
      salida.push({ a, veces: a.accion === 'soporte_cambio' ? 1 : 0, ultima: cuando, soporte });
      continue;
    }
    if (prev && !prev.soporte && prev.a.accion === a.accion && prev.a.actor_email === a.actor_email && texto(prev.a) === texto(a) && Math.abs(prev.ultima - cuando) <= 30 * 60_000) {
      prev.veces++;
      prev.ultima = cuando;
      continue;
    }
    salida.push({ a, veces: 1, ultima: cuando });
  }
  return salida.map(({ a, veces, soporte }) => {
    if (!soporte) return { a, veces };
    if (!veces) return { a, veces: 1, resumen: 'Entró como soporte, sin cambios' };
    const top = [...soporte.entries()].sort((x, y) => y[1] - x[1]);
    const lista = top.slice(0, 3).map(([t]) => t.charAt(0).toLowerCase() + t.slice(1));
    const mas = top.length > 3 ? ` y ${top.length - 3} cosa${top.length - 3 === 1 ? '' : 's'} más` : '';
    return { a, veces: 1, resumen: `Trabajó como soporte: ${veces} ${veces === 1 ? 'cambio' : 'cambios'} (${lista.join(', ')}${mas})` };
  });
}

const ES_SOPORTE = new Set(['soporte_entrada', 'soporte_cambio', 'soporte_salida']);
