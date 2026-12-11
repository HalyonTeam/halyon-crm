import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { NOMBRE_ROL as NOMBRES_DE_SIEMPRE } from '@/crm/lib/roles';
import { Link } from 'react-router-dom';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Avatar } from '@/crm/layout/components/user-menu';
import { ChevronDown, Copy, MailPlus, ShieldCheck, Trash2, UserCheck, UserX } from '@/components/iconos';
import { MARCA } from '@/lib/marca';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { toast } from 'sonner';
import {
  rolesApi,
  teamApi,
  type ApiPendingSignup,
  type ApiTeamMember,
  type RolDelRubro,
  type TeamRole,
} from '@/lib/crm-api';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { hace } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip } from '@/components/halyon/piezas';
import { Switch } from '@/components/ui/switch';
import { selectNativo } from './estilos';
import { Bloque, Fila } from './piezas';

/** Nombres de siempre, por si los del rubro todavía no llegaron. */
const NOMBRE_ROL: Record<string, string> = NOMBRES_DE_SIEMPRE;

/** Los roles con los nombres del rubro de la empresa (P24) y los propios (FB-G4). */
function useRoles() {
  const [roles, setRoles] = useState<RolDelRubro[] | null>(null);
  const [propios, setPropios] = useState<{ id: string; nombre: string; ayuda: string }[]>([]);
  useEffect(() => {
    teamApi
      .roles()
      .then(setRoles)
      .catch(() => setRoles(null));
    rolesApi
      .list()
      .then((r) => setPropios(r.roles.filter((x) => x.propio).map((x) => ({ id: x.id, nombre: x.nombre, ayuda: x.ayuda }))))
      .catch(() => setPropios([]));
  }, []);
  const nombre = (id: string) => roles?.find((r) => r.id === id)?.nombre ?? NOMBRE_ROL[id] ?? id;
  return { roles, propios, nombre };
}

const rolesDe = (m: ApiTeamMember): TeamRole[] => (m.roles?.length ? m.roles : [m.role]);
type RolPropio = { id: string; nombre: string; ayuda: string };

/**
 * Invitar (CV-40): un modelo simple. Mail y nombre, un perfil (el básico del
 * rubro, "A medida" o Dueño) y, aparte, si atiende clientes.
 */
