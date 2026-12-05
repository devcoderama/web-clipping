# web-clipping

Web clipping ala OpusClip buat **pemakaian pribadi** — potong video jadi short vertikal + caption otomatis, **langsung di browser**.

**Versi aktif: Vercel static / WASM.** Tidak ada VPS, tidak ada database, tidak ada server, tidak ada upload. Video lo tetap di laptop — yang di-download ke browser cuma kodenya + model Whisper-nya, terus semua proses jalan lokal kayak aplikasi native.

**Tanpa pembayaran, tanpa LLM / AI berbayar, tanpa kredit.** Tidak ada OpenAI, Gemini, Midtrans, atau Stripe di repo ini.

> Status: **skeleton v0.2 (Vercel static/WASM)** — `apps/browser/` (Vite + React + ffmpeg.wasm + Whisper di browser) sudah ada sebagai starter. Skeleton ini ditulis dan di-push, tapi **belum di-build/di-test di VM ini** (tidak ada `npm install` / `vite build` yang dijalankan di sini). Verifikasi build di Vercel / laptop, mulai dari video pendek (1–2 menit) + model `tiny`.
>
> Versi VPS (Next.js + worker Python + SQLite + Docker) sudah **dihapus dari repo** 2026-12-05 biar fokus ke Vercel: `apps/web/`, `apps/worker/`, `docs/SETUP-VPS.md`, `nginx/`, `docker-compose.yml`, `Dockerfile` web/worker, `.env.example`. Kalau suatu saat mau balik ke VPS, kodenya masih bisa diambil dari riwayat git (commit sebelum penghapusan).

## Fitur (pribadi, MVP browser)

- Pilih file video lokal (MP4/MOV/WebM) — drag-drop, tidak di-upload
- Transkrip lokal di browser (Whisper `tiny`/`base` via Transformers.js, model di-cache)
- Cari momen pakai aturan, bukan LLM: kata emosi/punchline, angka/taruhan, energi audio — keluar 3–5 kandidat + skor + alasan
- Render klip pakai ffmpeg.wasm: potong, crop 9:16, scale 1080x1920, bakar caption ASS, H.264 + AAC
- Auto-caption SRT/ASS dari transkrip (per segmen) atau karaoke word-level
- **5 editing tools** (detail di [`docs/EDITING-TOOLS.md`](docs/EDITING-TOOLS.md)): Remotion (title card / lower-third / outro, overlay PNG via Canvas), HyperFrames (lower-third / punch title / subscribe CTA, overlay PNG via Canvas), FFmpeg (preset export TikTok / Shorts / Reels), Whisper (subtitle), yt-dlp (generator perintah buat download referensi di laptop — yt-dlp sendiri tidak bisa jalan di browser)
- QA gate ringkas: durasi 8–180 dtk, caption tidak kosong, file hasil tidak kosong
- Preview + download klip (.mp4) + SRT ke laptop. Tutup tab = data hilang dari browser

Bukan fitur: URL YouTube langsung (browser tidak bisa yt-dlp — download videonya dulu ke laptop, perintahnya dibuatkan app), heatmap YouTube, layout facecam `v3-split`, loudnorm -14 LUFS, multi-user, pembayaran, auto-post. Posting tetap manual lewat browser (YouTube Studio / TikTok / IG).

## Teknologi yang dipakai (Vercel static, pribadi)

| Lapisan | Teknologi | Kenapa ini |
|---|---|---|
| App | Vite 6 + React 19 + TypeScript (SPA statis, `apps/browser/`) | Build jadi file statis `dist/`, di-deploy apa adanya ke Vercel |
| Video di browser | ffmpeg.wasm v0.12 (`@ffmpeg/ffmpeg`, core-mt) | FFmpeg jalan di WebAssembly, potong/crop/caption/loudnorm lokal |
| Transkrip di browser | Whisper via `@huggingface/transformers` (Transformers.js) | Model `tiny` (75 MB) / `base` (150 MB) dari Hugging Face Hub, di-cache di browser |
| Cari momen | Aturan JS di `src/lib/findMoments.ts` (port dari `find_moments.py`) | Tanpa LLM, tanpa heatmap — sinyal transkrip + energi audio |
| Caption | SRT → ASS (PlayRes 1080x1920, Montserrat ExtraBold) | Sama presetnya dengan skill `whisper-subtitles` |
| Hosting | Vercel (static, CDN) | Cuma nyimpen + nyajiin kode. Tidak ada function, database, atau storage video |
| Header wajib | COOP/COEP di `apps/browser/vercel.json` | Syarat `SharedArrayBuffer` buat ffmpeg.wasm multithread |
| Referensi aturan | `clip-agent-skills` v3.0.1 (docs saja, bukan kode yang dijalankan) | Aturan momen, caption, encoding, dan QA diambil dari skill itu — kodenya ditulis ulang ke JS |

Detail lengkap ada di [`docs/TECH-STACK.md`](docs/TECH-STACK.md) dan [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Arsitektur singkat

```
Vercel (static, CDN)
  │  kirim HTML / JS / WASM / model (sekali, lalu di-cache)
  ▼
Browser kamu (Chrome desktop disarankan)
  │  1. pilih file lokal → ffmpeg.wasm ekstrak audio 16kHz
  │  2. Whisper (Transformers.js) → transkrip + timestamp
  │  3. findMoments (JS) → 3–5 momen + skor
  │  4. ffmpeg.wasm → potong + crop 9:16 + bakar caption ASS
  │  5. QA gate → PASS → download .mp4 + .srt
  ▼
Laptop kamu (hasil klip)
```

Tidak ada panah ke server lain. Tidak ada database. Alur lengkap ada di [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Deploy ke Vercel (5 menit)

Di Vercel, buat project baru dari repo ini:
- **Root Directory:** `apps/browser`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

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
│   ├── DEPLOY-VERCEL.md        # deploy ke Vercel + COOP/COEP + batasan
│   ├── EDITING-TOOLS.md        # 5 editing tools (Remotion, HyperFrames, FFmpeg, Whisper, yt-dlp)
│   ├── CLIP-AGENT-SKILLS.md    # referensi aturan dari skill repo
├── apps/browser/               # SATU-SATUNYA app: Vite + React + ffmpeg.wasm + Whisper
│   ├── vercel.json             # header COOP/COEP
│   ├── package.json
│   ├── src/components/         # EditingTools.tsx (UI 5 editing tools)
│   └── src/lib/                # ffmpeg, whisper, subtitles, findMoments, pipeline, qa,
│                               # editingTools, remotion, hyperframes, exportPresets, references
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
- URL YouTube tidak didukung langsung (yt-dlp cuma generator perintah, download tetap di laptop). Heatmap tidak ada. Facecam `v3-split` dan loudnorm belum ada di skeleton. Timestamp kata karaoke diinterpolasi, bukan word-level Whisper sungguhan. Render video penuh Remotion / HyperFrames butuh server — di browser cuma overlay PNG-nya.

## Roadmap (pribadi, browser)

- **v0.2 — MVP browser:** file lokal, Whisper tiny/base, findMoments, render, QA, download + 5 editing tools (Remotion/HyperFrames overlay, preset export, karaoke, generator yt-dlp). Ini yang sekarang.
- **v0.3 — Kualitas:** loudnorm, pilihan rasio, edit klip (trim, ganti judul), re-render satu klip.
- **v0.4 — Nyaman:** layout v3-split sederhana, preset style, simpan project ke OPFS (tetap lokal, tanpa server).

Yang tidak akan ada: pembayaran, kredit, multi-user, LLM berbayar, upload ke server.

Lisensi: MIT.
