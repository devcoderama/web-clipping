# web-clipping

Web clipping ala OpusClip buat **pemakaian pribadi** — upload video panjang / tempel URL YouTube, script cari momen, potong jadi short vertikal + caption otomatis.

**Tanpa pembayaran, tanpa LLM / AI berbayar, tanpa kredit.** Semua proses jalan lokal di VPS pakai script dari [clip-agent-skills](https://github.com/devcoderama/clip-agent-skills). Tidak ada OpenAI, Gemini, Midtrans, atau Stripe di repo ini.

**Hosting: VPS-only.** Sengaja tidak pakai Vercel / serverless, biar proses video (FFmpeg + faster-whisper + clipkit) bisa jalan lama, bebas install dependency, dan biaya tetap: cuma sewa VPS.

> Status: **skeleton v0.1 (personal)** — `apps/web` (Next.js) + `apps/worker` (Python) sudah ada sebagai starter, mengikuti rancangan di `docs/`. Skeleton ini ditulis dan di-push, tapi **belum di-build/di-test di VM ini** (tidak ada `npm install`, `next build`, `pip install`, atau clone skill yang dijalankan di sini). Verifikasi build di VPS/laptop setelah `git submodule update --init` + `docker compose up -d --build`, mulai dari video pendek.

## Fitur (pribadi, MVP)

- Upload video panjang (MP4/MOV/WebM, maks 2 GB) atau tempel URL YouTube (di-download pakai `yt-dlp`)
- Cari momen pakai script, bukan LLM: `find_moments.py` — heatmap YouTube + energi audio + transkrip + tawa/teriakan + scene change, dinilai rubrik 7 kriteria, keluar `moments.json` 5–10 kandidat terurut + skor
- Produksi klip pakai `clipkit.py` (orkestrator): fetch → window → transkripsi word-level → dead-air → hook → punch → reframe → caption → render → loudnorm → QA → paket upload
- Auto-caption ASS karaoke (faster-whisper word-level, model `small`), burn-in ke video
- Auto-reframe ke vertikal 9:16, 1080x1920 — layout `v3-split` (gameplay + facecam), `vertical-crop`, `blur-bg`, dan lainnya dari skill `clip-production`
- QA gate otomatis: `qa_check.py` — durasi, resolusi, caption di safe zone, loudness -14 LUFS — FAIL diperbaiki dulu, baru dianggap selesai
- Preview + download klip, edit judul/hook sebelum export, pilih style (`podcast-clean`, `gaming-hype`, `fakta-listicle`, `musik-perform`, `storytelling`)
- Dashboard pribadi: daftar video, status job (queued → processing → done/failed), riwayat klip, log per langkah clipkit

Bukan fitur: multi-user, registrasi, pembayaran, kredit, langganan, auto-post. Posting tetap manual lewat browser (YouTube Studio / TikTok / IG), sesuai aturan skill.

## Teknologi yang dipakai (VPS-only, pribadi)

| Lapisan | Teknologi | Kenapa ini |
|---|---|---|
| Web App | Next.js 15 (App Router) + React + TypeScript + Tailwind CSS + shadcn/ui | Cuma UI tipis: upload, pilih momen, lihat status, preview/download. Logika clipping tidak di sini |
| API | Next.js Route Handlers + SQLite (Prisma) | Satu user, satu file DB. Tanpa Postgres/Redis terpisah |
| Worker | Python 3.12 — pembungkus tipis di atas `clip-agent-skills` | Web tidak memanggil FFmpeg langsung; worker yang menjalankan `clipkit.py` / `find_moments.py` / `qa_check.py` |
| Mesin clipping | `clip-agent-skills` (submodule `vendor/clip-agent-skills`, v3.0.1) | Sudah teruji: `clip-production`, `youtube-clipping`, `whisper-subtitles`, `ffmpeg-cut-export`, `clip-qa-gate`, `editing-advanced` |
| Cari momen | `find_moments.py` (heatmap + 5 sinyal, bobot di `config.yaml`) | Tanpa LLM: skor dari sinyal terukur, bukan tebakan model |
| Transkrip | faster-whisper lokal, model `small` (word-level) | Gratis, lokal, timing akurat buat subtitle. `base` cuma buat cari momen cepat, timing-nya bisa meleset ~4,5 dtk |
| Video | FFmpeg 8.x + yt-dlp | Potong, reframe, caption ASS, loudnorm EBU R128, download sumber |
| Storage | Disk lokal VPS (`/data`) | Pribadi, satu user — tidak perlu MinIO/S3. Video + klip di volume Docker |
| Auth | Single-user: satu password di `.env` (`ADMIN_PASSWORD`) | Tanpa registrasi, tanpa OAuth, tanpa email. Kalau VPS tidak terekspos publik, ini cukup; kalau terekspos, pakai password + HTTPS |
| Reverse proxy | Nginx + Let's Encrypt (Certbot) | HTTPS, satu pintu masuk |
| Deploy | Docker + Docker Compose | `docker compose up -d --build`, service yang jalan cuma `web`, `worker`, `nginx` |
| Config clipping | `config.yaml` (disalin dari `config.example.yaml` di clip-agent-skills) | Style, preset caption, bobot find_moments, encoding, QA — semua di sini, bukan di kode web |

Detail lengkap ada di [`docs/TECH-STACK.md`](docs/TECH-STACK.md) dan pemetaan skill → fitur web di [`docs/CLIP-AGENT-SKILLS.md`](docs/CLIP-AGENT-SKILLS.md).

## Arsitektur singkat

```
Kamu (browser)
   │  upload / tempel URL YouTube / pilih momen
   ▼
Nginx (HTTPS, :443) ──► Web App (Next.js, :3000)
                            │  simpan metadata ke SQLite, buat Job
                            ▼
                         Worker (Python, 1 job sekali jalan)
                            │  1. find_moments.py → moments.json
                            │  2. clipkit.py → fetch, transkrip, dead-air,
                            │     hook, reframe, caption, render, loudnorm
                            │  3. qa_check.py → PASS baru selesai
                            ▼
                         Disk lokal /data
                         (video asli + klip 1080x1920 + caption ASS + upload-package)
```

Alur lengkap, skema DB, daftar API, dan pipeline worker ada di [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quick start (VPS)

Butuh: Ubuntu 24.04, Docker + Docker Compose, domain opsional (bisa IP + Tailscale saja buat pribadi).

```bash
# 1. Clone + submodule skill
git clone https://github.com/devcoderama/web-clipping.git
cd web-clipping
git submodule update --init --recursive
# atau: git clone https://github.com/devcoderama/clip-agent-skills.git vendor/clip-agent-skills

# 2. Isi konfigurasi
cp .env.example .env
nano .env   # isi ADMIN_PASSWORD saja (wajib)
cp vendor/clip-agent-skills/config.example.yaml config.yaml
nano config.yaml   # style default, whisper_model: small, dst.

# 3. Jalankan semua service
docker compose up -d --build

# 4. Cek status
docker compose ps
docker compose logs -f web worker
```

Buka `https://domain-kamu` — kalau Nginx + SSL sudah disetel (lihat [`docs/SETUP-VPS.md`](docs/SETUP-VPS.md)). Tanpa domain, akses di `http://IP-VPS:3000` setelah `docker compose up` (pribadi, lebih aman lewat Tailscale / SSH tunnel).

Tes 1 klip pertama dari terminal (tanpa web, buat verifikasi script):
```bash
python3 vendor/clip-agent-skills/skills/clip-production/scripts/clipkit.py \
  --moments moments.json --url "https://www.youtube.com/watch?v=XXXX" \
  --out-dir work/klip-01 --style gaming-hype --platform auto
```

## Struktur repo (rencana)

```
web-clipping/
├── README.md
├── docker-compose.yml          # web + worker + nginx (tanpa postgres/redis/minio)
├── .env.example
├── .gitmodules                 # vendor/clip-agent-skills
├── config.yaml                 # TIDAK di-commit (disalin dari skill repo)
├── docs/
│   ├── ARCHITECTURE.md         # rancangan sistem, alur, DB, API, pipeline
│   ├── TECH-STACK.md           # teknologi + alasan + alternatif
│   ├── CLIP-AGENT-SKILLS.md    # pemetaan skill → fitur web + perintah script
│   └── SETUP-VPS.md            # setup VPS dari nol sampai HTTPS
├── vendor/clip-agent-skills/   # submodule, jangan edit langsung di sini
├── apps/web/                   # Next.js: dashboard, login, API, Prisma SQLite
└── apps/worker/                # Python: worker.py (find_moments → clipkit → qa_check)
```

## Perkiraan biaya (pribadi)

| Kebutuhan | Perkiraan |
|---|---|
| VPS 4 vCPU / 8 GB RAM / 100 GB NVMe (Hetzner / Contabo) | ~$10–20/bulan |
| Domain + SSL (Let's Encrypt gratis) | ~Rp150rb/tahun, opsional |
| OpenAI / Gemini / Whisper API / Midtrans / Stripe | **$0 — tidak dipakai** |
| faster-whisper lokal, FFmpeg, yt-dlp, clipkit | $0 |

Total: **~$10–20/bulan, cuma VPS**. Kalau mau Whisper lebih cepat, tambah RAM/CPU, bukan GPU berbayar.

## Roadmap (pribadi)

- **v0.1 — MVP:** upload / URL YouTube, find_moments, clipkit, caption, QA gate, download. Satu worker, satu VPS.
- **v0.2 — Kualitas:** pilih style, pilihan rasio, edit klip (trim, ganti judul/hook), re-render satu klip, `upload-package/` (judul, deskripsi, hashtag, cover).
- **v0.3 — Nyaman:** riwayat + metrik sederhana (catat views manual), preset pribadi di `config.yaml`.

Yang tidak akan ada: pembayaran, kredit, multi-user, LLM berbayar.

Lisensi: MIT.
