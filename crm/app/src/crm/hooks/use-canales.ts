import { useCallback, useEffect, useState } from 'react';
import { canalesApi, type CuentaCanal, type TareaBot } from '@/lib/crm-api';

// Las cuentas conectadas de la empresa (WhatsApp, Instagram, Facebook, mail).
// Una sola consulta compartida: la usan la bandeja de Chats (para filtrar por
// canal y por cuenta) y Configuración → Canales.
interface Estado {
  cuentas: CuentaCanal[];
  /** La conexión de canales está prendida en este servidor. */
  conexionLista: boolean;
  puedeConectar: boolean;
  /** Cuántas cuentas de cada canal incluye el plan (null = sin límite). */
  cuentasPorCanal: number | null;
  /** 05/10: lo que incluye el plan ("1 canal a elección (WhatsApp o Instagram)") y si entra otra cuenta de cada canal. */
  planCanales: string | null;
  lugar: Record<string, { hay: boolean; texto: string | null }> | null;
  /** Bloque 16 bis: los temas de los agentes prendidos (para filtrar Chats); con uno solo no hay nada que filtrar. */
  temas: { id: TareaBot; nombre: string }[];
  cargado: boolean;
}
let cache: Estado = { cuentas: [], conexionLista: false, puedeConectar: false, cuentasPorCanal: null, planCanales: null, lugar: null, temas: [], cargado: false };
let enCurso: Promise<void> | null = null;
const oyentes = new Set<(e: Estado) => void>();

function cargar(): Promise<void> {
  if (enCurso) return enCurso;
  enCurso = canalesApi
    .list()
    .then((r) => {
      cache = { cuentas: r.cuentas, conexionLista: r.conexion_lista, puedeConectar: r.puede_conectar, cuentasPorCanal: r.cuentas_por_canal ?? null, planCanales: r.plan_canales ?? null, lugar: r.lugar ?? null, temas: r.temas ?? [], cargado: true };
      oyentes.forEach((f) => f(cache));
    })
    .catch(() => {
      cache = { ...cache, cargado: true };
      oyentes.forEach((f) => f(cache));
    })
    .finally(() => {
      enCurso = null;
    });
  return enCurso;
}

/** Vuelve a pedir las cuentas (después de conectar, renombrar o desconectar). */
export function recargarCanales() {
  return cargar();
}

export function useCanales() {
  const [estado, setEstado] = useState(cache);
  useEffect(() => {
    oyentes.add(setEstado);
    if (!cache.cargado) cargar();
    return () => {
      oyentes.delete(setEstado);
    };
  }, []);
  const recargar = useCallback(() => cargar(), []);
  // Las de mensajería (la bandeja Chats) y cuál es el nombre de cada charla según su cuenta
  const deChat = estado.cuentas.filter((c) => c.canal !== 'email');
  const porClave = new Map(estado.cuentas.map((c) => [c.clave, c]));
  return { ...estado, deChat, porClave, recargar };
}
