// Pipeline browser — orkestrator (pengganti clipkit.py, tapi di JS).
// Alur: file lokal → ekstrak audio → Whisper → findMoments → render per momen → QA.
// Semua di browser. Tab ditutup = proses berhenti. Tidak ada resume otomatis
// seperti clipkit (itu butuh server + file antara di disk).
// TODO yang sengaja belum ada di skeleton ini (lihat docs):
//  - Layout v3-split / facecam (butuh deteksi wajah di browser, mis. MediaPipe)
//  - Loudnorm -14 LUFS pass kedua + ukur loudness
//  - Reframe mengikuti pembicara (tracking)
// Sudah ada (5 editing tools, lihat docs/EDITING-TOOLS.md):
//  - Caption karaoke word-level (subtitles.ts, timestamp kata diinterpolasi)
//  - Overlay grafis Remotion + HyperFrames (render PNG via Canvas, overlay ffmpeg)
//  - Preset export FFmpeg (exportPresets.ts) + generator perintah yt-dlp (references.ts)
import { extractAudio16k, loadFFmpeg, readOutputFile, renderClip, writeInputFile, type RenderOverlay } from "./ffmpeg";
import { assFromSrt, qaCheck, srtFromSegments } from "./qa";
import { energyFromWav, findMoments } from "./findMoments";
import { transcribeAudio, type WhisperModelId } from "./whisper";
import { getExportPreset } from "./exportPresets";
import { karaokeAssFromSegments } from "./subtitles";
import { getRemotionComposition, renderRemotionOverlayPng } from "./remotion";
import { getHyperframeTemplate, renderHyperframeOverlayPng } from "./hyperframes";
import type { EditingToolsSelection } from "./editingTools";
import type { ClipResult, JobState, Moment, TranscriptSegment } from "./types";

export interface PipelineOptions {
  file: File;
  model: WhisperModelId;
  style?: string;
  maxMoments: number;
  onState: (s: Partial<JobState>) => void;
  /** Pilihan 5 editing tools dari UI (opsional — default: tanpa overlay, caption segmen, preset tiktok). */
  editing?: EditingToolsSelection;
}

function log(onState: PipelineOptions["onState"], line: string) {
  onState({ log: [line] } as unknown as Partial<JobState>);
  // App.tsx menggabungkan log — lihat implementasi di sana.
}

export async function runPipeline(opts: PipelineOptions): Promise<ClipResult[]> {
  const { file, model, maxMoments, onState } = opts;
  const pushLog = (line: string) => {
    // eslint-disable-next-line no-console
    console.log(`[pipeline] ${line}`);
    onState({ step: line });
  };
  void log;

  onState({ status: "loading-engines", progress: 5, step: "Load ffmpeg.wasm…" });
  const ff = await loadFFmpeg(pushLog);
  const inputName = `input.${file.name.split(".").pop() ?? "mp4"}`;
  await writeInputFile(ff, file, inputName);

  onState({ status: "transcribing", progress: 15, step: "Ekstrak audio 16kHz…" });
  await extractAudio16k(ff, inputName);
  const audioData = await readOutputFile(ff, "audio16k.wav");
  const audioBlob = new Blob([audioData.buffer as ArrayBuffer], { type: "audio/wav" });

  onState({ status: "transcribing", progress: 25, step: "Transkripsi Whisper (di browser)…" });
  const segments: TranscriptSegment[] = await transcribeAudio(audioBlob, model, (pct, note) => {
    onState({ progress: 25 + Math.round(pct * 0.3), step: `Whisper: ${note}` });
  });

  onState({ status: "finding-moments", progress: 60, step: "Cari momen (aturan, tanpa LLM)…" });
  const energy = energyFromWav(audioData.buffer as ArrayBuffer);
  const moments: Moment[] = findMoments(segments, energy, { maxMoments });
  if (moments.length === 0) throw new Error("Tidak ada momen yang ditemukan dari transkrip.");

  const results: ClipResult[] = [];
  const editing = opts.editing;
  const preset = getExportPreset(editing?.exportPresetId ?? "tiktok");
  for (let i = 0; i < moments.length; i++) {
    const m = moments[i];
    onState({
      status: "rendering",
      progress: 65 + Math.round(((i + 1) / moments.length) * 30),
      step: `Render klip ${i + 1}/${moments.length} (${m.start.toFixed(1)}s–${m.end.toFixed(1)}s)…`,
    });
    const srt = srtFromSegments(segments, m.start, m.end);
    // Caption: per segmen (biasa) atau karaoke word-level (subtitles.ts).
    const ass =
      editing?.captionMode === "karaoke"
        ? karaokeAssFromSegments(segments, m.start, m.end)
        : assFromSrt(srt);
    await ff.writeFile("caption.ass", ass);
    const outName = `clip-${i + 1}.mp4`;

    // Overlay grafis (Remotion + HyperFrames): render PNG transparan
    // lewat Canvas, tulis ke FS ffmpeg, overlay di renderClip().
    const overlays: RenderOverlay[] = [];
    const clipDur = m.end - m.start;
    if (editing && editing.remotionCompositionId !== "none") {
      const comp = getRemotionComposition(editing.remotionCompositionId);
      const png = await renderRemotionOverlayPng(comp.id, m.hook || `Klip ${i + 1}`);
      await ff.writeFile("overlay-remotion.png", new Uint8Array(await png.arrayBuffer()));
      const isOutro = comp.id === "outro-cta";
      overlays.push({
        name: "overlay-remotion.png",
        from: isOutro ? Math.max(0, clipDur - comp.durationSec) : 0,
        to: isOutro ? clipDur : comp.durationSec,
      });
    }
    if (editing && editing.hyperframeTemplateId !== "none") {
      const tpl = getHyperframeTemplate(editing.hyperframeTemplateId);
      const png = await renderHyperframeOverlayPng(tpl.id, m.hook || `Klip ${i + 1}`);
      await ff.writeFile("overlay-hyperframe.png", new Uint8Array(await png.arrayBuffer()));
      const isEnd = tpl.id === "subscribe-cta";
      overlays.push({
        name: "overlay-hyperframe.png",
        from: isEnd ? Math.max(0, clipDur - 3) : tpl.fromSec,
        to: isEnd ? clipDur : tpl.toSec,
      });
    }

    await renderClip(ff, { inputName, start: m.start, end: m.end, captionAssName: "caption.ass", outputName: outName, preset, overlays });
    const data = await readOutputFile(ff, outName);
    const blob = new Blob([data.buffer as ArrayBuffer], { type: "video/mp4" });

    onState({ status: "qa", step: `QA klip ${i + 1}…` });
    const qa = qaCheck(m, blob.size, srt);
    results.push({
      index: i,
      title: m.hook || `Klip ${i + 1}`,
      start: m.start,
      end: m.end,
      score: m.score,
      blob,
      fileName: `klip-${i + 1}-${Math.round(m.start)}s.mp4`,
      captionSrt: srt,
      qa,
    });
    await ff.deleteFile(outName).catch(() => undefined);
  }

  onState({ status: "done", progress: 100, step: "Selesai — download klip di bawah." });
  return results;
}
