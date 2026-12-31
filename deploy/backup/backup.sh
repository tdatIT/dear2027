#!/bin/sh
# backup        make a copy every night at 02:30 Vietnam time (19:30 UTC)
# backup now    make one copy and stop
# backup list   show the copies in R2
# backup get F  write one encrypted copy to standard output
set -eu
: "${BUCKET:?R2_BACKUP_BUCKET is not set}"
target="r2:$BUCKET"

log() { printf '{"time":"%s","level":"%s","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2"; }

copy() {
	: "${AGE_RECIPIENT:?}"
	name="dear2027-$(date -u +%Y%m%d-%H%M%S).dump"
	work=$(mktemp -d)
	# Two steps on purpose: in a pipe, a failed dump could leave a copy that looks fine.
	if pg_dump --format=custom --no-owner --file="$work/$name" &&
		age --recipient "$AGE_RECIPIENT" --output "$work/$name.age" "$work/$name" &&
		rclone copyto "$work/$name.age" "$target/$name.age"; then
		log INFO "saved $name.age"
		rm -rf "$work"
		# Old copies go only after a new one is safe.
		rclone delete --min-age "${KEEP_DAYS:-7}d" --include 'dear2027-*.dump.age' "$target" || log WARN "could not delete old copies" >&2
	else
		rm -rf "$work"
		log ERROR "backup failed" >&2
		return 1
	fi
}

case "${1:-nightly}" in
now) copy ;;
list) rclone lsl "$target" ;;
get) rclone cat "$target/$2" ;;
nightly)
	while :; do
		now=$(date -u +%s)
		sleep $(((70200 - now % 86400 + 86400) % 86400 + 1))
		copy || true
	done
	;;
*) sed -n '2,5p' "$0" >&2 && exit 2 ;;
esac
