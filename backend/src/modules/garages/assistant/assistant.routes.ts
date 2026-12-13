import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type Prisma,
  UserRole,
  type GarageAssistantAnalysis,
  type PrismaClient,
} from "@prisma/client";
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { Env } from "../../../config/env.js";
import {
  createAuthenticateMiddleware,
  requireRoles,
} from "../../../middleware/authenticate.js";
import { AppError, isAppError } from "../../../shared/errors/app-error.js";
import { sendSuccess } from "../../../shared/utils/response.js";
import { recordAudit } from "../../auth/audit.service.js";
import { validateRequestImage } from "../../requests/image-validation.js";
import { id } from "../garage.schemas.js";
import { parseAiInspection } from "../ai-inspection.js";
import {
  demoPhotoFixtures,
  intakeDemos,
  partsChangeDemos,
  scenarios,
  type Scenario,
} from "./assistant.fixtures.js";
import { diagnosticReferences, relevantReferences } from "./assistant.knowledge.js";
import * as schema from "./assistant.schemas.js";
import { GeminiAssistant, type AnalysisImage } from "./gemini.service.js";

type Actor = { id: string; garageId: string; userId: string };
const activeJob = ["ASSIGNED", "DRAFT"];
const activeGarage = () => ({ terminatedAt: null, endsAt: { gt: new Date() } });
const maxMedia = 48;
const maxRepairs = 20;
const workingWindow = 90_000;
const vehicleJobFields = {
  id: true,
  vehicle: true,
  registration: true,
  concern: true,
  service: true,
  status: true,
  report: true,
  aiInspection: true,
} satisfies Prisma.GarageJobSelect;
const mediaFields = {
  id: true,
  name: true,
  mimeType: true,
  size: true,
  repairId: true,
  stage: true,
  sourceId: true,
  frameSeconds: true,
  capturedAt: true,
  createdAt: true,
} satisfies Prisma.GarageAssistantMediaSelect;
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const notFound = () =>
  failure("Inspection record was not found", "ASSISTANT_NOT_FOUND", 404);
const completed = () =>
  failure("Reopen this inspection before making changes", "ASSISTANT_COMPLETED", 409);
function failure(message: string, code: string, statusCode: number): never {
  throw new AppError(message, { statusCode, code });
}

function viewAnalysis(row: GarageAssistantAnalysis) {
  const {
    id,
    kind,
    repairId,
    mediaIds,
    status,
    result,
    model,
    mock,
    requestedAt,
    completedAt,
    errorCode,
  } = row;
  const expired =
    status === "PROCESSING" && requestedAt.getTime() < Date.now() - workingWindow;
  return {
    id,
    kind,
    repairId,
    mediaIds,
    status: expired ? "FAILED" : status,
    result,
    model,
    mock,
    requestedAt,
    completedAt,
    errorCode: expired ? "ASSISTANT_INTERRUPTED" : errorCode,
  };
}

