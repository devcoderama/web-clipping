# clip-agent-skills — cara web ini memakainya

Sumber: https://github.com/devcoderama/clip-agent-skills — v3.0.1, branch main, commit `fdc071d`, lisensi MIT.

Repo skill ini **bukan** dibuat ulang di web-clipping. Web ini cuma UI + antrean di atasnya. Skill dipakai apa adanya, sebagai submodule di `vendor/clip-agent-skills`.

## Cara pasang

```bash
git submodule add https://github.com/devcoderama/clip-agent-skills.git vendor/clip-agent-skills
git submodule update --init --recursive
cp vendor/clip-agent-skills/config.example.yaml config.yaml
# isi config.yaml (style, whisper_model, bobot find_moments) — jangan commit config.yaml
```

Jangan edit file di `vendor/` langsung. Kalau ada perbaikan, perbaiki di repo skill, lalu update submodule di sini (`git submodule update --remote`).

## Pemetaan skill → fitur web

| Fitur web | Skill | Script / file yang dipanggil worker |
|---|---|---|
| Cari momen dari URL YouTube | `youtube-clipping` v2.1.0 | `skills/youtube-clipping/scripts/find_moments.py`, `yt-dlp --dump-json` (heatmap) |
| Cari momen dari file upload | `youtube-clipping` (fallback sinyal, tanpa heatmap) | `find_moments.py` + transkrip lokal |
| Produksi klip (semua langkah) | `clip-production` v2.2.1 | `skills/clip-production/scripts/clipkit.py` |
| Download sumber | `clip-production` + `yt-dlp-download` v3.0.1 | `skills/clip-production/scripts/fetch_source.sh`, `yt-dlp` |
| Transkripsi word-level | `clip-production` + `whisper-subtitles` v3.0.1 | `skills/clip-production/scripts/transcribe_words.py` (faster-whisper `small`) |
| Hapus dead-air, reorder hook | `clip-production` | `scripts/remove_deadair.py`, `scripts/hook_reorder.py` |
| Reframe vertikal | `clip-production` | `skills/clip-production/scripts/reframe.py`, `layouts.md` |
| Caption ASS karaoke | `whisper-subtitles` | ASS PlayRes 1080x1920, font Montserrat ExtraBold |
| Render + loudnorm | `clip-production` + `ffmpeg-cut-export` v3.0.1 | FFmpeg 8.x, `loudnorm.sh`, CRF 18, AAC 384 kbps, -14 LUFS |
| QA gate | `clip-qa-gate` v0.2.1 | `skills/clip-qa-gate/scripts/qa_check.py` |
| Style editing | `editing-advanced` v2.1.0 | `skills/editing-advanced/styles/*.yaml` (`podcast-clean`, `gaming-hype`, dll.) |
| Paket upload (judul/deskripsi/hashtag/cover) | `clip-production` | `upload-package/` hasil clipkit |

Skill yang ada di repo tapi **tidak** dipakai alur web (dipakai manual kalau mau):
`whop-clip-ship` (campaign berbayar), `fyp-strategy`, `clip-performance-loop`, `remotion-shorts`, `hyperframes-graphics`, `openverse-audio`.

## Alur end-to-end di skill (v3.0.0)

```
youtube-clipping (riset momen → moments.json)
  → clip-production / clipkit (fetch → window → transkripsi
    → dead-air → hook → punch → reframe → caption → render → loudnorm
    → qa → paket upload)
  → clip-qa-gate (qa_check.py + contact sheet + rubrik — PASS baru selesai)
```

Web memanggil alur itu lewat worker, bukan meniru ulang langkahnya di TypeScript.

## Perintah penting (buat debug manual)

```bash
# 1 klip pertama, 5 menit (dari README skill)
python3 skills/clip-production/scripts/clipkit.py \
  --moments moments.json --url "https://www.youtube.com/watch?v=XXXX" \
  --out-dir work/klip-01 --style gaming-hype --platform auto

# QA gate — PASS baru upload
python3 skills/clip-qa-gate/scripts/qa_check.py klip_final.mp4 \
  --ass caption.ass --moments moments.json --platform auto

# Lint + test skill (sebelum update submodule)
python3 scripts/lint_skills.py
./run_tests.sh
```

Aturan clipkit: jangan jalankan dua clipkit bersamaan (RAM ketat), render lama jalankan detached (`nohup ... > run.log 2>&1 &` kalau manual). Di web, worker sudah memastikan concurrency 1.

## Aturan emas skill (berlaku juga di web ini)

1. Jangan posting ulang bagian yang sudah ada — rekonsiliasi dulu.
2. Caption/teks selalu verbatim dari file caption yang sudah disiapkan.
3. Jangan klaim palsu (views, followers, dll.).
4. Verifikasi hasil posting di halaman publik sebelum menganggap selesai.
5. Kalau satu langkah gagal, laporkan langkah + state-nya, jangan retry di run yang sama.
6. Tidak ada yang menjamin FYP/viral — tulis "meningkatkan peluang" + cara mengukurnya.
7. Kebijakan campaign & platform menang atas taktik growth.
8. Setiap resep baru wajib berlabel `[teruji]` / `[dari-repo]` / `[perlu-verifikasi]`.
9. Login selalu dilakukan pemilik akun sendiri di browser resmi — web ini tidak pernah menyimpan/menebak/mengirim ulang kode login/OTP.

## Label kejujuran

Setiap resep di skill berlabel `[teruji]` (dijalankan + diukur sendiri), `[dari-repo]` (klaim lama, belum diuji ulang), atau `[perlu-verifikasi]`. Bukti uji ada di `docs/TESTING.md` dan audit di `docs/AUDIT.md` di repo skill. Web ini tidak mengubah label itu — kalau worker memakai resep `[perlu-verifikasi]`, catat di log job.
