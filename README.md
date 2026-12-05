# web-clipping

Web clipping ala OpusClip — upload video panjang, AI cari momen viral, potong jadi short vertikal + caption otomatis.

**Hosting: VPS-only.** Sengaja tidak pakai Vercel / serverless, biar proses video (FFmpeg + Whisper) bisa jalan lama, bebas install dependency, dan biaya tetap terkendali. Semua komponen jalan di satu VPS pakai Docker Compose, dan bisa di-scale dengan nambah worker.

> Status: **rancangan + starter infra (v0.1 blueprint)**. Kode aplikasi (Next.js + worker) menyusul mengikuti rancangan di `docs/`.

## Fitur (MVP)

- Upload video panjang (MP4/MOV/WebM, maks 2 GB, maks 2 jam di MVP)
- Transkrip otomatis (Whisper lokal di VPS)
- AI cari highlight / momen viral + kasih skor 0–100 + alasan kenapa menarik
- Auto-clip jadi 3–5 short per video (30–90 detik per klip)
- Auto-caption (SRT + burn-in ke video), gaya caption OpusClip
- Auto-reframe ke vertikal 9:16 (crop tengah, aman buat wajah/teks)
- Preview + download klip (MP4 1080x1920), edit judul/caption sebelum export
- Dashboard: daftar project, status job (queued → processing → done/failed), riwayat klip
- Sistem kredit: 1 video = X kredit, 1 klip = Y kredit (lihat `docs/ARCHITECTURE.md`)

Bukan MVP: auto-post ke TikTok/YouTube/IG, face tracking, B-roll otomatis, multi-bahasa dubbing, tim/kolaborasi.

## Teknologi yang dipakai (VPS-only)

| Lapisan | Teknologi | Kenapa ini |
|---|---|---|
| Web App | Next.js 15 (App Router) + React + TypeScript + Tailwind CSS + shadcn/ui | Satu codebase buat UI + API ringan, gampang di-deploy di VPS |
| API | Next.js Route Handlers + Prisma | Tanpa server terpisah di MVP, validasi + auth terpusat |
| Worker video | Node.js + TypeScript (service terpisah) + BullMQ | Proses berat jalan di background, web tetap responsif |
| Antrean | Redis + BullMQ | Job bisa di-retry, dipantau, dan di-scale per worker |
| Database | PostgreSQL 16 + Prisma | Relasi User → Video → Clip → Job jelas, migrasi gampang |
| Storage | MinIO (S3-compatible, di VPS) + volume lokal | Upload & hasil klip tidak numpang di database; gampang pindah ke R2/S3 nanti |
| Transkrip | faster-whisper (lokal, model `base`/`small`) | Gratis, tidak kirim audio ke pihak ketiga, cukup akurat buat ID/EN |
| AI highlight | OpenAI GPT-4o-mini / Gemini (via abstraction `lib/ai/`) | Skor viral + pilih momen + bikin judul/hook; bisa ganti provider tanpa ubah worker |
| Video | FFmpeg 6.x | Potong, resize, crop 9:16, burn caption, ekstrak audio — standar industri |
| Auth | Auth.js (NextAuth v5) + Google OAuth + email | Self-hosted, session di DB, tanpa vendor lock-in |
| Pembayaran | Midtrans (ID) + Stripe (opsional) | Kredit / langganan, webhook terpisah dari worker |
| Reverse proxy | Nginx + Let's Encrypt (Certbot) | HTTPS, limit upload, static file, satu pintu masuk |
| Deploy | Docker + Docker Compose | Satu perintah `docker compose up -d` di VPS, semua service nyala |
| Monitoring | Logs Docker + healthcheck + Uptime Kuma (opsional) | Tahu job macet / disk penuh sebelum user komplain |

Detail lengkap + alasan tiap pilihan ada di [`docs/TECH-STACK.md`](docs/TECH-STACK.md).

## Arsitektur singkat

```
User (browser)
   │  upload / kelola project
   ▼
Nginx (HTTPS, :443) ──► Web App (Next.js, :3000)
                            │  buat Job, simpan metadata ke Postgres
                            ▼
                         Redis + BullMQ (queue: clipping)
                            │
                            ▼
                         Worker (Node + FFmpeg + faster-whisper)
                            │  1. ekstrak audio → 2. transkrip → 3. LLM pilih momen
                            │  4. FFmpeg potong + caption + reframe 9:16
                            ▼
                         MinIO / disk (video asli + klip hasil)
                            │
                         Postgres (status job, skor, path klip)
```

Alur lengkap, skema DB, daftar API, dan pipeline worker ada di [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quick start (VPS)

Butuh: Ubuntu 22.04/24.04, Docker + Docker Compose, domain + DNS A ke IP VPS.

```bash
# 1. Clone
git clone https://github.com/devcoderama/web-clipping.git
cd web-clipping

# 2. Isi konfigurasi
cp .env.example .env
nano .env   # isi DATABASE_URL, REDIS_URL, OPENAI_API_KEY / GEMINI_API_KEY, dll.

# 3. Jalankan semua service
docker compose up -d --build

# 4. Cek status
docker compose ps
docker compose logs -f web worker
```

Buka `https://domain-kamu` — kalau Nginx + SSL sudah disetel (lihat [`docs/SETUP-VPS.md`](docs/SETUP-VPS.md)).

Tanpa domain (tes lokal di VPS), web bisa diakses di `http://IP-VPS:3000` setelah `docker compose up`.

## Struktur repo (rencana)

```
web-clipping/
├── README.md
├── docker-compose.yml          # web + worker + postgres + redis + minio + nginx
├── .env.example
├── docs/
│   ├── ARCHITECTURE.md         # rancangan sistem, alur, DB, API, pipeline
│   ├── TECH-STACK.md           # teknologi + alasan + alternatif
│   └── SETUP-VPS.md            # setup VPS dari nol sampai HTTPS
├── apps/web/                   # Next.js (menyusul)
├── apps/worker/                # Worker clipping (menyusul)
└── packages/shared/            # Tipe + schema bersama (menyusul)
```

## Perkiraan biaya VPS (MVP)

| Kebutuhan | Perkiraan |
|---|---|
| VPS 4 vCPU / 8 GB RAM / 100 GB NVMe (Hetzner / Contabo) | ~$10–20/bulan |
| Domain + SSL (Let's Encrypt gratis) | ~Rp150rb/tahun |
| OpenAI/Gemini buat highlight (per video 30 mnt) | ~$0.05–0.20/video |
| Whisper lokal | $0 (CPU, lebih lambat) |

Total jalanin MVP: **~$15–25/bulan + biaya AI per video**. Kalau mau Whisper lebih cepat, tambah GPU (RunPod / VPS GPU) — opsional, bukan wajib di awal.

## Roadmap

- **v0.1 — MVP:** upload, transkrip, highlight, clip, caption, download. Satu worker, satu VPS.
- **v0.2 — Kualitas:** template caption, pilihan rasio (9:16 / 1:1 / 16:9), edit klip (trim, ganti judul), skor viral lebih detail.
- **v0.3 — Monetisasi:** kredit, paket langganan Midtrans, limit per paket, riwayat pemakaian.
- **v1.0 — Scale:** worker bisa nambah (scale `worker` di Compose / VPS kedua), storage pindah ke R2/S3, antrean prioritas.

## Kontribusi / catatan

Repo ini dibuat sebagai blueprint VPS-only. Kalau mau ganti provider AI, storage, atau payment, ubah di satu tempat (`lib/ai/`, `lib/storage/`, `lib/billing/`) — jangan tersebar di worker dan web.

Lisensi: MIT.
