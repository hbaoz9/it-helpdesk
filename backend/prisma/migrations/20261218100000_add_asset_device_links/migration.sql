CREATE TYPE "AssetDeviceLinkEndReason" AS ENUM ('MANUAL', 'ASSET_RETURNED', 'DEVICE_DISABLED', 'VERIFICATION_LOST', 'DEVICE_ELIGIBILITY_CHANGED');

CREATE UNIQUE INDEX "asset_assignments_id_asset_id_key" ON "asset_assignments" ("id", "asset_id");

CREATE TABLE "asset_device_links" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "user_device_id" UUID NOT NULL,
    "device_invalidation_digest" CHAR(64) NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_by_id" UUID NOT NULL,
    "ended_at" TIMESTAMP(3),
    "ended_by_id" UUID,
    "end_reason" "AssetDeviceLinkEndReason",
    CONSTRAINT "asset_device_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_device_links_end_state_check" CHECK (
        ("ended_at" IS NULL AND "end_reason" IS NULL AND "ended_by_id" IS NULL)
        OR ("ended_at" IS NOT NULL AND "end_reason" IS NOT NULL AND "ended_at" >= "confirmed_at")
    ),
    CONSTRAINT "asset_device_links_assignment_id_asset_id_fkey" FOREIGN KEY ("assignment_id", "asset_id") REFERENCES "asset_assignments" ("id", "asset_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "asset_device_links_user_device_id_fkey" FOREIGN KEY ("user_device_id") REFERENCES "user_devices" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "asset_device_links_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "asset_device_links_ended_by_id_fkey" FOREIGN KEY ("ended_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "asset_device_links_open_asset_key" ON "asset_device_links" ("asset_id") WHERE "ended_at" IS NULL;
CREATE UNIQUE INDEX "asset_device_links_open_device_key" ON "asset_device_links" ("user_device_id") WHERE "ended_at" IS NULL;
CREATE INDEX "asset_device_links_assignment_id_confirmed_at_idx" ON "asset_device_links" ("assignment_id", "confirmed_at");
CREATE INDEX "asset_device_links_asset_id_confirmed_at_idx" ON "asset_device_links" ("asset_id", "confirmed_at");
CREATE INDEX "asset_device_links_user_device_id_confirmed_at_idx" ON "asset_device_links" ("user_device_id", "confirmed_at");
