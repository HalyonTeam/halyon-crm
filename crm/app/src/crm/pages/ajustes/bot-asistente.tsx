/**
 * Los tonos del agente (P25): se eligen con un toque en el Laboratorio y las
 * instrucciones se vuelven a armar con las mismas respuestas.
 * CV-120 (10/10): el asistente de "Preguntas" se sacó; lo que preguntaba está
 * ahora en la Entrevista con Pipo.
 */
import type { RespuestasAsistente } from '@/lib/crm-api';

export const TONOS: {
  id: NonNullable<RespuestasAsistente['tono']>;
  nombre: string;
  ejemplo: string;
}[] = [
  {
    id: 'cercano',
    nombre: 'Cercano',
    ejemplo: '¡Hola Carla! Contame qué estás buscando y te ayudo.',
  },
  {
    id: 'profesional',
    nombre: 'Profesional',
    ejemplo: 'Hola, gracias por escribir. ¿Qué necesitás?',
  },
  {
    id: 'divertido',
    nombre: 'Con onda',
    ejemplo: '¡Hola! Llegaste al lugar indicado. ¿Qué andás buscando?',
  },
];

