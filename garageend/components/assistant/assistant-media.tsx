"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { FiCamera, FiFilm, FiMaximize2, FiUpload, FiX } from "react-icons/fi";
import { assistantMediaUrl, evidenceObjectUrl } from "../workspace-state";
import {
  dateLabel,
  errorText,
  uploadAssistantMedia,
  type Inspection,
  type Media,
  type Operation,
  type Region,
} from "./assistant-data";
import { boxGeometry } from "./assistant-geometry";
import { AnnotationOverlay } from "./assistant-overlay";

export function useMediaUrl(
  sessionId: string,
  id?: string,
  jobId?: string,
  jobScope?: "parts-change-photos",
) {
  const [view, setView] = useState<{
    id: string;
    url?: string;
    error?: string;
  }>();
  useEffect(() => {
    if (!id) return;
    const mediaId = id;
    let current = true;
    let url: string | undefined;
    (jobId
      ? evidenceObjectUrl(jobId, mediaId, jobScope)
      : assistantMediaUrl(sessionId, mediaId)
    )
      .then((value) => {
        if (!current) URL.revokeObjectURL(value);
        else {
          url = value;
          setView({ id: mediaId, url });
        }
      })
      .catch((error) => {
        if (current) setView({ id: mediaId, error: errorText(error) });
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [sessionId, id, jobId, jobScope]);
  return view?.id === id ? view : undefined;
}

export function PhotoPreview({
  sessionId,
  photo,
  regions = [],
  selected,
  select,
  crops = false,
}: {
  sessionId: string;
  photo: Media;
  regions?: Region[];
  selected?: number;
  select?: (index: number) => void;
  crops?: boolean;
}) {
  const view = useMediaUrl(sessionId, photo.id);
  const [annotated, setAnnotated] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const src = view?.url;
  const hasRegions = regions.some(({ box }) => boxGeometry(box));
  function photoStage() {
    return (
      <div className="assistant-photo-stage">
        {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated blob URL with a pixel-aligned overlay. */}
        <img src={src} alt={photo.name} />
        {hasRegions && annotated && (
          <AnnotationOverlay
            regions={regions}
            selected={selected}
            select={select}
          />
        )}
      </div>
    );
  }
  if (view?.error)
    return (
      <p role="alert" className="form-error">
        {view.error}
      </p>
    );
  if (!src)
    return (
      <div className="assistant-placeholder" role="status">
        Loading photo…
      </div>
    );
  return (
    <figure className="assistant-photo">
      {photoStage()}
      <figcaption>
        <span>
          {photo.frameSeconds === null
            ? dateLabel(photo.capturedAt ?? photo.createdAt)
            : `Video frame at ${photo.frameSeconds.toFixed(2)}s`}
        </span>
        {hasRegions && (
          <button
            className="text-button"
            type="button"
            aria-pressed={annotated}
            onClick={() => setAnnotated(!annotated)}
          >
            {annotated ? "Show original" : "Show annotations"}
          </button>
        )}
        <button
          className="icon-button"
          type="button"
          aria-label={`Expand ${photo.name}`}
          onClick={() => dialog.current?.showModal()}
        >
          <FiMaximize2 />
        </button>
      </figcaption>
      {crops && hasRegions && (
        <div className="assistant-crops" aria-label="Detected regions">
          {regions.map(({ label, box }, index) => {
            const geometry = boxGeometry(box);
            return (
              geometry && (
                <button
                  type="button"
                  key={index}
                  aria-pressed={selected === index}
                  onClick={() => select?.(index)}
                >
                  <svg
                    viewBox={`${geometry.x} ${geometry.y} ${geometry.width} ${geometry.height}`}
                    aria-hidden="true"
                  >
                    <image
                      href={src}
                      width={1000}
                      height={1000}
                      preserveAspectRatio="none"
                    />
                  </svg>
                  <span>{label}</span>
                </button>
              )
            );
          })}
        </div>
      )}
      <dialog
        className="workspace-dialog assistant-full-photo"
        ref={dialog}
        aria-label={photo.name}
      >
        <div className="dialog-heading">
          <strong>{photo.name}</strong>
          <button
            className="icon-button"
            type="button"
            aria-label="Close preview"
            onClick={() => dialog.current?.close()}
          >
            <FiX />
          </button>
        </div>
        {photoStage()}
      </dialog>
    </figure>
  );
}

export function UploadControls({
  label,
  video = false,
  multiple = !video,
  disabled,
  onFiles,
}: {
  label: string;
  video?: boolean;
  multiple?: boolean;
  disabled: boolean;
  onFiles: (files: File[], capturedAt?: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const accept = video ? "video/mp4,video/webm" : "image/jpeg,image/png";
  function receive(event: ChangeEvent<HTMLInputElement>, fromCamera = false) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length)
      onFiles(files, fromCamera ? new Date().toISOString() : undefined);
  }
  return (
    <div className="assistant-upload">
      <button
        type="button"
        className="button primary"
        disabled={disabled}
        onClick={() => camera.current?.click()}
      >
        {video ? <FiFilm /> : <FiCamera />}{" "}
        {video ? "Record clip" : "Use camera"}
      </button>
      <button
        type="button"
        className="button secondary"
        disabled={disabled}
        onClick={() => library.current?.click()}
      >
        <FiUpload /> {label}
      </button>
      <input
        ref={camera}
        type="file"
        accept={accept}
        capture="environment"
        hidden
        onChange={(event) => receive(event, true)}
      />
      <input
        ref={library}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(event) => receive(event)}
      />
    </div>
  );
}

async function seek(video: HTMLVideoElement, second: number) {
  if (video.readyState >= 2 && Math.abs(video.currentTime - second) < 0.02)
    return;
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => finish(false), 5000);
    function onSeek() {
      finish(true);
    }
    function finish(ok: boolean) {
      window.clearTimeout(timeout);
      video.removeEventListener("seeked", onSeek);
      if (ok) resolve();
      else reject(new Error("The browser could not read this frame."));
    }
    video.addEventListener("seeked", onSeek, { once: true });
    video.currentTime = second;
  });
}

