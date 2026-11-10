-- AlterTable
ALTER TABLE "AssetLoan" ADD COLUMN     "departmentId" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ConsumableMovement" ADD COLUMN     "correctsId" TEXT,
ADD COLUMN     "departmentId" TEXT;

-- AddForeignKey
ALTER TABLE "AssetLoan" ADD CONSTRAINT "AssetLoan_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumableMovement" ADD CONSTRAINT "ConsumableMovement_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumableMovement" ADD CONSTRAINT "ConsumableMovement_correctsId_fkey" FOREIGN KEY ("correctsId") REFERENCES "ConsumableMovement"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A loan goes to exactly one borrower: a person or a department.
ALTER TABLE "AssetLoan" ADD CONSTRAINT "AssetLoan_one_borrower" CHECK (("userId" IS NULL) <> ("departmentId" IS NULL));
