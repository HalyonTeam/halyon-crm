/**
 * Configuración → Equipo y permisos → Roles y permisos (FB-G3, FB-G4, CF1): por cada rol, qué ve y qué puede
 * hacer en cada sección (no la ve · solo mira · puede cambiar), sus permisos
 * (montos, reportes, importar, asistente) y los roles propios con nombre.
 * Dueños y administradores ven todo. La API lo cumple en cada pedido.
 */
import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { Plus, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { useTextos } from '@/crm/lib/rubro';
import { invalidateWorkspaceCache } from '@/crm/hooks/use-workspace';
import { rolesApi, teamApi, type NivelAcceso, type RolConAccesos, type SeccionAcceso } from '@/lib/crm-api';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Chip } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { Bloque, Fila } from './piezas';
import { selectNativo } from './estilos';

type Datos = Awaited<ReturnType<typeof rolesApi.list>>;

const NIVELES: { id: NivelAcceso; nombre: string }[] = [
  { id: 'no', nombre: 'No la ve' },
  { id: 'ver', nombre: 'Solo mira' },
  { id: 'editar', nombre: 'Puede cambiar' },
];

/** Selector de tres opciones por sección. */
function Nivel({ valor, onCambio, deshabilitado, etiqueta }: { valor: NivelAcceso; onCambio: (v: NivelAcceso) => void; deshabilitado?: boolean; etiqueta: string }) {
  return (
    // Igual que Segmentado (components/halyon/pestanas.tsx), que todavía no se puede deshabilitar mientras guarda
    <div className="flex h-9 shrink-0 gap-0.5 rounded-full bg-caja-2 p-1" role="radiogroup" aria-label={etiqueta}>
      {NIVELES.map((n) => (
        <button
          key={n.id}
          type="button"
          role="radio"
          aria-checked={valor === n.id}
          disabled={deshabilitado}
          onClick={() => valor !== n.id && onCambio(n.id)}
          className={cn(
            'flex h-7 items-center rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 disabled:opacity-60',
            valor === n.id ? cn('segmento-elegido', n.id === 'no' && '!text-rojo') : 'text-ink-soft hover:text-ink',
          )}
        >
          {n.nombre}
        </button>
      ))}
    </div>
  );
}

