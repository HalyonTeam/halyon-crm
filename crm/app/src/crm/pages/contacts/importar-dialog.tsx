import { useRef, useState } from 'react';
import { FileUp } from '@/components/iconos';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { adivinarColumnas, COLUMNAS_CONTACTO, descargar, escribirCsv, leerCsv, type CampoContacto } from '@/lib/csv';
import { contactsApi, type ContactoImportado } from '@/lib/crm-api';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';

const NOMBRE_CAMPO: Record<CampoContacto, string> = {
  name: 'Persona',
  company: 'Negocio',
  phone: 'WhatsApp / teléfono',
  email: 'Mail',
  instagram: 'Instagram',
  website: 'Web',
  rubro: 'Rubro',
  ciudad: 'Ciudad',
  notes: 'Notas',
};

type Paso = 'archivo' | 'columnas' | 'listo';

function descargarModelo() {
  descargar(
    'modelo-contactos.csv',
    escribirCsv([
      ['Nombre', 'Negocio', 'WhatsApp', 'Mail', 'Instagram', 'Web', 'Rubro', 'Ciudad', 'Notas'],
      ['Carla Gómez', 'Pet Shop Luna', '249 454-0000', 'carla@petshopluna.com', '@petshopluna', '', 'Pet shop', 'Tandil', 'La encontré en Google Maps'],
    ]),
  );
}

