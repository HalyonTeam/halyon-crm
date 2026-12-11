import { useEffect, useState } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, MapPin, Moon, Search, Sun } from '@/components/iconos';
import { apiFetch } from '@/lib/crm-api';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

type Ciudad = { nombre: string; region: string; lat: number; lon: number };
type Clima = { temperatura: number; simbolo: string; fecha: string };
let porIP: Promise<Ciudad | null> | undefined;

function ciudadIP() {
  porIP ??= fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000), credentials: 'omit', referrerPolicy: 'no-referrer' })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json();
      if (d.error || !d.city || !Number.isFinite(d.latitude) || !Number.isFinite(d.longitude)) return null;
      // Sólo retenemos el centro aproximado de la ciudad, nunca la IP.
      return { nombre: String(d.city), region: String(d.region || ''), lat: Number(d.latitude.toFixed(2)), lon: Number(d.longitude.toFixed(2)) };
    }).catch(() => null);
  return porIP;
}

async function buscar(nombre: string): Promise<Ciudad[]> {
  return (await apiFetch<{ ciudades: Ciudad[] }>(`/api/clima/ciudades?nombre=${encodeURIComponent(nombre)}`)).ciudades;
}

function aspecto(simbolo: string) {
  if (simbolo.includes('thunder')) return { Icono: CloudLightning, texto: 'Tormentas' };
  if (simbolo.includes('snow') || simbolo.includes('sleet')) return { Icono: CloudSnow, texto: 'Nieve' };
  if (simbolo.includes('rain')) return { Icono: CloudRain, texto: 'Lluvia' };
  if (simbolo.includes('fog')) return { Icono: CloudFog, texto: 'Niebla' };
  if (simbolo.includes('partly') || simbolo.includes('fair')) return { Icono: CloudSun, texto: 'Algo nublado' };
  if (simbolo.includes('cloudy')) return { Icono: Cloud, texto: 'Nublado' };
  if (simbolo.includes('clearsky')) return { Icono: simbolo.includes('night') ? Moon : Sun, texto: 'Despejado' };
  return { Icono: Cloud, texto: 'Pronóstico' };
}

