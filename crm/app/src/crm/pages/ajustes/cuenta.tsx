import { useEffect, useRef, useState } from 'react';
import { Bell, Camera, CreditCard, ShieldCheck, User } from '@/components/iconos';
import { BarraDePestanas, usePestana, type Pestana } from '@/components/halyon/pestanas';
import { achicarFoto } from '@/crm/lib/achicar-foto';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { Avatar, ROL_NOMBRE, useYo } from '@/crm/layout/components/user-menu';
import { toast } from 'sonner';
import { hoyApi, yoApi } from '@/lib/crm-api';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CalendarioEnCelular } from './calendario-celular';
import { EmpresasPropias } from './empresas-propias';
import { MiPlan } from './mi-plan';
import { Notificaciones } from './notificaciones';
import { SeguridadDeCuenta } from './seguridad';
import { Bloque } from './piezas';

/**
 * Configuración → Mi cuenta (FB-G1): los datos de la persona (nombre,
 * teléfono) y lo que se ve de ella (mail, rol, empresa). 10/10 (Maxi): el
 * plan y la facturación pasaron de Empresa a acá, solo para el dueño, y el
 * calendario del celular a Conexiones (quien no ve Conexiones lo tiene abajo
 * de Mis datos). El tema y cerrar sesión, en el menú de la persona (arriba).
 */
type PestanaCuenta = 'datos' | 'seguridad' | 'avisos' | 'plan';
const PESTANAS_BASE: Pestana<PestanaCuenta>[] = [
  { id: 'datos', nombre: 'Mis datos', icono: User },
  { id: 'seguridad', nombre: 'Seguridad', icono: ShieldCheck },
  { id: 'avisos', nombre: 'Avisos', icono: Bell },
];
const PESTANA_PLAN: Pestana<PestanaCuenta> = { id: 'plan', nombre: 'Plan', icono: CreditCard };

export function Cuenta() {
  const { me, role, workspace, soporte } = useWorkspace();
  const [nombre, setNombre] = useState(me?.name ?? '');
  const [telefono, setTelefono] = useState(me?.telefono ?? '');
  const [guardando, setGuardando] = useState(false);

  // CV-65: en pestañas. Los links viejos (?seccion=notificaciones, ?ir=seguridad) abren la suya
  const pestanas = role === 'owner' ? [...PESTANAS_BASE, PESTANA_PLAN] : PESTANAS_BASE;
  const [pestana, irA] = usePestana(pestanas);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('seccion') === 'notificaciones') irA('avisos');
    else if (p.get('ir') === 'seguridad') irA('seguridad');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setNombre(me?.name ?? '');
    setTelefono(me?.telefono ?? '');
  }, [me?.name, me?.telefono]);

  const cambio = nombre.trim() !== (me?.name ?? '') || telefono.trim() !== (me?.telefono ?? '');

  return (
    <div className="flex flex-col gap-5">
      <BarraDePestanas pestanas={pestanas} actual={pestana} onCambio={irA} etiqueta="Mi cuenta" />
      {pestana === 'datos' && (
      <Bloque titulo="Tus datos" ayuda="Así te ve el equipo. El teléfono sirve para que te ubiquen y, más adelante, para los avisos.">
        <TuFoto />
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setGuardando(true);
            try {
              await yoApi.cambiar({ name: nombre.trim(), telefono: telefono.trim() || null });
              invalidateWorkspaceCache();
              toast.success('Tus datos quedaron guardados');
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Tu nombre</span>
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Cómo te ven en el equipo" maxLength={80} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Tu teléfono</span>
              <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Ej: 249 400-0123" inputMode="tel" maxLength={40} />
            </label>
          </div>
          <Button type="submit" className="self-start" disabled={guardando || !nombre.trim() || !cambio}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
        <dl className="grid gap-3 border-t border-line-soft pt-4 text-sm sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-2xs text-ink-soft">Mail (con el que entrás)</dt>
            <dd className="truncate">{me?.email}</dd>
          </div>
          <div>
            <dt className="text-2xs text-ink-soft">Rol</dt>
            <dd>{me?.rol_nombre ?? (role ? ROL_NOMBRE[role] : '')}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-2xs text-ink-soft">Empresa</dt>
            <dd className="truncate">{workspace?.commercial_name || workspace?.name}</dd>
          </div>
        </dl>
        <p className="text-2xs text-ink-soft">Para cambiar el mail, pedíselo a quien administra el CRM. El tema (claro u oscuro) y cerrar sesión están en tu menú, arriba.</p>
      </Bloque>
      )}
      {pestana === 'datos' && <PlataEnHoy />}
      {pestana === 'datos' && role !== 'owner' && role !== 'admin' && <CalendarioEnCelular />}

      {/* La seguridad es de quien entra: como soporte (también en una demo) es la de la cuenta de Halyon, en Super Admin */}
      {pestana === 'seguridad' &&
        (soporte ? (
          <p className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 text-2sm text-ink-soft sm:p-6">
            Estás como soporte: tu contraseña y tu verificación en dos pasos están en Super Admin → Mi seguridad.
          </p>
        ) : (
          <SeguridadDeCuenta />
        ))}

      {pestana === 'avisos' && <Notificaciones />}

      {/* Plan y facturación: solo el dueño (4 bis del plan de obra) */}
      {pestana === 'plan' && <MiPlan />}
      {pestana === 'plan' && <EmpresasPropias />}
    </div>
  );
}

