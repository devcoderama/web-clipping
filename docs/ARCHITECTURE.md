# Arsitektur web-clipping (Vercel static / WASM — versi aktif)

Dokumen ini rancangan sistem yang **aktif**. Satu orang, tanpa VPS, tanpa database, tanpa server. Semua proses jalan di browser (WebAssembly), Vercel cuma menyajikan file statis.

Versi lama (VPS: Next.js + worker Python + SQLite + Docker) sudah **dihapus dari repo** 2026-12-05 biar fokus ke Vercel — kodenya masih bisa diambil dari riwayat git kalau suatu saat mau balik.

Model browser-only dijelaskan lengkap di [`BROWSER-ONLY.md`](BROWSER-ONLY.md) (apa yang di-download ke browser, apa yang jalan di mana, dan apa yang tidak bisa karena model ini).

## 1. Prinsip desain

1. **Data tidak pernah naik ke server.** File video dibaca dari `<input type="file">`, diproses di memori/OPFS browser, hasilnya di-download sebagai Blob. Tutup tab = data hilang.
2. **Vercel = file statis.** Tidak ada Serverless Function, tidak ada API route, tidak ada database. Yang dihitung Vercel cuma bandwidth download kode/model sekali.
3. **Tanpa LLM, tanpa API berbayar.** Momen dipilih dari aturan terukur (transkrip + energi audio), transkrip dari Whisper lokal di browser. Satu-satunya API Google yang dipakai adalah YouTube Data API v3 buat upload (gratis, kuota default, OAuth milik user sendiri — lihat `docs/UPLOAD-YOUTUBE.md`).
4. **Aturan dari skill, kode ditulis ulang.** `clip-agent-skills` v3.0.1 adalah referensi aturan (momen, caption, encoding, QA). Kode Python-nya (`clipkit.py`, `find_moments.py`) tidak bisa jalan di browser — aturannya di-port ke TypeScript di `apps/browser/src/lib/`.
5. **Satu proses sekali jalan.** Tab browser cuma proses satu video dalam satu waktu. Kalau tab ditutup, proses berhenti — tidak ada resume seperti clipkit di server.
6. **Gagal di satu fitur ≠ gagal total.** Loudnorm gagal → klip asli tetap dipakai (tanpa normalisasi). Deteksi wajah gagal → layout statis. Upload gagal → klip tetap bisa di-download. Setiap fitur baru punya fallback, bukan titik gagal tunggal.

## 2. Diagram sistem

```mermaid
flowchart TB
    U[Kamu / Browser<br/>Chrome desktop] -->|GET HTML/JS/WASM| V[Vercel CDN<br/>static dist/]
    V -->|model Whisper| H[Hugging Face Hub<br/>onnx-community/whisper-tiny]
    V -->|wasm + model BlazeFace| M[jsDelivr + Google Storage<br/>@mediapipe/tasks-vision]
    U -->|File lokal, tidak di-upload| B[Browser: pipeline.ts]
    B -->|ekstrak audio| F[ffmpeg.wasm<br/>core-mt]
    B -->|transkrip| W[Whisper Transformers.js<br/>di-cache IndexedDB]
    B -->|cari momen + heatmap| Mo[findMoments.ts + heatmap.ts<br/>aturan JS + energi audio]
    B -->|deteksi wajah + tracking| T[MediaPipe BlazeFace<br/>tracking.ts]
    B -->|render + layout + caption| F
    B -->|loudnorm -14 LUFS| L[loudnorm.ts<br/>two-pass, video di-copy]
    B -->|QA| Q[qa.ts<br/>+ loudness LUFS/TP]
    B -->|download Blob| D[Laptop kamu<br/>klip .mp4 + .srt]
    B -->|upload (opsional, OAuth user)| Y[YouTube Data API v3<br/>resumable upload]
```

Tidak ada panah dari browser ke database / worker / storage server. Satu-satunya panah keluar ke pihak ketiga adalah: CDN model (download), oEmbed YouTube (info video), dan YouTube Data API (upload — hanya bila user menghubungkan akunnya).

