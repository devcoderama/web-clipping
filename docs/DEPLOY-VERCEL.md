# Deploy ke Vercel (versi browser/WASM)

Target: aplikasi statis di `apps/browser/`, tanpa server, tanpa database.

## 1. Buat project di Vercel

1. Buka Vercel → Add New → Project → import `devcoderama/web-clipping`.
2. Isi:
   - **Root Directory:** `apps/browser`
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Install Command:** `npm install`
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
2. Buka URL Vercel → pilih file → model `tiny` → jumlah klip 3 → “Proses di browser”.
3. Tunggu: download WASM + model pertama kali (75 MB+) bisa 1–2 menit, tergantung internet. Setelah itu ke-cache.
4. Klip muncul → preview → Download .mp4 + .srt.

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
- URL YouTube tidak didukung.
- Model `small` tidak direkomendasikan di browser.
- Tutup tab = proses berhenti, klip yang belum di-download hilang.
