ALTER TABLE "Proposal" ADD COLUMN "rule" TEXT;
ALTER TABLE "Proposal" ADD COLUMN "payload" JSONB;
ALTER TABLE "Proposal" ADD COLUMN "appliedAt" TIMESTAMP(3);
ALTER TABLE "Proposal" ADD COLUMN "appliedNote" TEXT;