function Invitar({
  onInvitado,
  roles,
  propios,
  daTurnos,
  sinCuenta,
  esDuenio,
  onVerRoles,
}: {
  onInvitado: () => void;
  roles: RolDelRubro[] | null;
  propios: RolPropio[];
  daTurnos: boolean;
  sinCuenta: { id: string; nombre: string }[];
  esDuenio: boolean;
  onVerRoles?: () => void;
}) {
  const [mail, setMail] = useState('');
  const [nombre, setNombre] = useState('');
  const [perfil, setPerfil] = useState<'basico' | 'medida' | 'owner'>('basico');
  const [medida, setMedida] = useState<string>('admin');
  const [atiende, setAtiende] = useState(false);
  const [personaId, setPersonaId] = useState('');
  const [enviando, setEnviando] = useState(false);
  const rol = (id: string) => roles?.find((r) => r.id === id);
  const basico = rol('vendedor');
  const opcionesMedida: { id: string; nombre: string; ayuda: string }[] = [
    { id: 'admin', nombre: rol('admin')?.nombre ?? 'Administración', ayuda: rol('admin')?.ayuda ?? 'Todo menos el plan y los dueños.' },
    { id: 'operador', nombre: rol('operador')?.nombre ?? 'Operación', ayuda: rol('operador')?.ayuda ?? '' },
    { id: 'viewer', nombre: rol('viewer')?.nombre ?? 'Solo lectura', ayuda: rol('viewer')?.ayuda ?? 'Ve, pero no cambia nada.' },
    ...propios.map((r) => ({ id: r.id, nombre: r.nombre, ayuda: r.ayuda })),
  ];
  const elegidaMedida = opcionesMedida.find((o) => o.id === medida);
  return (
    <form
      className="flex flex-col gap-4 border-t border-line-soft pt-4"
      data-invitar
      onSubmit={async (e) => {
        e.preventDefault();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.trim())) return toast.error('Revisá el mail');
        setEnviando(true);
        try {
          const quePerfil =
            perfil === 'owner'
              ? { roles: ['owner'] as TeamRole[] }
              : perfil === 'basico'
                ? { roles: ['vendedor'] as TeamRole[] }
                : ['admin', 'operador', 'viewer'].includes(medida)
                  ? { roles: [medida as TeamRole] }
                  : { rol_personalizado: medida };
          await teamApi.invite({
            email: mail.trim().toLowerCase(),
            name: nombre.trim() || undefined,
            ...quePerfil,
            ...(daTurnos ? { atiende, ...(atiende && personaId ? { persona_id: personaId } : {}) } : {}),
          });
          toast.success(`Invitación lista. A ${mail.trim()} le llega un mail para crear su contraseña (o entra con Google).`);
          setMail('');
          setNombre('');
          setPersonaId('');
          onInvitado();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setEnviando(false);
        }
      }}
    >
      <h3 className="text-base font-semibold">Invitar a alguien</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={mail} onChange={(e) => setMail(e.target.value)} placeholder="Su mail (cualquiera, no hace falta Gmail)" type="email" aria-label="Mail" />
        <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Su nombre" aria-label="Nombre" />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-2sm font-medium">Qué puede hacer</legend>
        {basico && (
          <Opcion elegida={perfil === 'basico'} onElegir={() => setPerfil('basico')} titulo={basico.nombre} ayuda={basico.ayuda} />
        )}
        <Opcion elegida={perfil === 'medida'} onElegir={() => setPerfil('medida')} titulo="A medida" ayuda="Elegís un perfil armado o uno tuyo, donde decidís sección por sección qué ve y qué cambia.">
          {perfil === 'medida' && (
            <span className="mt-2 flex flex-col gap-1.5">
              <select value={medida} onChange={(e) => setMedida(e.target.value)} className={selectNativo} aria-label="Perfil a medida">
                {opcionesMedida.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nombre}
                  </option>
                ))}
              </select>
              {elegidaMedida?.ayuda && <span className="text-2xs text-ink-soft">{elegidaMedida.ayuda}</span>}
              {onVerRoles && (
                <button type="button" onClick={onVerRoles} className="self-start text-2xs font-medium underline underline-offset-2">
                  Armar un perfil nuevo
                </button>
              )}
            </span>
          )}
        </Opcion>
        {esDuenio && <Opcion elegida={perfil === 'owner'} onElegir={() => setPerfil('owner')} titulo="Dueño" ayuda="Todo, también el plan, las conexiones y el equipo." />}
      </fieldset>

      {daTurnos && (
        <div className="flex flex-col gap-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" checked={atiende} onChange={(e) => setAtiende(e.target.checked)} className="mt-1 accent-[var(--ink)]" data-atiende />
            <span>
              <span className="font-medium">Atiende clientes</span>
              <span className="block text-2sm text-ink-soft">Aparece en tu página y en la agenda, con sus horarios. Va aparte de lo que puede hacer.</span>
            </span>
          </label>
          {atiende && sinCuenta.length > 0 && (
            <label className="ms-6 flex flex-wrap items-center gap-2 text-2sm">
              <span className="text-ink-soft">¿Es alguien que ya atiende?</span>
              <select
                value={personaId}
                onChange={(e) => {
                  setPersonaId(e.target.value);
                  const p = sinCuenta.find((x) => x.id === e.target.value);
                  if (p && !nombre.trim()) setNombre(p.nombre);
                }}
                className={selectNativo}
                aria-label="Quien ya atiende"
              >
                <option value="">No, es alguien nuevo</option>
                {sinCuenta.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} (con sus turnos y horarios)
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <Button type="submit" className="self-start" disabled={enviando || !mail.trim()}>
        <MailPlus /> {enviando ? 'Invitando…' : 'Invitar'}
      </Button>
    </form>
  );
}

/** Una opción de perfil (CV-40). */
function Opcion({ elegida, onElegir, titulo, ayuda, children }: { elegida: boolean; onElegir: () => void; titulo: string; ayuda: string; children?: React.ReactNode }) {
  return (
    <div className={cn('rounded-md border px-3 py-2.5', elegida ? 'opcion-elegida' : 'border-line-soft bg-sheet')}>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm">
        <input type="radio" checked={elegida} onChange={onElegir} className="mt-1 accent-[var(--ink)]" />
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{titulo}</span>
          <span className="text-2sm text-ink-soft">{ayuda}</span>
          {children}
        </span>
      </label>
    </div>
  );
}

/** CV-03: quienes atienden sin usar el CRM; se les puede dar acceso con su mail. */
function AtiendenSinCuenta({ lista, miembros, onCambio }: { lista: { id: string; nombre: string }[]; miembros: ApiTeamMember[]; onCambio: () => void }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const plano = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Si ya hay alguien del equipo con ese nombre (y que no atiende), seguramente es la misma persona
  const mismoDelEquipo = (nombre: string) => miembros.find((m) => !m.atiende && plano(m.name) && plano(m.name) === plano(nombre));
  const [mail, setMail] = useState('');
  const [enviando, setEnviando] = useState(false);
  return (
    <Bloque titulo="Atienden sin usar el CRM" ayuda="Están en tu página, pero no entran al CRM. Si querés que vean su agenda, dales acceso con su mail.">
      <ul className="flex flex-col divide-y divide-line-soft" data-sin-cuenta>
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0">
            <Avatar nombre={p.nombre} className="size-9" />
            <span className="min-w-[10rem] flex-1 text-sm font-medium">{p.nombre}</span>
            {mismoDelEquipo(p.nombre) && abierta !== p.id ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const m = mismoDelEquipo(p.nombre)!;
                    try {
                      await teamApi.atiende(m.id, true, p.id);
                      toast.success(`Listo: ${p.nombre} es ${m.name || m.email} del equipo, con sus turnos y horarios`);
                      onCambio();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                  data-unir-persona={p.id}
                >
                  <UserCheck /> Es {mismoDelEquipo(p.nombre)!.name} del equipo: unir
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAbierta(p.id)}>
                  Es otra persona
                </Button>
              </span>
            ) : abierta === p.id ? (
              <form
                className="flex w-full flex-wrap gap-2 sm:w-auto"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setEnviando(true);
                  try {
                    await teamApi.invite({ email: mail.trim().toLowerCase(), name: p.nombre, roles: ['operador'], atiende: true, persona_id: p.id });
                    toast.success(`Invitación lista para ${p.nombre}`);
                    setAbierta(null);
                    setMail('');
                    onCambio();
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setEnviando(false);
                  }
                }}
              >
                <Input value={mail} onChange={(e) => setMail(e.target.value)} type="email" placeholder={`Mail de ${p.nombre}`} className="w-56" aria-label={`Mail de ${p.nombre}`} />
                <Button type="submit" size="sm" disabled={enviando || !mail.trim()}>
                  Invitar
                </Button>
              </form>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setAbierta(p.id)}>
                <MailPlus /> Darle acceso al CRM
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Bloque>
  );
}