export function ClimaDeHoy() {
  const { workspace } = useWorkspace();
  const ciudadNegocio = workspace?.negocio?.ciudad?.trim() || '';
  const clave = `halyon:clima:${workspace?.id || ''}:${ciudadNegocio}`;
  const [ciudad, setCiudad] = useState<Ciudad | null>(null);
  const [clima, setClima] = useState<Clima | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [resultados, setResultados] = useState<Ciudad[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [busquedaError, setBusquedaError] = useState('');

  useEffect(() => {
    let vigente = true;
    setCiudad(null); setClima(null); setError(''); setCargando(true);
    if (!workspace?.id) return;
    async function resolver() {
      let elegida: Ciudad | null = null;
      try {
        const guardada = JSON.parse(localStorage.getItem(clave) || 'null') as Ciudad | null;
        if (guardada?.nombre && Number.isFinite(guardada.lat) && Number.isFinite(guardada.lon) && Math.abs(guardada.lat) <= 90 && Math.abs(guardada.lon) <= 180) elegida = guardada;
      } catch { /* sin almacenamiento */ }
      // La ciudad del registro tiene prioridad. La IP sólo se consulta si falta.
      if (!elegida && ciudadNegocio) {
        const xs = await buscar(ciudadNegocio);
        elegida = xs[0] || null;
      } else if (!elegida) elegida = await ciudadIP();
      if (!vigente) return;
      setCiudad(elegida);
      if (!elegida) setError('Elegí tu ciudad para ver el clima.');
      setCargando(false);
    }
    resolver().catch(() => { if (vigente) { setError('No pudimos ubicar la ciudad. Podés elegirla.'); setCargando(false); } });
    return () => { vigente = false; };
  }, [clave, ciudadNegocio, workspace?.id]);

  const [intento, setIntento] = useState(0);
  useEffect(() => {
    if (!ciudad) return;
    let vigente = true;
    setClima(null); setCargando(true); setError('');
    apiFetch<{ clima: Clima }>(`/api/clima?lat=${ciudad.lat}&lon=${ciudad.lon}`)
      .then((r) => { if (vigente) setClima(r.clima); })
      .catch(() => { if (vigente) setError('El clima no está disponible ahora.'); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [ciudad, intento]);

  const { Icono, texto } = aspecto(clima?.simbolo || '');
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button type="button" className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-ring" aria-label={clima ? `Clima en ${ciudad?.nombre}: ${clima.temperatura} grados, ${texto}. Cambiar ciudad` : 'Elegir ciudad para el clima'} data-clima>
          <Icono className="size-7 shrink-0 text-ink-soft" strokeWidth={1.5} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <span className="text-base font-medium tabular-nums">{clima ? `${clima.temperatura}°` : cargando ? '…' : 'Clima'}{clima && <span className="ms-2 hidden text-2sm font-normal text-ink-soft sm:inline">{texto}</span>}</span>
            <span className="max-w-32 truncate text-2xs text-ink-soft">{ciudad?.nombre || (cargando ? 'Buscando ciudad' : 'Elegir ciudad')}</span>
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(340px,calc(100vw-2rem))] space-y-4 p-4">
        <div>
          <p className="font-medium">{ciudad?.nombre || 'El clima de tu ciudad'}</p>
          {ciudad?.region && <p className="text-2xs text-ink-soft">{ciudad.region}</p>}
          <p className="mt-2 text-sm" role="status">{clima ? `${clima.temperatura} °C · ${texto}` : cargando ? 'Buscando el clima…' : error}</p>
          {clima && <p className="mt-1 text-2xs text-ink-soft">Estimación para las {new Date(clima.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}.</p>}
          {!clima && !cargando && ciudad && <Button size="sm" variant="ghost" onClick={() => setIntento((x) => x + 1)}>Reintentar</Button>}
        </div>
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault(); if (nombre.trim().length < 2) return;
          setBuscando(true); setBusquedaError(''); setResultados([]);
          try { const xs = await buscar(nombre.trim()); setResultados(xs); if (!xs.length) setBusquedaError('No encontramos esa ciudad. Probá con su nombre completo.'); }
          catch { setBusquedaError('No pudimos buscar. Probá de nuevo en un rato.'); }
          finally { setBuscando(false); }
        }}>
          <label htmlFor="clima-ciudad" className="text-2sm font-medium">Cambiar ciudad</label>
          <div className="flex gap-2"><Input id="clima-ciudad" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre de la ciudad" maxLength={100} /><Button type="submit" variant="outline" size="icon" disabled={buscando || nombre.trim().length < 2} aria-label="Buscar ciudad"><Search /></Button></div>
          {busquedaError && <p className="text-2sm text-ink-soft" role="status">{busquedaError}</p>}
          {buscando && <p className="text-2sm text-ink-soft" role="status">Buscando…</p>}
        </form>
        {resultados.length > 0 && <ul className="space-y-1">{resultados.map((x) => <li key={`${x.lat},${x.lon}`}><button type="button" className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-paper-2" onClick={() => {
          setCiudad(x); setResultados([]); setAbierto(false);
          try { localStorage.setItem(clave, JSON.stringify(x)); } catch { /* sin almacenamiento */ }
        }}><MapPin className="mt-0.5 size-4 shrink-0 text-ink-soft" /><span>{x.nombre}<span className="block text-2xs text-ink-soft">{x.region}</span></span></button></li>)}</ul>}
        <p className="text-2xs text-ink-soft">Usamos la ciudad de tu negocio; si falta, una ubicación aproximada por IP. Tu elección se guarda en este navegador.</p>
        <p className="text-2xs text-ink-soft">Pronóstico adaptado de <a href="https://api.met.no/" target="_blank" rel="noopener noreferrer" className="underline">MET Norway</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0</a>). Ciudades: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a>.</p>
      </PopoverContent>
    </Popover>
  );
}
