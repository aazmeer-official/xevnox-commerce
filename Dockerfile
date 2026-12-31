FROM node:22-slim AS build
WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY . .
RUN pnpm install --frozen-lockfile --filter './packages/*' --filter xevnox-commerce && pnpm build
# Keep only the server, the Stripe plugin and their production dependencies.
RUN pnpm --filter @xevnox/commerce-stripe deploy --prod --legacy /out && cp xevnox.config.mjs /out/

FROM node:22-slim
WORKDIR /app
COPY --from=build --chown=node:node /out .
RUN mkdir -p /app/media && chown node:node /app/media
ENV NODE_ENV=production HOST=0.0.0.0 MEDIA_DIR=/app/media
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["sh", "-c", "node node_modules/@xevnox/commerce-server/dist/cli.js migrate && exec node node_modules/@xevnox/commerce-server/dist/cli.js serve"]
