-- DropIndex
DROP INDEX "boards_workspace_id_idx";

-- AlterTable
ALTER TABLE "boards" RENAME COLUMN "name" TO "title";
ALTER TABLE "boards" ADD COLUMN "deleted_by" INTEGER;

-- CreateIndex
CREATE INDEX "boards_workspace_id_deleted_at_idx" ON "boards"("workspace_id", "deleted_at");

-- AddForeignKey
ALTER TABLE "boards" ADD CONSTRAINT "boards_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
