/**
 * La agenda del CRM en el calendario del celular, sin Google (P6): un link
 * privado que se suscribe desde el iPhone, Outlook o Google Calendar. Se
 * actualiza solo (cada una hora, según el calendario).
 */
import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { CalendarPlus, Link2Off } from '@/components/iconos';
import { toast } from 'sonner';
import { calendarioApi } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { LinkVisible } from '@/components/halyon/link-visible';
import { Chip } from '@/components/halyon/piezas';
import { Bloque } from './piezas';
import { pastilla } from './estilos';

export function CalendarioEnCelular() {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [haciendo, setHaciendo] = useState(false);
  // CV-04: quien atiende clientes elige si trae solo sus turnos o los de todos
  const [atiende, setAtiende] = useState(false);
  const [soloMios, setSoloMios] = useState(true);

  useEffect(() => {
    calendarioApi
      .ver()
      .then((r) => {
        setUrl(r.url);
        setAtiende(!!r.atiende);
      })
      .catch(() => setUrl(null));
  }, []);

  const link = url && atiende && soloMios ? `${url}?solo=mios` : url;
  const webcal = link?.replace(/^https?:/, 'webcal:') ?? '';
  async function crear() {
    setHaciendo(true);
    try {
      setUrl((await calendarioApi.crear()).url);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setHaciendo(false);
    }
  }

  // CV-43: que se entienda qué hace y cómo se usa, según el teléfono
  return (
    <Bloque
      titulo="Ver tus turnos en el celular"
      ayuda="Solo para mirar, sin conectar nada: los turnos y las reuniones del CRM aparecen solos en el calendario de tu teléfono (iPhone, Android u Outlook). Lo que cambies allá no vuelve al CRM."
      accion={<Chip>Solo para mirar</Chip>}
    >
      {url === undefined ? null : url ? (
        <div className="flex flex-col gap-4" data-calendario-pasos>
          {atiende && (
            <div className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Qué turnos trae</span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qué turnos trae">
                {[
                  [true, 'Solo los míos'],
                  [false, 'Los de todo el negocio'],
                ].map(([valor, texto]) => (
                  <button
                    key={String(valor)}
                    type="button"
                    role="radio"
                    aria-checked={soloMios === valor}
                    data-solo-mios={String(valor)}
                    onClick={() => setSoloMios(valor as boolean)}
                    className={pastilla(soloMios === valor)}
                  >
                    {texto as string}
                  </button>
                ))}
              </div>
              <span className="text-2xs text-ink-soft">Elegilo antes de agregarlo. Si después lo querés cambiar, sacá el calendario del teléfono y agregalo de nuevo.</span>
            </div>
          )}
          <ol className="flex flex-col gap-3 text-sm">
            <li className="flex flex-col gap-1.5">
              <span className="font-medium">En el iPhone o en un Android</span>
              <span className="text-2sm text-ink-soft">Abrí esta pantalla en el teléfono y tocá el botón. El iPhone pregunta si te querés suscribir: tocá "Suscribirse". En Android se abre Google Calendar: tocá "Agregar".</span>
              <Button asChild className="self-start">
                <a href={webcal}>
                  <CalendarPlus /> Agregar a mi calendario
                </a>
              </Button>
            </li>
            <li className="flex flex-col gap-1.5">
              <span className="font-medium">Si usás Google Calendar</span>
              <span className="text-2sm text-ink-soft">Se abre Google Calendar con el calendario listo: tocá "Agregar". Te aparece en el celular y en la compu.</span>
              <Button asChild variant="outline" className="self-start">
                <a href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer">
                  Abrir en Google Calendar
                </a>
              </Button>
            </li>
            <li className="flex flex-col gap-1.5">
              <span className="font-medium">En Outlook u otro calendario</span>
              <span className="text-2sm text-ink-soft">Copiá este link y pegalo en "Agregar calendario desde internet" (o "Suscribirse a un calendario").</span>
              <LinkVisible link={link ?? url} />
            </li>
          </ol>
          <p className="text-2xs text-ink-soft">
            Lo nuevo aparece solo: en el iPhone, en menos de una hora; en Google Calendar puede tardar varias horas (lo decide Google). Para lo de último momento, mirá el CRM. El link es personal: no lo compartas. Si lo pasaste sin querer, cortalo y sacá uno nuevo.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={haciendo} onClick={crear}>
              Sacar un link nuevo
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-rojo"
              onClick={async () => {
                if (!await preguntar('¿Cortar el link? El calendario del celular deja de mostrar la agenda del CRM.')) return;
                await calendarioApi.cortar();
                setUrl(null);
                toast.success('Link cortado');
              }}
            >
              <Link2Off /> Cortar el link
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-2sm text-ink-soft">Tocá el botón y después elegí en qué calendario lo querés (iPhone, Android, Google u Outlook). Lleva un minuto.</p>
          <Button className="self-start" variant="outline" disabled={haciendo} onClick={crear}>
            <CalendarPlus /> Ver mis turnos en el celular
          </Button>
        </div>
      )}
    </Bloque>
  );
}
