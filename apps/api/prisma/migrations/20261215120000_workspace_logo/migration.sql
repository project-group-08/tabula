-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "logo_asset_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_logo_asset_id_key" ON "workspaces"("logo_asset_id");

-- AddForeignKey
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_logo_asset_id_fkey" FOREIGN KEY ("logo_asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
