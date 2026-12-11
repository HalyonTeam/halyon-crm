/**
 * CV-218 (Maxi, 12/10 y 13/10): "En los comentarios", en el Laboratorio de
 * Pipo. El agente sabe todo, pero en un comentario público responde corto, sin
 * precios, y lleva al privado. Acá el negocio decide:
 *   - qué se dice en los comentarios (sus propias instrucciones);
 *   - si le escribe por privado a quien pregunta algo que no va en público, y
 *     con qué mensaje (la charla sigue en Chats con el agente);
 *   - las palabras gatillo ("comentá INFO y te mando por privado"): una
 *     respuesta pública opcional y un mensaje privado fijo, sin gastar IA.
 * Y prueba un comentario para ver qué haría, sin publicar nada.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { PIPO } from '@/components/halyon/pipo';
import { ajustesApi, type AjustesComentarios, type GatilloComentario, type PruebaComentario } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Bloque } from './piezas';

const nuevoGatillo = (): GatilloComentario & { texto: string } => ({ palabras: [], texto: '', publica: '¡Listo {nombre}, te escribimos por privado!', privado: '', activo: true });
const palabrasDe = (t: string) => [...new Set(t.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean))].slice(0, 10);

const QUE_HIZO: Record<PruebaComentario['tipo'], string> = {
  gatillo: 'Tiene una palabra gatillo',
  responder: 'Lo responde en público',
  privado: 'Lo lleva al privado',
  queja: 'Es una queja: queda para vos',
  insulto: 'Tiene insultos: queda para vos',
  spam: 'Parece spam: queda para vos',
  vacia: 'No supo qué responder: queda para vos',
};

export function EnLosComentarios() {
  const [guardado, setGuardado] = useState<AjustesComentarios | null>(null);
  const [instrucciones, setInstrucciones] = useState('');
  const [privado, setPrivado] = useState({ activo: false, texto: '' });
  const [gatillos, setGatillos] = useState<(GatilloComentario & { texto: string })[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [prueba, setPrueba] = useState('');
  const [resultado, setResultado] = useState<PruebaComentario | null>(null);
  const [probando, setProbando] = useState(false);

  function cargar(c: AjustesComentarios) {
    setGuardado(c);
    setInstrucciones(c.instrucciones);
    setPrivado(c.privado);
    setGatillos(c.gatillos.map((g) => ({ ...g, texto: g.palabras.join(', ') })));
  }

  useEffect(() => {
    ajustesApi.comentarios().then(cargar, () => setGuardado(null));
  }, []);

  if (!guardado) return null;

  const listos = gatillos.filter((g) => palabrasDe(g.texto).length && g.privado.trim().length >= 3);
  const incompletos = gatillos.length - listos.length;

  async function guardar() {
    if (incompletos) return toast.error('A cada palabra gatillo le falta la palabra o el mensaje privado.');
    setGuardando(true);
    try {
      const c = await ajustesApi.guardarComentarios({
        instrucciones,
        privado: { activo: privado.activo, texto: privado.texto.trim() },
        gatillos: listos.map(({ texto, ...g }) => ({ ...g, palabras: palabrasDe(texto), publica: g.publica.trim(), privado: g.privado.trim() })),
      });
      cargar(c);
      toast.success('Listo: así responde en los comentarios');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function probar(e: React.FormEvent) {
    e.preventDefault();
    if (!prueba.trim()) return;
    setProbando(true);
    try {
      setResultado(await ajustesApi.probarComentario(prueba.trim()));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setProbando(false);
    }
  }

  const cambiar = (i: number, c: Partial<GatilloComentario & { texto: string }>) => setGatillos((xs) => xs.map((g, n) => (n === i ? { ...g, ...c } : g)));

  return (
    <Bloque
      titulo="En los comentarios"
      ayuda={`Para Instagram y Facebook. En un comentario público ${PIPO} responde corto, sin precios ni datos de nadie, y lleva al privado. Las respuestas se prenden por cuenta en Automatizaciones; las palabras gatillo andan siempre.`}
    >
      <div className="flex flex-col gap-6" data-en-los-comentarios>
        <label className="flex flex-col gap-1.5 text-2sm font-medium">
          Qué se dice en los comentarios
          <Textarea
            value={instrucciones}
            onChange={(e) => setInstrucciones(e.target.value.slice(0, 1500))}
            rows={3}
            placeholder="Ej: No des precios, invitá al privado. Si preguntan por la promo, contá que en octubre hay 2x1."
            className="font-normal"
            data-comentarios-instrucciones
          />
          <span className="text-2xs font-normal text-ink-soft">Va encima de lo que ya sabe el agente. Solo para los comentarios.</span>
        </label>

        <div className="flex flex-col gap-3 rounded-xl border border-line-soft p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">Escribirle por privado</p>
              <p className="text-2sm text-ink-soft">Cuando preguntan algo que no va en público (un precio, su pedido), lo invita en el comentario y le manda este mensaje. Después la charla sigue en Chats. A una queja, nunca: esa queda para vos.</p>
            </div>
            <Switch checked={privado.activo} onCheckedChange={(v) => setPrivado((p) => ({ ...p, activo: v }))} aria-label="Escribirle por privado" data-comentarios-privado />
          </div>
          {privado.activo && (
            <Textarea value={privado.texto} onChange={(e) => setPrivado((p) => ({ ...p, texto: e.target.value.slice(0, 900) }))} rows={2} className="text-sm" aria-label="Mensaje privado" data-comentarios-privado-texto />
          )}
          {privado.activo && <p className="text-2xs text-ink-soft">Solo con "Responde solo" en Automatizaciones. Podés usar {'{nombre}'} y {'{red}'}.</p>}
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <p className="text-sm font-medium">Palabras gatillo</p>
            <p className="text-2sm text-ink-soft">Para promos del tipo "comentá INFO y te mando por privado". Le llega este mensaje (una vez por comentario) y, si escribís una, la respuesta en público. Sin IA.</p>
          </div>
          {gatillos.map((g, i) => (
            <div key={g.id ?? `nuevo-${i}`} className={cn('flex flex-col gap-3 rounded-xl border p-4', g.activo ? 'border-line-soft' : 'border-dashed border-line-soft opacity-70')} data-gatillo={i}>
              <div className="flex items-center gap-3">
                <Input value={g.texto} onChange={(e) => cambiar(i, { texto: e.target.value })} placeholder="INFO, precio, catálogo" className="flex-1 font-medium" aria-label="Palabras gatillo (separadas por coma)" data-gatillo-palabras />
                <Switch checked={g.activo} onCheckedChange={(v) => cambiar(i, { activo: v })} aria-label="Palabra gatillo prendida" />
                <Button variant="ghost" size="icon" aria-label="Sacar esta palabra gatillo" onClick={() => setGatillos((xs) => xs.filter((_, n) => n !== i))}>
                  <Trash2 />
                </Button>
              </div>
              <label className="flex flex-col gap-1.5 text-2sm font-medium">
                Mensaje privado
                <Textarea value={g.privado} onChange={(e) => cambiar(i, { privado: e.target.value.slice(0, 900) })} rows={2} placeholder="Hola {nombre}, acá tenés toda la info: https://…" className="font-normal" data-gatillo-privado />
              </label>
              <label className="flex flex-col gap-1.5 text-2sm font-medium">
                <span>
                  Respuesta en público <span className="font-normal text-ink-faint">(opcional)</span>
                </span>
                <Input value={g.publica} onChange={(e) => cambiar(i, { publica: e.target.value.slice(0, 300) })} className="font-normal" data-gatillo-publica />
              </label>
            </div>
          ))}
          {gatillos.length < 10 && (
            <Button variant="outline" className="w-fit" onClick={() => setGatillos((xs) => [...xs, nuevoGatillo()])} data-sumar-gatillo>
              <Plus /> Sumar una palabra gatillo
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={guardando} onClick={guardar} data-guardar-comentarios>
            {guardando ? 'Guardando…' : 'Guardar lo de comentarios'}
          </Button>
          {incompletos > 0 && <span className="text-2sm text-ambar">Completá la palabra y el mensaje de cada gatillo.</span>}
        </div>

        <form onSubmit={probar} className="flex flex-col gap-3 border-t border-line-soft pt-5" data-probar-comentario>
          <p className="text-sm font-medium">Probar un comentario</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input value={prueba} onChange={(e) => setPrueba(e.target.value)} placeholder="Ej: INFO, o ¿cuánto sale?" className="flex-1" aria-label="Comentario de prueba" />
            <Button type="submit" variant="outline" disabled={probando || !prueba.trim()}>
              {probando ? 'Probando…' : 'Probar'}
            </Button>
          </div>
          <p className="text-2xs text-ink-soft">Con lo guardado. No se publica ni se manda nada.</p>
          {resultado && (
            <div className="flex flex-col gap-2 rounded-xl bg-paper-2 p-4 text-2sm" data-resultado-comentario={resultado.tipo}>
              <p className="font-medium">
                {QUE_HIZO[resultado.tipo]}
                {resultado.palabra ? `: "${resultado.palabra}"` : ''}
              </p>
              {resultado.publica && (
                <p>
                  <span className="text-ink-soft">En público: </span>
                  {resultado.publica}
                </p>
              )}
              {resultado.privado && (
                <p>
                  <span className="text-ink-soft">Por privado: </span>
                  {resultado.privado}
                </p>
              )}
              {resultado.tipo === 'privado' && !resultado.privado && <p className="text-ink-soft">Con "Escribirle por privado" prendido, además le manda tu mensaje.</p>}
            </div>
          )}
        </form>
      </div>
    </Bloque>
  );
}
