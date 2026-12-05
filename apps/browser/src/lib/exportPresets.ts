// FFmpeg — cut & export (tool 03).
// Preset export buat klip vertikal + util potong (trim).
// Preset "tiktok" sama persis dengan perilaku render lama (1080x1920,
// CRF 18, AAC 192k, faststart) supaya tidak ada regresi — preset lain
// cuma mengubah angka encoding, bukan alur.

export interface ExportPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  crf: number;
  audioBitrate: string;
  description: string;
}

export const EXPORT_PRESETS: ExportPreset[] = [
  {
    id: "tiktok",
    name: "TikTok",
    width: 1080,
    height: 1920,
    crf: 18,
    audioBitrate: "192k",
    description: "9:16 1080x1920, CRF 18 — kualitas tertinggi, file paling besar.",
  },
  {
    id: "shorts",
    name: "YouTube Shorts",
    width: 1080,
    height: 1920,
    crf: 20,
    audioBitrate: "160k",
    description: "9:16 1080x1920, CRF 20 — sedikit lebih kecil, tetap tajam.",
  },
  {
    id: "reels",
    name: "Instagram Reels",
    width: 1080,
    height: 1920,
    crf: 18,
    audioBitrate: "128k",
    description: "9:16 1080x1920, CRF 18, audio 128k — hemat ukuran.",
  },
];

export function getExportPreset(id: string): ExportPreset {
  return EXPORT_PRESETS.find((p) => p.id === id) ?? EXPORT_PRESETS[0];
}

/** Filter crop+scale 9:16 sesuai preset (dipakai renderClip). */
export function cropScaleFilter(preset: ExportPreset): string {
  return `crop=ih*9/16:ih,scale=${preset.width}:${preset.height}`;
}

export interface TrimOptions {
  inputName: string;
  start: number;
  end: number;
  outputName: string;
}

/** Potong cepat tanpa re-encode (stream copy) — buat preview/trim kasar. */
export function trimArgs(opts: TrimOptions): string[] {
  const duration = Math.max(0.1, opts.end - opts.start);
  return [
    "-ss", String(opts.start),
    "-t", String(duration),
    "-i", opts.inputName,
    "-c", "copy",
    "-y", opts.outputName,
  ];
}
