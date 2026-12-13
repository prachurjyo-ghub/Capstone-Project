"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  FiActivity,
  FiArrowLeft,
  FiArrowRight,
  FiCamera,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiFileText,
  FiPlus,
  FiPrinter,
  FiRefreshCw,
  FiTool,
} from "react-icons/fi";
import {
  assistantRequest,
  garageServices,
  loadWorkspace,
  type Job,
} from "../workspace-state";
import {
  assistantOverview,
  dateLabel,
  errorText,
  getInspection,
  sessionPath,
  stageLabels,
  type Analysis,
  type AnalyzeRequest,
  type Inspection,
  type IntakeDemo,
  type Operation,
  type Overview,
  type SessionRow,
} from "./assistant-data";
import { PartsChangePanel, PartsChangeReport } from "./parts-change";
import {
  DiagnosticPanel,
  PartsPanel,
  RepairPanel,
  VehicleFields,
  detailLabels,
  readDetails,
} from "./assistant-panels";

type Tab =
  | "Overview"
  | "New inspection"
  | "Inspection history"
  | "Parts inspection"
  | "Repair evidence"
  | "Parts change"
  | "Diagnostic copilot";
const sessionTabs = [
  { label: "Parts inspection", icon: FiCamera },
  { label: "Repair evidence", icon: FiClipboard },
  { label: "Parts change", icon: FiTool },
  { label: "Diagnostic copilot", icon: FiActivity },
] as const;
const metricItems = [
  { key: "active", label: "Active inspections", icon: FiClock },
  { key: "completedRepairs", label: "Completed repairs", icon: FiCheckCircle },
  { key: "pendingChecks", label: "Pending checks", icon: FiClipboard },
  { key: "saved", label: "Saved reports", icon: FiFileText },
] as const;

function SessionList({
  rows,
  open,
  all,
}: {
  rows: SessionRow[];
  open: (id: string) => void;
  all?: () => void;
}) {
  const [filter, setFilter] = useState("");
  const query = filter.toLowerCase().trim();
  const filtered = rows.filter(({ job }) =>
    [job.vehicle, job.registration, job.service].some((text) =>
      text.toLowerCase().includes(query),
    ),
  );
  return (
    <section className="panel assistant-section">
      <div className="assistant-section-title">
        <h2>{all ? "Recent inspections" : "Inspection history"}</h2>
        {all ? (
          <button type="button" className="text-button" onClick={all}>
            View history <FiArrowRight aria-hidden="true" />
          </button>
        ) : (
          <label className="assistant-label">
            Search vehicles
            <input
              type="search"
              value={filter}
              placeholder="Name, plate or service"
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
        )}
      </div>
      {filtered.length ? (
        <ul className="assistant-session-list">
          {filtered.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => open(item.id)}>
                <span className="assistant-row-icon">
                  <FiTool aria-hidden="true" />
                </span>
                <span className="assistant-row-text">
                  <strong>{item.job.vehicle}</strong>
                  <small>
                    {item.demoKey
                      ? "Demo fixture"
                      : item.job.registration || item.job.service}{" "}
                    · {dateLabel(item.updatedAt)}
                  </small>
                </span>
                <span
                  className={`assistant-pill ${item.completedAt ? "none" : "neutral"}`}
                >
                  {item.completedAt ? "Report saved" : "In progress"}
                </span>
                <FiArrowRight
                  className="assistant-row-arrow"
                  aria-hidden="true"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="assistant-placeholder">
          {filter ? "No matching vehicles." : "No inspection sessions yet."}
        </p>
      )}
    </section>
  );
}

