# Chạy web vận hành và demo duyệt cư dân

Trên Windows, mở Docker Desktop và dùng hai cửa sổ **Git Bash** tại thư mục SecurePark. Cửa sổ đầu chạy API, PostgreSQL và hộp thư demo.

```bash
bash scripts/demo-backend.sh
```

Ở cửa sổ thứ hai, chạy web.

```bash
bash scripts/demo-web.sh
```

Mở [SecurePark Web](http://localhost:5173/). Web ở thư mục `web/` và chuyển các yêu cầu `/api/` đến backend ở cổng 3000. Nếu backend dùng cổng khác, đặt `SECUREPARK_API_URL` trước khi khởi động web, ví dụ `SECUREPARK_API_URL=http://127.0.0.1:3001 bash scripts/demo-web.sh`.

Nếu demo thêm app iPhone, mở cửa sổ thứ ba và thay địa chỉ bên dưới bằng IPv4 của máy tính trên Wi-Fi hoặc hotspot đang dùng.

```bash
bash scripts/demo-mobile.sh 172.20.10.2
```

Nếu `mobile/.env` đã trỏ đúng API, chạy `bash scripts/demo-mobile.sh` là đủ. Bạn cũng có thể thêm `--tunnel ngrok` sau IP để tải ứng dụng qua tunnel. Điện thoại vẫn cần truy cập được API tại IP đó.

Script backend chạy seed để các tài khoản demo dùng mật khẩu trong `backend/.env`. Dừng backend, web hoặc Expo bằng `Ctrl+C` trong cửa sổ tương ứng.

Nếu đang dùng PowerShell trên Windows, gọi Git Bash bằng đường dẫn đầy đủ. Lệnh `bash` trong PowerShell có thể mở WSL tùy cấu hình máy.

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/demo-backend.sh
# Chạy ở cửa sổ thứ hai
& "C:\Program Files\Git\bin\bash.exe" scripts/demo-web.sh
# Chỉ chạy nếu demo iPhone, dùng cửa sổ thứ ba và thay IP nếu cần
& "C:\Program Files\Git\bin\bash.exe" scripts/demo-mobile.sh 172.20.10.2
```

## Chạy từng lệnh bằng PowerShell

Chạy từ thư mục SecurePark trên PowerShell. Nếu backend đã chạy, dừng tiến trình đó trước khi áp dụng migration và khởi động lại.

```powershell
docker compose --profile mail up -d --wait
cd backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:deploy
npm.cmd run prisma:seed
$env:DEMO_ACCOUNTS_ENABLED = "true"
npm.cmd run start:dev
```

Mở thêm một PowerShell tại thư mục SecurePark để chạy web.

```powershell
npm.cmd --prefix web ci
npm.cmd --prefix web start
```

- Web vận hành mở tại **http://localhost:5173/**. Đăng nhập bằng `admin@securepark.test` hoặc `staff@securepark.test`. Mật khẩu lấy từ `SEED_DEMO_PASSWORD` trong `backend/.env`.
- Hộp thư demo trên máy tính: **http://localhost:8025**. Dùng khi `NODE_ENV=development` và `MAIL_TRANSPORT=mailpit`. Các thư nằm trong hộp thử, kể cả khi đăng ký bằng địa chỉ miền `example.com`.
- Chạy Expo từ `mobile/` như trước để mở SecurePark. Trong `mobile/.env`, dùng địa chỉ IP máy tính mà điện thoại truy cập được.

Ở màn hình đăng nhập, bấm vai trò trong mục **Tài khoản demo** rồi bấm **Đăng nhập**. Giao diện điền sẵn email và mật khẩu nếu backend dùng mật khẩu mẫu từ `.env.example`. Nếu bạn đã đặt mật khẩu khác trong `SEED_DEMO_PASSWORD`, nhập mật khẩu đó như bình thường. Mục này chỉ hiển thị khi backend chạy ở chế độ development và bật `DEMO_ACCOUNTS_ENABLED`.

## Kịch bản demo

1. Trên web, đăng nhập admin và tạo phòng `A101` trong mục **Phòng**.
2. Trên điện thoại, đăng ký một email demo mới cùng mã phòng `A101`. Mở Mailpit, sao chép mã nhận được và dán vào màn hình **Xác minh email**.
3. Trên web, mở **Tài khoản**, lọc hồ sơ **Chờ duyệt**, chọn cư dân, đối chiếu hồ sơ quản lý phòng rồi duyệt. Nếu từ chối, nhập lý do để cư dân sửa lại mã phòng và nộp lại.
4. Trên điện thoại, nhấn **Cập nhật trạng thái** rồi đăng ký xe mới. Trong web admin, mở **Xác nhận xe**. Sau khi kiểm tra giấy đăng ký hoặc giấy ủy quyền, xác nhận xe. Cư dân có thể chỉnh sửa và gửi lại hồ sơ xe đã bị từ chối.
5. Đăng nhập nhân viên trên web, mở **Nhận xe**, tìm biển số rồi xác nhận xe vào. Nhân viên xem được xe trong bãi và lịch sử. Để trả xe, mở web trên máy trực cổng qua **http://localhost:5173/** hoặc HTTPS, vào **Trả xe → Mở camera** và cho phép trình duyệt dùng webcam. Đưa vé QR trên iPhone vào khung hình. Web đọc QR ngay trong trình duyệt, sau đó gửi mã vé tới backend để kiểm tra trước khi nhân viên nhập biển số và xác nhận xe ra. Có thể nhập mã vé trực tiếp hoặc quét bằng app nhân viên.
6. Để demo **Quên mật khẩu**, đăng xuất, mở tính năng từ màn hình đăng nhập, lấy mã trong Mailpit, rồi đặt mật khẩu mới. Các phiên cũ sẽ bị thu hồi. Với tài khoản cũ đã hoạt động, xác minh email từ màn hình **Cài đặt** trên app hoặc **Email tài khoản** trên web trước khi thử đặt lại mật khẩu.

Hồ sơ cư dân và xe được tạo trước migration giữ quyền sử dụng hiện có. Admin có thể gán phòng cho cư dân cũ sau khi họ xác minh email. Số điện thoại vẫn là thông tin liên hệ tùy chọn.

## Gửi email thật

Đặt `MAIL_TRANSPORT=resend`, `RESEND_API_KEY` và `MAIL_FROM` trong môi trường backend. Địa chỉ gửi phải thuộc tên miền đã được xác minh với [Resend](https://resend.com/docs/api-reference/emails/send-email). Chỉ cấu hình Mailpit trong môi trường thử. Khi đưa cổng vận hành và API lên mạng, phục vụ chúng qua HTTPS.