/** Importar contactos desde un CSV (Excel, Google Sheets). No duplica. */
export function ImportarDialog({ open, onOpenChange, onListo }: { open: boolean; onOpenChange: (v: boolean) => void; onListo: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [paso, setPaso] = useState<Paso>('archivo');
  const [nombreArchivo, setNombreArchivo] = useState('');
  const [encabezados, setEncabezados] = useState<string[]>([]);
  const [filas, setFilas] = useState<string[][]>([]);
  const [mapa, setMapa] = useState<(CampoContacto | null)[]>([]);
  const [completar, setCompletar] = useState(true);
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<{ creados: number; completados: number; salteados: { fila: number; motivo: string }[]; aviso?: string } | null>(null);

  function reiniciar() {
    setPaso('archivo');
    setNombreArchivo('');
    setEncabezados([]);
    setFilas([]);
    setMapa([]);
    setResultado(null);
  }

  async function elegir(file: File | undefined) {
    if (!file) return;
    if (file.size > 5_000_000) {
      toast.error('El archivo es muy grande (máximo 5 MB).');
      return;
    }
    const texto = await file.text();
    const todo = leerCsv(texto);
    if (todo.length < 2) {
      toast.error('El archivo no tiene filas. Revisá que sea un CSV con encabezados.');
      return;
    }
    const [enc, ...resto] = todo;
    setNombreArchivo(file.name);
    setEncabezados(enc!);
    setFilas(resto.slice(0, 2000));
    setMapa(adivinarColumnas(enc!));
    setPaso('columnas');
    if (resto.length > 2000) toast.info('Se importan las primeras 2.000 filas.');
  }

  const contactos: ContactoImportado[] = filas.map((f) => {
    const c: ContactoImportado = {};
    mapa.forEach((campo, i) => {
      if (campo && f[i]) c[campo] = f[i];
    });
    return c;
  });
  const sinNadaUtil = !mapa.some((m) => m === 'name' || m === 'company' || m === 'phone' || m === 'email');

  async function importar() {
    setImportando(true);
    try {
      const r = await contactsApi.importar(contactos, completar);
      setResultado(r);
      setPaso('listo');
      onListo();
    } catch (err) {
      toast.error(`No se pudo importar: ${(err as Error).message}`);
    } finally {
      setImportando(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setTimeout(reiniciar, 200);
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg">Importar contactos</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">
            Desde un archivo CSV (Excel o Google Sheets: "Descargar como CSV"). No se repiten: si el teléfono o el mail ya está, se completan los datos que falten.
          </DialogDescription>
        </DialogHeader>

        {paso === 'archivo' && (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                elegir(e.dataTransfer.files[0]);
              }}
              className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-paper px-6 py-10 text-center transition-colors hover:bg-paper-2"
            >
              <FileUp className="size-6 text-ink-soft" />
              <span className="text-base font-medium">Elegí o arrastrá el archivo</span>
              <span className="text-2sm text-ink-soft">CSV de hasta 2.000 contactos</span>
            </button>
            <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => elegir(e.target.files?.[0])} />
            <p className="text-2sm text-ink-soft">
              ¿No sabés cómo armarlo?{' '}
              <button type="button" onClick={descargarModelo} className="font-medium text-ink underline underline-offset-2">
                Descargá el modelo
              </button>
              .
            </p>
          </div>
        )}

        {paso === 'columnas' && (
          <div className="flex flex-col gap-4">
            <p className="text-2sm">
              <span className="font-medium">{nombreArchivo}</span>: {plural(filas.length, 'fila', 'filas')}. Revisá qué es cada columna.
            </p>
            <div className="max-h-[42vh] overflow-auto rounded-xl border border-line">
              <table className="w-full text-2sm">
                <thead className="sticky top-0 bg-paper">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">Columna del archivo</th>
                    <th className="px-3 py-2 text-start font-medium">Es</th>
                    <th className="px-3 py-2 text-start font-medium">Ejemplo</th>
                  </tr>
                </thead>
                <tbody>
                  {encabezados.map((h, i) => (
                    <tr key={i} className="border-t border-line-soft">
                      <td className="px-3 py-2">{h || `Columna ${i + 1}`}</td>
                      <td className="px-3 py-1.5">
                        <select
                          value={mapa[i] ?? ''}
                          onChange={(e) => {
                            const v = (e.target.value || null) as CampoContacto | null;
                            setMapa((m) => m.map((x, j) => (j === i ? v : x === v && v ? null : x)));
                          }}
                          className="h-9 w-full rounded-md border border-line bg-sheet px-2 text-2sm lg:h-8"
                          aria-label={`Qué es la columna ${h}`}
                        >
                          <option value="">No importar</option>
                          {(Object.keys(COLUMNAS_CONTACTO) as CampoContacto[]).map((c) => (
                            <option key={c} value={c}>
                              {NOMBRE_CAMPO[c]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-2 text-ink-soft">{filas.find((f) => f[i])?.[i] ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5">
              <span className="text-sm">Si ya existe, completar los datos que le falten</span>
              <Switch checked={completar} onCheckedChange={setCompletar} />
            </label>
            {sinNadaUtil && <p className="text-2sm text-rojo">Elegí al menos una columna de persona, negocio, teléfono o mail.</p>}
          </div>
        )}

        {paso === 'listo' && resultado && (
          <div className="flex flex-col gap-3">
            <p className="text-base">
              Listo: {plural(resultado.creados, 'contacto nuevo', 'contactos nuevos')}
              {resultado.completados > 0 && ` y ${plural(resultado.completados, 'completado', 'completados')}`}.
            </p>
            {/* CV-49: el plan Gratis tiene tope de contactos cargados a mano */}
            {resultado.aviso && <p className="rounded-xl bg-ambar-bg px-3 py-2 text-2sm text-ambar">{resultado.aviso}</p>}
            {resultado.salteados.length > 0 && (
              <div className="rounded-xl border border-line">
                <p className="border-b border-line-soft px-3 py-2 text-2sm font-medium">
                  {plural(resultado.salteados.length, 'fila salteada', 'filas salteadas')}
                </p>
                <ul className="max-h-48 overflow-auto px-3 py-2 text-2sm text-ink-soft">
                  {resultado.salteados.slice(0, 100).map((s) => (
                    <li key={s.fila}>
                      Fila {s.fila + 1}: {s.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter className={cn('gap-2', paso === 'archivo' && 'hidden')}>
          {paso === 'columnas' && (
            <>
              <Button variant="outline" onClick={reiniciar}>
                Elegir otro archivo
              </Button>
              <Button onClick={importar} disabled={importando || sinNadaUtil}>
                {importando ? 'Importando…' : `Importar ${plural(filas.length, 'fila', 'filas')}`}
              </Button>
            </>
          )}
          {paso === 'listo' && <Button onClick={() => onOpenChange(false)}>Cerrar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