function FichaRol({ rol, datos, onCambio }: { rol: RolConAccesos; datos: Datos; onCambio: () => void }) {
  const t = useTextos();
  const [trabajando, setTrabajando] = useState(false);
  const [nombre, setNombre] = useState(rol.nombre);
  // Los nombres de las secciones, con los del rubro (Consultas, Propiedades…)
  const nombreSeccion = (id: SeccionAcceso, n: string) => (id === 'embudo' ? t.embudo : id === 'proyectos' ? t.proyectos : id === 'contactos' ? t.contactos : n);

  async function cambiar(b: Parameters<typeof rolesApi.cambiar>[1], aviso: string) {
    setTrabajando(true);
    try {
      await rolesApi.cambiar(rol.id, b);
      invalidateWorkspaceCache();
      toast.success(aviso);
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <li className="flex flex-col gap-4 border-t border-line-soft pt-5 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        {rol.propio ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (nombre.trim() && nombre.trim() !== rol.nombre) cambiar({ nombre: nombre.trim() }, 'Nombre guardado');
            }}
          >
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} className="w-48 text-base font-semibold" aria-label="Nombre del rol" />
            {nombre.trim() !== rol.nombre && (
              <Button type="submit" size="sm" variant="outline" disabled={trabajando}>
                Guardar
              </Button>
            )}
          </form>
        ) : (
          <p className="text-base font-semibold">{rol.nombre}</p>
        )}
        {rol.propio && <Chip>Propio</Chip>}
        <span className="text-2xs text-ink-soft">{plural(rol.personas, 'persona', 'personas')}</span>
        {rol.propio && (
          <Button
            size="icon"
            variant="ghost"
            className="ms-auto"
            aria-label={`Borrar el rol ${rol.nombre}`}
            onClick={async () => {
              if (!await preguntar(`¿Borrar el rol ${rol.nombre}? ${rol.personas ? 'Quienes lo tienen vuelven a su rol de base.' : ''}`)) return;
              try {
                await rolesApi.borrar(rol.id);
                toast.success('Rol borrado');
                onCambio();
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
      <p className="-mt-2 text-2sm text-ink-soft">{rol.ayuda}</p>
      {rol.ajustable ? (
        <>
          <ul className="flex flex-col divide-y divide-line-soft">
            {datos.secciones.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm">{nombreSeccion(s.id, s.nombre)}</span>
                <Nivel
                  etiqueta={`${nombreSeccion(s.id, s.nombre)} para ${rol.nombre}`}
                  valor={rol.secciones[s.id]}
                  deshabilitado={trabajando}
                  onCambio={(v) => cambiar({ secciones: { [s.id]: v } }, `${rol.nombre}: ${nombreSeccion(s.id, s.nombre)} guardado`)}
                />
              </li>
            ))}
          </ul>
          <details className="group">
            <summary className="cursor-pointer text-2sm font-medium text-ink-soft hover:text-ink">Permisos especiales</summary>
            <div className="mt-3 flex flex-col gap-3">
              {datos.permisos.map((p) => (
                <Fila key={p.id} titulo={p.nombre} ayuda={p.ayuda}>
                  <Switch
                    checked={!!rol.permisos[p.id]}
                    disabled={trabajando}
                    onCheckedChange={(v) => cambiar({ permisos: { [p.id]: v } }, 'Permiso guardado')}
                    aria-label={`${p.nombre} para ${rol.nombre}`}
                  />
                </Fila>
              ))}
            </div>
          </details>
        </>
      ) : (
        <p className="text-2sm text-ink-soft">Ve y puede cambiar todo.</p>
      )}
    </li>
  );
}

export function Roles() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [nuevo, setNuevo] = useState('');
  const [base, setBase] = useState<'vendedor' | 'operador' | 'viewer'>('vendedor');
  const cargar = useCallback(() => {
    rolesApi
      .list()
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  useEffect(cargar, [cargar]);

  if (!datos) return <Skeleton className="h-96 w-full rounded-xl" />;
  const deSiempre = datos.roles.filter((r) => !r.propio);
  const propios = datos.roles.filter((r) => r.propio);
  const nombreDe = (id: string) => datos.roles.find((r) => r.id === id)?.nombre ?? id;

  return (
    <div className="flex flex-col gap-5">
      <Bloque titulo="Qué ve cada rol" ayuda="Por cada sección: si no la ve, si solo mira o si puede cambiar. Vale para toda la empresa y el CRM lo cumple aunque alguien busque la forma de entrar.">
        <ul className="flex flex-col gap-5">
          {deSiempre.map((r) => (
            <FichaRol key={`${r.id}-${JSON.stringify(r.secciones)}-${JSON.stringify(r.permisos)}`} rol={r} datos={datos} onCambio={cargar} />
          ))}
        </ul>
      </Bloque>

      <Bloque titulo="Roles propios" ayuda="Creá un rol con su nombre (por ejemplo, Cadete o Recepción de la tarde) y elegí qué ve. Se asigna en la pestaña Personas.">
        {propios.length > 0 && (
          <ul className="flex flex-col gap-5">
            {propios.map((r) => (
              <FichaRol key={`${r.id}-${r.nombre}-${JSON.stringify(r.secciones)}-${JSON.stringify(r.permisos)}`} rol={r} datos={datos} onCambio={cargar} />
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await rolesApi.crear({ nombre: nuevo.trim(), base });
              setNuevo('');
              toast.success('Rol creado: elegí qué ve cada sección');
              cargar();
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          <Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Nombre del rol nuevo" maxLength={40} className="w-56" aria-label="Nombre del rol nuevo" />
          <label className="flex items-center gap-1.5 text-2sm text-ink-soft">
            parecido a
            <select value={base} onChange={(e) => setBase(e.target.value as typeof base)} className={selectNativo} aria-label="Rol de base">
              {(['vendedor', 'operador', 'viewer'] as const).map((b) => (
                <option key={b} value={b}>
                  {nombreDe(b)}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={nuevo.trim().length < 2}>
            <Plus /> Crear rol
          </Button>
        </form>
      </Bloque>

      <Bloque titulo={`Qué ven las personas de ${nombreDe('vendedor').toLowerCase()} y ${nombreDe('operador').toLowerCase()}`} ayuda="Todo lo de la empresa, o solo lo suyo: lo que tienen asignado y lo que no tiene a nadie.">
        <Segmentado
          etiqueta="Qué ven"
          opciones={[
            { id: 'todo', nombre: 'Todo' },
            { id: 'lo_suyo', nombre: 'Solo lo suyo' },
          ]}
          actual={datos.vendedor_ve}
          onCambio={async (id) => {
            try {
              await teamApi.cambiarVisibilidad(id);
              toast.success('Guardado');
              cargar();
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        />
      </Bloque>
    </div>
  );
}
