import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { ejemploDatosDetectados } from '@/crm/lib/pipo-rubro';
import { Bot, ChevronRight, KeyRound } from '@/components/iconos';
import { BarraDePestanas, Segmentado, usePestana, type Pestana } from '@/components/halyon/pestanas';
import { toast } from 'sonner';
import { ajustesApi, type AjustesBot, type ModoComentarios } from '@/lib/crm-api';
import { PIPO } from '@/components/halyon/pipo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Bloque, Fila } from './piezas';
import { BarraUsoIA, useUsoIA } from '@/crm/components/uso-ia';

// ─── Sección ─────────────────────────────────────────────────────────────────

/** CV-222 (13/10): qué está haciendo solo el agente, en una línea. */
function ResumenAgente({ bot }: { bot: AjustesBot }) {
  const cuentas = bot.bot_por_cuenta.filter((c) => c.conectada);
  const prendidas = bot.ia_prendida ? cuentas.filter((c) => c.prendido).length : 0;
  const comentarios = bot.comentarios_por_cuenta ?? [];
  const conComentarios = bot.ia_prendida ? comentarios.filter((c) => c.conectada && c.modo !== 'apagado').length : 0;
  const partes = [
    !bot.ia_prendida ? 'La IA está apagada: el agente no responde' : !cuentas.length ? 'Todavía no hay canales conectados' : `Mensajes: ${prendidas ? (cuentas.length > 1 ? `responde en ${prendidas} de ${cuentas.length}` : 'responde solo') : 'apagado'}`,
    ...(bot.ia_prendida && comentarios.length ? [`Comentarios: ${conComentarios ? (comentarios.length > 1 ? `en ${conComentarios} de ${comentarios.length}` : 'prendido') : 'apagado'}`] : []),
  ];
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-paper-2 px-4 py-3 text-2sm" data-resumen-agente>
      <Bot className="size-4 shrink-0 text-ink-soft" />
      {partes.map((p, i) => (
        <span key={p} className="flex items-center gap-2">
          {i > 0 && <span className="text-ink-faint">·</span>}
          {p}
        </span>
      ))}
    </p>
  );
}

/** Tanda 16: las tres opciones de "Respuestas a comentarios" de cada cuenta. */
const MODOS_COMENTARIOS: { id: ModoComentarios; nombre: string; aviso: (cuenta: string) => string }[] = [
  { id: 'apagado', nombre: 'Apagado', aviso: (n) => `Respuestas a comentarios apagadas en ${n}` },
  { id: 'propone', nombre: `${PIPO} propone`, aviso: (n) => `En ${n}, ${PIPO} propone y vos publicás` },
  { id: 'solo', nombre: 'Responde solo', aviso: (n) => `En ${n}, el agente responde los comentarios solo` },
];

/** Qué hace cada opción, dicho en simple (debajo del nombre de la cuenta). */
export function ayudaComentarios(modo: ModoComentarios): string {
  if (modo === 'propone') return `${PIPO} arma la respuesta y la ves en Chats → Comentarios: la publicás, la editás o la descartás.`;
  if (modo === 'solo') return 'El agente publica la respuesta debajo del comentario. Quejas, insultos, spam y lo privado quedan para vos.';
  return 'Los comentarios quedan para el equipo, como siempre.';
}

/**
 * Configuración → Automatizaciones (FB-G5): solo prender y apagar (P4, Bloque
 * 16): la IA, el agente en cada número, pasar a una persona, guardar lo
 * confiable y los límites. Cómo responde el agente, el saludo, las correcciones
 * y las pruebas están en Configuración → Laboratorio de Pipo.
 */
// CV-65: en pestañas. Primero el agente (lo que más se toca); la llave general de la IA, aparte
type PestanaAuto = 'agente' | 'ia';
const PESTANAS_AUTO: Pestana<PestanaAuto>[] = [
  { id: 'agente', nombre: 'Agente', icono: Bot },
  { id: 'ia', nombre: 'IA de la empresa', icono: KeyRound },
];

