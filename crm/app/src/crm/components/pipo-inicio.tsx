/**
 * Pantalla de inicio de Pipo (CP-4): el saludo, tarjetas con lo que pasa en el
 * CRM (charlas que esperan, tareas vencidas, oportunidades para poner al día,
 * turnos por confirmar), preguntas sugeridas según eso y según el rubro
 * (Bloque 16: turnos, clases, mesas, propiedades o ventas) y accesos rápidos.
 * Sale de los datos de Hoy: abrir a Pipo no gasta IA; solo se gasta cuando
 * la persona pregunta algo.
 */
import { useEffect, useState } from 'react';
import { linkEsperan } from '@/crm/lib/link-esperan';
import { CalendarClock, CheckSquare, ChevronRight, FileText, ListChecks, MessagesSquare, PenLine, Target, UserRoundSearch, type LucideIcon } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { useYo } from '@/crm/layout/components/user-menu';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { sugerenciasDelRubro } from '@/crm/lib/pipo-rubro';
import { inicioDePantalla, QUE_PODES } from '@/crm/lib/pipo-inicio-pantalla';
import type { AccionRapida, CharlaParaPipo } from '@/crm/lib/pipo-contexto';
import { esInmobiliaria, useTextos } from '@/crm/lib/rubro';
import { TIPOS, tipoDe } from '@/crm/lib/turnos-tipo';
import { hoyApi, type DatosHoy, type PantallaPipo } from '@/lib/crm-api';
import { plural } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export interface TarjetaPipo {
  id: string;
  icono: 'charlas' | 'tareas' | 'oportunidades' | 'turnos';
  titulo: string;
  texto: string;
  link: string;
  /** Qué le pregunta a Pipo si la persona toca "Preguntale". */
  pregunta: string;
}

export { QUE_PODES };

/**
 * Lo que Pipo propone mirar, a partir de los datos de Hoy (sin IA).
 * delRubro: las preguntas del rubro (sugerenciasDelRubro); turno: cómo se
 * dice "turno" en esta empresa (clase, reserva).
 */
export function armarInicio(
  h: DatosHoy | null,
  { delRubro = [], turno = { uno: 'turno', varios: 'turnos' }, oportunidad = { uno: 'oportunidad', varios: 'oportunidades' }, inmobiliaria = false }: { delRubro?: string[]; turno?: { uno: string; varios: string }; oportunidad?: { uno: string; varios: string }; inmobiliaria?: boolean } = {},
): { tarjetas: TarjetaPipo[]; sugerencias: string[]; accesos: { titulo: string; link: string }[] } {
  const tarjetas: TarjetaPipo[] = [];
  if (!h) return { tarjetas, sugerencias: [...delRubro.slice(0, 2), '¿Qué tengo para hoy?', QUE_PODES], accesos: [] };
  const esperan = h.esperan?.length ?? 0;
  if (esperan) {
    const derivadas = h.esperan.filter((c) => c.derivada).length;
    tarjetas.push({
      id: 'charlas',
      icono: 'charlas',
      titulo: `${plural(esperan, 'charla espera', 'charlas esperan')} respuesta`,
      texto: derivadas ? `${plural(derivadas, 'pide', 'piden')} hablar con una persona.` : 'Las más viejas primero.',
      link: linkEsperan(h.esperan),
      pregunta: '¿A quién le tengo que responder primero y qué le digo?',
    });
  }
  const vencidas = h.tareas?.vencidas.length ?? 0;
  if (vencidas) {
    // 14/10: el mismo link que Hoy (Tareas abre en "Vencidas", y con "Todo el equipo" si es lo que se contó)
    tarjetas.push({ id: 'tareas', icono: 'tareas', titulo: `${plural(vencidas, 'tarea vencida', 'tareas vencidas')}`, texto: 'Ponelas al día o pasalas para otro día.', link: `/crm/tareas?filtro=vencidas${h.alcance === 'equipo' ? '&equipo=1' : ''}`, pregunta: '¿Qué tareas vencidas tengo y cuál hago primero?' });
  }
  // 14/10: lo mismo que "Para poner al día" del embudo, a donde lleva (en inmobiliaria, también las quietas).
  // Las cantidades completas: las listas llegan cortadas en 20
  const c = h.oportunidades?.cuantos;
  const opos = c
    ? c.atrasadas + c.sin_paso + (inmobiliaria ? c.quietas : 0)
    : new Set([...(h.oportunidades?.atrasadas ?? []), ...(h.oportunidades?.sin_paso ?? []), ...(inmobiliaria ? (h.oportunidades?.quietas ?? []) : [])].map((o) => o.id)).size;
  if (opos) {
    tarjetas.push({
      id: 'oportunidades',
      icono: 'oportunidades',
      titulo: `${plural(opos, `${oportunidad.uno} necesita`, `${oportunidad.varios} necesitan`)} atención`,
      texto: inmobiliaria ? 'Atrasadas, sin próximo paso o quietas.' : 'Atrasadas o sin próximo paso.',
      link: `/crm/embudo?poner=1${h.alcance === 'equipo' ? '' : '&responsable=mio'}`,
      pregunta: `¿Qué ${oportunidad.varios} necesitan atención y qué hago con cada una?`,
    });
  }
  const porConfirmar = h.turnos?.por_confirmar ?? 0;
  if (porConfirmar) {
    tarjetas.push({ id: 'turnos', icono: 'turnos', titulo: `${plural(porConfirmar, `${turno.uno} para confirmar`, `${turno.varios} para confirmar`)}`, texto: 'Confirmalos para que no se pierdan.', link: '/crm/turnos', pregunta: `¿Qué ${turno.varios} tengo que confirmar?` });
  }
  // Las de lo que pasa hoy, las del rubro y las de siempre; "¿Qué podés hacer?" al final (P6)
  const lista = [...tarjetas.slice(0, 2).map((t) => t.pregunta), ...delRubro, '¿Qué tengo para hoy?', 'Anotame una tarea: llamar a … mañana a las 10'];
  const sugerencias = [...[...new Set(lista)].slice(0, 4), QUE_PODES];
  const accesos = [
    ...(h.primeros_pasos?.pasos ?? []).filter((p) => !p.hecho && ['whatsapp', 'google'].includes(p.id)).map((p) => ({ titulo: p.titulo, link: p.link })),
    { titulo: 'Ver lo de hoy', link: '/crm/hoy' },
  ];
  return { tarjetas, sugerencias, accesos };
}

