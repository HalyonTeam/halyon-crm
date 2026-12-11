// Backup de archivos (SA-12): un archivo que cambia con la misma ruta se
// vuelve a subir (antes solo se subían rutas nuevas).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { archivosParaSubir, huella } from '../../db/backup/diario.mjs';

describe('backup de archivos', () => {
  const foto = { ruta: 'ws/charla/foto.jpg', tamano: 100, etag: '"a1"', cambiado: '2026-09-26T10:00:00Z' };
  const audio = { ruta: 'ws/charla/audio.ogg', tamano: 50, etag: '"b1"', cambiado: '2026-09-26T10:00:00Z' };

  it('sube los nuevos', () => {
    assert.deepEqual(archivosParaSubir([foto, audio], {}).map((a) => a.ruta), [foto.ruta, audio.ruta]);
  });

  it('no vuelve a subir los que no cambiaron', () => {
    const indice = { [foto.ruta]: { huella: huella(foto) }, [audio.ruta]: { huella: huella(audio) } };
    assert.deepEqual(archivosParaSubir([foto, audio], indice), []);
  });

  it('vuelve a subir uno que cambió aunque tenga la misma ruta', () => {
    const indice = { [foto.ruta]: { huella: huella(foto) }, [audio.ruta]: { huella: huella(audio) } };
    const fotoNueva = { ...foto, etag: '"a2"', tamano: 120, cambiado: '2026-09-27T09:00:00Z' };
    assert.deepEqual(archivosParaSubir([fotoNueva, audio], indice).map((a) => a.ruta), [foto.ruta]);
  });
});