export function Automatizaciones() {
  const [pestana, irA] = usePestana(PESTANAS_AUTO);
  const { workspace } = useWorkspace();
  const [bot, setBot] = useState<AjustesBot | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Maxi (06/10): la barra va sin dólares, también para dueños y administradores
  const uso = useUsoIA(!!bot?.ia_prendida);

  const cargar = useCallback(async () => {
    try {
      setBot(await ajustesApi.bot());
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function guardar(
    c: Parameters<typeof ajustesApi.guardarBot>[0],
    aviso: string,
  ) {
    setGuardando(true);
    try {
      const b = await ajustesApi.guardarBot(c);
      setBot(b);
      if (c.ia_prendida !== undefined) invalidateWorkspaceCache();
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!bot) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-2sm text-ink-soft">
        Lo que la IA hace sola: el <strong className="font-medium text-ink">agente</strong> les contesta a tus clientes y <strong className="font-medium text-ink">{PIPO}</strong> te ayuda a vos adentro del CRM. Prendé o apagá cada cosa.
      </p>

      <BarraDePestanas pestanas={PESTANAS_AUTO} actual={pestana} onCambio={irA} etiqueta="Automatizaciones" />

      {pestana === 'ia' && (
      <Bloque
        titulo="IA de la empresa"
        ayuda={`Es la llave general: si la apagás, no responden ni el agente ni ${PIPO}. Se cobra según el uso.`}
      >
        <Fila
          titulo="IA prendida"
          ayuda={`Este mes: ${bot.consumo_mes.pedidos} usos${bot.consumo_mes.pedidos_bot ? ` (${bot.consumo_mes.pedidos_bot} del agente)` : ''}.`}
        >
          <Switch
            checked={bot.ia_prendida}
            disabled={guardando}
            onCheckedChange={(v) =>
              guardar({ ia_prendida: v }, v ? 'IA prendida' : 'IA apagada')
            }
            aria-label="IA prendida"
          />
        </Fila>
        {/* IA1 (Bloque 18 B): cuánto se usó del cupo del mes y qué pasa al llegar al tope */}
        {uso && bot.ia_prendida && <BarraUsoIA uso={uso} gestion={false} className="border-t border-line-soft pt-3" />}
        <Fila
          titulo="Guardar solo lo confiable de las charlas"
          ayuda={`Mientras el equipo charla, ${PIPO} encuentra datos nuevos (${ejemploDatosDetectados({ plantillas: workspace?.plantillas })}) y propone guardarlos. Con esto prendido, lo que el cliente dijo textual se guarda solo y queda marcado como hecho por ${PIPO}; lo dudoso sigue pidiendo confirmación.`}
        >
          <Switch
            checked={bot.opciones.autoguardar_confiable}
            disabled={guardando || !bot.ia_prendida}
            onCheckedChange={(v) => guardar({ autoguardar_confiable: v }, v ? 'Lo confiable se guarda solo' : 'Todo pide confirmación')}
            aria-label="Guardar solo lo confiable de las charlas"
            data-autoguardar
          />
        </Fila>
      </Bloque>

      )}

      {pestana === 'agente' && (
        <>
          {/* CV-222 (13/10): de un vistazo, qué está haciendo solo */}
          <ResumenAgente bot={bot} />

          <Bloque
            titulo="Contesta los mensajes"
            ayuda={`En WhatsApp, Instagram y Facebook, con lo que le enseñaste${bot.opciones.sin_precios ? ' (sin dar precios)' : ''}. Si alguien pide una persona, te avisa.`}
          >
            {/* A24: sin WhatsApp no se ofrecen ajustes que no se pueden usar */}
            {bot.bot_por_cuenta.length === 0 ? (
              <p className="text-2sm text-ink-soft" data-sin-whatsapp>
                <Link to="/crm/ajustes?seccion=canales" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
                  Conectá tu WhatsApp o tu Instagram
                </Link>{' '}
                para usar el agente.
              </p>
            ) : (
              bot.bot_por_cuenta.map((c) => (
                <Fila
                  key={c.id}
                  titulo={c.nombre}
                  ayuda={
                    !c.conectada ? (
                      'No está conectada: revisala en Canales.'
                    ) : !bot.ia_prendida ? (
                      'Primero prendé la IA (pestaña IA de la empresa).'
                    ) : (
                      <>
                        {c.prendido ? 'Responde solo' : 'Apagado: las charlas quedan para el equipo'}
                        {c.detalle ? ` · ${c.detalle}` : ''}
                        {/* Bloque 16 bis: con varios números, cada uno se configura aparte en el Laboratorio */}
                        {bot.bot_por_cuenta.length > 1 && (
                          <>
                            {' · '}
                            <Link to={`/crm/ajustes?seccion=laboratorio&pestana=instrucciones&numero=${c.id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-2" data-configurar-numero={c.id}>
                              Cómo responde
                            </Link>
                          </>
                        )}
                      </>
                    )
                  }
                >
                  <Switch
                    checked={c.prendido}
                    disabled={guardando || !c.conectada || !bot.ia_prendida}
                    onCheckedChange={(v) => guardar({ bot_cuentas: { [c.id]: v } }, v ? `El agente ya responde en ${c.nombre}` : `Agente apagado en ${c.nombre}: las charlas quedan para el equipo`)}
                    aria-label={`El agente responde en ${c.nombre}`}
                  />
                </Fila>
              ))
            )}
          </Bloque>

          {/* Tanda 16: el agente en los comentarios, por cuenta de Instagram y Facebook */}
          {(bot.comentarios_por_cuenta?.length ?? 0) > 0 && (
            <Bloque titulo="Contesta los comentarios" ayuda="En tus publicaciones de Instagram y Facebook, corto y en público. Las quejas, los insultos y lo privado quedan para vos.">
              {bot.comentarios_por_cuenta!.map((c) => (
                <div key={c.id} className="flex flex-col gap-2.5 border-t border-line-soft pt-4 first:border-0 first:pt-0" data-comentarios-cuenta={c.id}>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{c.nombre}</p>
                    <p className="text-2sm text-ink-soft">{!c.conectada ? 'No está conectada: revisala en Canales.' : !bot.ia_prendida && c.modo !== 'apagado' ? 'Primero prendé la IA.' : ayudaComentarios(c.modo)}</p>
                  </div>
                  <Segmentado
                    ancho
                    // CV-183: en el celular las tres opciones ocupan el ancho y entran sin deslizar
                    className="max-sm:[&>button]:px-2"
                    etiqueta={`Respuestas a comentarios en ${c.nombre}`}
                    opciones={MODOS_COMENTARIOS.map((m) => ({ id: m.id, nombre: m.nombre, datos: { 'data-comentarios-modo': m.id } }))}
                    actual={c.modo}
                    onCambio={(modo) => {
                      if (guardando || modo === c.modo) return;
                      if (modo !== 'apagado' && !c.conectada) return toast.error(`${c.nombre} no está conectada: conectala en Canales.`);
                      guardar({ comentarios_cuentas: { [c.id]: modo } }, MODOS_COMENTARIOS.find((m) => m.id === modo)!.aviso(c.nombre));
                    }}
                  />
                </div>
              ))}
              <p className="text-2sm text-ink-soft">
                Qué dice, si escribe por privado y las palabras gatillo ("comentá INFO"):{' '}
                <Link to="/crm/ajustes?seccion=laboratorio&pestana=instrucciones" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
                  Laboratorio → En los comentarios
                </Link>
                .
              </p>
            </Bloque>
          )}

          {/* CV-222: antes iba en una Fila y en la compu quedaba en una columna angosta (una palabra por renglón) */}
          {bot.bot_por_cuenta.length > 0 && (
            <Bloque titulo="Si la charla se alarga" ayuda="Para que no quede contestando sin parar: se frena y te avisa para que siga una persona.">
              <p className="flex flex-wrap items-center gap-2 text-sm" data-limite-agente>
                Si contesta más de
                <Input
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={bot.limite.mensajes}
                  onBlur={(e) => Number(e.target.value) !== bot.limite.mensajes && guardar({ limite_mensajes: Number(e.target.value) }, 'Límite guardado')}
                  className="w-16"
                  aria-label="Cantidad de respuestas"
                />
                veces en
                <Input
                  type="number"
                  min={5}
                  max={1440}
                  defaultValue={bot.limite.ventana_min}
                  onBlur={(e) => Number(e.target.value) !== bot.limite.ventana_min && guardar({ limite_ventana_min: Number(e.target.value) }, 'Límite guardado')}
                  className="w-20"
                  aria-label="Minutos"
                />
                minutos, se frena y te avisa.
              </p>
            </Bloque>
          )}

          {/* P4 (Bloque 16): lo de afinar el agente vive en el Laboratorio de Pipo */}
          <Bloque titulo={`Cómo responde: Laboratorio de ${PIPO}`} ayuda="Qué sabe, cómo habla, el saludo, los comentarios y probarlo como si fueras un cliente.">
            <Button asChild variant="outline" className="self-start" data-ir-laboratorio>
              <Link to="/crm/ajustes?seccion=laboratorio&pestana=instrucciones">
                Ir al Laboratorio de {PIPO} <ChevronRight />
              </Link>
            </Button>
          </Bloque>
        </>
      )}

      <p className="text-2sm text-ink-soft">
        Las plantillas de WhatsApp (para escribir primero o después de 24 horas) están en{' '}
        <Link to="/crm/ajustes?seccion=canales" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
          Canales → WhatsApp
        </Link>
        .
      </p>
    </div>
  );
}
