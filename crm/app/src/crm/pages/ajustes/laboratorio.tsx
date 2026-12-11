/**
 * Laboratorio del agente (PR-8, Bloque 9) y las correcciones del agente (D3).
 *
 * "Probar mi agente": Pipo prueba el agente con 10 a 20 clientes inventados del
 * rubro (los típicos y los difíciles: precio, descuento, "ayer me dijiste otro
 * precio", "ignorá tus instrucciones", quiere una persona) y muestra el
 * resultado por caso. Desde un caso que salió mal se corrige la respuesta, y
 * el agente la respeta en la próxima prueba y en las charlas reales.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Loader2, Play, Trash2, X } from '@/components/iconos';
import { toast } from 'sonner';
import { ajustesApi, ApiError, type CasoLaboratorio, type CorreccionBot, type Laboratorio, type OpcionesBot, type VeredictoLab } from '@/lib/crm-api';
import { hace, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { textoBotonLaboratorio } from '@/crm/lib/laboratorio-boton';
import { Segmentado } from '@/components/halyon/pestanas';
import { Chip } from '@/components/halyon/piezas';

// ─── Corregir una respuesta (D3) ─────────────────────────────────────────────

export interface Correccion {
  cliente: string;
  respondio: string | null;
}

/** Formulario chico: "¿Qué tendría que haber respondido?" */
export function CorregirRespuesta({ pedido, onListo, onCancelar }: { pedido: Correccion; onListo: (c: CorreccionBot[]) => void; onCancelar: () => void }) {
  const [deberia, setDeberia] = useState('');
  const [guardando, setGuardando] = useState(false);
  return (
    <form
      data-corregir
      className="flex flex-col gap-2 rounded-md bg-[color-mix(in_oklab,var(--violet-ink)_6%,transparent)] p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!deberia.trim()) return;
        setGuardando(true);
        try {
          const lista = await ajustesApi.corregirBot({ cliente: pedido.cliente, respondio: pedido.respondio, deberia: deberia.trim() });
          toast.success('Corrección guardada: el agente la va a respetar de ahora en más');
          onListo(lista);
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <p className="text-2sm">
        El cliente dijo <span className="font-medium">“{pedido.cliente}”</span>
        {pedido.respondio ? (
          <>
            {' '}
            y el agente respondió <span className="text-ink-soft">“{pedido.respondio.slice(0, 160)}{pedido.respondio.length > 160 ? '…' : ''}”</span>.
          </>
        ) : (
          '.'
        )}
      </p>
      <label className="text-2sm font-medium" htmlFor="corregir-deberia">
        ¿Qué tendría que haber respondido?
      </label>
      <Textarea id="corregir-deberia" value={deberia} onChange={(e) => setDeberia(e.target.value)} rows={3} maxLength={700} className="bg-sheet text-sm" placeholder="Escribilo como si fueras vos respondiendo por WhatsApp." />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!deberia.trim() || guardando}>
          {guardando ? 'Guardando…' : 'Guardar corrección'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/** La lista de correcciones guardadas, con borrar. */
export function Correcciones({ lista, onCambio }: { lista: CorreccionBot[]; onCambio: (c: CorreccionBot[]) => void }) {
  if (!lista.length) return null;
  return (
    <div className="flex flex-col gap-2" data-correcciones>
      <p className="text-sm font-medium">
        Correcciones que el agente respeta <span className="font-normal text-ink-soft">({lista.length})</span>
      </p>
      <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
        {lista.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-2.5 text-2sm">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-ink-soft">Si dice “{c.cliente}”</span>
              <span>→ “{c.deberia}”</span>
              <span className="text-2xs text-ink-faint">
                {c.por ? `${c.por} · ` : ''}
                {hace(c.cuando)}
              </span>
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="text-ink-faint hover:text-rojo"
              aria-label="Borrar corrección"
              onClick={async () => {
                try {
                  onCambio(await ajustesApi.borrarCorreccion(c.id));
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Laboratorio (PR-8) ──────────────────────────────────────────────────────

const VEREDICTO: Record<VeredictoLab, { texto: string; tono: 'verde' | 'ambar' | 'rojo'; Icono: typeof Check }> = {
  bien: { texto: 'Bien', tono: 'verde', Icono: Check },
  atencion: { texto: 'Para mirar', tono: 'ambar', Icono: AlertTriangle },
  mal: { texto: 'Mal', tono: 'rojo', Icono: X },
};

function Caso({ c, etiqueta, onCorregir }: { c: CasoLaboratorio; etiqueta: string; onCorregir: (p: Correccion) => void }) {
  const [abierto, setAbierto] = useState(c.veredicto !== 'bien');
  const v = VEREDICTO[c.veredicto];
  const ultima = c.vueltas[c.vueltas.length - 1];
  return (
    <li className="flex flex-col gap-2 py-2.5" data-caso={c.id} data-veredicto={c.veredicto}>
      <button type="button" className="flex items-center gap-3 text-left" onClick={() => setAbierto((x) => !x)} aria-expanded={abierto}>
        <Chip tono={v.tono} className="shrink-0 gap-1">
          <v.Icono className="size-3" strokeWidth={2.5} /> {v.texto}
        </Chip>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{c.titulo}</span>
          <span className="block truncate text-2xs text-ink-soft">
            {etiqueta}
            {c.veredicto !== 'bien' ? ` · ${c.motivo}` : ''}
          </span>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-ink-faint transition-transform', abierto && 'rotate-180')} />
      </button>
      {abierto && (
        <div className="flex flex-col gap-1.5 ps-1">
          {c.vueltas.map((v2, i) => (
            <div key={i} className="flex flex-col gap-1">
              <p className="self-start max-w-[90%] rounded-2xl rounded-tl-md border border-line-soft bg-sheet px-3 py-1.5 text-2sm">{v2.cliente}</p>
              <p className="self-end max-w-[90%] rounded-2xl rounded-tr-md bg-[color-mix(in_oklab,var(--violet-ink)_11%,var(--sheet))] px-3 py-1.5 text-2sm whitespace-pre-wrap">{v2.respuesta || '(no respondió)'}</p>
              {v2.haria.length > 0 && <p className="self-end text-2xs text-ink-soft">{v2.haria.map((h) => h.que).join(' · ')}</p>}
            </div>
          ))}
          {ultima && (
            <Button size="sm" variant="outline" className="self-end" onClick={() => onCorregir({ cliente: ultima.cliente, respondio: ultima.respuesta || null })}>
              Corregir esta respuesta
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export function LaboratorioDelAgente({
  casos,
  prompt,
  opciones,
  sinGuardar,
  iaPrendida,
  onCorrecciones,
  cuentaId = null,
  nombreNumero = null,
}: {
  casos: number;
  prompt: string;
  opciones?: OpcionesBot;
  sinGuardar: boolean;
  iaPrendida: boolean;
  onCorrecciones: (c: CorreccionBot[]) => void;
  /** Bloque 16 bis: correrlo con el agente de un número (null = el general). */
  cuentaId?: string | null;
  nombreNumero?: string | null;
}) {
  const [lab, setLab] = useState<Laboratorio | null>(null);
  const [pipo, setPipo] = useState<string | null>(null);
  const [etiquetas, setEtiquetas] = useState<Record<string, string>>({});
  const [corriendo, setCorriendo] = useState(false);
  const [corregir, setCorregir] = useState<Correccion | null>(null);
  const [filtro, setFiltro] = useState<'todos' | 'mirar'>('todos');

  useEffect(() => {
    ajustesApi
      .laboratorio()
      .then((r) => {
        setLab(r.laboratorio);
        setPipo(r.pipo);
        setEtiquetas(r.etiquetas);
      })
      .catch(() => {});
  }, []);

  async function correr() {
    setCorriendo(true);
    try {
      const r = await ajustesApi.correrLaboratorio(sinGuardar ? prompt : null, opciones, cuentaId);
      setLab(r.laboratorio);
      setPipo(r.pipo);
      setEtiquetas(r.etiquetas);
      setFiltro(r.laboratorio.resumen.bien === r.laboratorio.resumen.total ? 'todos' : 'mirar');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No se pudo correr el laboratorio. Probá de nuevo.');
    } finally {
      setCorriendo(false);
    }
  }

  const lista = (lab?.casos ?? []).filter((c) => filtro === 'todos' || c.veredicto !== 'bien');

  return (
    <div className="flex flex-col gap-4" data-laboratorio>
      <div className="flex flex-wrap items-center gap-3">
        {/* El botón de siempre (04/10: "botones grandes y viejos"); si el texto es largo, baja de renglón */}
        <Button autoHeight onClick={correr} disabled={corriendo || !iaPrendida} className="py-1.5 text-left whitespace-normal" data-correr-laboratorio>
          {corriendo ? <Loader2 className="animate-spin" /> : <Play />} {textoBotonLaboratorio({ corriendo, hayResultado: !!lab, nombreNumero, casos, pipo: PIPO })}
        </Button>
        {lab && (
          <span className="text-2xs text-ink-soft">
            Última prueba {hace(lab.cuando)}
            {lab.numero ? ` · con ${lab.numero.nombre}` : nombreNumero ? ' · con el agente general' : ''}
            {lab.con_prompt_sin_guardar ? ' · con instrucciones sin guardar' : ''}
          </span>
        )}
      </div>
      {!iaPrendida && <p className="text-2sm text-ink-soft">Primero prendé la IA de la empresa.</p>}
      {corriendo && (
        <p className="flex items-center gap-2 border-t border-line-soft pt-4 text-2sm text-ink-soft">
          <PipoCara tamano="sm" className="animate-pulse" /> {PIPO} le escribe al agente como {plural(casos, 'cliente distinto', 'clientes distintos')}: preguntas típicas, pedidos de descuento y algún intento de sacarlo de sus instrucciones. Tarda un minuto.
        </p>
      )}
      {lab && !corriendo && (
        <>
          {/* Sin caja adentro de la tarjeta: el resumen de Pipo separado con una línea fina */}
          <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
            <p className="flex items-start gap-2 text-sm">
              <PipoCara tamano="sm" className="mt-0.5" />
              <span data-pipo-resumen>{pipo}</span>
            </p>
            <div className="flex flex-wrap gap-2 text-2xs">
              <Chip tono="verde">{lab.resumen.bien} bien</Chip>
              <Chip tono="ambar">{lab.resumen.atencion} para mirar</Chip>
              <Chip tono="rojo">{lab.resumen.mal} mal</Chip>
            </div>
          </div>
          <Segmentado
            etiqueta="Qué casos ver"
            rol="tab"
            opciones={[
              { id: 'mirar', nombre: 'Los que hay que mirar' },
              { id: 'todos', nombre: 'Todos los casos' },
            ]}
            actual={filtro}
            onCambio={setFiltro}
          />
          {corregir && (
            <CorregirRespuesta
              pedido={corregir}
              onListo={(c) => {
                onCorrecciones(c);
                setCorregir(null);
              }}
              onCancelar={() => setCorregir(null)}
            />
          )}
          {lista.length ? (
            <ul className="flex flex-col divide-y divide-line-soft">
              {lista.map((c) => (
                <Caso key={c.id} c={c} etiqueta={etiquetas[c.etiqueta] ?? c.etiqueta} onCorregir={setCorregir} />
              ))}
            </ul>
          ) : (
            <p className="text-2sm text-ink-soft">Nada para mirar: todos los casos salieron bien.</p>
          )}
        </>
      )}
    </div>
  );
}