## 3. Komponen (apps/browser/)

### 3.1 App — `src/App.tsx` (Vite + React)

- Pilih file, preview video, pilih model Whisper + jumlah klip + layout, tombol “Proses di browser”.
- Tampilkan status + progress + log, strip heatmap energi + momen, daftar klip + preview + download .mp4/.srt + upload ke YouTube per klip.
- Pengaturan YouTube (Client ID + hubungkan/putuskan) sebagai card sendiri.
- State hidup di React state saja (`JobState` di `src/lib/types.ts`). Refresh halaman = state hilang, klip yang belum di-download hilang. Client ID YouTube adalah satu-satunya yang menetap (localStorage).

### 3.2 Pipeline — `src/lib/pipeline.ts` (pengganti clipkit.py, di JS)

| Tahap | Yang dilakukan | Tool |
|---|---|---|
| 1. Load engine | Load ffmpeg.wasm (core-mt kalau `crossOriginIsolated`, kalau tidak fallback single-thread) | `ffmpeg.ts: loadFFmpeg()` |
| 2. Ekstrak audio | Tulis file ke MEMFS ffmpeg, ekstrak WAV 16kHz mono | `ffmpeg.ts: extractAudio16k()` |
| 3. Transkrip | Whisper di browser → segmen + timestamp | `whisper.ts: transcribeAudio()` |
| 4. Cari momen + heatmap | Skor segmen (kata emosi, angka/taruhan, energi audio), ambil 3–5 terbaik tanpa tumpang tindih, window 45 dtk; kirim bucket energi + momen ke UI | `findMoments.ts`, `heatmap.ts: bucketsFromEnergy()` |
| 5. Facecam / tracking | Bila layout `facecam-v3`: deteksi panel facecam (sekali per job). Bila `split-dua`: tracking pembicara per klip. Gagal → fallback layout statis | `tracking.ts` (MediaPipe) |
| 6. Render | Per momen: buat SRT → ASS, ffmpeg potong + layout (center-crop / split-dua / facecam-v3) + bakar caption + overlay grafis + H.264/AAC | `ffmpeg.ts: renderClip()`, `layouts.ts: layoutBaseChain()`, `qa.ts: srtFromSegments(), assFromSrt()` |
| 7. Loudnorm | Two-pass per klip (ukur → terapkan, video di-copy). Bila toggle mati / gagal → klip asli dipakai | `loudnorm.ts: normalizeClipLoudness()` |
| 8. QA | Durasi 8–180 dtk, caption tidak kosong, file tidak kosong, **loudness -14 LUFS ±2 + true peak ≤ -1.0 dBTP** (bila loudnorm aktif) | `qa.ts: qaCheck()` |
| 9. Download / upload | Blob → `URL.createObjectURL` → link download di App.tsx; atau upload ke YouTube (resumable, default Private) | `youtubeUpload.ts` |

### 3.3 Cari momen + heatmap — tanpa LLM, tanpa heatmap YouTube

Aturan di `findMoments.ts` (port dari `find_moments.py`):
- Kata emosi/punchline: +25, angka/taruhan: +15, pertanyaan: +10, durasi kalimat pas: +5, energi audio >1,5x rata-rata: +10. Skor dasar 40, maks 100.
- **Heatmap energi lokal** (`heatmap.ts`): bucket energi per detik dari WAV yang sama (`energyFromWav`), dinormalisasi 0..1, ditampilkan sebagai strip di UI + penanda momen (klik = seek / pilih momen). Ini BUKAN heatmap "most replayed" YouTube — data itu tidak bisa diambil dari browser (CORS + API internal YouTube), dan tidak dicoba.
- **Yang tetap tidak ada di browser:** heatmap YouTube, komentar YouTube, scene change (butuh OpenCV), tawa/teriakan terpisah. Itu dicatat di `reason` tiap momen, biar skornya jujur.

### 3.4 Transkrip — Whisper di browser

