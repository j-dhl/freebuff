FROM node:22.16-alpine
ENV NODE_ENV=production ADMIN_HOST=0.0.0.0 ADMIN_PORT=4173 ADMIN_DB_PATH=/data/admin.sqlite
WORKDIR /srv/admin
COPY --chown=node:node admin/server.mjs admin/package.json /srv/admin/
COPY --chown=node:node admin/public/ /srv/admin/public/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4173/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