const ICONOS: Record<TarjetaPipo['icono'], LucideIcon> = { charlas: MessagesSquare, tareas: CheckSquare, oportunidades: Target, turnos: CalendarClock };

const ICONOS_RAPIDAS: Record<AccionRapida, LucideIcon> = { contestar: PenLine, falta: UserRoundSearch, resumen: ListChecks, 'al-dia': FileText };

/**
 * El inicio según la pantalla (P2, Bloque 17): en Embudo, Chats, Correo, un
 * contacto, Productos, Propiedades, Turnos y Reportes, Pipo dice qué hace ahí,
 * con acciones rápidas (sobre la charla o el mail abierto) y sus preguntas.
 */
export function InicioPipo({
  pantalla = 'general',
  charla = null,
  pensando = false,
  onRapida,
  onPreguntar,
  onIr,
}: {
  pantalla?: PantallaPipo;
  charla?: CharlaParaPipo | null;
  pensando?: boolean;
  onRapida?: (a: AccionRapida) => void;
  onPreguntar: (t: string) => void;
  onIr: () => void;
}) {
  const { nombre } = useYo();
  const { workspace, accesos, role } = useWorkspace();
  const tipo = tipoDe(workspace);
  const textos = useTextos();
  const deLaPantalla = inicioDePantalla(pantalla, {
    empresa: { plantillas: workspace?.plantillas, tipo, pedidos: workspace?.pedidos?.usar === true },
    accesos,
    gestion: role === 'owner' || role === 'admin',
    charla,
    textos: { oportunidad: textos.oportunidad, oportunidades: textos.oportunidades, contacto: textos.contacto, embudo: textos.embudo },
  });
  if (deLaPantalla) return <InicioDePantalla inicio={deLaPantalla} conCharla={!!charla} pensando={pensando} onRapida={onRapida} onPreguntar={onPreguntar} />;
  return <InicioDeHoy nombre={nombre} onPreguntar={onPreguntar} onIr={onIr} />;
}

function Saludo({ nombre, texto }: { nombre: string; texto: string }) {
  const primero = nombre.split(' ')[0];
  return (
    // CV-25: la cara de Pipo ya está en el encabezado del panel; acá solo el saludo
    <div>
      <p className="text-lg font-semibold">Hola{primero ? `, ${primero}` : ''} 👋</p>
      <p className="text-2sm text-ink-soft">{texto}</p>
    </div>
  );
}

