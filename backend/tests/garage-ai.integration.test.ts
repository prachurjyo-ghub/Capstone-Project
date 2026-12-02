import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AccountStatus, UserRole } from "@prisma/client";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createLogger } from "../src/config/logger.js";
import { prisma } from "../src/config/prisma.js";
import { hashPassword } from "../src/modules/auth/password.js";

const suffix = randomUUID().slice(0, 8);
const address = (name: string) => `ai-${name}-${suffix}@garage.test`;
const username = (name: string) => `ai-${name}-${suffix}`;
const password = "AcceptancePassword123";
const storage = mkdtempSync(join(tmpdir(), "garage-ai-test-"));
const env = { ...loadEnv(), AI_INSPECTION_ENABLED: true, AI_SERVICE_URL: "http://127.0.0.1:8001",
  REQUEST_ATTACHMENT_DIR: join(storage, "attachments") };
const app = createApp(env, createLogger());
const api = (path: string) => env.API_PREFIX + path;
const post = (path: string, token: string) => request(app).post(api(path)).set("Authorization", `Bearer ${token}`);
let garageId = "";

afterAll(async () => {
  if (garageId) {
    await prisma.garageShare.deleteMany({ where: { job: { garageId } } });
    await prisma.garageEvidence.deleteMany({ where: { job: { garageId } } });
    await prisma.garageJob.deleteMany({ where: { garageId } });
    await prisma.garageMembership.deleteMany({ where: { garageId } });
    await prisma.garage.delete({ where: { id: garageId } });
  }
  const users = { email: { endsWith: `-${suffix}@garage.test` } };
  await prisma.auditLog.deleteMany({ where: { actorUser: users } });
  await prisma.customerProfile.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  await rm(storage, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("real garage AI inference", () => {
  it("persists model detections, confines them to the assigned mechanic, and records review", async () => {
    await prisma.user.create({ data: { email: address("admin"), fullName: "AI Admin",
      passwordHash: await hashPassword(password), role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE } });
    const admin = (await request(app).post(api("/auth/login")).send({ email: address("admin"), password }).expect(200)).body.data.accessToken as string;
    const customer = (await request(app).post(api("/auth/register")).send({ email: address("customer"), password, fullName: "AI Customer" }).expect(201)).body.data.accessToken as string;
    const created = await post("/admin/garages", admin).send({ garageName: "AI Test Garage", name: "Garage Owner",
      username: username("owner"), email: address("owner"), contactPhone: "+8801700000011", months: 3, amount: 0 }).expect(201);
    garageId = created.body.data.garageId;
    const ownerLogin = await request(app).post(api("/garage/auth/login")).set("x-auth-client", "garage")
      .send({ username: username("owner"), password: created.body.data.temporaryPassword, role: "OWNER" }).expect(200);
    const owner = ownerLogin.body.data.accessToken as string;
    await post("/auth/change-password", owner).send({ currentPassword: created.body.data.temporaryPassword, newPassword: password }).expect(200);
    const mechanicCreated = await post("/garage/mechanics", owner).send({ email: address("mechanic"),
      username: username("mechanic"), name: "AI Mechanic" }).expect(201);
    const mechanicId = mechanicCreated.body.data.member.id as string;
    const mechanicLogin = await request(app).post(api("/garage/auth/login")).set("x-auth-client", "garage")
      .send({ username: username("mechanic"), password: mechanicCreated.body.data.temporaryPassword, role: "MECHANIC" }).expect(200);
    const mechanic = mechanicLogin.body.data.accessToken as string;
    await post("/auth/change-password", mechanic).send({ currentPassword: mechanicCreated.body.data.temporaryPassword, newPassword: password }).expect(200);
    const job = await post("/garage/jobs", owner).send({ customer: address("customer"), vehicle: "Demo vehicle",
      registration: "DEMO", service: "Body repair", concern: "Inspect visible damage", consent: true }).expect(201);
    const path = `/garage/jobs/${job.body.data.id}`;
    await post(path + "/action", owner).send({ action: "assign", mechanicId }).expect(200);
    const photo = readFileSync(resolve(process.cwd(), "../aiservice/demo-assets/damaged-vehicle.jpg"));
    const uploaded = await post(path + "/evidence", mechanic).set("Content-Type", "image/jpeg").send(photo).expect(201);
    const inspectPath = path + `/ai-inspections/${uploaded.body.data.id}`;
    await post(inspectPath, customer).send({ angle: "front" }).expect(403);
    const scanned = await post(inspectPath, mechanic).send({ model: "damage", angle: "front", threshold: 0.30 }).expect(200);
    const ai = scanned.body.data;
    expect(ai.images).toHaveLength(1);
    expect(ai.images[0].result.durationMs).toBeGreaterThan(0);
    expect(ai.images[0].findings.length).toBeGreaterThan(0);
    expect(ai.images[0].findings[0].confidence).toBeGreaterThanOrEqual(0.30);
    expect(ai.images[0].findings[0].polygon.length).toBeGreaterThan(2);
    const first = ai.images[0].findings[0].id as string;
    const parts = await post(inspectPath, mechanic).send({ model: "parts", angle: "front", threshold: 0.30 }).expect(200);
    expect(parts.body.data.images.find((image: { result: { model: string } }) => image.result.model === "parts")?.findings.length).toBeGreaterThan(0);
    const tyreImage = readFileSync(resolve(process.cwd(), "../aiservice/demo-assets/tyre-closeup.jpg"));
    const tyreFile = await post(path + "/evidence", mechanic).set("Content-Type", "image/jpeg").send(tyreImage).expect(201);
    const tyreScan = await post(path + `/ai-inspections/${tyreFile.body.data.id}`, mechanic)
      .send({ model: "tyres", angle: "front-left-tyre", threshold: 0.30 }).expect(200);
    expect(tyreScan.body.data.images.find((image: { result: { model: string } }) => image.result.model === "tyres")?.result.durationMs).toBeGreaterThan(0);
    await post(path + "/ai-findings/review", customer).send({ findingId: first, action: "confirm" }).expect(403);
    const reviewed = await post(path + "/ai-findings/review", mechanic).send({ findingId: first, action: "confirm" }).expect(200);
    expect(reviewed.body.data.images[0].findings[0].reviewStatus).toBe("CONFIRMED");
    const workspace = await request(app).get(api("/garage/workspace")).set("Authorization", `Bearer ${mechanic}`).expect(200);
    expect(workspace.body.data.jobs[0].aiInspection.images[0].findings[0].reviewStatus).toBe("CONFIRMED");
    expect(workspace.body.data.jobs[0].report.summary).toContain("AI inspection identified");
    const pending = workspace.body.data.jobs[0].aiInspection.images
      .filter((image: { result: { model: string } }) => image.result.model !== "parts")
      .flatMap((image: { findings: Array<{ id: string; reviewStatus: string }> }) => image.findings)
      .filter((finding: { reviewStatus: string }) => finding.reviewStatus === "PENDING");
    await post(path + "/action", mechanic).send({ action: "submit", report: {
      summary: workspace.body.data.jobs[0].report.summary, findings: workspace.body.data.jobs[0].report.findings,
    } }).expect(200);
    await post(path + "/action", owner).send({ action: "share" }).expect(409);
    await post(path + "/action", owner).send({ action: "return" }).expect(200);
    for (const finding of pending) {
      await post(path + "/ai-findings/review", mechanic).send({ findingId: finding.id, action: "reject" }).expect(200);
    }
    const reviewedWorkspace = await request(app).get(api("/garage/workspace")).set("Authorization", `Bearer ${mechanic}`).expect(200);
    await post(path + "/action", mechanic).send({ action: "submit", report: {
      summary: reviewedWorkspace.body.data.jobs[0].report.summary, findings: reviewedWorkspace.body.data.jobs[0].report.findings,
    } }).expect(200);
    await post(path + "/action", owner).send({ action: "share" }).expect(200);
    const customerReports = await request(app).get(api("/customers/me/garage-reports"))
      .set("Authorization", `Bearer ${customer}`).expect(200);
    expect(customerReports.body.data[0].report.aiFindings).toHaveLength(1);
    expect(customerReports.body.data[0].report.aiFindings[0].reviewStatus).toBe("CONFIRMED");
  }, 60_000);
});
