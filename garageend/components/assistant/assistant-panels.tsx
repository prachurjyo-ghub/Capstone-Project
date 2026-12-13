"use client";

import { useState, type FormEvent } from "react";
import {
  FiActivity,
  FiCamera,
  FiCheck,
  FiClipboard,
  FiPlus,
} from "react-icons/fi";
import { assistantRequest } from "../workspace-state";
import {
  dateLabel,
  sessionPath,
  stageLabels,
  uploadAssistantMedia,
  type Analysis,
  type AnalyzeRequest,
  type Check,
  type Details,
  type Inspection,
  type Operation,
  type Recommendation,
  type Reference,
  type Repair,
  type Stage,
} from "./assistant-data";
import {
  PhotoPreview,
  UploadControls,
  useMediaUrl,
  VideoFrames,
} from "./assistant-media";

type PanelProps = {
  session: Inspection;
  busy: string;
  run: Operation;
  aiAvailable: boolean;
  analyze: (input: AnalyzeRequest) => void;
};
const labels = {
  EVIDENCE_INCOMPLETE: "Evidence incomplete",
  VISUALLY_CONSISTENT: "Visually consistent",
  MANUAL_REVIEW_REQUIRED: "Manual review required",
};
const repairStages = ["BEFORE", "REPLACEMENT", "AFTER"] as const;
const numericFields = ["year", "mileage"] as const;
export const detailLabels: Record<keyof Details, string> = {
  make: "Make",
  model: "Model",
  year: "Model year",
  engine: "Engine",
  mileage: "Mileage (km)",
  complaint: "Customer complaint",
  symptoms: "Symptoms",
  observations: "Mechanic observations",
  obd: "OBD-II codes",
  history: "Relevant repair history",
};

export function readDetails(form: FormData): Details {
  const keys = Object.keys(detailLabels) as (keyof Details)[];
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = String(form.get(key) ?? "").trim();
      if (!value) return [];
      return [
        [
          key,
          numericFields.some((field) => field === key) ? Number(value) : value,
        ],
      ];
    }),
  );
}

export function VehicleFields({
  value = {},
  required = false,
}: {
  value?: Details;
  required?: boolean;
}) {
  return (
    <div className="assistant-fields">
      <label className="assistant-label">
        Make
        <input
          name="make"
          defaultValue={value.make}
          required={required}
          maxLength={80}
        />
      </label>
      <label className="assistant-label">
        Model
        <input
          name="model"
          defaultValue={value.model}
          required={required}
          maxLength={80}
        />
      </label>
      <label className="assistant-label">
        Model year
        <input
          name="year"
          type="number"
          min={1886}
          max={2100}
          defaultValue={value.year}
        />
      </label>
      <label className="assistant-label">
        Engine
        <input
          name="engine"
          defaultValue={value.engine}
          maxLength={100}
          placeholder="e.g. 1.5 L petrol"
        />
      </label>
      <label className="assistant-label">
        Mileage (km)
        <input
          name="mileage"
          type="number"
          min={0}
          max={2_000_000}
          defaultValue={value.mileage}
        />
      </label>
    </div>
  );
}

function Bullets({ heading, values }: { heading: string; values: string[] }) {
  return values.length ? (
    <div className="assistant-bullets">
      <h4>{heading}</h4>
      <ul>
        {values.map((value, index) => (
          <li key={index}>{value}</li>
        ))}
      </ul>
    </div>
  ) : null;
}
export function AnalysisMeta({ value }: { value: Analysis }) {
  if (value.status === "PROCESSING")
    return (
      <p className="assistant-notice" role="status">
        Analysis in progress. The saved result will appear here.
      </p>
    );
  if (value.status === "FAILED")
    return (
      <p className="assistant-notice warning">
        {value.errorCode === "ASSISTANT_QUOTA"
          ? "Gemini quota reached. Try again in about a minute."
          : "Analysis did not finish. You can retry."}
      </p>
    );
  return (
    <p
      className={
        value.mock ? "assistant-notice warning" : "assistant-result-meta"
      }
    >
      {value.mock ? "Demo fixture · no Gemini inference" : value.model}{" "}
      {value.completedAt && `· ${dateLabel(value.completedAt)}`}
    </p>
  );
}

