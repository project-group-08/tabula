-- CreateTable
CREATE TABLE "comment_threads" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "element_id" VARCHAR(100),
    "dx" DOUBLE PRECISION NOT NULL,
    "dy" DOUBLE PRECISION NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
    "resolved_at" TIMESTAMP(6),
    "resolved_by" INTEGER,

    CONSTRAINT "comment_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comment_messages" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "author_id" INTEGER NOT NULL,
    "text" VARCHAR(5000) NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
    "reply_to_id" UUID,
    "edited_at" TIMESTAMP(6),

    CONSTRAINT "comment_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comment_threads_board_id_created_at_idx" ON "comment_threads"("board_id", "created_at");

-- CreateIndex
CREATE INDEX "comment_messages_thread_id_created_at_idx" ON "comment_messages"("thread_id", "created_at");

-- AddForeignKey
ALTER TABLE "comment_threads" ADD CONSTRAINT "comment_threads_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_threads" ADD CONSTRAINT "comment_threads_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_threads" ADD CONSTRAINT "comment_threads_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_messages" ADD CONSTRAINT "comment_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "comment_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_messages" ADD CONSTRAINT "comment_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_messages" ADD CONSTRAINT "comment_messages_reply_to_id_fkey" FOREIGN KEY ("reply_to_id") REFERENCES "comment_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- InsertData
INSERT INTO "role_permissions" ("role_code", "permission_code") VALUES ('viewer', 'board.comment.create');
