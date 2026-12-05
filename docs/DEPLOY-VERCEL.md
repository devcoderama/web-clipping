# Deploy ke Vercel (versi browser/WASM)

Target: aplikasi statis di `apps/browser/`, tanpa server, tanpa database.

## 1. Buat project di Vercel

1. Buka Vercel → Add New → Project → import `devcoderama/web-clipping`.
2. Isi:
   - **Root Directory:** `apps/browser`
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Install Command:** `npm install` (apa adanya — file `apps/browser/.npmrc` sudah menyetel `ignore-scripts=true`, jadi Vercel otomatis melewati postinstall `onnxruntime-node` yang gagal 404; detail di §7)
3. Environment Variables: tidak ada yang wajib. Opsional: `VITE_WHISPER_MODEL=tiny` (default `tiny`).
4. Klik Deploy. Tunggu build hijau.

## 2. Cek header COOP/COEP (wajib)

Setelah deploy, buka URL Vercel, buka DevTools → Console, ketik:
```js
crossOriginIsolated
```
Harus `true`. Kalau `false`:
- Cek `apps/browser/vercel.json` sudah ter-deploy (header COOP `same-origin` + COEP `require-corp`).
- Hard refresh (Ctrl+Shift+R) — header lama bisa ke-cache.
- Kalau masih false, ffmpeg.wasm tetap jalan tapi single-thread (lebih lambat). Peringatan itu juga muncul di UI aplikasi.

## 3. Tes pertama (video pendek)

1. Siapkan video MP4 1–2 menit di laptop.
2. Buka URL Vercel → pilih file → model `tiny` → jumlah klip 3 → layout `center-crop` → “Proses di browser”.
3. Tunggu: download WASM + model pertama kali (75 MB+) bisa 1–2 menit, tergantung internet. Setelah itu ke-cache.
4. Klip muncul → cek QA (termasuk loudness, bila loudnorm aktif) → preview → Download .mp4 + .srt.
5. Tes tambahan (opsional): layout `split-dua` di video 2 orang; impor URL YouTube (Editing tools → yt-dlp) buat dapetin perintah download; upload 1 klip ke YouTube (butuh Client ID dulu — lihat `docs/UPLOAD-YOUTUBE.md`).

Kalau gagal, cek:
- Console browser (error WASM / model / memori).
- Video terlalu besar / panjang? Coba video 30 detik dulu.
- Chrome desktop disarankan. Safari iOS / HP sering mentok di WASM multithread + RAM.

## 4. Jalankan lokal (sebelum deploy)

```bash
cd apps/browser
npm install
npm run dev
# http://localhost:5173
```

Catatan: `vite dev` belum tentu menyetel COOP/COEP dengan benar — kalau `crossOriginIsolated` false di lokal, itu normal. Tes multithread yang benar adalah setelah `npm run build` + `npm run preview` dengan header yang disetel, atau langsung di Vercel.

## 5. Update aplikasi

```bash
git pull
# edit apps/browser/src/...
git push
# Vercel auto-deploy dari main (kalau Git integration aktif)
```

Tidak ada migrasi database, tidak ada restart worker, tidak ada Docker.

## 6. Batasan yang harus diterima

- Video panjang / besar lambat dan rawan crash tab.
- URL YouTube tidak bisa di-download langsung dari browser — yang ada impor URL (info video + perintah yt-dlp). Heatmap yang ada adalah heatmap energi lokal, bukan heatmap YouTube.
- Model `small` tidak direkomendasikan di browser.
- Auto-upload YouTube butuh OAuth Client ID sendiri + kena kuota API (~6 upload/hari di kuota default). IG/TikTok tetap manual.
- Tutup tab = proses berhenti, klip yang belum di-download hilang.

## 7. Masalah install: postinstall `onnxruntime-node` gagal 404 (dan solusinya)

**Gejala (ditemukan 5 Des 2026):** `npm install` biasa di `apps/browser/` gagal di postinstall `onnxruntime-node` — script-nya mencoba men-download binary native dan dijawab `404 Not Found` (jaringan/proxy tertentu, termasuk VM ini). Akibatnya install berhenti dan build tidak bisa jalan.

**Kenapa binary itu tidak dibutuhkan:** bundle browser memakai `onnxruntime-web` (WASM) — BUKAN `onnxruntime-node`. `onnxruntime-node` hanya dependensi Node dari `@huggingface/transformers` (buat pemakaian server-side); di build Vite (target browser) ia tidak dipakai sama sekali. Jadi melewati postinstall-nya aman.

**Solusi repo-level (sudah diterapkan):** file `apps/browser/.npmrc` berisi:
```
ignore-scripts=true
```
Ini membuat SEMUA `npm install` (lokal maupun Vercel) otomatis melewati lifecycle script — setara `npm install --ignore-scripts`, tanpa perlu mengubah apa pun di dashboard Vercel. `npm run build` / `npm run dev` tetap jalan normal (itu bukan install script).

**Verifikasi (5 Des 2026, VM ini):** `rm -rf node_modules && npm install` (tanpa flag) → “added 135 packages” → `npm run build` (tsc + vite) hijau. Artinya Vercel dengan Install Command `npm install` apa adanya akan berhasil juga.

**Alternatif (bila suatu saat `.npmrc` tidak diinginkan):** set Install Command di dashboard Vercel (Project Settings → General) menjadi `npm install --ignore-scripts`. Hasilnya sama; `.npmrc` dipilih karena tersimpan di repo dan berlaku di mana saja (lokal + Vercel + CI).