export function findAnalysis(
  session: Inspection,
  match: (item: Analysis) => boolean,
) {
  return session.analyses.find(match);
}

function PhotoThumb({
  id,
  photo,
  selected,
  onClick,
}: {
  id: string;
  photo: Inspection["media"][number];
  selected: boolean;
  onClick: () => void;
}) {
  const view = useMediaUrl(id, photo.id);
  const thumbnail = view?.url ? (
    // Private thumbnails need the authenticated blob URL.
    <img src={view.url} alt="" /> // eslint-disable-line @next/next/no-img-element
  ) : (
    <FiCamera aria-hidden="true" />
  );
  return (
    <button
      type="button"
      className="assistant-thumb"
      aria-pressed={selected}
      onClick={onClick}
    >
      {thumbnail}
      <span>{photo.name}</span>
    </button>
  );
}

export function PartsPanel({
  session,
  busy,
  run,
  aiAvailable,
  analyze,
}: PanelProps) {
  const [selected, setSelected] = useState("");
  const [region, setRegion] = useState<number>();
  const photos = session.media.filter(({ stage }) => stage === "PART");
  const current = photos.find(({ id }) => id === selected) ?? photos[0];
  const analysis = findAnalysis(
    session,
    (item) =>
      item.kind === "PARTS" && item.mediaIds.includes(current?.id ?? ""),
  );
  const result = analysis?.kind === "PARTS" ? analysis.result : null;
  const regions = result?.components.map((component) => ({
    label: component.name,
    box: component.box,
  }));
  const active = !session.completedAt;
  const analyzedIds = new Set(
    session.analyses.flatMap((item) =>
      item.kind === "PARTS" && item.status !== "FAILED" ? item.mediaIds : [],
    ),
  );
  const pendingPhotos = photos
    .filter(({ id }) => !analyzedIds.has(id))
    .slice(0, 6);
  function analyzePending() {
    void run(`Analyzing ${pendingPhotos.length} photos`, async () => {
      for (const photo of pendingPhotos) {
        await assistantRequest(sessionPath(session.id) + "/analyses", "POST", {
          kind: "PARTS",
          mediaId: photo.id,
        });
      }
    });
  }

  return (
    <div className="assistant-flow">
      <section className="panel assistant-section">
        <div className="assistant-section-title">
          <div>
            <h2>
              <FiCamera /> Parts inspection
            </h2>
            <p>
              Capture close, well-lit photos of the component and its mounting
              area.
            </p>
          </div>
          <span className="assistant-pill neutral">{photos.length} photos</span>
        </div>
        {active && (
          <UploadControls
            label="Upload photos"
            disabled={!!busy}
            onFiles={(files, capturedAt) => {
              void run("Saving original photos", async () => {
                for (const file of files) {
                  const photo = await uploadAssistantMedia(
                    session.id,
                    "PART",
                    file,
                    capturedAt ? { capturedAt } : {},
                  );
                  setSelected(photo.id);
                }
              });
            }}
          />
        )}
        {active && aiAvailable && pendingPhotos.length > 1 && (
          <button
            type="button"
            className="button secondary"
            disabled={!!busy}
            onClick={analyzePending}
          >
            Analyze {pendingPhotos.length} pending photos
          </button>
        )}
        {photos.length ? (
          <div
            className="assistant-gallery"
            aria-label="Inspection photo gallery"
          >
            {photos.map((photo) => (
              <PhotoThumb
                key={photo.id}
                id={session.id}
                photo={photo}
                selected={current?.id === photo.id}
                onClick={() => {
                  setSelected(photo.id);
                  setRegion(undefined);
                }}
              />
            ))}
          </div>
        ) : (
          <div className="assistant-placeholder">
            <FiCamera /> Add a photo or capture a frame to start a parts
            inspection.
          </div>
        )}
      </section>
      <VideoFrames session={session} active={active} busy={busy} run={run} />
      {current && (
        <div className="assistant-photo-detail">
          <section className="panel assistant-section">
            <div className="assistant-section-title">
              <h2>Selected photo</h2>
              {active && (
                <button
                  type="button"
                  className="button primary"
                  disabled={
                    !!busy || !aiAvailable || analysis?.status === "PROCESSING"
                  }
                  onClick={() =>
                    analyze({ kind: "PARTS", mediaId: current.id })
                  }
                >
                  {analysis?.status === "FAILED"
                    ? "Retry analysis"
                    : analysis?.result
                      ? "Analyze again"
                      : "Analyze photo"}
                </button>
              )}
            </div>
            <PhotoPreview
              key={current.id}
              sessionId={session.id}
              photo={current}
              regions={regions}
              selected={region}
              select={setRegion}
              crops
            />
          </section>
          <section className="panel assistant-section">
            <h2>Visual findings</h2>
            {analysis && <AnalysisMeta value={analysis} />}
            {result ? (
              <>
                <p>{result.summary}</p>
                {!!result.limitations.length && (
                  <Bullets
                    heading="Image limitations"
                    values={result.limitations}
                  />
                )}
                {result.components.map((component, index) => (
                  <details
                    key={`${analysis?.id}-${index}-${region === index}`}
                    className="assistant-finding"
                    open={region === index || undefined}
                  >
                    <summary>
                      <strong>{component.name}</strong>
                      <span
                        className={`assistant-pill ${component.severity.toLowerCase()}`}
                      >
                        {component.severity}
                      </span>
                    </summary>
                    <p>{component.condition}</p>
                    <Bullets
                      heading="Abnormalities"
                      values={component.abnormalities}
                    />
                    <Bullets
                      heading="Visible observations"
                      values={component.observations}
                    />
                    <Bullets
                      heading="Physical checks"
                      values={component.physicalChecks}
                    />
                    <p className="muted">{component.uncertainty}</p>
                  </details>
                ))}
                {!result.components.length && (
                  <p className="muted">
                    No identifiable component was returned for this photo.
                  </p>
                )}
              </>
            ) : (
              <p className="muted">
                {aiAvailable
                  ? "Run analysis to view observations and suggested physical checks."
                  : "Photo saved for manual review."}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function RepairCard({ repair, panel }: { repair: Repair; panel: PanelProps }) {
  const { session, busy, run, aiAvailable, analyze } = panel;
  const photos = session.media.filter(({ repairId }) => repairId === repair.id);
  const saved = findAnalysis(
    session,
    (item) => item.kind === "REPAIR" && item.repairId === repair.id,
  );
  const coversCurrentEvidence =
    saved &&
    photos.length === saved.mediaIds.length &&
    photos.every((photo) => saved.mediaIds.includes(photo.id));
  const result = saved?.kind === "REPAIR" ? saved.result : null;
  const assessment = repair.confirmedAt
    ? "Mechanic confirmed"
    : coversCurrentEvidence && result
      ? labels[result.assessment]
      : !photos.length
        ? "Evidence pending"
        : repairStages.every((stage) =>
              photos.some((photo) => photo.stage === stage),
            )
          ? "Manual review required"
          : "Evidence incomplete";
  const active = !session.completedAt && !repair.confirmedAt;
  const complete =
    photos.some(({ stage }) => stage === "BEFORE") &&
    photos.some(({ stage }) => stage === "AFTER");

  function upload(stage: Stage, files: File[], capturedAt?: string) {
    void run(`Saving ${stageLabels[stage].toLowerCase()} photos`, async () => {
      for (const file of files)
        await uploadAssistantMedia(session.id, stage, file, {
          repairId: repair.id,
          ...(capturedAt && { capturedAt }),
        });
    });
  }
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run("Saving mechanic confirmation", () =>
      assistantRequest(
        sessionPath(session.id) + `/repairs/${repair.id}/confirm`,
        "POST",
        { notes: fields.get("notes") },
      ),
    );
  }

  return (
    <article className="panel assistant-section assistant-repair">
      <div className="assistant-section-title">
        <div>
          <h3>{repair.part}</h3>
          <p>{dateLabel(repair.createdAt)}</p>
        </div>
        <span
          className={`assistant-pill ${repair.confirmedAt ? "none" : "neutral"}`}
        >
          {assessment}
        </span>
      </div>
      <p>{repair.reason}</p>
      {repair.notes && (
        <p>
          <strong>Mechanic notes</strong> {repair.notes}
        </p>
      )}
      <div className="assistant-comparison">
        {repairStages.map((stage) => (
          <section key={stage} className="assistant-repair-stage">
            <h4>{stageLabels[stage]}</h4>
            {photos
              .filter((photo) => photo.stage === stage)
              .map((photo) => (
                <PhotoPreview
                  key={photo.id}
                  sessionId={session.id}
                  photo={photo}
                  regions={result?.annotations.filter(
                    ({ mediaId }) => mediaId === photo.id,
                  )}
                />
              ))}
            {!photos.some((photo) => photo.stage === stage) && (
              <div className="assistant-placeholder">
                <FiCamera /> No photo
              </div>
            )}
            {active && (
              <UploadControls
                label="Upload"
                disabled={
                  !!busy ||
                  photos.filter((photo) => photo.stage === stage).length >= 2
                }
                onFiles={(files, capturedAt) =>
                  upload(stage, files, capturedAt)
                }
              />
            )}
          </section>
        ))}
      </div>

      {!session.completedAt && (
        <button
          type="button"
          className="button primary"
          disabled={
            !!busy ||
            !aiAvailable ||
            !photos.length ||
            saved?.status === "PROCESSING"
          }
          onClick={() => analyze({ kind: "REPAIR", repairId: repair.id })}
        >
          {saved?.status === "FAILED"
            ? "Retry comparison"
            : result && coversCurrentEvidence
              ? "View saved comparison"
              : "Compare evidence"}
        </button>
      )}
      {saved && <AnalysisMeta value={saved} />}
      {result && (
        <div className="assistant-evidence-review">
          {!coversCurrentEvidence && (
            <p className="assistant-notice warning">
              The photos have changed since this comparison. Compare again for
              an updated result.
            </p>
          )}
          <p>{result.summary}</p>
          <p>{result.consistency}</p>
          <p>{result.support}</p>
          <div className="assistant-results-grid">
            <Bullets
              heading="Visible differences"
              values={result.conditionDifferences}
            />
            <Bullets
              heading="Missing evidence"
              values={result.missingEvidence}
            />
            <Bullets
              heading="Additional photos"
              values={result.additionalPhotos}
            />
            <Bullets heading="Assessment limits" values={result.limitations} />
          </div>
        </div>
      )}
      <p className="muted">
        Photos support visual review. Record physical checks before confirming
        the work.
      </p>
      {repair.confirmedAt && (
        <p className="assistant-confirmed">
          <FiCheck /> Mechanic confirmed · {dateLabel(repair.confirmedAt)}
        </p>
      )}
      {active && complete && (
        <form className="assistant-inline-form" onSubmit={confirm}>
          <label className="assistant-label">
            Confirmation notes
            <textarea
              name="notes"
              required
              rows={2}
              maxLength={2000}
              defaultValue={repair.notes}
              placeholder="Record what you checked in person"
            />
          </label>
          <button className="button secondary" type="submit" disabled={!!busy}>
            Confirm repair
          </button>
        </form>
      )}
    </article>
  );
}

export function RepairPanel(props: PanelProps) {
  const { session, busy, run } = props;
  const repairs = session.repairs.filter((repair) => !repair.partsChange);
  const [showForm, setShowForm] = useState(false);
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run("Recording repair activity", () =>
      assistantRequest(
        sessionPath(session.id) + "/repairs",
        "POST",
        Object.fromEntries(data),
      ),
    ).then((saved) => {
      if (saved) setShowForm(false);
    });
  }
  return (
    <div className="assistant-flow">
      <section className="panel assistant-section">
        <div className="assistant-section-title">
          <div>
            <h2>
              <FiClipboard /> Repair evidence
            </h2>
            <p>
              Keep before, replacement and installed views together for each
              activity.
            </p>
          </div>
          {!session.completedAt && (
            <button
              className="button primary"
              type="button"
              onClick={() => setShowForm(!showForm)}
            >
              <FiPlus /> Add repair
            </button>
          )}
        </div>
        {showForm && (
          <form className="assistant-form" onSubmit={create}>
            <label className="assistant-label">
              Part name
              <input name="part" required maxLength={100} />
            </label>
            <label className="assistant-label">
              Reason for repair or replacement
              <textarea name="reason" required maxLength={1200} rows={2} />
            </label>
            <label className="assistant-label">
              Mechanic notes
              <textarea name="notes" maxLength={2000} rows={2} />
            </label>
            <button className="button primary" type="submit" disabled={!!busy}>
              Save repair activity
            </button>
          </form>
        )}
        {!repairs.length && !showForm && (
          <div className="assistant-placeholder">
            No repair activity has been recorded.
          </div>
        )}
      </section>
      {repairs.map((repair) => (
        <RepairCard key={repair.id} repair={repair} panel={props} />
      ))}
    </div>
  );
}

function makeCheckId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function CheckForm({
  check,
  recommendation,
  active,
  busy,
  save,
}: {
  check?: Check;
  recommendation?: Recommendation;
  active: boolean;
  busy: string;
  save: (
    value: Pick<Check, "id" | "title" | "note" | "status">,
  ) => Promise<boolean>;
}) {
  const [status, setStatus] = useState<Check["status"]>(
    check?.status ?? "PENDING",
  );
  const [note, setNote] = useState(check?.note ?? "");
  const title = check?.title ?? recommendation?.title;
  return (
    <form
      className="assistant-finding assistant-check"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void save({
          id: check?.id ?? makeCheckId(),
          title: title ?? String(data.get("title")),
          note,
          status,
        });
      }}
    >
      {title ? (
        <div className="assistant-section-title">
          <strong>{title}</strong>
          {recommendation && (
            <span
              className={`assistant-pill ${recommendation.priority.toLowerCase()}`}
            >
              {recommendation.priority}
            </span>
          )}
        </div>
      ) : (
        <label className="assistant-label">
          Check
          <input
            name="title"
            required
            maxLength={250}
            placeholder="e.g. Record battery voltage"
          />
        </label>
      )}
      {recommendation && (
        <p>
          {recommendation.kind === "MISSING_CHECK"
            ? "Missing check"
            : "Next test"}{" "}
          · {recommendation.rationale}
        </p>
      )}
      {active ? (
        <>
          <div className="assistant-inline-form">
            <label className="assistant-label">
              Status
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as Check["status"])
                }
              >
                <option value="PENDING">Pending</option>
                <option value="COMPLETED">Completed</option>
                <option value="DISMISSED">Dismissed</option>
              </select>
            </label>
            <label className="assistant-label">
              {status === "DISMISSED" ? "Reason for dismissal" : "Findings"}
              <textarea
                rows={2}
                required={status !== "PENDING"}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={1500}
              />
            </label>
          </div>
          <button type="submit" className="button secondary" disabled={!!busy}>
            {check ? "Save check" : "Add to checklist"}
          </button>
        </>
      ) : (
        <p className="muted">
          {check?.status}
          {check?.note ? ` · ${check.note}` : ""}
        </p>
      )}
    </form>
  );
}

