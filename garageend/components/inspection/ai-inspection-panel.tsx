"use client";

import { useEffect, useMemo, useState } from "react";
import { FiCheck, FiCpu, FiEye, FiEyeOff, FiPlay, FiPrinter, FiX } from "react-icons/fi";
import { aiModels, evidenceObjectUrl, inspectEvidence, reviewAiFinding, type AiModel, type Job } from "../workspace-state";

const angles = [
  ["front", "Front view"], ["rear", "Rear view"], ["left", "Left side"], ["right", "Right side"],
  ["front-left-tyre", "Front-left tyre"], ["front-right-tyre", "Front-right tyre"],
  ["rear-left-tyre", "Rear-left tyre"], ["rear-right-tyre", "Rear-right tyre"],
  ["underbody", "Underbody"], ["close-up", "Damage close-up"], ["unspecified", "Unspecified"],
] as const;

export function AiInspectionPanel({ job, editable }: { job: Job; editable: boolean }) {
  const photos = job.report?.evidence.filter((file) => file.kind === "photo") ?? [];
  const [models, setModels] = useState<AiModel[]>([]);
  const [serviceWarning, setServiceWarning] = useState("");
  const [fileId, setFileId] = useState("");
  const [model, setModel] = useState<AiModel["name"]>("damage");
  const [angle, setAngle] = useState("front");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [correcting, setCorrecting] = useState("");
  const [correctedLabel, setCorrectedLabel] = useState("");
  const selectedFile = photos.find((file) => file.id === fileId) ?? photos[0];
  const selectedId = selectedFile?.id ?? "";
  const selectedImage = useMemo(() => job.aiInspection?.images.find((image) => image.fileId === selectedId && image.result.model === model), [job.aiInspection, selectedId, model]);

  useEffect(() => {
    let active = true;
    aiModels().then((response) => {
      if (!active) return;
      setModels(response.models);
      setServiceWarning(!response.enabled ? "AI inspection is disabled on this backend." : response.warning ?? "");
    }).catch(() => { if (active) setServiceWarning("Could not reach the AI service status endpoint."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    let objectUrl = "";
    evidenceObjectUrl(job.id, selectedId).then((url) => {
      objectUrl = url;
      if (active) setImageUrl(url);
      else URL.revokeObjectURL(url);
    }).catch(() => { if (active) setImageUrl(""); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [job.id, selectedId]);

  async function run() {
    if (!selectedId) return;
    setBusy(true); setMessage("Running real model inference on the selected image…");
    const result = await inspectEvidence(job.id, selectedId, model, angle);
    setBusy(false);
    setMessage(result ? `${result.result.images.find((item) => item.fileId === selectedId && item.result.model === model)?.findings.length ?? 0} findings returned by the ${model} model.` : "Inspection failed. Check the error above and try again.");
  }

  async function review(id: string, action: "confirm" | "reject" | "correct") {
    if (action === "correct" && !correctedLabel.trim()) { setMessage("Enter a corrected finding label."); return; }
    setBusy(true);
    const saved = await reviewAiFinding(job.id, id, action, action === "correct" ? correctedLabel.trim() : undefined);
    setBusy(false);
    if (saved) { setCorrecting(""); setCorrectedLabel(""); setMessage("Mechanic review saved. Update the editable report if its wording needs to change."); }
  }

  const available = models.find((entry) => entry.name === model)?.available ?? false;
  const allFindings = job.aiInspection?.images.flatMap((image) => image.findings) ?? [];
  return <section className="inspection-section ai-inspection" aria-labelledby="ai-inspection-title">
    <div className="section-title"><div><h3 id="ai-inspection-title"><FiCpu aria-hidden="true" /> AI vehicle inspection</h3><p className="muted">Real pretrained model inference. Findings remain suggestions until you review them.</p></div><span>{allFindings.length} potential findings</span></div>
    {serviceWarning && <p className="form-error" role="status">{serviceWarning}</p>}
    {job.aiInspection?.summary && <p className="ai-summary">{job.aiInspection.summary}</p>}
    <div className="ai-controls">
      <label>Photo<select value={selectedId} onChange={(event) => setFileId(event.target.value)} disabled={!photos.length}>
        {photos.length ? photos.map((file) => <option key={file.id} value={file.id}>{file.name}</option>) : <option value="">Upload a photo first</option>}
      </select></label>
      <label>Camera angle<select value={angle} onChange={(event) => setAngle(event.target.value)}>{angles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Model<select value={model} onChange={(event) => setModel(event.target.value as AiModel["name"])}>
        {(["damage", "parts", "tyres"] as const).map((name) => <option key={name} value={name} disabled={!models.find((entry) => entry.name === name)?.available}>{name === "damage" ? "Vehicle damage" : name === "parts" ? "Vehicle parts" : "Tyre defects"}{models.find((entry) => entry.name === name)?.available ? "" : " (unavailable)"}</option>)}
      </select></label>
      {editable && <button className="button primary" type="button" onClick={() => void run()} disabled={busy || !selectedId || !available}><FiPlay aria-hidden="true" />{busy ? "Inspecting…" : "Start AI inspection"}</button>}
    </div>
    {message && <p role="status" className="muted">{message}</p>}
    {selectedFile && <div className="ai-image-wrap">
      {imageUrl && <div className="ai-image-stage"><img src={imageUrl} alt={`${selectedFile.name} vehicle inspection evidence`} />
        {selectedImage && showAnnotations && <svg viewBox={`0 0 ${selectedImage.result.width} ${selectedImage.result.height}`} preserveAspectRatio="xMidYMid meet" aria-label="AI detection annotations">
          {selectedImage.findings.map((finding) => <g key={finding.id} className={finding.reviewStatus === "REJECTED" ? "ai-rejected" : ""}>
            {finding.polygon.length > 2 && <polygon points={finding.polygon.map(([x, y]) => `${x},${y}`).join(" ")} />}
            <rect x={finding.box[0]} y={finding.box[1]} width={finding.box[2] - finding.box[0]} height={finding.box[3] - finding.box[1]} />
          </g>)}
        </svg>}
      </div>}
      {selectedImage && <div className="ai-image-meta"><span>{selectedImage.result.width} × {selectedImage.result.height} pixels</span><span>{selectedImage.result.durationMs.toFixed(0)} ms CPU inference</span><span>{selectedImage.findings.length} findings</span><button type="button" className="text-button" onClick={() => setShowAnnotations((value) => !value)}>{showAnnotations ? <FiEyeOff aria-hidden="true" /> : <FiEye aria-hidden="true" />}{showAnnotations ? "Hide" : "Show"} annotations</button></div>}
    </div>}
    {selectedImage && <div className="ai-results"><h4>Detected findings <small>{selectedImage.result.model} · revision {selectedImage.result.modelRevision.slice(0, 8)}</small></h4>
      {!selectedImage.findings.length && <p className="muted">No visible defects were detected in this image at the selected threshold.</p>}
      {selectedImage.findings.map((finding) => <article className="ai-finding" key={finding.id}>
        <div><strong>{(finding.correctedLabel ?? finding.label).replaceAll("_", " ")}</strong><span>{Math.round(finding.confidence * 100)}% model confidence · {selectedImage.angle}</span><small>{finding.reviewStatus.toLowerCase()} · {finding.part ?? "part not assigned"}</small></div>
        {editable && <div className="ai-review-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => void review(finding.id, "confirm")}><FiCheck /> Confirm</button><button type="button" className="button secondary" disabled={busy} onClick={() => void review(finding.id, "reject")}><FiX /> Reject</button><button type="button" className="text-button" disabled={busy} onClick={() => { setCorrecting(finding.id); setCorrectedLabel(finding.correctedLabel ?? finding.label); }}>Correct</button></div>}
        {editable && correcting === finding.id && <div className="ai-correction"><label>Correct label<input value={correctedLabel} onChange={(event) => setCorrectedLabel(event.target.value)} maxLength={100} /></label><button type="button" className="button primary" disabled={busy} onClick={() => void review(finding.id, "correct")}>Save correction</button></div>}
      </article>)}
    </div>}
    {!!job.aiInspection?.images.length && <button className="button secondary ai-print" type="button" onClick={() => window.print()}><FiPrinter aria-hidden="true" /> Print or save report as PDF</button>}
  </section>;
}
