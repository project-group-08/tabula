-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "personal_user_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_personal_user_id_key" ON "workspaces"("personal_user_id");

-- AddForeignKey
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_personal_user_id_fkey" FOREIGN KEY ("personal_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

WITH "personal" AS (
    INSERT INTO "workspaces" ("id", "name", "created_by", "personal_user_id")
    SELECT gen_random_uuid(), 'Личное пространство', "id", "id" FROM "users"
    RETURNING "id", "personal_user_id"
)
INSERT INTO "workspace_members" ("workspace_id", "user_id", "role")
SELECT "id", "personal_user_id", 'owner' FROM "personal";
