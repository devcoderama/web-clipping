// yt-dlp — download references (tool 05).
// Jujur: yt-dlp TIDAK BISA jalan di browser. Dia butuh proses Python +
// akses jaringan langsung ke YouTube — browser tidak mengizinkan keduanya
// (tidak ada proses server, CORS memblokir YouTube).
//
// Jadi di app ini yt-dlp hadir sebagai GENERATOR PERINTAH + panduan:
// user paste URL YouTube, app membangun perintah yt-dlp yang benar,
// user menjalankannya di laptop (terminal), lalu drag-drop file hasil
// download ke app. File itu yang diproses ffmpeg.wasm + Whisper.
//
// Perintah di bawah sama dengan yang dipakai skill `yt-dlp-download`
// v3.0.1 di clip-agent-skills (format best mp4 + audio m4a).

export type YtDlpKind = "video" | "audio" | "metadata";

export interface YtDlpKindInfo {
  id: YtDlpKind;
  name: string;
  description: string;
}

export const YTDLP_KINDS: YtDlpKindInfo[] = [
  {
    id: "video",
    name: "Video (referensi)",
    description: "Download video kualitas terbaik (mp4) buat dipotong di app.",
  },
  {
    id: "audio",
    name: "Audio saja",
    description: "Download audio saja (m4a) — buat referensi suara / transkrip cepat.",
  },
  {
    id: "metadata",
    name: "Metadata / heatmap",
    description: "Dump JSON (judul, durasi, heatmap, chapter) tanpa download video — buat riset momen.",
  },
];

export function isYouTubeUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return (
      u.hostname === "youtube.com" ||
      u.hostname === "www.youtube.com" ||
      u.hostname === "youtu.be" ||
      u.hostname === "m.youtube.com"
    );
  } catch {
    return false;
  }
}

/** Bangun perintah yt-dlp buat dijalankan di terminal laptop. */
export function buildYtDlpCommand(url: string, kind: YtDlpKind): string {
  const u = url.trim();
  switch (kind) {
    case "audio":
      return `yt-dlp -f "ba[ext=m4a]/ba" -o "%(title)s.%(ext)s" "${u}"`;
    case "metadata":
      return `yt-dlp --dump-json --no-download "${u}" > video-info.json`;
    case "video":
    default:
      return `yt-dlp -f "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]" -o "%(title)s.%(ext)s" "${u}"`;
  }
}

export const YTDLP_INSTALL_STEPS: string[] = [
  "Install yt-dlp di laptop (sekali saja): pip install -U yt-dlp  — atau: brew install yt-dlp",
  "Paste URL YouTube di atas, pilih jenis download, copy perintahnya.",
  "Jalankan perintah itu di terminal laptop — file tersimpan di folder tempat perintah dijalankan.",
  "Drag-drop file video hasil download ke app ini (langkah 1) — dari sini semua proses jalan di browser.",
];
