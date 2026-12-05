// Pipeline browser — orkestrator (pengganti clipkit.py, tapi di JS).
// Alur: file lokal → ekstrak audio → Whisper → findMoments → render per momen → QA.
// Semua di browser. Tab ditutup = proses berhenti. Tidak ada resume otomatis
// seperti clipkit (itu butuh server + file antara di disk).
// Sudah ada (5 editing tools, lihat docs/EDITING-TOOLS.md):
//  - Caption karaoke word-level (subtitles.ts, timestamp kata diinterpolasi)
//  - Overlay grafis Remotion + HyperFrames (render PNG via Canvas, overlay ffmpeg)
//  - Preset export FFmpeg (exportPresets.ts) + generator perintah yt-dlp (references.ts)
//  - Loudnorm -14 LUFS two-pass + ukur loudness (loudnorm.ts, hasil di QA)
//  - Heatmap energi lokal (heatmap.ts — strip energi + momen di UI)
//  - Layout split-dua / facecam-v3 + reframe ngikutin pembicara
//    (layouts.ts + tracking.ts, deteksi wajah MediaPipe di browser)
import { extractAudio16k, loadFFmpeg, readOutputFile, renderClip, writeInputFile, type RenderOverlay } from "./ffmpeg";
import { assFromSrt, qaCheck, srtFromSegments } from "./qa";
import { energyFromWav, findMoments } from "./findMoments";
import { transcribeAudio, type WhisperModelId } from "./whisper";
import { getExportPreset } from "./exportPresets";
import { karaokeAssFromSegments } from "./subtitles";
import { getRemotionComposition, renderRemotionOverlayPng } from "./remotion";
import { getHyperframeTemplate, renderHyperframeOverlayPng } from "./hyperframes";
import { bucketsFromEnergy } from "./heatmap";
import { normalizeClipLoudness } from "./loudnorm";
import { detectFacecamGeometry, loadVideoElement, trackSpeakerPaths } from "./tracking";
import type { FacecamGeometry, RenderLayout, SplitCropExprs } from "./layouts";
import type { EditingToolsSelection } from "./editingTools";
import type { ClipResult, JobState, Moment, TranscriptSegment } from "./types";

export interface PipelineOptions {
  file: File;
  model: WhisperModelId;
  style?: string;
  maxMoments: number;
  /** Layout render klip (lihat lib/layouts.ts). Default: "center-crop". */
  layout?: RenderLayout;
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

  // Heatmap energi lokal + daftar momen dikirim ke UI (strip heatmap).
  onState({ heatmap: bucketsFromEnergy(energy), moments });

  // --- Fase 2: facecam / tracking (hanya bila layout membutuhkannya) ---
  // center-crop tidak butuh video element sama sekali — hemat waktu.
  const layoutDiminta: RenderLayout = opts.layout ?? "center-crop";
  let layoutEfektif: RenderLayout = layoutDiminta;
  let facecam: FacecamGeometry | null = null;
  let videoEl: HTMLVideoElement | null = null;
  let videoUrl: string | null = null;
  if (layoutDiminta === "facecam-v3" || layoutDiminta === "split-dua") {
    videoEl = await loadVideoElement(file);
    videoUrl = videoEl.src;
  }
  if (videoEl && layoutDiminta === "facecam-v3") {
    onState({ status: "finding-moments", step: "Deteksi panel facecam…" });
    facecam = await detectFacecamGeometry(videoEl, pushLog);
    if (!facecam) {
      pushLog("Facecam tidak terdeteksi, pakai split-dua");
      layoutEfektif = "split-dua";
    }
  }

  const results: ClipResult[] = [];
  const editing = opts.editing;
  const preset = getExportPreset(editing?.exportPresetId ?? "tiktok");
  try {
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

      // Tracking pembicara per klip (hanya untuk split-dua; null = split statis).
      let cropExprs: SplitCropExprs | null = null;
      if (videoEl && layoutEfektif === "split-dua") {
        cropExprs = await trackSpeakerPaths(videoEl, m.start, m.end, pushLog);
      }

      await renderClip(ff, { inputName, start: m.start, end: m.end, captionAssName: "caption.ass", outputName: outName, preset, overlays, layout: layoutEfektif, facecam, cropExprs });

      // Loudnorm two-pass (bila toggle aktif): normalisasi audio klip hasil
      // render ke -14 LUFS. Video di-copy, hanya audio di-encode ulang.
      // Bila gagal, normalizeClipLoudness kembalikan applied: false dan
      // klip asli tetap dipakai — pipeline tidak gagal total.
      let report = { lufs: NaN, truePeak: NaN, applied: false };
      let finalName = outName;
      if (editing?.loudnorm !== false) {
        const normName = `clip-${i + 1}-norm.mp4`;
        report = await normalizeClipLoudness(ff, outName, normName, preset.audioBitrate);
        if (report.applied) finalName = normName;
      }
      const data = await readOutputFile(ff, finalName);
      const blob = new Blob([data.buffer as ArrayBuffer], { type: "video/mp4" });
      // Bersihkan file antara: bila pakai file norm, hapus file norm DAN
      // file render lama; bila tidak, hapus file render seperti biasa.
      await ff.deleteFile(finalName).catch(() => undefined);
      if (finalName !== outName) await ff.deleteFile(outName).catch(() => undefined);

      onState({ status: "qa", step: `QA klip ${i + 1}…` });
      const qa = qaCheck(m, blob.size, srt, report.applied ? report : undefined);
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
        loudness: report.applied ? report : undefined,
      });
    }
  } finally {
    // Bebaskan object URL video element (dipakai deteksi/tracking saja).
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }

  onState({ status: "done", progress: 100, step: "Selesai — download klip di bawah." });
  return results;
}
