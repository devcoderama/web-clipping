// 5 editing tools — daftar alat editing di projek ini, sesuai screenshot
// yang dikirim user (Remotion, HyperFrames, FFmpeg, Whisper, yt-dlp).
// Bukan sekadar daftar: tiap tool dipetakan ke modul browser yang nyata
// (atau, untuk yt-dlp, ke langkah lokal — lihat references.ts).
// Status jujur: "browser" = jalan penuh di browser, "browser-partial" =
// jalan sebagian di browser (render penuh butuh server), "local-only" =
// tidak bisa jalan di browser sama sekali.

export type ToolStatus = "browser" | "browser-partial" | "local-only";

export interface EditingTool {
  id: string;
  no: string;
  name: string;
  role: string;
  skill: string;
  status: ToolStatus;
  statusLabel: string;
  module: string;
  description: string;
}

export const EDITING_TOOLS: EditingTool[] = [
  {
    id: "remotion",
    no: "01",
    name: "Remotion",
    role: "video",
    skill: "remotion-shorts",
    status: "browser-partial",
    statusLabel: "Sebagian di browser",
    module: "src/lib/remotion.ts",
    description: "Title card, lower-third, outro — di-render jadi overlay PNG di browser.",
  },
  {
    id: "hyperframes",
    no: "02",
    name: "HyperFrames",
    role: "graphics",
    skill: "hyperframes-graphics",
    status: "browser-partial",
    statusLabel: "Sebagian di browser",
    module: "src/lib/hyperframes.ts",
    description: "Grafis gerak (title, lower-third, CTA) — di-render jadi overlay PNG.",
  },
  {
    id: "ffmpeg",
    no: "03",
    name: "FFmpeg",
    role: "cut & export",
    skill: "ffmpeg-cut-export",
    status: "browser",
    statusLabel: "Jalan di browser",
    module: "src/lib/ffmpeg.ts + src/lib/exportPresets.ts",
    description: "Potong, crop 9:16, bakar caption, export H.264/AAC.",
  },
  {
    id: "whisper",
    no: "04",
    name: "Whisper",
    role: "subtitle",
    skill: "whisper-subtitles",
    status: "browser",
    statusLabel: "Jalan di browser",
    module: "src/lib/whisper.ts + src/lib/subtitles.ts",
    description: "Transkrip lokal di browser — caption per segmen atau karaoke.",
  },
  {
    id: "yt-dlp",
    no: "05",
    name: "yt-dlp",
    role: "download references",
    skill: "yt-dlp-download",
    status: "local-only",
    statusLabel: "Lokal saja — tidak bisa di browser",
    module: "src/lib/references.ts",
    description: "Input URL YouTube pindah ke Langkah 1 — perintah download dibuat di sana.",
  },
];

/** Pilihan editing yang dipilih user di UI — diteruskan ke pipeline. */
export interface EditingToolsSelection {
  remotionCompositionId: string; // "none" = tanpa title card Remotion
  hyperframeTemplateId: string; // "none" = tanpa grafis HyperFrames
  exportPresetId: string;
  captionMode: "segment" | "karaoke";
  loudnorm: boolean; // true = normalisasi audio klip ke -14 LUFS (two-pass)
}

export const DEFAULT_EDITING_SELECTION: EditingToolsSelection = {
  remotionCompositionId: "title-card",
  hyperframeTemplateId: "lower-third",
  exportPresetId: "tiktok",
  captionMode: "segment",
  loudnorm: true,
};