function Intake({
  jobs,
  demos,
  busy,
  create,
  cancel,
}: {
  jobs: Job[];
  demos: IntakeDemo[];
  busy: boolean;
  create: (input: unknown, startDiagnostic?: boolean) => void;
  cancel: () => void;
}) {
  const [mode, setMode] = useState<"job" | "walk-in">(
    jobs.length ? "job" : "walk-in",
  );
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const job = jobs.find((item) => item.id === jobId);
  const [demoKey, setDemoKey] = useState<string>();
  const preset =
    mode === "job" && job
      ? demos.find(({ key }) => key === demoKey)
      : undefined;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preset) {
      create({ mode: "job", jobId, details: {}, demo: preset.key }, true);
      return;
    }
    const form = new FormData(event.currentTarget);
    const details = readDetails(form);
    create(
      mode === "job"
        ? { mode, jobId, details }
        : {
            mode,
            details,
            registration: form.get("registration"),
            service: form.get("service"),
          },
    );
  }
  return (
    <section className="panel assistant-section assistant-intake">
      <div className="assistant-section-title">
        <h2>New inspection</h2>
        <button type="button" className="text-button" onClick={cancel}>
          <FiArrowLeft /> Overview
        </button>
      </div>
      <div className="assistant-choice" aria-label="Vehicle intake">
        <button
          className="button secondary"
          type="button"
          aria-pressed={mode === "job"}
          disabled={!jobs.length}
          onClick={() => setMode("job")}
        >
          Use assigned job
        </button>
        <button
          className="button secondary"
          type="button"
          aria-pressed={mode === "walk-in"}
          onClick={() => {
            setMode("walk-in");
            setDemoKey(undefined);
          }}
        >
          Register walk-in vehicle
        </button>
      </div>
      <form className="assistant-form" onSubmit={submit} key={mode}>
        {mode === "job" ? (
          <label className="assistant-label">
            Assigned vehicle
            <select
              value={jobId}
              onChange={(event) => {
                setJobId(event.target.value);
                setDemoKey(undefined);
              }}
              required
            >
              {jobs.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.vehicle} · {item.registration || item.service}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="assistant-fields">
            <label className="assistant-label">
              Registration
              <input name="registration" maxLength={100} />
            </label>
            <label className="assistant-label">
              Service
              <select name="service" defaultValue="Diagnostics">
                {garageServices.map((service) => (
                  <option key={service}>{service}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {mode === "walk-in" ? (
          <VehicleFields required />
        ) : (
          <details
            className="assistant-finding"
            open={preset ? true : undefined}
          >
            <summary>Vehicle details</summary>
            <fieldset className="assistant-intake-fields" disabled={!!preset}>
              <VehicleFields
                key={preset?.key ?? jobId}
                value={preset?.details}
              />
            </fieldset>
          </details>
        )}
        <label className="assistant-label">
          {preset ? "Sample complaint" : "Customer complaint"}
          <textarea
            key={preset?.key ?? job?.id ?? "walk-in"}
            name="complaint"
            defaultValue={
              preset?.details.complaint ?? (mode === "job" ? job?.concern : "")
            }
            readOnly={!!preset}
            required={mode === "walk-in"}
            rows={3}
            maxLength={1500}
          />
        </label>
        {mode === "job" && job && demos.length > 0 && (
          <section
            className="assistant-intake-demos"
            aria-label="Demo inspection data"
          >
            <div className="assistant-section-title">
              <h3>Demo data</h3>
              {preset && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => setDemoKey(undefined)}
                >
                  Clear demo
                </button>
              )}
            </div>
            <div className="assistant-choice assistant-demo-choices">
              {demos.map(({ key, label, title }) => (
                <button
                  key={key}
                  type="button"
                  className="button secondary"
                  aria-pressed={preset?.key === key}
                  disabled={busy}
                  onClick={() => setDemoKey(key)}
                >
                  <strong>{label}</strong>
                  <span>{title}</span>
                </button>
              ))}
            </div>
            <p className="muted">
              {preset
                ? "Start inspection to review this sample with AI."
                : "Choose a sample to start without typing vehicle details."}
            </p>
          </section>
        )}
        <button
          type="submit"
          className="button primary"
          disabled={busy || (mode === "job" && !job)}
        >
          Start inspection <FiArrowRight />
        </button>
      </form>
    </section>
  );
}

function PrintReport({ session }: { session: Inspection }) {
  const reports = session.analyses.filter(
    ({ status }) => status === "COMPLETED",
  );
  const diagnostic = reports.find((item) => item.kind === "DIAGNOSTIC");
  return (
    <article className="assistant-print">
      <h1>PartsArc inspection and repair summary</h1>
      <h2>
        {session.job.vehicle}
        {(session.demoKey || session.intakeDemo) && " · Demo inspection"}
      </h2>
      <p>
        {session.job.registration} · {session.job.service} ·{" "}
        {dateLabel(session.createdAt)}
      </p>
      <p>
        {session.completedAt
          ? `Saved ${dateLabel(session.completedAt)}`
          : "Inspection in progress"}
      </p>
      <dl>
        {(Object.keys(detailLabels) as (keyof typeof detailLabels)[])
          .filter((key) => session.details[key] !== undefined)
          .map((key) => (
            <div key={key}>
              <dt>{detailLabels[key]}</dt>
              <dd>{session.details[key]}</dd>
            </div>
          ))}
      </dl>
      <h2>Parts inspection</h2>
      {session.media
        .filter(({ stage }) => stage === "PART")
        .map((photo) => {
          const analysis = reports.find(
            (item) => item.kind === "PARTS" && item.mediaIds.includes(photo.id),
          );
          return (
            <section key={photo.id}>
              <h3>{photo.name}</h3>
              <p>
                {dateLabel(photo.createdAt)}
                {photo.frameSeconds !== null
                  ? ` · frame ${photo.frameSeconds.toFixed(2)}s`
                  : ""}
              </p>
              {analysis?.result && analysis.kind === "PARTS" && (
                <>
                  <p>
                    {analysis.mock ? "Demo fixture · " : ""}
                    {analysis.result.summary}
                  </p>
                  <ul>
                    {analysis.result.components.map((item, index) => (
                      <li key={index}>
                        {item.name} · {item.condition} · {item.uncertainty}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          );
        })}
      <PartsChangeReport
        sessionId={session.id}
        changes={session.repairs
          .filter(({ partsChange, confirmedAt }) => partsChange && confirmedAt)
          .map((repair) => ({
            ...repair,
            media: session.media.filter(
              ({ repairId }) => repairId === repair.id,
            ),
          }))}
      />
      <h2>Repair evidence</h2>
      {session.repairs
        .filter(({ partsChange }) => !partsChange)
        .map((repair) => {
          const comparison = reports.find(
            (item) => item.kind === "REPAIR" && item.repairId === repair.id,
          );
          return (
            <section key={repair.id}>
              <h3>{repair.part}</h3>
              <p>{repair.reason}</p>
              <p>{repair.notes}</p>
              <p>
                {repair.confirmedAt
                  ? `Mechanic confirmed · ${dateLabel(repair.confirmedAt)}`
                  : "Mechanic confirmation pending"}
              </p>
              {comparison?.kind === "REPAIR" && comparison.result && (
                <p>
                  {comparison.mock ? "Demo fixture · " : ""}
                  {comparison.result.summary}
                </p>
              )}
              <ul>
                {session.media
                  .filter(({ repairId }) => repairId === repair.id)
                  .map((photo) => (
                    <li key={photo.id}>
                      {stageLabels[photo.stage]} · {photo.name} ·{" "}
                      {dateLabel(photo.createdAt)}
                    </li>
                  ))}
              </ul>
            </section>
          );
        })}
      <h2>Diagnostic checks</h2>
      {diagnostic?.kind === "DIAGNOSTIC" && diagnostic.result && (
        <p>
          {diagnostic.mock ? "Demo fixture · " : ""}
          {diagnostic.result.summary}
        </p>
      )}
      <ul>
        {session.checks.map((check) => (
          <li key={check.id}>
            {check.title} · {check.status.toLowerCase()}{" "}
            {check.note && `· ${check.note}`}
          </li>
        ))}
      </ul>
      <p>
        AI observations and recommendations are advisory and require workshop
        review.
      </p>
    </article>
  );
}

export function MechanicAssistant({
  jobs,
  partsChangeJobId,
}: {
  jobs: Job[];
  partsChangeJobId?: string;
}) {
  const [tab, setTab] = useState<Tab>(
    partsChangeJobId ? "Parts change" : "Overview",
  );
  const [overview, setOverview] = useState<Overview>();
  const [session, setSession] = useState<Inspection>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const running = useRef(false);
  const sessionRef = useRef<string | undefined>(undefined);

  const refresh = useCallback(async (id?: string) => {
    const [overview, inspection] = await Promise.all([
      assistantOverview(),
      id ? getInspection(id) : undefined,
    ]);
    if (!mounted.current) return;
    setOverview(overview);
    if (sessionRef.current === id) setSession(inspection);
    return inspection;
  }, []);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    async function load() {
      if (!partsChangeJobId) {
        await refresh();
        return;
      }
      try {
        setBusy("Opening parts change");
        const { id } = await assistantRequest<{ id: string }>(
          "/sessions",
          "POST",
          {
            mode: "job",
            jobId: partsChangeJobId,
            details: {},
          },
        );
        if (disposed) return;
        sessionRef.current = id;
        await refresh(id);
      } finally {
        if (!disposed) setBusy("");
      }
    }
    void load().catch(async (error) => {
      if (disposed) return;
      setError(errorText(error));
      if (partsChangeJobId) {
        sessionRef.current = undefined;
        setTab("Overview");
        await refresh().catch(() => undefined);
      }
    });
    return () => {
      disposed = true;
      mounted.current = false;
    };
  }, [partsChangeJobId, refresh]);

  const processing = session?.analyses.some(
    ({ status }) => status === "PROCESSING",
  );
  useEffect(() => {
    if (!processing || !session) return;
    const id = session.id;
    const interval = window.setInterval(() => {
      if (!running.current) void refresh(id).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [processing, session, refresh]);

  const run: Operation = async (message, task, reload = true) => {
    if (running.current) return false;
    running.current = true;
    setBusy(message);
    setError("");
    setNotice("");
    try {
      await task();
      if (reload) await refresh(sessionRef.current);
      return true;
    } catch (error) {
      if (mounted.current) setError(errorText(error));
      if (reload) await refresh(sessionRef.current).catch(() => undefined);
      return false;
    } finally {
      if (mounted.current) setBusy("");
      running.current = false;
    }
  };

  async function open(id: string) {
    await run(
      "Opening inspection",
      async () => {
        sessionRef.current = id;
        const inspection = await refresh(id);
        setTab(
          inspection?.intakeDemo ? "Diagnostic copilot" : "Parts inspection",
        );
      },
      false,
    );
  }

  function leave(next: Tab) {
    if (busy) return;
    sessionRef.current = undefined;
    setSession(undefined);
    setTab(next);
    setError("");
    setNotice("");
  }

  async function requestAnalysis(id: string, input: AnalyzeRequest) {
    const result = await assistantRequest<Analysis>(
      sessionPath(id) + "/analyses",
      "POST",
      input,
    );
    setNotice(
      result.status === "PROCESSING"
        ? "This analysis is already in progress."
        : result.mock
          ? "Demo result available."
          : "Analysis saved.",
    );
  }

  function create(path: string, input?: unknown, startDiagnostic = false) {
    void run(
      "Opening inspection",
      async () => {
        const { id } = await assistantRequest<{ id: string }>(
          path,
          "POST",
          input,
        );
        sessionRef.current = id;
        await refresh(id);
        setTab(startDiagnostic ? "Diagnostic copilot" : "Parts inspection");
        void loadWorkspace().catch(() => undefined);
        if (startDiagnostic) {
          setBusy("Analyzing demo data");
          await requestAnalysis(id, { kind: "DIAGNOSTIC" });
        }
      },
      startDiagnostic,
    );
  }

  function analyze(input: AnalyzeRequest) {
    if (!session) return;
    const progress = {
      PARTS: "Analyzing selected photo",
      REPAIR: "Comparing repair photos",
      DIAGNOSTIC: "Reviewing saved diagnostic context",
    };
    void run(progress[input.kind], () => requestAnalysis(session.id, input));
  }

  const aiAvailable = overview?.mode === "LIVE" || overview?.mode === "MOCK";
  const openJobs = jobs.filter(
    (job) =>
      (job.status === "Assigned" || job.status === "In progress") &&
      !overview?.sessions.some((session) => session.job.id === job.id),
  );

  return (
    <div className="assistant-workspace">
      <header className="assistant-hero">
        <div>
          <h1>AI Mechanic Assistant</h1>
          <p>
            {session
              ? `${session.job.vehicle} · ${session.intakeDemo || session.demoKey ? "Demo inspection" : session.job.registration || session.job.service}`
              : "Inspect parts, document repairs and review the next diagnostic checks."}
          </p>
        </div>
        {session ? (
          <div className="assistant-actions">
            <button
              className="button banner-button"
              type="button"
              onClick={() => leave("Inspection history")}
              disabled={!!busy}
            >
              <FiArrowLeft /> History
            </button>
            <button
              className="button banner-button"
              type="button"
              onClick={() => window.print()}
            >
              <FiPrinter /> Print summary
            </button>
          </div>
        ) : (
          tab !== "New inspection" && (
            <button
              className="button banner-button"
              type="button"
              onClick={() => leave("New inspection")}
              disabled={!!busy}
            >
              <FiPlus /> New inspection
            </button>
          )
        )}
      </header>

      <p className="assistant-notice">
        Only submit relevant workshop photos and notes. Keep faces, plates and
        contact details out.
      </p>
      {busy && (
        <p className="assistant-progress" role="status">
          <FiRefreshCw /> {busy}…
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}{" "}
          {!overview && (
            <button
              type="button"
              className="text-button"
              onClick={() =>
                void run("Loading workspace", () => refresh(), false)
              }
            >
              Retry
            </button>
          )}
        </p>
      )}
      {notice && (
        <p className="assistant-notice" role="status">
          {notice}
        </p>
      )}
      {!overview && !error && (
        <p className="assistant-placeholder" role="status">
          Loading mechanic assistant…
        </p>
      )}

      {overview && !session && (
        <nav className="assistant-tabs" aria-label="Assistant workspace">
          {(["Overview", "New inspection", "Inspection history"] as const).map(
            (item) => (
              <button
                key={item}
                type="button"
                aria-current={tab === item ? "page" : undefined}
                onClick={() => leave(item)}
              >
                {item}
              </button>
            ),
          )}
        </nav>
      )}
      {overview && tab === "Overview" && (
        <>
          <div className="assistant-metrics" aria-label="Inspection totals">
            {metricItems.map(({ key, label, icon: Icon }) => (
              <article className="panel assistant-metric" key={key}>
                <span className="assistant-row-icon">
                  <Icon aria-hidden="true" />
                </span>
                <strong>{overview.totals[key]}</strong>
                <span>{label}</span>
              </article>
            ))}
          </div>
          <SessionList
            rows={overview.sessions.slice(0, 5)}
            open={(id) => void open(id)}
            all={() => leave("Inspection history")}
          />
          {!!overview.demos.length && (
            <section className="panel assistant-section">
              <h2>Development demo fixtures</h2>
              <div className="assistant-actions">
                {overview.demos.map(({ key, title }) => (
                  <button
                    className="button secondary"
                    type="button"
                    key={key}
                    disabled={!!busy}
                    onClick={() => create("/demos/" + key)}
                  >
                    {title}
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {overview && tab === "New inspection" && (
        <Intake
          jobs={openJobs}
          demos={overview.intakeDemos ?? []}
          busy={!!busy}
          create={(input, startDiagnostic) =>
            create("/sessions", input, startDiagnostic)
          }
          cancel={() => leave("Overview")}
        />
      )}
      {overview && tab === "Inspection history" && (
        <SessionList rows={overview.sessions} open={(id) => void open(id)} />
      )}
      {session && (
        <>
          <div className="assistant-session-bar">
            <nav className="assistant-tabs" aria-label="Inspection sections">
              {sessionTabs.map(({ label, icon: Icon }) => (
                <button
                  type="button"
                  key={label}
                  aria-current={tab === label ? "page" : undefined}
                  onClick={() => setTab(label)}
                >
                  <Icon aria-hidden="true" /> {label}
                </button>
              ))}
            </nav>
            <button
              type="button"
              className="button secondary"
              disabled={!!busy || processing}
              onClick={() =>
                void run(
                  session.completedAt
                    ? "Reopening inspection"
                    : "Saving report",
                  () =>
                    assistantRequest(sessionPath(session.id), "PATCH", {
                      version: session.version,
                      completed: !session.completedAt,
                    }),
                )
              }
            >
              {session.completedAt
                ? "Reopen inspection"
                : "Mark complete & save report"}
            </button>
          </div>
          {tab === "Parts inspection" && (
            <PartsPanel
              key={session.id}
              session={session}
              busy={busy}
              run={run}
              analyze={analyze}
              aiAvailable={aiAvailable}
            />
          )}
          {tab === "Repair evidence" && (
            <RepairPanel
              key={session.id}
              session={session}
              busy={busy}
              run={run}
              analyze={analyze}
              aiAvailable={aiAvailable}
            />
          )}
          {tab === "Parts change" && (
            <PartsChangePanel
              key={session.id}
              session={session}
              demos={overview?.partsChangeDemos ?? []}
              busy={busy}
              run={run}
            />
          )}
          {tab === "Diagnostic copilot" && (
            <DiagnosticPanel
              key={session.id}
              session={session}
              busy={busy}
              run={run}
              analyze={analyze}
              aiAvailable={aiAvailable}
              references={overview?.references ?? []}
            />
          )}
          <PrintReport session={session} />
        </>
      )}
    </div>
  );
}
