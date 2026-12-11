# Seguridad

## Avisar un problema de seguridad

Si encontrás una falla de seguridad (que alguien vea datos de otra empresa, entre sin permiso, saltee un
límite, etc.), **no abras un issue público**. Avisá en privado desde la pestaña **Security → Report a
vulnerability** de este repositorio.

Contá:

- qué encontraste y qué puede hacer alguien con eso;
- cómo reproducirlo, paso a paso;
- la versión o el commit donde lo viste.

No hay recompensa ni plazos garantizados: el proyecto se entrega **sin soporte**. Igual, los avisos de
seguridad se leen y, si el problema es real, se arregla y se publica el arreglo dando crédito a quien lo
encontró (si lo quiere).

Probá solo contra **tu propia instalación**. No pruebes contra halyon.app ni contra instalaciones de otros.

## Si tenés tu propia instalación

Sos el responsable de cuidarla. Lo mínimo:

- **Secretos fuera del repo:** el `.env` nunca va a git. Si una clave se filtró, cambiala en el servicio
  (Supabase, Firebase, Zernio, OpenAI, el proveedor de mail) y en el `.env`.
- **`SUPABASE_SERVICE_KEY` solo en el servidor:** abre toda la base. La app nunca la usa.
- **`CLAVE_CIFRADO`** cifra las contraseñas de las casillas de mail guardadas: generala una vez
  (`openssl rand -base64 32`) y guardala en un lugar seguro.
- **Actualizá seguido** (`git pull` y `docker compose up -d --build`): los arreglos de seguridad llegan así.
- **Copias de seguridad** prendidas y una restauración de prueba cada tanto (ver `crm/db/README.md`).
- **Firewall:** solo los puertos 22 (SSH), 80 y 443 abiertos. SSH con clave, sin contraseña.
- **Topes de gasto** en OpenAI y en los servicios pagos, para que un error o un abuso no te cueste caro
  (`IA_TOPE_GLOBAL_USD_MES` pone un tope del lado del CRM).

## Cómo está armado (resumen)

- La base solo la toca la API: RLS prendido en todas las tablas, sin políticas para `anon` ni
  `authenticated`.
- Cada empresa ve solo lo suyo: la API filtra todo por empresa y hay pruebas que lo controlan.
- Los webhooks de los canales se verifican con su firma.
- El login es de Firebase (Google o mail y contraseña, con segundo factor opcional).
