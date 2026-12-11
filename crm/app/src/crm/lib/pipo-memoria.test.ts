// F3: la charla con Pipo no se pierde al recargar, y es de cada persona en
// cada empresa.
import { describe, expect, it } from 'vitest';
import { borrarMemorias, claveMemoria, guardarMemoria, leerMemoria, MAXIMO_TEXTO, memoriaVacia, paraMandar } from './pipo-memoria';

function almacen() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    _m: m,
  };
}

describe('la charla con Pipo queda al recargar (F3)', () => {
  it('lo guardado se vuelve a leer igual', () => {
    const a = almacen();
    const k = claveMemoria('empresa-1', 'persona-1');
    const charla = { ...memoriaVacia(), ayuda: [{ rol: 'usuario' as const, texto: '¿Qué tengo hoy?' }, { rol: 'asistente' as const, texto: 'Tenés 2 turnos.' }], semilla: 7 };
    guardarMemoria(k, charla, a);
    expect(leerMemoria(k, a)).toEqual(charla);
  });

  it('es de cada persona y de cada empresa', () => {
    const a = almacen();
    guardarMemoria(claveMemoria('e1', 'p1'), { ...memoriaVacia(), ayuda: [{ rol: 'usuario', texto: 'mío' }] }, a);
    expect(leerMemoria(claveMemoria('e1', 'p2'), a).ayuda).toEqual([]);
    expect(leerMemoria(claveMemoria('e2', 'p1'), a).ayuda).toEqual([]);
    expect(claveMemoria(null, 'p1')).toBeNull();
  });

  it('"Empezar de nuevo" la borra, y salir de la cuenta borra todas', () => {
    const a = almacen();
    const k = claveMemoria('e1', 'p1');
    guardarMemoria(k, { ...memoriaVacia(), ayuda: [{ rol: 'usuario', texto: 'hola' }] }, a);
    guardarMemoria(k, memoriaVacia(), a);
    expect(a._m.size).toBe(0);
    guardarMemoria(k, { ...memoriaVacia(), practica: [{ rol: 'asistente', texto: 'hola' }] }, a);
    a.setItem('otra-cosa', 'x');
    borrarMemorias(a);
    expect([...a._m.keys()]).toEqual(['otra-cosa']);
  });

  it('si lo guardado está roto o el navegador no deja guardar, arranca vacía sin romperse', () => {
    const a = almacen();
    const k = claveMemoria('e1', 'p1');
    a.setItem(k!, '{roto');
    expect(leerMemoria(k, a)).toEqual(memoriaVacia());
    a.setItem(k!, JSON.stringify({ ayuda: [{ rol: 'hacker', texto: 1 }, { rol: 'usuario', texto: 'ok' }] }));
    expect(leerMemoria(k, a).ayuda).toEqual([{ rol: 'usuario', texto: 'ok' }]);
    const bloqueado = { ...almacen(), setItem: () => { throw new Error('QuotaExceeded'); }, getItem: () => { throw new Error('bloqueado'); } };
    expect(() => guardarMemoria(k, { ...memoriaVacia(), ayuda: [{ rol: 'usuario', texto: 'x' }] }, bloqueado)).not.toThrow();
    expect(leerMemoria(k, bloqueado)).toEqual(memoriaVacia());
  });

  it('guarda solo lo último de una charla larga', () => {
    const a = almacen();
    const k = claveMemoria('e1', 'p1');
    const ayuda = Array.from({ length: 60 }, (_, i) => ({ rol: 'usuario' as const, texto: `m${i}` }));
    guardarMemoria(k, { ...memoriaVacia(), ayuda }, a);
    const l = leerMemoria(k, a).ayuda;
    expect(l).toHaveLength(40);
    expect(l[l.length - 1]?.texto).toBe('m59');
  });
});

describe('lo que se le manda a la API (AU-17)', () => {
  it('después de muchas preguntas manda solo los últimos 40 mensajes', () => {
    const muchos = Array.from({ length: 41 }, (_, i) => ({ rol: i % 2 ? ('asistente' as const) : ('usuario' as const), texto: `m${i}` }));
    const r = paraMandar(muchos);
    expect(r).toHaveLength(40);
    expect(r[0]!.texto).toBe('m1');
    expect(r[r.length - 1]!.texto).toBe('m40');
  });
  it('un adjunto largo se recorta a 4000 caracteres (la API no lo rechaza)', () => {
    const r = paraMandar([{ rol: 'usuario', texto: 'x'.repeat(6000) }]);
    expect(r[0]!.texto).toHaveLength(MAXIMO_TEXTO);
  });
  it('no manda las acciones, solo rol y texto', () => {
    expect(paraMandar([{ rol: 'asistente', texto: 'Listo', acciones: [{ tipo: 'tarea', id: '1', titulo: 't', cuando: null }] }])[0]).toEqual({ rol: 'asistente', texto: 'Listo' });
  });
});
