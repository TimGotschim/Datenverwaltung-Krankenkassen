FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_FILE=/data/kundenakte.db BACKUP_DIR=/data/backups
VOLUME /data
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
