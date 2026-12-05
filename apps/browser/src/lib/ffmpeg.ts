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

/** Potong + reframe 9:16 + bakar caption ASS + loudnorm, satu perintah. */
export async function renderClip(
  ff: FFmpeg,
  opts: {
    inputName: string;
    start: number;
    end: number;
    captionAssName?: string;
    outputName: string;
  },
): Promise<void> {
  const { inputName, start, end, captionAssName, outputName } = opts;
  const duration = Math.max(1, end - start);
  // Crop tengah ke 9:16, scale 1080x1920. Layout v3-split / facecam
  // (dari clip-agent-skills) belum diimplementasikan di skeleton ini —
  // itu butuh deteksi wajah di browser (lihat TODO di pipeline.ts).
  const filters = [
    "crop=ih*9/16:ih",
    "scale=1080:1920",
    ...(captionAssName ? [`ass=${captionAssName}`] : []),
  ].join(",");
  await ff.exec([
    "-ss", String(start),
    "-t", String(duration),
    "-i", inputName,
    "-vf", filters,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "18",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "192k",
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
