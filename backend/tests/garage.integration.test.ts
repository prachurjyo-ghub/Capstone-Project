import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountStatus, UserRole } from "@prisma/client";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createLogger } from "../src/config/logger.js";
import { prisma } from "../src/config/prisma.js";
import { hashPassword } from "../src/modules/auth/password.js";

const fixture = randomUUID().slice(0, 8);
const email = (prefix: string) => `${prefix}-${fixture}@garage.test`;
const username = (prefix: string) => `${prefix}-${fixture}`;
const password = "AcceptancePassword123";
const initialPassword = "091234";
const newPassword = "aB@1";
const storage = mkdtempSync(join(tmpdir(), "garage-test-"));
const env = { ...loadEnv(), REQUEST_ATTACHMENT_DIR: join(storage, ".local", "attachments") };
const app = createApp(env, createLogger());
const api = (path: string) => env.API_PREFIX + path;
const garageIds: string[] = [];
const bearer = (token: string) => `Bearer ${token}`;
const login = (account: string) => request(app).post(api("/auth/login")).send({ email: account, password }).expect(200);
const garageLogin = (name: string, value: string, role: string) => request(app).post(api("/garage/auth/login"))
  .set("x-auth-client", "garage").send({ username: name, password: value, role });
const get = (path: string, token: string) => request(app).get(api(path)).set("Authorization", bearer(token));
const post = (path: string, token: string) => request(app).post(api(path)).set("Authorization", bearer(token));
const put = (path: string, token: string) => request(app).put(api(path)).set("Authorization", bearer(token));

async function customer(name: string) {
  const response = await request(app).post(api("/auth/register")).send({ email: email(name), password, fullName: "Garage Customer" }).expect(201);
  return response.body.data.accessToken as string;
}

async function createGarage(admin: string, name: string) {
  const { body } = await post("/admin/garages", admin).send({
    garageName: "Acceptance Garage " + name, name: "Garage Owner", password: initialPassword,
    email: email(name), contactPhone: "+8801700000011", months: 3, amount: 120000,
  }).expect(201);
  garageIds.push(body.data.garageId);
  expect(body.data).not.toHaveProperty("password");
  return body.data as { garageId: string };
}

async function openWorkspace(name: string, value: string, role: string) {
  const result = await garageLogin(email(name), value, role).expect(200);
  expect(result.body.data.account.mustChangePassword).toBe(false);
  const token: string = result.body.data.accessToken;
  await get("/garage/workspace", token).expect(200);
  return token;
}

