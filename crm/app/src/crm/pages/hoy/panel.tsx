/**
 * El panel de arriba de Hoy (P13): cuatro tarjetas con un número grande y un
 * gráfico chico cada una (charlas, tareas, oportunidades o turnos, agenda).
 * Cada tarjeta lleva a su pantalla. Sin librerías: barras con divs.
 */
import { notaDeAsistencia, tarjetaDeTareas } from './numeros';
import { ArrowDownRight, ArrowUpRight, Check, Minus } from '@/components/iconos';
import { linkEsperan } from '@/crm/lib/link-esperan';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { Link } from 'react-router-dom';
import type { DatosHoy, TextosRubro } from '@/lib/crm-api';
import { hace, monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { comparar } from './tu-dia-util';

type Graficos = NonNullable<DatosHoy['graficos']>;

const LETRA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const NOMBRE_DIA = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
const diaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

function Tarjeta({
  titulo,
  a,
  valor,
  nota,
  tonoNota,
  comparacion,
  children,
}: {
  titulo: string;
  a: string;
  valor: number | string;
  nota?: React.ReactNode;
  tonoNota?: 'rojo' | 'ambar' | 'verde';
  /** CV-72: cómo viene contra la semana pasada (con flecha y en palabras). */
  comparacion?: ReturnType<typeof comparar>;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={a}
      className="group flex min-w-0 flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-3.5 transition-colors hover:border-line-strong sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-2sm font-medium text-ink-soft">{titulo}</span>
        <ArrowUpRight className="size-4 shrink-0 text-ink-faint transition-colors group-hover:text-ink" />
      </div>
      <div className="min-w-0">
        <p className="text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums">
          {valor}
        </p>
        {nota && (
          <p
            className={cn(
              'mt-1.5 line-clamp-2 text-2xs',
              tonoNota === 'rojo'
                ? 'font-medium text-rojo'
                : tonoNota === 'ambar'
                  ? 'font-medium text-ambar'
                  : tonoNota === 'verde'
                    ? 'text-verde'
                    : 'text-ink-soft',
            )}
          >
            {nota}
          </p>
        )}
        {comparacion && <Comparacion c={comparacion} />}
      </div>
      {/* H3: en el celular, con 0 la tarjeta queda compacta (sin el gráfico vacío) */}
      <div className={cn('mt-auto', valor === 0 && 'hidden sm:block')}>{children}</div>
    </Link>
  );
}

/** "↑ 4 más que la semana pasada": la flecha acompaña, el texto dice lo mismo (no depende del color). */
function Comparacion({ c }: { c: NonNullable<ReturnType<typeof comparar>> }) {
  const Icono = c.tendencia === 'sube' ? ArrowUpRight : c.tendencia === 'baja' ? ArrowDownRight : Minus;
  return (
    <p className={cn('mt-1 flex items-center gap-0.5 text-2xs', c.tendencia === 'sube' ? 'text-verde' : c.tendencia === 'baja' ? 'text-ink-soft' : 'text-ink-faint')}>
      <Icono className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{c.texto}</span>
    </p>
  );
}

/** Siete barras verticales con la letra del día abajo; `resaltar` = hoy. */
function BarrasDias({
  dias,
  resaltar,
  descripcion,
  pie,
}: {
  dias: Array<{ dia: string; valor: number }>;
  resaltar: number;
  descripcion: string;
  pie: string;
}) {
  const max = Math.max(1, ...dias.map((d) => d.valor));
  return (
    <figure>
      <div
        className="flex h-12 items-end gap-1"
        role="img"
        aria-label={`${descripcion}: ${dias.map((d) => `${NOMBRE_DIA[diaSemana(d.dia)]} ${d.valor}`).join(', ')}`}
      >
        {dias.map((d, i) => (
          <div
            key={d.dia}
            className="flex h-full flex-1 flex-col justify-end"
            title={`${NOMBRE_DIA[diaSemana(d.dia)]}: ${d.valor}`}
          >
            <div
              className={cn(
                'w-full rounded-[3px]',
                d.valor === 0
                  ? 'h-[3px] bg-paper-3'
                  : i === resaltar
                    ? 'bg-ink'
                    : 'bg-ink/20 dark:bg-ink/30',
              )}
              style={
                d.valor
                  ? { height: `${Math.max(10, (d.valor / max) * 100)}%` }
                  : undefined
              }
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1" aria-hidden="true">
        {dias.map((d, i) => (
          <span
            key={d.dia}
            className={cn(
              'flex-1 text-center text-2xs leading-none',
              i === resaltar ? 'font-semibold text-ink' : 'text-ink-faint',
            )}
          >
            {LETRA[diaSemana(d.dia)]}
          </span>
        ))}
      </div>
      <figcaption className="mt-2 hidden text-2xs text-ink-faint sm:block">
        {pie}
      </figcaption>
    </figure>
  );
}

/** Una barra horizontal partida en tramos de colores, con su leyenda. */
function BarraPartida({
  tramos,
}: {
  tramos: Array<{ nombre: string; valor: number; clase: string }>;
}) {
  const total = tramos.reduce((s, t) => s + t.valor, 0);
  return (
    <div>
      <div
        className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-paper-3"
        role="img"
        aria-label={tramos.map((t) => `${t.nombre}: ${t.valor}`).join(', ')}
      >
        {total > 0 &&
          tramos
            .filter((t) => t.valor > 0)
            .map((t) => (
              <div
                key={t.nombre}
                className={cn('h-full', t.clase)}
                style={{ width: `${(t.valor / total) * 100}%` }}
              />
            ))}
      </div>
      <ul className="mt-2.5 hidden flex-col gap-1 sm:flex" aria-hidden="true">
        {tramos.map((t) => (
          <li
            key={t.nombre}
            className="flex items-center gap-2 text-2xs text-ink-soft"
          >
            <span className={cn('size-2 shrink-0 rounded-full', t.clase)} />
            <span className="min-w-0 flex-1 truncate">{t.nombre}</span>
            <span className="font-medium text-ink tabular-nums">{t.valor}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Oportunidades abiertas por etapa: filas cortas con barra, en orden. */
function PorEtapa({
  etapas,
  vacio,
}: {
  etapas: Graficos['etapas'];
  vacio: string;
}) {
  const conAlgo = etapas.filter((e) => e.cantidad > 0).slice(0, 5);
  // En el celular, las tres primeras (para que el panel no tape los pendientes)
  if (!conAlgo.length)
    return <p className="text-2xs text-ink-faint">{vacio}</p>;
  const max = Math.max(...conAlgo.map((e) => e.cantidad));
  return (
    <ul className="flex flex-col gap-1.5">
      {conAlgo.map((e, i) => (
        <li
          key={e.id}
          className={cn(
            'flex items-center gap-2 text-2xs',
            i >= 3 && 'hidden sm:flex',
          )}
        >
          <span
            className="w-[78px] shrink-0 truncate text-ink-soft"
            title={e.nombre}
          >
            {e.nombre}
          </span>
          <span
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-3"
            aria-hidden="true"
          >
            <span
              className="block h-full rounded-full bg-ink/60"
              style={{ width: `${Math.max(8, (e.cantidad / max) * 100)}%` }}
            />
          </span>
          <span className="w-5 text-right font-medium tabular-nums">
            {e.cantidad}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PanelDelDia({
  d,
  t,
  vende,
}: {
  d: DatosHoy;
  t: TextosRubro;
  vende: boolean;
}) {
  const { tipo: tipoTurnos, textos: textosTurnos } = useTipoNegocio();
  const g = d.graficos;
  if (!g) return null;
  const esperan = d.esperan.length;
  const masVieja = d.esperan.reduce<string | null>(
    (v, c) =>
      c.esperando_desde && (!v || c.esperando_desde < v)
        ? c.esperando_desde
        : v,
    null,
  );
  const recibidos = g.mensajes_dia.reduce((s, x) => s + x.cantidad, 0);
  // A3: el número grande y la leyenda suman lo mismo ("Tareas pendientes" si hay atrasadas)
  const tarjetaTareas = tarjetaDeTareas(g.tareas);
  const tareasHoy = tarjetaTareas.valor;
  const agendaSemana = g.agenda.reduce((s, x) => s + x.reuniones + x.turnos, 0);
  const turnosHoy = d.turnos?.hoy.length ?? 0;
  const hoyAgenda = (d.turnos ? turnosHoy : 0) + d.reuniones.length;
  // CV-72: con "Tu día" arriba, la agenda de hoy ya se ve; esta tarjeta mira la semana que viene
  const conTuDia = !!d.tu_dia;

  // CV-72: una tarjeta en 0 sin nada que hacer se achica a una línea ("Respondiste todo")
  const listos: string[] = [];
  const tarjetas: React.ReactNode[] = [];

  if (esperan === 0) listos.push('Respondiste todo');
  else
    tarjetas.push(
      <Tarjeta
        key="esperan"
        titulo="Esperan respuesta"
        a={linkEsperan(d.esperan)}
        valor={esperan}
        nota={masVieja ? `La más vieja, ${hace(masVieja)}` : undefined}
      >
        <BarrasDias
          dias={g.mensajes_dia.map((x) => ({ dia: x.dia, valor: x.cantidad }))}
          resaltar={g.mensajes_dia.length - 1}
          descripcion="Mensajes recibidos por día"
          pie={`${plural(recibidos, 'mensaje', 'mensajes')} en 7 días`}
        />
      </Tarjeta>,
    );

  if (tareasHoy === 0) listos.push(g.tareas.hechas_hoy ? `${plural(g.tareas.hechas_hoy, 'tarea hecha', 'tareas hechas')} hoy` : 'Sin tareas pendientes');
  else
    tarjetas.push(
      <Tarjeta
        key="tareas"
        titulo={tarjetaTareas.titulo}
        a="/crm/tareas"
        valor={tareasHoy}
        nota={g.tareas.vencidas ? plural(g.tareas.vencidas, 'atrasada', 'atrasadas') : 'Nada atrasado'}
        tonoNota={g.tareas.vencidas ? 'rojo' : 'verde'}
      >
        <BarraPartida
          tramos={[
            { nombre: 'Hechas hoy', valor: g.tareas.hechas_hoy, clase: 'bg-verde' },
            { nombre: 'Atrasadas', valor: g.tareas.vencidas, clase: 'bg-rojo-punto' },
            { nombre: 'Para hoy', valor: g.tareas.hoy, clase: 'bg-ink/60' },
          ]}
        />
      </Tarjeta>,
    );

  if (vende)
    tarjetas.push(
      <Tarjeta
        key="embudo"
        titulo={`${t.oportunidades} abiertas`}
        a="/crm/embudo"
        valor={d.numeros.abiertas}
        nota={
          d.numeros.ganadas_mes ? (
            <>
              {plural(d.numeros.ganadas_mes, t.venta.toLowerCase(), t.ventas.toLowerCase())} este mes
              {(d.numeros.monto_ganado_mes ?? 0) > 0 && (
                <>
                  {' · '}
                  <span className="whitespace-nowrap">{monto(d.numeros.monto_ganado_mes)}</span>
                </>
              )}
            </>
          ) : (
            `Ninguna ${t.venta.toLowerCase()} este mes todavía`
          )
        }
        tonoNota={d.numeros.ganadas_mes ? 'verde' : undefined}
      >
        <PorEtapa etapas={g.etapas} vacio={`Cargá tu primera ${t.oportunidad} desde el ${t.embudo.toLowerCase()}.`} />
      </Tarjeta>,
    );
  else if (d.turnos !== undefined && d.turnos !== null)
    tarjetas.push(
      <Tarjeta
        key="turnos"
        // T2: los 7 que pasaron se llaman así (al lado está "Próximos 7 días")
        titulo={tipoTurnos === 'clases' ? 'Anotados, últimos 7 días' : `${textosTurnos.seccion}, últimos 7 días`}
        a="/crm/turnos"
        valor={d.numeros.turnos_semana ?? 0}
        nota={notaDeAsistencia(d.numeros).texto}
        tonoNota={notaDeAsistencia(d.numeros).tono}
        comparacion={comparar(d.numeros.turnos_semana ?? 0, d.numeros.turnos_semana_anterior)}
      >
        <BarraPartida
          tramos={[
            { nombre: 'Vinieron', valor: d.numeros.atendidos_semana ?? 0, clase: 'bg-verde' },
            { nombre: 'No vinieron', valor: d.numeros.no_vinieron_semana ?? 0, clase: 'bg-rojo-punto' },
            {
              nombre: 'Sin marcar',
              valor: d.numeros.sin_marcar_semana ?? Math.max(0, (d.numeros.turnos_semana ?? 0) - (d.numeros.atendidos_semana ?? 0) - (d.numeros.no_vinieron_semana ?? 0)),
              clase: 'bg-ink/25',
            },
          ]}
        />
      </Tarjeta>,
    );

  tarjetas.push(
    <Tarjeta
      key="agenda"
      titulo={conTuDia ? 'Próximos 7 días' : d.turnos ? 'Agenda de hoy' : `${t.reuniones} de hoy`}
      a={d.turnos ? '/crm/turnos' : '/crm/agenda'}
      valor={conTuDia ? agendaSemana : hoyAgenda}
      // H2 (auditoría): "para confirmar" ya está en el titular de Hoy; acá, la semana
      nota={conTuDia ? `${hoyAgenda} hoy` : `${agendaSemana} en los próximos 7 días`}
    >
      <BarrasDias
        dias={g.agenda.map((x) => ({ dia: x.dia, valor: x.reuniones + x.turnos }))}
        resaltar={0}
        descripcion={d.turnos ? `${textosTurnos.seccion} y ${t.reuniones.toLowerCase()} por día` : `${t.reuniones} por día`}
        pie="Próximos 7 días"
      />
    </Tarjeta>,
  );

  // Las charlas nuevas de la semana, comparadas (en la tarjeta de charlas o, si se achicó, en la línea)
  const charlas = comparar(d.numeros.charlas_semana, d.numeros.charlas_semana_anterior);
  const columnas = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'][tarjetas.length];

  return (
    <section aria-label="Tu día en números" className="flex flex-col gap-3">
      {/* Con un número impar de tarjetas, la última ocupa todo el ancho en el celular */}
      <div className={cn('grid grid-cols-2 gap-3', columnas, tarjetas.length % 2 === 1 && '[&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1')}>{tarjetas}</div>
      {(listos.length > 0 || (charlas && d.numeros.charlas_semana + (d.numeros.charlas_semana_anterior ?? 0) > 0)) && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 px-1 text-2sm text-ink-soft" data-listos>
          {listos.map((x) => (
            <li key={x} className="inline-flex items-center gap-1.5">
              <Check className="size-4 text-verde" strokeWidth={2.5} aria-hidden="true" />
              {x}
            </li>
          ))}
          {charlas && d.numeros.charlas_semana + (d.numeros.charlas_semana_anterior ?? 0) > 0 && (
            <li className="inline-flex items-center gap-1.5">
              <span className="font-medium text-ink tabular-nums">{plural(d.numeros.charlas_semana, 'charla nueva', 'charlas nuevas')}</span> en 7 días, {charlas.texto}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
