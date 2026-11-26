# Master Prompt — SecurePark

## Vai trò và mục tiêu

Bạn là Senior Full-stack Developer, Mobile Application Architect và Application Security Engineer. Hãy xây dựng **SecurePark**, ứng dụng di động quản lý gửi và nhận xe bằng QR tại một khu trọ, phục vụ bài tập lớn môn **An toàn và bảo mật trong phát triển ứng dụng di động**. Phạm vi mặc định là một bãi xe, ba vai trò `CUSTOMER`, `STAFF`, `ADMIN` và một ứng dụng di động dùng chung. Hệ thống phải chạy được với PostgreSQL thật, có nghiệp vụ gửi/nhận xe hoàn chỉnh, dữ liệu demo và bằng chứng kiểm thử các lớp bảo vệ.

Đọc cấu trúc repo, hướng dẫn dự án và lockfile trước khi thay đổi. Nếu repo trống, dùng cấu trúc `backend/`, `mobile/`, `docs/`, cùng `docker-compose.yml` và `README.md` ở thư mục gốc. Nếu repo đã có cấu trúc tương đương, tái sử dụng. Giải thích bằng tiếng Việt. Dùng tiếng Anh cho tên bảng, trường, API, file, class, biến và comment kỹ thuật.

## 1. Stack và kiến trúc

- **Mobile:** React Native, Expo, TypeScript, React Navigation, TanStack React Query, Axios, React Hook Form, Zod, Expo Camera, React Native QR Code SVG, Expo Secure Store, React Native Gifted Charts và Lucide React Native. Dùng Expo LocalAuthentication và kiểm tra Expo ScreenCapture cho các tính năng tương ứng. Hỗ trợ luồng Android và iOS, ưu tiên trình diễn trên Android thật.
- **Backend:** Node.js, NestJS, TypeScript, REST API, Prisma ORM, PostgreSQL, Passport JWT, class-validator, class-transformer, NestJS Throttler, Helmet, Swagger, Jest và Supertest.
- **Database:** PostgreSQL, UUID, migration, seed, foreign key, constraint, index và transaction. Phiên bản đầu chạy một instance backend, dùng PostgreSQL cho dữ liệu nghiệp vụ, phiên và sự kiện. Giữ stack PostgreSQL/Prisma với phạm vi hiện tại.
- **Luồng:** React Native → HTTPS REST API → NestJS → Prisma → PostgreSQL. Backend là nơi quyết định vai trò, quyền với tài nguyên, thời hạn QR và trạng thái lượt gửi. Đồng bộ API qua DTO, Swagger và client types. Chốt bộ phiên bản tương thích với repo và Expo SDK đang dùng dựa trên tài liệu chính thức, cập nhật lockfile và ghi lại các yêu cầu build.

## 2. Nghiệp vụ và ma trận quyền

| Vai trò | Thao tác |
| --- | --- |
| CUSTOMER | Tự đăng ký, đăng nhập, đăng xuất, cập nhật hồ sơ, quản lý xe của mình, xem lượt đang gửi và lịch sử, mở vé QR của lượt đang gửi, quản lý phiên đăng nhập của mình và thiết lập khóa app. |
| STAFF | Đăng nhập, khóa app, xem bảng điều phối bãi xe, tìm xe theo biển số trong phạm vi tác nghiệp, xác nhận xe vào, quét vé, đối chiếu biển số và xác nhận xe ra, xem lịch sử thao tác của mình. |
| ADMIN | Quản lý người dùng, tài khoản nhân viên, phương tiện, lượt gửi và phiên đăng nhập. Xem Security Dashboard, nhật ký và cảnh báo, ghi nhận và xử lý cảnh báo, khóa tài khoản và thu hồi phiên khi cần. |

