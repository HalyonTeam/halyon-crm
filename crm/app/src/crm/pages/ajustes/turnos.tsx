import { useEffect, useRef, useState } from 'react';
import { ejemplosPrimerIngreso } from '@/crm/lib/pipo-rubro';
import { useRubroAlta } from '@/crm/lib/rubro-alta';
import { ElegirFecha } from '@/components/halyon/fecha';
import { preguntar } from '@/lib/preguntar';
import { EditorHorarios, horariosValidos } from '@/crm/components/horarios';
import { ImageUp, Pencil, Plus, Share2, Tag, Trash2 } from '@/components/iconos';
import { achicarFotoAncha } from '@/crm/lib/achicar-foto';
import { toast } from 'sonner';
import {
  turnosApi,
  type ConfigTurnos,
  type Horarios,
  type PersonaTurno,
  type PromoServicio,
  type ServicioTurno,
  type TipoNegocio,
} from '@/lib/crm-api';
import { TIPOS } from '@/crm/lib/turnos-tipo';
import { leerNumero, monto, numeroParaEditar } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Eleccion } from '@/components/halyon/eleccion';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Link, useSearchParams } from 'react-router-dom';
import { achicarFoto } from '@/crm/lib/achicar-foto';
import { Chip } from '@/components/halyon/piezas';
import { duracionTexto } from '../turnos/util';
import { Segmentado } from '@/components/halyon/pestanas';
import { Bloque, Fila } from './piezas';
import { pastilla } from './estilos';
import { EditorDeClase, ElegirCupo, resumenDeClase, type HorariosFijos } from './turnos-clase';
import { Mesas } from './turnos-mesas';
import { DiasCerrados } from './turnos-cierres';
import { PlanesFijos } from './turnos-planes';

type Datos = Awaited<ReturnType<typeof turnosApi.config>>;

const COLORES = [
  '#1A1712',
  '#5B4BDB',
  '#0E8A5F',
  '#C2410C',
  '#B4235A',
  '#0369A1',
];
const DURACIONES = [15, 20, 30, 45, 60, 90, 120];

// ─── Servicio (alta y edición) ───────────────────────────────────────────────

