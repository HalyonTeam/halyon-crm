/**
 * T1 (decisión de Maxi del 05/10): antes de sellar la tarjeta de fidelidad,
 * "¿Vino a este turno?". Si tiene un turno (o una reserva) que ya empezó y
 * nadie marcó:
 *   - "Sí, vino": se marca Vino y eso suma en la tarjeta (como desde el turno);
 *   - "No vino": se marca No vino y no se suma;
 *   - "Vino sin turno": se suma a mano (el turno queda como estaba).
 * Si no tiene ninguno, se suma directo, como antes.
 */
import { useState } from 'react';
import { CalendarCheck } from '@/components/iconos';
import { preguntar } from '@/lib/preguntar';
import { ApiError, fidelidadApi, salonApi, turnosApi, type SumoTarjeta, type TurnoPorSellar } from '@/lib/crm-api';
import { textoDelSello } from '@/crm/pages/turnos/util';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Respuesta = 'vino' | 'no_vino' | 'sin_turno' | null;

/** "Corte · jueves 8 de octubre, 10:00". */
export const turnoEnTexto = (t: TurnoPorSellar) => `${t.que} · ${t.cuando}`;

/** Lo que se avisa después de marcar "No vino" desde la tarjeta. */
export const textoNoVino = (t: TurnoPorSellar) => `Quedó como que no vino ${t.tipo === 'reserva' ? 'a su reserva' : 'a su turno'} (${t.cuando}). No se sumó en la tarjeta.`;

export function useSumarSello() {
  const [pendiente, setPendiente] = useState<{ turno: TurnoPorSellar; nombre: string; responder: (r: Respuesta) => void } | null>(null);

  const preguntarVino = (turno: TurnoPorSellar, nombre: string) =>
    new Promise<Respuesta>((resolver) =>
      setPendiente({
        turno,
        nombre,
        responder: (r) => {
          setPendiente(null);
          resolver(r);
        },
      }),
    );

  /** Marca el turno (o la reserva) y devuelve lo que sumó, si sumó. AU-62: si completa la tarjeta, se confirma. */
  async function marcar(t: TurnoPorSellar, estado: 'completed' | 'no_show'): Promise<{ tarjeta?: SumoTarjeta } | null> {
    const hacer = (confirmar_premio?: boolean) =>
      t.tipo === 'reserva' ? salonApi.cambiar(t.id, { estado, confirmar_premio }) : turnosApi.cambiarConTarjeta(t.id, { estado, confirmar_premio });
    try {
      return await hacer();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'completa_tarjeta')) throw e;
      if (!(await preguntar(e.message, { si: 'Sí, vino' }))) return null;
      return hacer(true);
    }
  }

  /**
   * Suma lo de una visita en la tarjeta de `contacto`, preguntando antes si
   * vino al turno. Devuelve el texto para avisar, o null si se canceló.
   */
  async function sumar(contacto: string, nombre: string, avisoSuma: string): Promise<string | null> {
    try {
      await fidelidadApi.sumar(contacto);
      return avisoSuma;
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'vino_al_turno')) throw e;
    }
    const turno = await fidelidadApi.porSellar(contacto);
    if (!turno) {
      await fidelidadApi.sumar(contacto, { sin_turno: true });
      return avisoSuma;
    }
    const r = await preguntarVino(turno, nombre);
    if (!r) return null;
    if (r === 'sin_turno') {
      await fidelidadApi.sumar(contacto, { sin_turno: true });
      return avisoSuma;
    }
    const hecho = await marcar(turno, r === 'vino' ? 'completed' : 'no_show');
    if (!hecho) return null;
    if (r === 'no_vino') return textoNoVino(turno);
    return hecho.tarjeta ? textoDelSello(nombre, hecho.tarjeta) : avisoSuma;
  }

  const p = pendiente;
  const dialogo = (
    <Dialog open={!!p} onOpenChange={(v) => !v && p?.responder(null)}>
      <DialogContent className="max-w-sm" data-vino-al-turno>
        <DialogHeader>
          <DialogTitle className="text-lg">¿Vino a {p?.turno.tipo === 'reserva' ? 'esta reserva' : 'este turno'}?</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">
            Para sumar en la tarjeta de {p?.nombre.split(' ')[0] || 'tu cliente'}, primero marcá si vino.
          </DialogDescription>
        </DialogHeader>
        {p && (
          <p className="flex items-center gap-2.5 rounded-lg bg-paper-2 px-3 py-2.5 text-sm">
            <CalendarCheck className="size-4 shrink-0 text-ink-soft" />
            <span className="first-letter:uppercase">{turnoEnTexto(p.turno)}</span>
          </p>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => p?.responder('no_vino')} data-no-vino>
              No vino
            </Button>
            <Button onClick={() => p?.responder('vino')} data-si-vino>
              Sí, vino: sumar
            </Button>
          </div>
          <button type="button" onClick={() => p?.responder('sin_turno')} className="self-center text-2sm text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink sm:self-end" data-sin-turno>
            Vino sin turno: sumar igual
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { sumar, dialogo };
}
