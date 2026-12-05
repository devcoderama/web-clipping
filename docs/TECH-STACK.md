# Teknologi yang dipakai (Vercel static / WASM — versi aktif)

Semua pilihan untuk satu orang, tanpa server, tanpa API berbayar. Versi lama (VPS) sudah dihapus dari repo 2026-12-05 — kodenya masih ada di riwayat git.

## Ringkasan

| Lapisan | Pilihan utama | Alternatif | Catatan |
|---|---|---|---|
| App | Vite 6 + React 19 + TypeScript (SPA statis) | Next.js static export | Vite: paling simpel buat WASM, tanpa server |
| Build / deploy | Vercel, Root Directory `apps/browser`, Output `dist` | GitHub Pages / Netlify | Vercel: header COOP/COEP gampang di `vercel.json` |
| Video di browser | ffmpeg.wasm v0.12 (`@ffmpeg/ffmpeg`, core-mt) | FFmpeg native (VPS) | Core di-load dari CDN jsDelivr, bukan dibundle |
| Transkrip di browser | Whisper via `@huggingface/transformers` | faster-whisper (VPS) | Model `tiny`/`base` dari Hugging Face Hub, di-cache |
| Cari momen | Aturan JS (`findMoments.ts`) | `find_moments.py` (VPS) | Tanpa LLM; + heatmap energi lokal |
| Heatmap | `heatmap.ts` (bucket energi dari WAV lokal) | Heatmap YouTube (tidak bisa di browser) | Visual momen panas, tanpa fetch ke YouTube |
| Layout + tracking | MediaPipe `@mediapipe/tasks-vision` 1.3.0 (BlazeFace) | — | Deteksi wajah WASM di browser |
| Loudnorm | Filter `loudnorm` ffmpeg.wasm, two-pass | — | -14 LUFS, `alimiter level=false` |
| Upload YouTube | Google Identity Services + YouTube Data API v3 | — | OAuth + resumable upload dari browser |
| Caption | SRT → ASS (PlayRes 1080x1920) | SRT biasa | Preset sama dengan skill `whisper-subtitles` |
| Storage / DB | **Tidak ada** (Blob + OPFS saja) | SQLite (VPS arsip) | Tutup tab = data hilang |
| Auth | **Tidak ada** (kecuali OAuth YouTube milik user) | Single password (VPS arsip) | Jangan share URL kalau mau privat |
| Pembayaran / AI berbayar | **Tidak ada** | — | — |
| Header wajib | COOP `same-origin` + COEP `require-corp` di `vercel.json` | — | Syarat `SharedArrayBuffer` |

## Detail per teknologi

### Vite + React (apps/browser/)
- SPA statis, `npm run build` → `dist/`. Tidak ada API route, tidak ada SSR.
- State di React state saja. File video di `File` object + MEMFS ffmpeg.wasm.
- Env: cuma `VITE_WHISPER_MODEL=tiny|base` (lihat `.env.example`). Tanpa secret.
- Install: `apps/browser/.npmrc` menyetel `ignore-scripts=true` (atasi postinstall `onnxruntime-node` yang gagal 404 — lihat `docs/DEPLOY-VERCEL.md` §7).

### ffmpeg.wasm v0.12
- API: `new FFmpeg()`, `load({coreURL, wasmURL})`, `writeFile`, `exec`, `readFile`.
- Core multithread: `@ffmpeg/core-mt` — butuh `crossOriginIsolated === true`.
- Core di-load dari `https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@0.12.10/dist/esm` (dan fallback `@ffmpeg/core` single-thread).
- Perintah inti (di `ffmpeg.ts`): ekstrak audio `-ac 1 -ar 16000`, render `-vf crop=ih*9/16:ih,scale=1080:1920,ass=caption.ass -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart`; layout split/facecam pakai `-filter_complex` (`layouts.ts`).
- Loudnorm (di `loudnorm.ts`): pass 1 `loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json` (JSON dari log), pass 2 `loudnorm=…:measured_*:linear=true,alimiter=limit=-1.5dB:level=false,aresample=48000` dengan `-c:v copy`.

### Whisper di browser (@huggingface/transformers)
- `pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny")`, `return_timestamps: true`, chunk 30 dtk.
- Model di-download sekali, di-cache di browser. `tiny` 75 MB, `base` 150 MB.
- `small` (~500 MB) tidak jadi default — terlalu besar buat load pertama di Vercel/browser.
- Bundle browser memakai `onnxruntime-web` (WASM) — BUKAN `onnxruntime-node` (itu cuma dependensi Node dari paket transformers; binary-nya tidak dibutuhkan buat build, lihat `.npmrc`).

