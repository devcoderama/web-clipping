// FFmpeg di browser — ffmpeg.wasm v0.12.
// Prinsip: file video TIDAK di-upload ke mana-mana. File dibaca dari
// <input type="file">, ditulis ke FS virtual ffmpeg.wasm (MEMFS),
// diproses, hasilnya dibaca balik sebagai Blob lalu di-download.
//
// Syarat: crossOriginIsolated === true (COOP/COEP dari vercel.json).
// Tanpa itu, core multithread (@ffmpeg/core-mt) tidak bisa dipakai dan
// ffmpeg jatuh ke single-thread (lebih lambat, tapi tetap jalan).
// Core + wasm di-load dari CDN jsDelivr — bukan dibundle ke aplikasi,
// supaya deployment Vercel tetap kecil.
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import { cropScaleFilter, getExportPreset, type ExportPreset } from "./exportPresets";
import { layoutBaseChain, type FacecamGeometry, type RenderLayout, type SplitCropExprs } from "./layouts";

export interface RenderOverlay {
  /** Nama file PNG di FS virtual ffmpeg (mis. "overlay-remotion.png"). */
  name: string;
  /** Detik mulai tampil (relatif ke awal klip). */
  from: number;
  /** Detik selesai tampil. */
  to: number;
}

const CORE_MT_URL = "https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@0.12.10/dist/esm";
const CORE_URL = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";

let ffmpeg: FFmpeg | null = null;
let loadedMultiThread = false;

export function isCrossOriginIsolated(): boolean {
  return typeof crossOriginIsolated !== "undefined" && crossOriginIsolated;
}

export async function loadFFmpeg(onLog: (line: string) => void): Promise<FFmpeg> {
  if (ffmpeg) return ffmpeg;
  const ff = new FFmpeg();
  ff.on("log", ({ message }) => onLog(message));
  const useMt = isCrossOriginIsolated();
  try {
    await ff.load({
      coreURL: await toBlobURL(`${useMt ? CORE_MT_URL : CORE_URL}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${useMt ? CORE_MT_URL : CORE_URL}/ffmpeg-core.wasm`, "application/wasm"),
      // core-mt butuh 4 thread default; sesuaikan kalau laptop lemah.
      ...(useMt ? { classWorkerURL: undefined } : {}),
    });
    loadedMultiThread = useMt;
  } catch (e) {
    // Fallback: single-thread core biasa (tanpa COOP/COEP).
    if (useMt) {
      await ff.load({
        coreURL: await toBlobURL(`${CORE_URL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${CORE_URL}/ffmpeg-core.wasm`, "application/wasm"),
      });
      loadedMultiThread = false;
    } else {
      throw e;
    }
  }
  ffmpeg = ff;
  onLog(`ffmpeg.wasm loaded (multithread: ${loadedMultiThread})`);
  return ff;
}

/** Ekstrak audio 16kHz mono WAV — input buat Whisper di browser. */
export async function extractAudio16k(
  ff: FFmpeg,
  inputName: string,
  outputName = "audio16k.wav",
): Promise<string> {
  await ff.exec(["-i", inputName, "-vn", "-ac", "1", "-ar", "16000", "-y", outputName]);
  return outputName;
}

/** Potong + reframe 9:16 + bakar caption ASS + overlay grafis, satu perintah.
 *  - Tanpa overlay + layout "center-crop": filter -vf biasa (jalur lama, sudah teruji).
 *  - Tanpa overlay + layout "split-dua"/"facecam-v3": filter_complex dari
 *    layoutBaseChain(), lalu bakar caption ASS bila ada.
 *  - Dengan overlay (Remotion / HyperFrames, PNG transparan 1080x1920):
 *    filter_complex dari layoutBaseChain() -> overlay per PNG -> ass caption.
 *  - Preset export mengatur scale/CRF/bitrate audio (default: tiktok).
 *  - Layout "facecam-v3" tanpa facecam jatuh ke split-dua (di layoutBaseChain),
 *    tidak pernah throw. */
