FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
# A new volume mounted at /data takes this ownership, so the app never needs root.
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production DB_PATH=/data/intake.db BACKUP_DIR=/data/backups
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/main.js"]
