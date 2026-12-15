-- AlterEnum
ALTER TYPE "SecurityEventType" ADD VALUE 'ACCOUNT_TEMP_LOCKED';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "failed_login_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_until" TIMESTAMPTZ(3);
