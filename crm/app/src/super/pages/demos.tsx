/**
 * Super Admin → Demos para clientes (05/10, Maxi): una empresa demo por rubro
 * para mostrar Halyon en una reunión. "Volver a cero" la deja como el primer
 * día (borra lo que se tocó: charlas nuevas, personas agregadas, cambios) con
 * las fechas corridas a hoy.
 */
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, RotateCcw } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { demosApi, type DemoCliente } from '@/lib/crm-api';
import { preguntar } from '@/lib/preguntar';
import { Button } from '@/components/ui/button';
import { Bloque, ROL, Titulo } from './comun';
import { MARCA } from '@/lib/marca';

const fecha = (iso: string) => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export function Demos() {
  const [demos, setDemos] = useState<DemoCliente[] | null>(null);
  const [conContrasena, setConContrasena] = useState(true);
  const [otras, setOtras] = useState<{ id: string; nombre: string; archivada: boolean }[]>([]);
  const [armando, setArmando] = useState<string | null>(null);

  const cargar = useCallback(() => {
    demosApi
      .listar()
      .then((r) => {
        setDemos(r.demos);
        setConContrasena(r.con_contrasena);
        setOtras(r.otras ?? []);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);
  useEffect(cargar, [cargar]);

  async function armar(d: DemoCliente) {
    if (
      d.armado &&
      !(await preguntar(`Se borra todo lo que se hizo en ${d.nombre} (charlas nuevas, personas agregadas, cambios) y queda como el primer día, con las fechas de hoy.`, {
        titulo: '¿Volver el demo a cero?',
        si: 'Volver a cero',
      }))
    )
      return;
    setArmando(d.clave);
    try {
      await demosApi.armar(d.clave);
      toast.success(d.armado ? `${d.nombre} quedó como nuevo` : `${d.nombre} está listo`);
      cargar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setArmando(null);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-demos>
      <Titulo bajada={`Empresas inventadas para mostrar ${MARCA.nombre} en una reunión. Nada de lo que pasa adentro sale afuera: los mensajes no le llegan a nadie.`}>Demos para clientes</Titulo>
      {!conContrasena && (
        <p className="rounded-lg border border-ambar/30 bg-ambar-bg px-3 py-2 text-2sm text-ambar">
          Falta la contraseña de los demos en el servidor: las personas del demo no van a poder entrar con mail y contraseña.
        </p>
      )}
      {!demos && (
        <p className="flex items-center gap-2 text-2sm text-ink-soft">
          <Loader2 className="size-4 animate-spin" /> Cargando…
        </p>
      )}
      {demos?.map((d) => (
        <Bloque
          key={d.clave}
          titulo={`${d.nombre} · ${d.rubro}`}
          ayuda={d.armado ? (d.armado_at ? `Armado el ${fecha(d.armado_at)}` : 'Armado') : 'Todavía no está creado'}
          accion={
            <Button size="sm" variant={d.armado ? 'outline' : 'primary'} disabled={!!armando} onClick={() => armar(d)} data-armar-demo={d.clave}>
              {armando === d.clave ? <Loader2 className="animate-spin" /> : <RotateCcw />}
              {armando === d.clave ? 'Armando… (unos 20 segundos)' : d.armado ? 'Volver a cero' : 'Crear el demo'}
            </Button>
          }
        >
          <ul className="flex flex-col divide-y divide-line-soft text-2sm">
            {d.equipo.map((p) => (
              <li key={p.email} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
                <span className="font-medium">
                  {p.nombre} <span className="font-normal text-ink-soft">· {ROL[p.rol] ?? p.rol}</span>
                </span>
                <span className="text-ink-soft">{p.email}</span>
                <span className="w-full text-2xs text-ink-faint">{p.para}</span>
              </li>
            ))}
          </ul>
          {(
            <div className="flex flex-wrap gap-2">
              {d.armado && (
                <Button size="sm" variant="ghost" asChild>
                  <Link to={`/super/empresas/${d.id}`}>Ver la empresa</Link>
                </Button>
              )}
              {d.armado && d.pagina && (
                <Button size="sm" variant="ghost" asChild>
                  <a href={d.pagina} target="_blank" rel="noopener noreferrer">
                    Su página pública <ExternalLink />
                  </a>
                </Button>
              )}
            </div>
          )}
        </Bloque>
      ))}
      {otras.length > 0 && (
        <Bloque titulo="Demos de antes" ayuda="Las empresas demo que se armaron antes de estas. No salen en Empresas: desde acá podés entrar a cada una para archivarla o eliminarla.">
          <ul className="flex flex-col divide-y divide-line-soft text-2sm">
            {otras.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-4 py-2">
                <span>
                  {o.nombre}
                  {o.archivada && <span className="text-ink-soft"> · archivada</span>}
                </span>
                <Button size="sm" variant="ghost" asChild>
                  <Link to={`/super/empresas/${o.id}`}>Ver</Link>
                </Button>
              </li>
            ))}
          </ul>
        </Bloque>
      )}
    </div>
  );
}
