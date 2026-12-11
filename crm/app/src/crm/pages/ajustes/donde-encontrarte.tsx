/**
 * CV-161 (11/10): Configuración → Empresa → "Dónde te encuentran": la
 * dirección (y si Pipo la puede pasar), la web y las redes. Pipo y el agente
 * las conocen: con la web, mandan ahí si piden más información; sin dirección,
 * no la inventan. Las páginas públicas muestran las redes.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Facebook, Globe, Instagram, Linkedin, MapPin, Tiktok, Youtube } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { PIPO } from '@/components/halyon/pipo';
import { negocioApi, type RedNegocio } from '@/lib/crm-api';
import { Bloque } from './piezas';

type Datos = { direccion: string; dar_direccion: boolean; web: string; redes: Record<RedNegocio, string> };

const REDES: { red: RedNegocio; nombre: string; icono: React.ComponentType<{ className?: string }>; ejemplo: string }[] = [
  { red: 'instagram', nombre: 'Instagram', icono: Instagram, ejemplo: 'tunegocio' },
  { red: 'facebook', nombre: 'Facebook', icono: Facebook, ejemplo: 'tunegocio' },
  { red: 'tiktok', nombre: 'TikTok', icono: Tiktok, ejemplo: 'tunegocio' },
  { red: 'linkedin', nombre: 'LinkedIn', icono: Linkedin, ejemplo: 'link de tu perfil o empresa' },
  { red: 'youtube', nombre: 'YouTube', icono: Youtube, ejemplo: 'tucanal' },
];

const VACIAS: Record<RedNegocio, string> = { instagram: '', facebook: '', tiktok: '', linkedin: '', youtube: '' };

export function DondeEncontrarte() {
  const [d, setD] = useState<Datos | null>(null);
  const [original, setOriginal] = useState<Datos | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    negocioApi
      .get()
      .then((n) => {
        const x: Datos = { direccion: n.direccion ?? '', dar_direccion: n.dar_direccion !== false, web: n.web ?? '', redes: { ...VACIAS, ...(n.redes ?? {}) } };
        setD(x);
        setOriginal(x);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);

  if (!d || !original) return <Skeleton className="h-72 w-full rounded-xl" />;
  const cambios = JSON.stringify(d) !== JSON.stringify(original);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!d) return;
    setGuardando(true);
    try {
      const n = await negocioApi.guardar({ direccion: d.direccion.trim(), dar_direccion: d.dar_direccion, web: d.web.trim(), redes: d.redes });
      const x: Datos = { direccion: n.direccion ?? '', dar_direccion: n.dar_direccion !== false, web: n.web ?? '', redes: { ...VACIAS, ...(n.redes ?? {}) } };
      setD(x);
      setOriginal(x);
      toast.success('Listo: Pipo y tu página ya lo saben.');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Bloque titulo="Dónde te encuentran" ayuda={`${PIPO} y el agente lo usan para contestar, y tu página pública muestra tus redes.`}>
      <form onSubmit={guardar} className="flex flex-col gap-5" data-donde-encontrarte>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-2sm font-medium">
              <MapPin className="size-4 text-ink-soft" /> Dirección
            </span>
            <Input value={d.direccion} onChange={(e) => setD({ ...d, direccion: e.target.value })} maxLength={200} placeholder="Ej: San Martín 450, Tandil" />
          </label>
          <label className="flex items-center justify-between gap-4 rounded-xl bg-paper-2 px-3 py-2.5">
            <span className="min-w-0">
              <span className="block text-2sm font-medium">{PIPO} puede dar la dirección</span>
              <span className="block text-2xs text-ink-soft">
                {d.direccion.trim() ? 'Si la piden, la pasa tal cual.' : 'Sin dirección cargada, nunca la inventa: dice que alguien del equipo la confirma.'}
              </span>
            </span>
            <Switch checked={d.dar_direccion} onCheckedChange={(v) => setD({ ...d, dar_direccion: v })} aria-label={`${PIPO} puede dar la dirección`} />
          </label>
        </div>

        <label className="flex flex-col gap-1.5 border-t border-line-soft pt-4">
          <span className="flex items-center gap-1.5 text-2sm font-medium">
            <Globe className="size-4 text-ink-soft" /> Tu web
          </span>
          <Input value={d.web} onChange={(e) => setD({ ...d, web: e.target.value })} maxLength={200} inputMode="url" placeholder="Ej: tunegocio.com.ar" />
          <span className="text-2xs text-ink-soft">Si un cliente pide más información de la que {PIPO} tiene, lo manda acá.</span>
        </label>

        <div className="flex flex-col gap-3 border-t border-line-soft pt-4">
          <span className="text-2sm font-medium">Redes</span>
          <div className="grid gap-3 sm:grid-cols-2">
            {REDES.map(({ red, nombre, icono: Icono, ejemplo }) => (
              <label key={red} className="flex h-10 items-center gap-2 rounded-xl border border-borde-suave bg-panel px-3 focus-within:border-ink/30 focus-within:ring-2 focus-within:ring-ink/10">
                <Icono className="size-4 shrink-0 text-ink-soft" />
                <span className="sr-only">{nombre}</span>
                <input
                  value={d.redes[red]}
                  onChange={(e) => setD({ ...d, redes: { ...d.redes, [red]: e.target.value } })}
                  placeholder={`${nombre}: ${ejemplo}`}
                  autoComplete="off"
                  maxLength={200}
                  aria-label={nombre}
                  data-red={red}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm placeholder:text-ink-faint focus:outline-none"
                />
              </label>
            ))}
          </div>
          <span className="text-2xs text-ink-soft">Podés pegar el link entero o poner solo el usuario.</span>
        </div>

        <Button type="submit" className="self-start" disabled={!cambios || guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </form>
    </Bloque>
  );
}