export function DiagnosticPanel({
  session,
  busy,
  run,
  aiAvailable,
  analyze,
  references,
}: PanelProps & { references: Reference[] }) {
  const [manual, setManual] = useState(false);
  const active = !session.completedAt;
  const saved = findAnalysis(session, (item) => item.kind === "DIAGNOSTIC");
  const result = saved?.kind === "DIAGNOSTIC" ? saved.result : null;
  const normalized = (value: string) => value.trim().toLowerCase();
  const untracked =
    result?.checks.filter(
      ({ title }) =>
        !session.checks.some(
          (check) => normalized(check.title) === normalized(title),
        ),
    ) ?? [];

  function saveContext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = readDetails(new FormData(event.currentTarget));
    void run("Saving diagnostic context", () =>
      assistantRequest(sessionPath(session.id), "PATCH", {
        version: session.version,
        details: values,
      }),
    );
  }
  function saveCheck(value: Pick<Check, "id" | "title" | "note" | "status">) {
    return run("Saving diagnostic check", () =>
      assistantRequest(sessionPath(session.id) + "/checks", "PUT", {
        ...value,
        version: session.version,
      }),
    );
  }

  return (
    <div className="assistant-flow">
      <section className="panel assistant-section">
        <div className="assistant-section-title">
          <div>
            <h2>
              <FiActivity /> Diagnostic copilot
            </h2>
            <p>
              Review saved workshop findings and measurements. Suggested causes
              require mechanic confirmation.
            </p>
          </div>
          {active && (
            <button
              type="button"
              className="button primary"
              disabled={
                !!busy || !aiAvailable || saved?.status === "PROCESSING"
              }
              onClick={() => analyze({ kind: "DIAGNOSTIC" })}
            >
              {saved ? "Request fresh review" : "Review saved context"}
            </button>
          )}
        </div>
        <details open={!saved || undefined} className="assistant-finding">
          <summary>Vehicle and diagnostic context</summary>
          <form
            className="assistant-form"
            key={session.version}
            onSubmit={saveContext}
          >
            <fieldset disabled={!active || !!busy}>
              <VehicleFields value={session.details} />
              {(
                [
                  "complaint",
                  "symptoms",
                  "observations",
                  "obd",
                  "history",
                ] as const
              ).map((key) => (
                <label className="assistant-label" key={key}>
                  {detailLabels[key]}
                  <textarea
                    name={key}
                    rows={2}
                    maxLength={
                      {
                        complaint: 1500,
                        symptoms: 1500,
                        observations: 2500,
                        obd: 400,
                        history: 2000,
                      }[key]
                    }
                    defaultValue={
                      session.details[key] ??
                      (key === "complaint" ? session.job.concern : "")
                    }
                  />
                </label>
              ))}
              {active && (
                <button className="button secondary" type="submit">
                  Save context
                </button>
              )}
            </fieldset>
          </form>
        </details>
        {saved && <AnalysisMeta value={saved} />}
        {result && (
          <>
            <p>{result.summary}</p>
            {!!result.causes.length && (
              <div className="assistant-bullets">
                <h4>Plausible causes</h4>
                <ul>
                  {result.causes.map((cause, index) => (
                    <li key={index}>
                      <strong>{cause.title}</strong> · {cause.rationale}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="assistant-results-grid">
              <Bullets
                heading="Contradictory or insufficient findings"
                values={result.contradictions}
              />
              <Bullets
                heading="Safety concerns"
                values={result.safetyConcerns}
              />
              <Bullets
                heading="Additional information needed"
                values={result.informationNeeded}
              />
            </div>
            {result.moreInformationRequired &&
              !result.informationNeeded.length && (
                <p className="muted">
                  Additional information is needed for this review.
                </p>
              )}
          </>
        )}
      </section>
      <section className="panel assistant-section">
        <div className="assistant-section-title">
          <h2>Diagnostic checklist</h2>
          {active && (
            <button
              type="button"
              className="button secondary"
              onClick={() => setManual(!manual)}
            >
              <FiPlus /> Add check
            </button>
          )}
        </div>
        {manual && (
          <CheckForm
            active={active}
            busy={busy}
            save={async (value) => {
              const saved = await saveCheck(value);
              if (saved) setManual(false);
              return saved;
            }}
          />
        )}
        {!session.checks.length && !untracked.length && !manual && (
          <p className="muted">
            Add a manual check or request a review of the saved context.
          </p>
        )}
        {session.checks.map((check) => (
          <CheckForm
            key={check.id + check.updatedAt}
            check={check}
            active={active}
            busy={busy}
            save={saveCheck}
          />
        ))}
        {untracked.map((recommendation, index) => (
          <CheckForm
            key={`${saved?.id}-${index}`}
            recommendation={recommendation}
            active={active}
            busy={busy}
            save={saveCheck}
          />
        ))}
      </section>
      <details className="panel assistant-section">
        <summary>Diagnostic references</summary>
        <div className="assistant-reference-grid">
          {references.map((reference) => (
            <article key={reference.topic} className="assistant-finding">
              <strong>{reference.topic}</strong>
              <p>{reference.check}</p>
              <a
                className="text-button"
                href={reference.url}
                target="_blank"
                rel="noreferrer"
              >
                {reference.publisher} reference
              </a>
            </article>
          ))}
        </div>
      </details>
    </div>
  );
}
