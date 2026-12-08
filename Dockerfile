# syntax=docker/dockerfile:1
# --- build: web bundle + bundled server ------------------------------------
FROM node:24.14.1-alpine@sha256:8510330d3eb72c804231a834b1a8ebb55cb3796c3e4431297a24d246b8add4d5 AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY LICENSE NOTICE ./
COPY games ./games
COPY web ./web
COPY server ./server
COPY scripts ./scripts
RUN npm run build \
 && npx bun build server/index.ts --target bun --outfile out/server.js \
 && npx bun build server/backup.ts --target bun --outfile out/backup.js

# --- runtime: Bun only, no node_modules --------------------------------------
FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
LABEL org.opencontainers.image.title="arcade" \
      org.opencontainers.image.description="Household puzzle PWA" \
      org.opencontainers.image.source="https://github.com/MeshaelR/arcade" \
      org.opencontainers.image.licenses="MIT AND CC-BY-SA-4.0"
WORKDIR /app
ENV NODE_ENV=production PORT=8080 ARCADE_DB=/data/arcade.sqlite ARCADE_DIST=/app/dist
COPY --from=build /src/out/server.js /src/out/backup.js ./
COPY --from=build /src/dist ./dist
COPY --from=build /src/LICENSE /src/NOTICE ./
RUN mkdir -p /data && chown 1000:1000 /data
USER 1000:1000
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["bun", "/app/server.js"]
