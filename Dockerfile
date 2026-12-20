FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY policies ./policies
ENV HOST=0.0.0.0
USER node
EXPOSE 3210
CMD ["node","src/server.js"]
