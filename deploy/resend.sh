#!/bin/bash
# Asks for the Resend API key, sends a test email with it, saves it in .env and restarts the API.
set -euo pipefail
cd "$(dirname "$0")"
from=$(sed -n 's/^MAIL_FROM=//p' .env); from=${from:-Dear2027 <no-reply@mail.4tlab.com>}
read -rsp 'Dan Resend API key roi Enter (man hinh khong hien gi): ' key; echo
key=$(printf %s "$key" | tr -d '[:space:]')
[[ $key =~ ^re_[A-Za-z0-9_]{10,200}$ ]] || { echo 'Key phai bat dau bang re_. Chay lai lenh nhe.'; exit 1; }
read -rp 'Email cua ban de nhan mail thu: ' to
to=$(printf %s "$to" | tr -d '[:space:]')
[[ $to =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || { echo 'Email khong dung dang. Chay lai lenh nhe.'; exit 1; }
# The key goes through standard input, so that it does not show in the list of processes.
r=$(printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -s -m 20 -K - -H 'Content-Type: application/json' -A dear2027/1.0 \
  --data "{\"from\":\"$from\",\"to\":[\"$to\"],\"subject\":\"Mail thu Dear2027\",\"text\":\"Dear2027 da gui duoc mail.\"}" \
  "${RESEND_URL:-https://api.resend.com}/emails") || r=
case $r in
  *'"id"'*) ;;
  *'not verified'*) echo 'Key dung, nhung Resend chua xac minh xong domain. Doi Resend hien Verified roi chay lai lenh.'; exit 1 ;;
  *'API key'*) echo 'Resend bao key sai hoac da tat. Chep lai roi chay lai lenh.'; exit 1 ;;
  '') echo 'Chua ket noi duoc voi Resend. Thu lai sau.'; exit 1 ;;
  *) echo "Resend tu choi: $r"; exit 1 ;;
esac
umask 077
{ grep -v '^RESEND_API_KEY=' .env; printf 'RESEND_API_KEY=%s\n' "$key"; } > .env.new
mv .env.new .env
echo 'Da gui mail thu va luu key. Dang bat Quen mat khau...'
docker compose up -d --no-deps api >/dev/null 2>&1 || { echo 'Da luu nhung API chua khoi dong lai. Nhan Claude nhe.'; exit 1; }
echo 'Xong. Kiem tra hop thu (ca muc Spam), roi nhan Claude "xong".'
