import { useCallback, useEffect, useRef, useState } from "react";
import { isCrossOriginIsolated } from "./lib/ffmpeg";
import { runPipeline } from "./lib/pipeline";
import { DEFAULT_EDITING_SELECTION, type EditingToolsSelection } from "./lib/editingTools";
import EditingTools from "./components/EditingTools";
import type { ClipResult, JobState } from "./lib/types";
import type { WhisperModelId } from "./lib/whisper";

const INITIAL_JOB: JobState = {
  status: "idle",
  progress: 0,
  step: "Pilih file video lokal, lalu klik Proses. Video tidak di-upload ke mana-mana.",
  log: [],
};

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState<WhisperModelId>("tiny");
  const [maxMoments, setMaxMoments] = useState(3);
  const [editing, setEditing] = useState<EditingToolsSelection>(DEFAULT_EDITING_SELECTION);
  const [job, setJob] = useState<JobState>(INITIAL_JOB);
  const [clips, setClips] = useState<ClipResult[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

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
        onState: patchJob,
      });
      setClips(results);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setJob((prev) => ({ ...prev, status: "failed", step: `Gagal: ${msg}`, error: msg }));
    }
  }

  const isolated = isCrossOriginIsolated();
  const busy = job.status !== "idle" && job.status !== "done" && job.status !== "failed";

  return (
    <div>
      <h1>web-clipping</h1>
      <p className="muted">
        Potong video jadi short vertikal, langsung di browser (WASM).
        Video tidak di-upload, tidak disimpan di server, tidak ada database.
      </p>
      {!isolated && (
        <p className="warn">
          Peringatan: crossOriginIsolated = false. ffmpeg.wasm jalan single-thread (lebih lambat).
          Pastikan header COOP/COEP di vercel.json aktif setelah deploy.
        </p>
      )}

      <div className="card">
        <h2>1. Pilih video (file lokal)</h2>
        <input
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {videoUrl && (
          <video
            ref={videoRef}
            src={videoUrl}
            controls
            style={{ width: "100%", marginTop: 12 }}
            onLoadedMetadata={() => setDuration(videoRef.current?.duration ?? 0)}
          />
        )}
        {duration > 0 && <p className="muted">Durasi: {duration.toFixed(1)} detik. Video panjang (&gt;30 mnt) bisa lambat / berat di browser.</p>}
        <p>
          <label>Model Whisper (di browser):{" "}
            <select value={model} onChange={(e) => setModel(e.target.value as WhisperModelId)}>
              <option value="tiny">tiny — 75 MB, cepat</option>
              <option value="base">base — 150 MB, lebih akurat</option>
            </select>
          </label>{" "}
          <label>Jumlah klip:{" "}
            <select value={maxMoments} onChange={(e) => setMaxMoments(Number(e.target.value))}>
              <option value={3}>3</option>
              <option value={5}>5</option>
            </select>
          </label>
        </p>
        <button onClick={onProcess} disabled={!file || busy}>
          {busy ? "Lagi proses…" : "Proses di browser"}
        </button>
        <p className="muted">URL YouTube tidak didukung di versi browser — download videonya dulu ke laptop, baru drag-drop ke sini.</p>
      </div>

      <EditingTools value={editing} onChange={setEditing} />

      <div className="card">
        <h2>3. Status</h2>
        <p>{job.step}</p>
        <progress value={job.progress} max={100} style={{ width: "100%" }} />
        <details>
          <summary>Log ({job.log.length})</summary>
          <pre>{job.log.join("\n")}</pre>
        </details>
      </div>

      <div className="card">
        <h2>4. Klip ({clips.length})</h2>
        {clips.map((c) => {
          const url = URL.createObjectURL(c.blob);
          return (
            <div key={c.index} className="card">
              <strong>{c.title}</strong>
              <p className="muted">{c.start.toFixed(1)}s–{c.end.toFixed(1)}s · skor {c.score} · QA {c.qa.status}</p>
              <video src={url} controls style={{ width: "100%", maxWidth: 360 }} />
              <p>
                <a href={url} download={c.fileName}>Download {c.fileName}</a>{" "}
                <a href={URL.createObjectURL(new Blob([c.captionSrt], { type: "text/plain" }))} download={c.fileName.replace(".mp4", ".srt")}>Download SRT</a>
              </p>
              <ul>{c.qa.checks.map((q) => <li key={q.name}>{q.ok ? "✓" : "✗"} {q.name} — {q.detail}</li>)}</ul>
            </div>
          );
        })}
        {clips.length === 0 && <p className="muted">Belum ada klip.</p>}
      </div>
    </div>
  );
}
