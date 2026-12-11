// CV-214 (13/10) · Las respuestas del agente: las listas de productos o
// servicios van una por renglón ("• Nombre — $precio") y con emojis medidos;
// lo que el modelo escribe en Markdown se pasa al formato de cada canal.
process.env.IA_MODE = 'simulado';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { formatoDeMensaje, recortarMensaje, reglasFijas } = await import('../src/services/bot.js');
const { perfilDe } = await import('../src/services/plantillas.js');

describe('CV-214 · el formato de los mensajes', () => {
  it('las viñetas de Markdown pasan a "•" y los títulos pierden el numeral', () => {
    const t = formatoDeMensaje('### Lo que tenemos\n- Queso sardo — $18.500\n* Salame — $9.800\n1. Miel — $6.900\n2) Aceite — $9.000');
    assert.equal(t, 'Lo que tenemos\n• Queso sardo — $18.500\n• Salame — $9.800\n• Miel — $6.900\n• Aceite — $9.000');
  });

  it('la negrita: con un asterisco en WhatsApp, sin formato en Instagram y Facebook', () => {
    assert.equal(formatoDeMensaje('La **picada para 4** sale $32.000', 'whatsapp'), 'La *picada para 4* sale $32.000');
    assert.equal(formatoDeMensaje('La **picada para 4** sale $32.000', 'instagram'), 'La picada para 4 sale $32.000');
  });

  it('no toca un texto normal ni un guion en el medio de la frase', () => {
    const t = '¡Hola! Sí, hacemos envíos a todo el país — tardan 3 a 5 días. ¿Te paso los precios?';
    assert.equal(formatoDeMensaje(t), t);
    assert.equal(formatoDeMensaje('a\n\n\n\nb'), 'a\n\nb');
    assert.equal(formatoDeMensaje('• Aceite — $ 9.000'), '• Aceite — $9.000');
  });

  it('un mensaje largo se corta en el último renglón entero', () => {
    const lista = ['Esto tenemos:', ...Array.from({ length: 40 }, (_, i) => `• Producto número ${i + 1} — $${(i + 1) * 1000}`)].join('\n');
    const r = recortarMensaje(lista, 300);
    assert.ok(r.length <= 300);
    assert.match(r.split('\n').at(-1), /^• Producto número \d+ — \$\d+$/, 'el último renglón queda entero');
  });

  it('las reglas fijas piden la lista y los emojis medidos', () => {
    const reglas = reglasFijas(perfilDe({ plantillas: ['ventas'], config: { pedidos: { usar: true } } }), { name: 'Lomada' });
    assert.match(reglas, /un renglón por cada uno que empiece con "• "/);
    assert.match(reglas, /Nunca los pongas todos seguidos en una frase/);
    assert.match(reglas, /Emojis: uno o dos por mensaje/);
    assert.doesNotMatch(reglas, /Sin emojis de más/);
  });
});
