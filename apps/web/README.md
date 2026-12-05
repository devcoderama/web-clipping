# apps/web — Next.js (pemakaian pribadi)

UI tipis di atas script clip-agent-skills. Web ini **tidak** memanggil FFmpeg/Whisper langsung — ia cuma membuat Video + Job di SQLite, lalu worker Python yang menjalankan script.

## Jalankan (di VPS, via Compose di root repo)

```bash
docker compose up -d --build
```

Lokal (tanpa Docker, buat develop UI saja):

```bash
npm install
cp ../../.env.example .env   # isi ADMIN_PASSWORD + DATABASE_URL=file:./dev.db
npx prisma migrate dev
npm run dev
```

> Catatan: file-file di sini ditulis sebagai skeleton dan **belum di-build/di-test di VM ini** (tidak ada `npm install` / `next build` yang dijalankan di sini). Verifikasi build di VPS/laptop setelah `git submodule update --init`.

## Halaman & API

- `/` — dashboard + form video baru (URL YouTube / upload)
- `/login` — satu password (`ADMIN_PASSWORD`)
- `/videos/[id]` — cari momen → pilih momen + style → produksi → daftar klip + download
- `POST /api/videos` — buat video
- `POST /api/videos/[id]/find-moments` — enqueue job `find_moments`
- `POST /api/videos/[id]/clip` — enqueue job `clipping` (1–5 momen, style)
- `GET /api/clips/[id]/download` — download klip dari `/data`