- Đăng ký công khai luôn tạo `CUSTOMER`. Tạo tài khoản STAFF và quản lý quyền qua luồng quản trị riêng. API hồ sơ chỉ chấp nhận các trường được phép tự sửa. Chuẩn hóa email và biển số theo một quy tắc dùng xuyên suốt. Giữ lịch sử khi người dùng ngừng sử dụng một phương tiện và từ chối lưu trữ phương tiện đang có lượt gửi hoạt động.
- Dùng `JwtAuthGuard`, `RolesGuard` và `@Roles()` cho quyền theo vai trò. Áp dụng kiểm tra quyền sở hữu hoặc phạm vi nghiệp vụ ngay khi truy vấn. CUSTOMER chỉ đọc/sửa dữ liệu của mình. STAFF chỉ nhận trường cần thiết cho tác nghiệp. Chỉ STAFF thực hiện gửi/nhận xe và chỉ ADMIN vào các API quản trị. Tạo bảng quyền theo từng endpoint.

## 3. Luồng gửi xe, cấp QR và nhận xe

1. **Gửi xe.** STAFF tìm theo biển số và chọn xe đã đăng ký, nhìn thấy thông tin cần thiết để xác nhận xe thực tế rồi gửi yêu cầu check-in. Backend ghi `vehicleId`, `customerId`, `staffInId`, thời điểm server và biển số tại thời điểm gửi, tạo lượt `PARKING`. Database thực thi ràng buộc tối đa một lượt `PARKING` mỗi xe bằng partial unique index. Chuyển vi phạm ràng buộc sang lỗi nghiệp vụ `409`.
2. **Cấp QR.** Khi CUSTOMER mở vé của lượt `PARKING`, `POST /qr/issue/:sessionId` kiểm tra quyền sở hữu rồi tạo token ngẫu nhiên có entropy tối thiểu 128 bit bằng CSPRNG. Mặc định QR hết hạn sau 60 giây, có bộ đếm theo `expiresAt` server và nút làm mới. QR chỉ chứa mã opaque. Server trả giá trị gốc trong phản hồi cấp và lưu `tokenHash`, `expiresAt`, `usedAt`, `revokedAt`. Cấp lại thu hồi QR trước đó trong transaction. Mobile giữ QR trong bộ nhớ khi màn hình còn mở, đặt phản hồi vé ở chế độ chống cache và bỏ QR khỏi state khi khóa app hoặc rời màn hình.
3. **Xác minh.** STAFF quét QR và gọi `POST /qr/verify-exit`. Backend kiểm tra vai trò, mã, thời hạn, trạng thái token và trạng thái lượt gửi. Trả về trường tối thiểu để đối chiếu, gồm mã lượt và biển số ghi nhận lúc gửi. Bước xác minh giữ nguyên trạng thái QR và lượt gửi.
4. **Xác nhận ra.** STAFF nhập biển số quan sát được để đối chiếu rồi gọi `POST /parking/check-out` với token và biển số. Backend kiểm tra lại toàn bộ điều kiện và biển số đã chuẩn hóa. Trong cùng một transaction, cập nhật có điều kiện QR hợp lệ từ chưa dùng sang đã dùng, ghi `staffOutId`, `checkOutAt`, chuyển lượt sang `COMPLETED` và vô hiệu hóa QR còn hiệu lực của lượt. Bất kỳ bước nào thất bại thì rollback toàn bộ. Đồng bộ thao tác cấp lại và xác nhận ra trên cùng phiên gửi, với thứ tự khóa nhất quán hoặc mức cô lập và chính sách retry phù hợp.
5. **Phản hồi.** Chốt error code cho mã sai, hết hạn, bị thu hồi, đã dùng, sai biển số, lượt không còn hoạt động và thiếu quyền. QR đã dùng trả `409 QR_ALREADY_USED` và ghi sự kiện `QR_REPLAY` sau khi xác định kết quả transaction. Khi hai yêu cầu xác nhận hợp lệ đến đồng thời, đúng một yêu cầu thành công. Hỗ trợ quyền camera bị từ chối, lỗi mạng và mất phản hồi check-out bằng cách tải lại trạng thái server trước khi hiển thị kết quả.

## 4. Mô hình dữ liệu

Tạo Prisma schema, migration, seed và ERD Mermaid. Thống nhất kiểu ngày UTC trong database và chuyển theo múi giờ thiết bị khi hiển thị. Định nghĩa tối thiểu các bảng sau.

