# SecurePark — Bảng phân quyền theo từng Endpoint (RBAC & Ownership Matrix)

Tất cả endpoint bảo vệ đều đi qua `JwtAuthGuard` (xác minh chữ ký JWT, `exp`, `iss`, `aud` và kiểm tra trực tiếp `login_sessions.revoked_at IS NULL`, `expires_at > NOW()`, `users.status = 'ACTIVE'` tại PostgreSQL) và `RolesGuard` (`@Roles(...)`).

| Nhóm | Method & Path | Guards & Rate Limit | Vai trò được phép | Kiểm tra Ownership / Phạm vi dữ liệu |
| --- | --- | --- | --- | --- |
| **Health** | `GET /health` | `@SkipThrottle()` | Công khai | Kiểm tra `SELECT 1` trên PostgreSQL |
| **Auth** | `POST /auth/register` | Global IP Throttler | Công khai | Luôn tạo `CUSTOMER`; `forbidNonWhitelisted` chặn `role`/`status` |
| **Auth** | `POST /auth/login` | `5 req / 60s / IP` | Công khai | Trả thông báo lỗi chung `401 INVALID_CREDENTIALS`; chặn `LOCKED` (`403`) |
| **Auth** | `POST /auth/refresh` | Global IP Throttler | Công khai (cần refresh token hợp lệ) | Xoay một lần trong transaction; reuse thu hồi toàn phiên |
| **Auth** | `POST /auth/logout` | `JwtAuthGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Chỉ thu hồi `sid` của token hiện tại |
| **Auth** | `GET /auth/me` | `JwtAuthGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Chỉ trả hồ sơ của `req.user.userId` |
| **Users** | `PATCH /users/me` | `JwtAuthGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Chỉ cho sửa `fullName`, `phone` (chặn trường ngoài DTO) |
| **Users** | `GET /users` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Danh sách phân trang, SĐT che một phần |
| **Users** | `GET /users/:id` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Chi tiết người dùng bất kỳ |
| **Users** | `PATCH /users/:id/status` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Khóa/mở khóa tài khoản; khóa thu hồi toàn bộ phiên; không tự khóa chính mình |
| **Users** | `POST /users/staff` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Luôn tạo tài khoản `STAFF` |
| **Sessions** | `GET /sessions` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Chỉ liệt kê phiên của `req.user.userId` |
| **Sessions** | `DELETE /sessions/:id` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Kiểm tra `session.userId === req.user.userId` (`403` + log `ACCESS_DENIED` nếu khác) |
| **Sessions** | `POST /sessions/revoke-all` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Chỉ thu hồi phiên của chính `req.user.userId` |
| **Sessions** | `POST /sessions/users/:userId/revoke-all` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Thu hồi toàn bộ phiên của tài khoản chỉ định |
| **Vehicles** | `GET /vehicles/search` | `JwtAuthGuard`, `RolesGuard` | `STAFF`, `ADMIN` | Tìm theo biển số chuẩn hóa; chỉ trả trường tối thiểu tác nghiệp (không email/SĐT) |
| **Vehicles** | `GET /vehicles` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `ADMIN` | `CUSTOMER` bị lọc `where.userId = req.user.userId`; `ADMIN` xem toàn bộ |
| **Vehicles** | `POST /vehicles` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `ADMIN` | `CUSTOMER` chỉ tạo cho chính mình (`ownerUserId` bị từ chối `403`) |
| **Vehicles** | `GET /vehicles/:id` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `ADMIN` | `CUSTOMER` phải là chủ xe (`403` + `VEHICLE_ACCESS_DENIED` nếu không) |
| **Vehicles** | `PATCH /vehicles/:id` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `ADMIN` | `CUSTOMER` phải là chủ xe; chặn đổi biển số khi xe đang `PARKING` |
| **Vehicles** | `DELETE /vehicles/:id` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `ADMIN` | Soft-archive (`archivedAt`); chặn `409` nếu xe đang có lượt `PARKING` |
| **Parking** | `POST /parking/check-in` | `JwtAuthGuard`, `RolesGuard` | `STAFF` | Chỉ `STAFF` check-in; partial unique index chặn `409` nếu xe đang `PARKING` |
| **Parking** | `POST /parking/check-out` | `JwtAuthGuard`, `RolesGuard` | `STAFF` | Giao dịch khóa `parking_sessions` -> `qr_tokens`, đối chiếu biển số |
| **Parking** | `GET /parking/active` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | `CUSTOMER` chỉ lượt của mình; `STAFF` trường tối thiểu; `ADMIN` toàn bộ |
| **Parking** | `GET /parking/history` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | `CUSTOMER` lượt của mình; `STAFF` lượt do mình `staffInId`/`staffOutId`; `ADMIN` toàn bộ |
| **Parking** | `GET /parking/:id` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER`, `STAFF`, `ADMIN` | Kiểm tra ownership (`CUSTOMER`) hoặc phạm vi tác nghiệp (`STAFF`) |
| **QR** | `POST /qr/issue/:sessionId` | `JwtAuthGuard`, `RolesGuard` | `CUSTOMER` | Chỉ chủ lượt gửi đang `PARKING`; thu hồi QR cũ; header `Cache-Control: no-store` |
| **QR** | `POST /qr/verify-exit` | `JwtAuthGuard`, `RolesGuard`, `QrVerifyThrottlerGuard` (`10/min/account`) | `STAFF` | Chỉ đọc trạng thái QR & lượt gửi, trả trường tối thiểu để đối chiếu |
| **Dashboard** | `GET /security/dashboard` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Số liệu tổng hợp, biểu đồ ngày, phân bố mức độ, cảnh báo gần đây |
| **Security** | `GET /security/logs` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Nhật ký bảo mật có lọc & phân trang |
| **Security** | `GET /security/alerts` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Cảnh báo gộp theo rule & phân trang |
| **Security** | `PATCH /security/alerts/:id/status` | `JwtAuthGuard`, `RolesGuard` | `ADMIN` | Cập nhật `OPEN` / `ACKNOWLEDGED` / `RESOLVED` + ghi `ALERT_STATUS_CHANGED` |
