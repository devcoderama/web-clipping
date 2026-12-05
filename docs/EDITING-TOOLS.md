# 5 editing tools

Sesuai screenshot yang dikirim user — 5 alat editing dari `clip-agent-skills`
yang dipakai projek ini:

| No | Tool | Peran | Skill | Status di browser | Modul |
|---|---|---|---|---|---|
| 01 | Remotion | video | `remotion-shorts` | Sebagian | `src/lib/remotion.ts` |
| 02 | HyperFrames | graphics | `hyperframes-graphics` | Sebagian | `src/lib/hyperframes.ts` |
| 03 | FFmpeg | cut & export | `ffmpeg-cut-export` | Jalan penuh | `src/lib/ffmpeg.ts` + `src/lib/exportPresets.ts` |
| 04 | Whisper | subtitle | `whisper-subtitles` | Jalan penuh | `src/lib/whisper.ts` + `src/lib/subtitles.ts` |
| 05 | yt-dlp | download references | `yt-dlp-download` | Lokal saja | `src/lib/references.ts` |

UI-nya ada di `src/components/EditingTools.tsx` (langkah 2 di app) — daftar
5 tool + pilihan komposisi/template/preset + generator perintah yt-dlp.
Pilihan itu diteruskan ke `runPipeline()` lewat `PipelineOptions.editing`.

## 01 · Remotion (video)

Komposisi: title card (0–3 dtk), lower-third (0–5 dtk), outro CTA
(3 dtk terakhir). Didefinisikan di `remotion.ts` (fps 30, 1080x1920).

**Batas jujur:** render video penuh Remotion butuh `@remotion/renderer`
(Node) atau Lambda — tidak jalan di Vercel static. Yang jalan di browser:
komposisi di-render jadi PNG transparan lewat Canvas 2D
(`renderRemotionOverlayPng`), lalu di-overlay ke klip oleh ffmpeg.wasm
(`renderClip`, filter `overlay` + `enable='between(t,from,to)'`).

## 02 · HyperFrames (graphics)

Template: lower-third (dtk 3–8), punch title (dtk 0–2), subscribe CTA
(3 dtk terakhir). Didefinisikan di `hyperframes.ts`.

**Batas jujur:** render video HyperFrames penuh butuh browser headless /
server — tidak jalan di Vercel static. Yang jalan di browser: template
di-render jadi PNG transparan lewat Canvas 2D
(`renderHyperframeOverlayPng`), lalu di-overlay ffmpeg.wasm seperti Remotion.

## 03 · FFmpeg (cut & export)

ffmpeg.wasm v0.12 — potong, crop 9:16, scale, bakar caption ASS, overlay
grafis, export H.264/AAC. Preset di `exportPresets.ts`:

- **TikTok** — 1080x1920, CRF 18, AAC 192k (default, sama seperti render lama)
- **YouTube Shorts** — 1080x1920, CRF 20, AAC 160k
- **Instagram Reels** — 1080x1920, CRF 18, AAC 128k

`trimArgs()` di file yang sama: potong cepat tanpa re-encode (stream copy).

## 04 · Whisper (subtitle)

Transkrip lokal via `@huggingface/transformers` (`tiny` 75 MB / `base`
150 MB, di-cache). Dua mode caption di `subtitles.ts`:

- **Per segmen** — SRT/ASS biasa (seperti sebelumnya).
- **Karaoke word-level** — segmen dipecah jadi kata (`splitWords`), tiap
  kata diberi tag ASS `{\kN}`. **Jujur:** timestamp kata di sini
  diinterpolasi merata dari durasi segmen, bukan word-level Whisper
  sungguhan. Buat akurat penuh, Whisper harus dipanggil dengan
  `return_timestamps: "word"` dan kata-katanya dipakai langsung.

## 05 · yt-dlp (download references)

**Tidak bisa jalan di browser** — yt-dlp butuh proses Python + akses
jaringan langsung ke YouTube (CORS memblokir). Jadi di app ini yt-dlp
hadir sebagai generator perintah (`references.ts`):

1. Paste URL YouTube di UI.
2. Pilih jenis: video / audio saja / metadata (dump JSON buat riset momen).
3. Copy perintah `yt-dlp ...`, jalankan di terminal laptop.
4. Drag-drop file hasil download ke langkah 1 — dari sini semua proses
   jalan di browser.

## Yang dihapus dari repo (Vercel static, tidak butuh)

- `nginx/nginx.conf` — tidak ada reverse proxy di Vercel.
- `docker-compose.yml`, `apps/web/Dockerfile`, `apps/worker/Dockerfile` —
  tidak ada Docker di Vercel.
- `.env.example` — isinya cuma contoh `VITE_WHISPER_MODEL=tiny`; tidak
  ada kode yang membacanya (default `tiny` sudah di state awal App.tsx).
  Tidak ada secret di projek ini.