export function createGarageAssistantRouter(database: PrismaClient, env: Env) {
  const router = Router();
  const provider = new GeminiAssistant(env);
  const demosEnabled =
    env.NODE_ENV === "development" && (env.AI_DEV_DEMOS || provider.mode === "MOCK");
  const evidenceRoot = resolve(env.REQUEST_ATTACHMENT_DIR + "-garage-evidence");
  const files = resolve(evidenceRoot, "assistant");
  const demoFiles = resolve("demo", "assistant");
  router.use(
    createAuthenticateMiddleware(database, env),
    requireRoles(database, UserRole.GARAGE_USER),
  );
  router.use(async (req, res, next) => {
    const member = await database.garageMembership.findFirst({
      where: {
        userId: req.auth!.id,
        active: true,
        role: "MECHANIC",
        garage: activeGarage(),
      },
      select: { id: true, garageId: true, userId: true },
    });
    if (!member)
      failure("Active mechanic access is required", "ASSISTANT_MECHANIC_REQUIRED", 403);
    res.locals.assistantActor = member;
    next();
  });

  const actor = (res: Response) => res.locals.assistantActor as Actor;
  const jobScope = (member: Actor) => ({
    garageId: member.garageId,
    mechanicId: member.id,
  });
  const sessionScope = (res: Response) => ({
    job: jobScope(actor(res)),
    ...(!demosEnabled && { demoKey: null }),
  });
  const send = (req: Request, res: Response, data: unknown, status = 200) => {
    res.setHeader("Cache-Control", "private, no-store");
    sendSuccess(res, data, status, req.requestId);
  };
  const audit = (
    tx: Prisma.TransactionClient,
    req: Request,
    res: Response,
    sessionId: string,
    action: string,
    metadata?: Prisma.InputJsonObject,
  ) =>
    recordAudit(tx, {
      actorUserId: actor(res).userId,
      entityType: "GARAGE_ASSISTANT_SESSION",
      entityId: sessionId,
      requestId: req.requestId,
      action,
      metadata,
    });
  const findSession = (req: Request, res: Response) =>
    database.garageAssistantSession
      .findFirst({
        where: { id: id.parse(req.params.sessionId), ...sessionScope(res) },
        include: { job: { select: vehicleJobFields } },
      })
      .then((session) => session ?? notFound());

  async function lockSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    res: Response,
  ) {
    await tx.$queryRaw`SELECT id FROM "garage_assistant_sessions" WHERE id = ${sessionId}::uuid FOR UPDATE`;
    return (
      (await tx.garageAssistantSession.findFirst({
        where: { id: sessionId, ...sessionScope(res) },
      })) ?? notFound()
    );
  }

  router.get("/overview", async (req, res) => {
    const where = sessionScope(res);
    const [active, completedRepairs, pendingChecks, saved, sessions] = await Promise.all([
      database.garageAssistantSession.count({ where: { ...where, completedAt: null } }),
      database.garageAssistantRepair.count({
        where: { session: where, confirmedAt: { not: null } },
      }),
      database.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM "garage_assistant_sessions" s
        JOIN "garage_jobs" j ON j.id = s."jobId"
        CROSS JOIN LATERAL jsonb_array_elements(s.checks) c(value)
        WHERE j."garageId" = ${actor(res).garageId}::uuid AND j."mechanicId" = ${actor(res).id}::uuid
          AND (s."demoKey" IS NULL OR ${demosEnabled})
          AND s."completedAt" IS NULL AND c.value->>'status' = 'PENDING'`,
      database.garageAssistantSession.count({
        where: { ...where, completedAt: { not: null } },
      }),
      database.garageAssistantSession.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        take: 100,
        select: {
          id: true,
          createdAt: true,
          updatedAt: true,
          completedAt: true,
          demoKey: true,
          job: { select: { id: true, vehicle: true, registration: true, service: true } },
          _count: { select: { repairs: true, media: true } },
        },
      }),
    ]);
    send(req, res, {
      mode: provider.mode,
      model: provider.model,
      sessions,
      totals: {
        active,
        completedRepairs,
        pendingChecks: pendingChecks[0]?.count ?? 0,
        saved,
      },
      intakeDemos,
      partsChangeDemos: Object.entries(partsChangeDemos).map(
        ([key, { label, part }]) => ({
          key,
          label,
          part,
        }),
      ),
      demos: demosEnabled
        ? Object.entries(scenarios).map(([key, { title }]) => ({ key, title }))
        : [],
      references: diagnosticReferences.map(({ topic, publisher, url, check }) => ({
        topic,
        publisher,
        url,
        check,
      })),
    });
  });

  async function createWalkIn(
    req: Request,
    res: Response,
    input: Extract<z.infer<typeof schema.intakeSchema>, { mode: "walk-in" }>,
    demoKey?: Scenario,
  ) {
    const member = actor(res);
    const demo = demoKey && scenarios[demoKey];
    const photos = demoKey
      ? await Promise.all(
          demoPhotoFixtures[demoKey].map(async (photo) => ({
            ...photo,
            id: randomUUID(),
            image: validateRequestImage(
              await readFile(resolve(demoFiles, photo.file)),
              photo.name,
            ),
          })),
        )
      : [];
    const storedFiles: string[] = [];
    try {
      if (photos.length) await mkdir(files, { recursive: true, mode: 0o700 });
      for (const photo of photos) {
        const target = resolve(files, photo.id);
        await writeFile(target, photo.image.data, { flag: "wx", mode: 0o600 });
        storedFiles.push(target);
      }
      return await database.$transaction(async (tx) => {
        const job = await tx.garageJob.create({
          data: {
            ...jobScope(member),
            vehicle: `${input.details.make} ${input.details.model}`,
            registration: input.registration,
            concern: input.details.complaint,
            service: input.service,
            status: "ASSIGNED",
          },
        });
        const session = await tx.garageAssistantSession.create({
          data: { jobId: job.id, details: input.details, demoKey },
          select: { id: true, jobId: true },
        });
        const repair =
          demo && (demoKey === "AIR_FILTER" || demoKey === "INCOMPLETE_REPAIR")
            ? await tx.garageAssistantRepair.create({
                data: {
                  sessionId: session.id,
                  part: demo.part,
                  notes: "Training example using illustrative reference photographs.",
                  reason: input.details.complaint,
                },
              })
            : null;
        if (photos.length)
          await tx.garageAssistantMedia.createMany({
            data: photos.map(({ id, image, stage }) => ({
              id,
              sessionId: session.id,
              repairId: stage === "PART" ? null : repair?.id,
              stage,
              name: image.fileName,
              mimeType: image.mimeType,
              size: image.byteSize,
              digest: image.contentSha256,
            })),
          });
        await audit(
          tx,
          req,
          res,
          session.id,
          demoKey ? "ASSISTANT_DEMO_CREATED" : "ASSISTANT_STARTED",
        );
        return session;
      });
    } catch (error) {
      await Promise.all(storedFiles.map((path) => unlink(path).catch(() => undefined)));
      throw error;
    }
  }

  router.post("/sessions", async (req, res) => {
    const input = schema.intakeSchema.parse(req.body);
    const member = actor(res);
    if (input.mode === "walk-in") {
      send(req, res, await createWalkIn(req, res, input), 201);
      return;
    }
    const result = await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "garage_jobs" WHERE id = ${input.jobId}::uuid FOR UPDATE`;
      const job =
        (await tx.garageJob.findFirst({
          where: { id: input.jobId, ...jobScope(member) },
          select: {
            id: true,
            concern: true,
            assistant: {
              select: { id: true, jobId: true, demoKey: true, details: true },
            },
            status: true,
          },
        })) ?? notFound();
      if (job.assistant?.demoKey) return notFound();
      if (job.assistant) {
        const existing = schema.storedDetailsSchema.parse(job.assistant.details);
        if (input.demo && existing.intakeDemo !== input.demo)
          failure("This job already has an inspection", "ASSISTANT_EXISTS", 409);
        return { id: job.assistant.id, jobId: job.assistant.jobId };
      }
      if (!activeJob.includes(job.status))
        failure("This job is no longer open for inspection", "ASSISTANT_JOB_CLOSED", 409);
      const preset = intakeDemos.find(({ key }) => key === input.demo);
      const details = preset
        ? { ...preset.details, intakeDemo: preset.key }
        : { complaint: job.concern, ...input.details };
      const session = await tx.garageAssistantSession.upsert({
        where: { jobId: job.id },
        update: {},
        create: { jobId: job.id, details },
        select: { id: true, jobId: true },
      });
      await audit(
        tx,
        req,
        res,
        session.id,
        "ASSISTANT_OPENED",
        preset && { intakeDemo: preset.key },
      );
      return session;
    });
    send(req, res, result, 201);
  });

  router.post("/demos/:scenario", async (req, res) => {
    if (!demosEnabled) return notFound();
    const key = z
      .enum(
        Object.keys(scenarios) as [keyof typeof scenarios, ...(keyof typeof scenarios)[]],
      )
      .parse(req.params.scenario);
    const { make, model, year, engine, mileage, complaint, observation, service } =
      scenarios[key];
    send(
      req,
      res,
      await createWalkIn(
        req,
        res,
        {
          mode: "walk-in",
          registration: "DEMO",
          service,
          details: {
            make,
            model,
            year,
            engine,
            mileage,
            complaint,
            observations: observation,
          },
        },
        key,
      ),
      201,
    );
  });

  router.get("/sessions/:sessionId", async (req, res) => {
    const {
      id: sessionId,
      job,
      details,
      checks,
      version,
      completedAt,
      createdAt,
      updatedAt,
      demoKey,
    } = await findSession(req, res);
    const [repairs, media, analyses, clips] = await Promise.all([
      database.garageAssistantRepair.findMany({
        where: { sessionId },
        orderBy: { createdAt: "desc" },
      }),
      database.garageAssistantMedia.findMany({
        where: { sessionId },
        select: mediaFields,
        orderBy: { createdAt: "asc" },
      }),
      database.garageAssistantAnalysis.findMany({
        where: { sessionId },
        orderBy: { requestedAt: "desc" },
        take: 160,
      }),
      database.garageEvidence.findMany({
        where: { jobId: job.id, mimeType: "video/mp4" },
        select: { id: true, name: true, createdAt: true },
      }),
    ]);
    const { intakeDemo, ...vehicleDetails } = schema.storedDetailsSchema.parse(details);
    send(req, res, {
      id: sessionId,
      job: {
        id: job.id,
        vehicle: job.vehicle,
        registration: job.registration,
        concern: job.concern,
        service: job.service,
        status: job.status,
      },
      details: vehicleDetails,
      intakeDemo: intakeDemo ?? null,
      checks,
      version,
      completedAt,
      createdAt,
      updatedAt,
      demoKey,
      repairs,
      media,
      analyses: analyses.map(viewAnalysis),
      clips,
    });
  });

  router.patch("/sessions/:sessionId", async (req, res) => {
    const session = await findSession(req, res);
    const input = schema.sessionUpdateSchema.parse(req.body);
    const { intakeDemo } = schema.storedDetailsSchema.parse(session.details);
    if (input.details && session.completedAt && input.completed !== false)
      return completed();
    await database.$transaction(async (tx) => {
      const updated = await tx.garageAssistantSession.updateMany({
        where: { id: session.id, version: input.version, ...sessionScope(res) },
        data: {
          ...(input.details && {
            details: { ...input.details, ...(intakeDemo && { intakeDemo }) },
          }),
          ...(input.completed !== undefined && {
            completedAt: input.completed ? (session.completedAt ?? new Date()) : null,
          }),
          version: { increment: 1 },
        },
      });
      if (!updated.count)
        failure(
          "The inspection changed. Reload it before saving.",
          "ASSISTANT_STALE",
          409,
        );
      if (input.completed !== undefined)
        await audit(
          tx,
          req,
          res,
          session.id,
          input.completed ? "ASSISTANT_COMPLETED" : "ASSISTANT_REOPENED",
        );
    });
    send(req, res, { updated: true });
  });

  router.put("/sessions/:sessionId/checks", async (req, res) => {
    const sessionId = id.parse(req.params.sessionId);
    const { version, ...check } = schema.updateCheckSchema.parse(req.body);
    await database.$transaction(async (tx) => {
      const session = await lockSession(tx, sessionId, res);
      if (session.completedAt) return completed();
      if (session.version !== version)
        failure(
          "The checklist changed. Reload it before saving.",
          "ASSISTANT_STALE",
          409,
        );
      const next = schema.checksSchema
        .parse(session.checks)
        .filter((item) => item.id !== check.id);
      if (next.length >= 100)
        failure(
          "This inspection has reached its checklist limit",
          "ASSISTANT_LIMIT",
          409,
        );
      next.push({ ...check, updatedAt: new Date().toISOString() });
      await tx.garageAssistantSession.update({
        where: { id: session.id },
        data: { checks: next, version: { increment: 1 } },
      });
      await audit(tx, req, res, sessionId, "ASSISTANT_CHECK_UPDATED", {
        checkId: check.id,
        status: check.status,
      });
    });
    send(req, res, { updated: true });
  });

  router.post("/sessions/:sessionId/repairs", async (req, res) => {
    const sessionId = id.parse(req.params.sessionId);
    const input = schema.repairSchema.parse(req.body);
    const item = await database.$transaction(async (tx) => {
      if ((await lockSession(tx, sessionId, res)).completedAt) return completed();
      if ((await tx.garageAssistantRepair.count({ where: { sessionId } })) >= maxRepairs)
        failure("This inspection has reached its repair limit", "ASSISTANT_LIMIT", 409);
      const repair = await tx.garageAssistantRepair.create({
        data: { ...input, sessionId },
      });
      await tx.garageAssistantSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
      });
      await audit(tx, req, res, sessionId, "ASSISTANT_REPAIR_RECORDED", {
        repairId: repair.id,
      });
      return repair;
    });
    send(req, res, item, 201);
  });

  router.post("/sessions/:sessionId/parts-change-demos/:scenario", async (req, res) => {
    const sessionId = id.parse(req.params.sessionId);
    const key = z
      .enum(["AIR_FILTER", "WIPER_BLADE", "BATTERY_CLAMP"])
      .parse(req.params.scenario);
    const preset = partsChangeDemos[key];
    const writtenFiles: string[] = [];
    try {
      const result = await database.$transaction(async (tx) => {
        if ((await lockSession(tx, sessionId, res)).completedAt) return completed();
        const existing = await tx.garageAssistantRepair.findUnique({
          where: { sessionId_partsChangeDemo: { sessionId, partsChangeDemo: key } },
        });
        if (existing) return { repair: existing, created: false };
        const [repairCount, mediaCount] = await Promise.all([
          tx.garageAssistantRepair.count({ where: { sessionId } }),
          tx.garageAssistantMedia.count({ where: { sessionId } }),
        ]);
        if (repairCount >= maxRepairs || mediaCount + 2 > maxMedia)
          failure(
            "This inspection has reached its evidence limit",
            "ASSISTANT_LIMIT",
            409,
          );

        const photos = [
          { stage: "BEFORE", filename: `${preset.file}-comparison.jpg` },
          { stage: "AFTER", filename: `${preset.file}-installed.jpg` },
        ] as const;
        await mkdir(files, { recursive: true, mode: 0o700 });
        const media = [];
        for (const { stage, filename } of photos) {
          const photo = validateRequestImage(
            await readFile(resolve(demoFiles, "parts-change", filename)),
            `demo-${filename}`,
          );
          const id = randomUUID();
          const target = resolve(files, id);
          await writeFile(target, photo.data, { flag: "wx", mode: 0o600 });
          writtenFiles.push(target);
          media.push({
            id,
            sessionId,
            stage,
            name: photo.fileName,
            mimeType: photo.mimeType,
            size: photo.byteSize,
            digest: photo.contentSha256,
          });
        }
        const repair = await tx.garageAssistantRepair.create({
          data: {
            sessionId,
            part: preset.part,
            reason: preset.reason,
            notes: "",
            partsChange: true,
            partsChangeDemo: key,
            media: { create: media },
          },
        });
        await tx.garageAssistantSession.update({
          where: { id: sessionId },
          data: { updatedAt: new Date() },
        });
        await audit(tx, req, res, sessionId, "ASSISTANT_PARTS_CHANGE_DEMO_LOADED", {
          repairId: repair.id,
          scenario: key,
        });
        return { repair, created: true };
      });
      send(req, res, result.repair, result.created ? 201 : 200);
    } catch (error) {
      await Promise.all(writtenFiles.map((path) => unlink(path).catch(() => undefined)));
      throw error;
    }
  });

  router.post("/sessions/:sessionId/repairs/:repairId/confirm", async (req, res) => {
    const sessionId = id.parse(req.params.sessionId);
    const repairId = id.parse(req.params.repairId);
    const { notes } = z
      .object({ notes: z.string().trim().max(2000).optional() })
      .strict()
      .parse(req.body);
    await database.$transaction(async (tx) => {
      if ((await lockSession(tx, sessionId, res)).completedAt) return completed();
      const repair =
        (await tx.garageAssistantRepair.findFirst({
          where: { id: repairId, sessionId },
          include: { media: { select: { stage: true } } },
        })) ?? notFound();
      if (repair.confirmedAt) return;
      if (!repair.partsChange && !notes)
        failure("Add confirmation notes", "ASSISTANT_NOTES_REQUIRED", 400);
      if (
        !repair.media.some(({ stage }) => stage === "BEFORE") ||
        !repair.media.some(({ stage }) => stage === "AFTER")
      ) {
        failure(
          repair.partsChange
            ? "Add the old and new parts photo and the installed part photo."
            : "Add before and after photos before recording mechanic confirmation.",
          "ASSISTANT_EVIDENCE_REQUIRED",
          409,
        );
      }
      await tx.garageAssistantRepair.update({
        where: { id: repairId },
        data: {
          confirmedAt: new Date(),
          confirmedBy: actor(res).userId,
          notes: notes ?? repair.notes,
        },
      });
      await tx.garageAssistantSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
      });
      await audit(tx, req, res, sessionId, "ASSISTANT_REPAIR_CONFIRMED", { repairId });
    });
    send(req, res, { confirmed: true });
  });

  router.post(
    "/sessions/:sessionId/media",
    express.raw({
      type: ["image/jpeg", "image/png", "video/mp4", "video/webm"],
      limit: "30mb",
    }),
    async (req, res) => {
      const session = await findSession(req, res);
      if (session.completedAt) return completed();
      const { stage, repairId, sourceId, frameSeconds, capturedAt } =
        schema.mediaQuery.parse(req.query);
      if (!Buffer.isBuffer(req.body))
        failure("Choose a JPEG, PNG, MP4 or WebM file", "ASSISTANT_MEDIA_FORMAT", 400);
      const video = stage === "VIDEO";
      const data = req.body;
      let name: string | undefined;
      try {
        name = decodeURIComponent(req.header("x-evidence-name") ?? "");
      } catch {
        failure("Invalid upload filename", "ASSISTANT_MEDIA_FORMAT", 400);
      }
      const mediaId = randomUUID();
      let mimeType = "";
      let digest: string;
      if (video) {
        const webm =
          req.is("video/webm") &&
          data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
        const mp4 =
          req.is("video/mp4") &&
          data.length >= 12 &&
          data.toString("ascii", 4, 8) === "ftyp";
        if (!webm && !mp4)
          failure("Choose a valid MP4 or WebM clip", "ASSISTANT_MEDIA_FORMAT", 400);
        name = webm ? "Inspection clip.webm" : "Inspection clip.mp4";
        mimeType = webm ? "video/webm" : "video/mp4";
        digest = createHash("sha256").update(data).digest("hex");
      } else {
        const image = validateRequestImage(data, name || "Inspection photo");
        if (!req.is(image.mimeType))
          failure(
            "Photo content does not match the selected format",
            "ASSISTANT_MEDIA_FORMAT",
            400,
          );
        ({ mimeType, fileName: name, contentSha256: digest } = image);
      }
      const target = resolve(files, mediaId);
      await mkdir(files, { recursive: true, mode: 0o700 });
      await writeFile(target, data, { flag: "wx", mode: 0o600 });
      try {
        let replacedId: string | undefined;
        const media = await database.$transaction(async (tx) => {
          if ((await lockSession(tx, session.id, res)).completedAt) return completed();
          let stageLimit = video ? 3 : 24;
          if (repairId) {
            const repair =
              (await tx.garageAssistantRepair.findFirst({
                where: { id: repairId, sessionId: session.id },
              })) ?? notFound();
            if (repair.partsChangeDemo)
              failure(
                "Use Add part to save workshop photos",
                "ASSISTANT_DEMO_PHOTOS_LOCKED",
                409,
              );
            stageLimit = repair.partsChange ? 1 : 2;
            if (repair.partsChange && stage === "REPLACEMENT")
              failure(
                "Use the side-by-side or installed photo slot",
                "ASSISTANT_MEDIA_FORMAT",
                400,
              );
            if (repair.confirmedAt)
              failure(
                "Evidence is locked after mechanic confirmation",
                "ASSISTANT_REPAIR_CONFIRMED",
                409,
              );
          }
          if (
            sourceId &&
            !(await tx.garageAssistantMedia.findFirst({
              where: { id: sourceId, sessionId: session.id, stage: "VIDEO" },
            })) &&
            !(await tx.garageEvidence.findFirst({
              where: { id: sourceId, jobId: session.jobId, mimeType: "video/mp4" },
            }))
          )
            return notFound();
          const where = { sessionId: session.id, stage, repairId: repairId ?? null };
          const previous = await tx.garageAssistantMedia.findFirst({
            where: {
              ...where,
              digest,
              sourceId: sourceId ?? null,
              frameSeconds: frameSeconds ?? null,
            },
            select: mediaFields,
          });
          if (previous) return previous;
          const [allCount, sectionCount] = await Promise.all([
            tx.garageAssistantMedia.count({ where: { sessionId: session.id } }),
            tx.garageAssistantMedia.count({ where }),
          ]);
          if (stageLimit === 1 && sectionCount) {
            const previousPhoto = await tx.garageAssistantMedia.findFirstOrThrow({
              where,
              select: { id: true },
            });
            await tx.garageAssistantMedia.delete({ where: { id: previousPhoto.id } });
            replacedId = previousPhoto.id;
          } else if (allCount >= maxMedia || sectionCount >= stageLimit)
            failure(
              "This section has reached its evidence limit",
              "ASSISTANT_LIMIT",
              409,
            );
          const stored = await tx.garageAssistantMedia.create({
            data: {
              ...where,
              id: mediaId,
              name,
              digest,
              mimeType,
              size: data.length,
              sourceId,
              frameSeconds,
              capturedAt,
            },
            select: mediaFields,
          });
          await tx.garageAssistantSession.update({
            where: { id: session.id },
            data: { updatedAt: new Date() },
          });
          return stored;
        });
        if (media.id !== mediaId) await unlink(target).catch(() => undefined);
        if (replacedId) await unlink(resolve(files, replacedId)).catch(() => undefined);
        send(req, res, media, media.id === mediaId ? 201 : 200);
      } catch (error) {
        await unlink(target).catch(() => undefined);
        throw error;
      }
    },
  );

  router.get("/sessions/:sessionId/media/:mediaId", async (req, res, next) => {
    const session = await findSession(req, res);
    const media =
      (await database.garageAssistantMedia.findFirst({
        where: { id: id.parse(req.params.mediaId), sessionId: session.id },
        select: mediaFields,
      })) ?? notFound();
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(media.mimeType).sendFile(media.id, { root: files }, (error) => {
      if (error)
        next(
          !res.headersSent && "status" in error && error.status === 404
            ? new AppError("Evidence file was not found", {
                code: "ASSISTANT_MEDIA_MISSING",
                statusCode: 404,
              })
            : error,
        );
    });
  });

  router.post("/sessions/:sessionId/analyses", async (req, res) => {
    const input = schema.analyzeSchema.parse(req.body);
    const authorized = await findSession(req, res);
    provider.requireAvailable();
    const { kind } = input;
    const claim = await database.$transaction(async (tx) => {
      // Share the limiter across backend instances and serialize claims for each session.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(540842119)`;
      const session = await lockSession(tx, authorized.id, res);
      if (session.completedAt) return completed();
      const { intakeDemo, ...details } = schema.storedDetailsSchema.parse(
        session.details,
      );
      const repair =
        input.kind === "REPAIR"
          ? ((await tx.garageAssistantRepair.findFirst({
              where: { id: input.repairId, sessionId: session.id },
            })) ?? notFound())
          : null;
      if (repair?.partsChange)
        failure(
          "Parts change photos are saved as workshop evidence",
          "ASSISTANT_MANUAL_EVIDENCE",
          409,
        );
      const media =
        input.kind === "PARTS"
          ? [
              (await tx.garageAssistantMedia.findFirst({
                where: { id: input.mediaId, sessionId: session.id, stage: "PART" },
              })) ?? notFound(),
            ]
          : repair
            ? await tx.garageAssistantMedia.findMany({
                where: { repairId: repair.id },
                orderBy: { createdAt: "asc" },
              })
            : [];
      if (repair && !media.length)
        failure(
          "Add at least one repair photo before requesting a comparison",
          "ASSISTANT_EVIDENCE_REQUIRED",
          400,
        );
      const previousParts =
        kind === "DIAGNOSTIC" && !intakeDemo
          ? await tx.garageAssistantAnalysis.findMany({
              where: {
                sessionId: session.id,
                kind: "PARTS",
                status: "COMPLETED",
                mock: provider.mode === "MOCK",
              },
              select: { result: true },
              orderBy: { requestedAt: "desc" },
              take: 8,
            })
          : [];
      const checks = schema.checksSchema
        .parse(session.checks)
        .map(({ title, note, status }) => ({ title, note, status }));
      const previousRepairs =
        kind === "DIAGNOSTIC" && !intakeDemo
          ? await tx.garageAssistantRepair.findMany({
              where: { sessionId: session.id, partsChange: false },
              select: { part: true, reason: true, notes: true, confirmedAt: true },
              orderBy: { createdAt: "desc" },
              take: 10,
            })
          : [];
      const references = relevantReferences(
        JSON.stringify({
          details,
          ...(!intakeDemo && { concern: authorized.job.concern }),
        }),
      );
      const exteriorInspection =
        kind === "DIAGNOSTIC" && !intakeDemo
          ? parseAiInspection(authorized.job.aiInspection).summary
          : undefined;
      const context =
        kind === "PARTS"
          ? details
          : repair
            ? { part: repair.part, reason: repair.reason, notes: repair.notes }
            : intakeDemo
              ? { ...details, scenario: "Fictional workshop demo", references }
              : {
                  ...details,
                  jobVehicle: authorized.job.vehicle,
                  jobConcern: authorized.job.concern,
                  legacyReport: authorized.job.report,
                  exteriorInspection,
                  checks,
                  imageFindings: previousParts.map(({ result }) => result),
                  recentRepairs: previousRepairs,
                  references,
                };
      const digest = fingerprint({
        version: 1,
        model: provider.model,
        kind,
        context,
        repairId: repair?.id,
        media: media.map((item) => item.id),
      });
      const unique = { sessionId: session.id, digest };
      const existing = await tx.garageAssistantAnalysis.findUnique({
        where: { sessionId_digest: unique },
      });
      const now = new Date();
      if (
        existing?.status === "COMPLETED" ||
        (existing?.status === "PROCESSING" &&
          now.getTime() - existing.requestedAt.getTime() < workingWindow)
      )
        return { row: existing };
      const since = new Date(now.getTime() - 60_000);
      const [total, own] = await Promise.all([
        tx.garageAssistantAnalysis.count({
          where: { requestedAt: { gte: since }, mock: provider.mode === "MOCK" },
        }),
        tx.garageAssistantAnalysis.count({
          where: { actorId: actor(res).userId, requestedAt: { gte: since } },
        }),
      ]);
      if (
        (existing && existing.requestedAt > since && existing.status === "FAILED") ||
        total >= 12 ||
        own >= 6
      ) {
        res.setHeader("Retry-After", "60");
        failure(
          "Analysis limit reached. Retry in about a minute.",
          "ASSISTANT_RATE_LIMIT",
          429,
        );
      }
      const row = await tx.garageAssistantAnalysis.upsert({
        where: { sessionId_digest: unique },
        update: {
          status: "PROCESSING",
          errorCode: null,
          requestedAt: now,
          completedAt: null,
          attempt: { increment: 1 },
          actorId: actor(res).userId,
        },
        create: {
          ...unique,
          kind,
          model: provider.model,
          actorId: actor(res).userId,
          repairId: repair?.id,
          status: "PROCESSING",
          mock: provider.mode === "MOCK",
          mediaIds: media.map((item) => item.id),
        },
      });
      return { row, media, details, context };
    });
    if (!claim.media || !claim.details) {
      send(
        req,
        res,
        viewAnalysis(claim.row),
        claim.row.status === "PROCESSING" ? 202 : 200,
      );
      return;
    }
    const { row, details, context } = claim;
    try {
      const images: AnalysisImage[] = await Promise.all(
        claim.media.map(async (item) => ({
          id: item.id,
          label: item.stage,
          data: await readFile(resolve(files, item.id)).catch(() =>
            failure("An evidence file is missing", "ASSISTANT_MEDIA_MISSING", 404),
          ),
        })),
      );
      let result;
      if (kind === "PARTS") result = await provider.inspectPart(details, images[0]!);
      else if (kind === "REPAIR") {
        const comparison = schema.repairResultSchema.parse(
          await provider.compareRepair(details, context, images),
        );
        const missing = (["BEFORE", "REPLACEMENT", "AFTER"] as const).filter(
          (stage) => !images.some((image) => image.label === stage),
        );
        result = missing.length
          ? {
              ...comparison,
              assessment: "EVIDENCE_INCOMPLETE",
              missingEvidence: [
                ...missing.map((stage) => `Missing ${stage.toLowerCase()} photo`),
                ...comparison.missingEvidence,
              ],
            }
          : comparison;
      } else result = await provider.reviewDiagnostics(details, context);
      const saved = await database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "garage_assistant_sessions" WHERE id = ${row.sessionId}::uuid FOR UPDATE`;
        const updated = await tx.garageAssistantAnalysis.updateMany({
          where: { id: row.id, attempt: row.attempt, status: "PROCESSING" },
          data: { status: "COMPLETED", completedAt: new Date(), result },
        });
        if (updated.count) {
          await tx.garageAssistantSession.update({
            where: { id: row.sessionId },
            data: { updatedAt: new Date() },
          });
          await audit(tx, req, res, row.sessionId, "ASSISTANT_ANALYSIS_SAVED", {
            id: row.id,
            kind,
            model: row.model,
            mock: row.mock,
          });
        }
        return tx.garageAssistantAnalysis.findUniqueOrThrow({ where: { id: row.id } });
      });
      send(req, res, viewAnalysis(saved));
    } catch (error) {
      await database.garageAssistantAnalysis.updateMany({
        where: { id: row.id, attempt: row.attempt, status: "PROCESSING" },
        data: {
          status: "FAILED",
          errorCode: isAppError(error) ? error.code : "ASSISTANT_FAILED",
          completedAt: new Date(),
        },
      });
      if (isAppError(error) && error.statusCode === 429)
        res.setHeader("Retry-After", "60");
      throw error;
    }
  });
  return router;
}
