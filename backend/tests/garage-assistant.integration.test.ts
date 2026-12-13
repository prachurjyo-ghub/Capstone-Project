import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createLogger } from "../src/config/logger.js";
import { prisma } from "../src/config/prisma.js";
import { hashPassword } from "../src/modules/auth/password.js";
import { GeminiAssistant } from "../src/modules/garages/assistant/gemini.service.js";

const suffix = randomUUID().slice(0, 8);
const email = (name: string) => `${name}-${suffix}@assistant.test`;
const photo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgk8AAAAASUVORK5CYII=",
  "base64",
);
const storage = mkdtempSync(join(tmpdir(), "garage-assistant-test-"));
const env = {
  ...loadEnv(),
  REQUEST_ATTACHMENT_DIR: join(storage, "uploads"),
  GEMINI_API_KEY: undefined,
  AI_ENABLED: true,
};
const log = createLogger();
const unavailable = createApp({ ...env, NODE_ENV: "test", AI_DEV_MOCK: true }, log);
const demo = createApp({ ...env, NODE_ENV: "development", AI_DEV_MOCK: true }, log);
const path = (value: string) => env.API_PREFIX + "/garage/assistant" + value;
const client = (application = demo) => request(application);
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
let adminToken: string;
let ownerToken: string;
let mechanicToken: string;
let anotherMechanicToken: string;
let outsideToken: string;
const garageIds: string[] = [];

async function login(name: string, role: "OWNER" | "MECHANIC") {
  const response = await client()
    .post(env.API_PREFIX + "/garage/auth/login")
    .send({ username: email(name), password: "123456", role })
    .expect(200);
  return response.body.data.accessToken as string;
}

async function garage(name: string) {
  const created = await client()
    .post(env.API_PREFIX + "/admin/garages")
    .set(auth(adminToken))
    .send({
      garageName: `Assistant test ${name}`,
      name: "Test owner",
      email: email(name),
      password: "123456",
      contactPhone: "+8801700000011",
      months: 1,
    })
    .expect(201);
  garageIds.push(created.body.data.garageId);
  return login(name, "OWNER");
}

async function mechanic(name: string, owner: string) {
  await client()
    .post(env.API_PREFIX + "/garage/mechanics")
    .set(auth(owner))
    .send({
      name: "Test mechanic",
      username: `${name}-${suffix}`,
      email: email(name),
      password: "123456",
    })
    .expect(201);
  return login(name, "MECHANIC");
}

beforeAll(async () => {
  const password = "AssistantAcceptance123";
  await prisma.user.create({
    data: {
      email: email("admin"),
      fullName: "Admin",
      role: "ADMIN",
      accountStatus: "ACTIVE",
      passwordHash: await hashPassword(password),
    },
  });
  const admin = await client()
    .post(env.API_PREFIX + "/auth/login")
    .send({ email: email("admin"), password })
    .expect(200);
  adminToken = admin.body.data.accessToken;
  ownerToken = await garage("owner");
  mechanicToken = await mechanic("mechanic", ownerToken);
  anotherMechanicToken = await mechanic("another-mechanic", ownerToken);
  outsideToken = await mechanic("outside-mechanic", await garage("other-owner"));
});

