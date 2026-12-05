# Browser-only — model web-clipping

> **Vercel cuma simpan code.** Tidak ada server, tidak ada database, tidak ada upload ke mana-mana, tidak ada API/LLM berbayar, tidak ada Vercel Functions. Semua data berat di-download SEKALI ke browser dan di-cache; semua proses jalan lokal di browser.

Dokumen ini menjelaskan model itu secara eksplisit — apa yang di-download ke browser, apa yang jalan di mana, dan apa konsekuensinya (termasuk yang TIDAK BISA dilakukan karena model ini).

## 1. Yang Vercel lakukan (dan tidak lakukan)

| Vercel | Ya / Tidak |
|---|---|
| Menyajikan file statis (`dist/` — HTML/JS/CSS) lewat CDN | ✅ Ya |
| Menyimpan code + menjalankan build (`npm run build`) | ✅ Ya |
| Serverless Function / API route | ❌ Tidak ada |
| Database / storage video | ❌ Tidak ada |
| Menerima upload video dari user | ❌ Tidak ada |
| Menyimpan secret / API key | ❌ Tidak ada (tidak ada yang perlu disimpan) |
| Menjalankan proses video | ❌ Tidak ada |

Satu-satunya yang dihitung Vercel adalah bandwidth download code (dan itu kecil — lihat §3).

## 2. Yang di-download ke browser (sekali, lalu di-cache)

| Data | Dari mana | Ukuran | Cache |
|---|---|---|---|
| App (HTML/JS/CSS) | Vercel CDN (`dist/`) | JS ~1,3 MB (gzip ~350 KB) | `/assets/*` immutable 1 tahun |
| Core ffmpeg.wasm | jsDelivr CDN (`@ffmpeg/core-mt@0.12.10`) | ~31 MB wasm (gzip ~5 MB, file `ort-wasm-simd-threaded`) — plus core JS | Cache browser |
| Model Whisper | Hugging Face Hub (`onnx-community/whisper-tiny` / `whisper-base`) | tiny 75 MB / base 150 MB | IndexedDB / Cache Storage (Transformers.js) |
| Runtime + model MediaPipe | jsDelivr (`@mediapipe/tasks-vision@1.3.0/wasm`) + Google Storage (model BlazeFace `blaze_face_short_range.tflite`) | wasm runtime + model ~230 KB | Cache browser |
| Google Identity Services (GIS) | `accounts.google.com/gsi/client` | Kecil (script) | Hanya di-load bila user mau upload ke YouTube |

**Tidak ada satu pun dari data di atas yang menyentuh server kita** — semuanya CDN publik, dan semuanya di-cache setelah download pertama, jadi pemakaian berikutnya jauh lebih ringan.

## 3. Yang jalan di mana

| Proses | Di mana | Modul |
|---|---|---|
| Pilih file video | Browser (File API, tidak di-upload) | `App.tsx` |
| Ekstrak audio 16 kHz | Browser (ffmpeg.wasm) | `ffmpeg.ts` |
| Transkrip | Browser (Whisper, Transformers.js) | `whisper.ts` |
| Cari momen (aturan) | Browser (JS) | `findMoments.ts` |
| Heatmap energi | Browser (JS, dari WAV lokal) | `heatmap.ts` |
| Render klip (potong/crop/caption) | Browser (ffmpeg.wasm) | `ffmpeg.ts`, `layouts.ts` |
| Loudnorm -14 LUFS (two-pass) | Browser (ffmpeg.wasm) | `loudnorm.ts` |
| Deteksi wajah + tracking pembicara | Browser (MediaPipe BlazeFace, WASM) | `tracking.ts` |
| Upload ke YouTube | Browser → Google API langsung (fetch, resumable upload) | `youtubeUpload.ts` |
| Simpan Client ID YouTube | Browser (localStorage) | `youtubeUpload.ts` |
| Simpan access token YouTube | Browser (memori saja, hilang saat tab ditutup) | `youtubeUpload.ts` |

Tidak ada satu pun proses di atas yang memanggil server kita — karena server kita tidak ada.

## 4. Konsekuensi model ini (jujur)

**Yang didapat:**
- Gratis total (Vercel free tier cukup; tidak ada tagihan server/AI).
- Privasi: video tidak pernah keluar dari laptop.
- Tidak ada akun, tidak ada login (kecuali OAuth Google bila mau upload ke YouTube — itu login ke Google, bukan ke kita).

**Yang tidak bisa (karena browser-only):**
- **Download video YouTube langsung dari browser — TIDAK BISA.** YouTube memblokir CORS + akses file langsung. Yang bisa: tempel URL → app ambil info video (oEmbed) + bikinkan perintah `yt-dlp` buat dijalankan di laptop → file hasil download di-drop ke app. Lihat `youtube.ts` + `YouTubeImport.tsx`.
- **Heatmap "most replayed" YouTube — TIDAK BISA.** Data itu cuma ada di API internal YouTube (butuh yt-dlp/server). Yang bisa: heatmap energi lokal dari audio video itu sendiri (`heatmap.ts`).
- **Auto-post Instagram / TikTok — TIDAK BISA (murni browser-only).** IG Graph API butuh URL video publik + token server-side; TikTok Content Posting API butuh client secret di server. Keduanya butuh server — jadi posting IG/TikTok tetap manual (download klip, posting dari HP). YouTube BISA auto-upload dari browser (GIS OAuth + YouTube Data API, lihat `docs/UPLOAD-YOUTUBE.md`).
- **Video panjang/besar lambat** — batas RAM + CPU browser, bukan bug. Video >30 menit / >1–2 GB rawan crash tab.
- **Load pertama berat** — download WASM + model Whisper (75–150 MB) dulu, baru bisa mulai. Setelah itu ke-cache.
- **Tutup tab = data hilang** — tidak ada resume, tidak ada simpan project antar sesi (rencana v0.4: OPFS, tetap lokal).
- **Safari iOS terbatas** — WASM multithread + penyimpanan browser terbatas; Chrome desktop disarankan.

## 5. Catatan build (bukan runtime)

`npm install` di repo ini tidak menjalankan lifecycle script (lihat `apps/browser/.npmrc` — `ignore-scripts=true`). Alasannya: `onnxruntime-node` (dependensi `@huggingface/transformers`) punya postinstall yang men-download binary native dan gagal 404 di beberapa jaringan — termasuk saat build di Vercel. Bundle browser memakai `onnxruntime-web` (WASM), bukan `onnxruntime-node`, jadi binary itu tidak dibutuhkan. Detail di `docs/DEPLOY-VERCEL.md`.
