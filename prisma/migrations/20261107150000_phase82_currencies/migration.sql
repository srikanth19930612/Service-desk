-- CreateTable
CREATE TABLE "Currency" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "exchangeRate" DECIMAL(18,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Currency_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Currency_code_key" ON "Currency"("code");


-- A rate is positive, and a code is three capital letters.
ALTER TABLE "Currency" ADD CONSTRAINT "Currency_rate_positive" CHECK ("exchangeRate" > 0);
ALTER TABLE "Currency" ADD CONSTRAINT "Currency_code_iso" CHECK ("code" ~ '^[A-Z]{3}$');
