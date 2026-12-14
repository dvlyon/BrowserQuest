# The game in one image: the server, which also serves the built client.
# See DEPLOYING.md.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY deploy ./deploy
COPY --from=build /app/client-build ./client-build

# The characters live here: mount a volume to keep them when the container is replaced.
RUN mkdir /data && chown node:node /data
VOLUME /data

USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8000) + '/status').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/src/main.ts", "deploy/config.json"]