function ServicioDialog({
  servicio,
  tipo,
  open,
  onOpenChange,
  onGuardado,
  servicios = [],
  combos = {},
}: {
  servicio: ServicioTurno | null;
  tipo: TipoNegocio;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onGuardado: () => void;
  servicios?: ServicioTurno[];
  combos?: Record<string, string[]>;
}) {
  // L3: el ejemplo del nombre sale del rubro del alta (un consultorio no lee "Corte de pelo")
  const rubroAlta = useRubroAlta();
  // Clases con cupo (T1): en un negocio de clases, lo nuevo arranca como clase
  const [esClase, setEsClase] = useState(false);
  const [cupo, setCupo] = useState(10);
  const [fijos, setFijos] = useState<HorariosFijos>({});
  const [nombre, setNombre] = useState('');
  const [duracion, setDuracion] = useState(30);
  const [precio, setPrecio] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [online, setOnline] = useState(true);
  const [guardando, setGuardando] = useState(false);
  // 10/10: la foto, para la página pública (se sube al guardar)
  const [fotoVista, setFotoVista] = useState<string | null>(null);
  const [fotoNueva, setFotoNueva] = useState<Blob | null>(null);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const archivoFoto = useRef<HTMLInputElement>(null);
  // CV-18: combo (un servicio que agrupa otros de a uno, no clases ni otros combos)
  const [esCombo, setEsCombo] = useState(false);
  const [incluye, setIncluye] = useState<string[]>([]);
  const paraCombo = servicios.filter((x) => x.id !== servicio?.id && !((x.cupo ?? 0) > 1) && !combos[x.id] && x.active);
  const suma = paraCombo.filter((x) => incluye.includes(x.id)).reduce((t, x) => t + x.duration_minutes, 0);

  useEffect(() => {
    if (!open) return;
    setEsCombo(!!(servicio && combos[servicio.id]));
    setIncluye(servicio ? (combos[servicio.id] ?? []) : []);
    setNombre(servicio?.name ?? '');
    setDuracion(servicio?.duration_minutes ?? 30);
    setPrecio(numeroParaEditar(servicio?.price));
    setDescripcion(servicio?.description ?? '');
    setOnline(servicio?.reserva_online ?? true);
    setFotoVista(servicio?.foto_url ?? null);
    setFotoNueva(null);
    setQuitarFoto(false);
    setEsClase(servicio ? (servicio.cupo ?? 0) > 1 : tipo === 'clases');
    setCupo(servicio?.cupo && servicio.cupo > 1 ? servicio.cupo : 10);
    setFijos(servicio?.horarios_fijos ?? {});
    if (!servicio && tipo === 'clases') setDuracion(60);
    // combos se lee al abrir (no se resetea lo elegido si la lista se recarga con el diálogo abierto)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, servicio, tipo]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const p = precio.trim()
      ? leerNumero(precio)
      : null;
    if (p !== null && (!Number.isFinite(p) || p < 0))
      return toast.error('El precio tiene que ser un número');
    if (esCombo && incluye.length < 2) return toast.error('Un combo lleva al menos dos servicios');
    setGuardando(true);
    try {
      const datos = {
        name: nombre.trim(),
        duration_minutes: duracion,
        price: p,
        description: descripcion.trim() || null,
        reserva_online: online,
        ...(tipo === 'clases' || servicio?.cupo ? { cupo: esClase ? cupo : null, horarios_fijos: esClase ? fijos : null } : {}),
      };
      const guardado = servicio ? await turnosApi.cambiarServicio(servicio.id, datos) : await turnosApi.nuevoServicio(datos);
      const id = guardado?.id ?? servicio?.id;
      // CV-18: el combo, si cambió
      const antes = servicio ? (combos[servicio.id] ?? []) : [];
      const ahora = esCombo && !esClase ? incluye : [];
      if (id && antes.join() !== ahora.join()) await turnosApi.combo(id, ahora.length ? ahora : null);
      // 10/10: la foto
      if (id && fotoNueva) await turnosApi.fotoServicio(id, fotoNueva);
      else if (id && quitarFoto && servicio?.foto_url) await turnosApi.quitarFotoServicio(id);
      toast.success(esClase ? (servicio ? 'Clase guardada' : 'Clase agregada') : ahora.length ? (servicio ? 'Combo guardado' : 'Combo agregado') : servicio ? 'Servicio guardado' : 'Servicio agregado');
      onGuardado();
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <form onSubmit={guardar} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {esClase ? (servicio ? 'Editar clase' : 'Clase nueva') : servicio ? 'Editar servicio' : 'Servicio nuevo'}
            </DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              {esClase ? 'Se anotan varias personas a la vez, hasta llenar el cupo.' : 'Lo que se atiende con turno.'}
            </DialogDescription>
          </DialogHeader>
          {(tipo === 'clases' || !!servicio?.cupo) && (
            <label className="flex items-center justify-between gap-3 rounded-md bg-paper-2 px-3 py-2.5">
              <span className="text-sm">
                Es una clase con cupo
                <span className="block text-2xs text-ink-soft">
                  Si lo apagás, es un turno de una persona.
                </span>
              </span>
              <Switch checked={esClase} onCheckedChange={setEsClase} aria-label="Es una clase con cupo" />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Nombre</span>
            <Input
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder={esClase ? 'Ej: Yoga, Pilates reformer, Funcional' : ejemplosPrimerIngreso({ rubro: rubroAlta, tipo: tipo === 'gastronomia' ? 'gastronomia' : 'servicios' }).servicio}
              data-nombre-servicio
              required
            />
          </label>
          {esClase && <ElegirCupo valor={cupo} onCambio={setCupo} />}
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Cuánto dura</span>
            <div
              className="flex flex-wrap gap-1.5"
              role="radiogroup"
              aria-label="Duración"
            >
              {[...DURACIONES, ...(esCombo && suma > 0 && !DURACIONES.includes(suma) ? [suma] : []), ...(!DURACIONES.includes(duracion) && duracion !== suma ? [duracion] : [])].sort((a, b) => a - b).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={duracion === m}
                  onClick={() => setDuracion(m)}
                  className={pastilla(duracion === m, 'tabular-nums')}
                >
                  {duracionTexto(m)}
                </button>
              ))}
            </div>
          </div>
          {esClase && <EditorDeClase valor={fijos} onCambio={setFijos} />}
          {!esClase && paraCombo.length >= 2 && (
            <div className="flex flex-col gap-2 rounded-md bg-paper-2 px-3 py-2.5" data-combo>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">
                  Es un combo
                  <span className="block text-2xs text-ink-soft">Junta varios servicios en un turno, con su precio. Ej: Manicura + Depilación.</span>
                </span>
                <Switch checked={esCombo} onCheckedChange={setEsCombo} aria-label="Es un combo" />
              </label>
              {esCombo && (
                <>
                  <ul className="flex flex-col gap-1">
                    {paraCombo.map((x) => (
                      <li key={x.id}>
                        <label className="flex items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-paper-3">
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--ink)]"
                            checked={incluye.includes(x.id)}
                            onChange={(e) => setIncluye((xs) => (e.target.checked ? [...xs, x.id].slice(0, 6) : xs.filter((y) => y !== x.id)))}
                            data-combo-incluye={x.id}
                          />
                          <span className="min-w-0 flex-1 truncate">{x.name}</span>
                          <span className="text-2xs text-ink-soft tabular-nums">{duracionTexto(x.duration_minutes)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  {suma > 0 && duracion !== suma && (
                    <button type="button" onClick={() => setDuracion(suma)} className="self-start text-2sm text-ink underline decoration-line-strong underline-offset-2">
                      Suman {duracionTexto(suma)}: usar esa duración
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Precio{' '}
              <span className="font-normal text-ink-soft">
                (opcional, se muestra en tu página)
              </span>
            </span>
            <Input
              inputMode="decimal"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              placeholder="Ej: 12000"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Descripción{' '}
              <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Textarea
              rows={2}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder={esClase ? 'Ej: para todos los niveles, traé tu mat' : 'Ej: incluye lavado'}
            />
          </label>
          {/* 10/10: la foto que se ve en tu página, en "Lo más pedido" */}
          <div className="flex flex-col gap-1.5" data-foto-servicio>
            <span className="text-2sm font-medium">
              Foto <span className="font-normal text-ink-soft">(opcional, se ve en tu página)</span>
            </span>
            <input
              ref={archivoFoto}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const b = await achicarFotoAncha(f);
                  setFotoNueva(b);
                  setQuitarFoto(false);
                  setFotoVista(URL.createObjectURL(b));
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            />
            {fotoVista ? (
              <div className="flex items-center gap-3">
                <img src={fotoVista} alt="" className="h-20 w-32 shrink-0 rounded-xl object-cover" />
                <div className="flex flex-col items-start gap-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => archivoFoto.current?.click()}>
                    <ImageUp /> Cambiar
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setFotoVista(null);
                      setFotoNueva(null);
                      setQuitarFoto(true);
                    }}
                    className="text-2sm text-ink-soft underline-offset-4 hover:text-rojo hover:underline"
                  >
                    Sacar la foto
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => archivoFoto.current?.click()}
                className="flex h-20 items-center justify-center gap-2 rounded-xl border border-dashed border-borde-fuerte text-2sm text-ink-soft transition-colors hover:bg-caja hover:text-ink"
              >
                <ImageUp className="size-4" /> Subir una foto
              </button>
            )}
          </div>
          <label className="flex items-center justify-between gap-3 rounded-md bg-paper-2 px-3 py-2.5">
            <span className="text-sm">
              Se puede sacar online
              <span className="block text-2xs text-ink-soft">
                Si lo apagás, solo lo agenda tu equipo.
              </span>
            </span>
            <Switch checked={online} onCheckedChange={setOnline} />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !nombre.trim()} data-guardar-servicio>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Persona del equipo ──────────────────────────────────────────────────────

/** CV-16: foto y descripción corta de quien atiende, para la página pública. */
function PerfilPublico({ p, cambiar }: { p: PersonaTurno; cambiar: (c: Parameters<typeof turnosApi.cambiarPersona>[1], aviso?: string) => Promise<void> }) {
  const [descripcion, setDescripcion] = useState(p.descripcion ?? '');
  const archivo = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2" data-perfil-publico={p.id}>
      <span className="text-2sm font-medium">En tu página</span>
      <div className="flex items-center gap-3">
        {p.avatar_url ? (
          <img src={p.avatar_url} alt="" className="size-12 rounded-full object-cover" />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-full bg-sheet text-base font-semibold text-ink-soft">{p.name.slice(0, 1).toUpperCase()}</span>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => archivo.current?.click()}>
            {p.avatar_url ? 'Cambiar foto' : 'Subir foto'}
          </Button>
          {p.avatar_url && (
            <Button type="button" size="sm" variant="ghost" onClick={() => cambiar({ avatar_url: null }, 'Foto sacada')}>
              Sacar
            </Button>
          )}
        </div>
        <input
          ref={archivo}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              await cambiar({ avatar_url: await achicarFoto(f) }, 'Foto guardada');
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        />
      </div>
      <div className="flex gap-2">
        <Input
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          maxLength={160}
          placeholder="Ej: Especialista en color, 8 años de experiencia (opcional)"
          aria-label={`Descripción de ${p.name}`}
        />
        {descripcion.trim() !== (p.descripcion ?? '') && (
          <Button type="button" size="sm" onClick={() => cambiar({ descripcion: descripcion.trim() || null }, 'Descripción guardada')}>
            Guardar
          </Button>
        )}
      </div>
      <span className="text-2xs text-ink-soft">{p.team_member_id ? 'Si la persona sube su foto en Mi cuenta, se usa esa.' : 'Opcional. Ayuda a que el cliente elija con quién.'}</span>
    </div>
  );
}

/**
 * 05/10 (Maxi): qué servicios hace cada profesional. Sin elegir, hace todos;
 * si se destilda alguno, la agenda, la página y el agente solo ofrecen ese
 * servicio con quien lo hace.
 */
function ServiciosQueHace({ servicios, hace, onCambio }: { servicios: ServicioTurno[]; hace: string[] | undefined; onCambio: (lista: string[] | null) => void }) {
  if (servicios.length < 2) return null;
  const marcados = new Set(hace ?? servicios.map((s) => s.id));
  const tocar = (id: string, si: boolean) => {
    const nuevos = servicios.filter((s) => (s.id === id ? si : marcados.has(s.id))).map((s) => s.id);
    if (!nuevos.length) return toast.error('Tiene que hacer al menos un servicio. Si no atiende, apagalo con el interruptor.');
    onCambio(nuevos.length === servicios.length ? null : nuevos);
  };
  return (
    <fieldset className="flex flex-col gap-2" data-servicios-que-hace>
      <legend className="text-2sm">
        Qué servicios hace
        <span className="block text-2xs text-ink-soft">{hace ? 'Solo se le ofrecen estos.' : 'Hace todos. Destildá los que no hace.'}</span>
      </legend>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {servicios.map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-2sm">
            <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={marcados.has(s.id)} onChange={(e) => tocar(s.id, e.target.checked)} />
            {s.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Persona({
  p,
  horariosEmpresa,
  onCambio,
  servicios = [],
  hace,
  onServicios,
}: {
  p: PersonaTurno;
  horariosEmpresa: Horarios;
  onCambio: () => void;
  /** Los servicios de una persona (no las clases), para elegir cuáles hace. */
  servicios?: ServicioTurno[];
  hace?: string[];
  onServicios?: (lista: string[] | null) => void;
}) {
  const propios =
    !!p.working_hours &&
    Object.values(p.working_hours).some((f) => (f as unknown[])?.length);
  const [editando, setEditando] = useState(false);
  const [horarios, setHorarios] = useState<Horarios>(
    propios ? (p.working_hours as Horarios) : horariosEmpresa,
  );

  async function cambiar(
    c: Parameters<typeof turnosApi.cambiarPersona>[1],
    aviso?: string,
  ) {
    try {
      await turnosApi.cambiarPersona(p.id, c);
      if (aviso) toast.success(aviso);
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <li className="flex flex-col gap-3 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* 10/10: la cara a la vista (antes solo dentro de Editar); tocarla abre para cambiarla. El punto es su color en la agenda */}
        <button
          type="button"
          onClick={() => setEditando(true)}
          className="relative grid size-11 shrink-0 place-items-center rounded-full bg-caja text-base font-semibold text-ink-soft transition-colors hover:text-ink"
          aria-label={p.avatar_url ? `Cambiar la foto de ${p.name}` : `Ponerle una foto a ${p.name}`}
          title={p.avatar_url ? 'Cambiar la foto' : 'Ponerle una foto (se ve en tu página)'}
          data-foto-persona={p.id}
        >
          {p.avatar_url ? <img src={p.avatar_url} alt="" className="size-full rounded-full object-cover" /> : p.name.slice(0, 1).toUpperCase()}
          <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-2 ring-panel" style={{ background: p.color ?? 'var(--line-strong)' }} aria-hidden="true" />
        </button>
        <span
          className={cn(
            // T5: el nombre no se achica a un carácter: si no entra, los controles bajan
            'min-w-[8rem] flex-1 truncate text-sm font-medium',
            !p.active && 'text-ink-soft',
          )}
        >
          {p.name}
        </span>
        {!p.active && <Chip>No atiende</Chip>}
        {/* CV-03: quién usa el CRM y quién atiende sin cuenta (se le da acceso desde Equipo) */}
        {p.team_member_id ? (
          <Chip tono="verde">Usa el CRM</Chip>
        ) : (
          <Link to="/crm/ajustes?seccion=equipo" className="text-2xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink" data-dar-acceso={p.id}>
            Darle acceso al CRM
          </Link>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setEditando((v) => !v)}
        >
          <Pencil /> {editando ? 'Listo' : 'Editar'}
        </Button>
        <Switch
          className="ms-auto"
          checked={p.active}
          onCheckedChange={(v) =>
            cambiar(
              { active: v },
              v
                ? `${p.name} vuelve a atender`
                : `${p.name} ya no recibe turnos`,
            )
          }
          aria-label={`${p.name} atiende`}
        />
      </div>
      {editando && (
        <div className="flex flex-col gap-3 rounded-md bg-paper-2 p-3">
          {/* CV-16: lo que ven los clientes al elegir con quién */}
          <PerfilPublico p={p} cambiar={cambiar} />
          {onServicios && <ServiciosQueHace servicios={servicios} hace={hace} onCambio={onServicios} />}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2sm">Color:</span>
            {COLORES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => cambiar({ color: c })}
                className={cn(
                  'size-6 rounded-full ring-offset-2 ring-offset-paper-2',
                  p.color === c && 'ring-2 ring-ink',
                )}
                style={{ background: c }}
                aria-label={`Color ${c}`}
              />
            ))}
          </div>
          <label className="flex items-center justify-between gap-3">
            <span className="text-2sm">
              Tiene su propio horario
              <span className="block text-2xs text-ink-soft">
                Si no, atiende en el horario de la empresa.
              </span>
            </span>
            <Switch
              checked={propios}
              onCheckedChange={(v) =>
                cambiar(
                  { working_hours: v ? horarios : null },
                  v
                    ? 'Horario propio guardado'
                    : 'Usa el horario de la empresa',
                )
              }
            />
          </label>
          {propios && (
            <>
              <EditorHorarios valor={horarios} onCambio={setHorarios} />
              <div>
                <Button
                  size="sm"
                  disabled={!horariosValidos(horarios)}
                  onClick={() =>
                    cambiar({ working_hours: horarios }, 'Horario guardado')
                  }
                >
                  Guardar su horario
                </Button>
              </div>
            </>
          )}
          <button
            type="button"
            onClick={async () => {
              if (
                !await preguntar(
                  `¿Sacar a ${p.name} del equipo? Sus turnos por venir pasan a quien esté libre a esa hora; los que no se puedan pasar quedan "sin asignar" para que los acomodes.`,
                )
              )
                return;
              try {
                // AU-44: se reasignan o quedan de verdad sin asignar (y la página deja de nombrarla)
                const r = await turnosApi.borrarPersona(p.id);
                const partes = [r.reasignados ? `${r.reasignados === 1 ? '1 turno pasó' : `${r.reasignados} turnos pasaron`} a quien estaba libre` : null, r.sin_asignar.length ? `${r.sin_asignar.length === 1 ? '1 quedó' : `${r.sin_asignar.length} quedaron`} sin asignar: asignalos desde Turnos` : null].filter(Boolean);
                (r.sin_asignar.length ? toast.warning : toast.success)(`${p.name} ya no está en el equipo.${partes.length ? ` ${partes.join('; ')}.` : ''}`, { duration: 9000 });
              } catch (e) {
                toast.error((e as Error).message);
              }
              onCambio();
            }}
            className="inline-flex items-center gap-1.5 self-start text-2sm text-rojo hover:underline"
          >
            <Trash2 className="size-3.5" /> Sacar del equipo
          </button>
        </div>
      )}
    </li>
  );
}

// ─── Sección ─────────────────────────────────────────────────────────────────

type PestanaTurnos = 'horarios' | 'servicios' | 'reglas';
const PESTANAS = (tipo: string, mesas: boolean): { id: PestanaTurnos; nombre: string }[] => [
  { id: 'horarios', nombre: 'Horarios y feriados' },
  { id: 'servicios', nombre: mesas ? 'Mesas' : tipo === 'clases' ? 'Clases y quién da' : 'Servicios y quién atiende' },
  { id: 'reglas', nombre: mesas ? 'Reglas' : 'Reglas y recordatorios' },
];

export function Turnos() {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('pestana');
  const pestanaElegida: PestanaTurnos = pedida === 'servicios' || pedida === 'reglas' ? pedida : 'horarios';
  const elegirPestana = (id: PestanaTurnos) => {
    const p = new URLSearchParams(params);
    p.set('pestana', id);
    setParams(p, { replace: true });
  };
  const [d, setD] = useState<Datos | null>(null);
  const [horarios, setHorarios] = useState<Horarios | null>(null);
  const [servicio, setServicio] = useState<ServicioTurno | null | 'nuevo'>(
    null,
  );
  const [persona, setPersona] = useState('');
  const [promo, setPromo] = useState<ServicioTurno | null>(null);

  async function cargar() {
    try {
      const x = await turnosApi.config();
      setD(x);
      setHorarios(x.config.horarios);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  useEffect(() => {
    cargar();
  }, []);

  async function guardar(c: Partial<ConfigTurnos>, aviso = 'Guardado') {
    try {
      const x = await turnosApi.guardarConfig(c);
      setD(x);
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!d || !horarios) return <Skeleton className="h-96 w-full rounded-xl" />;
  const cambiosHorario =
    JSON.stringify(horarios) !== JSON.stringify(d.config.horarios);
  const tipo = d.config.tipo;
  const mesas = tipo === 'gastronomia';
  const clases = tipo === 'clases';
  const t = TIPOS[tipo];

  const pestana = pestanaElegida;
  return (
    <div className="flex flex-col gap-6">
      {/* CV-02: ordenado en pestañas. La página pública y la fidelización están en su propia sección de Configuración; el tipo de negocio, en Empresa */}
      <Segmentado etiqueta="Partes de la configuración" rol="tab" ancho className="max-sm:grid max-sm:h-auto max-sm:grid-cols-2" opciones={PESTANAS(tipo, mesas).map((x) => ({ id: x.id, nombre: x.nombre }))} actual={pestana} onCambio={elegirPestana} />

      {pestana === 'horarios' && (
        <>
        <Bloque
          titulo="Horarios de atención"
          ayuda={mesas ? 'Solo se toman reservas dentro de estos horarios. Un día sin horario queda cerrado.' : 'Solo se ofrecen turnos dentro de estos horarios. Un día sin horario queda cerrado.'}
        >
          <EditorHorarios valor={horarios} onCambio={setHorarios} />
          {cambiosHorario && (
            <div className="flex gap-2">
              <Button
                disabled={!horariosValidos(horarios)}
                onClick={() => guardar({ horarios }, 'Horarios guardados')}
              >
                Guardar horarios
              </Button>
              <Button
                variant="ghost"
                onClick={() => setHorarios(d.config.horarios)}
              >
                Descartar
              </Button>
            </div>
          )}
        </Bloque>

        <Bloque
          titulo="Feriados, cierres y vacaciones"
          ayuda="Los días que no abrís, además de los que no tienen horario. No se ofrecen en tu página ni por el agente, y al cargar a mano te avisa."
        >
          <DiasCerrados config={d.config} feriados={d.feriados ?? []} paises={d.paises_feriados ?? []} guardar={guardar} />
        </Bloque>

        </>
      )}

      {pestana === 'servicios' && (
        <>
        {mesas && (
          <Bloque titulo="Mesas" ayuda="El salón con sus mesas: para cuántas personas es cada una y dónde está. Cada reserva toma la mesa más justa que esté libre.">
            <Mesas />
            <Fila titulo="Cuánto se guarda la mesa" ayuda="Lo que dura cada reserva. Después, la mesa vuelve a estar libre.">
              <Eleccion
                valor={String(d.config.duracion_reserva)}
                onCambio={(v) => v && guardar({ duracion_reserva: Number(v) })}
                etiqueta="Cuánto se guarda la mesa"
                className="w-auto min-w-36"
                opciones={[60, 90, 120, 150, 180].map((v) => ({ valor: String(v), nombre: duracionTexto(v) }))}
              />
            </Fila>
          </Bloque>
        )}

        {!mesas && (
        <Bloque
          titulo={clases ? 'Clases y servicios' : 'Servicios'}
          ayuda={clases ? 'Cada clase con su cupo, sus días y sus horas. También podés cargar servicios de una persona (una clase particular, un masaje).' : 'Lo que se atiende con turno: cuánto dura y cuánto sale.'}
          accion={
            <Button size="sm" onClick={() => setServicio('nuevo')} data-nuevo-servicio>
              <Plus /> {clases ? 'Clase' : 'Servicio'}
            </Button>
          }
        >
          {d.servicios.length ? (
            <ul className="flex flex-col divide-y divide-line-soft">
              {d.servicios.map((s) => (
                // T5: en el celular el nombre va en su renglón y los controles abajo (antes "Corte y br…")
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  {/* 10/10: la foto (o un lugar para ponerla) */}
                  <button
                    type="button"
                    onClick={() => setServicio(s)}
                    className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-caja text-ink-faint transition-colors hover:text-ink"
                    aria-label={s.foto_url ? `Cambiar la foto de ${s.name}` : `Ponerle una foto a ${s.name}`}
                    title={s.foto_url ? 'Cambiar la foto' : 'Ponerle una foto'}
                  >
                    {s.foto_url ? <img src={s.foto_url} alt="" className="size-full object-cover" /> : <ImageUp className="size-4" />}
                  </button>
                  <div className="flex min-w-0 flex-1 flex-col max-sm:basis-[calc(100%-3.5rem)]">
                    <span
                      className={cn(
                        'truncate text-sm font-medium',
                        !s.active && 'text-ink-soft line-through',
                      )}
                    >
                      {s.name}
                    </span>
                    <span className="text-2xs text-ink-soft tabular-nums">
                      {duracionTexto(s.duration_minutes)}
                      {(s.cupo ?? 0) > 1 ? ` · clase de ${s.cupo} lugares` : ''}
                      {s.price ? ` · ${monto(s.price, s.currency)}` : ''}
                      {!s.reserva_online && ' · solo lo agenda el equipo'}
                    </span>
                    {d.combos?.[s.id] && (
                      <span className="truncate text-2xs text-ink-soft" data-combo-de={s.id}>
                        Combo: {d.combos[s.id]!.map((x) => d.servicios.find((y) => y.id === x)?.name).filter(Boolean).join(' + ')}
                      </span>
                    )}
                    {d.promos?.[s.id] && <span className="text-2xs font-medium text-verde">Promo: {textoPromo(d.promos[s.id]!)}</span>}
                    {(s.cupo ?? 0) > 1 && resumenDeClase(s.horarios_fijos) && (
                      <span className="truncate text-2xs text-ink-soft">{resumenDeClase(s.horarios_fijos)}</span>
                    )}
                  </div>
                  <Switch
                    className="max-sm:ms-auto"
                    checked={s.active}
                    onCheckedChange={async (v) => {
                      await turnosApi
                        .cambiarServicio(s.id, { active: v })
                        .catch((e) => toast.error((e as Error).message));
                      cargar();
                    }}
                    aria-label={`${s.name} activo`}
                  />
                  {!!s.price && (
                    <Button size="sm" variant="ghost" onClick={() => setPromo(s)} aria-label={`Promo de ${s.name}`} data-promo-servicio={s.id}>
                      <Tag className="size-4" /> Promo
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setServicio(s)}
                    aria-label={`Editar ${s.name}`}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={async () => {
                      if (
                        !await preguntar(
                          `¿Borrar "${s.name}"? Los turnos que ya tiene no se borran.`,
                        )
                      )
                        return;
                      await turnosApi
                        .borrarServicio(s.id)
                        .catch((e) => toast.error((e as Error).message));
                      cargar();
                    }}
                    aria-label={`Borrar ${s.name}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-2sm text-ink-soft">
              {clases ? 'Todavía no hay clases. Agregá la primera para que se puedan anotar.' : 'Todavía no hay servicios. Agregá el primero para empezar a dar turnos.'}
            </p>
          )}
        </Bloque>
        )}

        {clases && (
          <div id="planes" className="scroll-mt-20">
            <Bloque titulo="Planes por semana" ayuda="Para los que vienen fijos: eligen el plan y sus días en tu página, y te llega para confirmar. Sus lugares quedan tomados todas las semanas.">
              <PlanesFijos planes={d.config.planes ?? []} onGuardar={(planes) => guardar({ planes }, 'Planes guardados')} />
            </Bloque>
          </div>
        )}

        {!mesas && (
        <Bloque
          titulo="Quiénes atienden"
          ayuda={`${clases ? 'Para los servicios de una persona (no para las clases): cada una tiene su agenda y el cliente puede elegir con quién.' : 'Si atienden varias personas, cada una tiene su agenda y el cliente puede elegir con quién. Si atendés solo vos, dejalo vacío.'} Las personas del equipo se suman desde Equipo, con "Atiende clientes".`}
        >
          {d.equipo.length > 0 && (
            <ul className="flex flex-col divide-y divide-line-soft">
              {d.equipo.map((p) => (
                <Persona
                  key={p.id}
                  p={p}
                  horariosEmpresa={d.config.horarios}
                  onCambio={cargar}
                  servicios={d.servicios.filter((s) => !(Number(s.cupo) > 1))}
                  hace={d.config.servicios_de?.[p.id]}
                  onServicios={(lista) => {
                    const todos = { ...(d.config.servicios_de ?? {}) };
                    if (lista) todos[p.id] = lista;
                    else delete todos[p.id];
                    guardar({ servicios_de: todos }, lista ? `${p.name}: guardé qué servicios hace` : `${p.name} hace todos los servicios`);
                  }}
                />
              ))}
            </ul>
          )}
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!persona.trim()) return;
              try {
                await turnosApi.nuevaPersona({
                  name: persona.trim(),
                  color: COLORES[d.equipo.length % COLORES.length],
                });
                setPersona('');
                toast.success('Agregada al equipo');
                cargar();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            <Input
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="Alguien que atiende sin usar el CRM"
              className="max-w-xs"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!persona.trim()}
            >
              <Plus /> Agregar
            </Button>
          </form>
        </Bloque>
        )}

        </>
      )}

      {pestana === 'reglas' && (
        <>
        {!mesas && (
        <Bloque
          titulo="Recordatorio al cliente"
          ayuda={
            d.whatsapp
              ? tipo === 'clases' ? 'Le llega un WhatsApp con el día, la hora y el link para liberar su lugar. Es lo que más baja las faltas.' : 'Le llega un WhatsApp con el día, la hora y el link para cancelar. Es lo que más baja los turnos a los que no vienen.'
              : 'Con WhatsApp conectado le llega por WhatsApp; mientras tanto, por mail a los clientes que dejaron uno.'
          }
        >
          <div className="flex flex-col gap-4">
            <Fila titulo="Mandar recordatorio" ayuda={tipo === 'clases' ? 'Sale solo, una vez por clase a la que se anotó.' : 'Sale solo, una vez por turno.'}>
              <Switch
                checked={d.config.recordatorio.activo}
                onCheckedChange={(v) =>
                  guardar(
                    { recordatorio: { ...d.config.recordatorio, activo: v } },
                    v ? 'Recordatorio prendido' : 'Recordatorio apagado',
                  )
                }
                aria-label="Mandar recordatorio"
              />
            </Fila>
            {d.config.recordatorio.activo && (
              <Fila titulo="Cuándo" ayuda={tipo === 'clases' ? 'Antes de que empiece la clase.' : 'Antes de que empiece el turno.'}>
                <Eleccion
                  valor={String(d.config.recordatorio.horas)}
                  onCambio={(v) =>
                    v && guardar({ recordatorio: { activo: true, horas: Number(v) } })
                  }
                  etiqueta="Cuándo mandar el recordatorio"
                  className="w-auto min-w-40"
                  opciones={[
                    ['2', '2 horas antes'],
                    ['4', '4 horas antes'],
                    ['12', '12 horas antes'],
                    ['24', 'Un día antes'],
                    ['48', 'Dos días antes'],
                  ].map(([valor, nombre]) => ({ valor: valor!, nombre: nombre! }))}
                />
              </Fila>
            )}
          </div>
        </Bloque>
        )}

        <Bloque titulo="Reglas">
          <div className="flex flex-col gap-4">
            <Fila
              titulo="Confirmación"
              ayuda="Si los confirmás vos, te avisamos cada vez que alguien saca uno."
            >
              <Eleccion
                valor={d.config.confirmacion}
                onCambio={(v) => v && guardar({ confirmacion: v })}
                etiqueta="Confirmación"
                className="w-auto min-w-52"
                opciones={[
                  { valor: 'auto', nombre: 'Quedan confirmados solos' },
                  { valor: 'manual', nombre: 'Los confirmo yo' },
                ]}
              />
            </Fila>
            <Fila
              titulo="Confirmarle solo por WhatsApp"
              ayuda={`Cuando reserva en tu página, la llevamos a mandarte un WhatsApp con el mensaje ya escrito. Al llegar, le confirmamos ${mesas ? 'la reserva' : clases ? 'el lugar' : 'el turno'} en esa misma charla.`}
            >
              <Switch
                checked={d.config.confirmar_por_whatsapp !== false}
                onCheckedChange={(v) => guardar({ confirmar_por_whatsapp: v }, v ? 'Se le confirma solo por WhatsApp' : 'Ya no se confirma solo: lo hacés vos desde la charla')}
                aria-label="Confirmarle solo por WhatsApp"
                data-confirmar-whatsapp
              />
            </Fila>
            {!mesas && (
              <Fila
                titulo={'Marcar "vino" solo'}
                ayuda={`Si pasaron 2 horas del ${clases ? 'horario de la clase' : 'turno'} y nadie marcó "No vino", queda como que vino (y suma en su tarjeta). Apagado, lo marcás vos.`}
              >
                <Switch
                  checked={!!d.config.auto_vino}
                  onCheckedChange={(v) => guardar({ auto_vino: v }, v ? 'Se marca "vino" solo' : 'Lo marcás vos')}
                  aria-label="Marcar vino solo"
                  data-auto-vino
                />
              </Fila>
            )}
            {!mesas && (
              <Fila
                titulo="Reservas por persona"
                ayuda={`Cuántas ${clases ? 'clases sueltas' : 'turnos'} a futuro puede tener una misma persona desde tu página.${clases ? ' Las clases fijas no cuentan.' : ''}`}
              >
                <Eleccion
                  valor={String(d.config.tope_reservas ?? (clases ? 10 : 3))}
                  onCambio={(v) => v && guardar({ tope_reservas: Number(v) }, 'Tope guardado')}
                  etiqueta="Reservas por persona"
                  className="w-auto min-w-40"
                  opciones={[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30].map((n) => ({ valor: String(n), nombre: `Hasta ${n}` }))}
                />
              </Fila>
            )}
            <Fila
              titulo="Anticipación mínima"
              ayuda={mesas ? 'Para que no te reserven una mesa para dentro de 10 minutos.' : 'Para que no te saquen un turno para dentro de 10 minutos.'}
            >
              <Eleccion
                valor={String(d.config.anticipacion_horas)}
                onCambio={(v) => v && guardar({ anticipacion_horas: Number(v) })}
                etiqueta="Anticipación mínima"
                className="w-auto min-w-40"
                opciones={[
                  ['0', 'Sin mínimo'],
                  ['1', '1 hora antes'],
                  ['2', '2 horas antes'],
                  ['4', '4 horas antes'],
                  ['12', '12 horas antes'],
                  ['24', 'Un día antes'],
                  ['48', 'Dos días antes'],
                ].map(([valor, nombre]) => ({ valor: valor!, nombre: nombre! }))}
              />
            </Fila>
            <Fila
              titulo="Hasta cuándo"
              ayuda={`Cuántos días hacia adelante se puede ${mesas ? 'reservar' : clases ? 'anotar' : 'sacar turno'} online.`}
            >
              <Eleccion
                valor={String(d.config.dias_adelante)}
                onCambio={(v) => v && guardar({ dias_adelante: Number(v) })}
                etiqueta="Hasta cuándo"
                className="w-auto min-w-32"
                opciones={[7, 14, 30, 60, 90].map((v) => ({
                  valor: String(v),
                  nombre: `${v} días`,
                }))}
              />
            </Fila>
            <Fila
              titulo={mesas ? 'Cada cuánto se puede reservar' : 'Cada cuánto empieza un turno'}
              ayuda={mesas ? 'Ej: cada 30 minutos → 20:00, 20:30, 21:00…' : 'Ej: cada 30 minutos → 9:00, 9:30, 10:00…'}
            >
              <Eleccion
                valor={String(d.config.intervalo)}
                onCambio={(v) => v && guardar({ intervalo: Number(v) })}
                etiqueta={tipo === 'clases' ? 'Cada cuánto puede empezar una clase' : 'Cada cuánto empieza un turno'}
                className="w-auto min-w-36"
                opciones={[10, 15, 20, 30, 45, 60].map((v) => ({
                  valor: String(v),
                  nombre: `Cada ${duracionTexto(v)}`,
                }))}
              />
            </Fila>
          </div>
        </Bloque>

        </>
      )}

      <p className="text-2sm text-ink-soft">
        {mesas ? 'Tu página para reservar' : tipo === 'clases' ? 'Tu página para anotarse' : 'Tu página para sacar turno'} se configura en{' '}
        <Link to="/crm/ajustes?seccion=pagina" className="font-medium text-ink underline underline-offset-2">
          Configuración → Tu página
        </Link>
        . El tipo de negocio, en{' '}
        <Link to="/crm/ajustes?seccion=empresa" className="font-medium text-ink underline underline-offset-2">
          Empresa
        </Link>
        .
      </p>

      <p className="sr-only" data-tipo-actual>{t.seccion}</p>
      <PromoDialog servicio={promo} actual={promo ? d.promos?.[promo.id] ?? null : null} link={d.link_propio || d.link} onCerrar={() => setPromo(null)} onGuardado={cargar} />
      <ServicioDialog
        servicio={servicio === 'nuevo' ? null : servicio}
        tipo={tipo}
        open={servicio !== null}
        onOpenChange={(v) => !v && setServicio(null)}
        onGuardado={cargar}
        servicios={d.servicios}
        combos={d.combos ?? {}}
      />
    </div>
  );
}

const DIAS_CORTOS = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];

/** "-20 %" o "$ 12.000", y cuándo vale (CV-18). */
function textoPromo(p: PromoServicio) {
  const que = p.tipo === 'porcentaje' ? `-${p.valor} %` : monto(p.valor, 'ARS');
  const dias = p.dias?.length && p.dias.length < 7 ? ` · ${p.dias.map((x) => DIAS_CORTOS[x]).join(', ')}` : '';
  const hasta = p.hasta ? ` · hasta el ${p.hasta.split('-').reverse().slice(0, 2).join('/')}` : '';
  return `${que}${dias}${hasta}`;
}

/** Cuándo vale, para los clientes: "los martes y miércoles, hasta el 31/10" (como la API, promos.js). */
const NOMBRES_DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
function cuandoVale(p: PromoServicio) {
  const partes: string[] = [];
  if (p.dias?.length && p.dias.length < 7) {
    const n = p.dias.map((d) => NOMBRES_DIAS[d]!);
    partes.push(`los ${n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : n[0]}`);
  }
  const corto = (d: string) => d.split('-').reverse().slice(0, 2).join('/');
  if (p.desde && p.hasta) partes.push(`del ${corto(p.desde)} al ${corto(p.hasta)}`);
  else if (p.hasta) partes.push(`hasta el ${corto(p.hasta)}`);
  else if (p.desde) partes.push(`desde el ${corto(p.desde)}`);
  return partes.join(', ');
}

/** CV-18: la promo de un servicio: precio con descuento o porcentaje, con fechas y días opcionales. */
function PromoDialog({ servicio, actual, link, onCerrar, onGuardado }: { servicio: ServicioTurno | null; actual: PromoServicio | null; link?: string | null; onCerrar: () => void; onGuardado: () => void }) {
  const [tipo, setTipo] = useState<'porcentaje' | 'precio'>('porcentaje');
  const [valor, setValor] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [dias, setDias] = useState<number[]>([]);
  const [etiqueta, setEtiqueta] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    if (!servicio) return;
    setTipo(actual?.tipo ?? 'porcentaje');
    setValor(actual ? String(actual.valor) : '');
    setDesde(actual?.desde ?? '');
    setHasta(actual?.hasta ?? '');
    setDias(actual?.dias ?? []);
    setEtiqueta(actual?.etiqueta ?? '');
  }, [servicio, actual]);
  const n = Number(valor);
  const precio = Number(servicio?.price ?? 0);
  const final = tipo === 'porcentaje' ? Math.round(precio * (1 - n / 100)) : n;
  const valido = n > 0 && (tipo === 'porcentaje' ? n <= 90 : n < precio) && (!desde || !hasta || desde <= hasta);
  async function guardar(promo: PromoServicio | null) {
    if (!servicio) return;
    setGuardando(true);
    try {
      await turnosApi.promo(servicio.id, promo);
      toast.success(promo ? 'Promo guardada' : 'Promo sacada');
      onGuardado();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <Dialog open={!!servicio} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Promo de {servicio?.name}</DialogTitle>
          <DialogDescription>En tu página se ve el precio de antes tachado y el nuevo. El agente también la ofrece.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4" data-promo-dialog>
          <Segmentado
            etiqueta="Tipo de promo"
            opciones={[
              { id: 'porcentaje', nombre: 'Un porcentaje' },
              { id: 'precio', nombre: 'Un precio' },
            ]}
            actual={tipo}
            onCambio={setTipo}
          />
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">{tipo === 'porcentaje' ? 'Cuánto se descuenta (%)' : 'Precio con la promo'}</span>
            <Input type="number" inputMode="decimal" min={1} value={valor} onChange={(e) => setValor(e.target.value)} placeholder={tipo === 'porcentaje' ? 'Ej: 20' : `Menos de ${monto(precio, servicio?.currency ?? 'ARS')}`} />
            {valido && <span className="text-2xs text-ink-soft">Queda en {monto(final, servicio?.currency ?? 'ARS')} (antes {monto(precio, servicio?.currency ?? 'ARS')}).</span>}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Desde (opcional)</span>
              <ElegirFecha value={desde} onChange={setDesde} borrable placeholder="Desde hoy" aria-label="Desde" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Hasta (opcional)</span>
              <ElegirFecha value={hasta} onChange={setHasta} borrable placeholder="Sin fin" aria-label="Hasta" />
            </label>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Solo algunos días (opcional)</span>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setDias((ds) => (ds.includes(x) ? ds.filter((y) => y !== x) : [...ds, x]))}
                  className={pastilla(dias.includes(x), 'min-w-10')}
                  aria-pressed={dias.includes(x)}
                >
                  {DIAS_CORTOS[x]}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Etiqueta (opcional)</span>
            <Input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} maxLength={24} placeholder='Ej: "Promo de primavera". Si no, dice "-20 %"' />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!valido || guardando}
              onClick={() =>
                guardar({ tipo, valor: n, desde: desde || null, hasta: hasta || null, dias: dias.length && dias.length < 7 ? dias : null, etiqueta: etiqueta.trim() || null })
              }
            >
              {guardando ? 'Guardando…' : 'Guardar promo'}
            </Button>
            {actual && (
              <Button variant="ghost" className="text-rojo" disabled={guardando} onClick={() => guardar(null)}>
                Sacar la promo
              </Button>
            )}
          </div>
          {/* CV-18: avisar a los clientes, a mano (estados, Instagram, difusión): el texto listo con el link */}
          {actual && link && servicio && (
            <div className="flex flex-col gap-2 border-t border-line-soft pt-4" data-compartir-promo>
              <p className="text-sm font-medium">Contale a tus clientes</p>
              <p className="text-2xs text-ink-soft">El texto con el link, para tus estados, Instagram o tu lista de difusión.</p>
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onClick={async () => {
                  const cuando = cuandoVale(actual);
                  const enVez = actual.tipo === 'precio' || precio ? ` ${monto(actual.tipo === 'precio' ? actual.valor : Math.round(precio * (1 - actual.valor / 100)), 'ARS')} en vez de ${monto(precio, 'ARS')}` : '';
                  const texto = `${actual.etiqueta?.trim() || 'Promo'} en ${servicio.name}:${enVez}${cuando ? ` (${cuando})` : ''}. ${(servicio.cupo ?? 1) > 1 ? 'Anotate acá' : 'Sacá tu turno acá'}: ${link.replace(/\/$/, '')}/${servicio.slug ?? ''}`.replace(/\/$/, '');
                  try {
                    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text: texto });
                    else {
                      await navigator.clipboard.writeText(texto);
                      toast.success('Texto copiado: pegalo donde quieras');
                    }
                  } catch {
                    /* cerró el menú de compartir */
                  }
                }}
                data-compartir-promo-boton
              >
                <Share2 /> Compartir la promo
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