/** Una fila de acción (04/10: filas en una lista, no tarjetas en grilla). */
function FilaAccion({ icono: Icono, texto, ayuda, onClick, deshabilitado, datos }: { icono: LucideIcon; texto: string; ayuda?: string; onClick: () => void; deshabilitado?: boolean; datos?: Record<`data-${string}`, string> }) {
  return (
    <li>
      <button type="button" disabled={deshabilitado} onClick={onClick} {...datos} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-paper-2 disabled:opacity-60">
        <Icono className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-2sm font-medium">{texto}</span>
          {ayuda && <span className="block text-2xs text-ink-soft">{ayuda}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * El inicio sobre una pantalla (04/10, Maxi: más simple y que vaya al grano).
 * Con una charla abierta, lo primero es "¿Qué le contesto?" (lo que Pipo
 * encontró para guardar ya se ve arriba) y debajo, en filas, lo demás.
 * Sin "Podés preguntarme": el cuadro de abajo ya invita a escribir.
 */
function InicioDePantalla({ inicio, conCharla, pensando, onRapida, onPreguntar }: { inicio: NonNullable<ReturnType<typeof inicioDePantalla>>; conCharla: boolean; pensando: boolean; onRapida?: (a: AccionRapida) => void; onPreguntar: (t: string) => void }) {
  const principal = inicio.rapidas.find((r) => r.id === 'contestar') ?? null;
  const resto = inicio.rapidas.filter((r) => r !== principal);
  const preguntas = inicio.rapidas.length ? [] : inicio.sugerencias.filter((q) => q !== QUE_PODES).slice(0, 4);
  return (
    <div className="flex flex-col gap-3 pt-1" data-pipo-pantalla>
      {/* La franja de arriba ya dice sobre qué charla trabaja */}
      {!conCharla && <p className="text-2sm text-ink-soft">{inicio.texto}</p>}
      {principal && (
        <div className="flex flex-col gap-1.5" data-pipo-rapidas>
          <Button disabled={pensando} onClick={() => onRapida?.(principal.id)} data-rapida={principal.id} className="w-full">
            <PenLine /> {principal.texto}
          </Button>
          <p className="text-center text-2xs text-ink-soft">{principal.ayuda}</p>
        </div>
      )}
      {(resto.length > 0 || preguntas.length > 0) && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-sheet" data-pipo-rapidas={principal ? undefined : true}>
          {resto.map((r) => (
            <FilaAccion key={r.id} icono={ICONOS_RAPIDAS[r.id]} texto={r.texto} ayuda={r.ayuda} deshabilitado={pensando} onClick={() => onRapida?.(r.id)} datos={{ 'data-rapida': r.id }} />
          ))}
          {preguntas.map((q) => (
            <FilaAccion key={q} icono={MessagesSquare} texto={q} onClick={() => onPreguntar(q)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function InicioDeHoy({ nombre, onPreguntar, onIr }: { nombre: string; onPreguntar: (t: string) => void; onIr: () => void }) {
  const { workspace, accesos } = useWorkspace();
  const tipo = tipoDe(workspace);
  const textos = useTextos();
  const [hoy, setHoy] = useState<DatosHoy | null>(null);
  const [cargado, setCargado] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    hoyApi
      .get()
      .then((d) => {
        setHoy(d);
        setFallo(false);
      })
      .catch(() => {
        setHoy(null);
        setFallo(true);
      })
      .finally(() => setCargado(true));
  }, [vuelta]);
  const { tarjetas, sugerencias, accesos: atajos } = armarInicio(hoy, { delRubro: sugerenciasDelRubro({ plantillas: workspace?.plantillas, tipo }, accesos), turno: TIPOS[tipo], oportunidad: { uno: textos.oportunidad, varios: textos.oportunidades.toLowerCase() }, inmobiliaria: esInmobiliaria(workspace) });

  return (
    <div className="flex flex-col gap-4 pt-1">
      <Saludo nombre={nombre} texto="Contame qué necesitás." />

      {!cargado ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
        </div>
      ) : tarjetas.length ? (
        <ul className="flex flex-col divide-y divide-line-soft rounded-xl border border-line-soft bg-sheet">
          {tarjetas.map((t) => {
            const Icono = ICONOS[t.icono];
            return (
              <li key={t.id} className="flex items-start gap-3 px-3 py-2.5">
                <Icono className="mt-0.5 size-[18px] shrink-0 text-ink-soft" strokeWidth={1.8} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{t.titulo}</span>
                  <span className="block text-2xs text-ink-soft">{t.texto}</span>
                  <span className="mt-1.5 flex flex-wrap gap-3 text-2xs font-medium">
                    <Link to={t.link} onClick={onIr} className="text-ink underline decoration-line-strong underline-offset-2">
                      Ver
                    </Link>
                    <button type="button" onClick={() => onPreguntar(t.pregunta)} className="text-violeta hover:underline">
                      Preguntar
                    </button>
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : fallo ? (
        // AU-56: si no se pudo traer lo de hoy, no se dice "está todo al día"
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ambar" data-pipo-fallo>
          No pude traer lo de hoy. Puede ser la conexión.
          <button type="button" onClick={() => setVuelta((v) => v + 1)} className="font-medium underline underline-offset-2">
            Probar de nuevo
          </button>
        </p>
      ) : (
        <p className="rounded-xl border border-line-soft bg-sheet px-3 py-2.5 text-2sm text-ink-soft">Está todo al día: no hay charlas esperando ni tareas vencidas. 🎉</p>
      )}

      {/* Si ya hay tarjetas, cada una trae su "Preguntar": las preguntas sueltas solo cuando no hay nada */}
      {cargado && !tarjetas.length && !fallo && sugerencias.filter((q) => q !== QUE_PODES).length > 0 && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-sheet">
          {sugerencias
            .filter((q) => q !== QUE_PODES)
            .slice(0, 3)
            .map((q) => (
              <FilaAccion key={q} icono={MessagesSquare} texto={q} onClick={() => onPreguntar(q)} />
            ))}
        </ul>
      )}

      {atajos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {atajos.map((a) => (
            <Link key={a.titulo} to={a.link} onClick={onIr} className="inline-flex h-8 items-center gap-1 rounded-full bg-paper-2 px-3 text-2sm font-medium text-ink-soft hover:text-ink lg:h-7">
              {a.titulo} <ChevronRight className="size-3.5" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
