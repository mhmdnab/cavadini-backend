-- Additive + safe. NOTE: the `DROP TABLE "_keepalive"` that `prisma migrate diff`
-- generates is intentionally EXCLUDED — that table is the Supabase anti-pause
-- keepalive and must not be dropped.

-- GPSR contacts: one reusable record per manufacturer or EU responsible person.
CREATE TABLE "compliance_contacts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "email" TEXT,
    "contactUrl" TEXT,
    "isOutsideEU" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compliance_contacts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "compliance_contacts_name_postalCode_key" ON "compliance_contacts"("name", "postalCode");

-- Two nullable links on products. The old free-text columns (manufacturerInfo,
-- responsiblePersonEU and their En copies) are kept until the data migration
-- is checked.
ALTER TABLE "products" ADD COLUMN     "manufacturerId" TEXT,
ADD COLUMN     "responsiblePersonId" TEXT;

CREATE INDEX "products_manufacturerId_idx" ON "products"("manufacturerId");

CREATE INDEX "products_responsiblePersonId_idx" ON "products"("responsiblePersonId");

ALTER TABLE "products" ADD CONSTRAINT "products_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "compliance_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "products" ADD CONSTRAINT "products_responsiblePersonId_fkey" FOREIGN KEY ("responsiblePersonId") REFERENCES "compliance_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
