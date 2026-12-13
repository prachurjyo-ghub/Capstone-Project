"use client";

import { useState, type FormEvent } from "react";
import { FiCamera, FiPlus } from "react-icons/fi";
import {
  assistantRequest,
  loadWorkspace,
  type PartsChangeSummary,
} from "../workspace-state";
import {
  sessionPath,
  uploadAssistantMedia,
  type Inspection,
  type Operation,
  type PartsChangeDemo,
} from "./assistant-data";
import { UploadControls, useMediaUrl } from "./assistant-media";

const slots = [
  { stage: "BEFORE", label: "Old and new parts side by side" },
  { stage: "AFTER", label: "New part installed" },
] as const;

function EvidencePhoto({
  id,
  label,
  sessionId = "",
  jobId,
}: {
  id: string;
  label: string;
  sessionId?: string;
  jobId?: string;
}) {
  const photo = useMediaUrl(
    sessionId,
    id,
    jobId,
    jobId ? "parts-change-photos" : undefined,
  );
  if (photo?.error)
    return (
      <p className="form-error" role="alert">
        {photo.error}
      </p>
    );
  if (!photo?.url)
    return (
      <p className="muted" role="status">
        Loading photo…
      </p>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Authenticated evidence is served as a browser blob URL.
    <img className="parts-change-photo" src={photo.url} alt={label} />
  );
}

export function PartsChangeReport({
  changes,
  sessionId,
  jobId,
}: {
  changes?: Omit<PartsChangeSummary, "confirmedAt">[];
  sessionId?: string;
  jobId?: string;
}) {
  if (!changes?.length) return null;
  return (
    <section className="parts-change-report" aria-label="Parts change">
      <h3>Parts change</h3>
      {changes.map((change) => (
        <article className="parts-change-report-entry" key={change.id}>
          <div className="assistant-section-title">
            <h4>{change.part}</h4>
            {change.partsChangeDemo && (
              <span className="assistant-pill neutral">Demo sample</span>
            )}
          </div>
          {change.reason && <p>{change.reason}</p>}
          {change.notes && <p>{change.notes}</p>}
          <div className="parts-change-photos">
            {slots.map(({ stage, label }) => {
              const photo = change.media.find((item) => item.stage === stage);
              return (
                photo && (
                  <figure key={stage}>
                    <EvidencePhoto
                      id={photo.id}
                      label={label}
                      sessionId={sessionId}
                      jobId={jobId}
                    />
                    <figcaption>{label}</figcaption>
                  </figure>
                )
              );
            })}
          </div>
        </article>
      ))}
    </section>
  );
}

