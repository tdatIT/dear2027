FROM --platform=$BUILDPLATFORM docker.io/library/node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && rm -f dist/_headers

FROM docker.io/library/caddy:2.11.9-alpine
# Cổng 8080 không cần quyền đặc biệt, nên bỏ quyền có sẵn của file caddy để chạy được với no-new-privileges.
RUN setcap -r /usr/bin/caddy
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/dist /srv/dear2027
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/dear2027/theme.js"]