| Bảng | Trường và ràng buộc chính |
| --- | --- |
| `users` | `id`, `fullName`, email chuẩn hóa unique, `passwordHash`, dữ liệu số điện thoại đã mã hóa nếu có, `role`, `status` (`ACTIVE`/`LOCKED`), timestamps. |
| `vehicles` | `id`, `userId`, biển số gốc và biển số chuẩn hóa, `vehicleType`, `archivedAt`, timestamps. Ràng buộc biển số chuẩn hóa duy nhất giữa các xe còn hiệu lực. |
| `parking_sessions` | `id`, `vehicleId`, `customerId`, `staffInId`, `staffOutId`, biển số tại check-in, `checkInAt`, `checkOutAt`, `status` (`PARKING`/`COMPLETED`/`CANCELLED`), timestamps. `checkOutAt` từ `checkInAt` trở đi. |
| `qr_tokens` | `id`, `sessionId`, `tokenHash` unique, `expiresAt`, `usedAt`, `revokedAt`, `createdAt`. Index phục vụ truy vấn theo lượt gửi và hết hạn. |
| `login_sessions` | `id` dùng làm `sid`, `userId`, nhãn thiết bị, `createdAt`, `lastSeenAt`, `expiresAt`, `revokedAt`. Một bản ghi cho mỗi phiên đăng nhập. |
| `refresh_tokens` | `id`, `loginSessionId`, `tokenHash` unique, `expiresAt`, `usedAt`, `revokedAt`, `createdAt`. Lưu lịch sử xoay token để quản lý phiên và xử lý việc dùng lại. |
| `security_logs` | `id`, `userId` có thể null, `eventType`, `severity`, IP theo chính sách dữ liệu, `requestId`, metadata theo allowlist, mô tả và thời điểm. Index theo bộ lọc Dashboard. |
| `security_alerts` | Loại cảnh báo, mức độ, thời điểm, số sự kiện liên quan, khóa gộp, trạng thái `OPEN`/`ACKNOWLEDGED`/`RESOLVED`, ADMIN xử lý và thời điểm xử lý. |

Giải thích quy tắc xóa và liên kết khóa ngoại để giữ lịch sử. Nếu phiên bản Prisma đã chọn cần migration SQL riêng cho partial index hoặc check constraint, đưa SQL đó vào migration được quản lý và xác minh trên PostgreSQL thật.

## 5. Backend và các lớp bảo mật

Chia module `auth`, `users`, `vehicles`, `parking`, `qr`, `sessions`, `security`, `dashboard`, `prisma` và `common`. Dùng response thành công `{ data, meta? }` và lỗi `{ error: { code, message }, requestId }`. Dùng mã HTTP phù hợp và phân trang cho danh sách. Giữ tài liệu Swagger trong phạm vi cấu hình được kiểm soát khi triển khai.

| Nhóm | API tối thiểu |
| --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| Hồ sơ và quản trị | `PATCH /users/me`, `GET /users`, `GET /users/:id`, `PATCH /users/:id/status`, `POST /users/staff` |
| Xe | `GET /vehicles`, `POST /vehicles`, `GET /vehicles/:id`, `PATCH /vehicles/:id`, `DELETE /vehicles/:id`, API tìm theo biển số cho STAFF |
| Lượt gửi và QR | `POST /parking/check-in`, `GET /parking/active`, `GET /parking/history`, `GET /parking/:id`, `POST /qr/issue/:sessionId`, `POST /qr/verify-exit`, `POST /parking/check-out` |
| Phiên | `GET /sessions`, `DELETE /sessions/:id`, `POST /sessions/revoke-all`, API ADMIN được bảo vệ để thu hồi phiên theo tài khoản |
| Giám sát | `GET /security/dashboard`, `GET /security/logs`, `GET /security/alerts`, `PATCH /security/alerts/:id/status` |

