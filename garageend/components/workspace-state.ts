"use client";

import { useSyncExternalStore } from "react";

export type JobStatus = "Unassigned" | "Assigned" | "In progress" | "Ready for review" | "Shared" | "Closed";
export type Finding = { component: string; issue: string; nextStep: string; evidenceIds?: string[] };
export type Evidence = { id: string; name: string; kind: "photo" | "clip"; size: number };
export type Report = { summary: string; findings: Finding[]; evidence: Evidence[] };
export type AiFinding = { id: string; label: string; confidence: number; box: [number, number, number, number]; polygon: [number, number][]; part: string | null; reviewStatus: "PENDING" | "CONFIRMED" | "REJECTED" | "CORRECTED"; correctedLabel?: string; mechanicNote?: string };
export type AiImage = { fileId: string; angle: string; result: { model: "damage" | "parts" | "tyres"; modelRevision: string; modelVersion: string; width: number; height: number; durationMs: number; threshold: number }; findings: AiFinding[] };
export type AiInspection = { images: AiImage[]; summary: string; updatedAt: string };
export type AiModel = { name: "damage" | "parts" | "tyres"; available: boolean; loaded: boolean; capability: string; revision: string };
export type PartsAvailability = "Customer supplies parts" | "Can source on request" | "Availability to be confirmed";
export type Quotation = { labour: number; parts: string[]; availability: PartsAvailability; note: string; status: "Draft" | "Ready to hand over" };
export type FinanceEntry = { id: string; kind: "Revenue" | "Expense"; amount: number; description: string; date: string };
export type PartsChangeSummary = {
  id: string;
  part: string;
  reason: string;
  notes: string;
  confirmedAt: string;
  partsChangeDemo?: string | null;
  media: { id: string; stage: string }[];
};
export type Job = {
  id: string;
  version: number;
  vehicle: string;
  registration: string;
  service: string;
  customer?: string | null;
  concern: string;
  mechanicId: string;
  status: JobStatus;
  report?: Report;
  assistantSessionId?: string | null;
  partsChanges?: PartsChangeSummary[];
  aiInspection?: AiInspection | null;
  sharedEvidence?: string[];
  quotation?: Quotation;
  evidenceRequested?: boolean;
  shared?: boolean;
};
export type Mechanic = { id: string; name: string; username: string; email: string; active: boolean; phone?: string; specialty?: string; photo?: string | null };
export type GarageProfile = { name: string; area: string; type: string; address: string; phone: string; hours: string; description: string; services: string[] };
type GarageWorkspace = { jobs: Job[]; mechanics: Mechanic[]; profile: GarageProfile; finance: FinanceEntry[]; identity: GarageIdentity };
export type GarageRole = "OWNER" | "MECHANIC";
export type GarageIdentity = Mechanic & { role: GarageRole };

export const garageServices = ["Diagnostics", "Brakes", "AC service", "Electrical", "Body repair", "Routine service"];

const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api/v1").replace(/\/$/, "");
type WorkspaceSession = {
  token: string;
  refreshing?: Promise<boolean>;
  workspace: GarageWorkspace | null;
  message: string;
};
const sessions: Record<GarageRole, WorkspaceSession> = {
  OWNER: { token: "", workspace: null, message: "" },
  MECHANIC: { token: "", workspace: null, message: "" },
};
const subscribers = new Set<() => void>();
const authClient = (role: GarageRole) => role === "OWNER" ? "garage-owner" : "garage-mechanic";

function currentRole(): GarageRole {
  const workspace = window.location.pathname.split("/")[1];
  if (workspace === "owner") return "OWNER";
  if (workspace === "mechanic") return "MECHANIC";
  throw new Error("Open a garage workspace to continue.");
}

