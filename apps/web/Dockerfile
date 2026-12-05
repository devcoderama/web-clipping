# apps/web — Next.js (pemakaian pribadi, single-user)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next ./.next
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/public ./public
# Migrasi SQLite jalan saat container start (lihat docker-compose: web
# menjalankan `prisma migrate deploy` sebelum `next start` bila perlu).
EXPOSE 3000
CMD ["npm", "start"]
