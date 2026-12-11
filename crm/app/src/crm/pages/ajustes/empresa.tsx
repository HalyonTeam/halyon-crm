import { useEffect, useRef, useState } from 'react';
import { PIPO } from '@/components/halyon/pipo';
import { TipoDeNegocioEmpresa } from './turnos-secciones';
import { SeccionesVentas } from './secciones-ventas';
import { DondeEncontrarte } from './donde-encontrarte';
import { BorrarEmpresa } from './borrar-empresa';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { EditorHorarios, horariosValidos } from '@/crm/components/horarios';
import { ElegirColor } from '@/crm/components/marca';
import {
  invalidateWorkspaceCache,
  useWorkspace,
} from '@/crm/hooks/use-workspace';
import { achicarImagen } from '@/crm/lib/imagen';
import { Building2, Clock, ImageUp, Trash2 } from '@/components/iconos';
import { BarraDePestanas, usePestana, type Pestana } from '@/components/halyon/pestanas';
import { toast } from 'sonner';
import { useBranding } from '@/lib/branding-context';
import { brandingApi, negocioApi, type Horarios, type Negocio } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Bloque } from './piezas';
import { OPCIONES_MONEDA_LARGAS, type Moneda } from '@/lib/monedas';
import { Eleccion } from '@/components/halyon/eleccion';

type Datos = {
  nombre: string;
  logo: string | null;
  color: string | null;
  descripcion: string;
  ciudad: string;
  /** CV-162 */
  moneda: Moneda;
  /** 14/10: país y zona horaria */
  pais: string;
  zona: string;
};

