FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN apk add --no-cache build-base python3 \
    && npm ci --omit=dev

COPY . .
RUN npm run build:native \
    && apk del build-base python3

ENV NODE_ENV=production
ENV PORT=10000

EXPOSE 10000

CMD ["node", "server.js"]
