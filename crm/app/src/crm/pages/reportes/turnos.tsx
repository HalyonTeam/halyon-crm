/**
 * Reportes de la plantilla Turnos: lo que más mira un negocio de turnos
 * (Fresha, Booksy, AgendaPro): cuánto se atendió y facturó, cuántos no
 * vinieron, qué tan lleno está cada uno del equipo y la semana que viene.
 */
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { MessageCircle } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { ReporteTurnos } from '@/lib/crm-api';
import { diaRelativo, linkWhatsapp, monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Panel, Seccion, Vacio } from '@/components/halyon/piezas';
import { Barra, ListaBarras, Metrica, TEXTO_PERIODO } from './piezas';

const porc = (n: number | null) => (n == null ? '—' : `${n}%`);

/** CV-67: las palabras del negocio (turno, clase o reserva). */
type Palabras = { uno: string; varios: string; clases?: boolean };

/** La frase que resume, corta (rediseño 04/10): el período va en el selector y las ausencias en las cifras. */
export function fraseTurnos(
  t: ReporteTurnos,
  periodo: string,
  p: Palabras = { uno: 'turno', varios: 'turnos' },
) {
  const s = t.resumen;
  if (!s.turnos) return `${TEXTO_PERIODO[periodo] ?? 'En este período'} no hubo ${p.varios}.`;
  // M3: en mesas, la frase cuenta lo mismo que la tabla (todas las reservas) y las personas; sin plata
  if (s.personas != null) {
    const faltaron = s.no_vinieron ? ` y ${s.no_vinieron === 1 ? 'faltó una' : `faltaron ${s.no_vinieron}`}` : '';
    return `Hubo ${plural(s.turnos, 'reserva', 'reservas')} (${plural(s.personas, 'persona', 'personas')})${faltaron}.`;
  }
  // En clases cada alumno que vino es una asistencia (no una clase)
  const vinieron = p.clases
    ? `Hubo ${plural(s.atendidos, 'asistencia', 'asistencias')} a las clases`
    : s.atendidos === 1
      ? `Vinieron a 1 ${p.uno}`
      : `Vinieron a ${s.atendidos} ${p.varios}`;
  const plata = [s.facturado ? monto(s.facturado) : null, s.facturado_usd ? monto(s.facturado_usd, 'USD') : null].filter(Boolean).join(' y ');
  if (plata) return `${vinieron} y facturaste ${plata}.`;
  return `${vinieron}${s.no_vinieron ? ` y ${s.no_vinieron === 1 ? 'faltó una persona' : `faltaron ${s.no_vinieron}`}` : ' y no faltó nadie'}.`;
}

/** M3 y C2: ¿va la columna "Facturado"? Solo con el permiso y si algo se facturó. */
export function columnaDePlata(t: Pick<ReporteTurnos, 'por_servicio'>, montos: boolean): boolean {
  return montos && t.por_servicio.some((x) => (x.facturado ?? 0) > 0);
}

export function MetricasTurnos({ t }: { t: ReporteTurnos }) {
  const s = t.resumen;
  // Sin permiso de montos (P49) la API no manda la plata: no se muestra
  const { permisos } = useWorkspace();
  const { tipo, textos } = useTipoNegocio();
  return (
    <>
      {/* AU-49: en clases importa qué tan llenas estuvieron, no las horas */}
      {s.llenado_clases != null ? (
        <Metrica
          titulo="Clases llenas"
          valor={porc(s.llenado_clases)}
          nota="de los lugares, en promedio"
        />
      ) : (
        <Metrica
          titulo="Ocupación"
          valor={porc(s.ocupacion)}
          nota={`de las horas de atención, con ${textos.uno}`}
        />
      )}
      <Metrica
        titulo="No vinieron"
        valor={porc(s.ausentismo)}
        alerta={(s.ausentismo ?? 0) >= 10}
        nota={
          s.perdido_por_ausencias
            ? `${monto(s.perdido_por_ausencias)} que no entraron`
            : `de ${textos.uno === 'turno' ? 'los' : 'las'} ${textos.varios} que ya pasaron`
        }
      />
      {/* M3: en un restaurante, las personas en vez del ticket (no hay precio por reserva) */}
      {s.personas != null ? (
        <Metrica titulo="Personas" valor={String(s.personas)} nota={`en ${plural(s.turnos, 'reserva', 'reservas')}`} />
      ) : permisos.montos && (
        <Metrica
          titulo="Ticket promedio"
          valor={s.ticket_promedio != null ? monto(s.ticket_promedio) : '—'}
          nota={tipo === 'clases' ? 'por asistencia' : `por ${textos.uno} en que vino`}
        />
      )}
      <Metrica
        titulo="Clientes"
        valor={String(s.clientes)}
        nota={`${plural(s.clientes_nuevos, 'nuevo', 'nuevos')}${s.vuelven != null ? ` · ${s.vuelven}% vino más de una vez` : ''}`}
      />
    </>
  );
}

