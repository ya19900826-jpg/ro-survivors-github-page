FROM node:24.23.0-alpine3.25
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server/ ./server/
COPY ro-survivors-frontend-2026-12-02/assets/maps/prt_throne/walk.bin ./ro-survivors-frontend-2026-12-02/assets/maps/prt_throne/
COPY ro-survivors-frontend-2026-12-02/assets/maps/anthell02/walk.bin ./ro-survivors-frontend-2026-12-02/assets/maps/anthell02/
COPY ro-survivors-frontend-2026-12-02/standalone-guild-war-*.js ro-survivors-frontend-2026-12-02/standalone-tower-skills.js ro-survivors-frontend-2026-12-02/standalone-glast-heim.js ro-survivors-frontend-2026-12-02/standalone-abyss-lake.js ro-survivors-frontend-2026-12-02/standalone-card-triggers.js ./ro-survivors-frontend-2026-12-02/
COPY ro-survivors-frontend-2026-12-02/standalone-guild-war-history.css ./ro-survivors-frontend-2026-12-02/
COPY ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js ro-survivors-frontend-2026-12-02/standalone-party-protocol.js ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js ./ro-survivors-frontend-2026-12-02/
# The world boss snapshot lives on a volume; a new named volume takes this owner.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/party-server.mjs"]
