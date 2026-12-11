import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { CalendarPlus, CircleHelp, FolderKanban, Mail, MessagesSquare, Moon, Plus, Search, Settings, Sun, Target, UserRound } from '@/components/iconos';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { guiaDePantalla } from '@/crm/lib/ayuda';
import { esInmobiliaria } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useTema } from '@/lib/tema';
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { useBuscador } from '@/crm/lib/buscador-store';
import { useTerminology } from '@/crm/lib/terminology';
import { buscarApi, type ResultadosBusqueda } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

const esMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Botón que abre el buscador (en el menú lateral). */
export function SearchTrigger({ className }: { className?: string }) {
  const [, setAbierto] = useBuscador();
  return (
    <button
      type="button"
      onClick={() => setAbierto(true)}
      className={cn(
        // CV-110: buscador en píldora gris con la tecla blanca (Taskify)
        'flex h-10 w-full items-center gap-2.5 rounded-full bg-caja-2 ps-3.5 pe-1.5 text-sm text-tinta-3 transition-colors duration-(--dur-toque) hover:bg-presionado hover:text-tinta-2',
        className,
      )}
    >
      <Search className="size-4" />
      <span className="flex-1 text-left">Buscar</span>
      <kbd className="flex h-7 items-center rounded-full bg-panel px-2.5 font-sans text-2xs font-medium text-tinta-2 shadow-apoyado">{esMac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  );
}

type Estado = 'escribiendo' | 'buscando' | 'listo' | 'error';

/** CV-145 (referencia HeyBrisa): lo que se puede hacer sin buscar nada. */
interface Accion {
  id: string;
  nombre: string;
  icono: React.ReactNode;
  hacer: () => void;
}

/** Sin tildes ni mayúsculas, para que "configuracion" encuentre "Configuración". */
const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Buscador global: contactos, oportunidades y proyectos. Se abre con ⌘K.
 * Busca en el servidor (encuentra todo, con los permisos de la persona) y
 * distingue "buscando", "no hay nada" y "no se pudo buscar" (SA-13).
 */
export function SearchPalette() {
  const navigate = useNavigate();
  const term = useTerminology();
  const [abierto, setAbierto] = useBuscador();
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState<Estado>('escribiendo');
  const [datos, setDatos] = useState<ResultadosBusqueda | null>(null);
  const [intento, setIntento] = useState(0);
  const { pathname, search } = useLocation();
  const { workspace, role, permisos } = useWorkspace();
  const features = useWorkspaceFeatures();
  const { tipo, textos: deTurnos } = useTipoNegocio();
  const { oscuro, setTema } = useTema();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAbierto(!abierto);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abierto, setAbierto]);

  useEffect(() => {
    if (!abierto) {
      setQ('');
      setDatos(null);
      setEstado('escribiendo');
    }
  }, [abierto]);

  useEffect(() => {
    const texto = q.trim();
    if (texto.length < 2) {
      setDatos(null);
      setEstado('escribiendo');
      return;
    }
    let vigente = true;
    setEstado('buscando');
    const t = window.setTimeout(() => {
      buscarApi(texto)
        .then((r) => {
          if (!vigente) return;
          setDatos(r);
          setEstado('listo');
        })
        .catch(() => vigente && setEstado('error'));
    }, 250);
    return () => {
      vigente = false;
      window.clearTimeout(t);
    };
  }, [q, intento]);

  function ir(path: string) {
    setAbierto(false);
    navigate(path);
  }

  const escribe = role !== 'viewer';
  const icono = (I: React.ComponentType<{ className?: string }>) => <I className="size-4 text-ink-soft" />;
  // Vacío si la instalación no publicó su sitio de ayuda: la acción no aparece
  const guia = guiaDePantalla(pathname, search, tipo, esInmobiliaria(workspace));
  const acciones: Accion[] = [
    ...(escribe ? [{ id: 'contacto', nombre: `Crear ${term.contact.toLowerCase()}`, icono: icono(UserRound), hacer: () => ir('/crm/contactos?nuevo=1') }] : []),
    ...(escribe && features.hasSales && features.embudo !== false ? [{ id: 'oportunidad', nombre: `Nueva ${term.lead.toLowerCase()}`, icono: icono(Plus), hacer: () => ir('/crm/embudo?nueva=1') }] : []),
    ...(escribe && features.hasAppointments ? [{ id: 'turno', nombre: tipo === 'clases' ? 'Anotar en una clase' : `Nuevo ${deTurnos.uno}`.replace('Nuevo reserva', 'Nueva reserva'), icono: icono(CalendarPlus), hacer: () => ir('/crm/turnos?nuevo=1&nueva=1') }] : []),
    ...(workspace?.ai_features_enabled && permisos.asistente
      ? [{ id: 'pipo', nombre: `Preguntarle a ${PIPO}`, icono: <PipoCara tamano="sm" className="size-4" />, hacer: () => { setAbierto(false); setAsistenteAbierto(true); } }]
      : []),
    ...(guia ? [{ id: 'ayuda', nombre: 'Ayuda de esta pantalla', icono: icono(CircleHelp), hacer: () => { setAbierto(false); window.open(guia, '_blank', 'noopener,noreferrer'); } }] : []),
    { id: 'ajustes', nombre: 'Ir a Configuración', icono: icono(Settings), hacer: () => ir('/crm/ajustes') },
    { id: 'tema', nombre: oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro', icono: icono(oscuro ? Sun : Moon), hacer: () => { setTema(oscuro ? 'claro' : 'oscuro'); setAbierto(false); } },
  ];
  const texto = plano(q.trim());
  const accionesVisibles = texto ? acciones.filter((a) => plano(a.nombre).includes(texto)) : acciones;

  const contacts = datos?.contactos ?? [];
  const leads = datos?.oportunidades ?? [];
  const projects = datos?.proyectos ?? [];
  const charlas = datos?.charlas ?? [];
  const mails = datos?.mails ?? [];
  const nada = estado === 'listo' && !accionesVisibles.length && !contacts.length && !leads.length && !projects.length && !charlas.length && !mails.length;

  return (
    <CommandDialog open={abierto} onOpenChange={setAbierto} shouldFilter={false}>
      <CommandInput value={q} onValueChange={setQ} placeholder="Buscar personas, consultas o lo que se escribió en chats y mails" />
      <CommandList>
        {accionesVisibles.length > 0 && (
          <CommandGroup heading="Acciones">
            {accionesVisibles.map((a) => (
              <CommandItem key={a.id} value={`a-${a.id}`} onSelect={a.hacer} data-accion-buscador={a.id}>
                {a.icono}
                <span className="truncate">{a.nombre}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {estado === 'escribiendo' && q.trim().length === 1 && (
          <p className="px-4 py-4 text-center text-2sm text-ink-soft">Escribí al menos dos letras para buscar.</p>
        )}
        {estado === 'buscando' && !datos && (
          <p className="px-4 py-6 text-center text-2sm text-ink-soft">Buscando…</p>
        )}
        {estado === 'error' && (
          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center text-2sm">
            <p className="text-ink-soft">No pudimos buscar. Revisá la conexión.</p>
            <Button variant="outline" size="sm" onClick={() => setIntento((n) => n + 1)}>
              Reintentar
            </Button>
          </div>
        )}
        {nada && (
          <p className="px-4 py-6 text-center text-2sm text-ink-soft">No encontramos nada con eso. Probá con otra palabra.</p>
        )}

        {contacts.length > 0 && (
          <CommandGroup heading={term.contacts}>
            {contacts.map((c) => (
              <CommandItem key={c.id} value={`c-${c.id}`} onSelect={() => ir(`/crm/contactos/${c.id}`)}>
                <UserRound className="size-4 text-ink-soft" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{c.name || 'Sin nombre'}</span>
                  <span className="truncate text-2xs text-ink-soft">
                    {[c.company, c.phone, c.email].filter(Boolean).join(', ')}
                  </span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {leads.length > 0 && (
          <CommandGroup heading={term.leads}>
            {leads.map((l) => (
              <CommandItem key={l.id} value={`o-${l.id}`} onSelect={() => ir(`/crm/embudo?oportunidad=${l.id}`)}>
                <Target className="size-4 text-ink-soft" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{l.title || l.contact?.name || 'Sin título'}</span>
                  <span className="truncate text-2xs text-ink-soft">{[l.contact?.name, l.company].filter(Boolean).join(' · ')}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {projects.length > 0 && (
          <CommandGroup heading={term.projects}>
            {projects.map((p) => (
              <CommandItem key={p.id} value={`p-${p.id}`} onSelect={() => ir(`/crm/proyectos?proyecto=${p.id}`)}>
                <FolderKanban className="size-4 text-ink-soft" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{p.name || 'Sin nombre'}</span>
                  <span className="truncate text-2xs text-ink-soft">{p.client_name || ''}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {charlas.length > 0 && (
          <CommandGroup heading="En los chats">
            {charlas.map((c) => (
              <CommandItem key={c.id} value={`ch-${c.id}`} onSelect={() => ir(`/crm/chats?charla=${c.id}`)}>
                <MessagesSquare className="size-4 text-ink-soft" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{c.nombre}</span>
                  <span className="truncate text-2xs text-ink-soft">{c.fragmento}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {mails.length > 0 && (
          <CommandGroup heading="En los mails">
            {mails.map((c) => (
              <CommandItem key={c.id} value={`m-${c.id}`} onSelect={() => ir(`/crm/correo?mail=${c.id}`)}>
                <Mail className="size-4 text-ink-soft" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{c.nombre}</span>
                  <span className="truncate text-2xs text-ink-soft">{c.fragmento}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
