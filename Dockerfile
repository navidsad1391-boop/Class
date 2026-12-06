FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000
VOLUME ["/app/data", "/app/uploads"]
CMD ["npm", "run", "start"]
