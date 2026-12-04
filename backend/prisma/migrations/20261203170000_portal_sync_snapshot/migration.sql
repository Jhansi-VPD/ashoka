-- Shared cross-portal workspace synchronization snapshot table (idempotent)

CREATE TABLE IF NOT EXISTS "portal_workspace_states" (
  "key" TEXT NOT NULL,
  "stateJson" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedBy" TEXT,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "portal_workspace_states_pkey" PRIMARY KEY ("key")
);