export function PartsChangePanel({
  session,
  demos,
  run,
  busy,
}: {
  session: Inspection;
  demos: PartsChangeDemo[];
  run: Operation;
  busy: string;
}) {
  const [adding, setAdding] = useState(false);
  const repairs = session.repairs.filter(({ partsChange }) => partsChange);
  const saved = repairs
    .filter(({ confirmedAt }) => confirmedAt)
    .map((repair) => ({
      ...repair,
      media: session.media.filter(({ repairId }) => repairId === repair.id),
    }));
  const drafts = repairs.filter(({ confirmedAt }) => !confirmedAt);
  const path = sessionPath(session.id) + "/repairs";

  async function addPart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (
      await run("Adding part", () =>
        assistantRequest(path, "POST", {
          part: fields.get("part"),
          reason: fields.get("reason"),
          partsChange: true,
        }),
      )
    )
      setAdding(false);
  }

  return (
    <div className="assistant-flow">
      <section className="panel assistant-section">
        <div className="assistant-section-title">
          <div>
            <h2>Parts change</h2>
            <p>
              Save a photo of the old and new parts together, then a photo after
              installation.
            </p>
          </div>
          {!session.completedAt && (
            <button
              type="button"
              className="button primary"
              disabled={!!busy}
              onClick={() => setAdding((current) => !current)}
            >
              <FiPlus aria-hidden="true" /> Add part
            </button>
          )}
        </div>
        {adding && !session.completedAt && (
          <form
            className="assistant-form"
            onSubmit={(event) => void addPart(event)}
          >
            <label className="assistant-label">
              Part name
              <input
                name="part"
                placeholder="e.g. Engine air filter"
                required
                maxLength={100}
              />
            </label>
            <label className="assistant-label">
              What changed (optional)
              <input
                name="reason"
                placeholder="e.g. Replaced the clogged filter"
                maxLength={1200}
              />
            </label>
            <button
              type="submit"
              className="button secondary"
              disabled={!!busy}
            >
              Add photos
            </button>
          </form>
        )}
        {!session.completedAt && demos.length > 0 && (
          <div
            className="assistant-intake-demos"
            aria-label="Parts change demos"
          >
            <h3>Demo data</h3>
            <div className="assistant-choice assistant-demo-choices">
              {demos.map(({ key, label, part }) => {
                const loaded = repairs.some(
                  ({ partsChangeDemo }) => partsChangeDemo === key,
                );
                return (
                  <button
                    type="button"
                    key={key}
                    className="button secondary"
                    disabled={!!busy || loaded}
                    onClick={() =>
                      void run("Loading demo photos", () =>
                        assistantRequest(
                          sessionPath(session.id) +
                            "/parts-change-demos/" +
                            encodeURIComponent(key),
                          "POST",
                        ),
                      )
                    }
                  >
                    <strong>{label}</strong>
                    <span>{loaded ? `${part} · Loaded` : part}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {!repairs.length && !adding && (
          <p className="muted">No parts changes recorded.</p>
        )}
      </section>
      {drafts.map((repair) => {
        const photos = session.media.filter(
          ({ repairId }) => repairId === repair.id,
        );
        const ready = slots.every(({ stage }) =>
          photos.some((item) => item.stage === stage),
        );
        return (
          <article className="panel assistant-section" key={repair.id}>
            <div>
              <div className="assistant-section-title">
                <h3>{repair.part}</h3>
                {repair.partsChangeDemo && (
                  <span className="assistant-pill neutral">Demo sample</span>
                )}
              </div>
              {repair.reason && <p>{repair.reason}</p>}
            </div>
            <div className="parts-change-photos">
              {slots.map(({ stage, label }) => {
                const photo = photos.find((item) => item.stage === stage);
                return (
                  <section className="assistant-repair-stage" key={stage}>
                    <h4>{label}</h4>
                    {photo ? (
                      <EvidencePhoto
                        id={photo.id}
                        label={label}
                        sessionId={session.id}
                      />
                    ) : (
                      <div className="assistant-placeholder">
                        <FiCamera aria-hidden="true" /> No photo
                      </div>
                    )}
                    {!session.completedAt && !repair.partsChangeDemo && (
                      <UploadControls
                        label={photo ? "Replace photo" : "Upload photo"}
                        multiple={false}
                        disabled={!!busy}
                        onFiles={([file], capturedAt) => {
                          if (file)
                            void run("Saving photo", () =>
                              uploadAssistantMedia(session.id, stage, file, {
                                repairId: repair.id,
                                ...(capturedAt && { capturedAt }),
                              }),
                            );
                        }}
                      />
                    )}
                  </section>
                );
              })}
            </div>
            {!session.completedAt && (
              <button
                type="button"
                className="button primary"
                disabled={!!busy || !ready}
                onClick={() =>
                  void run("Saving parts change", async () => {
                    await assistantRequest(
                      path + `/${repair.id}/confirm`,
                      "POST",
                      {},
                    );
                    await loadWorkspace().catch(() => undefined);
                  })
                }
              >
                Save to report
              </button>
            )}
          </article>
        );
      })}
      {saved.length > 0 && (
        <section className="panel assistant-section">
          <PartsChangeReport sessionId={session.id} changes={saved} />
        </section>
      )}
    </div>
  );
}