/** CV-42: la foto de perfil, aunque no se entre con Google. */
function TuFoto() {
  const { nombre, foto } = useYo();
  const { me } = useWorkspace();
  const [subiendo, setSubiendo] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function guardar(nueva: string | null) {
    setSubiendo(true);
    try {
      await yoApi.foto(nueva);
      invalidateWorkspaceCache();
      toast.success(nueva ? 'Foto guardada' : 'Foto sacada');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSubiendo(false);
    }
  }
  return (
    <div className="mb-4 flex items-center gap-3" data-tu-foto>
      <Avatar nombre={nombre} foto={foto} className="size-14 text-lg" />
      <div className="flex flex-col gap-1.5">
        <span className="text-2sm font-medium">Tu foto</span>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={subiendo} onClick={() => input.current?.click()}>
            <Camera /> {subiendo ? 'Guardando…' : me?.avatar_url ? 'Cambiar' : 'Subir una foto'}
          </Button>
          {me?.avatar_url && (
            <Button type="button" size="sm" variant="ghost" disabled={subiendo} onClick={() => guardar(null)}>
              Sacar
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const archivo = e.target.files?.[0];
            e.target.value = '';
            if (!archivo) return;
            try {
              await guardar(await achicarFoto(archivo));
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
          data-subir-foto
        />
      </div>
    </div>
  );
}

/**
 * CV-72 (decisión de Maxi del 04/10): cada persona que puede ver los montos
 * elige si la plata aparece en su Hoy. Es solo suya; quien no tiene el
 * permiso de montos no la ve nunca (la API no se la manda) y no ve esto.
 */
function PlataEnHoy() {
  const [estado, setEstado] = useState<{ permiso: boolean; mostrar: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    hoyApi
      .preferencias()
      .then((r) => setEstado(r.plata))
      .catch(() => setEstado(null));
  }, []);
  if (!estado?.permiso) return null;
  return (
    <Bloque titulo="Tu pantalla Hoy" ayuda="Lo que ves al entrar. La plata es solo para quien tiene permiso de ver montos; acá elegís si la querés ver en Hoy (por ejemplo, si atendés con la pantalla a la vista).">
      <label className="flex items-center justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">Mostrar la plata en Hoy</span>
          <span className="text-2xs text-ink-soft">Lo que entra hoy y lo facturado o ganado en la semana. Solo cambia tu Hoy.</span>
        </span>
        <Switch
          checked={estado.mostrar}
          disabled={guardando}
          aria-label="Mostrar la plata en Hoy"
          onCheckedChange={async (v) => {
            setGuardando(true);
            const antes = estado;
            setEstado({ ...estado, mostrar: v });
            try {
              const r = await hoyApi.cambiarPreferencias({ plata: v });
              setEstado(r.plata);
              toast.success(v ? 'La plata se ve en Hoy' : 'La plata ya no se ve en Hoy');
            } catch (err) {
              setEstado(antes);
              toast.error((err as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        />
      </label>
    </Bloque>
  );
}
