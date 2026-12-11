/**
 * Configuración → Tu página (inmobiliaria, 04/10): el catálogo público de
 * propiedades. Igual que "Tu página" de Turnos: dirección, portada, textos,
 * contactos y qué se muestra, con la vista previa al costado.
 *
 * CV-200 (12/10): la misma pantalla es "Tu tienda" para quien usa Pedidos
 * (d.tipo === 'tienda'): portada, título, bienvenida, WhatsApp, redes y
 * horarios de la tienda web; los destacados se eligen en Productos.
 */
import { useEffect, useRef, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { ImagePlus, Palette, Trash2 } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { propiedadesPaginaApi, urlApi, type DatosPaginaPropiedades, type PaginaPropiedades } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Bloque } from './piezas';
import { achicar, CambiarDireccion, Enlace } from './turnos-pagina';
import { ConfigTienda } from './tienda-config';
import { DOMINIO_PAGINAS } from '@/lib/pagina-propia';

const CAMPOS = ['titulo', 'bienvenida', 'direccion', 'whatsapp', 'instagram', 'telefono', 'mail', 'mostrar_horarios', 'mostrar_precios'] as const;

export function PaginaDePropiedades() {
  const [d, setD] = useState<DatosPaginaPropiedades | null>(null);
  useEffect(() => {
    propiedadesPaginaApi
      .ver()
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  if (!d) return <Skeleton className="h-96 w-full rounded-xl" />;
  const tienda = d.tipo === 'tienda';
  return (
    <Bloque
      titulo={tienda ? 'Tu tienda' : 'Tu página de propiedades'}
      ayuda={tienda ? 'Tu catálogo para pedir online, con tu color, tu portada y tus destacados. Ponela en la bio de Instagram y pasala por WhatsApp.' : 'Todas tus propiedades publicadas en un solo link, cada una con su aviso para compartir. Ponela en la bio de Instagram y pasala por WhatsApp.'}
    >
      {/* CV-208 (13/10 noche): la tienda tiene su propia pantalla, con color, portada, destacados y la vista al costado */}
      {tienda ? <ConfigTienda d={d} alCambiar={setD} /> : <Formulario d={d} alCambiar={setD} />}
    </Bloque>
  );
}

function Formulario({ d, alCambiar }: { d: DatosPaginaPropiedades; alCambiar: (x: DatosPaginaPropiedades) => void }) {
  const [p, setP] = useState<PaginaPropiedades>(d.pagina);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);
  const cambio = CAMPOS.some((k) => JSON.stringify(p[k]) !== JSON.stringify(d.pagina[k]));

  async function guardar() {
    setGuardando(true);
    try {
      const x = await propiedadesPaginaApi.guardar({
        titulo: p.titulo.trim(),
        bienvenida: p.bienvenida.trim(),
        direccion: p.direccion.trim(),
        whatsapp: p.whatsapp.trim(),
        instagram: p.instagram.trim(),
        telefono: p.telefono.trim(),
        mail: p.mail.trim(),
        mostrar_horarios: p.mostrar_horarios,
        mostrar_precios: p.mostrar_precios,
      });
      alCambiar(x);
      setP(x.pagina);
      toast.success(d.tipo === 'tienda' ? 'Tu tienda quedó guardada' : 'Tu página quedó guardada');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function portada(nueva: File | null) {
    setSubiendo(true);
    try {
      const x = await propiedadesPaginaApi.portada(nueva ? await achicar(nueva) : null);
      alCambiar(x);
      setP((v) => ({ ...v, portada: x.pagina.portada, portada_version: x.pagina.portada_version }));
      toast.success(nueva ? 'Portada lista' : 'Sacaste la portada');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSubiendo(false);
      if (archivo.current) archivo.current.value = '';
    }
  }

  const tienda = d.tipo === 'tienda';
  const portadaUrl = p.portada ? urlApi(`/api/public/${tienda ? 'negocio' : 'propiedades'}/${d.slug}/portada?v=${p.portada_version ?? 1}`) : null;
  const cuantos = tienda ? (d.publicadas === 1 ? '1 producto a la venta' : `${d.publicadas} productos a la venta`) : d.publicadas === 1 ? '1 propiedad publicada' : `${d.publicadas} propiedades publicadas`;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-3">
          <Enlace titulo={`Tu dirección (para la bio de Instagram y WhatsApp) · ${cuantos}`} link={d.link} />
          <CambiarDireccion
            actual={d.slug}
            dominio={d.dominio ?? DOMINIO_PAGINAS}
            guardar={propiedadesPaginaApi.cambiarDireccion}
            onCambio={() => propiedadesPaginaApi.ver().then(alCambiar).catch(() => {})}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-2sm font-medium">Foto de portada</span>
          <div className="relative h-32 overflow-hidden rounded-xl border border-line-soft bg-paper-2 sm:h-40">
            {portadaUrl ? (
              <img src={portadaUrl} alt="Portada" className="size-full object-cover" />
            ) : (
              <span className="flex size-full items-center justify-center px-6 text-center text-2sm text-ink-soft">{tienda ? 'Sin foto: se usa el color de tu marca. Una foto de tu local o de tus productos queda mejor.' : 'Sin foto: se usa el color de tu marca. Una foto de la oficina o de tu mejor propiedad queda mejor.'}</span>
            )}
          </div>
          <div className="flex gap-2">
            <input ref={archivo} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && portada(e.target.files[0])} />
            <Button variant="outline" size="sm" disabled={subiendo} onClick={() => archivo.current?.click()}>
              <ImagePlus /> {p.portada ? 'Cambiar foto' : 'Subir foto'}
            </Button>
            {p.portada && (
              <Button variant="ghost" size="sm" disabled={subiendo} onClick={() => portada(null)}>
                <Trash2 /> Sacar
              </Button>
            )}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-2sm font-medium">Título</span>
          <Input value={p.titulo} maxLength={80} onChange={(e) => setP({ ...p, titulo: e.target.value })} placeholder={tienda ? 'Ej.: Picadas y productos de campo, con envío en Tandil' : 'Ej.: Propiedades en venta y alquiler en Tandil'} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-2sm font-medium">Bienvenida</span>
          <Textarea
            rows={3}
            value={p.bienvenida}
            maxLength={600}
            onChange={(e) => setP({ ...p, bienvenida: e.target.value })}
            placeholder={tienda ? 'Ej.: Elegí lo que quieras y te lo llevamos a tu casa, o pasalo a retirar por el local.' : 'Ej.: Hace 20 años ayudamos a familias de Tandil a encontrar su casa. Mirá lo que tenemos y escribinos.'}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-2sm font-medium">{tienda ? 'Dirección del local' : 'Dirección de la oficina'}</span>
            <Input value={p.direccion} maxLength={160} onChange={(e) => setP({ ...p, direccion: e.target.value })} placeholder="Ej.: Pinto 540, Tandil" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">WhatsApp para consultas</span>
            <Input value={p.whatsapp} maxLength={40} inputMode="tel" onChange={(e) => setP({ ...p, whatsapp: e.target.value })} placeholder="Ej.: 54 9 249 412 3456" data-whatsapp-pagina />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Instagram</span>
            <Input value={p.instagram} maxLength={60} onChange={(e) => setP({ ...p, instagram: e.target.value })} placeholder={tienda ? '@tunegocio' : '@tuinmobiliaria'} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Teléfono</span>
            <Input value={p.telefono} maxLength={40} inputMode="tel" onChange={(e) => setP({ ...p, telefono: e.target.value })} placeholder="Ej.: 249 442 1234" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Mail para consultas</span>
            <Input value={p.mail} maxLength={200} type="email" onChange={(e) => setP({ ...p, mail: e.target.value })} placeholder={tienda ? 'hola@tunegocio.com' : 'hola@tuinmobiliaria.com'} />
          </label>
        </div>

        {!tienda && (
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Mostrar los precios
            <span className="block text-2xs text-ink-soft">Si lo apagás, cada aviso dice "Consultar precio".</span>
          </span>
          <Switch checked={p.mostrar_precios} onCheckedChange={(v) => setP({ ...p, mostrar_precios: v })} />
        </label>
        )}
        <label className="flex items-center justify-between gap-3 text-sm">
          Mostrar los horarios de atención
          <Switch checked={p.mostrar_horarios} onCheckedChange={(v) => setP({ ...p, mostrar_horarios: v })} />
        </label>

        <p className="flex items-start gap-2 rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">
          <Palette className="mt-0.5 size-4 shrink-0" />
          <span>
            El logo y el color salen de{' '}
            <Link to="/crm/ajustes?seccion=empresa" className="font-medium text-ink underline underline-offset-2">
              Configuración → Empresa
            </Link>
            .{' '}
            {tienda ? (
              <>
                Se ven los productos activos con precio; los{' '}
                <Link to="/crm/productos" className="font-medium text-ink underline underline-offset-2">
                  destacados
                </Link>{' '}
                se eligen en Productos (en el menú de cada uno, “Destacar en la tienda”). Los pedidos te entran en Pedidos.
              </>
            ) : (
              'Qué propiedades se ven lo elegís en cada una: pestaña Aviso, "Mostrar en mi página". Las consultas del formulario te entran como oportunidades en el Embudo.'
            )}
          </span>
        </p>

        <Button className="self-start" disabled={!cambio || guardando} onClick={guardar}>
          {guardando ? 'Guardando…' : cambio ? (tienda ? 'Guardar mi tienda' : 'Guardar mi página') : tienda ? 'Tienda guardada' : 'Página guardada'}
        </Button>
      </div>

      <aside className="hidden xl:sticky xl:top-[calc(var(--carteles-arriba,0px)+1.5rem)] xl:block">
        <p className="mb-2 text-center text-2xs font-medium text-ink-soft">Así la ven tus clientes</p>
        <VistaPrevia p={p} portada={portadaUrl} tienda={tienda} />
      </aside>
    </div>
  );
}

/** El encabezado del catálogo, con lo que se está escribiendo (antes de guardar). */
function VistaPrevia({ p, portada, tienda = false }: { p: PaginaPropiedades; portada: string | null; tienda?: boolean }) {
  const { workspace } = useWorkspace();
  const nombre = workspace?.commercial_name || workspace?.name || (tienda ? 'Tu tienda' : 'Tu inmobiliaria');
  const c = colores(workspace?.brand_color ?? null);
  return (
    <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-[28px] border-[6px] border-ink/85 bg-sheet shadow-pop">
      <div className="max-h-[560px] overflow-y-auto pb-5 [scrollbar-width:thin]">
        {portada ? <img src={portada} alt="" className="h-28 w-full object-cover" /> : <div className="h-20" style={{ background: c.fondo }} />}
        <div className="px-4">
          {workspace?.logo_url ? (
            <img src={workspace.logo_url} alt="" className="-mt-7 size-14 rounded-full border-4 border-sheet bg-white object-contain" />
          ) : (
            <span className="-mt-7 flex size-14 items-center justify-center rounded-full border-4 border-sheet text-xl font-bold" style={{ background: c.fondo, color: c.texto }}>
              {nombre.charAt(0).toUpperCase()}
            </span>
          )}
          <p className="mt-2 text-lg leading-tight font-bold tracking-[-0.02em]">{p.titulo || nombre}</p>
          {p.titulo && <p className="text-2xs font-semibold text-ink-soft">{nombre}</p>}
          {p.bienvenida && <p className="mt-1.5 line-clamp-3 text-2sm text-ink-soft">{p.bienvenida}</p>}
          {p.whatsapp && (
            <span className="mt-3 flex h-9 items-center justify-center rounded-[10px] text-2sm font-semibold" style={{ background: c.fondo, color: c.texto }}>
              Escribinos por WhatsApp
            </span>
          )}
          <div className={tienda ? 'mt-4 grid grid-cols-2 gap-2.5' : 'mt-4 flex flex-col gap-3'}>
            {(tienda ? [0, 1, 2, 3] : [0, 1]).map((i) => (
              <div key={i}>
                <div className={tienda ? 'aspect-square rounded-xl bg-paper-2' : 'aspect-[4/3] rounded-xl bg-paper-2'} />
                <div className="mt-1.5 h-3.5 w-24 rounded bg-paper-2" />
                <div className="mt-1 h-3 w-40 rounded bg-paper-2" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
