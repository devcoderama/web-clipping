# Arsitektur web-clipping (VPS-only, pemakaian pribadi)

Dokumen ini rancangan sistemnya. Satu orang, satu VPS, tanpa pembayaran, tanpa LLM berbayar. Web cuma UI tipis — semua logika clipping adalah script di [clip-agent-skills](https://github.com/devcoderama/clip-agent-skills) (v3.0.1), yang dipanggil worker.

## 1. Prinsip desain

1. **Web ringan, worker berat, script yang kerja.** Web tidak pernah memanggil FFmpeg/Whisper langsung. Web cuma buat Job + simpan metadata. Worker menjalankan script skill (`find_moments.py`, `clipkit.py`, `qa_check.py`).
2. **Tanpa LLM, tanpa API berbayar.** Momen dipilih dari sinyal terukur (heatmap, energi audio, transkrip, tawa/teriakan, scene change), bukan dari model chat. Transkrip lokal (faster-whisper).
3. **Tanpa multi-user / pembayaran.** Satu user. Satu password di `.env`. Tidak ada kredit, langganan, webhook payment, atau registrasi.
4. **Satu VPS, service sesedikit mungkin.** Cuma `web` + `worker` + `nginx`. Tanpa Postgres, Redis, atau MinIO — DB-nya SQLite (satu file), antrean-nya tabel Job di DB, storage-nya disk lokal.
5. **Jangan edit skill di repo ini.** Skill hidup di submodule `vendor/clip-agent-skills`. Kalau skill di-update, update submodule-nya. Web/worker cuma memanggil script-nya dengan argumen + `config.yaml`.
6. **Job bisa gagal dengan aman.** Clipkit bisa `resume` per langkah, log per langkah disimpan, file sementara dibersihkan kalau job gagal. QA FAIL = job tidak dianggap selesai.

## 2. Diagram sistem

```mermaid
flowchart TB
    U[Kamu / Browser] -->|HTTPS| N[Nginx :443<br/>reverse proxy]
    N --> W[Web App<br/>Next.js :3000]
    W -->|Prisma| DB[(SQLite<br/>/data/web-clipping.db)]
    W -->|buat Job| WK[Worker<br/>Python pembungkus clipkit]
    WK -->|panggil script| S[clip-agent-skills<br/>vendor/clip-agent-skills]
    WK -->|baca/tulis file| D[(Disk lokal /data<br/>video + klip + moments.json)]
    WK -->|update status| DB
    U -->|download klip| N
```

Semua service jalan di satu VPS via `docker-compose.yml`, di network Docker yang sama. Yang terekspos ke publik hanya Nginx (80/443) — dan untuk pemakaian pribadi, lebih aman tidak diekspos sama sekali, akses lewat Tailscale / SSH tunnel.

## 3. Komponen

### 3.1 Web App — `apps/web/` (Next.js 15, TypeScript)

- **Halaman:** login (satu password), dashboard, detail video, halaman klip + preview, settings (style default, `config.yaml` ringkas).
- **API (Route Handlers):**
  - `POST /api/videos` — buat video dari upload file atau URL YouTube
  - `POST /api/videos/:id/find-moments` — jalankan `find_moments.py`, hasilkan `moments.json`
  - `POST /api/videos/:id/clip` — pilih 1–5 momen, enqueue job clipkit
  - `GET /api/videos/:id` — status + daftar klip + skor + alasan
  - `GET /api/videos/:id/status` — polling status job
  - `POST /api/clips/:id/regenerate` — render ulang satu momen via clipkit
  - `GET /api/clips/:id/download` — download file dari `/data` (cek password dulu)
- **Tugasnya hanya:** auth single-user, validasi, simpan metadata, buat Job, sajikan status + file hasil. Tidak pernah memanggil FFmpeg.

### 3.2 Worker — `apps/worker/` (Python 3.12)

Pembungkus tipis, bukan mesin clipping baru. Satu worker = satu job dalam satu waktu (concurrency 1 — sesuai `config.yaml` clipkit: RAM ketat, jangan render + Whisper bersamaan).

Worker mengambil Job `QUEUED` dari SQLite (polling tiap 5 detik), lalu menjalankan, berurutan:

| Tahap | Script skill yang dipanggil | Yang dilakukan |
|---|---|---|
| 1. Cari momen | `skills/youtube-clipping/scripts/find_moments.py` (+ `yt-dlp --dump-json` buat heatmap) | Heatmap + audio energy + transkrip + laugh/shout + scene change → `moments.json` (5–10 kandidat, skor, alasan, hook, layout) |
| 2. Download sumber | `skills/clip-production/scripts/fetch_source.sh` (dipanggil clipkit) | yt-dlp, paksa H.264 DASH `bestvideo[height<=1080][vcodec^=avc1]+bestaudio`, pre-roll 10 dtk |
| 3. Transkrip word-level | `skills/clip-production/scripts/transcribe_words.py` (faster-whisper `small`, 16 kHz, `word_timestamps=True`) | Teks + timestamp per kata, jadi acuan timing caption. `base` cuma buat cari momen, timing-nya bisa meleset ~4,5 dtk — jangan pakai buat caption final |
| 4. Window + dead-air + hook | `scripts/remove_deadair.py`, `scripts/hook_reorder.py` (via clipkit) | Cold open dari momen terkuat, hapus jeda diam/filler, hook dipindah ke detik 0–3 |
| 5. Reframe | `skills/clip-production/scripts/reframe.py` | Layout dari `moments.json`: `v3-split`, `vertical-crop`, `blur-bg`, dll. Deteksi wajah YuNet + tracking pembicara |
| 6. Caption | Caption ASS dari `whisper-subtitles` (PlayRes 1080x1920 eksplisit, font Montserrat ExtraBold) | Caption karaoke, tepi bawah sesuai platform (Shorts-only y1500–1560, cross-post y<=1248) |
| 7. Render + loudnorm | `clipkit.py` → FFmpeg 8.x + `loudnorm.sh` | Klip 1080x1920, H.264 High, `yuv420p`, AAC 384 kbps, `-movflags +faststart`, loudness -14 LUFS, true peak -1 dBTP |
| 8. QA gate | `skills/clip-qa-gate/scripts/qa_check.py <klip> --ass caption.ass --moments moments.json` | 20 cek: durasi, resolusi, caption safe zone, loudness, dll. FAIL → perbaiki, jangan tandai DONE |
| 9. Paket upload | clipkit `upload-package/` | Judul, deskripsi, hashtag, cover — buat posting manual di browser |
| 10. Bersihkan | — | Hapus file antara kalau `keep_intermediates: false`, update DB `DONE`, simpan log per langkah |

Satu perintah clipkit menjalankan tahap 2–9 sekaligus:
```bash
python3 vendor/clip-agent-skills/skills/clip-production/scripts/clipkit.py \
  --moments moments.json --url "https://www.youtube.com/watch?v=XXXX" \
  --out-dir work/klip-01 --style gaming-hype --platform auto
# --source file.mp4 = pakai file lokal tanpa download
# --all = proses semua momen di moments.json berurutan
# resume: jalankan lagi, clipkit lanjut dari langkah terakhir yang sukses
```

Aturan worker:
- Timeout per job 2 jam. Jangan jalankan dua clipkit bersamaan.
- Simpan log tiap langkah clipkit ke DB (`Job.logs`) biar gampang debug.
- Kalau satu langkah gagal, laporkan langkah + state-nya, jangan retry di run yang sama (aturan emas skill).

### 3.3 Cari momen — tanpa LLM

`find_moments.py` menggabungkan sinyal, bobot default di `config.yaml` (W1, belum dikalibrasi):
- heatmap 0.30, audio_energy 0.20, transcript 0.20, laugh_shout_burst 0.10, scene_change 0.10, comments 0.10
- Window target 45 dtk, min 8 dtk, maks 180 dtk, pre-roll 1,5 dtk
- Tiap kandidat dinilai rubrik 7 kriteria, output `moments.json`:
```json
{
  "video_id": "XXXX",
  "video_title": "...",
  "generated_at": "2026-12-05T...",
  "moments": [
    {"start": 123.5, "end": 168.0, "score": 87,
     "alasan": "punchline + tawa penonton + puncak heatmap",
     "hook": "Kalimat pembuka 1 baris",
     "layout": "v3-split", "risiko_hak_cipta": "rendah"}
  ]
}
```
Tidak ada yang menjamin FYP/viral — yang ada sinyal terukur + loop pengukuran (`clip-performance-loop`: catat metrik, analisis mingguan).

### 3.4 Database — SQLite + Prisma

Satu file, satu user. Tidak ada tabel User/kredit/billing.

```prisma
model Video {
  id          String   @id @default(cuid())
  title       String
  sourceType  String   // UPLOAD | YOUTUBE_URL
  sourceUrl   String?
  filePath    String?  // /data/videos/<id>/original.mp4
  durationSec Int?
  status      VideoStatus @default(UPLOADED) // UPLOADED, FINDING_MOMENTS, QUEUED, PROCESSING, DONE, FAILED
  momentsPath String?  // /data/videos/<id>/moments.json
  errorMessage String?
  clips       Clip[]
  jobs        Job[]
  createdAt   DateTime @default(now())
}

model Clip {
  id         String @id @default(cuid())
  videoId    String
  video      Video  @relation(fields: [videoId], references: [id])
  title      String
  startSec   Float
  endSec     Float
  score      Int    // skor find_moments, 0-100
  reason     String
  hook       String
  layout     String // v3-split | vertical-crop | ...
  style      String // podcast-clean | gaming-hype | ...
  clipPath   String // /data/videos/<id>/clips/<clipId>.mp4
  thumbPath  String?
  captionPath String? // .ass
  qaStatus   String // PASS | FAIL | NOT_RUN
  createdAt  DateTime @default(now())
}

model Job {
  id        String    @id @default(cuid())
  videoId   String
  video     Video     @relation(fields: [videoId], references: [id])
  type      String    // find_moments | clipping
  status    JobStatus @default(QUEUED)
  progress  Int       @default(0)
  logs      String?   // log per langkah clipkit (teks/JSON)
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
}

enum VideoStatus { UPLOADED FINDING_MOMENTS QUEUED PROCESSING DONE FAILED }
enum JobStatus   { QUEUED PROCESSING DONE FAILED }
```

Backup DB = copy file `/data/web-clipping.db` (lihat `SETUP-VPS.md`).

### 3.5 Storage — disk lokal

- Struktur: `/data/videos/<videoId>/original.mp4`, `/data/videos/<videoId>/moments.json`, `/data/videos/<videoId>/clips/<clipId>.mp4`, `.../thumb.jpg`, `.../caption.ass`, `.../upload-package/`
- Upload: browser upload ke web (maks 2 GB) → web simpan ke `/data`, atau URL YouTube → worker download via yt-dlp ke `/data`.
- Download klip: web layani file dari `/data` setelah cek password. Tidak ada presigned URL / S3.
- Retensi pribadi: hapus manual dari dashboard kalau disk menipis. Tidak ada auto-hapus.

### 3.6 Auth — single-user

- Satu password di `.env`: `ADMIN_PASSWORD`. Login → cookie session (httpOnly, 7 hari).
- Tidak ada registrasi, lupa password = ganti `ADMIN_PASSWORD` di VPS + restart web.
- Kalau web tidak terekspos ke internet (Tailscale / localhost VPS saja), password ini sudah cukup. Kalau diekspos, wajib HTTPS + password kuat.

## 4. Alur end-to-end

1. Login (satu password) → dashboard → Upload file atau tempel URL YouTube.
2. Klik “Cari momen” → worker jalankan `find_moments.py` → `moments.json` muncul, 5–10 kandidat terurut + skor + alasan.
3. Pilih 1–5 momen + style → klik “Produksi” → worker jalankan `clipkit.py` (tahap 2–9) → update progress per langkah.
4. `qa_check.py` jalan → PASS → status `DONE`, klip muncul dengan thumbnail, skor, judul, hook.
5. Preview klip, ganti judul kalau perlu, Download. Posting manual ke YouTube/TikTok/IG lewat browser, pakai isi `upload-package/`.

## 5. Keamanan (pribadi)

- Validasi: tipe file (mp4/mov/webm), ukuran maks 2 GB, durasi maks 2 jam (cek `ffprobe` di worker).
- Jangan commit `.env` dan `config.yaml` (berisi password + path pribadi).
- Firewall (UFW): hanya 22, 80, 443. Port 3000 tidak dibuka ke publik — hanya lewat Nginx.
- Login YouTube/Whop/TikTok selalu dilakukan pemilik di browser resmi. Web ini tidak pernah menyimpan/menebak/mengirim ulang kode login/OTP.

## 6. Yang sengaja tidak dipakai

- **LLM / OpenAI / Gemini:** momen dipilih script `find_moments.py`, bukan model chat. Tidak ada biaya per video, tidak ada API key AI.
- **Pembayaran / Midtrans / Stripe / kredit:** pemakaian pribadi, tidak ada yang dijual.
- **Vercel / serverless:** durasi function terlalu pendek buat FFmpeg/Whisper/clipkit.
- **Postgres / Redis / MinIO:** overkill buat 1 user — SQLite + tabel Job + disk lokal cukup, dan lebih gampang di-backup.
- **Kubernetes:** overkill buat 1 VPS dan 1 orang.

## 7. Definisi selesai (MVP pribadi)

- Video 30 menit (upload / YouTube) → `moments.json` keluar, lalu 3–5 klip 1080x1920 + caption, QA PASS, bisa di-download.
- Job gagal menampilkan langkah + log yang gagal, bukan halaman blank.
- Satu VPS bisa di-rebuild dari nol hanya dengan `git pull` + `git submodule update` + `docker compose up -d` + `.env` + `config.yaml`.
