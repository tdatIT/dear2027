FROM docker.io/library/postgres:18.7-alpine
RUN apk add --no-cache age rclone
COPY backup.sh /usr/local/bin/backup
RUN chmod 755 /usr/local/bin/backup
USER postgres
ENTRYPOINT ["/usr/local/bin/backup"]
