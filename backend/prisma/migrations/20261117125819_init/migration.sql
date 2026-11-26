-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'STAFF', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'LOCKED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('MOTORBIKE', 'CAR', 'ELECTRIC_BIKE', 'BICYCLE', 'OTHER');

-- CreateEnum
CREATE TYPE "ParkingStatus" AS ENUM ('PARKING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SecuritySeverity" AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SecurityEventType" AS ENUM ('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'SESSION_REVOKED', 'ALL_SESSIONS_REVOKED', 'REFRESH_REUSE_DETECTED', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED', 'STAFF_CREATED', 'QR_ISSUED', 'QR_VERIFY_FAILED', 'QR_EXPIRED', 'QR_REVOKED', 'QR_REPLAY', 'QR_INVALID', 'CHECK_IN_SUCCESS', 'CHECK_OUT_SUCCESS', 'CHECK_OUT_PLATE_MISMATCH', 'ACCESS_DENIED', 'VEHICLE_ACCESS_DENIED', 'RATE_LIMIT_HIT', 'DECRYPTION_FAILED', 'ALERT_STATUS_CHANGED');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "phone_encrypted" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "license_plate_raw" VARCHAR(32) NOT NULL,
    "license_plate_normalized" VARCHAR(32) NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "brand" VARCHAR(60),
    "color" VARCHAR(40),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_sessions" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "staff_in_id" UUID NOT NULL,
    "staff_out_id" UUID,
    "license_plate_at_check_in" VARCHAR(32) NOT NULL,
    "check_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "check_out_at" TIMESTAMPTZ(3),
    "status" "ParkingStatus" NOT NULL DEFAULT 'PARKING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "parking_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_label" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "login_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "login_session_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "event_type" "SecurityEventType" NOT NULL,
    "severity" "SecuritySeverity" NOT NULL,
    "ip_address" VARCHAR(64),
    "request_id" VARCHAR(64),
    "metadata" JSONB,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_alerts" (
    "id" UUID NOT NULL,
    "alert_type" VARCHAR(64) NOT NULL,
    "severity" "SecuritySeverity" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "event_count" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "handled_by_id" UUID,
    "handled_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "security_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "vehicles_user_id_idx" ON "vehicles"("user_id");

-- CreateIndex
CREATE INDEX "vehicles_license_plate_normalized_idx" ON "vehicles"("license_plate_normalized");

-- CreateIndex
CREATE INDEX "parking_sessions_customer_id_status_idx" ON "parking_sessions"("customer_id", "status");

-- CreateIndex
CREATE INDEX "parking_sessions_status_check_in_at_idx" ON "parking_sessions"("status", "check_in_at" DESC);

-- CreateIndex
CREATE INDEX "parking_sessions_vehicle_id_status_idx" ON "parking_sessions"("vehicle_id", "status");

-- CreateIndex
CREATE INDEX "parking_sessions_staff_in_id_idx" ON "parking_sessions"("staff_in_id");

-- CreateIndex
CREATE INDEX "parking_sessions_staff_out_id_idx" ON "parking_sessions"("staff_out_id");

-- CreateIndex
CREATE UNIQUE INDEX "qr_tokens_token_hash_key" ON "qr_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "qr_tokens_session_id_created_at_idx" ON "qr_tokens"("session_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "qr_tokens_expires_at_idx" ON "qr_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "login_sessions_user_id_revoked_at_expires_at_idx" ON "login_sessions"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_login_session_id_created_at_idx" ON "refresh_tokens"("login_session_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "security_logs_created_at_idx" ON "security_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "security_logs_event_type_created_at_idx" ON "security_logs"("event_type", "created_at" DESC);

-- CreateIndex
CREATE INDEX "security_logs_severity_created_at_idx" ON "security_logs"("severity", "created_at" DESC);

-- CreateIndex
CREATE INDEX "security_logs_user_id_created_at_idx" ON "security_logs"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "security_alerts_status_severity_last_seen_at_idx" ON "security_alerts"("status", "severity", "last_seen_at" DESC);

-- CreateIndex
CREATE INDEX "security_alerts_dedupe_key_status_idx" ON "security_alerts"("dedupe_key", "status");

-- CreateIndex
CREATE INDEX "security_alerts_alert_type_last_seen_at_idx" ON "security_alerts"("alert_type", "last_seen_at" DESC);

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_staff_in_id_fkey" FOREIGN KEY ("staff_in_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_staff_out_id_fkey" FOREIGN KEY ("staff_out_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "parking_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "login_sessions" ADD CONSTRAINT "login_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_login_session_id_fkey" FOREIGN KEY ("login_session_id") REFERENCES "login_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_logs" ADD CONSTRAINT "security_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_handled_by_id_fkey" FOREIGN KEY ("handled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- PartialUniqueIndex: Unique normalized license plate among non-archived vehicles
CREATE UNIQUE INDEX "vehicles_license_plate_normalized_active_key"
ON "vehicles"("license_plate_normalized")
WHERE "archived_at" IS NULL;

-- PartialUniqueIndex: At most one active PARKING session per vehicle
CREATE UNIQUE INDEX "parking_sessions_one_active_per_vehicle_key"
ON "parking_sessions"("vehicle_id")
WHERE "status" = 'PARKING';

-- CheckConstraint: check_out_at must be >= check_in_at when set
ALTER TABLE "parking_sessions"
ADD CONSTRAINT "parking_sessions_checkout_after_checkin_chk"
CHECK ("check_out_at" IS NULL OR "check_out_at" >= "check_in_at");

-- CheckConstraint: QR expiry must be strictly after creation timestamp
ALTER TABLE "qr_tokens"
ADD CONSTRAINT "qr_tokens_expiry_after_creation_chk"
CHECK ("expires_at" > "created_at");
