import { z } from "zod";

const point = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);
const detection = z.object({
  id: z.string().uuid(), classId: z.number().int().nonnegative(), label: z.string().min(1).max(100),
  confidence: z.number().min(0).max(1), box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  polygon: z.array(point).max(250), part: z.string().nullable(),
});
export const inferenceResult = z.object({
  requestId: z.string().uuid(), model: z.enum(["damage", "parts", "tyres"]),
  modelRepository: z.string(), modelRevision: z.string(), modelVersion: z.string(),
  task: z.string(), angle: z.string(), width: z.number().int().positive(), height: z.number().int().positive(),
  threshold: z.number().min(0).max(1), durationMs: z.number().nonnegative(),
  detectionCount: z.number().int().nonnegative(), detections: z.array(detection).max(100),
  warnings: z.array(z.string()).max(20),
}).strict();

export type InferenceResult = z.infer<typeof inferenceResult>;
export type AiFinding = z.infer<typeof detection> & {
  reviewStatus: "PENDING" | "CONFIRMED" | "REJECTED" | "CORRECTED";
  correctedLabel?: string;
  mechanicNote?: string;
};
export type AiImage = {
  fileId: string;
  angle: string;
  result: Omit<InferenceResult, "detections">;
  findings: AiFinding[];
};
export type AiInspection = { images: AiImage[]; summary: string; updatedAt: string; reportCustomized?: boolean };

export const inspectInput = z.object({
  model: z.enum(["damage", "parts", "tyres"]).default("damage"),
  angle: z.enum(["front", "rear", "left", "right", "front-left-tyre", "front-right-tyre", "rear-left-tyre", "rear-right-tyre", "underbody", "close-up", "unspecified"]).default("unspecified"),
  threshold: z.number().min(0.05).max(0.95).default(0.30),
}).strict();

export const reviewInput = z.object({
  findingId: z.string().uuid(), action: z.enum(["confirm", "reject", "correct"]),
  label: z.string().trim().min(1).max(100).optional(), note: z.string().trim().max(800).optional(),
}).strict().refine((value) => value.action !== "correct" || !!value.label, { path: ["label"], message: "A corrected label is required" });

export function aiSummary(images: AiImage[]): string {
  const evaluated = images.filter((image) => image.result.model !== "parts");
  const findings = evaluated.flatMap((image) => image.findings.filter((finding) => finding.label.toLowerCase() !== "good"));
  const parts = images.filter((image) => image.result.model === "parts").flatMap((image) => image.findings);
  const categories = [...new Set(findings.map((finding) => finding.correctedLabel ?? finding.label))];
  const review = {
    confirmed: findings.filter((finding) => finding.reviewStatus === "CONFIRMED").length,
    rejected: findings.filter((finding) => finding.reviewStatus === "REJECTED").length,
    corrected: findings.filter((finding) => finding.reviewStatus === "CORRECTED").length,
    pending: findings.filter((finding) => finding.reviewStatus === "PENDING").length,
  };
  if (!evaluated.length) return `The parts model identified ${parts.length} vehicle component${parts.length === 1 ? "" : "s"}. Damage and tyre defect inference have not run on these images.`;
  if (!findings.length) return `No visible defects were detected in the ${evaluated.length} submitted image${evaluated.length === 1 ? "" : "s"} at the selected confidence threshold. This does not establish mechanical safety.`;
  return `The AI inspection identified ${findings.length} potential finding${findings.length === 1 ? "" : "s"} across ${evaluated.length} submitted image${evaluated.length === 1 ? "" : "s"}. Categories: ${categories.join(", ")}. Mechanic review: ${review.confirmed} confirmed, ${review.rejected} rejected, ${review.corrected} corrected, ${review.pending} pending.${parts.length ? ` ${parts.length} vehicle components were identified.` : ""}`;
}

function overlapCoverage(a: [number, number, number, number], b: [number, number, number, number]) {
  const intersection = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return intersection / Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
}

export function associateParts(images: AiImage[]): AiImage[] {
  return images.map((image) => {
    if (image.result.model !== "damage") return image;
    const parts = images.filter((entry) => entry.fileId === image.fileId && entry.result.model === "parts")
      .flatMap((entry) => entry.findings).filter((finding) => finding.confidence >= 0.4 && finding.label !== "object");
    return { ...image, findings: image.findings.map((finding) => {
      const ranked = parts.map((part) => ({ part, coverage: overlapCoverage(finding.box, part.box) }))
        .sort((a, b) => b.coverage - a.coverage);
      const first = ranked[0];
      const part = first && first.coverage >= 0.65 && first.coverage - (ranked[1]?.coverage ?? 0) >= 0.2
        ? first.part.label : null;
      return { ...finding, part };
    }) };
  });
}

export function aiReportFindings(images: AiImage[]) {
  return images.flatMap((image) => image.result.model === "parts" ? [] : image.findings
    .filter((finding) => finding.reviewStatus !== "REJECTED" && finding.label.toLowerCase() !== "good")
    .map((finding) => ({
      component: finding.part ?? "Visible vehicle area",
      issue: (finding.correctedLabel ?? finding.label).replaceAll("_", " "),
      nextStep: finding.reviewStatus === "PENDING" ? "Mechanic verification required" : "Mechanic reviewed",
      evidenceIds: [image.fileId],
    }))).slice(0, 30);
}

export function parseAiInspection(value: unknown): AiInspection {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { images: [], summary: "", updatedAt: "" };
  const inspection = value as Partial<AiInspection>;
  return { images: Array.isArray(inspection.images) ? inspection.images : [], summary: typeof inspection.summary === "string" ? inspection.summary : "", updatedAt: typeof inspection.updatedAt === "string" ? inspection.updatedAt : "", reportCustomized: inspection.reportCustomized === true };
}
