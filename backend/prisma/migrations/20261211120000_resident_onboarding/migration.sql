-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AccountCodePurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SecurityEventType" ADD VALUE 'EMAIL_VERIFIED';
ALTER TYPE "SecurityEventType" ADD VALUE 'PASSWORD_RESET';
ALTER TYPE "SecurityEventType" ADD VALUE 'RESIDENT_REVIEWED';
ALTER TYPE "SecurityEventType" ADD VALUE 'VEHICLE_REVIEWED';
ALTER TYPE "SecurityEventType" ADD VALUE 'ROOM_UPDATED';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email_verified_at" TIMESTAMPTZ(3),
ADD COLUMN     "requested_room_code" VARCHAR(40),
ADD COLUMN     "resident_review_note" VARCHAR(500),
ADD COLUMN     "resident_status" "ReviewStatus",
ADD COLUMN     "room_id" UUID;

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "review_note" VARCHAR(500),
ADD COLUMN     "review_status" "ReviewStatus" NOT NULL DEFAULT 'APPROVED';

-- Preserve the status of vehicles already in service. New registrations require review.
ALTER TABLE "vehicles" ALTER COLUMN "review_status" SET DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_codes" (
    "user_id" UUID NOT NULL,
    "purpose" "AccountCodePurpose" NOT NULL,
    "code_hash" VARCHAR(64) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_codes_pkey" PRIMARY KEY ("user_id","purpose")
);

-- CreateIndex
CREATE UNIQUE INDEX "rooms_code_key" ON "rooms"("code");

-- CreateIndex
CREATE UNIQUE INDEX "account_codes_code_hash_key" ON "account_codes"("code_hash");

-- CreateIndex
CREATE INDEX "users_resident_status_idx" ON "users"("resident_status");

-- CreateIndex
CREATE INDEX "users_room_id_idx" ON "users"("room_id");

-- CreateIndex
CREATE INDEX "vehicles_review_status_idx" ON "vehicles"("review_status");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_codes" ADD CONSTRAINT "account_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

