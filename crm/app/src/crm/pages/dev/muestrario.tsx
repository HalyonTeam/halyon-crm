/**
 * Muestrario de la base visual (rediseño del 04/10). Solo existe en
 * desarrollo (/crm/piezas): sirve para revisar de un vistazo los tokens, los
 * botones y las piezas nuevas, en claro y en oscuro, antes de usarlas en las
 * pantallas.
 */
import { useState } from 'react';
import { Info, Plus, Wand2 } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Chip, Cifra, Cifras, Encabezado, Estado, Seccion, TiraDeAvisos } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { Contador } from '@/crm/layout/components/nav-badges';
import { cn } from '@/lib/utils';
import { VistaDelAltaArmada } from '@/auth/vista-alta';

const COLORES = [
  ['paper', '#F6F6F8', 'bg-paper'],
  ['paper-2', '#EEEEF2', 'bg-paper-2'],
  ['sheet', '#FFFFFF', 'bg-sheet'],
  ['ink', '#15121F', 'bg-ink'],
  ['ink-soft', '#4E4B5A', 'bg-ink-soft'],
  ['ink-faint', '#67647A', 'bg-ink-faint'],
  ['acento', '#7D54FD', 'bg-acento'],
  ['rojo', 'contadores', 'bg-rojo'],
  ['ámbar', 'para hacer', 'bg-amarillo'],
  ['verde', 'completado', 'bg-verde'],
] as const;

const TIPOS = [
  ['text-cifra', '32/36', 'ARS 164.000'],
  ['text-2xl', '26/32', 'Título de página'],
  ['text-xl', '20/26', 'Título de hoja o diálogo'],
  ['text-lg', '17/24', 'Título de sección'],
  ['text-base', '15/22', 'Lectura: mensajes y notas'],
  ['text-sm', '14/20', 'Filas, controles y casi todo el texto de trabajo'],
  ['text-2sm', '13/18', 'Segunda línea y etiquetas'],
  ['text-2xs', '12/16', 'Detalles, fechas y chips'],
] as const;

function Bloque({ titulo, children, className }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <Seccion titulo={titulo} className={cn('border-t border-line-soft pt-6', className)}>
      <div className="mt-3">{children}</div>
    </Seccion>
  );
}

