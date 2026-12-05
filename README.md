# web-clipping

Web clipping ala OpusClip buat **pemakaian pribadi** — potong video jadi short vertikal + caption otomatis, **langsung di browser**.

**Versi aktif: Vercel static / WASM.** Tidak ada VPS, tidak ada database, tidak ada server, tidak ada upload. Video lo tetap di laptop — yang di-download ke browser cuma kodenya + model Whisper-nya, terus semua proses jalan lokal kayak aplikasi native.

**Tanpa pembayaran, tanpa LLM / AI berbayar, tanpa kredit.** Tidak ada OpenAI, Gemini, Midtrans, atau Stripe di repo ini.

> Status: **v0.3 (Vercel static/WASM)** — `apps/browser/` (Vite + React + ffmpeg.wasm + Whisper di browser) + loudnorm -14 LUFS, heatmap energi lokal, layout split-dua / facecam-v3 + tracking pembicara (MediaPipe), impor URL YouTube, dan auto-upload YouTube. Build **terverifikasi lolos** di VM ini (5 Des 2026): `npm install` (berkat `.npmrc`, lihat bawah) + `npm run build` (tsc + vite) hijau.
>
> Versi VPS (Next.js + worker Python + SQLite + Docker) sudah **dihapus dari repo** 2026-12-05 biar fokus ke Vercel: `apps/web/`, `apps/worker/`, `docs/SETUP-VPS.md`, `nginx/`, `docker-compose.yml`, `Dockerfile` web/worker, `.env.example`. Kalau suatu saat mau balik ke VPS, kodenya masih bisa diambil dari riwayat git (commit sebelum penghapusan).

## Fitur (pribadi, browser)

- Pilih file video lokal (MP4/MOV/WebM) — drag-drop, tidak di-upload
- Transkrip lokal di browser (Whisper `tiny`/`base` via Transformers.js, model di-cache)
- Cari momen pakai aturan, bukan LLM: kata emosi/punchline, angka/taruhan, energi audio — keluar 3–5 kandidat + skor + alasan
- **Heatmap energi lokal** — strip energi per detik di sepanjang video + penanda momen (klik bar buat seek, klik momen buat loncat ke klipnya). Ini heatmap dari audio video itu sendiri, bukan heatmap "most replayed" YouTube (yang itu tidak bisa diambil dari browser — CORS).
- Render klip pakai ffmpeg.wasm: potong, crop 9:16, scale 1080x1920, bakar caption ASS, H.264 + AAC
- **Layout klip** (pilih di UI): `center-crop` (default, perilaku lama), `split-dua` (2 orang kiri-kanan jadi atas-bawah 1080x960 — buat podcast/talk), `facecam-v3` (gameplay atas 1080x1240 + panel facecam bawah 1080x680 — panel dicari otomatis dari deteksi wajah MediaPipe; bila tidak ketemu, fallback ke split-dua)
- **Reframe ngikutin pembicara** — di layout split-dua, crop tiap panel digeser halus mengikuti wajah pembicara (EMA + dead zone + pan-cap, dihitung dari deteksi wajah per 0,5 dtk). Bila deteksi gagal, dipakai split statis — tidak pernah crash.
- **Loudnorm -14 LUFS** (aktif default, bisa dimatikan) — two-pass per klip: ukur → terapkan (`loudnorm` + `alimiter level=false` + `aresample 48000`, video di-copy). Hasil ukur LUFS + true peak tampil di QA tiap klip.
- Auto-caption SRT/ASS dari transkrip (per segmen) atau karaoke word-level
- **5 editing tools** (detail di [`docs/EDITING-TOOLS.md`](docs/EDITING-TOOLS.md)): Remotion (title card / lower-third / outro, overlay PNG via Canvas), HyperFrames (lower-third / punch title / subscribe CTA, overlay PNG via Canvas), FFmpeg (preset export TikTok / Shorts / Reels), Whisper (subtitle), yt-dlp (generator perintah buat download referensi di laptop — yt-dlp sendiri tidak bisa jalan di browser)
- **Impor URL YouTube** — tempel URL (watch / youtu.be / shorts / live) → app ambil info video (judul, author, thumbnail via oEmbed) + bikinkan perintah yt-dlp yang siap copy-paste. Download videonya di laptop, lalu drag-drop file hasilnya ke app. (Download video YouTube langsung dari browser TIDAK BISA — CORS + YouTube memblokir.)
- **Auto-upload YouTube** — hubungkan akun Google (OAuth di browser, Client ID disimpan di localStorage saja) lalu upload klip langsung ke YouTube Data API dari browser (resumable upload, progress tampil). Default privasi Private — review dulu di Studio baru ubah ke Public. Setup Client ID: [`docs/UPLOAD-YOUTUBE.md`](docs/UPLOAD-YOUTUBE.md).
- QA gate: durasi 8–180 dtk, caption tidak kosong, file hasil tidak kosong, **loudness -14 LUFS ±2 + true peak ≤ -1.0 dBTP** (bila loudnorm aktif)
- Preview + download klip (.mp4) + SRT ke laptop. Tutup tab = data hilang dari browser

