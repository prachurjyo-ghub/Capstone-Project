import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { parseAnalysis } from "../src/modules/garages/assistant/assistant.schemas.js";
import {
  GeminiAssistant,
  modelResponseSchema,
} from "../src/modules/garages/assistant/gemini.service.js";

const reference = "28402250-a3f3-4adb-a665-55ebce76fcec";
const component = {
  name: "Air filter",
  condition: "Dust on pleats",
  severity: "LOW",
  abnormalities: [],
  observations: [],
  physicalChecks: ["Review seating"],
  uncertainty: "Only one photo is available.",
};
const details = { complaint: "Fuel economy dropped" };
const base = {
  ...loadEnv(),
  NODE_ENV: "test" as const,
  GEMINI_API_KEY: undefined,
  AI_ENABLED: true,
  AI_DEV_MOCK: true,
};

describe("Assistant structured responses", () => {
  it("keeps valid geometry and discards malformed bounds without losing findings", () => {
    const analyzed = parseAnalysis(
      "PARTS",
      {
        summary: "Single view",
        limitations: [],
        components: [
          { ...component, box: [75, 220, 475, 820] },
          { ...component, box: [90, 320, 450, 299] },
          { ...component, box: [-1, 0, 1001, 4] },
        ],
      },
      [reference],
    );
    expect(analyzed).toMatchObject({
      components: [
        { box: [75, 220, 475, 820] },
        { name: "Air filter" },
        { name: "Air filter" },
      ],
    });
    expect(analyzed).not.toHaveProperty("components.1.box");
    expect(analyzed).not.toHaveProperty("components.2.box");
    expect(() =>
      parseAnalysis("PARTS", { components: ["invalid"] }, [reference]),
    ).toThrow();
  });

  it("keeps only repair annotations for supplied images", () => {
    const repair = parseAnalysis(
      "REPAIR",
      {
        assessment: "MANUAL_REVIEW_REQUIRED",
        summary: "Different angles",
        consistency: "Unknown",
        conditionDifferences: [],
        support: "Insufficient",
        missingEvidence: [],
        additionalPhotos: [],
        limitations: [],
        annotations: [
          { mediaId: reference, label: "Clip", box: [0, 0, 100, 100] },
          { mediaId: "invalid", label: "Unexpected" },
        ],
      },
      [reference],
    );
    expect(repair).toMatchObject({
      annotations: [{ mediaId: reference, label: "Clip" }],
    });
  });

  it("reports missing configuration and allows the fixture provider only in development", async () => {
    const off = new GeminiAssistant(base);
    expect(off.mode).toBe("UNCONFIGURED");
    await expect(off.reviewDiagnostics(details, {})).rejects.toMatchObject({
      code: "ASSISTANT_UNCONFIGURED",
    });
    expect(new GeminiAssistant({ ...base, NODE_ENV: "production" }).mode).toBe(
      "UNCONFIGURED",
    );
    expect(new GeminiAssistant({ ...base, NODE_ENV: "development" }).mode).toBe("MOCK");
  });

  it("maps a Gemini 429 to a quota error and does not use SDK retries", async () => {
    const fetchStub = vi.fn(async () =>
      Response.json(
        { error: { code: 429, status: "RESOURCE_EXHAUSTED" } },
        { status: 429 },
      ),
    );
    const assistant = new GeminiAssistant(
      { ...base, GEMINI_API_KEY: "local-test-placeholder" },
      fetchStub,
    );
    await expect(assistant.reviewDiagnostics(details, {})).rejects.toMatchObject({
      statusCode: 429,
      code: "ASSISTANT_QUOTA",
    });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("keeps the Gemini schema simple while retaining strict runtime validation", () => {
    const schema = JSON.stringify(modelResponseSchema("PARTS"));
    expect(schema).toContain('"components"');
    expect(schema).not.toMatch(/maxItems|minItems|maxLength/);
    expect(() =>
      parseAnalysis(
        "PARTS",
        {
          summary: "Photo",
          limitations: [],
          components: Array.from({ length: 13 }, () => component),
        },
        [],
      ),
    ).toThrow();
  });

  it("validates JSON through the official SDK transport", async () => {
    const response = {
      summary: "Fuel consumption needs a baseline",
      causes: [],
      checks: [],
      contradictions: [],
      safetyConcerns: [],
      moreInformationRequired: true,
      informationNeeded: ["Cold tire pressures"],
    };
    const fetchStub = vi.fn(async () =>
      Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              role: "model",
              parts: [{ text: JSON.stringify(response) }],
            },
          },
        ],
      }),
    );
    const assistant = new GeminiAssistant(
      { ...base, GEMINI_API_KEY: "local-test-placeholder" },
      fetchStub,
    );
    await expect(assistant.reviewDiagnostics(details, {})).resolves.toEqual(response);
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });
});
