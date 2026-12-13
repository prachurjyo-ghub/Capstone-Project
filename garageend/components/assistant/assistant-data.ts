import { assistantRequest, assistantUpload } from "../workspace-state";

export type Mode = "DISABLED" | "UNCONFIGURED" | "MOCK" | "LIVE";
export type Stage = "PART" | "VIDEO" | "BEFORE" | "REPLACEMENT" | "AFTER";
export type Details = {
  make?: string;
  model?: string;
  year?: number;
  engine?: string;
  mileage?: number;
  complaint?: string;
  symptoms?: string;
  observations?: string;
  obd?: string;
  history?: string;
};
export type Box = [number, number, number, number];
export type Region = { label: string; box?: Box };
export type Component = {
  name: string;
  condition: string;
  severity: "NONE" | "LOW" | "MODERATE" | "HIGH" | "UNKNOWN";
  abnormalities: string[];
  observations: string[];
  physicalChecks: string[];
  uncertainty: string;
  box?: Box;
};
export type PartsResult = {
  summary: string;
  limitations: string[];
  components: Component[];
};
export type RepairResult = {
  assessment:
    "EVIDENCE_INCOMPLETE" | "VISUALLY_CONSISTENT" | "MANUAL_REVIEW_REQUIRED";
  summary: string;
  consistency: string;
  conditionDifferences: string[];
  support: string;
  missingEvidence: string[];
  additionalPhotos: string[];
  limitations: string[];
  annotations: (Region & { mediaId: string })[];
};
export type Recommendation = {
  title: string;
  rationale: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  kind: "MISSING_CHECK" | "NEXT_TEST";
};
export type DiagnosticResult = {
  summary: string;
  causes: { title: string; rationale: string }[];
  checks: Recommendation[];
  contradictions: string[];
  safetyConcerns: string[];
  moreInformationRequired: boolean;
  informationNeeded: string[];
};
type AnalysisCommon = {
  id: string;
  mediaIds: string[];
  repairId: string | null;
  status: "PROCESSING" | "FAILED" | "COMPLETED";
  model: string;
  mock: boolean;
  requestedAt: string;
  completedAt: string | null;
  errorCode: string | null;
};
export type Analysis = AnalysisCommon &
  (
    | { kind: "PARTS"; result: PartsResult | null }
    | { kind: "REPAIR"; result: RepairResult | null }
    | { kind: "DIAGNOSTIC"; result: DiagnosticResult | null }
  );
export type Media = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  stage: Stage;
  repairId: string | null;
  frameSeconds: number | null;
  sourceId: string | null;
  capturedAt: string | null;
  createdAt: string;
};
export type Repair = {
  id: string;
  partsChange?: boolean;
  partsChangeDemo?: string | null;
  part: string;
  reason: string;
  notes: string;
  createdAt: string;
  confirmedAt: string | null;
};
export type Check = {
  id: string;
  title: string;
  note: string;
  status: "PENDING" | "COMPLETED" | "DISMISSED";
  updatedAt: string;
};
export type Reference = {
  topic: string;
  publisher: string;
  url: string;
  check: string;
};
type Job = {
  id: string;
  vehicle: string;
  registration: string;
  service: string;
};
export type SessionRow = {
  id: string;
  job: Job;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  demoKey: string | null;
  _count: { repairs: number; media: number };
};
export type IntakeDemo = {
  key: string;
  label: string;
  title: string;
  details: Details;
};
export type Inspection = Omit<SessionRow, "_count" | "job"> & {
  intakeDemo: string | null;
  job: Job & { concern: string; status: string };
  version: number;
  details: Details;
  repairs: Repair[];
  media: Media[];
  analyses: Analysis[];
  checks: Check[];
  clips: { id: string; name: string; createdAt: string }[];
};
export type PartsChangeDemo = { key: string; label: string; part: string };
export type Overview = {
  mode: Mode;
  model: string;
  sessions: SessionRow[];
  demos: { key: string; title: string }[];
  intakeDemos: IntakeDemo[];
  partsChangeDemos: PartsChangeDemo[];
  references: Reference[];
  totals: {
    active: number;
    completedRepairs: number;
    pendingChecks: number;
    saved: number;
  };
};
export type AnalyzeRequest =
  | { kind: "PARTS"; mediaId: string }
  | { kind: "REPAIR"; repairId: string }
  | { kind: "DIAGNOSTIC" };
export type Operation = (
  key: string,
  task: () => Promise<unknown>,
  refresh?: boolean,
) => Promise<boolean>;
export const stageLabels = {
  PART: "Part photo",
  VIDEO: "Video clip",
  BEFORE: "Before repair",
  REPLACEMENT: "Replacement part",
  AFTER: "After installation",
};
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  }).format(new Date(date));
export const errorText = (value: unknown) =>
  value instanceof Error
    ? value.message
    : "The inspection request could not be completed.";
export const assistantOverview = () => assistantRequest<Overview>("/overview");
export const sessionPath = (id: string) => `/sessions/${id}`;
export const getInspection = (id: string) =>
  assistantRequest<Inspection>(sessionPath(id));
export async function uploadAssistantMedia(
  id: string,
  stage: Stage,
  file: File,
  options: Record<string, string> = {},
) {
  const max = stage === "VIDEO" ? 30 : 5;
  if (file.size > max * 1024 * 1024)
    throw new Error(`${file.name} exceeds the ${max} MiB limit.`);
  return assistantUpload<Media>(
    sessionPath(id) + "/media?" + new URLSearchParams({ stage, ...options }),
    file,
  );
}
