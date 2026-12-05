# Setup VPS dari nol sampai HTTPS (pemakaian pribadi)

Target: Ubuntu 24.04 LTS, satu VPS. Domain opsional — buat pribadi, akses lewat IP + Tailscale / SSH tunnel juga boleh.

## 0. Spesifikasi yang disarankan

**Cukup:**
- 4 vCPU, 8 GB RAM, 100 GB NVMe SSD
- Contoh: Hetzner CX31 (~€11/bulan), Contabo Cloud VPS S (~$8/bulan)

**Nyaman:**
- 8 vCPU, 16 GB RAM, 200 GB NVMe — Whisper `small` di CPU lebih cepat.

**Tidak perlu:** GPU, Postgres, Redis, MinIO, API key AI berbayar.

## 1. Persiapan awal (SSH)

```bash
ssh root@IP-VPS
apt update && apt upgrade -y
adduser deploy
usermod -aG sudo deploy
su - deploy
```

## 2. Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Hanya 22, 80, 443 yang dibuka. Port 3000 tidak dibuka — hanya lewat Nginx.

## 3. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# logout lalu login lagi, lalu tes:
docker --version
docker compose version
```

## 4. Clone repo + submodule skill + isi config

```bash
cd ~
git clone https://github.com/devcoderama/web-clipping.git
cd web-clipping
git submodule update --init --recursive

cp .env.example .env
nano .env   # isi ADMIN_PASSWORD saja (wajib)

cp vendor/clip-agent-skills/config.example.yaml config.yaml
nano config.yaml   # style default, whisper_model: small, dst.
```

Jangan pernah commit `.env` dan `config.yaml`.

## 5. Tes script dulu (tanpa web)

Sebelum nyalain web, pastikan script skill jalan di VPS:

```bash
# Cek tool
ffmpeg -version | head -1
yt-dlp --version
python3 -c "import faster_whisper; print('faster-whisper ok')"

# Tes 1 klip (contoh dari skill repo)
python3 vendor/clip-agent-skills/skills/clip-production/scripts/clipkit.py \
  --moments moments.json --url "https://www.youtube.com/watch?v=XXXX" \
  --out-dir work/klip-01 --style gaming-hype --platform auto
```

Kalau clipkit jalan, web-nya tinggal membungkus perintah yang sama.

## 6. Jalankan semua service

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f web worker
```

Yang harus `running`: `web`, `worker`, `nginx`. Tidak ada `postgres` / `redis` / `minio` lagi.

Cek cepat:
```bash
curl -I http://localhost:3000
docker compose logs worker --tail 50
```

## 7. Nginx + HTTPS (Let's Encrypt, opsional buat pribadi)

Kalau web diekspos ke internet, wajib HTTPS:

```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d domain-kamu -d www.domain-kamu
sudo certbot renew --dry-run
```

Kalau cuma dipakai sendiri lewat Tailscale / SSH tunnel, langkah ini boleh dilewati — akses `http://IP-VPS:3000` dari dalam tunnel saja, dan jangan buka port 80/443 ke publik.

Sesuaikan `nginx/nginx.conf` dan mount `/etc/letsencrypt` di `docker-compose.yml` kalau pakai HTTPS via Docker (lihat komentar di file tersebut).

## 8. Cek end-to-end

1. Buka web, login pakai `ADMIN_PASSWORD`.
2. Tempel URL YouTube pendek (atau upload video 1–2 menit).
3. Klik “Cari momen” → cek `moments.json` keluar (5–10 kandidat + skor).
4. Pilih 1 momen + style → “Produksi” → lihat log worker: `docker compose logs -f worker`
5. Tunggu `qa_check.py` PASS → status `DONE` → klip bisa di-preview dan di-download.

Kalau job macet, cek:
```bash
docker compose logs worker --tail 200
df -h   # disk penuh?
free -h # RAM habis? (jangan jalanin 2 clipkit bersamaan)
ls -lh /data/videos/  # via: docker compose exec worker ls -lh /data/videos/
```

## 9. Backup (pribadi, sederhana)

Cron harian (pukul 03:00) — copy file DB + folder video:

```bash
0 3 * * * tar -czf /home/deploy/backup/web-clipping-$(date +\%F).tar.gz -C /var/lib/docker/volumes web-clipping_clipping-data 2>/dev/null || docker run --rm -v web-clipping_clipping-data:/data -v /home/deploy/backup:/backup alpine tar -czf /backup/web-clipping-$(date +\%F).tar.gz -C /data .
0 3 * * * find /home/deploy/backup -name "web-clipping-*.tar.gz" -mtime +7 -delete
```

Simpan satu salinan di laptop seminggu sekali. Itu sudah cukup buat 1 user.

## 10. Update aplikasi + skill

```bash
cd ~/web-clipping
git pull
git submodule update --init --recursive
# kalau mau update skill ke versi terbaru:
# git submodule update --remote vendor/clip-agent-skills
docker compose up -d --build
docker compose logs -f web worker
```

## 11. Perintah yang sering dipakai

```bash
docker compose ps                 # status service
docker compose logs -f web         # log web
docker compose logs -f worker      # log worker (log clipkit per langkah)
docker compose restart worker      # restart worker saja
docker compose down                # matikan semua (data di volume tetap aman)
docker system prune -f             # bersih-bersih image lama (hati-hati)
```
