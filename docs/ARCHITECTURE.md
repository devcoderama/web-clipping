# Arsitektur web-clipping (VPS-only)

Dokumen ini rancangan sistemnya. Tujuannya: satu orang bisa develop dan jalanin sendiri di satu VPS, tanpa serverless, tanpa vendor yang membatasi durasi proses video.

## 1. Prinsip desain

1. **Web ringan, worker berat.** Semua yang lama (transkrip, potong video) jalan di background, bukan di request HTTP. User upload → langsung dapat job ID → polling status.
2. **Satu VPS dulu, scale belakangan.** Semua service di Docker Compose. Kalau antrean numpuk, tambah replica `worker`, bukan rewrite arsitektur.
3. **Abstraksi di batas luar.** AI, storage, dan payment dibungkus interface (`lib/ai/`, `lib/storage/`, `lib/billing/`). Ganti OpenAI → Gemini atau MinIO → R2 cukup di satu file.
4. **File di storage, metadata di DB.** Postgres tidak pernah menyimpan video. Yang disimpan: path, durasi, status, skor, dan hasil transkrip (teks).
5. **Job bisa gagal dengan aman.** Setiap tahap bisa di-retry, ada timeout, dan file sementara dibersihkan kalau job gagal.

## 2. Diagram sistem

```mermaid
flowchart TB
    U[User / Browser] -->|HTTPS| N[Nginx :443<br/>reverse proxy + limit upload]
    N --> W[Web App<br/>Next.js :3000]
    W -->|Prisma| DB[(PostgreSQL :5432)]
    W -->|enqueue| R[(Redis :6379<br/>BullMQ)]
    W -->|presigned upload| S[(MinIO :9000<br/>S3-compatible)]
    R --> WK[Worker<br/>Node + FFmpeg + faster-whisper]
    WK -->|baca/tulis file| S
    WK -->|update status| DB
    WK -->|LLM highlight| AI[OpenAI / Gemini API]
    U -->|download klip| N
```

Semua service di atas jalan di satu VPS via `docker-compose.yml`, di network Docker yang sama (`web-clipping-net`). Yang terekspos ke publik hanya Nginx (80/443).

## 3. Komponen

### 3.1 Web App — `apps/web/` (Next.js 15, TypeScript)

- **Halaman:** landing, login, dashboard, detail project/video, halaman klip + preview, settings/billing.
- **API (Route Handlers):**
  - `POST /api/videos` — buat project + minta presigned URL upload
  - `POST /api/videos/:id/confirm` — upload selesai, enqueue job clipping
  - `GET /api/videos/:id` — status + daftar klip
  - `GET /api/videos/:id/status` — polling status job (atau SSE/WebSocket di v0.2)
  - `POST /api/clips/:id/regenerate` — minta ulang satu klip
  - `GET /api/clips/:id/download` — redirect ke presigned URL (berlaku singkat)
- **Tugasnya hanya:** auth, validasi, simpan metadata, enqueue, dan sajikan status. Tidak pernah memanggil FFmpeg.

### 3.2 Worker — `apps/worker/` (Node.js + TypeScript)

Satu worker = satu job dalam satu waktu (concurrency 1 per container di MVP, supaya CPU tidak rebutan). Scale dengan `docker compose up --scale worker=2`.

Pipeline per job (`clipping`):

| Tahap | Yang dilakukan | Tool | Perkiraan waktu* |
|---|---|---|---|
| 1. Download | Ambil video asli dari MinIO ke `/tmp/job-<id>/` | MinIO SDK | detik |
| 2. Probe | Baca durasi, resolusi, fps, audio ada/tidak | `ffprobe` | detik |
| 3. Ekstrak audio | Ambil audio 16kHz mono WAV | `ffmpeg` | < 1 mnt |
| 4. Transkrip | Audio → teks + timestamp per kata/segmen | faster-whisper `small` (lokal) | ~0.3–0.5x durasi video (CPU) |
| 5. Pilih momen | Kirim transkrip (+ durasi) ke LLM, minta 3–5 momen + skor viral + judul + hook | GPT-4o-mini / Gemini | 10–30 dtk |
| 6. Potong | Potong tiap momen, crop ke 9:16, scale 1080x1920 | `ffmpeg` | ~0.5x durasi klip |
| 7. Caption | Buat SRT/ASS dari segmen transkrip, burn-in ke video | `ffmpeg` + `libass` | bareng tahap 6 |
| 8. Upload hasil | Upload klip + thumbnail + SRT ke MinIO, update DB `done` | MinIO SDK | detik–mnt |
| 9. Bersihkan | Hapus `/tmp/job-<id>/` | — | detik |

\* Video 30 menit di VPS 4 vCPU: total sekitar 10–20 menit per video di MVP. Ini normal — user menunggu lewat status job, bukan loading page.

Aturan worker:
- Timeout per job 2 jam, retry maks 2x kalau gagal di tahap 1–4, tidak retry kalau LLM mengembalikan format tidak valid (langsung `failed` + log).
- Jangan proses dua job di satu container bersamaan.
- Simpan log tiap tahap ke DB (`JobLog`) biar gampang debug.

### 3.3 Antrean — Redis + BullMQ

- Queue: `clipping`, prioritas normal. Job berisi `{ videoId, userId }` saja — bukan file video.
- Event: `completed`, `failed`, `progress` (update persen ke DB tiap tahap).
- Kalau Redis mati, job yang belum selesai aman di Postgres (`status=processing`, bisa di-requeue manual).

### 3.4 Database — PostgreSQL + Prisma

