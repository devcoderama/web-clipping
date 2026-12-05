# Arsitektur web-clipping (Vercel static / WASM — versi aktif)

Dokumen ini rancangan sistem yang **aktif**. Satu orang, tanpa VPS, tanpa database, tanpa server. Semua proses jalan di browser (WebAssembly), Vercel cuma menyajikan file statis.

Versi lama (VPS: Next.js + worker Python + SQLite + Docker) masih ada di repo sebagai arsip (`apps/web/`, `apps/worker/`, `docker-compose.yml`, `docs/SETUP-VPS.md`) dan **tidak** dipakai buat deploy ini.

## 1. Prinsip desain

1. **Data tidak pernah naik ke server.** File video dibaca dari `<input type="file">`, diproses di memori/OPFS browser, hasilnya di-download sebagai Blob. Tutup tab = data hilang.
2. **Vercel = file statis.** Tidak ada Serverless Function, tidak ada API route, tidak ada database. Yang dihitung Vercel cuma bandwidth download kode/model sekali.
3. **Tanpa LLM, tanpa API berbayar.** Momen dipilih dari aturan terukur (transkrip + energi audio), transkrip dari Whisper lokal di browser.
4. **Aturan dari skill, kode ditulis ulang.** `clip-agent-skills` v3.0.1 adalah referensi aturan (momen, caption, encoding, QA). Kode Python-nya (`clipkit.py`, `find_moments.py`) tidak bisa jalan di browser — aturannya di-port ke TypeScript di `apps/browser/src/lib/`.
5. **Satu proses sekali jalan.** Tab browser cuma proses satu video dalam satu waktu. Kalau tab ditutup, proses berhenti — tidak ada resume seperti clipkit di server.

## 2. Diagram sistem

```mermaid
flowchart TB
    U[Kamu / Browser<br/>Chrome desktop] -->|GET HTML/JS/WASM| V[Vercel CDN<br/>static dist/]
    V -->|model Whisper| H[Hugging Face Hub<br/>onnx-community/whisper-tiny]
    U -->|File lokal, tidak di-upload| B[Browser: pipeline.ts]
    B -->|ekstrak audio| F[ffmpeg.wasm<br/>core-mt]
    B -->|transkrip| W[Whisper Transformers.js<br/>di-cache IndexedDB]
    B -->|cari momen| M[findMoments.ts<br/>aturan JS]
    B -->|render + caption| F
    B -->|QA| Q[qa.ts]
    B -->|download Blob| D[Laptop kamu<br/>klip .mp4 + .srt]
```

Tidak ada panah dari browser ke database / worker / storage server.

## 3. Komponen (apps/browser/)

### 3.1 App — `src/App.tsx` (Vite + React)

- Pilih file, preview video, pilih model Whisper + jumlah klip, tombol “Proses di browser”.
- Tampilkan status + progress + log, daftar klip + preview + download .mp4/.srt.
- State hidup di React state saja (`JobState` di `src/lib/types.ts`). Refresh halaman = state hilang, klip yang belum di-download hilang.

### 3.2 Pipeline — `src/lib/pipeline.ts` (pengganti clipkit.py, di JS)

| Tahap | Yang dilakukan | Tool |
|---|---|---|
| 1. Load engine | Load ffmpeg.wasm (core-mt kalau `crossOriginIsolated`, kalau tidak fallback single-thread) | `ffmpeg.ts: loadFFmpeg()` |
| 2. Ekstrak audio | Tulis file ke MEMFS ffmpeg, ekstrak WAV 16kHz mono | `ffmpeg.ts: extractAudio16k()` |
| 3. Transkrip | Whisper di browser → segmen + timestamp | `whisper.ts: transcribeAudio()` |
| 4. Cari momen | Skor segmen (kata emosi, angka/taruhan, energi audio), ambil 3–5 terbaik tanpa tumpang tindih, window 45 dtk | `findMoments.ts` |
| 5. Render | Per momen: buat SRT → ASS, ffmpeg potong + crop 9:16 + scale 1080x1920 + bakar caption + H.264/AAC | `ffmpeg.ts: renderClip()`, `qa.ts: srtFromSegments(), assFromSrt()` |
| 6. QA | Durasi 8–180 dtk, caption tidak kosong, file tidak kosong | `qa.ts: qaCheck()` |
| 7. Download | Blob → `URL.createObjectURL` → link download di App.tsx | — |

