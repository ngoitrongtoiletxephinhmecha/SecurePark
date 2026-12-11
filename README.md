# SecurePark — Hệ thống Quản lý Gửi & Nhận Xe Bằng QR An Toàn

Web vận hành nằm trong `web/` và chạy riêng với backend. Xem [hướng dẫn chạy web, duyệt cư dân và xác minh email](./docs/resident-onboarding.md).

SecurePark là ứng dụng di động (React Native / Expo) dùng chung cho 3 vai trò (`CUSTOMER`, `STAFF`, `ADMIN`) kết nối với Backend REST API (NestJS + Prisma + PostgreSQL 17), phục vụ quản lý gửi/nhận xe tại khu trọ với các lớp phòng vệ bảo mật ứng dụng di động.

---

## 1. Cấu trúc kho mã nguồn

```text
├── backend/                 # NestJS REST API, Prisma schema/migrations, seed, Jest + Supertest
├── mobile/                  # Expo React Native TypeScript app (Customer, Staff, Admin)
├── web/                     # Web vận hành cho quản trị viên và nhân viên
├── docs/
│   ├── erd.md               # Sơ đồ ERD Mermaid & quy tắc toàn vẹn dữ liệu
│   ├── rbac-matrix.md       # Bảng phân quyền theo từng endpoint
│   ├── checkout-sequence.md # Sơ đồ tuần tự cấp QR, xác minh & check-out
│   ├── mobile-security-and-pinning.md # Hardening thiết bị, R8, Pinning & Integrity
│   ├── security-before-after-report.md # Báo cáo trước/sau & bảng ca kiểm thử
│   └── demo-script.md       # Kịch bản demo 5–7 phút cho 3 vai trò
├── docker/postgres-init/    # Script tạo sẵn database test `securepark_test`
└── docker-compose.yml       # PostgreSQL 17 container
```

---

## 2. Yêu cầu môi trường

- **Node.js**: `v22.13+` khuyến nghị (đã kiểm thử chạy ổn định trên `v22.11.0`) và `npm 10+`
- **Docker Desktop**: để chạy PostgreSQL 17 cục bộ
- **Mobile**:
  - Máy ảo Android (Android Studio Emulator) hoặc **điện thoại Android thật** (cài Expo Go hoặc Development Build)
  - Để build Release APK/AAB hoặc Development Build native: Android SDK / JDK 17 (hoặc EAS Build)

---

## 3. Khởi chạy Backend & PostgreSQL

### Bước 1: Khởi động PostgreSQL 17
```bash
docker compose up -d --wait
```
Container `securepark-db` mở cổng `5432` và tự tạo sẵn 2 database: `securepark` (dev/demo) và `securepark_test` (integration test).

### Bước 2: Cấu hình biến môi trường Backend
```bash
cd backend
cp .env.example .env
```
Kiểm tra/cập nhật trong `backend/.env`:
- `JWT_ACCESS_SECRET`: chuỗi ngẫu nhiên tối thiểu 32 ký tự (tách biệt với khóa AES).
- `AES_ACTIVE_KEY_ID` & `AES_KEYS_JSON`: keyring base64 32 byte cho AES-256-GCM.
- `SEED_DEMO_PASSWORD`: mật khẩu dùng cho dữ liệu demo seed cục bộ.

### Bước 3: Cài đặt, chạy Migration & Seed dữ liệu demo
```bash
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```

Tài khoản demo được tạo bởi seed (mật khẩu đọc từ `SEED_DEMO_PASSWORD` trong `backend/.env`):
- **ADMIN**: `admin@securepark.test`
- **STAFF**: `staff@securepark.test`
- **CUSTOMER**: `customer@securepark.test` (có sẵn xe `59A1-12345` đang gửi và `59B2-67890` ngoài bãi)
- **CUSTOMER 2**: `customer2@securepark.test` (`51G1-99988`)

### Bước 4: Khởi chạy API Server
```bash
npm run start:dev
```
- API lắng nghe tại `0.0.0.0:3000` (cho phép các thiết bị trong cùng mạng Wi-Fi truy cập).
- Health check: `GET http://localhost:3000/health`
- Swagger UI (chỉ bật khi `NODE_ENV != production` và `SWAGGER_ENABLED=true`): `http://localhost:3000/docs`