- **Mật khẩu và phiên.** Dùng Argon2id với salt riêng và tham số được ghi nhận, kiểm tra độ dài hợp lý. Lỗi đăng nhập chung cho thông tin xác thực sai. JWT access token mặc định 15 phút, xác minh chữ ký, thời hạn, issuer, audience và `sid`. Refresh token opaque ngẫu nhiên mặc định 7 ngày, lưu hash và xoay một lần trong transaction. Nếu xác định refresh token đã được dùng lại, thu hồi phiên tương ứng và ghi sự kiện. Axios có một luồng refresh dùng chung cho các request đồng thời, giới hạn retry và loại trừ chính endpoint refresh. Logout, thu hồi phiên và khóa tài khoản phải có hiệu lực đối với access token đã cấp bằng kiểm tra trạng thái session/tài khoản tại backend. Xóa dữ liệu xác thực cục bộ khi đăng xuất và báo rõ trạng thái nếu server chưa xác nhận thu hồi.
- **Mã hóa dữ liệu.** Dùng AES-256-GCM phía NestJS cho số điện thoại của hồ sơ. Mỗi lần mã hóa dùng nonce 96 bit ngẫu nhiên mới, tag 128 bit và định dạng lưu gồm ciphertext, nonce, tag và `keyId`. Dùng cơ chế authenticated decryption và bind dữ liệu với ngữ cảnh bản ghi qua AAD nếu kiến trúc dùng được ổn định. Đọc khóa từ cấu hình bí mật phía backend, hỗ trợ đọc dữ liệu bằng khóa cũ và ghi bằng khóa hiện hành trong quá trình xoay khóa. Tách khóa AES khỏi JWT secret. Lỗi giải mã phải được xử lý có kiểm soát và đáp ứng chính sách che dữ liệu trong log.
- **API và kết nối.** Dùng HTTPS/TLS trong release, Helmet, `ValidationPipe` với `whitelist: true`, `forbidNonWhitelisted: true` và `transform: true`. Dùng DTO hợp lệ cho tham số, body và bộ lọc phân trang. Chọn Prisma query API và raw query có tham số khi cần. Áp dụng bảo vệ đầu vào và chống SQL Injection theo stack PostgreSQL. Chỉ tin proxy header từ proxy đã cấu hình. Rate limit mặc định đăng nhập 5/phút/IP và xác minh QR 10/phút/tài khoản sau xác thực. Ghi rõ phạm vi bộ đếm trên một instance và cách phát triển khi cần triển khai nhiều instance. Giữ API keys và secrets tại backend, dùng `.env.example` với giá trị mẫu và kiểm tra cấu hình khi khởi động. Nghiên cứu certificate pinning cho development/release build, nêu yêu cầu pin dự phòng, xoay chứng chỉ và cách kiểm chứng. TLS chuẩn vẫn là cấu hình bắt buộc.
- **Giám sát.** Ghi sự kiện đăng nhập thành công/thất bại, khóa tài khoản, thu hồi phiên, refresh token được dùng lại, QR sai/hết hạn/đã dùng, quyền bị từ chối, truy cập xe bị từ chối và chạm rate limit. Gắn `requestId`, thời gian, mức `INFO`, `WARNING`, `HIGH`, `CRITICAL`, actor khi biết và metadata cần thiết. Lọc mật khẩu, PIN, header xác thực, access token, refresh token, QR token, số điện thoại và khóa mã hóa khỏi log. Tạo rule theo ngưỡng cấu hình để nhận biết sự kiện lặp, gộp cảnh báo trong một khoảng thời gian và ghi nhật ký khi ADMIN thay đổi trạng thái cảnh báo.

## 6. Mobile, khóa ứng dụng và bảo vệ thiết bị

