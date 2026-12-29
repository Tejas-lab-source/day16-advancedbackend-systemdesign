# One image for all backend services. compose.yaml chooses which one to start.
# There is no build step: Node.js runs these TypeScript files directly.
FROM node:26.15.1-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY sql ./sql
COPY src ./src
COPY scripts ./scripts
COPY test ./test
USER node
CMD ["node", "src/command/main.ts"]
