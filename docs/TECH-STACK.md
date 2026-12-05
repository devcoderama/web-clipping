# Teknologi yang dipakai (VPS-only, pemakaian pribadi)

Semua pilihan untuk satu VPS, satu user, tanpa API berbayar. Mesin clipping-nya bukan buatan repo ini — itu [clip-agent-skills](https://github.com/devcoderama/clip-agent-skills) v3.0.1.

## Ringkasan

| Lapisan | Pilihan utama | Alternatif | Catatan |
|---|---|---|---|
| Bahasa | TypeScript (web) + Python 3.12 (worker) | — | Web = UI tipis, worker = Python karena script skill-nya Python |
| Web framework | Next.js 15 (App Router) | SvelteKit | Next.js + Prisma SQLite paling gampang buat CRUD + upload |
| UI | Tailwind CSS + shadcn/ui + Lucide | — | Ringan |
| API | Next.js Route Handlers | — | Tidak perlu backend terpisah |
| ORM / DB | Prisma + SQLite (satu file) | Postgres | Pribadi: SQLite cukup, backup = copy file |
| Antrean | Tabel `Job` di SQLite, worker polling 5 dtk | Redis + BullMQ | Tanpa Redis — 1 user, 1 job sekali jalan |
| Worker | Python 3.12, pembungkus `clipkit.py` | Node + subprocess | Python: panggil script skill langsung, tanpa jembatan bahasa |
| Mesin clipping | `clip-agent-skills` (submodule `vendor/`) | — | Lihat `docs/CLIP-AGENT-SKILLS.md` |
| Cari momen | `find_moments.py` (heatmap + 5 sinyal) | LLM | Tanpa LLM — skor dari sinyal terukur, bobot di `config.yaml` |
| Transkrip | faster-whisper lokal, model `small`, word-level | Whisper API | Lokal gratis; `base` cuma buat cari momen, timing meleset ~4,5 dtk |
| Video | FFmpeg 8.x + yt-dlp | — | Render, reframe, caption ASS, loudnorm |
| Caption | ASS karaoke (PlayRes 1080x1920, Montserrat ExtraBold) | SRT biasa | ASS = timing per kata + style, sesuai skill `whisper-subtitles` |
| Storage | Disk lokal VPS (`/data`) | MinIO / R2 | Pribadi — tidak perlu S3 |
| Auth | Single-user password (`ADMIN_PASSWORD` di `.env`) | Auth.js / OAuth | Tanpa registrasi/OAuth/email |
| Pembayaran | **Tidak ada** | — | — |
| AI berbayar | **Tidak ada** (tanpa OpenAI/Gemini) | — | — |
| Reverse proxy | Nginx + Certbot (Let's Encrypt) | Caddy | Nginx: familiar |
| Container | Docker + Docker Compose v2 | — | Service: `web`, `worker`, `nginx` |
| OS VPS | Ubuntu 24.04 LTS | Debian 12 | LTS |
| Monitoring | Docker logs | Uptime Kuma | Logs cukup buat 1 user |

## Detail per teknologi

### clip-agent-skills — yang dipakai web ini
Repo: https://github.com/devcoderama/clip-agent-skills — v3.0.1, main `fdc071d`, MIT.
Skill yang dipakai langsung oleh worker:
- `youtube-clipping` v2.1.0 — `find_moments.py`, heatmap `[teruji]`, rubrik 7 kriteria, output `moments.json`
- `clip-production` v2.2.1 — `clipkit.py` (orkestrator), `fetch_source.sh`, `transcribe_words.py`, `remove_deadair.py`, `hook_reorder.py`, `reframe.py`
- `whisper-subtitles` v3.0.1 — transkripsi word-level + subtitle ASS, faster-whisper
- `ffmpeg-cut-export` v3.0.1 — cookbook FFmpeg, encode H.264 + AAC, loudnorm EBU R128
- `clip-qa-gate` v0.2.1 — `qa_check.py` (20 cek) + contact sheet + rubrik
- `editing-advanced` v2.1.0 — 16 teknik + preset style (`podcast-clean`, `gaming-hype`, `fakta-listicle`, `musik-perform`, `storytelling`)
- `yt-dlp-download` v3.0.1 — download sumber + audio 16 kHz

Yang **tidak** dipakai web ini (tetap ada di skill repo, tapi bukan alur web):
- `whop-clip-ship` (campaign berbayar), `fyp-strategy` (dipakai manual kalau mau), `clip-performance-loop` (catat metrik manual), `remotion-shorts` (shorts narasi, butuh Remotion + TTS).

### Next.js 15 + TypeScript (web)
- App Router, Server Components buat dashboard, Route Handlers buat API.
- Upload lewat web (maks 2 GB) → simpan ke `/data`. Tidak ada presigned URL.
- Env web: `ADMIN_PASSWORD`, `DATABASE_URL=file:/data/web-clipping.db`, `DATA_DIR=/data`.

### Worker Python (pembungkus clipkit)
- Bukan mesin baru. Tugasnya: ambil Job dari SQLite → jalankan perintah skill dengan argumen yang benar → parse log/progress → update DB → panggil `qa_check.py`.
- Contoh perintah yang dijalankan worker (persis dari skill):
```bash
# 1. Cari momen
python3 vendor/clip-agent-skills/skills/youtube-clipping/scripts/find_moments.py \
  --url "https://www.youtube.com/watch?v=XXXX" --config config.yaml

# 2. Produksi (satu perintah, semua langkah)
python3 vendor/clip-agent-skills/skills/clip-production/scripts/clipkit.py \
  --moments moments.json --url "https://www.youtube.com/watch?v=XXXX" \
  --out-dir work/klip-01 --style gaming-hype --platform auto
# --source file.mp4 untuk file lokal, --all untuk semua momen

# 3. QA gate
python3 vendor/clip-agent-skills/skills/clip-qa-gate/scripts/qa_check.py \
  klip_final.mp4 --ass caption.ass --moments moments.json --platform auto
```
- Concurrency di `config.yaml`: `pipeline.concurrency: 1` — HARUS 1, RAM ketat.

### faster-whisper — model yang dipakai
- `small` = timing final / subtitle akurat.
- `base` = cari momen saja (cepat). Jangan tentukan window final dari timing `base`.
- `tiny` = uji cepat saja.
- Input audio: resample 16 kHz mono, decode via modul `wave` (bukan PyAV — PyAV rusak menurut skill).

### FFmpeg 8.x — perintah inti (dari skill)
- Ekstrak audio: `ffmpeg -ss <start> -t <dur> -i <input> -ac 1 -ar 16000 <out.wav>`
- Download sumber: yt-dlp dulu, FFmpeg tidak bisa langsung buka URL Google Video. Format: `-f "bestvideo[height<=1080][vcodec^=avc1]+bestaudio"`, jangan `--concurrent-fragments`.
- Render klip: 1080x1920, H.264 High, `yuv420p`, AAC 384 kbps, `-movflags +faststart`, loudnorm -14 LUFS, true peak -1 dBTP.

### Config — `config.yaml`
Disalin dari `vendor/clip-agent-skills/config.example.yaml`, jangan di-commit. Isinya: path kerja, `whisper_model: small`, `layout_default: v3-split`, `preroll_seconds: 10.0`, encoding CRF 18, bobot `find_moments`, preset caption (PlayRes 1080x1920, bottom edge Shorts-only y1500–1560 / cross-post y<=1248), QA (`min_duration: 8.0`, `loudness_target: -14.0`).

### SQLite + Prisma
- Satu file `/data/web-clipping.db`. Migrasi `prisma migrate deploy` saat web start.
- Backup: copy file DB + folder `/data/videos` (lihat `SETUP-VPS.md`).

### Nginx
- Satu-satunya service yang expose 80/443. Routing `/` → web `:3000`.
- `client_max_body_size 2g` — karena upload video lewat web (bukan presigned URL).

### Docker Compose — service yang jalan
`web`, `worker`, `nginx`. Lihat `docker-compose.yml` di root repo. Tidak ada `postgres`, `redis`, `minio`.

## Yang tidak dipakai (dan kenapa)
- **LLM / OpenAI / Gemini:** momen dipilih `find_moments.py` (sinyal terukur). Tidak ada biaya, tidak ada API key AI.
- **Pembayaran / Midtrans / Stripe / kredit:** pemakaian pribadi.
- **Vercel / serverless:** timeout pendek, tidak bisa jalanin clipkit lama.
- **Postgres / Redis / MinIO:** overkill buat 1 user — SQLite + disk lokal cukup.
- **Kubernetes / GPU wajib:** tidak. CPU cukup buat MVP pribadi.

## Versi yang dipakai (pin di Dockerfile / Compose)
- Node.js 22 LTS (web)
- Python 3.12 (worker + skill)
- FFmpeg 8.1.2, yt-dlp 2026.11.23, faster-whisper (lihat `config.example.yaml` di skill repo)
- Ubuntu 24.04 LTS
