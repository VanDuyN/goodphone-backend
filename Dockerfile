# check=error=true
FROM node:24-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
# No package needs its install script: better-sqlite3 brings compiled files for Linux.

FROM base AS build
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM base AS packages
RUN npm ci --omit=dev --ignore-scripts

FROM node:24-slim
ENV NODE_ENV=production \
    DATABASE_PATH=/data/goodphone.db \
    UPLOAD_DIR=/data/uploads
WORKDIR /app
COPY package.json ./
COPY --from=packages /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The code stays owned by root; the server can only write to /data.
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
  CMD ["node", "-e", "fetch(`http://localhost:${process.env.PORT || 4000}/ready`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node itself, not npm, so that it receives the signal to stop.
CMD ["node", "--enable-source-maps", "dist/server.js"]
