# The API with its dashboard and background jobs:  docker build -t xevnox-api .
# The image runs one command of the xevnox tool, "serve" unless another is named:  docker run --rm xevnox-api doctor
ARG NODE_IMAGE=node:22-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY . .
# The cache lives outside the image, so a second build downloads only what has changed.
RUN --mount=type=cache,id=pnpm,target=/pnpm pnpm install --frozen-lockfile --store-dir /pnpm --filter xevnox-commerce --filter 'xevnox-api...' \
 && pnpm --filter 'xevnox-api^...' run build \
 && pnpm --store-dir /pnpm --filter xevnox-api deploy --prod --legacy /out \
 && cp xevnox.config.mjs /out/

FROM ${NODE_IMAGE}
WORKDIR /app
# The program belongs to root and runs as "node", so it cannot change its own code. Only the uploads are writable.
COPY --from=build /out .
RUN mkdir -p /app/media && chown node:node /app/media
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 MEDIA_DIR=/app/media
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["node", "node_modules/@xevnox/commerce-server/dist/cli.js"]
CMD ["serve"]