Bukan fitur: multi-user, pembayaran, auto-post Instagram/TikTok (butuh server + URL video publik — tidak bisa murni browser-only; posting IG/TikTok tetap manual). Heatmap yang ada adalah heatmap energi lokal, bukan heatmap YouTube. Download video YouTube langsung tidak bisa — yang ada impor URL (info + perintah yt-dlp).

## Teknologi yang dipakai (Vercel static, pribadi)

| Lapisan | Teknologi | Kenapa ini |
|---|---|---|
| App | Vite 6 + React 19 + TypeScript (SPA statis, `apps/browser/`) | Build jadi file statis `dist/`, di-deploy apa adanya ke Vercel |
| Video di browser | ffmpeg.wasm v0.12 (`@ffmpeg/ffmpeg`, core-mt) | FFmpeg jalan di WebAssembly, potong/crop/caption/loudnorm/layout lokal |
| Transkrip di browser | Whisper via `@huggingface/transformers` (Transformers.js) | Model `tiny` (75 MB) / `base` (150 MB) dari Hugging Face Hub, di-cache di browser |
| Cari momen | Aturan JS di `src/lib/findMoments.ts` (port dari `find_moments.py`) | Tanpa LLM — sinyal transkrip + energi audio (+ heatmap energi lokal) |
| Heatmap | `src/lib/heatmap.ts` (bucket energi dari WAV lokal) | Visual momen panas tanpa fetch ke YouTube |
| Layout + tracking | MediaPipe `@mediapipe/tasks-vision` 1.3.0 (BlazeFace, WASM) + `src/lib/layouts.ts` / `tracking.ts` | Deteksi wajah di browser buat facecam-v3 + reframe pembicara |
| Loudnorm | Filter `loudnorm` ffmpeg.wasm, two-pass (`src/lib/loudnorm.ts`) | -14 LUFS, TP ≤ -1.0, alimiter `level=false` |
| Upload YouTube | Google Identity Services (GIS) + YouTube Data API v3 (resumable upload) | OAuth + upload langsung dari browser, tanpa server |
| Caption | SRT → ASS (PlayRes 1080x1920, Montserrat ExtraBold) | Sama presetnya dengan skill `whisper-subtitles` |
| Hosting | Vercel (static, CDN) | Cuma nyimpen + nyajiin kode. Tidak ada function, database, atau storage video |
| Header wajib | COOP/COEP di `apps/browser/vercel.json` | Syarat `SharedArrayBuffer` buat ffmpeg.wasm multithread |
| Referensi aturan | `clip-agent-skills` v3.0.1 (docs saja, bukan kode yang dijalankan) | Aturan momen, caption, encoding, dan QA diambil dari skill itu — kodenya ditulis ulang ke JS |

Detail lengkap ada di [`docs/TECH-STACK.md`](docs/TECH-STACK.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), dan [`docs/BROWSER-ONLY.md`](docs/BROWSER-ONLY.md) (model browser-only: apa yang di-download ke browser, apa yang jalan di mana).

## Arsitektur singkat

```
Vercel (static, CDN)
  │  kirim HTML / JS / WASM / model (sekali, lalu di-cache)
  ▼
Browser kamu (Chrome desktop disarankan)
  │  1. pilih file lokal → ffmpeg.wasm ekstrak audio 16kHz
  │  2. Whisper (Transformers.js) → transkrip + timestamp
  │  3. findMoments (JS) → 3–5 momen + skor (+ heatmap energi lokal)
  │  4. ffmpeg.wasm → potong + layout (center-crop / split-dua / facecam-v3)
  │     + bakar caption ASS → loudnorm -14 LUFS (two-pass)
  │  5. QA gate (termasuk loudness) → PASS → download .mp4 + .srt
  │     atau upload langsung ke YouTube (GIS OAuth)
  ▼
Laptop kamu (hasil klip) / YouTube (bila di-upload)
```

