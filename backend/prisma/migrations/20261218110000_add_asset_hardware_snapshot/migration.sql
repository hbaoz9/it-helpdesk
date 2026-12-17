CREATE TABLE "asset_hardware_snapshots" (
  "link_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "submission_id" UUID NOT NULL,
  "consent_version" INTEGER NOT NULL,
  "schema_version" INTEGER NOT NULL,
  "actor_id" UUID NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL,
  "hostname" TEXT,
  "os_name" TEXT,
  "os_version" TEXT,
  "cpu_model" TEXT,
  "logical_cpus" INTEGER,
  "ram_bytes" BIGINT,
  "capacity_bytes" BIGINT,
  "free_bytes" BIGINT,
  "manufacturer" TEXT,
  "model" TEXT,
  CONSTRAINT "asset_hardware_snapshots_pkey" PRIMARY KEY ("link_id"),
  CONSTRAINT "asset_hardware_snapshots_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "asset_device_links" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "asset_hardware_snapshots_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "asset_hardware_snapshots_values_check" CHECK (
    "revision" > 0 AND "consent_version" > 0 AND "schema_version" > 0
    AND ("logical_cpus" IS NULL OR "logical_cpus" > 0)
    AND ("ram_bytes" IS NULL OR "ram_bytes" > 0)
    AND ("capacity_bytes" IS NULL OR "capacity_bytes" > 0)
    AND ("free_bytes" IS NULL OR ("capacity_bytes" IS NOT NULL AND "free_bytes" BETWEEN 0 AND "capacity_bytes"))
  )
);
