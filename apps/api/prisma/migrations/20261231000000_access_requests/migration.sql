-- Additive migration: public access requests from /login awaiting admin approval.
CREATE TYPE "AccessRequestStatus" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "access_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "requested_role" VARCHAR(32) NOT NULL,
    "note" VARCHAR(500),
    "status" "AccessRequestStatus" NOT NULL DEFAULT 'pending',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "review_note" VARCHAR(240),
    "created_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "access_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "access_requests_organization_id_status_created_at_idx" ON "access_requests"("organization_id", "status", "created_at");
CREATE INDEX "access_requests_organization_id_email_idx" ON "access_requests"("organization_id", "email");
