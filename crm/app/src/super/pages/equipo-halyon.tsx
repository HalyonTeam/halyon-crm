/**
 * Super Admin → Equipo de Halyon (CV-19): quién es "Soporte". Una persona
 * soporte entra con su mail de siempre y, desde el panel de soporte, entra a
 * las empresas como soporte. "Solo empresas demo" viene prendido; dejarla
 * entrar a empresas reales pide un segundo "¿Seguro?". Todo pregunta en la
 * misma pantalla y queda en la auditoría. Solo lo ve el Super Admin (la API
 * también lo exige).
 */
import { useEffect, useState } from 'react';
import { FlaskConical, LifeBuoy, ShieldCheck, Trash2, UserPlus } from '@/components/iconos';
import { toast } from 'sonner';
import { superApi, type PersonaSoporte } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { MARCA } from '@/lib/marca';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { ConfirmarAccion, type PedidoConfirmar } from '@/components/halyon/confirmar';
import { Bloque, Titulo } from './comun';

const ROL = `Soporte de ${MARCA.nombreCorto}`;

function Alcance({ soloDemos }: { soloDemos: boolean }) {
  return soloDemos ? (
    <Chip tono="azul">
      <FlaskConical className="size-3.5" strokeWidth={2} /> Solo empresas demo
    </Chip>
  ) : (
    <Chip tono="ambar">Demos y empresas reales</Chip>
  );
}