/** "Ciudad de México · GMT-6" para elegir la zona horaria. */
function nombreZona(z: string) {
  const ciudad = (z.split('/').pop() ?? z).replace(/_/g, ' ').replace('Mexico City', 'Ciudad de México').replace('Buenos Aires', 'Buenos Aires').replace('Canary', 'Canarias').replace('Easter', 'Isla de Pascua').replace('Galapagos', 'Galápagos');
  try {
    const desfase = new Intl.DateTimeFormat('es', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value;
    return desfase ? `${ciudad} · ${desfase}` : ciudad;
  } catch {
    return ciudad;
  }
}

const LUN_A_VIE: [string, string][] = [['09:00', '18:00']];

type PestanaEmpresa = 'datos' | 'horarios';

export function Empresa() {
  const { workspace } = useWorkspace();
  const { refresh: refrescarMarca } = useBranding();
  // CV-65: en pestañas. 10/10: el plan y tus empresas pasaron a Mi cuenta
  const pestanas: Pestana<PestanaEmpresa>[] = [
    { id: 'datos', nombre: 'Datos', icono: Building2 },
    { id: 'horarios', nombre: 'Horarios', icono: Clock },
  ];
  const [pestana, irA] = usePestana(pestanas);
  const turnos = !!workspace?.plantillas?.includes('turnos');
  // A22: "turnos", "clases" o "reservas" según el tipo (nunca "citas")
  const { textos: deTurnos } = useTipoNegocio();
  const [d, setD] = useState<Datos | null>(null);
  const [original, setOriginal] = useState<Datos | null>(null);
  const [horarios, setHorarios] = useState<Horarios | null>(null);
  const [horariosOriginal, setHorariosOriginal] = useState<Horarios | null>(
    null,
  );
  const [guardando, setGuardando] = useState(false);
  const [paises, setPaises] = useState<NonNullable<Negocio['paises']>>([]);
  const archivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([brandingApi.get(), negocioApi.get()])
      .then(([b, n]) => {
        const x = {
          nombre: b.commercial_name || b.name || '',
          logo: b.logo_url,
          color: b.brand_color,
          descripcion: n.descripcion,
          ciudad: n.ciudad,
          moneda: n.moneda ?? 'ARS',
          pais: n.pais ?? 'AR',
          zona: n.zona_horaria ?? 'America/Argentina/Buenos_Aires',
        };
        setPaises(n.paises ?? []);
        setD(x);
        setOriginal(x);
        const h = n.horarios ?? {
          0: [],
          1: LUN_A_VIE,
          2: LUN_A_VIE,
          3: LUN_A_VIE,
          4: LUN_A_VIE,
          5: LUN_A_VIE,
          6: [],
        };
        setHorarios(h);
        setHorariosOriginal(n.horarios);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);

  if (!d || !original || !horarios)
    return <Skeleton className="h-96 w-full rounded-xl" />;
  const set = (c: Partial<Datos>) => setD({ ...d, ...c });
  const cambios = JSON.stringify(d) !== JSON.stringify(original);
  const cambiosHorario =
    JSON.stringify(horarios) !== JSON.stringify(horariosOriginal);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!d) return;
    setGuardando(true);
    try {
      await brandingApi.update({
        commercial_name: d.nombre.trim(),
        logo_url: d.logo ?? '',
        ...(d.color ? { brand_color: d.color } : {}),
      });
      await negocioApi.guardar({
        descripcion: d.descripcion.trim(),
        ciudad: d.ciudad.trim(),
        moneda: d.moneda,
        pais: d.pais,
        zona_horaria: d.zona,
      });
      setOriginal(d);
      invalidateWorkspaceCache();
      refrescarMarca();
      toast.success('Datos de la empresa guardados');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BarraDePestanas pestanas={pestanas} actual={pestana} onCambio={irA} etiqueta="Empresa" />
      {pestana === 'datos' && (
      <Bloque
        titulo="Tu empresa"
        ayuda="El nombre y el logo se ven en el menú. El color pinta tu página pública y los links que compartís. El agente se presenta con lo que hace tu negocio."
      >
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="flex flex-col items-center gap-2">
              <div className="flex size-24 items-center justify-center overflow-hidden rounded-xl border border-line-soft bg-paper-2">
                {d.logo ? (
                  <img
                    src={d.logo}
                    alt="Logo"
                    className="size-full object-contain"
                  />
                ) : (
                  <ImageUp className="size-7 text-ink-faint" />
                )}
              </div>
              <input
                ref={archivo}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    set({ logo: await achicarImagen(f) });
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              />
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => archivo.current?.click()}
                >
                  {d.logo ? 'Cambiar' : 'Subir logo'}
                </Button>
                {d.logo && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => set({ logo: null })}
                    aria-label="Sacar el logo"
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">Nombre comercial</span>
                <Input
                  value={d.nombre}
                  onChange={(e) => set({ nombre: e.target.value })}
                  maxLength={80}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">A qué se dedica</span>
                <Input
                  value={d.descripcion}
                  onChange={(e) => set({ descripcion: e.target.value })}
                  maxLength={300}
                  placeholder="Ej: peluquería y uñas en el centro"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">Ciudad</span>
                <Input
                  value={d.ciudad}
                  onChange={(e) => set({ ciudad: e.target.value })}
                  maxLength={80}
                  placeholder="Ej: Tandil"
                />
              </label>
              {/* CV-162: con esta arrancan los precios y montos (cada producto o propiedad puede tener otra) */}
              <div className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">Moneda</span>
                <Eleccion valor={d.moneda} onCambio={(v) => v && set({ moneda: v })} etiqueta="Moneda de la empresa" opciones={OPCIONES_MONEDA_LARGAS} />
                <span className="text-2xs text-ink-soft">Con esta arrancan los precios y montos. Cada producto o propiedad puede ir en otra.</span>
              </div>
              {/* 14/10 (Maxi): de acá salen la hora del CRM, los feriados, el código de teléfono y si se habla de vos o de tú */}
              {paises.length > 0 && (
                <div className="flex flex-col gap-1.5" data-pais-empresa>
                  <span className="text-2sm font-medium">País</span>
                  <Eleccion
                    valor={d.pais}
                    onCambio={(v) => {
                      if (!v) return;
                      const p = paises.find((x) => x.id === v);
                      // Al cambiar de país: su zona principal y, si estaba la del país de antes, su moneda
                      const monedaDeAntes = paises.find((x) => x.id === d.pais)?.moneda;
                      set({ pais: v, zona: p?.zonas[0] ?? d.zona, ...(p?.moneda && d.moneda === monedaDeAntes ? { moneda: p.moneda } : {}) });
                    }}
                    etiqueta="País de la empresa"
                    opciones={paises.map((p) => ({ valor: p.id, nombre: p.nombre }))}
                  />
                  <span className="text-2xs text-ink-soft">De acá salen la hora de los turnos y de Hoy, los feriados, el código de teléfono y cómo habla {PIPO} (de vos o de tú).</span>
                </div>
              )}
              {(paises.find((p) => p.id === d.pais)?.zonas.length ?? 0) > 1 && (
                <div className="flex flex-col gap-1.5" data-zona-empresa>
                  <span className="text-2sm font-medium">Zona horaria</span>
                  <Eleccion
                    valor={d.zona}
                    onCambio={(v) => v && set({ zona: v })}
                    etiqueta="Zona horaria de la empresa"
                    opciones={(paises.find((p) => p.id === d.pais)?.zonas ?? []).map((z) => ({ valor: z, nombre: nombreZona(z) }))}
                  />
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
            <span className="text-2sm font-medium">Color de la marca</span>
            <span className="text-2sm text-ink-soft">Lo ven tus clientes en tu página. El CRM queda en blanco y negro para todos.</span>
            <ElegirColor valor={d.color} onCambio={(c) => set({ color: c })} />
          </div>
          <Button
            type="submit"
            className="self-start"
            disabled={!cambios || guardando || !d.nombre.trim()}
          >
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </Bloque>
      )}

      {pestana === 'horarios' && (
      <Bloque
        titulo="Horarios de atención"
        ayuda={
          turnos
            ? `Se dan ${deTurnos.varios} solo en estos horarios, y el agente los ofrece dentro de ellos.`
            : 'El agente ofrece reuniones o visitas solo dentro de estos horarios.'
        }
      >
        <EditorHorarios valor={horarios} onCambio={setHorarios} />
        {cambiosHorario && (
          <Button
            className="self-start"
            disabled={
              !horariosValidos(horarios) ||
              !Object.values(horarios).some((f) => f.length)
            }
            onClick={async () => {
              try {
                const n = await negocioApi.guardar({ horarios });
                setHorariosOriginal(n.horarios);
                toast.success('Horarios guardados');
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Guardar horarios
          </Button>
        )}
      </Bloque>
      )}

      {/* CV-161: dirección, web y redes */}
      {pestana === 'datos' && <DondeEncontrarte />}
      {/* CV-01: el tipo de negocio (turnos de a uno, clases o mesas) está acá, fijo */}
      {pestana === 'datos' && <TipoDeNegocioEmpresa />}
      {pestana === 'datos' && <SeccionesVentas />}
      {/* CV-159: el dueño borra la empresa (con 30 días para arrepentirse) */}
      {pestana === 'datos' && <BorrarEmpresa />}
    </div>
  );
}