- Dùng Expo Secure Store cho refresh token và các dữ liệu xác thực cục bộ nhỏ. Giữ access token trong bộ nhớ. Xóa cache React Query nhạy cảm khi logout hoặc đổi tài khoản. Khóa màn hình khi quá thời gian bất hoạt mặc định 2 phút hoặc khi trở lại sau ít nhất 60 giây ở background. Che nội dung nhạy cảm trong màn hình xem trước của hệ điều hành theo khả năng từng nền tảng.
- Cho thiết lập, đổi và nhập PIN. Chỉ lưu PIN verifier sử dụng PBKDF2-HMAC-SHA256 với salt ngẫu nhiên và tham số KDF được kiểm chứng trên thiết bị, lưu qua Secure Store. Giới hạn 5 lần sai, khóa tạm với cooldown 30 giây và lưu trạng thái tránh reset đếm do khởi động lại. Khi quên PIN hoặc mất vùng lưu trữ bảo mật, yêu cầu đăng nhập lại trước khi thiết lập PIN mới. Khóa app là lớp mở giao diện trên thiết bị, quyền API tiếp tục dựa trên phiên hợp lệ tại server.
- Cho người dùng chủ động bật sinh trắc học qua API hệ điều hành và liên kết với dữ liệu bảo mật khi nền tảng hỗ trợ. Dùng PIN làm phương án dự phòng khi người dùng hủy, thiết bị thiếu phần cứng hoặc thay đổi sinh trắc học đã đăng ký. Kiểm thử trên development build và thiết bị thật ở những chức năng cần native configuration.
- Áp dụng hạn chế chụp màn hình ở vé QR và các màn hình nhạy cảm theo khả năng thực tế từng nền tảng. Kiểm tra tín hiệu Root/Jailbreak và đưa vào đánh giá rủi ro. Bật và xác minh R8/minification cho Android Release, giữ mapping ngoài bundle. Tích hợp xác minh tính toàn vẹn phía backend qua Play Integrity hoặc App Attest khi phạm vi và cấu hình nền tảng cho phép. Báo rõ môi trường kiểm tra, phụ thuộc tài khoản và trạng thái xác minh thực tế. Tín hiệu thiết bị bổ sung cho kiểm tra phiên và phân quyền.

## 7. Giao diện và Dashboard

- Tạo hệ thiết kế mobile gọn, có safe area, Lucide icons, tương phản dễ đọc và vùng bấm đủ lớn. Màu chính `#2563EB`, chữ `#0F172A`, nền `#F8FAFC`, thành công `#16A34A`, cảnh báo `#F59E0B`, lỗi `#DC2626`. Có loading, empty, error, retry và hộp thoại xác nhận thao tác quan trọng.
- **Chung:** Splash, đăng ký, đăng nhập, thiết lập/mở khóa PIN, hồ sơ, cài đặt và quản lý phiên. Điều hướng theo vai trò server cấp.
- **CUSTOMER:** Trang chủ hiển thị lượt đang gửi, danh sách/thêm/sửa xe, vé QR và lịch sử. Vé cho thấy trạng thái và thời gian hiệu lực rõ ràng.
- **STAFF:** Tổng quan, danh sách xe trong bãi, tìm xe, check-in, quét QR, chi tiết/đối chiếu biển số, xác nhận check-out và lịch sử của mình. Khóa thao tác gửi lặp ở giao diện trong lúc đợi phản hồi.
- **ADMIN:** Tổng quan, quản lý tài khoản/nhân viên/xe/lượt gửi, phiên đăng nhập và Security Dashboard. Dashboard lấy dữ liệu thật từ API, hiển thị số lần đăng nhập thất bại, QR không hợp lệ, QR đã dùng và truy cập bị từ chối. Có biểu đồ sự kiện theo ngày, phân bố mức độ, đăng nhập thành công/thất bại, danh sách log và cảnh báo kèm bộ lọc ngày, loại, mức độ và phân trang.

## 8. Kiểm thử, báo cáo trước/sau và demo

