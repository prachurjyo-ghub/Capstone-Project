ALTER TABLE "garage_jobs" ALTER COLUMN "customerId" DROP NOT NULL;

UPDATE "users"
SET "mustChangePassword" = false
WHERE "mustChangePassword" = true
  AND "role" IN ('GARAGE_USER', 'SUPPLIER_OWNER', 'SUPPLIER_STAFF');