Tidak ada panah ke server lain. Tidak ada database. Alur lengkap ada di [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Deploy ke Vercel (5 menit)

Di Vercel, buat project baru dari repo ini:
- **Root Directory:** `apps/browser`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Install Command:** `npm install` (apa adanya — file `apps/browser/.npmrc` sudah menyetel `ignore-scripts=true`, jadi Vercel otomatis melewati postinstall `onnxruntime-node` yang gagal 404; lihat [`docs/DEPLOY-VERCEL.md`](docs/DEPLOY-VERCEL.md))

`vercel.json` di `apps/browser/` sudah berisi header COOP/COEP. Langkah lengkap + cara cek `crossOriginIsolated` ada di [`docs/DEPLOY-VERCEL.md`](docs/DEPLOY-VERCEL.md).

Jalankan lokal:
```bash
cd apps/browser
npm install
npm run dev
```

## Struktur repo

```
web-clipping/
├── README.md
├── docs/
│   ├── ARCHITECTURE.md         # rancangan browser/WASM (yang aktif)
│   ├── TECH-STACK.md           # teknologi browser/WASM
│   ├── DEPLOY-VERCEL.md        # deploy ke Vercel + COOP/COEP + batasan + solusi onnxruntime
│   ├── BROWSER-ONLY.md         # model browser-only: Vercel = code saja, data ke browser
│   ├── UPLOAD-YOUTUBE.md       # setup Google Cloud buat auto-upload YouTube
│   ├── EDITING-TOOLS.md        # 5 editing tools (Remotion, HyperFrames, FFmpeg, Whisper, yt-dlp)
│   ├── CLIP-AGENT-SKILLS.md    # referensi aturan dari skill repo
├── apps/browser/               # SATU-SATUNYA app: Vite + React + ffmpeg.wasm + Whisper
│   ├── .npmrc                  # ignore-scripts=true (atasi postinstall onnxruntime-node)
│   ├── vercel.json             # header COOP/COEP
│   ├── package.json
│   ├── src/components/         # EditingTools.tsx, HeatmapStrip.tsx, YouTubeImport.tsx,
│   │                           # YouTubeSettings.tsx, YouTubeUploadButton.tsx
│   └── src/lib/                # ffmpeg, whisper, subtitles, findMoments, pipeline, qa,
│                               # editingTools, remotion, hyperframes, exportPresets, references,
│                               # loudnorm, heatmap, layouts, youtube, youtubeUpload, tracking
└── vendor/clip-agent-skills/   # submodule (referensi aturan saja)
```
Dihapus (tidak butuh di Vercel): `apps/web/`, `apps/worker/`, `docs/SETUP-VPS.md`, `nginx/`, `docker-compose.yml`, `Dockerfile` web/worker, `.env.example`.

## Perkiraan biaya (pribadi)

| Kebutuhan | Perkiraan |
|---|---|
| Vercel (static, personal) | **$0** (free tier cukup buat pribadi) |
| VPS | **$0 — tidak dipakai** |
| OpenAI / Gemini / Whisper API / Midtrans / Stripe | **$0 — tidak dipakai** |
| Domain (opsional, `.vercel.app` gratis) | $0 |

Total: **$0**. Yang dibayar cuma listrik + laptop lo sendiri.

## Batasan (jujur)

- Video panjang / besar (&gt;30 menit, &gt;1–2 GB) lambat dan rawan crash tab — batas browser, bukan bug.
- Load pertama berat: download WASM + model Whisper (75–150 MB) dulu, baru bisa mulai. Setelah itu ke-cache.
- Safari iOS: WASM multithread + penyimpanan browser terbatas, hasil bisa beda dari Chrome desktop.
- URL YouTube tidak bisa di-download langsung dari browser (CORS + YouTube memblokir) — yang ada impor URL: info video + perintah yt-dlp. Heatmap yang ada adalah heatmap energi lokal, bukan heatmap "most replayed" YouTube. Timestamp kata karaoke diinterpolasi, bukan word-level Whisper sungguhan. Render video penuh Remotion / HyperFrames butuh server — di browser cuma overlay PNG-nya.
- Layout facecam-v3 + tracking pembicara butuh deteksi wajah (MediaPipe, download model ~230 KB sekali). Bila deteksi gagal / tidak ada wajah, fallback ke layout statis — klip tetap jadi.
- Auto-upload YouTube butuh OAuth Client ID sendiri (gratis, lihat `docs/UPLOAD-YOUTUBE.md`) dan kena kuota YouTube Data API (~6 upload/hari di kuota default). IG/TikTok tetap manual.

## Roadmap (pribadi, browser)

- **v0.2 — MVP browser:** file lokal, Whisper tiny/base, findMoments, render, QA, download + 5 editing tools (Remotion/HyperFrames overlay, preset export, karaoke, generator yt-dlp). Selesai.
- **v0.3 — Kualitas + layout + upload (SELESAI 5 Des 2026):** loudnorm -14 LUFS two-pass + ukur loudness di QA, heatmap energi lokal, layout split-dua + facecam-v3 + reframe ngikutin pembicara (MediaPipe), impor URL YouTube (oEmbed + yt-dlp), auto-upload YouTube (GIS OAuth, default Private).
- **v0.4 — Nyaman:** pilihan rasio, edit klip (trim, ganti judul), re-render satu klip, preset style, simpan project ke OPFS (tetap lokal, tanpa server).

Yang tidak akan ada: pembayaran, kredit, multi-user, LLM berbayar, upload ke server.

Lisensi: MIT.
