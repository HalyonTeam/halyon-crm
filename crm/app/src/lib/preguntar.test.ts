import { describe, expect, it } from 'vitest';
import { armarPregunta, preguntar, suscribirPreguntas } from './preguntar';

describe('T1 · preguntar con el cuadro propio (no confirm del navegador)', () => {
  it('la primera pregunta es el título; lo que borra o saca va en rojo', () => {
    expect(armarPregunta('¿Borrar esta foto?')).toEqual({ titulo: '¿Borrar esta foto?', texto: '', si: 'Sí, seguir', peligro: true });
    const p = armarPregunta('¿Sacar a Ana? Deja de poder entrar.');
    expect(p.titulo).toBe('¿Sacar a Ana?');
    expect(p.texto).toBe('Deja de poder entrar.');
    expect(armarPregunta('En los demás dispositivos se pide el código. ¿Seguimos?').peligro).toBe(false);
  });

  it('responde lo que toca la persona, y una pregunta nueva cancela la anterior', async () => {
    let actual: { responder: (si: boolean) => void } | null = null;
    const corta = suscribirPreguntas((p) => (actual = p));
    const primera = preguntar('¿Borrar?');
    const segunda = preguntar('¿Archivar?');
    expect(await primera).toBe(false);
    actual!.responder(true);
    expect(await segunda).toBe(true);
    corta();
  });
});