async function frame(video: HTMLVideoElement, time: number) {
  await seek(video, time);
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    1600 / Math.max(video.videoWidth, video.videoHeight),
  );
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const drawing = canvas.getContext("2d");
  if (!drawing || !canvas.width || !canvas.height)
    throw new Error("Wait for the video to load before capturing a frame.");
  drawing.drawImage(video, 0, 0, canvas.width, canvas.height);
  const photo = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!photo) throw new Error("The frame could not be saved.");
  return new File([photo], `Frame-${time.toFixed(2)}s.jpg`, {
    type: "image/jpeg",
  });
}

export function VideoFrames({
  session,
  active,
  busy,
  run,
}: {
  session: Inspection;
  active: boolean;
  busy: string;
  run: Operation;
}) {
  const [selected, setSelected] = useState("");
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(0);
  const [problem, setProblem] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  const clips = [
    ...session.media.filter(({ stage }) => stage === "VIDEO"),
    ...session.clips,
  ];
  const source = clips.find(({ id }) => id === selected) ?? clips[0];
  const fromJob = session.clips.some(({ id }) => id === source?.id);
  const view = useMediaUrl(
    session.id,
    source?.id,
    fromJob ? session.job.id : undefined,
  );

  function takeFrames(sample: boolean) {
    const video = player.current;
    if (
      !video ||
      !source ||
      !video.videoWidth ||
      (sample && !Number.isFinite(video.duration))
    )
      return;
    video.pause();
    const duration = video.duration;
    const times = sample
      ? [
          ...new Set(
            [0.2, 0.5, 0.8].map((fraction) =>
              Number((duration * fraction).toFixed(2)),
            ),
          ),
        ]
      : [
          Number.isFinite(duration)
            ? Math.min(video.currentTime, Math.max(0, duration - 0.06))
            : video.currentTime,
        ];
    void run("Saving video frames", async () => {
      for (const time of times) {
        const photo = await frame(video, time);
        await uploadAssistantMedia(session.id, "PART", photo, {
          sourceId: source.id,
          frameSeconds: time.toFixed(3),
        });
      }
    });
  }

  return (
    <details className="panel assistant-section assistant-video">
      <summary>
        <FiFilm /> Capture frames from video
      </summary>
      <p className="muted">
        Upload a clip or use one already attached to the job. Save the current
        frame or a three-frame sample to the photo gallery.
      </p>
      {active && (
        <UploadControls
          label="Upload video"
          video
          disabled={!!busy}
          onFiles={([file], capturedAt) => {
            if (!file) return;
            void run("Saving original clip", async () => {
              const clip = await uploadAssistantMedia(
                session.id,
                "VIDEO",
                file,
                capturedAt ? { capturedAt } : {},
              );
              setReady(false);
              setDuration(0);
              setProblem("");
              setSelected(clip.id);
            });
          }}
        />
      )}
      {!!clips.length && (
        <label className="assistant-label">
          Video clip
          <select
            value={source?.id ?? ""}
            disabled={!!busy}
            onChange={(event) => {
              setReady(false);
              setDuration(0);
              setProblem("");
              setSelected(event.target.value);
            }}
          >
            {clips.map((clip) => (
              <option key={clip.id} value={clip.id}>
                {clip.name} · {dateLabel(clip.createdAt)}
              </option>
            ))}
          </select>
        </label>
      )}
      {view?.error && (
        <p className="form-error" role="alert">
          {view.error}
        </p>
      )}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      {view?.url && (
        <video
          key={source?.id}
          ref={player}
          controls
          playsInline
          preload="auto"
          src={view.url}
          onLoadedData={() => setReady(true)}
          onDurationChange={(event) =>
            setDuration(event.currentTarget.duration)
          }
          onError={() => {
            setReady(false);
            setProblem(
              "The browser cannot play this clip. Try an MP4 with H.264 video.",
            );
          }}
        />
      )}
      {active && source && (
        <div className="assistant-actions">
          <button
            className="button secondary"
            type="button"
            disabled={!!busy || !ready}
            onClick={() => takeFrames(false)}
          >
            Save current frame
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={
              !!busy || !ready || !Number.isFinite(duration) || duration <= 0
            }
            onClick={() => takeFrames(true)}
          >
            Save 3 sample frames
          </button>
        </div>
      )}
    </details>
  );
}
