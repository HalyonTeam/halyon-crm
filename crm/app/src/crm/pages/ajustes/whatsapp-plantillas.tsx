import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, MessageSquare, Plus, SendHorizontal, Zap } from '@/components/iconos';
import { toast } from 'sonner';
import {
  plantillasWaApi,
  type EstadoPlantilla,
  type EstadoPlantillas,
} from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Estado } from '@/components/halyon/piezas';
import { plural } from '@/lib/formato';
import { MARCA } from '@/lib/marca';

const ESTADO: Record<string, { texto: string; tono: 'verde' | 'ambar' | 'rojo' | 'gris' }> = {
  aprobada: { texto: 'Aprobada', tono: 'verde' },
  en_revision: { texto: 'En revisión', tono: 'ambar' },
  rechazada: { texto: 'Rechazada', tono: 'rojo' },
  pausada: { texto: 'Pausada', tono: 'ambar' },
  deshabilitada: { texto: 'Deshabilitada', tono: 'rojo' },
  no_enviada: { texto: 'Falta pedirla', tono: 'gris' },
};

/**
 * Cómo se usa cada plantilla del catálogo (crm/api/src/services/plantillas-whatsapp.js):
 * las que el CRM manda solo (recordatorios, y confirmaciones y avisos cuando ya
 * pasaron 24 horas) y las que se eligen a mano en Chats.
 */
const SALEN_SOLAS = new Set([
  'recordatorio_turno',
  'recordatorio_turno_pendiente',
  'recordatorio_clase',
  'confirmacion_turno',
  'confirmacion_clase',
  'confirmacion_reserva',
  'turno_cambiado',
  'turno_cancelado',
  'fidelidad_sumo',
]);

/** "utilidad" y "marketing" de Meta, con las palabras de la pantalla. */
const TIPO: Record<string, string> = { utilidad: 'Aviso', marketing: 'Promoción', autenticación: 'Código' };
const tipoDe = (c: string | null | undefined) => (c ? (TIPO[c] ?? c) : null);