export function CuerpoTurnos({ t }: { t: ReporteTurnos }) {
  const s = t.resumen;
  const { permisos } = useWorkspace();
  const { tipo, textos } = useTipoNegocio();
  const maxServicio = Math.max(0, ...t.por_servicio.map((x) => x.turnos));
  // M3 y C2: la columna de plata solo si hay plata (no "Clase particular $ 0" ni "Facturado $ 0" en mesas)
  const porPersonas = t.por_servicio.some((x) => x.personas != null);
  const conPlata = columnaDePlata(t, permisos.montos);
  const maxHora = Math.max(0, ...t.por_hora.map((x) => x.turnos));
  const maxDia = Math.max(0, ...t.por_dia.map((x) => x.turnos));
  const diaFuerte = t.por_dia.reduce(
    (a, b) => (b.turnos > (a?.turnos ?? -1) ? b : a),
    t.por_dia[0],
  );
  return (
    <>
      <Panel className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-base font-semibold">La semana que viene</p>
          <p className="text-2sm text-ink-soft">
            {t.proximos.turnos
              ? `${tipo === 'clases' ? plural(t.proximos.turnos, 'lugar reservado', 'lugares reservados') : plural(t.proximos.turnos, textos.uno, textos.varios)} en los próximos 7 días${t.proximos.ocupacion != null ? `: ${t.proximos.ocupacion}% de la agenda ocupada` : ''}.`
              : `Todavía no hay ${textos.varios} para los próximos 7 días.`}
            {t.proximos.para_confirmar === 1 && ' Uno espera que lo confirmes.'}
            {t.proximos.para_confirmar > 1 &&
              ` ${t.proximos.para_confirmar} esperan que los confirmes.`}
          </p>
        </div>
        {t.proximos.ocupacion != null && (
          <div className="flex w-full items-center gap-3 sm:w-64">
            <Barra
              valor={t.proximos.ocupacion}
              maximo={100}
              tono={t.proximos.ocupacion < 40 ? 'ambar' : 'verde'}
            />
            <span className="w-10 text-right text-sm font-semibold tabular-nums">
              {t.proximos.ocupacion}%
            </span>
          </div>
        )}
        <Button asChild variant="outline" size="sm">
          <Link to="/crm/turnos">Ver {textos.varios}</Link>
        </Button>
      </Panel>

      {t.recuperar.length > 0 && (
        <Seccion titulo="Para recuperar" cantidad={t.recuperar.length}>
          <p className="text-2sm text-ink-soft">
            {tipo === 'gastronomia'
              ? 'Venían seguido y hace rato no reservan.'
              : tipo === 'clases'
                ? 'Venían seguido y hace rato no se anotan.'
                : 'Venían seguido y hace rato no sacan turno.'}{' '}
            Un mensaje a tiempo los trae de vuelta.
          </p>
          <Panel className="mt-2 overflow-hidden">
            <ul className="divide-y divide-line-soft">
              {t.recuperar.map((c) => {
                const nombre = c.nombre.split(' ')[0];
                const wa = linkWhatsapp(
                  c.telefono,
                  `Hola ${nombre}! Hace un tiempito que no te vemos. ${tipo === 'gastronomia' ? '¿Querés que te reserve una mesa?' : tipo === 'clases' ? `¿Querés que te anote en una clase${c.servicio ? ` de ${c.servicio.toLowerCase()}` : ''}?` : `¿Querés que te reserve un turno${c.servicio ? ` de ${c.servicio.toLowerCase()}` : ''}?`}`,
                );
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
                  >
                    <Link
                      to={`/crm/contactos/${c.id}`}
                      // V1: el nombre nunca queda en una letra (en el celular, el detalle va en su renglón)
                      className="min-w-[8rem] flex-1 truncate text-sm font-medium hover:underline max-sm:basis-full"
                    >
                      {c.nombre}
                    </Link>
                    <span className="min-w-0 text-2xs text-ink-soft tabular-nums">
                      {plural(c.visitas, 'vez', 'veces')}
                      {c.servicio ? ` · ${c.servicio}` : ''} · última{' '}
                      {diaRelativo(c.ultima)} (hace {c.dias} días)
                    </span>
                    {wa && (
                      <Button asChild size="sm" variant="outline">
                        <a href={wa} target="_blank" rel="noopener noreferrer">
                          <MessageCircle /> Escribirle
                        </a>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        </Seccion>
      )}

      {!s.turnos ? (
        <Vacio
          titulo={`No hubo ${textos.varios} en este período`}
          texto="Probá con un período más largo o compartí tu página con tus clientes."
        />
      ) : (
        // CV-116: de a dos solo si hay lugar de verdad (container query); si no, las tablas se cortan
        <div className="@container">
        <div className="grid gap-8 @3xl:grid-cols-2 [&>*]:min-w-0">
          <Seccion
            className={cn(tipo === 'gastronomia' && '@3xl:col-span-2')}
            titulo={
              tipo === 'gastronomia'
                ? 'Mesas más pedidas'
                : tipo === 'clases'
                  ? 'Clases más elegidas'
                  : 'Servicios más pedidos'
            }
          >
            <Panel className="mt-2 flex-1 overflow-x-auto">
              <table className="w-full min-w-[380px] text-left text-sm">
                <thead className="border-b border-line-soft text-2xs text-ink-soft">
                  <tr>
                    <th className="px-4 py-2 font-medium" />
                    <th className="px-3 py-2 text-right font-medium">
                      {textos.seccion}
                    </th>
                    {porPersonas ? (
                      <th className="px-4 py-2 text-right font-medium">Personas</th>
                    ) : conPlata && (
                      <th className="px-4 py-2 text-right font-medium">
                        Facturado
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {t.por_servicio.map((x) => (
                    <tr key={x.nombre}>
                      <td className="px-4 py-2.5">
                        <span className="block truncate">{x.nombre}</span>
                        <span className="mt-1 flex">
                          <Barra valor={x.turnos} maximo={maxServicio} />
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {x.turnos}
                      </td>
                      {porPersonas ? (
                        <td className="px-4 py-2.5 text-right tabular-nums">{x.personas ?? 0}</td>
                      ) : conPlata && (
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {monto(x.facturado ?? 0)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </Seccion>

          {/* CV-67: en un restaurante no hay "quién atiende" por reserva. C2: en clases, solo si alguna clase tiene profe */}
          {tipo !== 'gastronomia' && !(tipo === 'clases' && !t.por_persona.length) && (
            <Seccion titulo="Equipo">
              {t.por_persona.length ? (
                <Panel className="mt-2 flex-1 overflow-x-auto">
                  <table className="w-full min-w-[420px] text-left text-sm">
                    <thead className="border-b border-line-soft text-2xs text-ink-soft">
                      <tr>
                        <th className="px-4 py-2 font-medium" />
                        <th className="px-3 py-2 text-right font-medium">
                          Vinieron
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          No vinieron
                        </th>
                        <th className="px-4 py-2 font-medium">Ocupación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft">
                      {t.por_persona.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5">
                            <span className="flex items-center gap-2">
                              <span
                                className="size-2.5 shrink-0 rounded-full bg-ink-faint"
                                style={
                                  p.color ? { background: p.color } : undefined
                                }
                                aria-hidden="true"
                              />
                              <span className="truncate">{p.nombre}</span>
                            </span>
                            {conPlata && (
                              <span className="text-2xs text-ink-soft tabular-nums">
                                {monto(p.facturado)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {p.atendidos}
                          </td>
                          <td
                            className={cn(
                              'px-3 py-2.5 text-right tabular-nums',
                              p.no_vinieron > 0 && 'text-rojo',
                            )}
                          >
                            {p.no_vinieron}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="flex items-center gap-2">
                              <Barra
                                valor={p.ocupacion ?? 0}
                                maximo={100}
                                color={p.color}
                              />
                              <span className="w-9 text-right text-2sm tabular-nums">
                                {porc(p.ocupacion)}
                              </span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              ) : (
                <Vacio
                  compacto
                  titulo="Sin equipo cargado"
                  texto="Sumá a las personas que atienden con el botón Configurar de Turnos para ver cuánto tiene cada una."
                />
              )}
            </Seccion>
          )}

          <Seccion titulo="Qué días se mueven más">
            {/* CV-116: la nota va adentro, así la tarjeta queda del alto de su pareja */}
            <Panel className="mt-2 flex flex-1 flex-col gap-2 px-4 pt-5 pb-3">
              <div className="flex flex-1 items-end gap-2">
                {t.por_dia.map((d) => (
                  <div
                    key={d.nombre}
                    className="flex flex-1 flex-col items-center gap-1.5"
                  >
                    <span className="text-2xs tabular-nums text-ink-soft">
                      {d.turnos}
                    </span>
                    <div className="flex h-28 w-full items-end">
                      <div
                        className={cn(
                          'w-full rounded-t-md',
                          d === diaFuerte ? 'bg-ink/80' : 'bg-paper-3',
                        )}
                        style={{
                          height: `${maxDia ? Math.max(3, (d.turnos / maxDia) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-2xs text-ink-soft">
                      {d.nombre.slice(0, 3)}
                    </span>
                  </div>
                ))}
              </div>
              {diaFuerte && diaFuerte.turnos > 0 && (
                <p className="text-2xs text-ink-soft">
                  El día más movido es el {diaFuerte.nombre.toLowerCase()}.
                </p>
              )}
            </Panel>
          </Seccion>

          <Seccion titulo="En qué horarios">
            <Panel className="mt-2 flex flex-1 flex-col justify-center gap-1.5 px-4 py-4">
              {t.por_hora.map((h) => (
                <div key={h.hora} className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-2sm tabular-nums text-ink-soft">
                    {h.hora}
                  </span>
                  <Barra valor={h.turnos} maximo={maxHora} />
                  <span className="w-8 shrink-0 text-right text-2sm tabular-nums">
                    {h.turnos}
                  </span>
                </div>
              ))}
            </Panel>
          </Seccion>

          <Seccion titulo="Cómo reservan" caja="lista">
            <ListaBarras
              filas={t.por_origen}
              tono="ink"
              vacio="Sin turnos en este período"
              ancho="w-[170px]"
              pie={
                s.anticipacion_dias != null
                  ? `Reservan con ${s.anticipacion_dias < 1 ? 'menos de un día' : `${Math.round(s.anticipacion_dias)} ${Math.round(s.anticipacion_dias) === 1 ? 'día' : 'días'}`} de anticipación (la mitad de los casos).`
                  : undefined
              }
            />
          </Seccion>

          <Seccion titulo="Por qué cancelan" cantidad={s.cancelados} caja="lista">
            <ListaBarras
              filas={t.motivos_cancelacion}
              tono="rojo"
              vacio="No se canceló ninguno"
              ancho="w-[45%]"
            />
          </Seccion>
        </div>
        </div>
      )}
    </>
  );
}
