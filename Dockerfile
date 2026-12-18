# syntax=docker/dockerfile:1
FROM oven/bun:1-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/data
# Nitro (bun preset) output is self-contained: server + public assets.
COPY --from=build /app/.output ./.output
VOLUME ["/data"]
EXPOSE 3000
CMD ["bun", ".output/server/index.mjs"]
