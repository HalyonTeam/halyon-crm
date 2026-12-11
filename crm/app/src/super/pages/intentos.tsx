/**
 * Super Admin → Sistema → Intentos (08/10, detección de abuso): los pedidos
 * sospechosos contra la API, agrupados por cuenta (o IP) y tipo: quién, qué,
 * cuántas veces y si se rechazó. Se marcan como revisados; no se suspende
 * nada desde acá (eso se hace a mano en la empresa, si hace falta).
 */
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { superApi, type IntentoSospechoso } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { Bloque } from './comun';

type Ver = 'pendientes' | 'revisados';

const NOMBRE: Record<IntentoSospechoso['tipo'], string> = {
  empresa_ajena: 'Otra empresa',
  super_admin: 'Super Admin',
  soporte: 'Soporte',
  sin_permiso: 'Sin permiso',
  id_ajeno: 'Ids ajenos',
  rafaga: 'Ráfaga',
  borrado_masivo: 'Borrados',
};

const veces = (n: number) => `${n} ${n === 1 ? 'vez' : 'veces'}`;

/** "5 veces, todas rechazadas" / "30 veces, no se frenó". */
export function textoCuantas(i: Pick<IntentoSospechoso, 'veces' | 'rechazados' | 'rechaza'>): string {
  if (!i.rechaza) return `${veces(i.veces)}, no se frenó`;
  if (i.rechazados === i.veces) return `${veces(i.veces)}, ${i.veces === 1 ? 'rechazado' : 'todas rechazadas'}`;
  return `${veces(i.veces)}, ${i.rechazados} rechazadas`;
}

function Fila({ i, ver, onCambio }: { i: IntentoSospechoso; ver: Ver; onCambio: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const quien = i.email ?? (i.ips[0] ? `IP ${i.ips[0]}` : 'Sin datos');
  const marcar = async () => {
    setEnviando(true);
    try {
      await superApi.revisarIntentos(i.ids, ver === 'pendientes');
      toast.success(ver === 'pendientes' ? 'Marcado como revisado' : 'Volvió a pendientes');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4" data-intento={i.tipo}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          <span className="min-w-0 break-all">{quien}</span>
          {i.empresa && (
            <Link to={`/super/empresas/${i.empresa.id}`} className="font-normal text-ink-soft hover:underline">
              {i.empresa.nombre ?? 'Su empresa'}
            </Link>
          )}
          <Chip tono={i.rechaza ? 'rojo' : 'ambar'}>{NOMBRE[i.tipo] ?? i.tipo}</Chip>
        </p>
        <p className="text-2sm">
          {i.que[0]?.toUpperCase()}
          {i.que.slice(1)}: {textoCuantas(i)}
          {i.empresas_pedidas > 1 ? ` (${i.empresas_pedidas} empresas distintas)` : ''}.
        </p>
        <p className="truncate text-2xs text-ink-soft" title={i.rutas.join(' · ')}>
          {i.rutas.join(' · ')}
          {i.ips.length ? ` · IP ${i.ips.join(', ')}` : ''}
        </p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
        <span className="text-2xs text-ink-soft">
          {hace(i.ultima_at)}
          {i.avisado_at ? ' · avisado' : ''}
          {ver === 'revisados' && i.revisado_por ? ` · revisó ${i.revisado_por}` : ''}
        </span>
        <Button size="sm" variant="outline" disabled={enviando} onClick={marcar}>
          {ver === 'pendientes' ? 'Marcar revisado' : 'Volver a pendientes'}
        </Button>
      </div>
    </li>
  );
}

export function Intentos() {
  const [ver, setVer] = useState<Ver>('pendientes');
  const [d, setD] = useState<Awaited<ReturnType<typeof superApi.intentos>> | null>(null);
  const cargar = useCallback(() => {
    superApi
      .intentos(ver)
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
  }, [ver]);
  useEffect(() => {
    document.title = 'Intentos · Sistema · Super Admin';
    setD(null);
    cargar();
  }, [cargar]);

  return (
    <Bloque
      titulo="Intentos sospechosos"
      ayuda="Pedidos a otra empresa o a Super Admin, lo que el rol no permite, ids ajenos, ráfagas y borrados en masa (últimos 30 días). Solo se guarda quién, desde qué IP, qué ruta y cuántas veces; nunca el contenido. No se suspende nada solo."
      accion={
        <Segmentado
          etiqueta="Qué intentos ver"
          actual={ver}
          onCambio={setVer}
          opciones={[
            { id: 'pendientes', nombre: 'Sin revisar', cantidad: d?.sin_revisar || undefined },
            { id: 'revisados', nombre: 'Revisados' },
          ]}
        />
      }
    >
      {!d ? (
        <Skeleton className="h-40 w-full rounded-lg" />
      ) : !d.intentos.length ? (
        <Vacio
          icon={ShieldCheck}
          compacto
          titulo={ver === 'pendientes' ? 'No hay intentos sin revisar' : 'Todavía no revisaste ninguno'}
          texto={ver === 'pendientes' ? 'Si alguien pide lo que no le corresponde, aparece acá y te llega un aviso.' : undefined}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft">
          {d.intentos.map((i) => (
            <Fila key={i.clave} i={i} ver={ver} onCambio={cargar} />
          ))}
        </ul>
      )}
    </Bloque>
  );
}
