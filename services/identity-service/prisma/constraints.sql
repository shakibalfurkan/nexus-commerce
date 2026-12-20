-- identity-service integrity constraints that Prisma's schema language cannot
-- express. Apply after `prisma migrate deploy` (or the baseline migration).
--
-- Kept idempotent so re-running the file on an existing database is safe.

-- One email = one user, always stored trimmed/lowercased. Normalization
-- happens at every write boundary; this is the database backstop.
ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "users_email_lowercase_check";
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_check"
  CHECK (email = lower(email) AND email = btrim(email));

-- Allowed role combinations and ordering:
--   [CUSTOMER] | [CUSTOMER, SELLER] | [ADMIN] | [SUPER_ADMIN]
ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "users_role_combination_check";
ALTER TABLE "users"
  ADD CONSTRAINT "users_role_combination_check"
  CHECK (
    role = ARRAY['CUSTOMER']::"UserRoles"[]
    OR role = ARRAY['CUSTOMER', 'SELLER']::"UserRoles"[]
    OR role = ARRAY['ADMIN']::"UserRoles"[]
    OR role = ARRAY['SUPER_ADMIN']::"UserRoles"[]
  );

-- Suspension metadata is only present on suspended accounts.
ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "users_suspension_reason_check";
ALTER TABLE "users"
  ADD CONSTRAINT "users_suspension_reason_check"
  CHECK (("suspendedAt" IS NULL) = ("suspensionReason" IS NULL));

-- Deletion actor is always present when the account is soft-deleted.
ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "users_deleted_by_check";
ALTER TABLE "users"
  ADD CONSTRAINT "users_deleted_by_check"
  CHECK (("deletedAt" IS NULL) = ("deletedBy" IS NULL));

-- ISO 3166-1 alpha-2 country code (two uppercase ASCII letters).
ALTER TABLE "shipping_addresses"
  DROP CONSTRAINT IF EXISTS "shipping_addresses_country_check";
ALTER TABLE "shipping_addresses"
  ADD CONSTRAINT "shipping_addresses_country_check"
  CHECK (country ~ '^[A-Z]{2}$');

-- Every user has at most one default address. The 10-address cap is enforced
-- in the service layer (TODO.md account rules).
CREATE UNIQUE INDEX IF NOT EXISTS "shipping_addresses_userId_default_key"
  ON "shipping_addresses" ("userId")
  WHERE "isDefault" = true;

-- Admin invite emails follow the same lowercase rule as users.
ALTER TABLE "admin_invites"
  DROP CONSTRAINT IF EXISTS "admin_invites_email_lowercase_check";
ALTER TABLE "admin_invites"
  ADD CONSTRAINT "admin_invites_email_lowercase_check"
  CHECK (email = lower(email) AND email = btrim(email));

-- Invite lifecycle timestamps stay consistent with status.
ALTER TABLE "admin_invites"
  DROP CONSTRAINT IF EXISTS "admin_invites_consumed_check";
ALTER TABLE "admin_invites"
  ADD CONSTRAINT "admin_invites_consumed_check"
  CHECK (
    (status = 'CONSUMED' AND "consumedAt" IS NOT NULL AND "consumedById" IS NOT NULL)
    OR (status <> 'CONSUMED' AND "consumedAt" IS NULL AND "consumedById" IS NULL)
  );