---

## 4. Chạy Mobile trên Emulator & Máy Android thật (cùng mạng LAN)

### Bước 1: Cài đặt thư viện
```bash
cd mobile
npm install
cp .env.example .env
```

### Bước 2: Trỏ `EXPO_PUBLIC_API_URL` đúng môi trường
- **Android Emulator**:
  ```env
  EXPO_PUBLIC_API_URL=http://10.0.2.2:3000
  ```
- **Máy Android thật (cùng mạng Wi-Fi với máy tính chạy Backend)**:
  1. Tìm IP LAN của máy tính (Windows PowerShell: `ipconfig`, xem mục `IPv4 Address`, ví dụ `192.168.1.25`).
  2. Cập nhật `mobile/.env`:
     ```env
     EXPO_PUBLIC_API_URL=http://192.168.1.25:3000
     ```
  3. Đảm bảo Windows Firewall cho phép kết nối vào TCP port `3000` (trong mạng Private).
  4. Kiểm tra từ trình duyệt điện thoại bằng cách mở `http://192.168.1.25:3000/health` — phải thấy JSON `{"data":{"status":"ok",...}}`.

### Bước 3: Khởi động Expo
```bash
cd mobile
npx expo start --lan
```
Quét mã QR trên terminal bằng ứng dụng **Expo Go** (hoặc mở trong **Development Build** để kiểm thử đầy đủ `expo-screen-capture`, `expo-local-authentication` và `expo-secure-store`).

---

## 5. Chạy Kiểm thử (Lint, Typecheck, Build, Unit & Integration Tests)

### Backend
```bash
cd backend
npm run lint
npm run typecheck
npm run build
npm test          # Unit tests (AES-256-GCM, sanitizer, health)

# Chạy migration lên DB test trước lần chạy e2e đầu tiên:
# PowerShell: $env:DATABASE_URL="postgresql://securepark:securepark_dev_password@localhost:5432/securepark_test?schema=public"; npx prisma migrate deploy; Remove-Item Env:DATABASE_URL
npm run test:e2e  # Integration tests với PostgreSQL thật (securepark_test)
```

### Mobile
```bash
cd mobile
npm run typecheck
npm test          # Jest unit tests (PBKDF2-HMAC-SHA256 PIN lockout, Axios single-flight refresh)
```

---

## 6. Thiết lập Build Release Android (R8 / Minification)

Cấu hình `expo-build-properties` trong `mobile/app.json` đã bật sẵn:
- `enableMinifyInReleaseBuilds: true` (R8 obfuscation & shrinking)
- `enableShrinkResourcesInReleaseBuilds: true`
- `android.allowBackup: false`

Để tạo bản build Android Release cục bộ hoặc trên EAS:
```bash
cd mobile
# Cách 1: Prebuild + Gradle Release cục bộ (cần Android SDK & JDK 17)
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# File APK xuất tại: android/app/build/outputs/apk/release/
# File mapping R8 giữ ngoài bundle tại: android/app/build/outputs/mapping/release/mapping.txt

# Cách 2: EAS Build
eas build --platform android --profile production
```
Xem chi tiết về Certificate Pinning (backup pin, xoay chứng chỉ), Play Integrity và App Attest tại [docs/mobile-security-and-pinning.md](file:///d:/Workspace/project/ATBM/docs/mobile-security-and-pinning.md).

---

## 7. Tài liệu bàn giao

- [Sơ đồ ERD & quyết định schema](file:///d:/Workspace/project/ATBM/docs/erd.md)
- [Bảng phân quyền theo endpoint (RBAC Matrix)](file:///d:/Workspace/project/ATBM/docs/rbac-matrix.md)
- [Sơ đồ tuần tự nhận xe (Check-out Sequence)](file:///d:/Workspace/project/ATBM/docs/checkout-sequence.md)
- [Hardening thiết bị, Pinning & Integrity](file:///d:/Workspace/project/ATBM/docs/mobile-security-and-pinning.md)
- [Báo cáo Trước/Sau & Bảng ca kiểm thử](file:///d:/Workspace/project/ATBM/docs/security-before-after-report.md)
- [Kịch bản Demo 5–7 phút](file:///d:/Workspace/project/ATBM/docs/demo-script.md)
