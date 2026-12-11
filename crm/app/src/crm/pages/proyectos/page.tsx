import { useCallback, useEffect, useMemo, useState } from 'react';
import { resumenCartera } from './cartera';
import { Eleccion } from '@/components/halyon/eleccion';
import { ElegirFecha } from '@/components/halyon/fecha';
import { BotonConfigurar } from '@/crm/pages/configurar-seccion';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { etapaProyecto, etapasProyectoDe } from '@/crm/lib/proyectos';
import { esInmobiliaria, mayuscula, useTextos } from '@/crm/lib/rubro';
import { INMOBILIARIA_OPERACIONES } from '@/crm/lib/rubro-helpers';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import { FolderKanban, Plus, Trophy } from '@/components/iconos';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { preguntar } from '@/lib/preguntar';
import { usarProyectos } from '@/crm/pages/ajustes/secciones-ventas';
import { toast } from 'sonner';
import { leadsApi, projectsApi, type ApiLead, type ApiProject } from '@/lib/crm-api';
import { monto, plural } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Agregar, Campo, CLASE_CAMPO, TituloGrande, VentanaCrear } from '@/components/halyon/ventana-crear';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { PropiedadesLista } from './propiedades';
import { ProyectosLista } from './lista';
import { FichaProyecto } from './ficha';
import { tituloDePagina } from '@/lib/marca';

const DIAS_TERMINADOS = 60;
// ─── Nuevo ───────────────────────────────────────────────────────────────────