- Model: `tiny` (75 MB, default) atau `base` (150 MB). `small` (~500 MB) sengaja tidak jadi default.
- `return_timestamps: true`, chunk 30 dtk, stride 5 dtk. Model di-cache di browser setelah download pertama.
- Caption karaoke word-level sudah ada (`subtitles.ts`, timestamp kata diinterpolasi — bukan word-level Whisper sungguhan, itu dicatat jujur di kode).

### 3.5 Layout + tracking — MediaPipe di browser

- Layout dipilih user di UI (`RenderLayout`: `center-crop` | `split-dua` | `facecam-v3`, lihat `layouts.ts`). Caption ASS + overlay selalu dibakar di atas hasil layout (label `[base]`), jadi tidak ada layout yang merusak caption.
- `split-dua`: frame dibelah kiri-kanan → atas-bawah 1080x960 (vstack). Murni filter ffmpeg — tanpa deteksi wajah pun jalan.
- `facecam-v3`: panel facecam dicari `tracking.ts` (BlazeFace, 12 sample di 180 dtk pertama; heuristik: kecil + sering muncul + stabil + di sudut/bawah). Tidak ketemu → fallback `split-dua`.
- Tracking pembicara (`trackSpeakerPaths`): per klip, sample tiap 0,5 dtk, wajah di-cluster kiri/kanan, crop-x tiap panel dihaluskan EMA 0.05 + dead zone 25 px + pan-cap, lalu dirangkai jadi ekspresi ffmpeg `between(t,a,b)*x`. Gagal / tidak ada wajah → split statis.
- MediaPipe di-load lazy (dynamic import) — bundle utama tidak membengkak; runtime wasm + model (~230 KB) di-download dari CDN hanya bila layout membutuhkannya. Offline → `null` → fallback.

### 3.6 Loudnorm — two-pass di browser

- `loudnorm.ts`: pass 1 ukur (`loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json`, JSON ditangkap dari log ffmpeg), pass 2 terapkan (parameter `measured_*` + `alimiter=limit=-1.5dB:level=false` + `aresample=48000`), lalu ukur ulang buat laporan.
- Video di-copy (`-c:v copy`) — hanya audio di-encode ulang. `alimiter level=false` itu wajib: default `level=true` menambah makeup gain → overshoot (terbukti -12,64 LUFS padahal target -14).
- `normalizeClipLoudness` tidak pernah throw — gagal → `applied: false`, pipeline pakai klip asli, QA tidak menampilkan check loudness.

### 3.7 YouTube — impor URL + upload, dari browser

- **Impor URL** (`youtube.ts` + `YouTubeImport.tsx`): parse video ID (watch / youtu.be / shorts / live / embed / music), fetch info via oEmbed publik (`youtube.com/oembed`, CORS diizinkan, tanpa API key), tampilkan judul/author/thumbnail, lalu bikinkan perintah `yt-dlp` (dari `references.ts`) buat dijalankan di laptop. Download video YouTube langsung dari browser TIDAK BISA (CORS + YouTube memblokir) — dan tidak dicoba.
- **Upload** (`youtubeUpload.ts` + `YouTubeSettings.tsx` + `YouTubeUploadButton.tsx`): Google Identity Services (GIS) di-load dari CDN Google; user paste OAuth Client ID sendiri (disimpan di localStorage saja); access token HANYA di memori (hilang saat tab ditutup). Upload resumable ke YouTube Data API v3 (POST session → PUT chunk 8 MB → progress). Default privasi Private. Token kedaluwarsa → minta hubungkan ulang. Detail setup: `docs/UPLOAD-YOUTUBE.md`.
- **IG/TikTok tetap manual** — auto-post ke sana butuh server + URL video publik (IG Graph API) / client secret di server (TikTok API). Keduanya tidak bisa murni browser-only.

### 3.8 Storage — tidak ada

