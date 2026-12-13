import type { Analysis, Details, Kind } from "./assistant.schemas.js";

export const scenarios = {
  AIR_FILTER: {
    title: "Dirty air filter replacement",
    make: "Toyota",
    model: "Corolla",
    year: 2015,
    engine: "1.8 L petrol",
    mileage: 109250,
    complaint: "Reduced airflow and hesitation under load",
    service: "Routine service",
    part: "Engine air filter",
    observation:
      "Dust is visible between the pleats in the training scenario. Verify fit and airbox sealing physically.",
  },
  BRAKE_PAD: {
    title: "Visibly worn brake pad",
    make: "Honda",
    model: "Civic",
    year: 2017,
    engine: "2.0 L petrol",
    mileage: 81500,
    complaint: "Front grinding noise when braking",
    service: "Brakes",
    part: "Front brake pad",
    observation:
      "The training scenario describes thin friction material. Measure against the service limit and inspect both sides.",
  },
  BATTERY: {
    title: "Battery terminal corrosion",
    make: "Suzuki",
    model: "Swift",
    year: 2018,
    engine: "1.2 L petrol",
    mileage: 69500,
    complaint: "Intermittent slow cranking",
    service: "Electrical",
    part: "Battery terminal",
    observation:
      "The training scenario describes deposits at the terminal. Confirm connection integrity and record battery test results.",
  },
  FUEL_ECONOMY: {
    title: "Poor fuel economy",
    make: "Toyota",
    model: "Axio",
    year: 2016,
    engine: "1.5 L petrol",
    mileage: 124000,
    complaint: "Fuel consumption increased over three tanks on the same commute",
    service: "Diagnostics",
    part: "Engine intake",
    observation:
      "Tire pressure and fuel trim have not yet been recorded. Obtain baseline measurements before replacing parts.",
  },
  INCOMPLETE_REPAIR: {
    title: "Incomplete repair evidence",
    make: "Honda",
    model: "Fit",
    year: 2015,
    engine: "1.5 L petrol",
    mileage: 101000,
    complaint: "Air filter replacement requested",
    service: "Routine service",
    part: "Engine air filter",
    observation:
      "In the training scenario the installed part and its label are missing from the evidence.",
  },
} as const;
export type Scenario = keyof typeof scenarios;

export const intakeDemos = (["FUEL_ECONOMY", "BRAKE_PAD", "BATTERY"] as const).map(
  (key, index) => {
    const { title, make, model, year, engine, mileage, complaint, observation } =
      scenarios[key];
    return {
      key,
      label: `Demo ${index + 1}`,
      title,
      details: {
        make,
        model,
        year,
        engine,
        mileage,
        complaint,
        observations: observation,
      },
    };
  },
);

export function demoAnalysis(kind: Kind, details: Details, mediaCount: number): Analysis {
  const fixture = Object.values(scenarios).find(
    ({ complaint }) => complaint === details.complaint,
  );
  const note = "Demonstration fixture. No uploaded image was analyzed.";
  if (kind === "PARTS")
    return {
      summary: note,
      limitations: ["This prerecorded example has no image coordinates."],
      components: fixture
        ? [
            {
              name: fixture.part,
              condition: "Example observation",
              severity: "UNKNOWN",
              abnormalities: [fixture.observation],
              observations: [],
              physicalChecks: ["Verify against the vehicle service information."],
              uncertainty: note,
            },
          ]
        : [],
    };
  if (kind === "REPAIR") {
    const sampleHasAllStages = mediaCount >= 3;
    return {
      assessment: sampleHasAllStages ? "MANUAL_REVIEW_REQUIRED" : "EVIDENCE_INCOMPLETE",
      summary: note,
      consistency: sampleHasAllStages
        ? "The reference photos show different components and cannot establish a single repair."
        : "Part consistency is unassessed in this fixture.",
      conditionDifferences: [],
      support: `${mediaCount} image(s) submitted. Confirm repair quality with physical checks.`,
      missingEvidence: [
        "A comparable installed view and legible part label are needed in this example.",
      ],
      additionalPhotos: ["Capture the installed part and its mounting area."],
      limitations: [note],
      annotations: [],
    };
  }
  return {
    summary: fixture?.observation ?? "Example review for a newly opened inspection.",
    causes: [
      {
        title: "Baseline measurements missing",
        rationale: "Compare the reported symptom with actual workshop readings.",
      },
    ],
    checks: [
      {
        title: "Record the baseline check",
        rationale: "A recorded result makes the next review more useful.",
        kind: "MISSING_CHECK",
        priority: "NORMAL",
      },
    ],
    contradictions: [],
    safetyConcerns: [],
    moreInformationRequired: true,
    informationNeeded: ["Recorded measurements and operating conditions."],
  };
}

type DemoPhoto = {
  file: string;
  name: string;
  stage: "PART" | "BEFORE" | "REPLACEMENT" | "AFTER";
};
const airFilter = { file: "dirty-filter.jpg", name: "Dirty filter (reference).jpg" };
export const demoPhotoFixtures: Record<Scenario, DemoPhoto[]> = {
  AIR_FILTER: [
    { ...airFilter, stage: "PART" },
    { ...airFilter, stage: "BEFORE" },
    {
      file: "filter-pair.jpg",
      name: "Filter pair (reference).jpg",
      stage: "REPLACEMENT",
    },
    {
      file: "filter-housing.jpg",
      name: "Filter housing (reference).jpg",
      stage: "AFTER",
    },
  ],
  BRAKE_PAD: [
    {
      file: "brake-pads.jpg",
      name: "Used and new brake pads (reference).jpg",
      stage: "PART",
    },
  ],
  BATTERY: [
    {
      file: "battery-terminal.jpg",
      name: "Battery terminal corrosion (reference).jpg",
      stage: "PART",
    },
  ],
  FUEL_ECONOMY: [],
  INCOMPLETE_REPAIR: [{ ...airFilter, stage: "BEFORE" }],
};

export const partsChangeDemos = {
  AIR_FILTER: {
    label: "Demo 1",
    part: "Engine air filter",
    reason: "Sample replacement of a dirty engine air filter.",
    file: "air-filter",
  },
  WIPER_BLADE: {
    label: "Demo 2",
    part: "Windshield wiper blade",
    reason: "Sample replacement of a worn wiper blade.",
    file: "wiper-blade",
  },
  BATTERY_CLAMP: {
    label: "Demo 3",
    part: "Battery terminal clamp",
    reason: "Sample replacement of a corroded battery terminal clamp.",
    file: "battery-clamp",
  },
} as const;
