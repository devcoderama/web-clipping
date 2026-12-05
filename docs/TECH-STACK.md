# Teknologi yang dipakai (Vercel static / WASM — versi aktif)

Semua pilihan untuk satu orang, tanpa server, tanpa API berbayar. Versi lama (VPS) sudah dihapus dari repo 2026-12-05 — kodenya masih ada di riwayat git.

## Ringkasan

| Lapisan | Pilihan utama | Alternatif | Catatan |
|---|---|---|---|
| App | Vite 6 + React 19 + TypeScript (SPA statis) | Next.js static export | Vite: paling simpel buat WASM, tanpa server |
| Build / deploy | Vercel, Root Directory `apps/browser`, Output `dist` | GitHub Pages / Netlify | Vercel: header COOP/COEP gampang di `vercel.json` |
| Video di browser | ffmpeg.wasm v0.12 (`@ffmpeg/ffmpeg`, core-mt) | FFmpeg native (VPS) | Core di-load dari CDN jsDelivr, bukan dibundle |
| Transkrip di browser | Whisper via `@huggingface/transformers` | faster-whisper (VPS) | Model `tiny`/`base` dari Hugging Face Hub, di-cache |
| Cari momen | Aturan JS (`findMoments.ts`) | `find_moments.py` (VPS) | Tanpa LLM, tanpa heatmap |
| Caption | SRT → ASS (PlayRes 1080x1920) | SRT biasa | Preset sama dengan skill `whisper-subtitles` |
| Storage / DB | **Tidak ada** (Blob + OPFS saja) | SQLite (VPS arsip) | Tutup tab = data hilang |
| Auth | **Tidak ada** | Single password (VPS arsip) | Jangan share URL kalau mau privat |
| Pembayaran / AI berbayar | **Tidak ada** | — | — |
| Header wajib | COOP `same-origin` + COEP `require-corp` di `vercel.json` | — | Syarat `SharedArrayBuffer` |

## Detail per teknologi

### Vite + React (apps/browser/)
- SPA statis, `npm run build` → `dist/`. Tidak ada API route, tidak ada SSR.
- State di React state saja. File video di `File` object + MEMFS ffmpeg.wasm.
- Env: cuma `VITE_WHISPER_MODEL=tiny|base` (lihat `.env.example`). Tanpa secret.

### ffmpeg.wasm v0.12
- API: `new FFmpeg()`, `load({coreURL, wasmURL})`, `writeFile`, `exec`, `readFile`.
- Core multithread: `@ffmpeg/core-mt` — butuh `crossOriginIsolated === true`.
- Core di-load dari `https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@0.12.10/dist/esm` (dan fallback `@ffmpeg/core` single-thread).
- Perintah inti (di `ffmpeg.ts`): ekstrak audio `-ac 1 -ar 16000`, render `-vf crop=ih*9/16:ih,scale=1080:1920,ass=caption.ass -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart`.

### Whisper di browser (@huggingface/transformers)
- `pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny")`, `return_timestamps: true`, chunk 30 dtk.
- Model di-download sekali, di-cache di browser. `tiny` 75 MB, `base` 150 MB.
- `small` (~500 MB) tidak jadi default — terlalu besar buat load pertama di Vercel/browser.

### findMoments (port JS dari find_moments.py)
- Sinyal browser: transkrip (kata emosi, angka/taruhan, pertanyaan) + energi audio (RMS per detik dari WAV).
- Sinyal yang hilang di browser: heatmap, komentar, scene change — dicatat di `reason`.
- Window target 45 dtk, maks 5 momen, tanpa tumpang tindih.

### clip-agent-skills — peran di versi browser
Repo: https://github.com/devcoderama/clip-agent-skills — v3.0.1, MIT.
- **Referensi aturan saja**, bukan kode yang dijalankan. Aturan momen, caption ASS, encoding (CRF 18, AAC 384 kbps, -14 LUFS target), dan QA diambil dari skill `youtube-clipping`, `clip-production`, `whisper-subtitles`, `ffmpeg-cut-export`, `clip-qa-gate`, `editing-advanced`.
- Kode Python skill tidak jalan di browser. Alur VPS lengkap (heatmap, v3-split, loudnorm, upload-package) sudah dihapus dari repo — kodenya masih ada di riwayat git.

### Vercel
- Project Root Directory: `apps/browser`. Framework: Vite. Build: `npm run build`. Output: `dist`.
- `vercel.json` di `apps/browser/`: header COOP/COEP untuk semua path, cache immutable buat `/assets/*`.
- Tidak ada Serverless Function, tidak ada Environment Variable secret.

## Yang tidak dipakai (dan kenapa)
- **VPS / Docker / Next.js server / Prisma / SQLite:** versi arsip, bukan versi aktif.
- **LLM / OpenAI / Gemini:** momen dipilih aturan JS.
- **Pembayaran:** pemakaian pribadi.
- **yt-dlp / URL YouTube:** tidak bisa dari browser.
- **GPU:** tidak ada — semua CPU browser.

## Versi yang dipakai
- Vite 6, React 19, TypeScript 5.7
- @ffmpeg/ffmpeg 0.12.15, @ffmpeg/core-mt 0.12.10, @huggingface/transformers 3.x
- Node.js 22 (buat build di Vercel saja, bukan runtime)
