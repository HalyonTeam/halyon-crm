/**
 * CV-53: de dónde vino el contacto (WhatsApp, Instagram, Facebook, mail, la
 * página…), con el logo del canal. Va en la lista de contactos y en cada
 * tarjeta del embudo, en todas las etapas.
 */
import { Globe, Users, type LucideIcon } from '@/components/iconos';
import { canalInfo } from '@/crm/lib/canales';
import { cn } from '@/lib/utils';

/** Orígenes que no son un canal de mensajes. "directo" y "otro" no se muestran. */
const OTROS: Record<string, { nombre: string; icono: LucideIcon; insignia: string }> = {
  landing: { nombre: 'Página web', icono: Globe, insignia: 'bg-paper-3 text-ink-soft' },
  referido: { nombre: 'Referido', icono: Users, insignia: 'bg-paper-3 text-ink-soft' },
};

export function origenDe(canal: string | null | undefined) {
  if (!canal) return null;
  const c = canalInfo(canal);
  if (c) return { nombre: c.nombre, icono: c.icono, insignia: c.insignia };
  return OTROS[canal] ?? null;
}

export function CanalOrigen({ canal, className }: { canal: string | null | undefined; className?: string }) {
  const o = origenDe(canal);
  if (!o) return null;
  const Icono = o.icono;
  return (
    <span
      role="img"
      aria-label={`Vino por ${o.nombre}`}
      title={`Vino por ${o.nombre}`}
      className={cn('inline-flex size-4 shrink-0 items-center justify-center rounded-full', o.insignia, className)}
      data-canal-origen={canal}
    >
      <Icono className="size-2.5" strokeWidth={2.5} />
    </span>
  );
}
