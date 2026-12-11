// 14/10 (Maxi): la hora de cada empresa según su país, con horario de verano. Sin país,
// Argentina (lo de antes). Sin base: funciones puras y el contexto de empresa.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { desfaseMin, desfaseTexto, diaLocal, fechaYHoraLarga, horaLocal, inicioDelMesLocal, instanteLocal, limitesDelDia, sumarDias } from '../src/lib/hora.js';
import { conEmpresa, datosDeEmpresa, fijarEmpresa, paisDe, zonaActual, zonaDe } from '../src/lib/pais.js';

const AR = 'America/Argentina/Buenos_Aires';

describe('la hora de la empresa', () => {
  it('Argentina: UTC-3 todo el año (lo de antes)', () => {
    assert.equal(desfaseMin(new Date('2026-01-15T12:00:00Z'), AR), -180);
    assert.equal(desfaseMin(new Date('2026-07-15T12:00:00Z'), AR), -180);
    assert.equal(instanteLocal('2026-10-14', 9 * 60 + 30, AR).toISOString(), '2026-10-14T12:30:00.000Z');
    assert.equal(diaLocal(new Date('2026-10-15T02:30:00Z'), AR), '2026-10-14');
    assert.equal(horaLocal(new Date('2026-10-15T02:30:00Z'), AR), '23:30');
  });

  it('España: cambia de hora en verano (y el día empieza a otra hora UTC)', () => {
    assert.equal(desfaseMin(new Date('2026-01-15T12:00:00Z'), 'Europe/Madrid'), 60);
    assert.equal(desfaseMin(new Date('2026-07-15T12:00:00Z'), 'Europe/Madrid'), 120);
    assert.equal(instanteLocal('2026-07-15', 9 * 60, 'Europe/Madrid').toISOString(), '2026-07-15T07:00:00.000Z');
    assert.equal(instanteLocal('2026-12-15', 9 * 60, 'Europe/Madrid').toISOString(), '2026-12-15T08:00:00.000Z');
    // El día del cambio (29/03/2026): las 10 ya son de verano
    assert.equal(instanteLocal('2026-03-29', 10 * 60, 'Europe/Madrid').toISOString(), '2026-03-29T08:00:00.000Z');
    const { inicio, fin } = limitesDelDia(new Date('2026-03-29T12:00:00Z'), 'Europe/Madrid');
    assert.equal((fin - inicio) / 3_600_000, 23, 'ese día tiene 23 horas');
  });

  it('México y Chile', () => {
    assert.equal(instanteLocal('2026-10-14', 9 * 60, 'America/Mexico_City').toISOString(), '2026-10-14T15:00:00.000Z');
    // Chile en horario de verano en enero (UTC-3) y de invierno en julio (UTC-4)
    assert.equal(desfaseMin(new Date('2026-01-15T12:00:00Z'), 'America/Santiago'), -180);
    assert.equal(desfaseMin(new Date('2026-07-15T12:00:00Z'), 'America/Santiago'), -240);
  });

  it('el mes y los días', () => {
    assert.equal(inicioDelMesLocal(new Date('2026-10-14T12:00:00Z'), 0, AR).toISOString(), '2026-10-01T03:00:00.000Z');
    assert.equal(inicioDelMesLocal(new Date('2026-01-14T12:00:00Z'), 1, AR).toISOString(), '2025-12-01T03:00:00.000Z');
    assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
    assert.equal(desfaseTexto(new Date('2026-07-15T12:00:00Z'), 'Europe/Madrid'), '+02:00');
    assert.equal(desfaseTexto(new Date('2026-07-15T12:00:00Z'), AR), '-03:00');
  });
});

describe('el país de la empresa', () => {
  it('sale de negocio.pais, si no de los feriados, si no Argentina', () => {
    assert.equal(paisDe({ config: { negocio: { pais: 'MX' } } }), 'MX');
    assert.equal(paisDe({ config: { turnos: { pais: 'CL' } } }), 'CL');
    assert.equal(paisDe({ config: { turnos: { pais: 'ninguno' } } }), 'AR');
    assert.equal(paisDe(null), 'AR');
  });
  it('la zona: la elegida si es de su país; si no, la principal', () => {
    assert.equal(zonaDe({ config: { negocio: { pais: 'MX', zona_horaria: 'America/Cancun' } } }), 'America/Cancun');
    assert.equal(zonaDe({ config: { negocio: { pais: 'MX', zona_horaria: 'Europe/Madrid' } } }), 'America/Mexico_City');
    assert.equal(datosDeEmpresa({ config: { negocio: { pais: 'ES' } } }).locale, 'es-ES');
  });
  it('dentro del pedido, las funciones usan la zona de la empresa sin pasarla', async () => {
    assert.equal(zonaActual(), AR, 'sin pedido, Argentina');
    await conEmpresa({ config: { negocio: { pais: 'ES' } } }, async () => {
      assert.equal(zonaActual(), 'Europe/Madrid');
      assert.equal(instanteLocal('2026-07-15', 9 * 60).toISOString(), '2026-07-15T07:00:00.000Z');
      assert.match(fechaYHoraLarga('2026-07-15T07:00:00Z'), /09:00/);
    });
    // Una página pública: empieza sin empresa y se fija cuando la encuentra
    await conEmpresa(null, async () => {
      assert.equal(zonaActual(), AR);
      await fijarEmpresa({ id: 'x', config: { negocio: { pais: 'MX' } } });
      await Promise.resolve();
      assert.equal(zonaActual(), 'America/Mexico_City');
    });
  });
});
