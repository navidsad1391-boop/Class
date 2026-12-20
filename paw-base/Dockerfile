FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY server ./server
USER node
ENV NODE_ENV=production PORT=4100 BIND_HOST=0.0.0.0
EXPOSE 4100
CMD ["node","server/index.mjs"]
