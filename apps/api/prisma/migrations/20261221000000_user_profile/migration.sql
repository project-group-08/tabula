CREATE TABLE "user_profile" (
    "user_id" INTEGER NOT NULL,
    "avatar_key" VARCHAR,
    "tg_chat_id" BIGINT,
    "tg_status" BOOLEAN NOT NULL DEFAULT false,
    "tg_notifications" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "user_profile_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "user_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_profile_tg_chat_id_key" ON "user_profile"("tg_chat_id");

INSERT INTO "user_profile" ("user_id") SELECT "id" FROM "users";
