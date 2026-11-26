# SecurePark — Sơ đồ tuần tự luồng cấp QR & nhận xe (Check-Out Sequence)

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer (Mobile App)
    participant API as NestJS API (Qr / Parking)
    participant DB as PostgreSQL
    actor Staff as Staff (Mobile Scanner)

    Note over Customer,DB: Bước 1: Khách hàng mở vé QR cho lượt PARKING
    Customer->>API: POST /qr/issue/:sessionId (Bearer JWT)
    API->>DB: BEGIN TX & SELECT parking_sessions WHERE id FOR UPDATE
    alt Lượt không thuộc Customer hoặc đã COMPLETED
        API-->>Customer: 403 FORBIDDEN / 409 SESSION_NOT_ACTIVE
    else Lượt đang PARKING
        API->>DB: UPDATE qr_tokens SET revoked_at = NOW() WHERE session_id AND unused
        API->>DB: INSERT qr_tokens (token_hash = SHA256(CSPRNG 192-bit), expires_at = +60s)
        API->>DB: INSERT security_logs (QR_ISSUED) & COMMIT
        API-->>Customer: 201 { qrToken, expiresAt } + Cache-Control: no-store
    end

    Note over Staff,DB: Bước 2: Nhân viên quét QR xác minh (Read-Only, Rate Limit 10/phút/tài khoản)
    Staff->>API: POST /qr/verify-exit { qrToken } (Bearer STAFF JWT)
    API->>DB: SELECT qr_tokens JOIN parking_sessions WHERE token_hash = SHA256(qrToken)
    alt QR không tồn tại / hết hạn / bị thu hồi / đã dùng
        API->>DB: INSERT security_logs (QR_INVALID / QR_EXPIRED / QR_REVOKED / QR_REPLAY)
        API-->>Staff: 400 / 409 Error Code tương ứng
    else QR hợp lệ (trạng thái DB giữ nguyên)
        API-->>Staff: 200 { sessionId, licensePlateAtCheckIn, vehicle }
    end

    Note over Staff,DB: Bước 3: Đối chiếu biển số & Xác nhận xe ra (Transaction nguyên tử)
    Staff->>API: POST /parking/check-out { qrToken, observedLicensePlate }
    API->>DB: BEGIN TX & SELECT parking_sessions FOR UPDATE -> SELECT qr_tokens FOR UPDATE
    alt Sai biển số hoặc QR hết hiệu lực / đã dùng
        API-->>DB: ROLLBACK / Kết thúc TX không sửa dữ liệu
        API->>DB: INSERT security_logs (CHECK_OUT_PLATE_MISMATCH / QR_REPLAY...) + Alert Engine
        API-->>Staff: 409 PLATE_MISMATCH / 409 QR_ALREADY_USED
    else Hợp lệ hoàn toàn
        API->>DB: UPDATE qr_tokens SET used_at = NOW() WHERE id AND used_at IS NULL
        API->>DB: UPDATE qr_tokens SET revoked_at = NOW() WHERE session_id AND id != current AND unused
        API->>DB: UPDATE parking_sessions SET status='COMPLETED', staff_out_id, check_out_at=NOW()
        API->>DB: INSERT security_logs (CHECK_OUT_SUCCESS) & COMMIT
        API-->>Staff: 200 { status: COMPLETED, checkOutAt }
    end
```
