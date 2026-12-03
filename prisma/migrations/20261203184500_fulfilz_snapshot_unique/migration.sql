-- Keep one snapshot per store + capturedAt, then enforce uniqueness so re-posts are idempotent.
DELETE FROM "FulfilzSnapshot" AS extra
USING "FulfilzSnapshot" AS keep
WHERE extra."storeId" = keep."storeId"
  AND extra."capturedAt" = keep."capturedAt"
  AND extra."id" > keep."id";

DROP INDEX IF EXISTS "FulfilzSnapshot_storeId_capturedAt_idx";

CREATE UNIQUE INDEX "FulfilzSnapshot_storeId_capturedAt_key" ON "FulfilzSnapshot"("storeId", "capturedAt");
