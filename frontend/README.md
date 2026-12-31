# Dear2027 frontend

React, TypeScript, Vite và Tailwind CSS. Chạy tại `web.4tlab.com/dear2027` dưới dạng một Cloudflare Worker kèm file tĩnh. Worker chuyển các lượt gọi `/dear2027/api/*` tới backend trên VPS.

## Chạy trên máy

Cần Node 22.18 trở lên.

```sh
npm install
npm run dev        # http://localhost:5173/dear2027/ , gọi backend ở http://localhost:8080
npm run dev:mock   # không cần backend, dùng dữ liệu giả
```

Dữ liệu giả nhận thêm tham số trên URL: `?khach` (chưa đăng nhập), `?admin` (mở được `/quan-tri`), `?google` (tài khoản Google mới), `?google=cu` (tài khoản Google cũ chưa có username), `?trong` (hộp thư trống), `?tts` (giọng đọc bị lỗi), `?tts=cho` (giọng đọc đang chuẩn bị).

Đổi địa chỉ backend khi dev bằng biến môi trường `API_PROXY`.

## Kiểm tra

```sh
npm run build
npm test
npm run lint
```

Muốn thử đúng như khi lên Cloudflare: chép `.dev.vars.example` thành `.dev.vars`, chạy `npm run build` rồi `npm run preview:worker`.

Khi `../openapi.yaml` đổi, chạy `npm run gen:api`. Ảnh xem trước link vẽ lại bằng `node scripts/og.mjs`.

## Deploy

1. Đặt địa chỉ backend vào `API_ORIGIN` trong `wrangler.jsonc`. Địa chỉ này phải là một subdomain khác `web.4tlab.com`, có HTTPS.
2. `npx wrangler login`
3. `npm run deploy`
4. `npx wrangler secret put PROXY_SECRET`, nhập đúng giá trị `PROXY_SECRET` của backend. Không ghi giá trị này vào file trong repo.

Route `game.4tlab.com/dear2027*` là địa chỉ cũ, Worker chỉ dùng để chuyển sang `web.4tlab.com`. Phần còn lại của `game.4tlab.com` thuộc project Pages loto. Sau khi deploy, mở thử `web.4tlab.com/dear2027/`, `game.4tlab.com/dear2027/` và `game.4tlab.com/loto-online`.

Lượt tải file tĩnh không tính phí. Lượt mở trang và lượt gọi API đi qua Worker, nên tính vào hạn mức 100.000 lượt mỗi ngày của gói Free.

Site key Turnstile, đăng nhập Google và giọng đọc được bật ở backend. Frontend đọc các lựa chọn này từ `GET /config`, không cần build lại.

## Docker

Dùng khi muốn chạy web trên VPS thay cho Cloudflare Workers. Image gồm file tĩnh và Caddy, nghe ở cổng 8080, phục vụ tại `/dear2027/`.

```sh
docker build -t dear2027-web .
docker run --rm -p 8081:8080 -e API_UPSTREAM=host.docker.internal:8080 dear2027-web
```

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `API_UPSTREAM` | `api:8080` | Địa chỉ backend |
| `PROXY_SECRET` | trống | Phải giống `PROXY_SECRET` của backend khi chạy production |
| `TRUSTED_PROXIES` | `127.0.0.1/32` | Dải IP của proxy đứng trước, để lấy đúng IP người dùng. Thiếu giá trị này thì backend tính giới hạn lượt gửi theo IP của proxy, tức là gộp chung mọi người. |

Khác với Worker: khi dán link `/u/...` lên mạng xã hội, bản xem trước không có tên chủ hộp thư. Image không tự lo HTTPS, cần một proxy có HTTPS đứng trước.

## Kiểm thử trên trình duyệt

`e2e/` thử đăng ký, đăng nhập, đăng xuất và chuyển tài khoản bằng Chrome trên máy, với API, Worker và hai trang giả làm Google và Resend. Cần Go, Chrome và một Postgres 18 trống:

```sh
podman run -d --name dear2027-e2e-pg -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD=dev docker.io/library/postgres:18.7-alpine
TEST_DATABASE_URL='postgres://postgres:dev@127.0.0.1:55439/postgres' npm run test:e2e
podman rm -f dear2027-e2e-pg
```

Dùng Postgres mới cho mỗi lần chạy, vì API chỉ cho mỗi mạng đăng ký 20 tài khoản một giờ.
