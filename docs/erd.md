# SecurePark — Entity Relationship Diagram & Schema Decisions

## 1. Entity Relationship Diagram (Mermaid)

```mermaid
erDiagram
    users ||--o{ vehicles : owns
    users ||--o{ parking_sessions : "parks as customer"
    users ||--o{ parking_sessions : "checks in as staff"
    users ||--o{ parking_sessions : "checks out as staff"
    users ||--o{ login_sessions : has
    users ||--o{ security_logs : "acts in"
    users ||--o{ security_alerts : "handles as admin"

    vehicles ||--o{ parking_sessions : "used in"
    parking_sessions ||--o{ qr_tokens : issues
    login_sessions ||--o{ refresh_tokens : rotates

    users {
        uuid id PK
        varchar full_name
        varchar email UK "Normalized lowercase"
        text password_hash "Argon2id"
        text phone_encrypted "AES-256-GCM payload"
        enum role "CUSTOMER | STAFF | ADMIN"
        enum status "ACTIVE | LOCKED"
        timestamptz created_at
        timestamptz updated_at
    }

    vehicles {
        uuid id PK
        uuid user_id FK
        varchar license_plate_raw
        varchar license_plate_normalized "Unique when archived_at IS NULL"
        enum vehicle_type "MOTORBIKE | CAR | ELECTRIC_BIKE | BICYCLE | OTHER"
        varchar brand
        varchar color
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }

    parking_sessions {
        uuid id PK
        uuid vehicle_id FK
        uuid customer_id FK
        uuid staff_in_id FK
        uuid staff_out_id FK "Nullable"
        varchar license_plate_at_check_in
        timestamptz check_in_at
        timestamptz check_out_at "CHECK >= check_in_at"
        enum status "PARKING | COMPLETED | CANCELLED"
        timestamptz created_at
        timestamptz updated_at
    }

    qr_tokens {
        uuid id PK
        uuid session_id FK
        varchar token_hash UK "SHA-256 hex"
        timestamptz expires_at
        timestamptz used_at
        timestamptz revoked_at
        timestamptz created_at
    }

    login_sessions {
        uuid id PK "Used as JWT sid"
        uuid user_id FK
        varchar device_label
        timestamptz created_at
        timestamptz last_seen_at
        timestamptz expires_at
        timestamptz revoked_at
    }

    refresh_tokens {
        uuid id PK
        uuid login_session_id FK
        varchar token_hash UK "SHA-256 hex"
        timestamptz expires_at
        timestamptz used_at
        timestamptz revoked_at
        timestamptz created_at
    }

    security_logs {
        uuid id PK
        uuid user_id FK "Nullable"
        enum event_type
        enum severity "INFO | WARNING | HIGH | CRITICAL"
        varchar ip_address
        varchar request_id
        jsonb metadata "Allowlisted only"
        text description
        timestamptz created_at
    }

    security_alerts {
        uuid id PK
        varchar alert_type
        enum severity "INFO | WARNING | HIGH | CRITICAL"
        varchar title
        text description
        varchar dedupe_key
        int event_count
        timestamptz first_seen_at
        timestamptz last_seen_at
        enum status "OPEN | ACKNOWLEDGED | RESOLVED"
        uuid handled_by_id FK "Nullable"
        timestamptz handled_at
        text resolution_note
        timestamptz created_at
        timestamptz updated_at
    }
```

## 2. Schema & Integrity Decisions

1. **UTC Timestamps Everywhere**: All temporal columns use PostgreSQL `TIMESTAMPTZ(3)` (UTC). The mobile app converts UTC ISO-8601 strings to the device's local timezone only at presentation time.
2. **History Preservation & Foreign Key Rules**:
   - `vehicles.user_id -> users.id` (`ON DELETE RESTRICT`): Accounts are locked (`status = LOCKED`) rather than hard-deleted, preserving vehicle ownership and historical parking audit trails.
   - `vehicles.archived_at`: Stopping use of a vehicle sets `archived_at` instead of deleting the row, preserving past `parking_sessions`. The API rejects archiving a vehicle that currently has an active `PARKING` session.
   - `parking_sessions` FKs (`vehicle_id`, `customer_id`, `staff_in_id`, `staff_out_id`) all use `ON DELETE RESTRICT` so parking history cannot be orphaned.
   - `qr_tokens.session_id -> parking_sessions.id` (`ON DELETE RESTRICT`) and `refresh_tokens.login_session_id -> login_sessions.id` (`ON DELETE RESTRICT`): Tokens are revoked (`revoked_at`) or marked used (`used_at`) rather than deleted, enabling replay detection and forensic auditing.
   - `security_logs.user_id -> users.id` and `security_alerts.handled_by_id -> users.id` use `ON DELETE SET NULL` so audit records remain intact even if an account were ever removed outside normal lifecycle.
3. **Database-Enforced Partial Unique Indexes & Check Constraints** (managed inside Prisma SQL migrations):
   - **Active Vehicle Plate Uniqueness**:
     `CREATE UNIQUE INDEX "vehicles_license_plate_normalized_active_key" ON "vehicles" ("license_plate_normalized") WHERE "archived_at" IS NULL;`
     Allows re-registering a plate if the previous registration was archived, while strictly preventing two active vehicles with the same normalized plate.
   - **At Most One Active Parking Session Per Vehicle**:
     `CREATE UNIQUE INDEX "parking_sessions_one_active_per_vehicle_key" ON "parking_sessions" ("vehicle_id") WHERE "status" = 'PARKING';`
     Enforces concurrency safety at the PostgreSQL level; unique constraint violation (`P2002`) is translated by the backend into HTTP `409 Conflict`.
   - **Temporal Integrity**:
     `ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_checkout_after_checkin_chk" CHECK ("check_out_at" IS NULL OR "check_out_at" >= "check_in_at");`
     `ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_expiry_after_creation_chk" CHECK ("expires_at" > "created_at");`
4. **Snapshot at Check-In**:
   - `parking_sessions.license_plate_at_check_in` snapshots the normalized plate at check-in so exit verification compares against the exact plate recorded when the vehicle entered, independent of any later vehicle metadata edits.
5. **No Plaintext Secrets in DB**:
   - `users.password_hash` stores Argon2id hashes.
   - `users.phone_encrypted` stores versioned AES-256-GCM envelopes (`keyId:nonceB64:tagB64:ciphertextB64`).
   - `qr_tokens.token_hash` and `refresh_tokens.token_hash` store SHA-256 hex digests of CSPRNG opaque tokens.
