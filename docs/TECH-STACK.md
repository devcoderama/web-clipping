# Teknologi yang dipakai (VPS-only)

Semua pilihan di bawah untuk satu VPS Docker. Kalau ada yang diganti, ganti di satu tempat saja.

## Ringkasan

| Lapisan | Pilihan utama | Alternatif | Catatan |
|---|---|---|---|
| Bahasa | TypeScript (web + worker) | Python (worker saja) | Satu bahasa = satu orang bisa pegang semua. Python hanya kalau mau faster-whisper native |
| Web framework | Next.js 15 (App Router) | Remix / SvelteKit | Next.js paling banyak contoh Auth.js + Prisma + upload presigned |
| UI | Tailwind CSS + shadcn/ui + Lucide | Chakra / MUI | Ringan, komponen bisa dicopy, tidak berat |
| API | Next.js Route Handlers | Fastify / NestJS terpisah | Di MVP tidak perlu backend terpisah; pisah kalau API dipakai aplikasi lain |
| ORM / DB | Prisma + PostgreSQL 16 | Drizzle + Postgres | Prisma: schema jelas, migrasi `prisma migrate deploy` di Docker |
| Antrean | Redis 7 + BullMQ | RabbitMQ / Postgres queue | BullMQ: retry, progress, dan dashboard (Bull Board) paling gampang |
| Worker | Node.js 22 + BullMQ worker | Python + Celery | Node: sharing tipe dengan web (`packages/shared`) |
| Transkrip | faster-whisper (lokal, `small`) | OpenAI Whisper API | Lokal gratis + privasi; API lebih cepat tapi $0.006/menit |
| LLM highlight | OpenAI GPT-4o-mini (default) | Google Gemini 2.0 Flash | Bungkus di `lib/ai/` — prompt + parsing JSON sama, provider bisa ditukar lewat `.env` |
| Video | FFmpeg 6.x + ffprobe | — | Tidak ada alternatif selevel ini buat potong/caption/reframe |
| Caption | SRT → ASS (burn-in via `libass`) | WhisperX word-level | MVP: caption per segmen, bukan per kata |
| Storage | MinIO (S3-compatible) | Cloudflare R2 / AWS S3 | MinIO di VPS; pindah ke R2 tinggal ganti endpoint |
| Auth | Auth.js v5 + Google OAuth | Clerk / Lucia | Self-hosted, session di Postgres, tanpa biaya per user |
| Pembayaran | Midtrans (Snap) | Stripe | Midtrans buat pasar Indonesia (QRIS, VA, e-wallet); Stripe kalau target global |
| Email | Resend / SMTP Gmail | — | Magic link + notifikasi “klip selesai” |
| Reverse proxy | Nginx + Certbot (Let's Encrypt) | Traefik / Caddy | Nginx: paling familiar, config gampang dibaca |
| Container | Docker + Docker Compose v2 | Podman | Compose: satu file buat semua service |
| OS VPS | Ubuntu 24.04 LTS | Debian 12 | LTS, tutorial Docker/Nginx paling banyak |
| Monitoring | Docker logs + Uptime Kuma | Grafana + Prometheus | Kuma cukup buat MVP (cek web/worker hidup atau tidak) |

## Detail per teknologi

### Next.js 15 + TypeScript
- App Router, Server Components buat dashboard, Route Handlers buat API.
- Upload tidak lewat server Next.js — browser upload langsung ke MinIO via presigned URL, jadi tidak kena limit body dan RAM server aman.
- Env yang dibaca web: `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `MINIO_*`, `AI_PROVIDER`, `OPENAI_API_KEY` / `GEMINI_API_KEY`.

### Worker (Node.js + FFmpeg + faster-whisper)
Worker adalah service Node terpisah, bukan bagian dari Next.js.
- Dependensi sistem di image worker: `ffmpeg`, `python3`, `faster-whisper` (via Python atau binary), `curl`.
- Cara paling sederhana di MVP: worker Node memanggil `faster-whisper` sebagai subprocess Python (`whisper-ctranslate2` atau script `transcribe.py`). Hasilnya JSON segmen.
- Alternatif kalau mau lebih sederhana: pakai OpenAI Whisper API di awal, lalu pindah ke lokal setelah volume naik. Keputusan ini dicatat di `.env`: `TRANSCRIBE_PROVIDER=local|openai`.

### FFmpeg — perintah inti (konsep)
- Ekstrak audio: `ffmpeg -i input.mp4 -vn -ac 1 -ar 16000 audio.wav`
- Potong + reframe 9:16: `ffmpeg -ss <start> -to <end> -i input.mp4 -vf "crop=ih*9/16:ih,scale=1080:1920,subtitles=captions.ass" -c:a aac clip.mp4`
- Di MVP crop tengah. Face detection / auto-reframe pintar masuk v0.2.

### LLM — cara pilih momen
Input ke LLM: transkrip dengan timestamp + durasi total + judul video.
Output yang diminta (JSON ketat):
```json
{
  "clips": [
    {
      "start": 123.5,
      "end": 178.0,
      "title": "Kenapa ...",
      "hook": "Kalimat pembuka 1 baris",
      "score": 87,
      "reason": "Ada opini kuat + angka + cerita"
    }
  ]
}
```
Aturan: klip 30–90 detik, tidak boleh tumpang tindih, skor 0–100. Kalau LLM mengembalikan JSON tidak valid, worker retry 1x dengan prompt “balas JSON saja”, lalu gagalkan job dengan log jelas.

### PostgreSQL + Prisma
- Satu database, migrasi lewat `prisma migrate deploy` saat container web start.
- Jangan simpan file di DB. Simpan path MinIO saja.
- Backup: `pg_dump` harian ke volume terpisah / cron di VPS (lihat `SETUP-VPS.md`).

### Redis + BullMQ
- Redis hanya untuk antrean + cache status singkat, bukan penyimpanan utama.
- `docker compose` service `redis` tanpa password di network internal saja — jangan expose port 6379 ke publik.

### MinIO
- Satu bucket `web-clipping`, akses via SDK S3.
- Di Compose, MinIO jalan di `:9000` (API) + `:9001` (console, hanya diakses via SSH tunnel / IP allowlist).
- Kalau disk VPS menipis, pindah bucket ke R2 — kode tidak berubah, hanya `.env`.

### Nginx
- Satu-satunya service yang expose 80/443.
- Routing: `/` → web `:3000`, `/api/*` → web juga, `/storage/*` → MinIO (opsional, lebih aman pakai presigned URL langsung).
- `client_max_body_size 10m` buat API biasa; upload video tidak lewat Nginx.

### Docker Compose — service yang jalan
`web`, `worker`, `postgres`, `redis`, `minio`, `nginx`. Lihat `docker-compose.yml` di root repo.

## Yang tidak dipakai (dan kenapa)
- **Vercel / Netlify / serverless:** timeout pendek, tidak bisa jalanin FFmpeg lama.
- **Firebase / Supabase hosted:** bisa, tapi menambah vendor + biaya; di VPS semua sudah ada (Postgres + MinIO + Auth.js).
- **Kubernetes:** overkill buat 1 VPS dan 1 developer.
- **GPU wajib:** tidak. CPU cukup buat MVP; GPU hanya mempercepat Whisper.

## Versi yang dipakai (pin di Dockerfile / Compose)
- Node.js 22 LTS
- PostgreSQL 16
- Redis 7
- MinIO latest stable
- FFmpeg 6.x (dari image `linuxserver/ffmpeg` atau install di Dockerfile worker)
- Python 3.11+ (hanya di image worker, buat faster-whisper)
