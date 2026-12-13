-- CreateEnum
CREATE TYPE "GarageAssistantMediaStage" AS ENUM ('PART', 'VIDEO', 'BEFORE', 'REPLACEMENT', 'AFTER');

-- CreateEnum
CREATE TYPE "GarageAssistantAnalysisKind" AS ENUM ('PARTS', 'REPAIR', 'DIAGNOSTIC');

-- CreateEnum
CREATE TYPE "GarageAssistantAnalysisStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "garage_assistant_sessions" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "demoKey" TEXT,
    "checks" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "garage_assistant_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garage_assistant_repairs" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "part" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "confirmedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garage_assistant_repairs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garage_assistant_media" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "repairId" UUID,
    "stage" "GarageAssistantMediaStage" NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "digest" TEXT NOT NULL,
    "sourceId" UUID,
    "frameSeconds" DOUBLE PRECISION,
    "capturedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "garage_assistant_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garage_assistant_analyses" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "kind" "GarageAssistantAnalysisKind" NOT NULL,
    "repairId" UUID,
    "digest" TEXT NOT NULL,
    "mediaIds" UUID[],
    "model" TEXT NOT NULL,
    "mock" BOOLEAN NOT NULL DEFAULT false,
    "status" "GarageAssistantAnalysisStatus" NOT NULL,
    "result" JSONB,
    "errorCode" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "garage_assistant_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "garage_assistant_sessions_jobId_key" ON "garage_assistant_sessions"("jobId");

-- CreateIndex
CREATE INDEX "garage_assistant_repairs_sessionId_idx" ON "garage_assistant_repairs"("sessionId");

-- CreateIndex
CREATE INDEX "garage_assistant_media_sessionId_stage_idx" ON "garage_assistant_media"("sessionId", "stage");

-- CreateIndex
CREATE INDEX "garage_assistant_media_repairId_idx" ON "garage_assistant_media"("repairId");

-- CreateIndex
CREATE INDEX "garage_assistant_analyses_actorId_requestedAt_idx" ON "garage_assistant_analyses"("actorId", "requestedAt");

-- CreateIndex
CREATE INDEX "garage_assistant_analyses_requestedAt_idx" ON "garage_assistant_analyses"("requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "garage_assistant_analyses_sessionId_digest_key" ON "garage_assistant_analyses"("sessionId", "digest");

-- AddForeignKey
ALTER TABLE "garage_assistant_sessions" ADD CONSTRAINT "garage_assistant_sessions_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "garage_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garage_assistant_repairs" ADD CONSTRAINT "garage_assistant_repairs_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "garage_assistant_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garage_assistant_media" ADD CONSTRAINT "garage_assistant_media_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "garage_assistant_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garage_assistant_media" ADD CONSTRAINT "garage_assistant_media_repairId_fkey" FOREIGN KEY ("repairId") REFERENCES "garage_assistant_repairs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garage_assistant_analyses" ADD CONSTRAINT "garage_assistant_analyses_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "garage_assistant_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
