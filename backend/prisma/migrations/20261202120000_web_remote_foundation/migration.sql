-- Preserve historical RustDesk identifiers and server settings. New devices use their UUID only.
ALTER TABLE "user_devices" ALTER COLUMN "rustdesk_id" DROP NOT NULL;

CREATE TABLE "remote_support_settings" (
    "id" UUID NOT NULL,
    "singleton_key" TEXT NOT NULL DEFAULT 'PRIMARY',
    "approval_ttl_minutes" INTEGER NOT NULL DEFAULT 15,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "remote_support_settings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "remote_support_settings_singleton_key_key" ON "remote_support_settings"("singleton_key");

-- Carry forward the approval window, but enable browser-based support independently.
INSERT INTO "remote_support_settings" ("id", "singleton_key", "approval_ttl_minutes", "enabled", "updated_at")
SELECT gen_random_uuid(), 'PRIMARY', GREATEST(1, "approval_ttl_minutes"), true, CURRENT_TIMESTAMP
FROM "rustdesk_server_configs" WHERE "singleton_key" = 'PRIMARY'
ON CONFLICT ("singleton_key") DO NOTHING;