- Tidak ada database, tidak ada `/data`, tidak ada MinIO/S3.
- File input: `File` object di memori browser + MEMFS ffmpeg.wasm.
- File output: `Blob` di memori, di-download lewat link. Tidak disimpan di server, tidak disimpan permanen di browser (kecuali user download manual).
- Satu-satunya yang menetap antar sesi: model Whisper + wasm/model MediaPipe (cache browser) dan Client ID YouTube (localStorage).
- Kalau mau simpan project antar sesi, TODO v0.4: OPFS (Origin Private File System) — tetap lokal, tanpa server.

### 3.9 Auth — tidak ada (kecuali OAuth YouTube milik user)

- Tidak ada login, password, atau registrasi buat aplikasinya. Siapa pun yang punya URL Vercel bisa buka — tapi video mereka tetap di laptop mereka masing-masing, tidak nyangkut di server.
- OAuth Google HANYA buat upload YouTube (scope `youtube.upload` saja — tidak bisa edit/hapus video). Client ID dibuat user sendiri di Google Cloud (gratis), disimpan di localStorage, tidak pernah dikirim ke server mana pun (tidak ada server).
- Kalau mau dibatasi buat pribadi saja, jangan share URL-nya, atau pasang Vercel Password Protection / login sederhana di depan (bukan di repo ini).

## 4. Alur end-to-end

1. Buka URL Vercel → browser download HTML/JS/WASM (+ model Whisper saat pertama dipakai; + model MediaPipe bila layout butuh deteksi).
2. Pilih file video lokal → preview di `<video>` (atau tempel URL YouTube di Editing tools → download via yt-dlp di laptop → drag-drop file hasilnya).
3. Klik “Proses di browser” → ekstrak audio → Whisper → cari momen (+ heatmap) → deteksi facecam/tracking (bila layout butuh) → render per momen → loudnorm → QA.
4. Klip muncul dengan skor + loudness + preview → Download .mp4 + .srt, atau Upload ke YouTube (default Private).
5. Posting IG/TikTok manual dari HP.

## 5. Keamanan & privasi (pribadi)

- Video tidak pernah keluar dari perangkat. Tidak ada upload, tidak ada log server tentang video lo.
- Jangan commit `.env` (isinya cuma `VITE_WHISPER_MODEL`, tanpa secret — lihat `.env.example`).
- Model Whisper di-load dari Hugging Face Hub (CDN publik) — itu cuma download model, bukan upload video.
- Client ID YouTube disimpan di localStorage browser saja (bukan rahasia — yang rahasia itu client secret, dan kita tidak memakainya sama sekali karena alurnya murni browser). Access token hanya di memori. Cabut akses kapan saja di myaccount.google.com/permissions.
- `npm install` tidak menjalankan lifecycle script (`.npmrc` → `ignore-scripts=true`) — lihat `docs/DEPLOY-VERCEL.md` §7.

## 6. Yang sengaja tidak dipakai

- **VPS / Docker / worker Python / SQLite / Prisma:** itu versi arsip, bukan versi aktif.
- **LLM / OpenAI / Gemini:** momen dipilih aturan JS, bukan model chat.
- **Pembayaran / Midtrans / Stripe / kredit:** pemakaian pribadi.
- **Serverless Function Vercel:** tidak ada — semua proses di browser, function akan timeout dan tidak dibutuhkan.
- **Download video YouTube langsung / heatmap YouTube / auto-post IG-TikTok:** tidak bisa murni browser-only (CORS / butuh server). Yang ada: impor URL (oEmbed + yt-dlp), heatmap energi lokal, upload YouTube saja.

## 7. Definisi selesai (v0.3, 5 Des 2026)

- Video pendek (1–2 menit, file lokal) → 3 klip 1080x1920 + caption, QA PASS (termasuk loudness -14 LUFS), bisa di-download / di-upload ke YouTube (Private), di Chrome desktop.
- `crossOriginIsolated === true` setelah deploy Vercel (header COOP/COEP aktif).
- Build hijau dari `apps/browser` (Root Directory `apps/browser`, Vite) — terverifikasi: `npm install` + `npm run build` (tsc + vite) lolos di VM, termasuk fresh install yang mengandalkan `.npmrc`.