afterAll(async () => {
  const where = { garageId: { in: garageIds } };
  await prisma.garageShare.deleteMany({ where: { job: where } });
  await prisma.garageEvidence.deleteMany({ where: { job: where } });
  await prisma.garageJob.deleteMany({ where });
  await prisma.garageLedgerEntry.deleteMany({ where });
  const members = await prisma.garageMembership.findMany({ where, select: { userId: true } });
  await prisma.garageMembership.deleteMany({ where });
  await prisma.garage.deleteMany({ where: { id: { in: garageIds } } });
  const users = { OR: [{ email: { endsWith: `-${fixture}@garage.test` } }, { id: { in: members.map(({ userId }) => userId) } }] };
  await prisma.auditLog.deleteMany({ where: { actorUser: users } });
  await prisma.customerProfile.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  await rm(storage, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("Garage inspection", () => {
  it("scopes provisioning, inspection, ledger and customer evidence end to end", async () => {
    await prisma.user.create({ data: {
      email: email("admin"), fullName: "Admin", passwordHash: await hashPassword(password),
      role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE,
    } });
    const admin: string = (await login(email("admin"))).body.data.accessToken;
    const client = await customer("client");
    const outsider = await customer("outsider");
    await get("/admin/garages", client).expect(403);
    const garage = await createGarage(admin, "owner");
    const another = await createGarage(admin, "other");
    await request(app).get(api("/garages/areas")).expect(200).expect(({ body }) => {
      expect(body.data).toHaveLength(67);
      expect(body.data).toContainEqual({ area: "Rangamati", division: "Chattogram" });
    });
    const districtGarage = await request(app).post(api("/admin/garages"))
      .set("authorization", `Bearer ${admin}`)
      .send({ garageName: "Rangamati Garage", name: "Rangamati Owner", email: email("district"), password: initialPassword, district: "Rangamati", months: 1 })
      .expect(201);
    garageIds.push(districtGarage.body.data.garageId);
    await request(app).get(api("/garages?division=Chattogram&area=Rangamati")).expect(200).expect(({ body }) => {
      expect(body.data.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "Rangamati Garage", area: "Rangamati", division: "Chattogram" }),
      ]));
    });
    await garageLogin(email("owner"), initialPassword, "MECHANIC").expect(401);
    await request(app).post(api("/auth/login")).send({ email: email("owner"), password: initialPassword }).expect(401);
    const owner = await openWorkspace("owner", initialPassword, "OWNER");
    const otherOwner = await openWorkspace("other", initialPassword, "OWNER");

    await request(app).get(api("/garages?area=Mirpur")).expect(200).expect(({ body }) => expect(body.data.items).toEqual([]));
    await put("/garage/profile", owner).send({
      name: "Acceptance Garage", area: "Mirpur", type: "General workshop", address: "Mirpur 10", phone: "+8801700000012",
      hours: "9 AM to 7 PM", description: "Inspection and brakes", services: ["Brakes"],
    }).expect(200);
    const directory = await request(app).get(api("/garages?area=Mirpur&service=Brakes")).expect(200);
    const slug: string = directory.body.data.items[0].slug;
    await request(app).get(api(`/garages/${slug}`)).expect(200).expect(({ body }) => {
      expect(body.data.name).toBe("Acceptance Garage");
      expect(body.data).not.toHaveProperty("contactPhone");
    });

    const shortLogin = username("short-login");
    const usernameOnly = await post("/garage/mechanics", owner).send({
      username: shortLogin, name: "Username only", password: "0042",
    }).expect(201);
    expect(usernameOnly.body.data.member.email).toBe("");
    const shortSession = await garageLogin(shortLogin, "0042", "MECHANIC").expect(200);
    await get("/garage/me", shortSession.body.data.accessToken).expect(200)
      .expect(({ body }) => expect(body.data.email).toBe(""));
    await put("/garage/mechanic/profile", shortSession.body.data.accessToken).send({
      name: "Username only", email: "", phone: "", specialty: "",
    }).expect(200);
    await garageLogin(shortLogin, "0042", "MECHANIC").expect(200);

    const created = await post("/garage/mechanics", owner).send({
      username: email("mechanic"), name: "Garage Mechanic", password: "aB%123",
    }).expect(201);
    const mechanicId: string = created.body.data.member.id;
    const mechanic = await openWorkspace("mechanic", "aB%123", "MECHANIC");
    const browser = request.agent(app);
    const origin = env.CLIENT_ORIGINS[0]!;
    const ownerPortal = "garage-owner";
    const mechanicPortal = "garage-mechanic";
    const ownerSignIn = await browser.post(api("/garage/auth/login")).set("x-auth-client", ownerPortal)
      .send({ username: email("owner"), password: initialPassword, role: "OWNER" }).expect(200);
    const mechanicSignIn = await browser.post(api("/garage/auth/login")).set("x-auth-client", mechanicPortal)
      .send({ username: email("mechanic"), password: "aB%123", role: "MECHANIC" }).expect(200);
    const refresh = (portal: string, csrf: string) => browser.post(api("/auth/refresh"))
      .set("origin", origin).set("x-auth-client", portal).set("x-csrf-token", csrf).expect(200);
    const refreshedOwner = await refresh(ownerPortal, ownerSignIn.body.data.csrfToken);
    const refreshedMechanic = await refresh(mechanicPortal, mechanicSignIn.body.data.csrfToken);
    await get("/garage/me", refreshedOwner.body.data.accessToken).expect(200)
      .expect(({ body }) => expect(body.data.role).toBe("OWNER"));
    await get("/garage/me", refreshedMechanic.body.data.accessToken).expect(200)
      .expect(({ body }) => expect(body.data.role).toBe("MECHANIC"));
    await browser.post(api("/auth/logout")).set("Authorization", bearer(refreshedOwner.body.data.accessToken))
      .set("x-auth-client", ownerPortal).expect(200);
    await get("/garage/me", refreshedOwner.body.data.accessToken).expect(401);
    await browser.post(api("/auth/refresh")).set("origin", origin).set("x-auth-client", ownerPortal)
      .set("x-csrf-token", refreshedOwner.body.data.csrfToken).expect(403);
    await refresh(mechanicPortal, refreshedMechanic.body.data.csrfToken);

    const newJob = await post("/garage/jobs", owner).send({
      customer: email("client"), vehicle: "Toyota Axio", registration: "DHAKA-10", service: "Brakes", concern: "Grinding",
    }).expect(201);
    const job = `/garage/jobs/${newJob.body.data.id}`;
    const evidence = job + "/evidence";
    const customerReport = `/customers/me/garage-reports/${newJob.body.data.id}`;
    await post(job + "/action", otherOwner).send({ action: "assign", mechanicId }).expect(404);
    await get("/garage/workspace", mechanic).expect(200).expect(({ body }) => expect(body.data.jobs).toEqual([]));
    await post(job + "/action", owner).send({ action: "assign", mechanicId }).expect(200);
    await get("/garage/workspace", mechanic).expect(200).expect(({ body }) => {
      expect(body.data.jobs[0].id).toBe(newJob.body.data.id);
      expect(body.data.jobs[0]).not.toHaveProperty("customer");
    });

    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgk8AAAAASUVORK5CYII=", "base64");
    const photo = await post(evidence, mechanic).set("Content-Type", "image/png").send(image).expect(201);
    const fileId: string = photo.body.data.id;
    const report = { summary: "Front brake pad worn", findings: [{ component: "Brake pad", issue: "Worn", nextStep: "Replace" }] };
    await post(job + "/action", mechanic).send({ action: "submit", report }).expect(200);
    await post(job + "/action", mechanic).send({ action: "draft", report }).expect(403);
    await post(job + "/action", owner).send({ action: "return" }).expect(200);
    await post(job + "/action", mechanic).send({ action: "submit", report }).expect(200);
    await post(job + "/action", owner).send({
      action: "quote", quotation: { labour: 180000, parts: ["Brake pad"], availability: "Can source on request", note: "", status: "Ready to hand over" },
    }).expect(200);
    await post(job + "/action", owner).send({ action: "evidence", evidenceIds: [fileId] }).expect(403);
    await get(customerReport + "/evidence/" + fileId, client).expect(404);
    await post(customerReport + "/request-evidence", outsider).expect(404);
    await post(customerReport + "/request-evidence", client).expect(200);
    await post(job + "/action", owner).send({ action: "evidence", evidenceIds: [fileId] }).expect(200);
    await get(customerReport + "/evidence/" + fileId, outsider).expect(404);
    await get(customerReport + "/evidence/" + fileId, client).expect("Content-Type", /image\/png/).expect(200);
    await get("/customers/me/garage-reports", client).expect(200).expect(({ body }) => {
      expect(body.data[0].report.summary).toBe(report.summary);
      expect(body.data[0].quotation.labour).toBe(180000);
      expect(body.data[0].files[0].id).toBe(fileId);
    });
    await post("/garage/ledger", mechanic).send({ kind: "Revenue", amount: 100, description: "Labour", date: "2026-11-25" }).expect(403);
    await post("/garage/ledger", owner).send({ kind: "Revenue", amount: 100, description: "Labour", date: "2026-11-25" }).expect(201);
    await get("/garage/workspace", otherOwner).expect(200).expect(({ body }) => expect(body.data.finance).toEqual([]));

    await post(job + "/action", owner).send({ action: "revoke" }).expect(200);
    await get(customerReport + "/evidence/" + fileId, client).expect(404);
    await post(job + "/action", owner).send({ action: "share" }).expect(200);
    await post(job + "/action", owner).send({ action: "evidence", evidenceIds: [fileId] }).expect(200);
    await post(job + "/action", owner).send({ action: "close" }).expect(200);
    const walkIn = { vehicle: "Honda Fit", registration: "DHAKA-20", service: "Brakes", concern: "Unusual noise", mechanicId };
    await post("/garage/jobs", otherOwner).send(walkIn).expect(404);
    const guest = await post("/garage/jobs", owner).send(walkIn).expect(201);
    expect(guest.body.data).toMatchObject({ customer: null, status: "Assigned", mechanicId });
    const walkInPath = `/garage/jobs/${guest.body.data.id}`;
    await post(walkInPath + "/evidence", mechanic).set("Content-Type", "image/png").send(image).expect(201);
    await post(walkInPath + "/action", mechanic).send({ action: "submit", report }).expect(200);
    await post(walkInPath + "/action", owner).send({ action: "share" }).expect(409);
    await get("/garage/workspace", owner).expect(200).expect(({ body }) => {
      const job = body.data.jobs.find((item: { id: string }) => item.id === guest.body.data.id);
      expect(job.report.summary).toBe(report.summary);
    });
    await get("/customers/me/garage-reports", client).expect(200).expect(({ body }) => expect(body.data).toHaveLength(1));

    await post("/auth/change-password", owner).send({ currentPassword: initialPassword, newPassword: password }).expect(403);
    const garages = await get("/admin/garages", admin).expect(200);
    const entry = garages.body.data.find((item: { id: string }) => item.id === garage.garageId);
    const ownerReset = `/admin/garages/${garage.garageId}/members/${entry.owner.id}/reset-password`;
    const mechanicReset = `/admin/garages/${garage.garageId}/members/${mechanicId}/reset-password`;
    await post(ownerReset, client).send({ password: newPassword }).expect(403);
    await post(mechanicReset, owner).send({ password: newPassword }).expect(403);
    await post(ownerReset, admin).send({ password: "" }).expect(400);
    await post(ownerReset, admin).send({ password: "1234567" }).expect(400);
    await post(ownerReset, admin).send({ password: newPassword }).expect(200);
    await get("/garage/workspace", owner).expect(401);
    await garageLogin(email("owner"), initialPassword, "OWNER").expect(401);
    await openWorkspace("owner", newPassword, "OWNER");
    await post(mechanicReset, admin).send({ password: newPassword }).expect(200);
    await get("/garage/workspace", mechanic).expect(401);
    const resetMechanic = await openWorkspace("mechanic", newPassword, "MECHANIC");
    await post(`/admin/garages/${garage.garageId}/terminate`, admin).expect(200);
    await get("/garage/workspace", resetMechanic).expect(401);
    await request(app).get(api(`/garages/${slug}`)).expect(404);
    await get(customerReport + "/evidence/" + fileId, client).expect(200);

    await prisma.garage.update({ where: { id: another.garageId }, data: { endsAt: new Date(0) } });
    await get("/garage/workspace", otherOwner).expect(403);
    await garageLogin(email("other"), initialPassword, "OWNER").expect(401);
  }, 30_000);
});
