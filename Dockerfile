# nexxo-fp: 57ad701c
# One image: the Fastify API (TypeScript run directly by Node 26) plus the built web app.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY api/src ./api/src
COPY api/migrations ./api/migrations
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["sh", "-c", "node api/src/db/migrate.ts && exec node api/src/main.ts"]
