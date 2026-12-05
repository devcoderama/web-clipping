# Upload YouTube — panduan setup Google Cloud

Upload klip langsung dari browser ke YouTube, tanpa server. Yang dibutuhkan cuma satu:
**OAuth Client ID** dari Google Cloud. Panduan ini bisa diikuti sekali saja — setelah
Client ID tersimpan di browser, tinggal klik "Hubungkan YouTube" tiap sesi baru.

## Kenapa perlu Client ID?

YouTube Data API v3 hanya menerima upload dari aplikasi yang terdaftar di Google Cloud,
dan upload harus atas nama akun Google Rams sendiri (OAuth). Client ID adalah "nama"
aplikasi kita di mata Google — **Client ID BUKAN rahasia**. Yang rahasia itu
*client secret*, dan kita **TIDAK memakai client secret sama sekali**: alur login
kita murni browser (GIS token model / implicit flow), tidak ada server yang menukar
kode jadi token. Jadi Client ID aman disimpan di `localStorage` browser.

## Langkah setup (sekali saja)

### 1. Buat project baru di Google Cloud

1. Buka [console.cloud.google.com](https://console.cloud.google.com) dan login dengan
   akun Google Rams (akun yang punya channel YouTube tujuan upload).
2. Klik pemilih project di bar atas → **New Project** → beri nama mis. `web-clipping`
   → **Create**. Tunggu sampai project aktif.

### 2. Aktifkan YouTube Data API v3

1. Di project baru, buka **APIs & Services → Library**.
2. Cari **"YouTube Data API v3"** → klik → **Enable**.
3. Tunggu sampai statusnya Enabled.

### 3. Isi OAuth consent screen

1. Buka **APIs & Services → OAuth consent screen**.
2. **User type: External** → **Create**.
3. Isi **App name** (mis. `web-clipping`) dan **User support email** (email Rams).
   Kolom lain boleh kosong.
4. **Save and Continue** sampai selesai — tidak perlu mengisi scope manual di sini
   (scope `youtube.upload` diminta aplikasi saat login).
5. Di bagian **Test users**, klik **Add Users** dan tambahkan email Google Rams sendiri.
   Ini penting: selama aplikasi berstatus **Testing** (belum diverifikasi Google),
   hanya Test user yang bisa login. Untuk pemakaian pribadi, status Testing sudah
   cukup — **tidak perlu verifikasi Google**.

### 4. Buat OAuth Client ID

1. Buka **APIs & Services → Credentials** → **Create Credentials → OAuth client ID**.
2. **Application type: Web application**. Beri nama mis. `web-clipping web`.
3. Di **Authorized JavaScript origins**, tambahkan:
   - URL deploy Vercel, mis. `https://web-clipping.vercel.app`
     (ganti dengan URL deploy sebenarnya)
   - `http://localhost:5173` (untuk dev lokal)
   - Jangan isi **Authorized redirect URIs** — alur GIS token model tidak memakainya.
4. Klik **Create** → salin **Client ID** yang muncul
   (bentuknya `123456789012-abc....apps.googleusercontent.com`).

### 5. Paste Client ID ke aplikasi

1. Buka aplikasi web-clipping → card **Pengaturan YouTube** (kolom kiri).
2. Paste Client ID → **Simpan Client ID**.
3. Klik **Hubungkan YouTube** → pilih akun Google Rams → izinkan akses
   (scope `youtube.upload` — hanya untuk mengupload video, bukan membaca/menghapus).
4. Status berubah jadi **Terhubung**. Sesi berlaku ±1 jam; kalau habis, klik
   **Hubungkan YouTube** lagi (tidak perlu paste Client ID ulang).

### 6. Upload klip

1. Di tiap kartu klip, pilih **Privasi** (default **Private** — review dulu di
   YouTube Studio, baru ubah ke Public bila sudah oke).
2. Klik **Upload ke YouTube** → tunggu progress 100% → klik **Lihat di YouTube**.
3. Judul + deskripsi dibuat otomatis dari klip; tag `shorts`, `web-clipping`;
   kategori default 22 (People & Blogs).

## Batasan — jujur

- **Kuota YouTube Data API default 10.000 unit/hari. Satu upload video ≈ 1.600 unit,
  jadi ~6 upload/hari.** Cukup untuk pemakaian pribadi. Kalau kurang, ajukan kenaikan
  kuota di Google Cloud (gratis, tapi perlu isi form + menunggu review Google).
  Kuota reset tiap tengah malam waktu Pasifik.
- **Scope `youtube.upload` hanya bisa upload** (`videos.insert`) — tidak bisa edit
  judul/deskripsi atau hapus video yang sudah ter-upload. Kalau salah judul, hapus
  manual di YouTube Studio lalu upload ulang. (Scope penuh `youtube` bisa edit/hapus,
  tapi minta izin lebih luas — sengaja tidak dipakai.)
- **Video ter-upload ke channel akun Google yang dipilih saat login.** Kalau Rams
  punya lebih dari satu channel di satu akun, upload masuk ke channel default akun
  itu — cek dulu channel aktifnya sebelum upload massal.
- **Instagram dan TikTok TETAP manual** (download MP4 lalu upload lewat aplikasinya):
  - Instagram Graph API hanya menerima video dari **URL publik** (video harus sudah
    online di suatu tempat) dan butuh access token server-side — tidak bisa murni
    browser-only.
  - TikTok Content Posting API butuh **client secret di server** untuk menukar token —
    juga tidak bisa murni browser-only. Menaruh client secret di kode browser sama
    saja membocorkannya ke publik.

## Keamanan

- **Client ID** disimpan di `localStorage` browser saja, tidak pernah dikirim ke
  server mana pun (tidak ada server di aplikasi ini). Client ID bukan rahasia.
- **Access token** hanya di memori tab browser — hilang saat tab ditutup, tidak
  pernah ditulis ke `localStorage`, tidak pernah di-log.
- **Cabut akses kapan saja**: buka
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions) →
  cari aplikasi `web-clipping` → **Remove Access**. Token yang sudah dicabut tidak
  bisa dipakai upload lagi.
- **Putuskan di aplikasi**: tombol **Putuskan** di card Pengaturan YouTube membuang
  token dari memori, mencabutnya di Google, dan menghapus Client ID tersimpan.
