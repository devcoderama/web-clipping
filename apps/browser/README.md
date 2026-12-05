# apps/browser — versi Vercel static / WASM (yang aktif)

Aplikasi clipping yang jalan **sepenuhnya di browser**. Tidak ada server, database, worker, atau upload.

## Deploy ke Vercel

Di Vercel, buat project baru dari repo ini dengan:
- **Root Directory:** `apps/browser`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

`vercel.json` di folder ini sudah berisi header COOP/COEP yang wajib buat `SharedArrayBuffer` / ffmpeg.wasm multithread. Tanpa header itu, ffmpeg jatuh ke single-thread (tetap jalan, lebih lambat).

## Jalankan lokal

```bash
cd apps/browser
npm install
npm run dev
# buka http://localhost:5173 — cek crossOriginIsolated di DevTools (harus true buat multithread;
# Vite dev sudah menyetel header yang diperlukan? Kalau false, tes di `npm run preview` setelah build,
# atau deploy dulu ke Vercel)
```

> Catatan: kode di sini ditulis sebagai skeleton dan **belum di-build/di-test di VM ini** (tidak ada `npm install` / `vite build` yang dijalankan di sini). Verifikasi build di Vercel / laptop, mulai dari video pendek (1–2 menit) + model `tiny`.

## Cara pakai

1. Buka web, pilih file video lokal (MP4/MOV/WebM).
2. Pilih model Whisper (`tiny` 75 MB default, `base` 150 MB) + jumlah klip.
3. Klik “Proses di browser” — ffmpeg.wasm ekstrak audio, Whisper transkrip lokal, aturan `findMoments` cari momen, ffmpeg.wasm render klip 1080x1920 + caption ASS, QA gate cek durasi/caption/file.
4. Download klip + SRT ke laptop. Tutup tab = semua data hilang dari browser.

## Batasan (jujur)

- Video panjang / besar (&gt;30 menit, &gt;1–2 GB) lambat dan rawan crash tab — itu batas browser, bukan bug.
- URL YouTube tidak didukung — download videonya dulu ke laptop.
- Heatmap YouTube tidak ada (butuh server/yt-dlp).
- Layout `v3-split` / facecam, loudnorm -14 LUFS, dan caption karaoke word-level belum ada di skeleton — lihat TODO di `src/lib/pipeline.ts`.
- Safari iOS: WASM multithread + OPFS terbatas, hasil bisa beda dari Chrome desktop.

## File penting

- `src/lib/ffmpeg.ts` — load + exec ffmpeg.wasm, ekstrak audio, render klip
- `src/lib/whisper.ts` — load + transkripsi Whisper di browser (Transformers.js)
- `src/lib/findMoments.ts` — aturan cari momen (port JS dari `find_moments.py`, tanpa heatmap/LLM)
- `src/lib/pipeline.ts` — orkestrator (pengganti clipkit.py, di JS)
- `src/lib/qa.ts` — QA gate ringkas + SRT/ASS
- `vercel.json` — header COOP/COEP + cache
