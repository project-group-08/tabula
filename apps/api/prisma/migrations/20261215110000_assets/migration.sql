-- CreateEnum
CREATE TYPE "asset_status" AS ENUM ('pending', 'ready', 'failed', 'deleting', 'deleted');

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "board_id" UUID,
    "uploaded_by" INTEGER NOT NULL,
    "mime" VARCHAR(100) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "path" VARCHAR(512) NOT NULL,
    "status" "asset_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
    "deleted_at" TIMESTAMP(6),

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assets_path_key" ON "assets"("path");

-- CreateIndex
CREATE INDEX "assets_board_id_idx" ON "assets"("board_id");

-- CreateIndex
CREATE INDEX "assets_status_created_at_idx" ON "assets"("status", "created_at");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assets" ADD CONSTRAINT "assets_size_bytes_check" CHECK ("size_bytes" > 0);