afterAll(async () => {
  const jobs = { garageId: { in: garageIds } };
  const users = { email: { endsWith: `-${suffix}@assistant.test` } };
  await prisma.auditLog.deleteMany({ where: { actorUser: users } });
  await prisma.garageJob.deleteMany({ where: jobs });
  await prisma.garageMembership.deleteMany({ where: jobs });
  await prisma.garage.deleteMany({ where: { id: { in: garageIds } } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
  await rm(storage, { force: true, recursive: true });
});

describe("Garage Mechanic Assistant", () => {
  it("persists manual work without Gemini and scopes the session and its files to the assigned mechanic", async () => {
    await client(unavailable).get(path("/overview")).expect(401);
    await client(unavailable).get(path("/overview")).set(auth(ownerToken)).expect(403);
    await client(unavailable)
      .get(path("/overview"))
      .set(auth(mechanicToken))
      .expect(200)
      .expect(({ body }) => expect(body.data.mode).toBe("UNCONFIGURED"));
    const created = await client(unavailable)
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send({
        mode: "walk-in",
        service: "Diagnostics",
        details: { make: "Toyota", model: "Axio", complaint: "Poor fuel economy" },
      })
      .expect(201);
    const { id, jobId } = created.body.data;
    const session = path(`/sessions/${id}`);
    const ownerWorkspace = await client()
      .get(env.API_PREFIX + "/garage/workspace")
      .set(auth(ownerToken))
      .expect(200);
    expect(
      ownerWorkspace.body.data.jobs.find((job: { id: string }) => job.id === jobId)
        .customer,
    ).toBeNull();
    await client().get(session).set(auth(anotherMechanicToken)).expect(404);
    await client().get(session).set(auth(outsideToken)).expect(404);
    const first = await client(unavailable)
      .post(session + "/media?stage=PART")
      .set(auth(mechanicToken))
      .type("image/png")
      .send(photo)
      .expect(201);
    const duplicate = await client(unavailable)
      .post(session + "/media?stage=PART")
      .set(auth(mechanicToken))
      .type("image/png")
      .send(photo)
      .expect(200);
    expect(duplicate.body.data.id).toBe(first.body.data.id);
    const media = `${session}/media/${first.body.data.id}`;
    await client(unavailable)
      .get(media)
      .set(auth(mechanicToken))
      .expect("Cache-Control", /private/)
      .expect("Content-Type", /image\/png/)
      .expect(200);
    await client(unavailable).get(media).set(auth(outsideToken)).expect(404);
    await client(unavailable)
      .post(session + "/media?stage=PART")
      .set(auth(mechanicToken))
      .type("image/jpeg")
      .send(photo)
      .expect(400);
    await client(unavailable)
      .post(session + "/analyses")
      .set(auth(mechanicToken))
      .send({ kind: "PARTS", mediaId: first.body.data.id })
      .expect(503)
      .expect(({ body }) => expect(body.error.code).toBe("ASSISTANT_UNCONFIGURED"));
    const check = {
      id: randomUUID(),
      title: "Record cold tire pressures",
      status: "COMPLETED",
      note: "Pressures match placard.",
      version: 0,
    };
    await client(unavailable)
      .put(session + "/checks")
      .set(auth(mechanicToken))
      .send(check)
      .expect(200);
    await client(unavailable)
      .put(session + "/checks")
      .set(auth(mechanicToken))
      .send(check)
      .expect(409);
    await client(unavailable)
      .patch(session)
      .set(auth(mechanicToken))
      .send({ version: 1, completed: true })
      .expect(200);
    await client(unavailable)
      .get(session)
      .set(auth(mechanicToken))
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.completedAt).toEqual(expect.any(String));
        expect(body.data.checks).toEqual([
          expect.objectContaining({
            title: check.title,
            status: check.status,
            note: check.note,
          }),
        ]);
      });
    await client(unavailable)
      .patch(session)
      .set(auth(mechanicToken))
      .send({ version: 2, completed: false })
      .expect(200);
  });

  it("uses the same session for an existing job and rejects jobs assigned to someone else", async () => {
    const membership = await prisma.garageMembership.findUniqueOrThrow({
      where: { username: `mechanic-${suffix}` },
    });
    const job = await client()
      .post(env.API_PREFIX + "/garage/jobs")
      .set(auth(ownerToken))
      .send({
        vehicle: "Honda Civic",
        registration: "DHAKA-100",
        service: "Brakes",
        concern: "Pedal vibration",
        mechanicId: membership.id,
      })
      .expect(201);
    const input = { mode: "job", jobId: job.body.data.id, details: { year: 2016 } };
    await client()
      .post(path("/sessions"))
      .set(auth(anotherMechanicToken))
      .send(input)
      .expect(404);
    const first = await client()
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send(input)
      .expect(201);
    const second = await client()
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send(input)
      .expect(201);
    expect(first.body.data).toEqual(second.body.data);
    await client()
      .get(path("/sessions/" + first.body.data.id))
      .set(auth(mechanicToken))
      .expect(200)
      .expect(({ body }) =>
        expect(body.data.details).toMatchObject({
          year: 2016,
          complaint: "Pedal vibration",
        }),
      );
  });

  it("starts an assigned job with an always-available demo and sends only sample context for analysis", async () => {
    const live = createApp(
      { ...env, NODE_ENV: "test", GEMINI_API_KEY: "test-stub-key" },
      log,
    );
    const overview = await client(unavailable)
      .get(path("/overview"))
      .set(auth(mechanicToken))
      .expect(200);
    expect(overview.body.data.demos).toEqual([]);
    expect(
      overview.body.data.intakeDemos.map(({ label }: { label: string }) => label),
    ).toEqual(["Demo 1", "Demo 2", "Demo 3"]);
    const membership = await prisma.garageMembership.findUniqueOrThrow({
      where: { username: `mechanic-${suffix}` },
    });
    const vehicle = "Private job vehicle";
    const concern = "Private statement from the customer";
    const job = await client()
      .post(env.API_PREFIX + "/garage/jobs")
      .set(auth(ownerToken))
      .send({
        vehicle,
        registration: "DEMO-ASSIGNMENT-01",
        service: "Diagnostics",
        concern,
        mechanicId: membership.id,
      })
      .expect(201);
    const preset = overview.body.data.intakeDemos[0];
    const started = await client(live)
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send({
        mode: "job",
        jobId: job.body.data.id,
        details: { complaint: concern },
        demo: preset.key,
      })
      .expect(201);
    const session = path(`/sessions/${started.body.data.id}`);
    const loaded = await client(live).get(session).set(auth(mechanicToken)).expect(200);
    expect(loaded.body.data).toMatchObject({
      details: preset.details,
      intakeDemo: preset.key,
      job: { id: job.body.data.id },
    });
    expect(loaded.body.data.details).not.toHaveProperty("intakeDemo");

    const result = {
      summary: "Review the sample fuel economy measurements.",
      causes: [],
      checks: [],
      contradictions: [],
      safetyConcerns: [],
      moreInformationRequired: true,
      informationNeeded: ["Measured fuel economy"],
    };
    const analysis = vi
      .spyOn(GeminiAssistant.prototype, "reviewDiagnostics")
      .mockResolvedValue(result);
    try {
      await client(live)
        .post(session + "/analyses")
        .set(auth(mechanicToken))
        .send({ kind: "DIAGNOSTIC" })
        .expect(200)
        .expect(({ body }) => {
          expect(body.data).toMatchObject({ status: "COMPLETED", mock: false, result });
        });
      expect(analysis).toHaveBeenCalledExactlyOnceWith(
        preset.details,
        expect.objectContaining({
          ...preset.details,
          scenario: "Fictional workshop demo",
        }),
      );
      expect(JSON.stringify(analysis.mock.calls)).not.toContain(concern);
      expect(JSON.stringify(analysis.mock.calls)).not.toContain(vehicle);
    } finally {
      analysis.mockRestore();
    }
  });

  it("saves manual parts-change photos to the internal job report without an AI provider", async () => {
    const membership = await prisma.garageMembership.findUniqueOrThrow({
      where: { username: `mechanic-${suffix}` },
    });
    const job = await client()
      .post(env.API_PREFIX + "/garage/jobs")
      .set(auth(ownerToken))
      .send({
        vehicle: "Toyota Corolla",
        registration: "PARTS-CHANGE-01",
        service: "Routine service",
        concern: "Replace the filter",
        mechanicId: membership.id,
      })
      .expect(201);
    const jobId = job.body.data.id;
    const started = await client(unavailable)
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send({ mode: "job", jobId, details: {} })
      .expect(201);
    const session = path(`/sessions/${started.body.data.id}`);
    const repair = await client(unavailable)
      .post(session + "/repairs")
      .set(auth(mechanicToken))
      .send({
        part: "Engine air filter",
        reason: "Replaced the clogged filter",
        partsChange: true,
      })
      .expect(201);
    const repairId = repair.body.data.id;
    const confirm = () =>
      client(unavailable)
        .post(session + `/repairs/${repairId}/confirm`)
        .set(auth(mechanicToken))
        .send({});
    const upload = (stage: string, bytes: Buffer) =>
      client(unavailable)
        .post(session + `/media?stage=${stage}&repairId=${repairId}`)
        .set(auth(mechanicToken))
        .type("image/png")
        .send(bytes);
    const view = (id: string, token = ownerToken) =>
      client(unavailable)
        .get(env.API_PREFIX + `/garage/jobs/${jobId}/parts-change-photos/${id}`)
        .set(auth(token));
    const report = () =>
      client(unavailable)
        .get(env.API_PREFIX + "/garage/workspace")
        .set(auth(ownerToken))
        .expect(200);

    await confirm().expect(409);
    const original = await upload("BEFORE", photo).expect(201);
    const replacement = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "#334455" },
    })
      .png()
      .toBuffer();
    const before = await upload("BEFORE", replacement).expect(201);
    const after = await upload("AFTER", photo).expect(201);
    await view(before.body.data.id).expect(404);
    expect(
      (await report()).body.data.jobs.find((row: { id: string }) => row.id === jobId)
        .partsChanges,
    ).toEqual([]);

    await client()
      .post(session + "/analyses")
      .set(auth(mechanicToken))
      .send({ kind: "REPAIR", repairId })
      .expect(409)
      .expect(({ body }) => expect(body.error.code).toBe("ASSISTANT_MANUAL_EVIDENCE"));
    await confirm().expect(200);
    await confirm().expect(200);
    const shared = (await report()).body.data.jobs.find(
      (row: { id: string }) => row.id === jobId,
    );
    expect(shared.partsChanges).toEqual([
      expect.objectContaining({
        part: "Engine air filter",
        reason: "Replaced the clogged filter",
        media: expect.arrayContaining([
          expect.objectContaining({ id: before.body.data.id, stage: "BEFORE" }),
          expect.objectContaining({ id: after.body.data.id, stage: "AFTER" }),
        ]),
      }),
    ]);
    await view(before.body.data.id)
      .expect("Cache-Control", /private, no-store/)
      .expect("Content-Type", /image\/png/)
      .expect(200);
    await view(after.body.data.id, mechanicToken).expect(200);
    await view(after.body.data.id, anotherMechanicToken).expect(404);
    await view(after.body.data.id, outsideToken).expect(404);
    await view(original.body.data.id).expect(404);
    await upload("AFTER", replacement).expect(409);
  });

  it("loads three labeled parts-change demos on a newly assigned job without Gemini", async () => {
    const app = client(unavailable);
    const membership = await prisma.garageMembership.findUniqueOrThrow({
      where: { username: `mechanic-${suffix}` },
    });
    const {
      body: { data: job },
    } = await app
      .post(env.API_PREFIX + "/garage/jobs")
      .set(auth(ownerToken))
      .send({
        vehicle: "Toyota Corolla",
        registration: "DEMO-PARTS-01",
        service: "Routine service",
        concern: "Parts-change presentation",
        mechanicId: membership.id,
      })
      .expect(201);
    const {
      body: { data: overview },
    } = await app.get(path("/overview")).set(auth(mechanicToken)).expect(200);
    expect(overview.partsChangeDemos).toEqual([
      { key: "AIR_FILTER", label: "Demo 1", part: "Engine air filter" },
      { key: "WIPER_BLADE", label: "Demo 2", part: "Windshield wiper blade" },
      { key: "BATTERY_CLAMP", label: "Demo 3", part: "Battery terminal clamp" },
    ]);
    const {
      body: { data: started },
    } = await app
      .post(path("/sessions"))
      .set(auth(mechanicToken))
      .send({ mode: "job", jobId: job.id, details: {} })
      .expect(201);
    const session = path(`/sessions/${started.id}`);
    const scenarioPath = (key: string) => session + "/parts-change-demos/" + key;
    await app
      .post(scenarioPath("AIR_FILTER"))
      .set(auth(anotherMechanicToken))
      .expect(404);

    const repairIds: string[] = [];
    for (const { key, part } of overview.partsChangeDemos) {
      const {
        body: { data: repair },
      } = await app.post(scenarioPath(key)).set(auth(mechanicToken)).expect(201);
      expect(repair).toMatchObject({ part, partsChangeDemo: key, confirmedAt: null });
      await app
        .post(scenarioPath(key))
        .set(auth(mechanicToken))
        .expect(200)
        .expect(({ body }) => expect(body.data.id).toBe(repair.id));
      repairIds.push(repair.id);
    }

    const {
      body: { data: inspection },
    } = await app.get(session).set(auth(mechanicToken)).expect(200);
    expect(inspection.media).toHaveLength(6);
    for (const id of repairIds) {
      expect(
        inspection.media.filter(({ repairId }: { repairId: string }) => repairId === id),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ stage: "BEFORE", mimeType: "image/jpeg" }),
          expect.objectContaining({ stage: "AFTER", mimeType: "image/jpeg" }),
        ]),
      );
    }
    const id = repairIds[0]!;
    await app
      .post(session + `/media?stage=BEFORE&repairId=${id}`)
      .set(auth(mechanicToken))
      .type("image/png")
      .send(photo)
      .expect(409);
    await app
      .post(session + `/repairs/${id}/confirm`)
      .set(auth(mechanicToken))
      .send({})
      .expect(200);
    const {
      body: { data: workspace },
    } = await app
      .get(env.API_PREFIX + "/garage/workspace")
      .set(auth(ownerToken))
      .expect(200);
    const ownerJob = workspace.jobs.find((row: { id: string }) => row.id === job.id);
    expect(ownerJob.partsChanges).toEqual([
      expect.objectContaining({ id, partsChangeDemo: "AIR_FILTER" }),
    ]);
    await app
      .get(
        env.API_PREFIX +
          `/garage/jobs/${job.id}/parts-change-photos/${ownerJob.partsChanges[0].media[0].id}`,
      )
      .set(auth(ownerToken))
      .expect("Content-Type", /image\/jpeg/)
      .expect(200);
  });

  it("persists and reuses comparison results, keeps demo isolated, and audits mechanic confirmation", async () => {
    const created = await client()
      .post(path("/demos/INCOMPLETE_REPAIR"))
      .set(auth(mechanicToken))
      .expect(201);
    await client(unavailable)
      .post(path("/demos/INCOMPLETE_REPAIR"))
      .set(auth(mechanicToken))
      .expect(404);
    const session = path(`/sessions/${created.body.data.id}`);
    await client(unavailable).get(session).set(auth(mechanicToken)).expect(404);
    const workspace = await client()
      .get(env.API_PREFIX + "/garage/workspace")
      .set(auth(mechanicToken))
      .expect(200);
    expect(
      workspace.body.data.jobs.some(
        (job: { id: string }) => job.id === created.body.data.jobId,
      ),
    ).toBe(false);
    const first = await client().get(session).set(auth(mechanicToken)).expect(200);
    const repairId = first.body.data.repairs[0].id;
    expect(first.body.data.media).toEqual([
      expect.objectContaining({ stage: "BEFORE", repairId }),
    ]);
    const input = { kind: "REPAIR", repairId };
    const comparison = await client()
      .post(session + "/analyses")
      .set(auth(mechanicToken))
      .send(input)
      .expect(200);
    const cached = await client()
      .post(session + "/analyses")
      .set(auth(mechanicToken))
      .send(input)
      .expect(200);
    expect(cached.body.data).toEqual(comparison.body.data);
    expect(comparison.body.data).toMatchObject({
      mock: true,
      status: "COMPLETED",
      result: { assessment: "EVIDENCE_INCOMPLETE" },
    });
    const confirm = session + `/repairs/${repairId}/confirm`;
    await client()
      .post(confirm)
      .set(auth(mechanicToken))
      .send({ notes: "Observed secure fit." })
      .expect(409);
    await client()
      .post(session + `/media?stage=AFTER&repairId=${repairId}`)
      .set(auth(mechanicToken))
      .type("image/png")
      .send(photo)
      .expect(201);
    await client()
      .post(confirm)
      .set(auth(mechanicToken))
      .send({ notes: "Observed secure fit." })
      .expect(200);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: created.body.data.id, action: "ASSISTANT_REPAIR_CONFIRMED" },
    });
    expect(audit?.metadata).toMatchObject({ repairId });
    await client()
      .get(session)
      .set(auth(mechanicToken))
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.repairs[0].confirmedAt).toEqual(expect.any(String));
        expect(body.data.analyses).toHaveLength(1);
      });
  });

  it("rate-limits uncached requests per mechanic and keeps cached reads available", async () => {
    const fixture = await client()
      .post(path("/demos/FUEL_ECONOMY"))
      .set(auth(anotherMechanicToken))
      .expect(201);
    const session = path(`/sessions/${fixture.body.data.id}`);
    const input = { kind: "DIAGNOSTIC" };
    for (let version = 0; version < 6; version++) {
      await client()
        .patch(session)
        .set(auth(anotherMechanicToken))
        .send({ version, details: { complaint: `Low economy sample ${version}` } })
        .expect(200);
      await client()
        .post(session + "/analyses")
        .set(auth(anotherMechanicToken))
        .send(input)
        .expect(200);
    }
    await client()
      .post(session + "/analyses")
      .set(auth(anotherMechanicToken))
      .send(input)
      .expect(200);
    await client()
      .patch(session)
      .set(auth(anotherMechanicToken))
      .send({ version: 6, details: { complaint: "Changed context" } })
      .expect(200);
    await client()
      .post(session + "/analyses")
      .set(auth(anotherMechanicToken))
      .send(input)
      .expect("Retry-After", "60")
      .expect(429);
  });
});
