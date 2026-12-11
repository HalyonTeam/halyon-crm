import { describe, expect, it } from 'vitest';
import {
  linkMapa,
  lugarDePropiedad,
  mapaEmbebido,
  textoUbicacion,
} from './mapas';

describe('ubicación de las propiedades (P27)', () => {
  it('arma el lugar con la ciudad de la empresa si falta', () => {
    expect(
      lugarDePropiedad({ direccion: 'San Martín 845, Centro' }, 'Tandil'),
    ).toBe('San Martín 845, Centro, Tandil, Argentina');
    expect(
      lugarDePropiedad(
        { direccion: 'Pinto 560', localidad: 'Olavarría' },
        'Tandil',
      ),
    ).toBe('Pinto 560, Olavarría, Argentina');
    expect(
      lugarDePropiedad({ direccion: 'Rivadavia 100, Tandil' }, 'Tandil'),
    ).toBe('Rivadavia 100, Tandil, Argentina');
    expect(lugarDePropiedad({ direccion: '  ' }, 'Tandil')).toBeNull();
  });

  it('links de Google Maps sin clave', () => {
    expect(linkMapa('Pinto 560, Tandil')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Pinto%20560%2C%20Tandil',
    );
    expect(mapaEmbebido('Pinto 560')).toBe(
      'https://www.google.com/maps?q=Pinto%20560&output=embed',
    );
  });

  it('el mensaje para el cliente lleva la dirección y el link', () => {
    const t = textoUbicacion({
      nombre: 'la casa de Villa del Lago',
      direccion: 'Los Aromos 230',
      lugar: 'Los Aromos 230, Tandil, Argentina',
      saludo: 'Carolina Peralta',
    });
    expect(t).toContain(
      'Hola Carolina, te paso la ubicación de la casa de Villa del Lago: Los Aromos 230',
    );
    expect(t).toContain(
      'https://www.google.com/maps/search/?api=1&query=Los%20Aromos%20230',
    );
  });
});
