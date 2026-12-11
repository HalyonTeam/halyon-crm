import { startEmailPolling } from './lib/email-sync.js';
import { pathToFileURL } from 'node:url';
import { createServer } from './app.js';
import { MARCA, PORT, WORKSPACE_ID } from './config.js';
import { supabase } from './db.js';
import { empezarRecordatorios } from './services/recordatorios.js';
import { apagarTrabajos, empezarTrabajos } from './services/trabajos.js';
import { empezarVigilanciaBackup } from './services/vigilar-backup.js';
import { empezarPruebas } from './services/prueba.js';
import { empezarSeguimientos } from './services/seguimiento.js';
import { empezarAprendizaje } from './services/aprender-charlas.js';
import { zernioConfig } from './lib/zernio.js';
import { empezarCuentasZernio } from './services/zernio-cuentas.js';
import { empezarRevisionPlantillas } from './services/plantillas-estado.js';
import { empezarPedidoDeBasicas } from './services/plantillas-whatsapp.js';
import { empezarVigia } from './services/vigia.js';
import { empezarResumenes } from './services/resumenes.js';
import { empezarBorrados } from './services/borrado-empresa.js';


const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  // Red de seguridad (05/10): un error que nadie atrapó ya tiró la API dos
  // veces (la casilla de mail). Una promesa rechazada sin catch se anota y la
  // API sigue; un error suelto se anota con su motivo y se sale para que
  // Dokploy la levante limpia (antes salía igual, pero sin decir por qué).
  process.on('unhandledRejection', (err) => {
    console.error('[proceso] promesa rechazada sin atrapar:', err?.stack || err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[proceso] error sin atrapar, se reinicia:', err?.stack || err);
    process.exit(1);
  });

  const servidor = createServer();
  // Al publicar, Docker manda SIGTERM y a los 10 s corta a la fuerza: se deja
  // de recibir, se termina lo que estaba en curso y se sale antes.
  let saliendo = false;
  const apagar = async (senal) => {
    if (saliendo) return;
    saliendo = true;
    console.log(`[proceso] ${senal}: apagando ordenado`);
    servidor.close();
    servidor.closeIdleConnections?.();
    const termino = await apagarTrabajos(7_000).catch(() => false);
    if (!termino) console.warn('[proceso] quedó un trabajo en curso: se retoma al volver');
    process.exit(0);
  };
  process.on('SIGTERM', () => apagar('SIGTERM'));
  process.on('SIGINT', () => apagar('SIGINT'));

  servidor.listen(PORT, () => {
    console.log(`halyon-crm-api escuchando en :${PORT}`);

    // Bandeja de trabajos (archivos, contactos, bot y avisos de los canales): retoma
    // lo que quedó pendiente al reiniciar y revisa cada 15 segundos.
    empezarTrabajos();

    // Si pasa más de un día sin backup bueno, avisa por mail (necesita leer R2)
    empezarVigilanciaBackup();

    // 08/10: intentos sospechosos contra la API. Guarda lo anotado cada 15 s,
    // avisa agrupado al Super Admin y borra lo de más de 90 días. SEGURIDAD_VIGIA=off la apaga.
    empezarVigia();

    // Recordatorios de tareas y reuniones (cada minuto). RECORDATORIOS=off los apaga.
    if (process.env.RECORDATORIOS !== 'off') empezarRecordatorios();

    // Pruebas de 14 días (Bloque 8): avisa antes de que venzan y vuelve al plan gratis. Cada hora.
    if (process.env.RECORDATORIOS !== 'off') empezarPruebas();

    // 15/10 (Maxi): a las 24 h del alta, el mail de Maxi preguntando cómo le fue (y si conectó un canal). Cada hora.
    // El seguimiento de las 24 h lo firma una persona: sin MARCA_FIRMA_NOMBRE no sale
    if (process.env.RECORDATORIOS !== 'off' && MARCA.firma.nombre) empezarSeguimientos();

    // 09/10 (CV-104): un cobro con la tarjeta de respaldo sin resultado no deja el plan prendido sin pagar

    // CV-159: las empresas que pidieron borrarse y ya pasaron los 30 días. Cada hora.
    if (process.env.RECORDATORIOS !== 'off') empezarBorrados();

    // CV-160: los resúmenes por mail (del día y de la semana) de quien los prendió. Cada 10 minutos.
    if (process.env.RECORDATORIOS !== 'off') empezarResumenes();

    // 05/10: una vez por semana, Pipo aprende de las charlas del equipo (sugerencias para revisar). Cada 6 horas revisa quién toca.
    if (process.env.RECORDATORIOS !== 'off') empezarAprendizaje();

    // Zernio: el webhook de esta API registrado en Zernio y el estado de las
    // cuentas al día (si se desconectan allá, acá también). ZERNIO_SYNC=off lo apaga.
    if (zernioConfig.hasApiKey && !zernioConfig.simulado && process.env.ZERNIO_SYNC !== 'off') empezarCuentasZernio();

    // 05/10: las plantillas de WhatsApp "en revisión" se revisan cada 15 minutos
    // (por si no llega el aviso de Zernio) y se avisa si Meta contestó.
    if (process.env.RECORDATORIOS !== 'off') empezarRevisionPlantillas();
    // CV-92: las plantillas básicas que le falten a cada WhatsApp conectado se piden solas (una vez por día como mucho)
    if (process.env.RECORDATORIOS !== 'off' && process.env.PLANTILLAS_BASICAS !== 'off') empezarPedidoDeBasicas();

    // Polling de mail (IMAP): recorre los workspaces con la integración
    // `email-imap` activa. Idempotente por Message-ID. Se apaga con
    // EMAIL_POLLING=off (en local queda apagado).
    if (process.env.EMAIL_POLLING === 'off') {
      console.log('[email] polling apagado (EMAIL_POLLING=off)');
    } else {
      const emailPollMs = Number(process.env.EMAIL_POLL_INTERVAL_MS || 120_000);
      startEmailPolling(supabase, WORKSPACE_ID, emailPollMs);
    }
  });
}
