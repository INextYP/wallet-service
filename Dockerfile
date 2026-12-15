# syntax=docker/dockerfile:1

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# One-shot image for `prisma migrate deploy`. Keeps the Prisma CLI out of the
# runtime image while still applying schema and seed data exactly once.
FROM node:24-alpine AS migrate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# @prisma/client lists the Prisma CLI and TypeScript as peer dependencies; npm
# would auto-install both (plus Prisma Studio) into the runtime image. The
# generated client only needs the runtime, so skip peer auto-install here.
RUN npm ci --omit=dev --ignore-scripts --legacy-peer-deps \
  && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
