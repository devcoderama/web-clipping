import { useCallback, useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBolt,
  faCheck,
  faCirclePlay,
  faClock,
  faClosedCaptioning,
  faCloudArrowUp,
  faDownload,
  faFileVideo,
  faFilm,
  faScissors,
  faStar,
  faTriangleExclamation,
  faVideo,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { isCrossOriginIsolated } from "./lib/ffmpeg";
import { runPipeline } from "./lib/pipeline";
import { DEFAULT_EDITING_SELECTION, type EditingToolsSelection } from "./lib/editingTools";
import { RENDER_LAYOUTS, type RenderLayout } from "./lib/layouts";
import EditingTools from "./components/EditingTools";
import HeatmapStrip from "./components/HeatmapStrip";
import YouTubeSettings from "./components/YouTubeSettings";
import YouTubeUploadButton from "./components/YouTubeUploadButton";
import type { ClipResult, JobState } from "./lib/types";
import type { WhisperModelId } from "./lib/whisper";

const INITIAL_JOB: JobState = {
  status: "idle",
  progress: 0,
  step: "Pilih file video lokal, lalu klik Proses. Video tidak di-upload ke mana-mana.",
  log: [],
};

const STEPS = [
  { icon: faCloudArrowUp, label: "Pilih video" },
  { icon: faWandMagicSparkles, label: "Editing tools" },
  { icon: faBolt, label: "Proses" },
  { icon: faFilm, label: "Klip" },
];

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState<WhisperModelId>("tiny");
  const [maxMoments, setMaxMoments] = useState(3);
  const [editing, setEditing] = useState<EditingToolsSelection>(DEFAULT_EDITING_SELECTION);
  const [layout, setLayout] = useState<RenderLayout>("center-crop");
  const [job, setJob] = useState<JobState>(INITIAL_JOB);
  const [clips, setClips] = useState<ClipResult[]>([]);
  const [youtubeConnected, setYoutubeConnected] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [dragging, setDragging] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const patchJob = useCallback((patch: Partial<JobState>) => {
    setJob((prev) => ({
      ...prev,
      ...patch,
      log: patch.step ? [...prev.log.slice(-200), patch.step] : prev.log,
    }));
  }, []);

  async function onProcess() {
    if (!file) return;
    setClips([]);
    setJob({ ...INITIAL_JOB, status: "loading-engines", progress: 0, step: "Mulai…" });
    try {
      const results = await runPipeline({
        file,
        model,
        maxMoments,
        editing,
        layout,
        onState: patchJob,
      });
      setClips(results);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setJob((prev) => ({ ...prev, status: "failed", step: `Gagal: ${msg}`, error: msg }));
    }
  }

  function pickFile(f: File | undefined | null) {
    if (f) setFile(f);
  }

  const isolated = isCrossOriginIsolated();
  const busy = job.status !== "idle" && job.status !== "done" && job.status !== "failed";
  const activeStep = clips.length > 0 ? 3 : job.status === "idle" ? (file ? 1 : 0) : 2;

  return (
    <>
      <header className="app-header">
        <div className="logo">
          <span className="logo-mark">
            <FontAwesomeIcon icon={faScissors} />
          </span>
          <h1>
            web-clipping
            <small>Potong video jadi short, langsung di browser</small>
          </h1>
        </div>
        <div className="header-spacer" />
        {isolated ? (
          <span className="pill ok">
            <span className="dot" />
            <FontAwesomeIcon icon={faBolt} /> <span className="pill-label">Multithread</span>
          </span>
        ) : (
          <span className="pill warn">
            <FontAwesomeIcon icon={faTriangleExclamation} />{" "}
            <span className="pill-label">Single-thread</span>
          </span>
        )}
      </header>

      <main>
        <section className="hero">
          <h2>
            Video panjang jadi <span className="grad">short vertikal</span> — tanpa server.
          </h2>
          <p>
            Pilih video dari perangkat lo, Whisper nulis caption-nya, momen terbaik dicari
            otomatis, terus klip 9:16 siap download. Semua jalan lokal di browser (WASM).
          </p>
          <div className="chips">
            <span className="chip">
              <FontAwesomeIcon icon={faVideo} /> Tanpa upload
            </span>
            <span className="chip">
              <FontAwesomeIcon icon={faClosedCaptioning} /> Auto-caption
            </span>
            <span className="chip">
              <FontAwesomeIcon icon={faFilm} /> 9:16 · 1080×1920
            </span>
            <span className="chip">
              <FontAwesomeIcon icon={faCheck} /> Gratis · tanpa akun
            </span>
          </div>
        </section>

        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.label} className={i === activeStep ? "active" : i < activeStep ? "done" : ""}>
              <span className="step-num">
                {i < activeStep ? <FontAwesomeIcon icon={faCheck} /> : i + 1}
              </span>
              <FontAwesomeIcon icon={s.icon} />
              <span>{s.label}</span>
            </li>
          ))}
        </ol>

        {!isolated && (
          <p className="warn">
            <FontAwesomeIcon icon={faTriangleExclamation} />
            <span>
              <strong>crossOriginIsolated = false.</strong> ffmpeg.wasm jalan single-thread
              (lebih lambat). Pastikan header COOP/COEP di vercel.json aktif setelah deploy.
            </span>
          </p>
        )}

        <div className="workspace">
          <div className="col">
            <section className="card">
              <h2>
                <FontAwesomeIcon icon={faCloudArrowUp} /> 1. Pilih video
              </h2>
              <p className="sub">File lokal dari perangkat lo — MP4, MOV, atau WebM. Tidak di-upload ke mana-mana.</p>

              <div
                className={`dropzone${dragging ? " dragging" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pickFile(e.dataTransfer.files?.[0]);
                }}
              >
                <span className="dz-icon">
                  <FontAwesomeIcon icon={faFileVideo} />
                </span>
                <strong>{file ? "Ganti video" : "Klik atau drag-drop video ke sini"}</strong>
                <span>MP4 / MOV / WebM · video panjang (&gt;30 mnt) bisa lambat di browser</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  onChange={(e) => pickFile(e.target.files?.[0])}
                />
              </div>

              {file && (
                <p className="file-name">
                  <FontAwesomeIcon icon={faCheck} /> {file.name} ·{" "}
                  {(file.size / 1_000_000).toFixed(1)} MB
                </p>
              )}

              {videoUrl && (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  controls
                  playsInline
                  preload="metadata"
                  className="video-preview"
                  onLoadedMetadata={() => setDuration(videoRef.current?.duration ?? 0)}
                />
              )}
              {duration > 0 && (
                <p className="muted">
                  <FontAwesomeIcon icon={faClock} /> Durasi: {duration.toFixed(1)} detik.
                </p>
              )}

              <div className="field-row">
                <div className="field">
                  <label htmlFor="whisper-model">Model Whisper (di browser)</label>
                  <select
                    id="whisper-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value as WhisperModelId)}
                  >
                    <option value="tiny">tiny — 75 MB, cepat</option>
                    <option value="base">base — 150 MB, lebih akurat</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="max-moments">Jumlah klip</label>
                  <select
                    id="max-moments"
                    value={maxMoments}
                    onChange={(e) => setMaxMoments(Number(e.target.value))}
                  >
                    <option value={3}>3 klip</option>
                    <option value={5}>5 klip</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="clip-layout">Layout klip</label>
                  <select
                    id="clip-layout"
                    value={layout}
                    onChange={(e) => setLayout(e.target.value as RenderLayout)}
                  >
                    {RENDER_LAYOUTS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} — {l.description}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button className="btn btn-primary" onClick={onProcess} disabled={!file || busy}>
                <FontAwesomeIcon icon={busy ? faBolt : faCirclePlay} />
                {busy ? "Lagi proses…" : "Proses di browser"}
              </button>
              <p className="muted" style={{ marginBottom: 0 }}>
                Tempel URL YouTube di bagian Editing tools (yt-dlp) buat dapetin perintah
                download-nya, lalu drag-drop file hasilnya ke sini.
              </p>
            </section>

            <EditingTools value={editing} onChange={setEditing} />
            <YouTubeSettings onStatusChange={setYoutubeConnected} />
          </div>

          <div className="col col-right">
            <section className="card">
              <h2>
                <FontAwesomeIcon icon={faBolt} /> 3. Status
              </h2>
              <div className="progress-wrap">
                <div className="progress-row">
                  <strong>{job.status === "done" ? "Selesai" : job.status === "failed" ? "Gagal" : "Proses"}</strong>
                  <span>{Math.round(job.progress)}%</span>
                </div>
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuenow={Math.round(job.progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="progress-fill" style={{ width: `${job.progress}%` }} />
                </div>
              </div>
              <p className="status-line">
                <FontAwesomeIcon icon={job.status === "failed" ? faTriangleExclamation : faClock} />
                <span>{job.step}</span>
              </p>
              <details>
                <summary>Log ({job.log.length})</summary>
                <pre>{job.log.join("\n")}</pre>
              </details>
              <HeatmapStrip
                buckets={job.heatmap ?? []}
                moments={job.moments ?? []}
                duration={duration}
                onSeek={(t) => {
                  if (videoRef.current) videoRef.current.currentTime = t;
                }}
                onSelectMoment={(i) => {
                  document.getElementById(`clip-${i}`)?.scrollIntoView({ behavior: "smooth" });
                }}
              />
            </section>

            <section className="card">
              <h2>
                <FontAwesomeIcon icon={faFilm} /> 4. Klip ({clips.length})
              </h2>
              <p className="sub">Hasil render 9:16 + caption. Download ke perangkat lo.</p>
              {clips.length === 0 ? (
                <div className="empty">
                  <div className="empty-icon">
                    <FontAwesomeIcon icon={faFilm} />
                  </div>
                  <p>Belum ada klip. Pilih video lalu klik Proses.</p>
                </div>
              ) : (
                <div className="clips-grid">
                  {clips.map((c) => {
                    const url = URL.createObjectURL(c.blob);
                    return (
                      <article key={c.index} id={`clip-${c.index}`} className="card clip-card">
                        <video src={url} controls playsInline preload="metadata" />
                        <div className="clip-body">
                          <h3>{c.title}</h3>
                          <div className="clip-meta">
                            <span className="meta-pill">
                              <FontAwesomeIcon icon={faClock} /> {c.start.toFixed(1)}s–{c.end.toFixed(1)}s
                            </span>
                            <span className="meta-pill">
                              <FontAwesomeIcon icon={faStar} /> Skor {c.score}
                            </span>
                            <span className={`meta-pill ${c.qa.status === "PASS" ? "qa-pass" : "qa-fail"}`}>
                              <FontAwesomeIcon icon={c.qa.status === "PASS" ? faCheck : faTriangleExclamation} />{" "}
                              QA {c.qa.status}
                            </span>
                            {c.loudness && (
                              <span className="meta-pill">
                                {c.loudness.lufs.toFixed(2)} LUFS · TP {c.loudness.truePeak.toFixed(2)}
                              </span>
                            )}
                          </div>
                          <ul className="qa-list">
                            {c.qa.checks.map((q) => (
                              <li key={q.name} className={q.ok ? "ok" : "bad"}>
                                <FontAwesomeIcon icon={q.ok ? faCheck : faTriangleExclamation} />{" "}
                                {q.name} — {q.detail}
                              </li>
                            ))}
                          </ul>
                          <div className="clip-actions">
                            <a className="btn btn-primary" href={url} download={c.fileName}>
                              <FontAwesomeIcon icon={faDownload} /> Download MP4
                            </a>
                            <a
                              className="btn btn-ghost"
                              href={URL.createObjectURL(new Blob([c.captionSrt], { type: "text/plain" }))}
                              download={c.fileName.replace(".mp4", ".srt")}
                            >
                              <FontAwesomeIcon icon={faClosedCaptioning} /> SRT
                            </a>
                            <YouTubeUploadButton clip={c} connected={youtubeConnected} />
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>

        <p className="footer">
          web-clipping · video tetap di perangkat lo — tidak di-upload, tidak disimpan di server.
        </p>
      </main>
    </>
  );
}
