# Backup diario del CRM (sin dependencias: Node 22 trae fetch y crypto)
FROM node:22-alpine
WORKDIR /app
COPY r2-s3.mjs diario.mjs programador.mjs ./
ENV TZ=America/Argentina/Buenos_Aires
USER node
CMD ["node", "programador.mjs"]