### findMoments + heatmap (port JS dari find_moments.py)
- Sinyal browser: transkrip (kata emosi, angka/taruhan, pertanyaan) + energi audio (RMS per detik dari WAV).
- Heatmap lokal (`heatmap.ts`): bucket energi per detik → strip di UI + penanda momen.
- Sinyal yang hilang di browser: heatmap YouTube, komentar, scene change — dicatat di `reason`.
- Window target 45 dtk, maks 5 momen, tanpa tumpang tindih.

### MediaPipe — deteksi wajah + tracking (tracking.ts)
- `@mediapipe/tasks-vision` 1.3.0: `FilesetResolver.forVisionTasks` (wasm dari jsDelivr, di-pin 1.3.0) + `FaceDetector` BlazeFace short-range (model dari Google Storage, ~230 KB).
- Di-load lazy (dynamic import) — hanya bila layout `facecam-v3` / `split-dua` dipakai; bundle utama tidak membengkak (chunk `vision_bundle` terpisah).
- `detectFacecamGeometry`: 12 sample di 180 dtk pertama; heuristik facecam (kecil <25% frame, muncul ≥60% sample, stabil, di sudut/bawah). `trackSpeakerPaths`: sample tiap 0,5 dtk per klip, cluster kiri/kanan, EMA 0.05 + dead zone 25 px + pan-cap, ekspresi ffmpeg `between(t,a,b)*x`.
- Gagal (offline / tidak ada wajah) → return `null` → fallback layout statis. Tidak pernah throw.

### Upload YouTube — GIS + YouTube Data API v3 (youtubeUpload.ts)
- Google Identity Services di-load dari `accounts.google.com/gsi/client` (hanya saat user mau menghubungkan).
- OAuth token client, scope `https://www.googleapis.com/auth/youtube.upload` saja. Client ID dibuat user di Google Cloud (gratis) → disimpan di localStorage (`webclipping.youtube.clientId`). Access token HANYA di memori.
- Resumable upload: POST session (`uploadType=resumable&part=snippet,status`) → PUT chunk 8 MB (`Content-Range`) → 308 lanjut / 200-201 selesai → `https://www.youtube.com/shorts/<id>`. Default privasi Private.
- Kuota default YouTube Data API 10.000 unit/hari (±1.600 unit/upload → ~6 upload/hari). Detail setup: `docs/UPLOAD-YOUTUBE.md`.

### clip-agent-skills — peran di versi browser
Repo: https://github.com/devcoderama/clip-agent-skills — v3.0.1, MIT.
- **Referensi aturan saja**, bukan kode yang dijalankan. Aturan momen, caption ASS, encoding (CRF 18, AAC 384 kbps, -14 LUFS target), dan QA diambil dari skill `youtube-clipping`, `clip-production`, `whisper-subtitles`, `ffmpeg-cut-export`, `clip-qa-gate`, `editing-advanced`.
- Kode Python skill tidak jalan di browser. Alur VPS lengkap (heatmap YouTube, v3-split server-side, upload-package) sudah dihapus dari repo — kodenya masih ada di riwayat git.

### Vercel
- Project Root Directory: `apps/browser`. Framework: Vite. Build: `npm run build`. Output: `dist`. Install: `npm install` (`.npmrc` menangani skip script).
- `vercel.json` di `apps/browser/`: header COOP/COEP untuk semua path, cache immutable buat `/assets/*`.
- Tidak ada Serverless Function, tidak ada Environment Variable secret.

## Yang tidak dipakai (dan kenapa)
- **VPS / Docker / Next.js server / Prisma / SQLite:** versi arsip, bukan versi aktif.
- **LLM / OpenAI / Gemini:** momen dipilih aturan JS.
- **Pembayaran:** pemakaian pribadi.
- **Download video YouTube langsung / heatmap YouTube / auto-post IG-TikTok:** tidak bisa murni browser-only (CORS / butuh server). Yang ada: impor URL (oEmbed + yt-dlp), heatmap energi lokal, upload YouTube saja.
- **GPU:** tidak ada — semua CPU browser.

## Versi yang dipakai
- Vite 6, React 19, TypeScript 5.7
- @ffmpeg/ffmpeg 0.12.15, @ffmpeg/core-mt 0.12.10, @huggingface/transformers 3.x
- @mediapipe/tasks-vision 1.3.0
- Node.js 22 (buat build di Vercel saja, bukan runtime)
