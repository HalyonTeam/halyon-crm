FROM node:22-alpine

# ffmpeg: convierte las notas de voz grabadas en el navegador a OGG/Opus para WhatsApp
RUN apk add --no-cache ffmpeg

WORKDIR /app

RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY src ./src

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

# Auditoría del 03/10 (punto 4): si la API deja de contestar, Docker la marca enferma y la reinicia.
# Vale cualquier respuesta (también el 503 de "la base no contesta"): reiniciar la API no arregla la base.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(()=>process.exit(0)).catch(()=>process.exit(1))"

USER node
CMD ["node", "src/server.js"]
