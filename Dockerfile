FROM node:22-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
ENV NODE_ENV=production HOST=0.0.0.0
USER node
EXPOSE 4000
CMD ["sh", "-c", "node packages/server/dist/cli.js migrate && exec node packages/server/dist/cli.js serve"]
