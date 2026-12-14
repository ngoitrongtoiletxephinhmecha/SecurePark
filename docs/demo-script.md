
# SecurePark — Kịch bản Demo 5–7 phút (3 vai trò)

## Chuẩn bị trước khi demo
1. Khởi chạy PostgreSQL và áp dụng migration + seed:
   ```bash
   docker compose up -d --wait
   cd backend
   npm run prisma:migrate:deploy
   npm run prisma:seed
   npm run start:dev
   ```
2. Khởi động ứng dụng Mobile (`mobile/`) trỏ tới API cùng mạng (`EXPO_PUBLIC_API_URL=http://<LAN_IP>:3000`):
   - Tài khoản seed sẵn (mật khẩu theo biến `SEED_DEMO_PASSWORD` trong `backend/.env`, mặc định cục bộ `SecurePark#2026`):
     - **ADMIN**: `admin@securepark.test`
     - **STAFF**: `staff@securepark.test`
     - **CUSTOMER**: `customer@securepark.test` (đã có sẵn xe `59A1-12345` đang gửi và `59B2-67890` ngoài bãi)

---

## Diễn biến Demo (Tổng ~6 phút)

### Phút 0:00 – 1:30 | Vai trò STAFF: Tìm xe & Check-in xe vào bãi
1. Đăng nhập trên thiết bị/máy ảo STAFF bằng `staff@securepark.test`.
2. Mở tab **Check-in**, tìm biển số `59B2`.
3. Chỉ cho giảng viên thấy kết quả chỉ trả **tên chủ xe và thông tin xe** (không lộ email/SĐT).
4. Nhấn **Xác nhận xe vào bãi** cho xe `59B2-67890` → hệ thống ghi nhận lượt `PARKING`.
5. Thử nhấn check-in lại xe `59B2-67890` (hoặc xe đang gửi `59A1-12345`) → giao diện hiển thị trạng thái **ĐANG TRONG BÃI** và backend chặn `409` bằng partial unique index.

### Phút 1:30 – 3:00 | Vai trò CUSTOMER: Bảo mật thiết bị & Mở vé QR
1. Đăng nhập bằng `customer@securepark.test`.
2. Vào **Cài đặt → Thiết lập mã PIN** (đặt PIN 6 số, thử bật khóa ngay hoặc chờ background) để minh họa PBKDF2-HMAC-SHA256 + SecureStore.
3. Quay về **Trang chủ**, chọn xe `59B2-67890` (hoặc `59A1-12345`), nhấn **Mở vé QR lấy xe**.
4. Giải thích:
   - API `POST /qr/issue/:sessionId` trả về token ngẫu nhiên 192-bit kèm header `Cache-Control: no-store`.
   - Màn hình bật `expo-screen-capture` chống chụp màn hình; đồng hồ đếm ngược 60s theo `expiresAt` server; nhấn **Làm mới mã QR** để sinh mã mới (mã cũ tự động bị thu hồi).

### Phút 3:00 – 4:30 | Vai trò STAFF: Quét QR, đối chiếu biển số & kiểm chứng Replay
1. STAFF mở tab **Quét QR**, hướng camera vào vé QR trên điện thoại CUSTOMER.
2. Backend `POST /qr/verify-exit` xác minh token và trả về thông tin tối thiểu (`59B267890`, loại xe, màu xe) mà không đánh dấu đã dùng.
3. Thử nhập **sai biển số** (VD `59B2-99999`) → hệ thống báo lỗi `PLATE_MISMATCH`, ghi nhận `CHECK_OUT_PLATE_MISMATCH` và giữ nguyên lượt gửi.
4. Nhập **đúng biển số** `59B2-67890` → xác nhận check-out thành công (`COMPLETED`).
5. **Kiểm chứng chống Replay**: Thử quét lại chính mã QR vừa dùng (hoặc dán lại token) → trả ngay `409 QR_ALREADY_USED` và sinh sự kiện `QR_REPLAY` + cảnh báo `QR_REPLAY_ATTEMPT`.

### Phút 4:30 – 6:30 | Vai trò ADMIN: Giám sát Security Dashboard, Logs & Xử lý Cảnh báo
1. Đăng nhập bằng `admin@securepark.test`.
2. Mở tab **Dashboard**: Xem số liệu thật từ PostgreSQL (Đăng nhập lỗi, QR không hợp lệ, QR Replay, Từ chối truy cập), biểu đồ sự kiện theo ngày và phân bố mức độ `INFO / WARNING / HIGH / CRITICAL`.
3. Mở tab **Logs**: Lọc theo mức độ `HIGH` hoặc loại `QR_REPLAY` / `CHECK_OUT_PLATE_MISMATCH` để xem chi tiết `requestId`, actor và metadata đã lọc sạch dữ liệu nhạy cảm.
4. Mở tab **Cảnh báo**: Chọn cảnh báo `OPEN` vừa phát sinh từ bước Replay → nhấn **Ghi nhận** (`ACKNOWLEDGED`) → **Đã xử lý** (`RESOLVED`).
5. Mở tab **Quản trị**: Minh họa danh sách tài khoản, tính năng **Tạo STAFF** hoặc **Thu hồi phiên / Khóa tài khoản** có hiệu lực tức thời.
