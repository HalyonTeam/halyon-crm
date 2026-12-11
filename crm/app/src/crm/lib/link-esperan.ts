/**
 * CV-47: a dónde lleva "N clientes esperan respuesta" (Hoy, Pipo). Antes iba a
 * "Sin leer", pero una charla leída y sin contestar no aparecía ahí. Si es un
 * solo cliente, abre directo su charla.
 */
export function linkEsperan(esperan: { id: string; canal?: string }[]): string {
  // 14/10 (Maxi): los mails esperan en Correo, no en Chats (antes llevaba a Chats y no aparecían)
  const mails = esperan.filter((c) => c.canal === 'email');
  if (esperan.length === 1) return mails.length ? `/crm/correo?mail=${esperan[0]!.id}` : `/crm/chats?charla=${esperan[0]!.id}`;
  if (esperan.length && mails.length === esperan.length) return '/crm/correo';
  return '/crm/chats?filtro=sin-responder';
}
