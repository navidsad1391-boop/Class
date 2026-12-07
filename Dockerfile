FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
ENV PORT=4000
ENV NODE_OPTIONS="--max-old-space-size=2048"
# Optional global TURN / region vars: SERVER_REGION, CUSTOM_TURN_URL, CUSTOM_TURN_USER, CUSTOM_TURN_CRED
EXPOSE 4000
VOLUME ["/app/data", "/app/uploads"]
CMD ["npm", "run", "start"]
