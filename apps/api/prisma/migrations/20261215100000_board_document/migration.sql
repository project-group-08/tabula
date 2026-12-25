-- AlterTable
ALTER TABLE "boards" ADD COLUMN "snapshot" BYTEA;

-- CreateTable
CREATE TABLE "board_updates" (
    "id" BIGSERIAL NOT NULL,
    "board_id" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),

    CONSTRAINT "board_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "board_versions" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "snapshot" BYTEA NOT NULL,
    "author_id" INTEGER,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),

    CONSTRAINT "board_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "board_version_editors" (
    "version_id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "edits" INTEGER NOT NULL,

    CONSTRAINT "board_version_editors_pkey" PRIMARY KEY ("version_id","user_id")
);

-- CreateIndex
CREATE INDEX "board_updates_board_id_id_idx" ON "board_updates"("board_id", "id");

-- CreateIndex
CREATE INDEX "board_versions_board_id_created_at_id_idx" ON "board_versions"("board_id", "created_at" DESC, "id" DESC);

-- AddForeignKey
ALTER TABLE "board_updates" ADD CONSTRAINT "board_updates_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_versions" ADD CONSTRAINT "board_versions_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_versions" ADD CONSTRAINT "board_versions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_version_editors" ADD CONSTRAINT "board_version_editors_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "board_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_version_editors" ADD CONSTRAINT "board_version_editors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
