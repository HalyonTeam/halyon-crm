import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Vacio } from '@/components/halyon/piezas';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ContactoForm } from '@/crm/components/contacto-form';
import { ReunionForm } from '@/crm/components/reunion-form';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useTextos } from '@/crm/lib/rubro';
import { tituloDePagina } from '@/lib/marca';
import { FichaContacto, useFichaContacto } from './ficha-contacto';

function Cargando() {
  return (
    <div className="container-fluid flex flex-col gap-5 pt-6 pb-10">
      <div className="flex items-center gap-4">
        <Skeleton className="size-20 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-7 w-56 rounded-md" />
          <Skeleton className="h-4 w-72 rounded-md" />
        </div>
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

/** La ficha entera de un contacto (rediseño del 04/10): en el celular, con pestañas. */
export function ContactDetailPage() {
  const { contactId } = useParams<{ contactId: string }>();
  const { ficha, error, cargar } = useFichaContacto(contactId);
  const [params, setParams] = useSearchParams();
  const [editar, setEditarEstado] = useState(params.get('editar') === '1');
  const [agendar, setAgendar] = useState(false);
  const t = useTextos();
  const features = useWorkspaceFeatures();
  const soloTurnos = features.hasAppointments && !features.hasSales;
  const setEditar = (v: boolean) => {
    setEditarEstado(v);
    if (!v && params.get('editar')) {
      params.delete('editar');
      setParams(params, { replace: true });
    }
  };

  useEffect(() => {
    if (ficha) document.title = tituloDePagina(`${ficha.contact.name}`);
  }, [ficha]);

  if (error) {
    return (
      <div className="container-fluid py-10">
        <Vacio
          titulo={`No encontramos este ${t.contacto}`}
          texto="Puede que lo hayan borrado. Volvé a la lista y buscalo de nuevo."
          accion={
            <Button asChild variant="outline">
              <Link to="/crm/contactos">Ir a {t.contactos}</Link>
            </Button>
          }
        />
      </div>
    );
  }
  if (!ficha) return <Cargando />;

  const c = ficha.contact;
  const principal = ficha.leads.find((l) => !l.cerrada_at) ?? ficha.leads[0] ?? null;

  return (
    <div className="container-fluid flex max-w-[1180px] flex-col pt-4 pb-10 lg:pt-8">
      <FichaContacto ficha={ficha} variante="pagina" onCambio={cargar} onEditar={() => setEditar(true)} onAgendar={soloTurnos ? undefined : () => setAgendar(true)} />
      <ContactoForm open={editar} onOpenChange={setEditar} contacto={c} onGuardado={() => cargar()} />
      <ReunionForm
        open={agendar}
        onOpenChange={setAgendar}
        contactId={c.id}
        leadId={principal?.id}
        nombre={c.name}
        email={c.email}
        origen="manual"
        responsableSugerido={principal?.assigned_to ?? null}
        onCreada={() => cargar()}
      />
    </div>
  );
}
