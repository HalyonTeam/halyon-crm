/**
 * Configuración → Equipo y permisos (CF1, Bloque 14): lo que antes eran dos
 * secciones (Equipo y Roles) en una sola, con dos pestañas: quiénes usan el
 * CRM y qué ve y qué hace cada rol. Todo lo de antes sigue igual adentro.
 */
import { ShieldCheck, Users } from '@/components/iconos';
import { useSearchParams } from 'react-router-dom';
import { Segmentado } from '@/components/halyon/pestanas';
import { Equipo } from './equipo';
import { Roles } from './roles';
import { SesionesDelEquipo } from './sesiones-equipo';
import { pestanaEquipo, type PestanaEquipo } from './secciones';

const PESTANAS: { id: PestanaEquipo; nombre: string; icono: typeof Users }[] = [
  { id: 'personas', nombre: 'Personas', icono: Users },
  { id: 'roles', nombre: 'Roles y permisos', icono: ShieldCheck },
];

export function EquipoYPermisos() {
  const [params, setParams] = useSearchParams();
  const actual = pestanaEquipo(params.get('pestana'));
  const ir = (id: PestanaEquipo) => {
    const p = new URLSearchParams(params);
    if (id === 'personas') p.delete('pestana');
    else p.set('pestana', id);
    setParams(p, { replace: true });
  };
  return (
    <div className="flex flex-col gap-5">
      {/* El mismo segmentado que el resto (Maxi, 04/10: todos los botones del mismo tamaño) */}
      <Segmentado etiqueta="Equipo y permisos" rol="tab" ancho opciones={PESTANAS} actual={actual} onCambio={ir} />
      <div role="tabpanel">
        {actual === 'roles' ? (
          <Roles />
        ) : (
          <div className="flex flex-col gap-5">
            <Equipo onVerRoles={() => ir('roles')} />
            {/* CV-158: el dueño cierra la sesión de todos */}
            <SesionesDelEquipo />
          </div>
        )}
      </div>
    </div>
  );
}