### 3.3 Cari momen — tanpa LLM, tanpa heatmap

Aturan di `findMoments.ts` (port dari `find_moments.py`):
- Kata emosi/punchline: +25, angka/taruhan: +15, pertanyaan: +10, durasi kalimat pas: +5, energi audio >1,5x rata-rata: +10. Skor dasar 40, maks 100.
- **Yang tidak ada di browser:** heatmap YouTube (butuh yt-dlp), komentar YouTube, scene change (butuh OpenCV), tawa/teriakan terpisah. Itu dicatat di `reason` tiap momen, biar skornya jujur.

### 3.4 Transkrip — Whisper di browser

- Model: `tiny` (75 MB, default) atau `base` (150 MB). `small` (~500 MB) sengaja tidak jadi default.
- `return_timestamps: true`, chunk 30 dtk, stride 5 dtk. Model di-cache di browser setelah download pertama.
- Timing `tiny`/`base` cukup buat caption per segmen. Caption karaoke word-level adalah TODO v0.3.

### 3.5 Storage — tidak ada

- Tidak ada database, tidak ada `/data`, tidak ada MinIO/S3.
- File input: `File` object di memori browser + MEMFS ffmpeg.wasm.
- File output: `Blob` di memori, di-download lewat link. Tidak disimpan di server, tidak disimpan permanen di browser (kecuali user download manual).
- Kalau mau simpan project antar sesi, TODO v0.4: OPFS (Origin Private File System) — tetap lokal, tanpa server.

### 3.6 Auth — tidak ada

- Tidak ada login, password, atau registrasi. Siapa pun yang punya URL Vercel bisa buka — tapi video mereka tetap di laptop mereka masing-masing, tidak nyangkut di server.
- Kalau mau dibatasi buat pribadi saja, jangan share URL-nya, atau pasang Vercel Password Protection / login sederhana di depan (bukan di repo ini).

## 4. Alur end-to-end

1. Buka URL Vercel → browser download HTML/JS/WASM (+ model Whisper saat pertama dipakai).
2. Pilih file video lokal → preview di `<video>`.
3. Klik “Proses di browser” → ekstrak audio → Whisper → cari momen → render per momen → QA.
4. Klip muncul dengan skor + preview → Download .mp4 + .srt.
5. Posting manual ke YouTube/TikTok/IG lewat browser.

## 5. Keamanan & privasi (pribadi)

- Video tidak pernah keluar dari perangkat. Tidak ada upload, tidak ada log server tentang video lo.
- Jangan commit `.env` (isinya cuma `VITE_WHISPER_MODEL`, tanpa secret — lihat `.env.example`).
- Model Whisper di-load dari Hugging Face Hub (CDN publik) — itu cuma download model, bukan upload video.

## 6. Yang sengaja tidak dipakai

- **VPS / Docker / worker Python / SQLite / Prisma:** itu versi arsip, bukan versi aktif.
- **LLM / OpenAI / Gemini:** momen dipilih aturan JS, bukan model chat.
- **Pembayaran / Midtrans / Stripe / kredit:** pemakaian pribadi.
- **Serverless Function Vercel:** tidak ada — semua proses di browser, function akan timeout dan tidak dibutuhkan.
- **yt-dlp / URL YouTube:** tidak bisa dari browser (CORS + butuh server).

## 7. Definisi selesai (MVP browser)

- Video pendek (1–2 menit, file lokal) → 3 klip 1080x1920 + caption, QA PASS, bisa di-download, di Chrome desktop.
- `crossOriginIsolated === true` setelah deploy Vercel (header COOP/COEP aktif).
- Build Vercel hijau dari `apps/browser` (Root Directory `apps/browser`, Vite).
