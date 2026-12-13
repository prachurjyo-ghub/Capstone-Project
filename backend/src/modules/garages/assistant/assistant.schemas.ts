import { z } from "zod";
import { garageServices, id } from "../garage.schemas.js";

const text = (length: number) => z.string().trim().max(length);
const line = text(600).min(1);
const lines = z.array(line).max(10);
export const detailsSchema = z
  .object({
    make: text(80).optional(),
    model: text(80).optional(),
    year: z.number().int().min(1886).max(2100).optional(),
    engine: text(100).optional(),
    mileage: z.number().int().min(0).max(2_000_000).optional(),
    complaint: text(1500).optional(),
    symptoms: text(1500).optional(),
    observations: text(2500).optional(),
    obd: text(400).optional(),
    history: text(2000).optional(),
  })
  .strict();
export const intakeDemoSchema = z.enum(["FUEL_ECONOMY", "BRAKE_PAD", "BATTERY"]);
export const storedDetailsSchema = detailsSchema.extend({
  intakeDemo: intakeDemoSchema.optional(),
});
export const intakeSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("job"),
      jobId: id,
      details: detailsSchema,
      demo: intakeDemoSchema.optional(),
    })
    .strict(),
  z
    .object({
      mode: z.literal("walk-in"),
      registration: text(100).default(""),
      service: z.enum(garageServices),
      details: detailsSchema.extend({
        make: text(80).min(1),
        model: text(80).min(1),
        complaint: text(1500).min(1),
      }),
    })
    .strict(),
]);
export const sessionUpdateSchema = z
  .object({
    version: z.number().int().nonnegative(),
    details: detailsSchema.optional(),
    completed: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.details !== undefined || value.completed !== undefined);
export const repairSchema = z
  .object({
    part: text(100).min(1),
    reason: text(1200).default(""),
    notes: text(2000).default(""),
    partsChange: z.boolean().default(false),
  })
  .strict()
  .refine(({ partsChange, reason }) => partsChange || reason.length > 0, {
    path: ["reason"],
    message: "Add a reason for the repair",
  });
export const checkSchema = z
  .object({
    id: id,
    title: text(250).min(1),
    note: text(1500),
    status: z.enum(["PENDING", "COMPLETED", "DISMISSED"]),
    updatedAt: z.string().datetime(),
  })
  .strict();
export const checksSchema = z.array(checkSchema).max(100);
export const updateCheckSchema = checkSchema
  .omit({ updatedAt: true })
  .extend({
    version: z.number().int().nonnegative(),
  })
  .strict()
  .refine((value) => value.status === "PENDING" || value.note.length > 0, {
    message: "Record a result or dismissal reason",
    path: ["note"],
  });
export const mediaQuery = z
  .object({
    stage: z.enum(["PART", "VIDEO", "BEFORE", "REPLACEMENT", "AFTER"]),
    repairId: id.optional(),
    sourceId: id.optional(),
    frameSeconds: z.coerce.number().min(0).max(86400).optional(),
    capturedAt: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (value) =>
      ["BEFORE", "REPLACEMENT", "AFTER"].includes(value.stage) === !!value.repairId,
  )
  .refine(
    (value) =>
      !!value.sourceId === (value.frameSeconds !== undefined) &&
      (!value.sourceId || value.stage === "PART"),
  );
export const analyzeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("PARTS"), mediaId: id }).strict(),
  z.object({ kind: z.literal("REPAIR"), repairId: id }).strict(),
  z.object({ kind: z.literal("DIAGNOSTIC") }).strict(),
]);

const box = z.array(z.number().int().min(0).max(1000)).length(4);
const component = z.object({
  name: line,
  condition: line,
  severity: z.enum(["NONE", "LOW", "MODERATE", "HIGH", "UNKNOWN"]),
  abnormalities: lines,
  observations: lines,
  physicalChecks: lines,
  uncertainty: line,
  box: box.optional(),
});
export const partsResultSchema = z.object({
  summary: line,
  limitations: lines,
  components: z.array(component).max(12),
});
export const repairResultSchema = z.object({
  assessment: z.enum([
    "EVIDENCE_INCOMPLETE",
    "VISUALLY_CONSISTENT",
    "MANUAL_REVIEW_REQUIRED",
  ]),
  summary: line,
  consistency: line,
  conditionDifferences: lines,
  support: line,
  missingEvidence: lines,
  additionalPhotos: lines,
  limitations: lines,
  annotations: z
    .array(z.object({ mediaId: id, label: line, box: box.optional() }))
    .max(18),
});
export const diagnosticResultSchema = z.object({
  summary: line,
  causes: z.array(z.object({ title: line, rationale: line })).max(10),
  checks: z
    .array(
      z.object({
        title: text(250).min(1),
        rationale: line,
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
        kind: z.enum(["MISSING_CHECK", "NEXT_TEST"]),
      }),
    )
    .max(15),
  contradictions: lines,
  safetyConcerns: lines,
  moreInformationRequired: z.boolean(),
  informationNeeded: lines,
});

export type Kind = z.infer<typeof analyzeSchema>["kind"];
export const responseSchemas = {
  PARTS: partsResultSchema,
  REPAIR: repairResultSchema,
  DIAGNOSTIC: diagnosticResultSchema,
};
export function validBox(value: unknown): boolean {
  const parsed = box.safeParse(value);
  if (!parsed.success) return false;
  const [top, left, bottom, right] = parsed.data;
  return top! < bottom! && left! < right!;
}
export function parseAnalysis(kind: Kind, value: unknown, mediaIds: string[]) {
  if (kind === "DIAGNOSTIC") return diagnosticResultSchema.parse(value);
  // Drop invalid geometry while keeping the observation that accompanied it.
  const key = kind === "PARTS" ? "components" : "annotations";
  const payload = z.looseObject({ [key]: z.array(z.looseObject({})) }).parse(value);
  const entries = (payload[key] as Record<string, unknown>[]).map((entry) => {
    const { box: coordinates, ...fields } = entry;
    return validBox(coordinates) ? { ...fields, box: coordinates } : fields;
  });
  if (kind === "PARTS")
    return partsResultSchema.parse({ ...payload, components: entries });
  return repairResultSchema.parse({
    ...payload,
    annotations: entries.filter((entry) => mediaIds.includes(String(entry.mediaId))),
  });
}

export type Checks = z.infer<typeof checksSchema>;
export type Details = z.infer<typeof detailsSchema>;
export type Analysis = ReturnType<typeof parseAnalysis>;
