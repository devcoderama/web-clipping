# web-clipping

Web clipping ala OpusClip buat **pemakaian pribadi** — potong video jadi short vertikal + caption otomatis, **langsung di browser**.

**Versi aktif: Vercel static / WASM.** Tidak ada VPS, tidak ada database, tidak ada server, tidak ada upload. Video lo tetap di laptop — yang di-download ke browser cuma kodenya + model Whisper-nya, terus semua proses jalan lokal kayak aplikasi native.

**Tanpa pembayaran, tanpa LLM / AI berbayar, tanpa kredit.** Tidak ada OpenAI, Gemini, Midtrans, atau Stripe di repo ini.

> Status: **skeleton v0.2 (Vercel static/WASM)** — `apps/browser/` (Vite + React + ffmpeg.wasm + Whisper di browser) sudah ada sebagai starter. Skeleton ini ditulis dan di-push, tapi **belum di-build/di-test di VM ini** (tidak ada `npm install` / `vite build` yang dijalankan di sini). Verifikasi build di Vercel / laptop, mulai dari video pendek (1–2 menit) + model `tiny`.
>
> Versi lama (VPS) masih ada di repo sebagai arsip, tapi **tidak dipakai** buat deploy Vercel: `apps/web/` (Next.js + Prisma SQLite), `apps/worker/` (Python clipkit), `docker-compose.yml`, `docs/SETUP-VPS.md`. Jangan deploy dua versi sekaligus — pilih `apps/browser`.

## Fitur (pribadi, MVP browser)

- Pilih file video lokal (MP4/MOV/WebM) — drag-drop, tidak di-upload
- Transkrip lokal di browser (Whisper `tiny`/`base` via Transformers.js, model di-cache)
- Cari momen pakai aturan, bukan LLM: kata emosi/punchline, angka/taruhan, energi audio — keluar 3–5 kandidat + skor + alasan
- Render klip pakai ffmpeg.wasm: potong, crop 9:16, scale 1080x1920, bakar caption ASS, H.264 + AAC
- Auto-caption SRT/ASS dari transkrip (per segmen)
- QA gate ringkas: durasi 8–180 dtk, caption tidak kosong, file hasil tidak kosong
- Preview + download klip (.mp4) + SRT ke laptop. Tutup tab = data hilang dari browser

Bukan fitur: URL YouTube langsung (browser tidak bisa yt-dlp — download videonya dulu ke laptop), heatmap YouTube, layout facecam `v3-split`, loudnorm -14 LUFS, caption karaoke word-level, multi-user, pembayaran, auto-post. Posting tetap manual lewat browser (YouTube Studio / TikTok / IG).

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
├── .env.example                # cuma VITE_WHISPER_MODEL, tanpa secret
├── docs/
│   ├── ARCHITECTURE.md         # rancangan browser/WASM (yang aktif)
│   ├── TECH-STACK.md           # teknologi browser/WASM
│   ├── DEPLOY-VERCEL.md        # deploy ke Vercel + COOP/COEP + batasan
│   ├── CLIP-AGENT-SKILLS.md    # referensi aturan dari skill repo
│   └── SETUP-VPS.md            # ARSIP versi VPS (tidak dipakai buat Vercel)
├── apps/browser/               # AKTIF: Vite + React + ffmpeg.wasm + Whisper
│   ├── vercel.json             # header COOP/COEP
│   ├── package.json
│   └── src/lib/                # ffmpeg.ts, whisper.ts, findMoments.ts, pipeline.ts, qa.ts
├── apps/web/                   # ARSIP VPS: Next.js + Prisma SQLite
├── apps/worker/                # ARSIP VPS: Python clipkit wrapper
├── docker-compose.yml          # ARSIP VPS (web + worker + nginx)
└── vendor/clip-agent-skills/   # submodule (referensi aturan, ARSIP VPS)
```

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
- URL YouTube tidak didukung. Heatmap tidak ada. Facecam `v3-split` dan loudnorm belum ada di skeleton.

## Roadmap (pribadi, browser)

- **v0.2 — MVP browser:** file lokal, Whisper tiny/base, findMoments, render, QA, download. Ini yang sekarang.
- **v0.3 — Kualitas:** caption karaoke word-level, loudnorm, pilihan rasio, edit klip (trim, ganti judul), re-render satu klip.
- **v0.4 — Nyaman:** layout v3-split sederhana, preset style, simpan project ke OPFS (tetap lokal, tanpa server).

Yang tidak akan ada: pembayaran, kredit, multi-user, LLM berbayar, upload ke server.

Lisensi: MIT.