function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
function notify() {
  subscribers.forEach((listener) => listener());
}
export function useWorkspaceError(role: GarageRole) {
  return useSyncExternalStore(subscribe, () => sessions[role].message, () => "");
}
export function useGarageWorkspace(role: GarageRole) {
  const workspace = useSyncExternalStore(subscribe, () => sessions[role].workspace, () => null);
  if (!workspace) throw new Error("Garage workspace must be loaded before rendering");
  return workspace;
}
function csrfCookie(role: GarageRole) {
  const name = `${process.env.NEXT_PUBLIC_CSRF_COOKIE_NAME || "partsarc_csrf"}_${authClient(role)}=`;
  return document.cookie.split("; ").find((entry) => entry.startsWith(name))?.slice(name.length);
}
async function responseData<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.message || "The garage request could not be completed.");
  return payload.data as T;
}
async function fetchDuringAccess(path: string, init: RequestInit) {
  const timeout = AbortSignal.timeout(25000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    return await fetch(base + path, { ...init, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError")
      throw new Error("PartsArc took too long to respond. Please try again.");
    throw error;
  }
}
function refresh(role: GarageRole) {
  const session = sessions[role];
  if (!session.refreshing) {
    session.refreshing = (async () => {
      const csrf = csrfCookie(role);
      if (!csrf) return false;
      const response = await fetchDuringAccess("/auth/refresh", {
        method: "POST", credentials: "include",
        headers: { "x-auth-client": authClient(role), "x-csrf-token": decodeURIComponent(csrf) },
      });
      if (!response.ok) {
        session.token = "";
        return false;
      }
      session.token = (await responseData<{ accessToken: string }>(response)).accessToken;
      return true;
    })().finally(() => { session.refreshing = undefined; });
  }
  return session.refreshing;
}
async function request(path: string, init: RequestInit = {}, role = currentRole(), authenticated = true) {
  const session = sessions[role];
  if (authenticated && !session.token && !await refresh(role)) throw new Error("Sign in to continue.");
  const headers = new Headers(init.headers);
  headers.set("x-auth-client", authClient(role));
  const send = () => {
    if (authenticated) headers.set("Authorization", "Bearer " + session.token);
    const options: RequestInit = { ...init, headers, credentials: "include", cache: "no-store" };
    if (path === "/garage/auth/login" || path === "/garage/workspace")
      return fetchDuringAccess(path, options);
    return fetch(base + path, options);
  };
  const response = await send();
  if (authenticated && response.status === 401 && await refresh(role)) return send();
  return response;
}
function json(method: string, value: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) };
}
async function api<T>(path: string, init?: RequestInit, role?: GarageRole, authenticated = true) {
  return responseData<T>(await request(path, init, role, authenticated));
}
export async function login(username: string, password: string, role: GarageRole) {
  const login = await api<{ accessToken: string }>("/garage/auth/login", json("POST", { username, password, role }), role, false);
  sessions[role].token = login.accessToken;
}
export async function logout(role: GarageRole) {
  await api("/auth/logout", { method: "POST" }, role);
  const session = sessions[role];
  session.token = "";
  session.message = "";
}
export function getGarageAreas() {
  return api<{ area: string; division: string | null }[]>("/garages/areas");
}

export async function loadWorkspace(role = currentRole()) {
  const workspace = await api<GarageWorkspace>("/garage/workspace", undefined, role);
  if (workspace.identity.role !== role) throw new Error("Sign in with the account for this workspace.");
  sessions[role].workspace = workspace;
  notify();
}
async function mutate<T>(path: string, init: RequestInit, onError?: (message: string) => void) {
  const role = currentRole();
  const session = sessions[role];
  session.message = "";
  notify();
  try {
    const result = await api<T>(path, init, role);
    try {
      await loadWorkspace(role);
    } catch {
      session.message = "Your change was saved. Reload to see the latest workspace.";
      notify();
    }
    return { result };
  } catch (error) {
    session.message = error instanceof Error ? error.message : "Could not save the change.";
    onError?.(session.message);
    notify();
    return null;
  }
}

