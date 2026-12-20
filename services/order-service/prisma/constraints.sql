-- order-service integrity constraints that Prisma's schema language cannot
-- express. Apply after `prisma migrate deploy` (or the baseline migration).
-- Kept idempotent so re-running the file on an existing database is safe.

-- ─── Money and order totals ───

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_amounts_check";
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amounts_check"
  CHECK (
    "subtotalAmountMinor" >= 0
    AND "shippingAmountMinor" >= 0
    AND "totalAmountMinor" > 0
    AND "totalAmountMinor" = "subtotalAmountMinor" + "shippingAmountMinor"
  );

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_currency_check";
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_currency_check"
  CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_expiry_check";
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_expiry_check"
  CHECK ("expiresAt" > "createdAt");

ALTER TABLE "seller_orders"
  DROP CONSTRAINT IF EXISTS "seller_orders_subtotal_check";
ALTER TABLE "seller_orders"
  ADD CONSTRAINT "seller_orders_subtotal_check"
  CHECK ("subtotalAmountMinor" > 0);

ALTER TABLE "order_items"
  DROP CONSTRAINT IF EXISTS "order_items_amounts_check";
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_amounts_check"
  CHECK (
    "unitPriceMinor" >= 0
    AND quantity BETWEEN 1 AND 99
    AND "lineTotalMinor" = "unitPriceMinor" * quantity
  );

ALTER TABLE "order_items"
  DROP CONSTRAINT IF EXISTS "order_items_currency_check";
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_currency_check"
  CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE "inventory_items"
  DROP CONSTRAINT IF EXISTS "inventory_items_stock_check";
ALTER TABLE "inventory_items"
  ADD CONSTRAINT "inventory_items_stock_check"
  CHECK ("stockOnHand" >= 0 AND version >= 0);

-- ─── Payments ───

ALTER TABLE "payments"
  DROP CONSTRAINT IF EXISTS "payments_amount_check";
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_check"
  CHECK ("amountMinor" > 0);

ALTER TABLE "payments"
  DROP CONSTRAINT IF EXISTS "payments_currency_check";
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_currency_check"
  CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE "payment_ledger_entries"
  DROP CONSTRAINT IF EXISTS "payment_ledger_entries_amount_check";
ALTER TABLE "payment_ledger_entries"
  ADD CONSTRAINT "payment_ledger_entries_amount_check"
  CHECK ("amountMinor" > 0);

ALTER TABLE "payment_ledger_entries"
  DROP CONSTRAINT IF EXISTS "payment_ledger_entries_currency_check";
ALTER TABLE "payment_ledger_entries"
  ADD CONSTRAINT "payment_ledger_entries_currency_check"
  CHECK (currency ~ '^[A-Z]{3}$');

-- ─── Append-only ledger trigger ───
-- Financial ledger rows are immutable. UPDATE/DELETE (and TRUNCATE) are
-- rejected at the database boundary, not only by repository conventions.

CREATE OR REPLACE FUNCTION "prevent_payment_ledger_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'payment_ledger_entries is append-only (% rejected)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS "payment_ledger_entries_no_update_delete"
  ON "payment_ledger_entries";
CREATE TRIGGER "payment_ledger_entries_no_update_delete"
  BEFORE UPDATE OR DELETE ON "payment_ledger_entries"
  FOR EACH ROW
  EXECUTE FUNCTION "prevent_payment_ledger_mutation"();

DROP TRIGGER IF EXISTS "payment_ledger_entries_no_truncate"
  ON "payment_ledger_entries";
CREATE TRIGGER "payment_ledger_entries_no_truncate"
  BEFORE TRUNCATE ON "payment_ledger_entries"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_payment_ledger_mutation"();
