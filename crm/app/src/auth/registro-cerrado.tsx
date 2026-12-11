/**
 * El registro por cuenta propia todavía no está abierto (en producción se
 * abre a propósito): en vez de un formulario que no anda, cómo pedir el alta.
 */
import { Link } from 'react-router-dom';
import { Mail, MessageCircle } from '@/components/iconos';
import { MARCA } from '@/lib/marca';
import { Button } from '@/components/ui/button';

/** El WhatsApp de ventas (VITE_MARCA_WHATSAPP); sin él, el mail de soporte. */
export const WHATSAPP_HALYON = MARCA.whatsappVentas
  ? `https://wa.me/${MARCA.whatsappVentas}?text=${encodeURIComponent(`Hola, quiero probar ${MARCA.nombre}`)}`
  : `mailto:${MARCA.soporte}?subject=${encodeURIComponent(`Quiero probar ${MARCA.nombre}`)}`;

export function RegistroCerrado({ conEntrar = true, betaCompleta = false }: { conEntrar?: boolean; /** 06/10: se llenaron los lugares de la beta. */ betaCompleta?: boolean }) {
  return (
    <div data-registro-cerrado={betaCompleta ? 'beta-completa' : ''}>
      <p className="text-xl leading-8 font-semibold tracking-[-0.02em]">{betaCompleta ? 'Se completaron los lugares de la beta' : 'Todavía damos de alta a mano'}</p>
      <p className="mt-2 text-base text-ink-soft">
        {betaCompleta
          ? 'Ya entraron todas las empresas de esta tanda. Escribinos y te avisamos apenas abramos más lugares.'
          : 'El registro por tu cuenta todavía no está abierto. Escribinos y te armamos tu CRM con tu rubro ya configurado.'}
      </p>
      <Button asChild size="lg" className="mt-5 w-full">
        <a href={WHATSAPP_HALYON} target="_blank" rel="noopener noreferrer">
          {MARCA.whatsappVentas ? <><MessageCircle className="size-4" /> Escribinos por WhatsApp</> : <><Mail className="size-4" /> Escribinos por mail</>}
        </a>
      </Button>
      {conEntrar && (
        <p className="mt-5 text-center text-2sm text-ink-soft">
          ¿Ya te invitaron?{' '}
          <Link to="/login" className="font-medium text-ink underline underline-offset-2">
            Entrá a tu cuenta
          </Link>
        </p>
      )}
    </div>
  );
}
