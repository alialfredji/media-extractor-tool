FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates \
    && python3 -m venv /opt/ytdlp \
    && /opt/ytdlp/bin/pip install --no-cache-dir 'yt-dlp[default]==2026.8.19' \
    && ln -s /opt/ytdlp/bin/yt-dlp /usr/local/bin/yt-dlp \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
COPY --from=build --chown=node:node /app /app
USER node
ENV NODE_ENV=production
CMD ["node", "--import", "tsx", "apps/server/src/index.ts"]