export async function renderClip(
  ff: FFmpeg,
  opts: {
    inputName: string;
    start: number;
    end: number;
    captionAssName?: string;
    outputName: string;
    preset?: ExportPreset;
    overlays?: RenderOverlay[];
    /** Layout render (lihat lib/layouts.ts). Default: "center-crop" (perilaku lama). */
    layout?: RenderLayout;
    /** Rect panel facecam (frame sumber) — dipakai layout "facecam-v3". Null = fallback split-dua. */
    facecam?: FacecamGeometry | null;
    /** Ekspresi crop-x per panel — dipakai layout "split-dua". Null = kiri "0", kanan "iw/2". */
    cropExprs?: SplitCropExprs | null;
  },
): Promise<void> {
  const { inputName, start, end, captionAssName, outputName } = opts;
  const preset = opts.preset ?? getExportPreset("tiktok");
  const overlays = (opts.overlays ?? []).filter((o) => o.to > o.from);
  const duration = Math.max(1, end - start);
  const layout = opts.layout ?? "center-crop";

  if (overlays.length === 0) {
    if (layout === "center-crop") {
      // Jalur lama: crop tengah ke 9:16, scale preset, bakar caption ASS.
      const filters = [
        cropScaleFilter(preset),
        ...(captionAssName ? [`ass=${captionAssName}`] : []),
      ].join(",");
      await ff.exec([
        "-ss", String(start),
        "-t", String(duration),
        "-i", inputName,
        "-vf", filters,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", String(preset.crf),
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", preset.audioBitrate,
        "-movflags", "+faststart",
        "-y", outputName,
      ]);
      return;
    }
    // Jalur layout tanpa overlay: filter_complex dari layoutBaseChain,
    // lalu bakar caption ASS bila ada ([base]ass=...[v]).
    let chain = layoutBaseChain(layout, preset, opts.facecam ?? null, opts.cropExprs ?? null);
    let videoOut = "base";
    if (captionAssName) {
      chain += `;[base]ass=${captionAssName}[v]`;
      videoOut = "v";
    }
    await ff.exec([
      "-ss", String(start),
      "-t", String(duration),
      "-i", inputName,
      "-filter_complex", chain,
      "-map", `[${videoOut}]`,
      "-map", "0:a",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", String(preset.crf),
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", preset.audioBitrate,
      "-movflags", "+faststart",
      "-y", outputName,
    ]);
    return;
  }

  // Jalur overlay: layoutBaseChain() ganti crop+scale lama -> overlay per PNG -> ass caption.
  // Input 0 = video, input 1..n = PNG overlay (full-frame transparan).
  let chain = layoutBaseChain(layout, preset, opts.facecam ?? null, opts.cropExprs ?? null);
  let last = "base";
  overlays.forEach((o, i) => {
    const out = `v${i + 1}`;
    chain += `;[${last}][${i + 1}:v]overlay=0:0:enable='between(t,${o.from},${o.to})'[${out}]`;
    last = out;
  });
  if (captionAssName) {
    chain += `;[${last}]ass=${captionAssName}[v]`;
    last = "v";
  }
  await ff.exec([
    "-ss", String(start),
    "-t", String(duration),
    "-i", inputName,
    ...overlays.flatMap((o) => ["-i", o.name]),
    "-filter_complex", chain,
    "-map", `[${last}]`,
    "-map", "0:a",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", String(preset.crf),
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", preset.audioBitrate,
    "-movflags", "+faststart",
    "-y", outputName,
  ]);
  // Loudnorm (-14 LUFS) dijalankan sebagai pass kedua di pipeline.ts
  // bila diperlukan — di skeleton ini, cek loudness di QA saja.
}

export async function writeInputFile(ff: FFmpeg, file: File, name: string): Promise<void> {
  await ff.writeFile(name, await fetchFile(file));
}

export async function readOutputFile(ff: FFmpeg, name: string): Promise<Uint8Array> {
  const data = await ff.readFile(name);
  return data as Uint8Array;
}

export async function probeDuration(ff: FFmpeg, inputName: string): Promise<number> {
  // ffmpeg.wasm v0.12 tidak punya ffprobe terpisah — durasi diambil
  // dari metadata video di browser (HTMLVideoElement) di App.tsx,
  // fungsi ini hanya placeholder bila nanti memakai ffprobe.wasm.
  void ff;
  void inputName;
  return 0;
}
