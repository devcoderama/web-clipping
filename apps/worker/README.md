# apps/worker — Python (pemakaian pribadi)

Pembungkus tipis di atas [clip-agent-skills](https://github.com/devcoderama/clip-agent-skills). Bukan mesin clipping baru.

## Cara kerja

1. Polling tabel `Job` di SQLite tiap 5 detik, ambil 1 Job `QUEUED`.
2. `find_moments` → `clipkit.py --find-moments --url ...` (YouTube) atau `find_moments.py` (file upload) → `moments.json`.
3. `clipping` → `clipkit.py --moments ... --url/--source ... --out-dir ... --style ... --platform auto` per momen → `qa_check.py` → tulis `Clip` ke DB.
4. Job gagal → status `FAILED` + log langkah yang gagal di kolom `logs`. Worker tidak mati, lanjut ke job berikutnya.

Concurrency HARUS 1 — jangan scale worker jadi 2 (RAM ketat, aturan clipkit).

## Jalankan (di VPS, via Compose di root repo)

```bash
git submodule update --init --recursive
cp vendor/clip-agent-skills/config.example.yaml config.yaml
docker compose up -d --build
docker compose logs -f worker
```

> Catatan: file ini ditulis sebagai skeleton dan **belum dijalankan/di-test di VM ini** (tidak ada `pip install`, `docker build`, atau clone skill yang dijalankan di sini). Verifikasi di VPS setelah submodule terisi, dengan video pendek dulu.