```prisma
model User {
  id        String   @id @default(cuid())
  email     String   @unique
  name      String?
  credits   Int      @default(10) // kredit gratis awal
  videos    Video[]
  createdAt DateTime @default(now())
}

model Video {
  id           String   @id @default(cuid())
  userId       String
  user         User     @relation(fields: [userId], references: [id])
  title        String
  originalKey  String   // path di MinIO, mis. videos/<id>/original.mp4
  durationSec  Int?
  status       VideoStatus @default(UPLOADED) // UPLOADED, QUEUED, PROCESSING, DONE, FAILED
  transcript   Json?    // segmen Whisper: [{start, end, text}]
  errorMessage String?
  clips        Clip[]
  jobs         Job[]
  createdAt    DateTime @default(now())
}

model Clip {
  id         String @id @default(cuid())
  videoId    String
  video      Video  @relation(fields: [videoId], references: [id])
  title      String
  startSec   Float
  endSec     Float
  score      Int    // 0-100, skor viral dari LLM
  reason     String // kenapa momen ini menarik
  hook       String // kalimat pembuka buat caption/cover
  clipKey    String // path klip di MinIO
  thumbKey   String?
  captionKey String? // SRT
  createdAt  DateTime @default(now())
}

model Job {
  id        String    @id @default(cuid())
  videoId   String
  video     Video     @relation(fields: [videoId], references: [id])
  type      String    @default("clipping")
  status    JobStatus @default(QUEUED)
  progress  Int       @default(0)
  logs      Json?     // [{step, at, message}]
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
}

enum VideoStatus { UPLOADED QUEUED PROCESSING DONE FAILED }
enum JobStatus   { QUEUED PROCESSING DONE FAILED }
```

### 3.5 Storage — MinIO (S3-compatible)

Bucket:
- `web-clipping` (atau pisah `uploads` + `outputs`)
- Struktur key: `videos/<videoId>/original.mp4`, `videos/<videoId>/clips/<clipId>.mp4`, `.../thumb.jpg`, `.../captions.srt`
- Upload user: presigned PUT langsung ke MinIO, tidak lewat Next.js (hemat RAM + tidak kena limit body).
- Download klip: presigned GET 15 menit.
- Retensi MVP: video asli dihapus otomatis 7 hari setelah selesai (hemat disk), klip disimpan 30 hari atau sampai user hapus.

Nanti kalau pindah ke Cloudflare R2 / S3, yang berubah hanya endpoint + kredensial di `.env`, bukan kode worker.

### 3.6 Auth & billing

- **Auth:** Auth.js (NextAuth v5), session di Postgres, login Google + magic link email. Semua API cek session.
- **Kredit MVP:** tiap user baru dapat 10 kredit. 1 video (maks 30 menit) = 5 kredit, 1 klip regenerate = 1 kredit. Cek kredit sebelum enqueue, potong kredit saat job `DONE` (atau saat enqueue — pilih satu, konsisten).
- **Pembayaran v0.3:** Midtrans Snap + webhook `POST /api/webhooks/midtrans` → tambah kredit. Jangan campur webhook dengan worker.

## 4. Alur end-to-end (user story)

1. User login → dashboard → klik Upload → pilih video.
2. Web minta presigned URL → browser upload langsung ke MinIO → klik “Proses”.
3. Web buat `Video(status=QUEUED)` + `Job` + enqueue ke BullMQ, potong/cek kredit.
4. Worker ambil job → jalankan pipeline 1–9 → update progress (10% → 30% → … → 100%).
5. User lihat status di dashboard (polling 5 detik) → `DONE` → daftar klip muncul dengan skor, judul, thumbnail.
6. User preview klip, bisa ganti judul, lalu Download (presigned URL) atau Regenerate satu klip.

## 5. Keamanan

- Validasi di server: tipe file (mp4/mov/webm), ukuran maks 2 GB, durasi maks 2 jam (cek via `ffprobe` di worker, tolak kalau melebihi).
- Semua file akses via presigned URL, bucket tidak public.
- Rate limit: 5 upload/jam/user di MVP, 10 request status/menit.
- Jangan simpan API key di repo — hanya di `.env` VPS + GitHub Secrets kalau ada CI.
- Nginx: `client_max_body_size` hanya relevan kalau upload lewat web (di MVP tidak, tapi tetap set 10 MB buat API biasa), blokir akses langsung ke :3000/:9000 dari publik lewat firewall (UFW: hanya 22, 80, 443).

## 6. Scaling (nanti, bukan sekarang)

- **Antrean numpuk:** `docker compose up --scale worker=2` (atau 3). Tiap worker 1 job.
- **Disk penuh:** pindah MinIO ke volume besar / R2, aktifkan lifecycle hapus video asli.
- **Transkrip lambat:** ganti faster-whisper `small` → Whisper API, atau tambah VPS GPU khusus worker (pisah dari web).
- **Banyak user:** pisah VPS web dan VPS worker, tambah Nginx load balancer — arsitektur tidak berubah, hanya Compose dipisah per host.

## 7. Yang sengaja tidak dipakai

- **Vercel / serverless:** durasi function terlalu pendek buat FFmpeg/Whisper, storage tidak persisten.
- **Queue di Postgres saja:** bisa, tapi BullMQ + Redis lebih gampang buat retry/progress/scale.
- **Transkrip + LLM di satu request HTTP:** akan timeout dan bikin web hang.

## 8. Definisi selesai (MVP)

- Upload 30 menit → dalam 20 menit muncul 3–5 klip 9:16 + caption, bisa di-download.
- Job gagal menampilkan pesan error yang jelas, bukan halaman blank.
- Satu VPS bisa di-rebuild dari nol hanya dengan `git pull` + `docker compose up -d` + `.env`.