export function EquipoHalyon() {
  const [datos, setDatos] = useState<{ equipo: PersonaSoporte[]; super_admins: string[] } | null>(null);
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [soloDemos, setSoloDemos] = useState(true);
  const [pedido, setPedido] = useState<PedidoConfirmar | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = () =>
    superApi
      .equipoHalyon()
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
  useEffect(() => {
    document.title = `Equipo de ${MARCA.nombreCorto} · Super Admin`;
    void cargar();
  }, []);

  /** Corre la acción con el cuadro abierto y lo cierra al terminar. */
  const hacer = async (fn: () => Promise<unknown>, ok: string) => {
    setOcupado(true);
    try {
      await fn();
      toast.success(ok);
      setPedido(null);
      await cargar();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      setPedido(null);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  function pedirSumar() {
    const mail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return toast.error('Escribí un mail válido');
    const guardar = (confirmarReales = false) =>
      hacer(async () => {
        await superApi.sumarSoporte({ email: mail, nombre: nombre.trim() || undefined, solo_demos: soloDemos, confirmar_reales: confirmarReales || undefined });
        setEmail('');
        setNombre('');
        setSoloDemos(true);
      }, `${mail} ya es ${ROL}`);
    setPedido({
      titulo: `¿Hacerla ${ROL}?`,
      texto: (
        <>
          ¿Seguro que querés hacer a <b className="text-ink">{mail}</b> {ROL}? Va a poder entrar a {soloDemos ? 'las empresas demo' : 'las empresas'} como soporte.
        </>
      ),
      si: 'Sí, hacerla soporte',
      onSi: () => {
        if (soloDemos) return void guardar();
        // Empresas reales: un segundo "¿Seguro?"
        setPedido({
          titulo: '¿También empresas reales?',
          texto: (
            <>
              <b className="text-ink">{mail}</b> va a poder entrar a las empresas de clientes de verdad, ver sus charlas y datos, y cambiar cosas (con las mismas confirmaciones del modo soporte). ¿Seguro?
            </>
          ),
          si: 'Sí, también empresas reales',
          peligro: true,
          onSi: () => void guardar(true),
        });
      },
    });
  }

  function pedirAlcance(p: PersonaSoporte) {
    if (!p.solo_demos) {
      setPedido({
        titulo: '¿Dejarla solo en las demo?',
        texto: (
          <>
            <b className="text-ink">{p.email}</b> va a dejar de poder entrar a las empresas reales. Sigue entrando a las demo.
          </>
        ),
        si: 'Sí, solo demos',
        onSi: () => void hacer(() => superApi.cambiarSoporte(p.id, { solo_demos: true }), `${p.email}: solo empresas demo`),
      });
      return;
    }
    setPedido({
      titulo: '¿Dejarla entrar a empresas reales?',
      texto: (
        <>
          ¿Seguro que querés que <b className="text-ink">{p.email}</b> entre también a las empresas reales? Va a ver y poder cambiar datos de clientes de verdad (con las mismas confirmaciones del modo soporte).
        </>
      ),
      si: 'Continuar',
      peligro: true,
      onSi: () =>
        setPedido({
          titulo: '¿Seguro? Son clientes de verdad',
          texto: (
            <>
              Confirmá que <b className="text-ink">{p.email}</b> puede entrar como soporte a todas las empresas, no solo a las demo.
            </>
          ),
          si: 'Sí, también empresas reales',
          peligro: true,
          onSi: () => void hacer(() => superApi.cambiarSoporte(p.id, { solo_demos: false, confirmar_reales: true }), `${p.email}: demos y empresas reales`),
        }),
    });
  }

  function pedirQuitar(p: PersonaSoporte) {
    setPedido({
      titulo: `¿Sacarla de ${ROL}?`,
      texto: (
        <>
          ¿Seguro que querés sacar a <b className="text-ink">{p.email}</b> de {ROL}? Deja de poder entrar a las empresas como soporte enseguida. Si es parte de alguna empresa, ahí sigue igual.
        </>
      ),
      si: 'Sí, quitarla',
      peligro: true,
      onSi: () => void hacer(() => superApi.quitarSoporte(p.id), `${p.email} ya no es ${ROL}`),
    });
  }

  return (
    <div className="flex flex-col gap-4" data-equipo-halyon>
      <Titulo bajada="Quién puede entrar a las empresas como soporte. Entran con su mail de siempre, sin login nuevo.">Equipo de {MARCA.nombreCorto}</Titulo>

      <Bloque titulo="Sumar a soporte" ayuda="Puede entrar a las empresas como soporte. No toca planes, altas ni este equipo.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="soporte-mail">Mail</Label>
            <Input id="soporte-mail" type="email" inputMode="email" autoComplete="off" placeholder="lucia@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} data-soporte-mail />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="soporte-nombre">Nombre (opcional)</Label>
            <Input id="soporte-nombre" autoComplete="off" placeholder="Lucía" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
        </div>
        <label className="flex items-start justify-between gap-3 border-t border-line-soft pt-3">
          <span className="text-2sm">
            <span className="font-medium">Solo empresas demo</span>
            <span className="block text-ink-soft">Lo más seguro: entra únicamente a las empresas de prueba. Para dejarla entrar a empresas reales te vamos a preguntar dos veces.</span>
          </span>
          <Switch checked={soloDemos} onCheckedChange={setSoloDemos} aria-label="Solo empresas demo" data-soporte-solo-demos />
        </label>
        <div>
          <Button onClick={pedirSumar} disabled={!email.trim()} data-sumar-soporte>
            <UserPlus /> Sumar a soporte
          </Button>
        </div>
      </Bloque>

      <Bloque titulo="Quiénes son soporte" ayuda="Sacar a alguien le corta el acceso enseguida. Todo queda en Actividad.">
        {!datos ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : !datos.equipo.length ? (
          <Vacio icon={LifeBuoy} titulo="Todavía no hay nadie de soporte" />
        ) : (
          <ul className="divide-y divide-line-soft">
            {datos.equipo.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3" data-persona-soporte={p.email}>
                {/* En el celular los botones bajan abajo del nombre (no lo aprietan) */}
                <div className="min-w-[15rem] flex-1">
                  <div className="truncate text-sm font-semibold">{p.nombre || p.email}</div>
                  <div className="truncate text-2xs text-ink-soft">
                    {p.nombre ? `${p.email} · ` : ''}
                    {p.entro ? 'Ya entró' : 'Todavía no entró'} · sumada {hace(p.created_at)}
                    {p.creado_por ? ` por ${p.creado_por}` : ''}
                  </div>
                  <div className="mt-1">
                    <Alcance soloDemos={p.solo_demos} />
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => pedirAlcance(p)} data-cambiar-alcance>
                    {p.solo_demos ? 'Dejar entrar a reales' : 'Solo demos'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => pedirQuitar(p)} data-quitar-soporte className="text-rojo">
                    <Trash2 /> Quitar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!!datos?.super_admins.length && (
          <p className="flex items-center gap-1.5 text-2xs text-ink-faint">
            <ShieldCheck className="size-3.5" /> Super Admin (lo tiene todo, por la configuración del servidor): {datos.super_admins.join(', ')}
          </p>
        )}
      </Bloque>

      <ConfirmarAccion pedido={pedido} ocupado={ocupado} onCerrar={() => setPedido(null)} />
    </div>
  );
}