export function Muestrario() {
  const [quien, setQuien] = useState<'mio' | 'equipo'>('mio');
  const [vista, setVista] = useState<'tablero' | 'lista'>('tablero');
  const [hora, setHora] = useState('10:30');
  const [filtro, setFiltro] = useState('todas');

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 px-4 py-6 sm:px-8 sm:py-8">
      <Encabezado
        antes="Buen día, Maxi"
        titulo="Piezas"
        despues="La base del rediseño: colores, letra, botones y avisos"
        acciones={
          <>
            <Segmentado
              etiqueta="De quién"
              opciones={[
                { id: 'mio', nombre: 'Lo mío' },
                { id: 'equipo', nombre: 'Todo el equipo' },
              ]}
              actual={quien}
              onCambio={setQuien}
            />
            <Button>
              <Plus /> Turno
            </Button>
          </>
        }
      />

      <TiraDeAvisos
        avisos={[
          { tono: 'rojo', texto: '5 clientes esperan respuesta', to: '/crm/chats' },
          { tono: 'rojo', texto: '3 tareas vencidas', to: '/crm/tareas' },
          { tono: 'ambar', texto: '1 oportunidad sin próximo paso', to: '/crm/embudo' },
        ]}
      />

      <Bloque titulo="Tira de avisos: dos, con dato al final y al día">
        <div className="flex flex-col gap-3">
          <TiraDeAvisos
            avisos={[
              { tono: 'rojo', texto: '5 esperan respuesta', to: '/crm/chats' },
              { tono: 'rojo', texto: '3 tareas vencidas', to: '/crm/tareas' },
            ]}
          />
          <TiraDeAvisos
            avisos={[{ tono: 'ambar', texto: '2 turnos por confirmar', to: '/crm/turnos' }]}
            extra={<span className="truncate">Próximo turno 10:30 · Sofía Paz con Carla</span>}
          />
          <TiraDeAvisos avisos={[]} />
        </div>
      </Bloque>

      <Bloque titulo="Números grandes, sin cajas">
        <Cifras>
          <Cifra valor="8" etiqueta="turnos" />
          <Cifra valor="31 %" etiqueta="del día ocupado" />
          <Cifra valor="11" etiqueta="huecos para ofrecer" />
          <Cifra valor="ARS 164.000" etiqueta="Estimado a precio de lista" ayuda={<Info className="size-3.5 text-ink-faint" aria-hidden="true" />} />
        </Cifras>
      </Bloque>

      <Bloque titulo="Botones: tres niveles">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Responder</Button>
            <Button variant="outline">Ver ficha</Button>
            <Button variant="secondary">Editar</Button>
            <Button variant="ghost">Cancelar</Button>
            <Button variant="pipo">
              <Wand2 /> Ver opciones con Pipo
            </Button>
            <Button disabled>Guardar</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">Confirmar</Button>
            <Button size="sm" variant="outline">
              Abrir chat
            </Button>
            <Button size="sm" variant="ghost">
              Ver turno
            </Button>
            <Button size="lg">Enviar</Button>
            <Button size="lg" variant="outline">
              Ver ficha
            </Button>
          </div>
        </div>
      </Bloque>

      <Bloque titulo="Lo elegido, sutil">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Segmentado
              etiqueta="Vista"
              opciones={[
                { id: 'tablero', nombre: 'Tablero' },
                { id: 'lista', nombre: 'Lista' },
              ]}
              actual={vista}
              onCambio={setVista}
            />
            <div className="flex gap-1.5">
              {[
                ['todas', 'Todas'],
                ['sin-leer', 'Sin leer 2'],
                ['mias', 'Mías'],
              ].map(([id, n]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFiltro(id!)}
                  className={cn('h-8 rounded-full px-3 text-2sm font-medium transition-colors', filtro === id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {['09:30', '10:00', '10:30', '11:00', '11:30'].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHora(h)}
                className={cn('h-9 min-w-16 rounded-lg border px-3 text-2sm font-medium tabular-nums', h === hora ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      </Bloque>

      <Bloque titulo="Contadores, estados y chips">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span className="flex items-center gap-2 text-sm">
            Chats <Contador n={5} />
          </span>
          <span className="flex items-center gap-2 text-sm">
            Tareas <Contador n={3} tono="rojo" />
          </span>
          <Estado tono="verde">Confirmado</Estado>
          <Estado tono="ambar">Para confirmar</Estado>
          <Estado tono="rojo">Inactivo</Estado>
          <Chip>Seguimiento</Chip>
          <Chip tono="verde">Propuesta</Chip>
          <Chip tono="ambar">Reservada</Chip>
        </div>
      </Bloque>

      <Bloque titulo="Letra: una escala, siete tamaños">
        <div className="flex flex-col divide-y divide-line-soft">
          {TIPOS.map(([clase, medida, texto]) => (
            <div key={clase} className="flex items-baseline gap-4 py-2.5">
              <span className="w-24 shrink-0 text-2xs text-ink-faint tabular-nums">
                {clase.replace('text-', '')} · {medida}
              </span>
              <span className={cn(clase, clase === 'text-cifra' || clase === 'text-2xl' || clase === 'text-xl' || clase === 'text-lg' ? 'font-semibold' : '')}>{texto}</span>
            </div>
          ))}
        </div>
      </Bloque>

      <Bloque titulo="Colores">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {COLORES.map(([nombre, valor, clase]) => (
            <div key={nombre} className="flex items-center gap-2.5">
              <span className={cn('size-9 shrink-0 rounded-lg ring-1 ring-line-soft', clase)} />
              <span className="flex min-w-0 flex-col">
                <span className="text-2sm font-medium">{nombre}</span>
                <span className="text-2xs text-ink-faint">{valor}</span>
              </span>
            </div>
          ))}
        </div>
      </Bloque>
      <Bloque titulo="Alta: lo que te armo (CV-135)">
        <div className="grid gap-4 sm:grid-cols-3">
          <VistaDelAltaArmada armado={{ plantilla: 'inmobiliaria', tipo_negocio: null }} />
          <VistaDelAltaArmada armado={{ plantilla: 'ventas', tipo_negocio: null, vende: 'productos' }} />
          <VistaDelAltaArmada armado={{ plantilla: 'turnos', tipo_negocio: 'clases' }} />
        </div>
      </Bloque>
    </div>
  );
}
