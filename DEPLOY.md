# Đưa Dear2027 lên mạng

```
Trình duyệt -> web.4tlab.com/dear2027* -> Cloudflare Worker (file tĩnh)
                                             | /dear2027/api/*
                                             v
                         dear2027-api.4tlab.com -> VPS DigitalOcean: Caddy -> Go -> Postgres
```

`web.4tlab.com` là bản ghi `AAAA` trỏ tới `100::`, bật Proxied: địa chỉ giữ chỗ, vì Worker trả lời thay. Worker chỉ nhận phần `/dear2027*`.

Địa chỉ cũ là `game.4tlab.com/dear2027`. Worker vẫn nhận route đó để chuyển các link đã chia sẻ sang địa chỉ mới. Phần còn lại của `game.4tlab.com` thuộc project Pages loto, nên đừng đổi bản ghi DNS `game`.

## Cần chuẩn bị

| Thứ | Bắt buộc? | Lấy ở đâu |
| --- | --- | --- |
| Turnstile site key và secret | Có, thiếu thì backend không khởi động | Cloudflare > Turnstile, thêm hostname `web.4tlab.com` |
| Google client ID và secret | Không, thiếu thì nút Google ẩn | Google Cloud > Google Auth Platform > Clients, loại Web application |
| Resend API key và domain gửi mail | Không, thiếu thì ẩn nút quên mật khẩu | [resend.com](https://resend.com) |
| Khóa service account cho TTS | Không, thiếu thì dùng giọng của máy | Google Cloud, bật Cloud Text-to-Speech API |
| R2: bucket ảnh đại diện, tên `dear2027` | Có, thiếu thì `wrangler deploy` báo lỗi | Cloudflare > R2, để riêng tư |
| R2: bucket giọng đọc | Chỉ khi dùng TTS | Cloudflare > R2 |
| R2: bucket sao lưu | Nên có trước khi mở cho mọi người | Cloudflare > R2 |

Với Google, điền đúng Authorized redirect URI này, và chuyển app sang trạng thái In production:

```
https://web.4tlab.com/dear2027/api/v1/auth/google/callback
```

## Homelab (đang dùng)

Droplet `homelab-ubuntu` chạy Podman và đã có Traefik giữ cổng 80/443 cho các dịch vụ khác, nên bỏ qua bước 1 và Caddy. `deploy/compose.homelab.yaml` cho API đi qua Traefik đó, và Traefik tự lấy chứng chỉ Let's Encrypt.

- Bản ghi `A` `dear2027-api` trỏ tới Homelab, để DNS only như `lt-api`. API vẫn từ chối mọi lượt gọi không có `PROXY_SECRET`.
- Đừng đổi SSL của cả zone sang Full (strict): `iot.4tlab.com` đang dùng chứng chỉ staging nên sẽ hỏng.
- File nằm ở `/root/dear2027`. Trong `.env`, đặt `API_IMAGE=localhost/dear2027-api:latest` và `COMPOSE_FILE=compose.yaml:compose.homelab.yaml`.

Cập nhật backend, chạy trên máy của bạn:

```sh
podman build --platform linux/amd64 -t localhost/dear2027-api:latest backend
podman save -o dear2027-api.tar localhost/dear2027-api:latest
scp dear2027-api.tar root@IP_HOMELAB:/root/dear2027/
ssh root@IP_HOMELAB "cd /root/dear2027 && podman load -i dear2027-api.tar && rm dear2027-api.tar && docker compose up -d --force-recreate api"
```

## 1. VPS

1. Tạo Droplet Ubuntu LTS, 1 GB RAM, Singapore, đăng nhập bằng khóa SSH. Cài Docker Engine kèm Compose theo [hướng dẫn của Docker](https://docs.docker.com/engine/install/ubuntu/).
2. Bật 1 GB swap:
   ```sh
   fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
   ```
3. Tạo Cloud Firewall trong trang DigitalOcean và gắn vào Droplet: cổng 443 chỉ nhận từ [dải IP của Cloudflare](https://www.cloudflare.com/ips/), cổng 22 chỉ nhận từ IP của bạn. Dùng firewall của DigitalOcean, không dựa vào `ufw`, vì Docker mở cổng vượt qua `ufw`.

## 2. Cloudflare DNS và chứng chỉ

1. Thêm bản ghi `A` tên `dear2027-api` trỏ tới IP của VPS, bật Proxied.
2. SSL/TLS > Origin Server > Create Certificate cho `dear2027-api.4tlab.com`.
3. Chế độ SSL phải là Full (strict) với `dear2027-api.4tlab.com`. Nếu không muốn đổi cho cả zone, tạo một Configuration Rule chỉ cho hostname này.

## 3. Bản build backend

VPS 1 GB không nên tự build. Chọn một cách:

- **GitHub Actions:** chuyển `deploy/github-actions/backend.yml` vào `.github/workflows/`, commit rồi push. Push file này cần quyền `workflow`: chạy `gh auth refresh -h github.com -s workflow` một lần trước. Từ đó mỗi lần push, GitHub tự kiểm thử rồi đẩy image lên `ghcr.io/tdatit/dear2027-api`. Package để private thì VPS cần `docker login ghcr.io`.
- **Từ máy của bạn (PowerShell):**
  ```powershell
  podman build --platform linux/amd64 -t ghcr.io/tdatit/dear2027-api:latest backend
  podman save -o dear2027-api.tar ghcr.io/tdatit/dear2027-api:latest
  scp dear2027-api.tar root@IP_VPS:/root/
  ssh root@IP_VPS docker load -i /root/dear2027-api.tar
  ```

## 4. Chạy backend

```sh
scp -r deploy root@IP_VPS:/opt/dear2027      # chạy trên máy của bạn
cd /opt/dear2027                             # từ đây là trên VPS
cp .env.example .env && chmod 600 .env       # rồi điền .env
```

Đặt chứng chỉ ở bước 2 vào `secrets/origin.pem` và `secrets/origin.key`. Nếu dùng TTS, đặt khóa vào `secrets/tts.json` và chạy `chmod 644 secrets/tts.json`, vì backend không chạy bằng root.

```sh
docker compose up -d
docker compose ps
docker compose logs api
```

Backend tự tạo bảng khi khởi động. Cất một bản `APP_SECRET` ở nơi khác: đổi giá trị này thì các lượt chặn người gửi đang có mất tác dụng.

## 5. Frontend

Làm theo mục Deploy trong [`frontend/README.md`](frontend/README.md). `PROXY_SECRET` của Worker phải giống `PROXY_SECRET` trong `.env`; backend từ chối mọi lượt gọi không có giá trị này.

## 6. Kiểm tra

| Mở | Phải thấy |
| --- | --- |
| `https://game.4tlab.com/loto-online` | Trang loto như cũ |
| `https://game.4tlab.com/dear2027/` | Tự chuyển sang `web.4tlab.com/dear2027/` |
| `https://web.4tlab.com/dear2027/` | Màn chào mừng |
| `https://web.4tlab.com/dear2027/api/v1/config` | JSON có `turnstile_site_key` của bạn |
| `https://dear2027-api.4tlab.com/dear2027/api/v1/config` | `forbidden` |

Sau đó đăng ký thử, gửi một tin từ điện thoại khác, rồi xóa tài khoản thử.

## Mail đặt lại mật khẩu

Người dùng bấm Quên mật khẩu, nhập email lúc đăng ký, qua captcha, rồi nhận mail có username và link dùng một lần trong 30 phút. Một email có nhiều tài khoản thì mail có đủ link của từng username, tối đa 10. Mail gửi qua Resend từ `no-reply@mail.4tlab.com`.

1. Ở Resend, thêm domain `mail.4tlab.com`, chép các bản ghi DNS sang Cloudflare ở chế độ DNS only, rồi đợi Resend báo Verified. Để Open tracking và Click tracking tắt, vì click tracking đổi link trong mail.
2. Tạo API key loại Sending access, giới hạn ở domain đó.
3. Chép `deploy/resend.sh` lên cạnh `.env`, rồi chạy `bash resend.sh` trên server. Script hỏi key, gửi một mail thử, lưu key vào `.env` và khởi động lại API.

Gói miễn phí cho 100 mail mỗi ngày. Backend tự dừng ở 90 mail mỗi ngày và 5 mail mỗi giờ cho một địa chỉ. Người dùng luôn thấy cùng một câu trả lời, nên muốn biết mail có lỗi thì xem log: `docker compose logs --no-log-prefix api | grep "email not sent"`.

## Giọng đọc

Tạo bucket R2 riêng tư, token chỉ có quyền Object Read & Write trên bucket đó, rồi điền các biến `TTS_*` và `R2_*`. Bucket cần CORS để trang vẽ được sóng âm:

```json
[{ "AllowedOrigins": ["https://web.4tlab.com"], "AllowedMethods": ["GET"], "AllowedHeaders": ["range"], "MaxAgeSeconds": 3600 }]
```

Backend ngừng gọi Google khi hết `TTS_MONTHLY_CHARS` (mặc định 900.000, dưới mức miễn phí 1 triệu). Nên đặt thêm cảnh báo ngân sách trong Google Cloud.

## Ảnh đại diện

Ảnh nằm trong bucket R2 `dear2027`, gắn vào Worker bằng binding `AVATARS` trong `frontend/wrangler.jsonc`, nên không cần access key nào. Trình duyệt gửi ảnh tới backend; backend kiểm tra, vẽ lại, rồi ghi vào R2 qua Worker ở `/dear2027/avatar/`, dùng chung `PROXY_SECRET`. Backend cũng xóa ảnh cũ theo cách đó, mỗi 10 phút một lượt.

`AVATAR_STORE_URL` trong `compose.yaml` bật tính năng này. Để trống thì nút tải ảnh ẩn đi. Khi cập nhật, deploy Worker trước rồi mới tới backend.

## Sao lưu

1. Trên máy của bạn, chạy `age-keygen -o dear2027-backup.key` ([age](https://github.com/FiloSottile/age)). Giữ file này ngoài VPS; mất nó thì không mở được bản sao lưu nào.
2. Trong `.env`: đặt `AGE_RECIPIENT` là dòng `age1...`, điền `R2_ENDPOINT` và các biến `R2_BACKUP_*`, đặt `COMPOSE_PROFILES=backup`.
3. Chạy:
   ```sh
   docker compose up -d --build
   docker compose exec backup backup now
   docker compose exec backup backup list
   ```

Bản sao lưu chạy lúc 02:30 mỗi đêm và giữ 7 ngày. Dữ liệu người dùng đã xóa còn nằm trong bản sao lưu tối đa chừng đó, đúng như trang Quyền riêng tư đang ghi. Đổi `BACKUP_KEEP_DAYS` thì sửa cả câu đó trong `frontend/src/pages/Privacy.tsx`.

Khôi phục, thử một lần trước ngày mở:

```sh
docker compose exec -T backup backup get TEN_FILE > copy.age          # trên VPS, rồi chép về máy
age -d -i dear2027-backup.key copy.age > copy.dump                    # trên máy, rồi chép copy.dump lên VPS
docker compose stop api
docker compose exec db dropdb -U dear2027 --force dear2027
docker compose exec db createdb -U dear2027 dear2027
docker compose exec -T db pg_restore -U dear2027 --no-owner -d dear2027 < copy.dump
docker compose start api
```

`dropdb` xóa toàn bộ dữ liệu hiện có. Chỉ chạy khi đã chắc `copy.dump` mở được: `pg_restore --list copy.dump`.

## Việc hằng ngày

```sh
docker compose pull api && docker compose up -d api           # cập nhật
docker compose exec api /dear2027 reports                     # các tin bị báo cáo, mỗi tin có một ID
docker compose exec api /dear2027 reports dismiss ID          # báo cáo không đúng, trả tin về riêng tư
docker compose exec api /dear2027 reports remove ID           # xóa tin
docker compose exec api /dear2027 admin password              # tạo tài khoản admin hoặc đổi mật khẩu, rồi in ra
docker compose exec api /dear2027 user password USERNAME      # đặt lại mật khẩu cho một tài khoản, rồi in ra
```

Trang admin ở `https://web.4tlab.com/dear2027/quan-tri`: số tài khoản, số tin, và các tin bị báo cáo kèm nút bỏ qua và xóa. Đăng nhập bằng username `admin`. Mật khẩu ngẫu nhiên chỉ hiện một lần khi chạy lệnh `admin password`; chạy lại lệnh thì mật khẩu cũ hết hiệu lực và mọi máy đang đăng nhập admin bị thoát ra.

Lệnh `user password` dùng khi chủ tài khoản quên mật khẩu mà không nhận được mail, ví dụ vì nhập sai email lúc đăng ký. Xác nhận đúng chủ rồi mới chạy: ai cầm mật khẩu mới cũng đọc được hộp thư. Mật khẩu chỉ hiện một lần, mọi máy đang đăng nhập bị thoát ra, và chủ tài khoản tự đổi lại trong Cài đặt. Tài khoản Google không có mật khẩu nên lệnh sẽ báo lỗi.

## Metrics và log

Prometheus đọc `https://dear2027-api.4tlab.com/dear2027/api/metrics` bằng basic auth. Đặt `METRICS_USERNAME` và `METRICS_PASSWORD` (ít nhất 24 ký tự, tạo bằng `openssl rand -hex 32`) trong `.env`; để trống mật khẩu thì trang này trả 404.

```yaml
- job_name: dear2027-api
  scheme: https
  metrics_path: /dear2027/api/metrics
  basic_auth: { username: prometheus, password_file: /etc/prometheus/secrets/dear2027 }
  static_configs: [{ targets: [dear2027-api.4tlab.com] }]
```

| Cần xem | Metric |
| --- | --- |
| CCU: số người có lượt gọi trong 5 phút gần nhất | `dear2027_active_users` |
| Lượt gọi đang xử lý | `dear2027_http_requests_in_flight` |
| Latency | `dear2027_http_request_duration_seconds` (p95: `histogram_quantile(0.95, sum by (le) (rate(dear2027_http_request_duration_seconds_bucket[5m])))`) |
| Request lỗi | `dear2027_http_request_errors_total`, nhãn `class` là `4xx` hoặc `5xx` |
| Status code | `dear2027_http_requests_total`, nhãn `status` |
| Kết nối database | `dear2027_db_connections`, `dear2027_db_connections_max`, `dear2027_db_connection_waits_total` |
| CPU của API, tính theo số nhân | `rate(process_cpu_seconds_total[5m])` |
| RAM của API | `process_resident_memory_bytes` |
| Goroutine | `go_goroutines` |

CCU phân biệt người dùng theo phiên đăng nhập; khách thì theo mạng và trình duyệt. Số này chỉ nằm trong RAM dưới dạng băm và về 0 khi API khởi động lại.

API ghi log JSON, mỗi lượt gọi một dòng: `docker compose logs --no-log-prefix api`. Log không ghi địa chỉ mạng, link hộp thư hay nội dung tin, nên hãy giữ như vậy.

## Nên biết

- **Hạn mức Worker:** mỗi lượt mở trang và lượt gọi API đi qua Worker, nên tính vào 100.000 lượt mỗi ngày của gói miễn phí.
- **Chặn người gửi kéo dài tối đa 30 ngày,** vì mã kỹ thuật của người gửi bị xóa sau 30 ngày như thiết kế đã hứa.
- **Giới hạn gửi tin:** mỗi mạng gửi được 30 tin mỗi giờ cho một hộp thư và 120 tin mỗi giờ tổng cộng. Một lớp học chung Wi-Fi có thể chạm mức này. Đổi số trong `backend/internal/message/message.go`.
