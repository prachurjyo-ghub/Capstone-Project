ALTER TABLE "garage_assistant_repairs" ADD COLUMN "partsChangeDemo" TEXT;

CREATE UNIQUE INDEX "garage_assistant_repairs_sessionId_partsChangeDemo_key"
ON "garage_assistant_repairs"("sessionId", "partsChangeDemo");