const jobPath = (id: string) => "/garage/jobs/" + encodeURIComponent(id);
export function jobAction(id: string, value: Record<string, unknown>) {
  return mutate(jobPath(id) + "/action", json("POST", value));
}
export function saveJob(value: Pick<Job, "vehicle" | "registration" | "service" | "concern"> & { customer?: string; mechanicId?: string }) {
  return mutate<Job>("/garage/jobs", json("POST", value));
}
export function uploadEvidence(id: string, file: File) {
  return mutate<Evidence>(jobPath(id) + "/evidence", { method: "POST", headers: { "Content-Type": file.type, "x-evidence-name": encodeURIComponent(file.name) }, body: file });
}
export function deleteEvidence(id: string, fileId: string) {
  return mutate(jobPath(id) + "/evidence/" + encodeURIComponent(fileId), { method: "DELETE" });
}
export async function downloadEvidence(id: string, evidence: Evidence) {
  const role = currentRole();
  try {
    const response = await request(jobPath(id) + "/evidence/" + encodeURIComponent(evidence.id), undefined, role);
    if (!response.ok) await responseData(response);
    const url = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement("a"), { href: url, download: evidence.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sessions[role].message = error instanceof Error ? error.message : "Could not download evidence.";
    notify();
  }
}
export async function evidenceObjectUrl(id: string, fileId: string, scope: "evidence" | "parts-change-photos" = "evidence") {
  const response = await request(jobPath(id) + "/" + scope + "/" + encodeURIComponent(fileId));
  if (!response.ok) await responseData(response);
  return URL.createObjectURL(await response.blob());
}
export function aiModels() {
  return api<{ enabled: boolean; models: AiModel[]; warning?: string }>("/garage/ai/models");
}
export function inspectEvidence(id: string, fileId: string, model: AiModel["name"], angle: string) {
  return mutate<AiInspection>(jobPath(id) + "/ai-inspections/" + encodeURIComponent(fileId), json("POST", { model, angle, threshold: 0.30 }));
}
export function reviewAiFinding(id: string, findingId: string, action: "confirm" | "reject" | "correct", label?: string) {
  return mutate<AiInspection>(jobPath(id) + "/ai-findings/review", json("POST", { findingId, action, ...(label ? { label } : {}) }));
}
type MemberInput = Pick<Mechanic, "name" | "username"> & { email?: string };
export function saveMechanic(value: MemberInput, member: Pick<Mechanic, "id" | "active">, onError?: (message: string) => void) {
  const { name, email, username } = value;
  return mutate("/garage/mechanics/" + encodeURIComponent(member.id), json("PUT", { name, email, username, active: member.active }), onError);
}
export function createMechanic(value: MemberInput & { password: string }, onError: (message: string) => void) {
  return mutate<{ member: Mechanic }>("/garage/mechanics", json("POST", value), onError);
}
export function saveMechanicProfile(profile: Pick<Mechanic, "name" | "email" | "phone" | "specialty" | "photo">) {
  return mutate("/garage/mechanic/profile", json("PUT", profile));
}
export function saveProfile(profile: GarageProfile) {
  return mutate<{ published: boolean }>("/garage/profile", json("PUT", profile));
}
export function saveFinanceEntry(entry: Omit<FinanceEntry, "id">, id?: string) {
  return mutate(id ? "/garage/ledger/" + encodeURIComponent(id) : "/garage/ledger", json(id ? "PUT" : "POST", entry));
}
export function removeFinanceEntry(id: string) {
  return mutate("/garage/ledger/" + encodeURIComponent(id), { method: "DELETE" });
}

export function assistantRequest<T>(path: string, method = "GET", value?: unknown) {
  return api<T>("/garage/assistant" + path, value === undefined ? { method } : json(method, value));
}

export function assistantUpload<T>(path: string, file: File) {
  return api<T>("/garage/assistant" + path, { method: "POST", body: file,
    headers: { "Content-Type": file.type, "x-evidence-name": encodeURIComponent(file.name) } });
}

export async function assistantMediaUrl(sessionId: string, mediaId: string) {
  const response = await request(`/garage/assistant/sessions/${sessionId}/media/${mediaId}`);
  if (!response.ok) await responseData(response);
  return URL.createObjectURL(await response.blob());
}
