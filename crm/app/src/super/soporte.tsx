/**
 * Panel de soporte (CV-19): la vista de una persona "Soporte de Halyon". Solo
 * Empresas y "Entrar": sin planes, alta de empresas, catálogo ni el Equipo de
 * Halyon. Con "Solo demos", la lista trae solo las empresas demo (la API lo
 * decide y lo vuelve a revisar en cada pedido). Adentro de una empresa rigen
 * las reglas del modo soporte; "Salir" vuelve acá.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Building2, FlaskConical, LifeBuoy, LogOut, Search, ShieldCheck } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { colores } from '@/lib/color-marca';
import { cambiarSoporte, soporteActivo, soporteApi, type EmpresaSoporte } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';
import { HalyonFirma } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { entrarComoSoporte, MarcaDemo, NOMBRE_PLANTILLA } from './pages/comun';

type Yo = Awaited<ReturnType<typeof soporteApi.yo>>;

function Logo({ e }: { e: EmpresaSoporte }) {
  return e.logo_url ? (
    <img src={e.logo_url} alt="" className="size-10 shrink-0 rounded-md border border-line-soft object-contain" />
  ) : (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-md text-base font-semibold" style={{ background: colores(e.color).fondo, color: colores(e.color).texto }}>
      {e.nombre.charAt(0)}
    </span>
  );
}

function Entrar({ e }: { e: EmpresaSoporte }) {
  const [entrando, setEntrando] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={entrando}
      data-entrar-soporte={e.id}
      aria-label={`Entrar como soporte a ${e.nombre}`}
      onClick={async () => {
        setEntrando(true);
        try {
          await entrarComoSoporte(e.id, '/soporte');
        } catch (err) {
          toast.error((err as Error).message);
          setEntrando(false);
        }
      }}
    >
      <LifeBuoy /> Entrar
    </Button>
  );
}

export default function PanelSoporte() {
  const { user, signOut } = useAuth();
  const [yo, setYo] = useState<Yo | null>(null);
  const [empresas, setEmpresas] = useState<EmpresaSoporte[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = `Panel de soporte · ${MARCA.nombreCorto}`;
    // Si quedó una empresa abierta como soporte en esta pestaña, se cierra (y queda en la auditoría)
    const abierta = soporteActivo();
    if (abierta) {
      cambiarSoporte(null);
      void soporteApi.salir(abierta.id).catch(() => {});
    }
    soporteApi
      .yo()
      .then((r) => {
        setYo(r);
        if (!r.rol) return;
        return soporteApi.empresas().then((e) => setEmpresas(e.empresas));
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (empresas ?? []).filter((e) => !q || e.nombre.toLowerCase().includes(q) || (e.ciudad ?? '').toLowerCase().includes(q));
  }, [empresas, buscar]);

  const sinPermiso = yo && !yo.rol;

  return (
    <div className="flex min-h-dvh flex-col bg-paper" data-panel-soporte>
      <header className="sticky top-0 z-20 border-b border-line-soft bg-paper/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <LifeBuoy className="size-5 text-ambar" strokeWidth={1.8} />
            <span className="text-base font-semibold">Panel de soporte</span>
          </div>
          <div className="ms-auto flex items-center gap-4">
            {yo?.rol === 'super' && (
              <Link to="/super/empresas" className="inline-flex items-center gap-1.5 text-2sm text-ink-soft hover:text-ink">
                <ShieldCheck className="size-4" /> Super Admin
              </Link>
            )}
            {yo?.tiene_empresa && (
              <Link to="/crm/hoy" className="inline-flex items-center gap-1.5 text-2sm text-ink-soft hover:text-ink" data-volver-crm>
                <ArrowLeft className="size-4" /> Volver a mi CRM
              </Link>
            )}
            {user?.email && <span className="hidden text-2xs text-ink-faint sm:inline">{user.email}</span>}
            <button
              type="button"
              onClick={async () => {
                await signOut();
                window.location.assign('/login');
              }}
              className="inline-flex items-center gap-1.5 text-2sm text-ink-soft hover:text-ink"
              data-cerrar-sesion
            >
              <LogOut className="size-4" /> Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-4 px-4 py-6 sm:px-6 lg:py-8">
        {error ? (
          <Vacio icon={LifeBuoy} titulo="No pudimos cargar el panel" texto={error} />
        ) : sinPermiso ? (
          <Vacio icon={LifeBuoy} titulo="Esto es solo para el equipo de soporte" texto={`Si tendrías que tenerlo, pedíselo a ${MARCA.nombreCorto}.`} />
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-[-0.01em]">Empresas</h1>
                <p className="text-2sm text-ink-soft">Tocá “Entrar” para trabajar adentro como soporte. Todo lo que hagas queda registrado a tu nombre.</p>
              </div>
              {yo?.solo_demos && (
                <Chip tono="azul">
                  <FlaskConical className="size-3.5" strokeWidth={2} /> Solo empresas demo
                </Chip>
              )}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-faint" />
              <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar empresa" className="w-full rounded-full border-transparent bg-caja-2 hover:bg-presionado/70 focus:bg-panel ps-8" aria-label="Buscar empresa" />
            </div>
            {!empresas ? (
              <Skeleton className="h-48 w-full rounded-xl" />
            ) : !lista.length ? (
              <Vacio icon={Building2} titulo={empresas.length ? 'Ninguna empresa con ese nombre' : 'Todavía no hay empresas para entrar'} />
            ) : (
              <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
                {lista.map((e) => (
                  <li key={e.id} className={cn('flex items-center gap-3 px-4 py-3', e.suspendida && 'opacity-70')} data-empresa-soporte={e.id}>
                    <Logo e={e} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-semibold">{e.nombre}</span>
                      <span className="truncate text-2xs text-ink-soft">{[e.plantillas.map((p) => NOMBRE_PLANTILLA[p] ?? p).join(' + '), e.ciudad, e.suspendida ? 'suspendida' : null].filter(Boolean).join(' · ')}</span>
                      {e.demo && <MarcaDemo className="mt-1 self-start" />}
                    </span>
                    <Entrar e={e} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
      <footer className="mx-auto w-full max-w-[960px] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
        <HalyonFirma />
      </footer>
    </div>
  );
}