/** Un nombre de Meta (pedido_listo_retirar) en palabras: "Pedido listo retirar". */
const legible = (n: string) => {
  const t = n.replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const MOTIVOS: Record<string, string> = {
  INVALID_FORMAT: 'El formato no es válido (revisá los datos variables).',
  TAG_CONTENT_MISMATCH: 'El texto no corresponde al tipo elegido (aviso o promoción).',
  PROMOTIONAL: 'Meta la vio como promoción: pedila como promoción.',
  ABUSIVE_CONTENT: 'Meta la consideró inapropiada.',
  INCORRECT_CATEGORY: 'El tipo elegido no corresponde al texto.',
  SCAM: 'Meta la consideró engañosa.',
};

const estadoDe = (e: EstadoPlantilla) => ESTADO[e] ?? { texto: e, tono: 'gris' as const };

/** El texto con los datos variables como etiquetas legibles. */
function TextoConVariables({ texto, variables }: { texto: string; variables?: string[] }) {
  const partes = texto.split(/(\{\{\s*\d+\s*\}\})/g);
  return (
    <p className="text-2sm whitespace-pre-wrap">
      {partes.map((p, i) => {
        const m = p.match(/\{\{\s*(\d+)\s*\}\}/);
        if (!m) return <span key={i}>{p}</span>;
        const n = Number(m[1]);
        return (
          <span
            key={i}
            className="mx-0.5 rounded bg-[color-mix(in_oklab,var(--violet-ink)_12%,transparent)] px-1 text-violeta"
          >
            {variables?.[n - 1] ?? `dato ${n}`}
          </span>
        );
      })}
    </p>
  );
}

/** Cómo funcionan, en simple y plegado (lo de arriba ya dice para qué sirven). */
function ComoFuncionan() {
  return (
    <details className="group text-2sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium text-ink-soft hover:text-ink">
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" /> Cómo funcionan
      </summary>
      <ol className="mt-3 flex flex-col gap-2 text-ink-soft">
        {[
          <>WhatsApp deja responder libremente durante <strong className="font-medium text-ink">24 horas</strong> desde el último mensaje del cliente. Para escribirle primero, o pasado ese tiempo, hace falta un mensaje aprobado por Meta: una plantilla.</>,
          <>Se pide <strong className="font-medium text-ink">una sola vez</strong>. Meta la revisa (de unos minutos a unas horas), te avisamos en la campanita cuando contesta y después se usa todas las veces que quieras. Los datos marcados en violeta cambian en cada envío.</>,
          <>Las que dicen <strong className="font-medium text-ink">“Sale sola”</strong> las manda el CRM por vos. Las otras las elegís en Chats, con “Elegir plantilla”, cuando pasaron las 24 horas.</>,
          <>Hay <strong className="font-medium text-ink">avisos</strong> (algo que el cliente pidió o hizo: un turno, un pedido, un presupuesto) y <strong className="font-medium text-ink">promociones</strong> (ofertas, novedades, retomar una charla). Las promociones cuestan un poco más y el cliente puede frenarlas.</>,
        ].map((t, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-2xs font-semibold text-ink">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Una plantilla: qué es, para qué sirve, cómo se usa, su estado y el mensaje (plegado). */
function FilaPlantilla({ titulo, paraQue, tipo, sola, texto, variables, estado, motivo }: { titulo: string; paraQue?: string; tipo: string | null; sola: boolean | null; texto: string; variables?: string[]; estado: EstadoPlantilla; motivo: string | null }) {
  const est = estadoDe(estado);
  return (
    <li className="flex flex-col gap-1.5 py-3.5" data-plantilla>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-sm font-medium">{titulo}</span>
        <Estado tono={est.tono} className="shrink-0">
          {est.texto}
        </Estado>
      </div>
      {paraQue && <p className="text-2sm text-ink-soft">{paraQue.replace(/^Sale sola /, 'Se manda ')}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-soft">
        {sola !== null && (
          <span className="inline-flex items-center gap-1 font-medium text-ink">
            {sola ? <Zap className="size-3.5 text-violeta" aria-hidden /> : <MessageSquare className="size-3.5 text-ink-soft" aria-hidden />}
            {sola ? 'Sale sola' : 'La elegís en Chats'}
          </span>
        )}
        {tipo && <span>{tipo}</span>}
      </p>
      <details className="group">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-2xs font-medium text-ink-soft hover:text-ink">
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" /> Ver el mensaje
        </summary>
        <div className="mt-2 max-w-xl rounded-2xl rounded-tl-md bg-paper-2 px-3 py-2">
          <TextoConVariables texto={texto} variables={variables} />
        </div>
      </details>
      {motivo && <span className="text-2xs text-rojo">{MOTIVOS[motivo] ?? `Motivo de Meta: ${motivo}`}</span>}
    </li>
  );
}

// ─── Pedir una nueva ─────────────────────────────────────────────────────────

/** Lo que Meta mira al revisar una plantilla, en simple (para que la aprueben de una). */
const CONSEJOS = [
  <>Decí <strong className="font-medium text-ink">quién escribe y por qué</strong>: “Te escribimos de Peluquería Sol por tu turno del martes”.</>,
  <>Una sola idea por mensaje, <strong className="font-medium text-ink">clara y corta</strong>.</>,
  <>Los datos que cambian (nombre, día, hora) se suman con <strong className="font-medium text-ink">“Agregar al mensaje”</strong> y llevan un ejemplo real. No pueden ir al principio ni al final: poné una palabra antes o después.</>,
  <>Si es un <strong className="font-medium text-ink">aviso</strong>, no le sumes ofertas ni descuentos: Meta la rechaza o la pasa a promoción.</>,
  <>Sin MAYÚSCULAS todo el tiempo, sin muchos signos (!!!) y sin links acortados.</>,
  <>Nunca pidas contraseñas, datos de tarjeta ni documentos.</>,
];

function ComoEscribirla() {
  return (
    <details className="group text-2sm" open>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium text-ink-soft hover:text-ink">
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" /> Cómo escribirla para que Meta la apruebe
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-ink-soft" data-consejos-plantilla>
        {CONSEJOS.map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ul>
    </details>
  );
}

/**
 * CV-92: lo que cobra Meta, según sus reglas de hoy (cobra por mensaje
 * entregado; Zernio y Halyon no cobran aparte). Los montos dependen del país
 * del cliente, por eso no se ponen números.
 */
function Costo({ tipo }: { tipo: 'aviso' | 'promocion' }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft" data-costo-plantilla={tipo}>
      <p className="font-medium text-ink">Cuánto cuesta mandarla</p>
      {tipo === 'aviso' ? (
        <p>
          <strong className="font-medium text-ink">Gratis</strong> si el cliente te escribió en las últimas 24 horas. Fuera de ese plazo, Meta cobra un monto chico por cada mensaje entregado.
          Si el aviso trae ofertas o descuentos, Meta lo pasa a promoción y se cobra como tal.
        </p>
      ) : (
        <p>
          Meta cobra <strong className="font-medium text-ink">cada mensaje entregado</strong>, aunque el cliente te haya escrito hace poco. Es el tipo de mensaje más caro.
        </p>
      )}
      <p>
        El precio lo pone Meta según el país del cliente y lo cobra a tu cuenta de WhatsApp Business, que necesita un medio de pago cargado en Meta. {MARCA.nombre} no cobra aparte.{' '}
        <a href="https://developers.facebook.com/docs/whatsapp/pricing#rates" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
          Ver los precios de Meta
        </a>
      </p>
    </div>
  );
}

function problemaDe(texto: string, ejemplos: string[]): string | null {
  const t = texto.trim();
  if (t.length < 10) return 'Escribí el mensaje (al menos 10 letras).';
  const vars = [...new Set([...t.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  if (vars.some((n, i) => n !== i + 1)) return 'Los datos variables tienen que ir en orden.';
  if (/^\{\{\s*\d+\s*\}\}/.test(t) || /\{\{\s*\d+\s*\}\}[.!?\s]*$/.test(t)) return 'No puede empezar ni terminar con un dato variable.';
  if (/\{\{\s*\d+\s*\}\}\s*\{\{\s*\d+\s*\}\}/.test(t)) return 'Dos datos variables no pueden ir pegados.';
  if (vars.some((n) => !ejemplos[n - 1]?.trim())) return 'Poné un ejemplo para cada dato variable.';
  // Meta rechaza las que tienen muchos datos variables y pocas palabras fijas
  const fijas = t.replace(/\{\{\s*\d+\s*\}\}/g, ' ').split(/\s+/).filter((x) => /\p{L}/u.test(x)).length;
  if (vars.length && fijas < vars.length * 2 + 3) return 'Agregá más texto fijo: Meta rechaza los mensajes con muchos datos variables y pocas palabras.';
  return null;
}

function PedirNueva({ alTerminar, onCancelar, cuenta }: { alTerminar: (e: EstadoPlantillas) => void; onCancelar: () => void; cuenta?: string | null }) {
  const [tipo, setTipo] = useState<'aviso' | 'promocion' | null>(null);
  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [nombresVars, setNombresVars] = useState<string[]>([]);
  const [ejemplos, setEjemplos] = useState<string[]>([]);
  const [nuevoDato, setNuevoDato] = useState('');
  const [mandando, setMandando] = useState(false);
  const caja = useRef<HTMLTextAreaElement>(null);
  // Los datos que cambian, sacados del texto (también si se escriben a mano)
  const numeros = useMemo(
    () => [...new Set([...texto.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b),
    [texto],
  );
  const cantidad = numeros.length;
  const problema = problemaDe(texto, ejemplos);

  function agregarVariable() {
    const nombre = nuevoDato.trim();
    if (!nombre) return;
    const n = Math.max(0, ...numeros) + 1;
    const el = caja.current;
    const pos = el?.selectionStart ?? texto.length;
    setTexto(`${texto.slice(0, pos)}{{${n}}}${texto.slice(pos)}`);
    setNombresVars((xs) => {
      const c = [...xs];
      c[n - 1] = nombre;
      return c;
    });
    setNuevoDato('');
  }

  const vistaPrevia = texto.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n) => ejemplos[Number(n) - 1]?.trim() || `[${nombresVars[Number(n) - 1] ?? `dato ${n}`}]`);

  async function mandar() {
    if (!tipo || problema || titulo.trim().length < 3) return;
    setMandando(true);
    try {
      const r = await plantillasWaApi.pedir({ titulo: titulo.trim(), tipo, texto: texto.trim(), ejemplos: Array.from({ length: cantidad }, (_, i) => ejemplos[i] ?? ''), cuenta: cuenta ?? null });
      toast.success('La mandamos a Meta. Te avisamos en la campanita cuando conteste (de unos minutos a unas horas).');
      alTerminar(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMandando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 border-y border-line-soft py-5" data-pedir-plantilla>
      <div>
        <h3 className="text-base font-semibold">Pedir una plantilla nueva</h3>
        <p className="text-2sm text-ink-soft">La escribís una vez, se manda sola a revisión de Meta y, cuando la aprueban, la elegís en Chats. Se pide solo esta.</p>
      </div>
      <ComoEscribirla />
      <p className="text-sm font-medium">1. ¿Para qué es?</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de plantilla">
        {(
          [
            ['aviso', 'Un aviso', 'Algo que el cliente pidió o hizo: turno, pedido, pago, envío, presupuesto. Gratis si el cliente te escribió en las últimas 24 horas.'],
            ['promocion', 'Una promoción', 'Ofertas, novedades o volver a escribirle a alguien. Meta cobra cada mensaje, siempre.'],
          ] as const
        ).map(([id, t, d]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={tipo === id}
            onClick={() => setTipo(id)}
            className={cn(
              'flex flex-col gap-1 rounded-md border p-3 text-left',
              tipo === id ? 'opcion-elegida' : 'border-line-soft hover:border-line-strong',
            )}
          >
            <span className="text-sm font-semibold">{t}</span>
            <span className="text-2sm text-ink-soft">{d}</span>
          </button>
        ))}
      </div>
      {tipo && <Costo tipo={tipo} />}

      <p className="text-sm font-medium">2. Escribí el mensaje</p>
      <Input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Nombre para vos (ej.: Pedido listo para retirar)" maxLength={60} aria-label="Nombre de la plantilla" />
      <div className="flex flex-col gap-2">
        <Textarea
          ref={caja}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={4}
          maxLength={1024}
          placeholder="Hola, tu pedido está listo para retirar. Te esperamos."
          aria-label="Texto de la plantilla"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={nuevoDato}
            onChange={(e) => setNuevoDato(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                agregarVariable();
              }
            }}
            placeholder="Dato que cambia (ej.: nombre del cliente)"
            className="max-w-xs"
            aria-label="Nombre del dato que cambia"
          />
          <Button type="button" variant="outline" size="sm" disabled={!nuevoDato.trim()} onClick={agregarVariable}>
            <Plus /> Agregar al mensaje
          </Button>
        </div>
        {numeros.map((n) => {
          const etiqueta = nombresVars[n - 1] ?? `dato ${n}`;
          return (
            <label key={n} className="flex flex-wrap items-center gap-2 text-2sm">
              <span className="min-w-40 text-ink-soft">
                Ejemplo de <strong className="text-ink">{etiqueta}</strong>:
              </span>
              <Input
                value={ejemplos[n - 1] ?? ''}
                onChange={(e) =>
                  setEjemplos((xs) => {
                    const c = [...xs];
                    c[n - 1] = e.target.value;
                    return c;
                  })
                }
                className="max-w-xs"
                aria-label={`Ejemplo de ${etiqueta}`}
              />
            </label>
          );
        })}
      </div>

      <p className="text-sm font-medium">3. Así lo va a ver el cliente</p>
      <div className="rounded-md bg-paper-2 p-3">
        <div className="max-w-md rounded-2xl rounded-tl-md bg-sheet px-3 py-2 text-sm whitespace-pre-wrap">
          {vistaPrevia || <span className="text-ink-soft">Tu mensaje…</span>}
        </div>
      </div>
      {texto && problema && <p className="text-2sm text-ambar">{problema}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!tipo || !!problema || titulo.trim().length < 3 || mandando} onClick={mandar}>
          <SendHorizontal /> Mandar a revisión de Meta
        </Button>
        <Button variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// ─── Sección ─────────────────────────────────────────────────────────────────

/** Plantillas de un WhatsApp (`cuenta`: su id; sin cuenta, el principal). */
export function PlantillasWhatsapp({ cuenta = null }: { cuenta?: string | null } = {}) {
  const [e, setE] = useState<EstadoPlantillas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mandando, setMandando] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setE(await plantillasWaApi.estado(cuenta));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [cuenta]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-2sm text-ink-soft">
        No pudimos traer las plantillas. <Button size="sm" variant="ghost" onClick={cargar}>Probar de nuevo</Button>
      </div>
    );
  }
  if (!e) return <Skeleton className="h-40 w-full rounded-xl" />;

  const faltan = e.recomendadas.filter((p) => p.estado === 'no_enviada');
  const todas = [...e.recomendadas, ...e.propias];
  const cuenta_ = (est: string) => todas.filter((p) => p.estado === est).length;
  const resumen = [
    { tono: 'verde' as const, n: cuenta_('aprobada'), texto: (n: number) => plural(n, 'aprobada', 'aprobadas') },
    { tono: 'ambar' as const, n: cuenta_('en_revision'), texto: (n: number) => plural(n, 'en revisión', 'en revisión') },
    { tono: 'rojo' as const, n: todas.filter((p) => ['rechazada', 'deshabilitada'].includes(p.estado)).length, texto: (n: number) => plural(n, 'rechazada', 'rechazadas') },
    { tono: 'gris' as const, n: faltan.length, texto: (n: number) => `${n} sin pedir` },
  ].filter((x) => x.n > 0);
  const solas = e.recomendadas.filter((p) => SALEN_SOLAS.has(p.nombre));
  const aMano = e.recomendadas.filter((p) => !SALEN_SOLAS.has(p.nombre));

  async function mandarFaltan() {
    setMandando(true);
    try {
      const r = await plantillasWaApi.enviar(undefined, cuenta);
      setE(r);
      if (r.errores.length) {
        // CV-92: el motivo que dio WhatsApp, no solo los nombres (si es el mismo para todas, una sola vez)
        const motivos = [...new Set(r.errores.map((x) => x.error).filter(Boolean))];
        const cuales = r.errores.map((x) => x.titulo ?? x.nombre).join(', ');
        toast.error(motivos.length === 1 ? `${motivos[0]} (${cuales})` : `No salieron: ${r.errores.map((x) => `${x.titulo ?? x.nombre}: ${x.error}`).join(' · ')}`, { duration: 12000 });
      }
      else toast.success(`Mandamos ${r.enviadas} a revisión de Meta`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setMandando(false);
    }
  }

  const grupo = (titulo: string, ayuda: string, lista: typeof e.recomendadas) =>
    lista.length > 0 && (
      <div className="flex flex-col">
        <h3 className="text-base font-semibold">{titulo}</h3>
        <p className="text-2sm text-ink-soft">{ayuda}</p>
        <ul className="mt-1 flex flex-col divide-y divide-line-soft">
          {lista.map((p) => (
            <FilaPlantilla key={p.nombre} titulo={p.titulo} paraQue={p.para_que} tipo={tipoDe(p.categoria_meta ?? p.categoria)} sola={SALEN_SOLAS.has(p.nombre)} texto={p.texto} variables={p.variables} estado={p.estado} motivo={p.motivo} />
          ))}
        </ul>
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      {/* Arriba: cómo están y la acción principal */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-plantillas-resumen>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {e.conectado ? resumen.map((x) => <Estado key={x.tono} tono={x.tono}>{x.texto(x.n)}</Estado>) : <span className="text-2sm text-ink-soft">Cuando conectes el WhatsApp, se mandan a aprobar.</span>}
        </p>
        {e.conectado && (
          // En el celular, repartidos a lo ancho (si no entran juntos, cada uno a todo el ancho: nunca uno corto arriba de otro largo)
          <div className="flex flex-wrap gap-2 *:min-w-[9.5rem] *:flex-1 sm:*:flex-none">
            {!pidiendo && (
              <Button variant={faltan.length ? 'outline' : 'primary'} onClick={() => setPidiendo(true)}>
                <Plus /> Pedir una nueva
              </Button>
            )}
            {faltan.length > 0 && (
              <Button disabled={mandando} onClick={mandarFaltan} data-mandar-faltan>
                <SendHorizontal /> {mandando ? 'Mandando…' : 'Pedir las que faltan'}
              </Button>
            )}
          </div>
        )}
      </div>
      <ComoFuncionan />

      {e.conectado && pidiendo && (
        <PedirNueva
          cuenta={cuenta}
          onCancelar={() => setPidiendo(false)}
          alTerminar={(r) => {
            setE(r);
            setPidiendo(false);
          }}
        />
      )}

      {grupo('Salen solas', 'El CRM las manda por vos cuando hace falta.', solas)}
      {grupo('Las mandás vos desde Chats', 'En una charla, con “Elegir plantilla”, cuando pasaron más de 24 horas.', aMano)}

      {e.propias.length > 0 && (
        <div className="flex flex-col">
          <h3 className="text-base font-semibold">Otras de tu cuenta</h3>
          <p className="text-2sm text-ink-soft">Las que pediste vos. Se eligen en Chats, con “Elegir plantilla”.</p>
          <ul className="mt-1 flex flex-col divide-y divide-line-soft">
            {e.propias.map((p) => (
              <FilaPlantilla key={p.nombre} titulo={legible(p.nombre)} tipo={tipoDe(p.categoria_meta)} sola={null} texto={p.texto} estado={p.estado} motivo={p.motivo} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
