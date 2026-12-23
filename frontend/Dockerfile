FROM node:22-alpine AS base
WORKDIR /app
RUN npm install -g npm@11.15.0

FROM base AS build
COPY package.json package-lock.json .npmrc ./
COPY packages/00/package.json packages/00/
# Build tools must be installed even when deployment sets NODE_ENV=production.
RUN npm ci --include=dev --include=optional --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