- Dùng Jest/Supertest với database PostgreSQL riêng cho integration test. Kiểm thử đăng nhập đúng/sai, access token hết hạn, xoay refresh token, thu hồi phiên, khóa tài khoản, ma trận vai trò, CUSTOMER chỉ truy cập xe của mình và DTO từ chối trường ngoài schema. Kiểm thử ngưỡng rate limit thông qua cấu hình test và đồng hồ kiểm soát được.
- Kiểm thử QR bằng fixture hợp lệ, hết hạn, đã dùng và bị thu hồi. Kiểm tra hai STAFF xác nhận hợp lệ cùng lúc, xác nhận sai biển số, cấp lại QR khi lượt đang đóng và rollback khi giao dịch lỗi. Xác nhận trạng thái cuối của cả token lẫn lượt gửi trên database. Kiểm tra log đúng loại sự kiện và có lọc trường nhạy cảm.
- Kiểm thử AES với round trip, dữ liệu lưu đã mã hóa, xử lý lỗi xác thực ciphertext và đọc bản ghi bằng khóa cũ trong giai đoạn xoay khóa. Kiểm thử PIN, nhập sai, khóa theo thời gian, đổi tài khoản, sinh trắc học, camera và bảo vệ màn hình trên các thiết bị có sẵn. Đánh dấu riêng cho từng nền tảng những chức năng đã/chưa kiểm chứng.
- Dùng môi trường kiểm thử cục bộ, fixture tổng hợp và luồng kiểm tra phòng vệ. Báo cáo trước/sau đối chiếu rủi ro thấy được qua rà soát thiết kế hoặc code ban đầu với biện pháp đã triển khai và bằng chứng kiểm thử hồi quy. Ghi rõ nguồn bằng chứng và mức ảnh hưởng. Giữ cấu hình phát hành an toàn trong suốt quá trình.
- Mỗi ca có mã, mục đích, dữ liệu chuẩn bị, kết quả mong đợi, lệnh hoặc ca test liên quan, kết quả quan sát và trạng thái `PASS`, `FAIL` hoặc `NOT RUN`. Chỉ đánh dấu `PASS` sau khi chạy và quan sát đúng kết quả. Thêm kịch bản demo 5–7 phút cho ba vai trò, từ xe vào, cấp QR và nhận xe đến xem security log/cảnh báo bằng dữ liệu demo.

## 9. Trình tự triển khai và bàn giao

1. **Nền tảng.** Kiểm tra repo, khởi tạo NestJS và Prisma, chạy PostgreSQL cục bộ, định nghĩa schema, ERD, migration, seed, health endpoint, cấu hình môi trường và lệnh kiểm tra.
2. **Tài khoản và bảo vệ API.** Hoàn thiện auth, RBAC, phiên, hồ sơ, mã hóa dữ liệu, validation, rate limiting và audit hooks.
3. **Xe, lượt gửi và QR.** Hoàn thiện API, ownership, ràng buộc trạng thái, xác nhận biển số, transaction và test đồng thời.
4. **Giám sát.** Hoàn thiện nhật ký, rule cảnh báo, quản lý cảnh báo và API thống kê.
5. **Mobile Customer.** Hoàn thiện điều hướng, auth, kho lưu trữ, PIN, sinh trắc học, quản lý xe, vé QR và lịch sử.
6. **Mobile Staff và Admin.** Hoàn thiện quét QR, luồng tác nghiệp, quản trị và Dashboard. Kiểm chứng các lớp bảo vệ thiết bị và ghi kết quả nghiên cứu pinning/integrity.
7. **Kiểm chứng và bàn giao.** Chạy lint, typecheck, build, migration và test đầu-cuối. Hoàn thiện README, Swagger, ERD, sơ đồ tuần tự nhận xe, bảng quyền, báo cáo trước/sau và kịch bản demo.

Với mỗi giai đoạn, trình bày kế hoạch ngắn, file cần thêm/sửa, điều kiện nghiệm thu, rồi thực hiện và kiểm chứng. Nếu có quyền sửa workspace, chỉnh trực tiếp và báo lệnh/kết quả. Nếu đang ở chế độ chat, đưa nội dung file hoàn chỉnh có đường dẫn rõ ràng. Giữ hoạt động hiện có của repo và xử lý lỗi trong phạm vi giai đoạn. Dùng tài khoản demo `admin@securepark.test`, `staff@securepark.test`, `customer@securepark.test`, nhận mật khẩu demo qua cấu hình seed cục bộ. Dùng QR cấp từ API khi demo. README phải hướng dẫn chạy backend, mobile trên máy thật, kết nối API từ cùng mạng, chạy migration/seed/test và thiết lập build release.

**Hãy bắt đầu với Giai đoạn 1.** Đầu tiên trình bày cấu trúc hiện có hoặc đề xuất, các quyết định schema và điều kiện nghiệm thu. Sau đó triển khai NestJS, cấu hình kết nối PostgreSQL, Prisma schema, migration đầu tiên, seed, ERD và health endpoint. Chạy kiểm tra build, kiểm tra migration trên database mới, seed và xác minh health endpoint trong môi trường hiện có. Cuối lượt, báo file đã tạo, kết quả thực tế và phần nào còn vướng. Chuyển sang Giai đoạn 2 sau khi nghiệm thu Giai đoạn 1.