export function Equipo({ onVerRoles }: { onVerRoles?: () => void } = {}) {
  const { me, role } = useWorkspace();
  const { roles, propios, nombre: nombreRol } = useRoles();
  // Login nuevo: si el dueño pide la verificación en dos pasos a todo el equipo (apagado por defecto)
  const [exigir, setExigir] = useState<boolean | null>(null);
  // El nombre que se muestra: el rol propio, o sus roles de siempre
  const etiqueta = (m: ApiTeamMember) => propios.find((r) => r.id === m.rol_personalizado)?.nombre ?? rolesDe(m).map(nombreRol).join(' + ');
  const [miembros, setMiembros] = useState<ApiTeamMember[] | null>(null);
  const [pendientes, setPendientes] = useState<ApiPendingSignup[]>([]);
  const [sinCuenta, setSinCuenta] = useState<{ id: string; nombre: string }[]>([]);
  // CV-40: "Atiende clientes" solo donde hay turnos de a uno o clases (no en mesas)
  const { tipo } = useTipoNegocio();
  const { hasAppointments } = useWorkspaceFeatures();
  const daTurnos = hasAppointments && tipo !== 'gastronomia';

  const cargar = useCallback(async () => {
    try {
      const [lista, p] = await Promise.all([
        teamApi.listaConSeguridad(),
        teamApi.pendingSignups().catch(() => []),
      ]);
      const m = lista.members;
      setExigir(lista.seguridad?.exigir_dos_pasos ?? false);
      setMiembros(m.filter((x) => x.status !== 'inactivo'));
      setSinCuenta(lista.atienden_sin_cuenta ?? []);
      setPendientes(p.filter((x) => x.status === 'pending'));
    } catch (e) {
      toast.error((e as Error).message);
      setMiembros([]);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="flex flex-col gap-5">
      {pendientes.length > 0 && (
        <Bloque
          titulo="Quieren entrar"
          ayuda="Estas personas intentaron entrar pero no estaban invitadas."
        >
          <ul className="flex flex-col divide-y divide-line-soft">
            {pendientes.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center gap-3 py-3 first:pt-0"
              >
                <Avatar nombre={p.display_name || p.email} className="size-9" />
                {/* min-w: en el celular el nombre se queda con su fila y los botones bajan (si no, se aplastaba y se pisaban) */}
                <span className="min-w-[10rem] flex-1">
                  <span className="block truncate text-sm font-medium">
                    {p.display_name || p.email}
                  </span>
                  <span className="block text-2xs text-ink-soft">
                    {p.email} · {hace(p.last_attempt_at)}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await teamApi.approveSignup(p.id, 'vendedor');
                    toast.success('Ahora puede entrar');
                    cargar();
                  }}
                >
                  <UserCheck /> Dejar entrar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await teamApi.rejectSignup(p.id);
                    cargar();
                  }}
                >
                  <UserX /> Rechazar
                </Button>
              </li>
            ))}
          </ul>
        </Bloque>
      )}

      <Bloque
        titulo="Equipo"
        ayuda="Quiénes usan el CRM y qué puede hacer cada uno. Entran con su mail y su contraseña (la crean con el botón de la invitación) o con Google."
      >
        {miembros === null ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {miembros.map((m) => {
              const soyYo = m.id === me?.id;
              return (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center gap-3 py-3 first:pt-0"
                >
                  <Avatar nombre={m.name || m.email} foto={m.avatar_url} className="size-9" />
                  <span className="min-w-[10rem] flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{m.name || m.email}</span>
                      {soyYo && (
                        <span className="text-2xs font-normal text-ink-soft">
                          (vos)
                        </span>
                      )}
                      {m.status === 'pendiente' && (
                        <Chip tono="ambar">Todavía no entró</Chip>
                      )}
                      {m.dos_pasos && (
                        <span data-chip-dos-pasos className="inline-flex">
                          <Chip tono="verde">
                            <ShieldCheck className="size-3" /> Dos pasos
                          </Chip>
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-2xs text-ink-soft">
                      {m.email}
                    </span>
                    {/* CV-40: atiende clientes, aparte de lo que puede hacer */}
                    {daTurnos && (role === 'owner' || role === 'admin') && <AtiendeSwitch m={m} sinCuenta={sinCuenta} onCambio={cargar} />}
                    {/* CV-39: si se le perdió el mail, se lo reenvía o se le pasa el link para entrar */}
                    {m.status === 'pendiente' && (role === 'owner' || role === 'admin') && <InvitacionPendiente id={m.id} email={m.email} />}
                  </span>
                  {m.role === 'owner' || soyYo ? (
                    <span className="text-2sm text-ink-soft">
                      {etiqueta(m)}
                    </span>
                  ) : (
                    <>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="outline" aria-label={`Roles de ${m.name || m.email}`}>
                            {etiqueta(m)}
                            <ChevronDown className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72">
                          {(roles ?? []).filter((r) => r.id !== 'owner').map((r) => (
                            <DropdownMenuCheckboxItem
                              key={r.id}
                              checked={!m.rol_personalizado && rolesDe(m).includes(r.id)}
                              onSelect={(ev) => ev.preventDefault()}
                              onCheckedChange={async (marcado) => {
                                const nuevos = marcado ? [...rolesDe(m), r.id] : rolesDe(m).filter((x) => x !== r.id);
                                if (!nuevos.length) return toast.error('Tiene que tener al menos un rol');
                                try {
                                  await teamApi.updateRoles(m.id, nuevos);
                                  toast.success('Roles cambiados');
                                  cargar();
                                } catch (err) {
                                  toast.error((err as Error).message);
                                }
                              }}
                            >
                              <span className="flex flex-col">
                                <span>{r.nombre}</span>
                                <span className="text-2xs text-ink-soft">{r.ayuda}</span>
                              </span>
                            </DropdownMenuCheckboxItem>
                          ))}
                          {propios.length > 0 && <DropdownMenuSeparator />}
                          {propios.map((r) => (
                            <DropdownMenuCheckboxItem
                              key={r.id}
                              checked={m.rol_personalizado === r.id}
                              onSelect={(ev) => ev.preventDefault()}
                              onCheckedChange={async (marcado) => {
                                try {
                                  await teamApi.rolPropio(m.id, marcado ? r.id : null);
                                  toast.success(marcado ? `Ahora es ${r.nombre}` : 'Volvió a su rol de siempre');
                                  cargar();
                                } catch (err) {
                                  toast.error((err as Error).message);
                                }
                              }}
                            >
                              <span className="flex flex-col">
                                <span>{r.nombre}</span>
                                <span className="text-2xs text-ink-soft">Rol propio · {r.ayuda}</span>
                              </span>
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Sacar a ${m.name || m.email} del equipo`}
                        onClick={async () => {
                          if (
                            !await preguntar(
                              `¿Sacar a ${m.name || m.email}? Deja de poder entrar. Lo que hizo queda guardado.`,
                            )
                          )
                            return;
                          try {
                            await teamApi.remove(m.id);
                            toast.success('Listo, ya no puede entrar');
                            cargar();
                          } catch (err) {
                            toast.error((err as Error).message);
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Invitar onInvitado={cargar} roles={roles} propios={propios} daTurnos={daTurnos} sinCuenta={sinCuenta} esDuenio={role === 'owner'} onVerRoles={onVerRoles} />
      </Bloque>

      {daTurnos && sinCuenta.length > 0 && (role === 'owner' || role === 'admin') && <AtiendenSinCuenta lista={sinCuenta} miembros={miembros ?? []} onCambio={cargar} />}

      {role === 'owner' && exigir !== null && (
        <Bloque titulo="Seguridad del equipo" ayuda="Cada persona puede prender la verificación en dos pasos en Mi cuenta → Seguridad. Acá ves quién la tiene (el sello Dos pasos) y, si querés, se la pedís a todos.">
          <Fila
            titulo="Pedir la verificación en dos pasos a todo el equipo"
            ayuda="Al entrar desde un dispositivo nuevo o después de cerrar sesión, a cada persona le llega un código al mail. Nadie la puede apagar mientras esté pedida."
          >
            <Switch
              checked={exigir}
              aria-label="Pedir la verificación en dos pasos a todo el equipo"
              data-exigir-dos-pasos
              onCheckedChange={async (v) => {
                if (v && !await preguntar('Desde ahora, a todo el equipo (a vos también) se le pide un código por mail al entrar desde un dispositivo nuevo. ¿Seguimos?')) return;
                try {
                  const r = await teamApi.exigirDosPasos(v);
                  setExigir(r.exigir_dos_pasos);
                  toast.success(v ? 'Listo: a todo el equipo se le pide el código al entrar desde un dispositivo nuevo' : 'Listo: cada persona elige');
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            />
          </Fila>
        </Bloque>
      )}

      <p className="text-2sm text-ink-soft">
        Qué ve y qué puede hacer cada rol, y los roles propios, están en la pestaña{' '}
        {onVerRoles ? (
          <button type="button" onClick={onVerRoles} className="font-medium text-ink underline decoration-line-strong underline-offset-2">
            Roles y permisos
          </button>
        ) : (
          <Link to="/crm/ajustes?seccion=equipo&pestana=roles" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
            Roles y permisos
          </Link>
        )}
        .
      </p>
    </div>
  );
}

/** CV-39: reenviar la invitación o copiar las instrucciones para entrar (por WhatsApp, por ejemplo). */
function InvitacionPendiente({ id, email }: { id: string; email: string }) {
  const [enviando, setEnviando] = useState(false);
  const instrucciones = `Para entrar a ${MARCA.nombreCorto}: abrí ${window.location.origin}/login, poné tu mail (${email}) y elegí crear tu contraseña (es la primera vez que entrás). También podés entrar con Google si ese mail es de Google.`;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5" data-invitacion-pendiente>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={enviando}
        onClick={async () => {
          setEnviando(true);
          try {
            await teamApi.reenviar(id);
            toast.success(`Le volvimos a mandar la invitación a ${email}`);
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setEnviando(false);
          }
        }}
        data-reenviar-invitacion
      >
        <MailPlus className="size-3.5" /> {enviando ? 'Mandando…' : 'Reenviar invitación'}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(instrucciones);
            toast.success('Copiado: pegáselo por WhatsApp o por mail');
          } catch {
            toast.error('No se pudo copiar');
          }
        }}
        data-copiar-instrucciones
      >
        <Copy className="size-3.5" /> Copiar cómo entrar
      </Button>
    </span>
  );
}

/** CV-40: el interruptor "Atiende clientes" de una persona del equipo. */
function AtiendeSwitch({ m, sinCuenta, onCambio }: { m: ApiTeamMember; sinCuenta: { id: string; nombre: string }[]; onCambio: () => void }) {
  const [trabajando, setTrabajando] = useState(false);
  // Si ya atiende alguien con su mismo nombre sin cuenta, es la misma persona: se unen (con sus turnos y horarios)
  const plano = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const misma = sinCuenta.find((p) => plano(p.nombre) && plano(p.nombre) === plano(m.name));
  return (
    <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-2 text-2xs text-ink-soft" data-atiende-switch={m.id}>
      <Switch
        checked={!!m.atiende}
        disabled={trabajando}
        onCheckedChange={async (v) => {
          setTrabajando(true);
          try {
            await teamApi.atiende(m.id, v, v ? misma?.id : null);
            toast.success(v ? `${m.name || m.email} ya aparece en tu página` : `${m.name || m.email} ya no atiende clientes`);
            onCambio();
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setTrabajando(false);
          }
        }}
        aria-label={`${m.name || m.email} atiende clientes`}
        className="scale-90"
      />
      Atiende clientes
    </label>
  );
}