function Nuevo({
  open,
  onOpenChange,
  onCreado,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreado: (p: ApiProject) => void;
}) {
  const { workspace } = useWorkspace();
  const inmo = esInmobiliaria(workspace);
  const t = useTextos();
  const [ganadas, setGanadas] = useState<ApiLead[] | null>(null);
  const [leadId, setLeadId] = useState('');
  const [nombre, setNombre] = useState('');
  const [entrega, setEntrega] = useState('');
  const [operacion, setOperacion] = useState('venta');
  const [direccion, setDireccion] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [desdeVenta, setDesdeVenta] = useState(false);
  const [error, setError] = useState('');
  const [errorVentas, setErrorVentas] = useState(false);
  const ventaElegida = ganadas?.find((l) => l.id === leadId);
  const cierre = workspace?.embudo?.etapas as
    | { id: string; tipo: string }[]
    | undefined;
  const idsGanada = (cierre ?? [])
    .filter((e) => e.tipo === 'ganada')
    .map((e) => e.id);

  useEffect(() => {
    if (!open) return;
    setLeadId(''); setDesdeVenta(false); setError(''); setGanadas(null); setErrorVentas(false);
    setNombre('');
    setEntrega('');
    setOperacion('venta');
    setDireccion('');
    leadsApi
      .list({ estado: 'cerradas' })
      .then((l) =>
        setGanadas(
          l.filter((x) =>
            ['ganado', 'cliente', ...idsGanada].includes(x.stage),
          ),
        ),
      )
      .catch(() => { setGanadas([]); setErrorVentas(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function crear() {
    if (guardando || !nombre.trim()) return;
    setError('');
    if (desdeVenta && !leadId) { setError(inmo ? `Elegí la ${t.oportunidad} de origen.` : `Elegí la venta de la que sale el ${t.proyecto}.`); return; }
    setGuardando(true);
    try {
      const p = await projectsApi.create({
        name: nombre.trim(),
        lead_id: leadId || null,
        delivery_date: inmo ? null : entrega || null,
        ...(inmo
          ? {
              rubro_data: {
                operacion: operacion as 'venta',
                ...(direccion.trim() ? { direccion: direccion.trim() } : {}),
              },
            }
          : {}),
      });
      toast.success(inmo ? 'Propiedad cargada' : `${mayuscula(t.proyecto)} creado`);
      onCreado(p);
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  // CV-156: el mismo estilo que "Nuevo contacto" (ventana-crear.tsx). "Viene de una venta" se agrega abajo
  return (
    <VentanaCrear
      open={open}
      onOpenChange={onOpenChange}
      icono={FolderKanban}
      titulo={inmo ? 'Propiedad nueva' : `${mayuscula(t.proyecto)} nuevo`}
      descripcion={inmo ? 'Cargá lo básico. El resto (precio, ambientes, fotos y portales) lo completás en su ficha.' : 'Si viene de una venta, traé su cliente y precio.'}
      onGuardar={crear}
      guardando={guardando}
      textoBoton={inmo ? 'Cargar propiedad' : `Crear ${t.proyecto}`}
      deshabilitado={!nombre.trim() || (desdeVenta && !leadId)}
      error={error}
      data-nuevo-proyecto
    >
      <TituloGrande
        id="proyecto-nombre"
        etiqueta={inmo ? 'Nombre de la propiedad' : `Nombre del ${t.proyecto}`}
        icono={FolderKanban}
        valor={nombre}
        onCambio={setNombre}
        placeholder={inmo ? 'Nombre de la propiedad' : `Nombre del ${t.proyecto}`}
        maxLength={200}
        ayuda={inmo ? 'Ej: Depto 3 ambientes en Centro. Precio, fotos y portales, en su ficha.' : t.proyecto === 'pedido' || t.proyecto === 'encargo' ? 'Ej: 2 cajas de alfajores para el sábado. Lo demás se completa en su ficha.' : 'Ej: Diseño de la tienda online. Lo demás se completa en su ficha.'}
      />
      {inmo ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo label="Operación">
            <Eleccion valor={operacion} etiqueta="Operación" opciones={INMOBILIARIA_OPERACIONES.map((o) => ({ valor: o.value, nombre: o.label }))} onCambio={(v) => v && setOperacion(v)} />
          </Campo>
          <Campo id="proyecto-direccion" label="Dirección" opcional>
            <input id="proyecto-direccion" value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Ej: San Martín 450" autoComplete="off" className={CLASE_CAMPO} />
          </Campo>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo label="Fecha de entrega" opcional>
            <ElegirFecha value={entrega} onChange={setEntrega} borrable placeholder="Sin fecha" />
          </Campo>
        </div>
      )}
      {desdeVenta && (
        <Campo
          label={inmo ? `${mayuscula(t.oportunidad)} de origen` : 'Venta cerrada'}
          onSacar={() => {
            setDesdeVenta(false);
            setLeadId('');
          }}
        >
          {ganadas === null ? (
            <p className="text-2sm text-ink-soft" role="status">Buscando ventas…</p>
          ) : errorVentas ? (
            <p role="alert" className="text-2sm text-rojo">No pudimos cargar las ventas. Cerrá y volvé a abrir para reintentar.</p>
          ) : !ganadas.length ? (
            <p className="text-2sm text-ink-soft">Todavía no hay ventas cerradas.</p>
          ) : (
            <Eleccion
              valor={leadId}
              vacio="Elegí la venta"
              etiqueta="Elegir venta cerrada"
              opciones={ganadas.map((l) => ({ valor: l.id, nombre: `${l.title}${l.contact?.name ? ` · ${l.contact.name}` : ''}` }))}
              onCambio={(v) => {
                setLeadId(v ?? '');
                const l = ganadas.find((x) => x.id === v);
                if (l && !nombre.trim()) setNombre(l.title);
              }}
            />
          )}
          {ventaElegida && (
            <p className="rounded-xl bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">
              <strong className="font-medium text-ink">{ventaElegida.contact?.name || ventaElegida.company || ventaElegida.title}</strong>
              {ventaElegida.monto != null && <> · {monto(ventaElegida.monto, ventaElegida.moneda)}</>}
              <span className="mt-1 block">Se vinculan el cliente, el precio y los entregables de esta venta.</span>
            </p>
          )}
        </Campo>
      )}
      <Agregar opciones={desdeVenta || (inmo && !ganadas?.length) ? [] : [{ k: 'venta', nombre: inmo ? `Viene de una ${t.oportunidad}` : 'Viene de una venta', icono: Trophy }]} onSumar={() => setDesdeVenta(true)} />
    </VentanaCrear>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export function ProyectosPage() {
  const { workspace, role, refresh } = useWorkspace();
  const navegar = useNavigate();
  const t = useTextos();
  const inmo = esInmobiliaria(workspace);
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const etapas = etapasProyectoDe(workspace);
  const equipo = useEquipo();
  const [params, setParams] = useSearchParams();
  const abierto = params.get('proyecto');
  const [proyectos, setProyectos] = useState<ApiProject[] | null>(null);
  const [nuevo, setNuevo] = useState(params.get('nuevo') === '1');

  const cargar = useCallback(async () => {
    try {
      setProyectos(await projectsApi.list());
    } catch (e) {
      toast.error((e as Error).message);
      setProyectos((x) => x ?? []);
    }
  }, []);

  useEffect(() => {
    document.title = tituloDePagina(`${t.proyectos}`);
    cargar();
  }, [cargar, t.proyectos]);

  const visibles = useMemo(() => {
    const limite = Date.now() - DIAS_TERMINADOS * 86_400_000;
    return (proyectos ?? []).filter(
      (p) => !p.terminado_at || new Date(p.terminado_at).getTime() > limite,
    );
  }, [proyectos]);
  const enCurso = visibles.filter(
    (p) => etapaProyecto(p.stage, etapas).tipo === 'activa',
  );
  const atrasados = enCurso.filter((p) => !!p.delivery_date && new Date(`${p.delivery_date}T23:59:59`) < new Date()).length;
  function abrir(id: string | null) {
    const p = new URLSearchParams(params);
    if (id) p.set('proyecto', id);
    else p.delete('proyecto');
    setParams(p);
  }

  function reemplazar(p: ApiProject) {
    setProyectos((xs) => (xs ? xs.map((x) => (x.id === p.id ? p : x)) : xs));
  }

  async function mover(p: ApiProject, destino: string) {
    const antes = p.stage;
    reemplazar({ ...p, stage: destino });
    try {
      reemplazar(await projectsApi.updateStage(p.id, destino));
      const e = etapaProyecto(destino, etapas);
      toast.success(
        e.tipo === 'terminada'
          ? `¡${p.name}: ${e.nombre.toLowerCase()}!`
          : `${p.name} pasó a ${e.nombre}`,
      );
    } catch (err) {
      reemplazar({ ...p, stage: antes });
      toast.error((err as Error).message);
    }
  }

  // Rediseño 04/10: tabla con el panel del elegido (proyectos o propiedades)
  return (
      <div className="container-fluid flex flex-col gap-5 pt-5 pb-8 lg:gap-6 lg:pt-8">
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b border-line pb-5">
          <div className="min-w-0">
            <h1 className="sr-only">{t.proyectos}</h1>
            <p className="text-[1.5rem] leading-tight font-semibold tracking-[-0.025em] text-ink tabular-nums sm:text-[1.75rem]">
              {proyectos === null ? (
                'Cargando…'
              ) : (
                <>
                  {inmo ? resumenCartera(visibles.length, enCurso.length) : plural(enCurso.length, 'en curso', 'en curso')}
                  {!inmo && atrasados > 0 && <span className="text-rojo"> · {plural(atrasados, 'atrasado', 'atrasados')}</span>}
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!soloLectura && (
              <Button onClick={() => setNuevo(true)}>
                <Plus /> {mayuscula(t.proyecto)}
              </Button>
            )}
            <span className="contents lg:hidden">
              <BotonConfigurar seccion="proyectos" soloIcono />
            </span>
            <span className="hidden lg:contents">
              <BotonConfigurar seccion="proyectos" />
            </span>
          </div>
        </header>
        {proyectos === null ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : !proyectos.length ? (
          <Vacio
            icon={FolderKanban}
            titulo={`Todavía no hay ${t.proyectos.toLowerCase()}`}
            texto={
              inmo
                ? 'Cargá las propiedades que tenés para vender o alquilar: sus datos, dónde están publicadas y en qué etapa van. El dueño puede ver el avance con un link.'
                : 'Un proyecto sigue lo que entregás después de vender: un trabajo a medida, una web, una obra. Qué falta, cuándo se entrega y cuánto falta cobrar; el cliente ve el avance con un link. Si vendés productos y no entregás proyectos, sacalo del menú.'
            }
            accion={
              !soloLectura && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => setNuevo(true)}>{inmo ? 'Cargar la primera' : 'Crear el primero'}</Button>
                  {/* 09/10: un almacén no usa proyectos: se saca del menú desde acá (y se vuelve a prender en Configuración → Empresa) */}
                  {!inmo && gestion && (
                    <Button
                      variant="ghost"
                      data-no-usar-proyectos
                      onClick={async () => {
                        if (!(await preguntar('¿Sacar Proyectos del menú? Si un día lo necesitás, lo prendés en Configuración → Empresa.', { si: 'Sacar del menú' }))) return;
                        try {
                          await usarProyectos(false, refresh);
                          navegar('/crm/hoy');
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                    >
                      No uso proyectos
                    </Button>
                  )}
                </div>
              )
            }
          />
        ) : (
          inmo ? (
            <PropiedadesLista proyectos={visibles} etapas={etapas} soloLectura={soloLectura} onAbrirFicha={(id) => abrir(id)} onCambio={reemplazar} onMover={mover} />
          ) : (
            <ProyectosLista proyectos={proyectos} etapas={etapas} equipo={equipo} soloLectura={soloLectura} onAbrirFicha={(id) => abrir(id)} onCambio={reemplazar} onMover={mover} />
          )
        )}
        <FichaProyecto id={abierto} etapas={etapas} soloLectura={soloLectura} gestion={gestion} onCerrar={() => abrir(null)} onCambio={(p) => (p ? reemplazar(p) : cargar())} />
        <Nuevo
          open={nuevo}
          onOpenChange={setNuevo}
          onCreado={(p) => {
            setProyectos((xs) => [...(xs ?? []), p]);
            abrir(p.id);
          }}
        />
      </div>
    );
}
