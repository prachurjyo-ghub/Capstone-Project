-- Store original inference outputs and mechanic review decisions separately from the editable report.
ALTER TABLE "garage_jobs" ADD COLUMN "aiInspection" JSONB;
