-- Backward-compatible additive migration for Phase 2 Customer Authentication.
-- Preserves all existing eval, demo, cart, and order records.
-- Rollback:
--   DROP INDEX IF EXISTS "users_phone_key";
--   ALTER TABLE "users"
--     DROP COLUMN IF EXISTS "allergies_unknown",
--     DROP COLUMN IF EXISTS "password_hash",
--     DROP COLUMN IF EXISTS "phone";

ALTER TABLE "users"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "password_hash" TEXT,
  ADD COLUMN "allergies_unknown" BOOLEAN NOT NULL DEFAULT true;

CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");
