# Setup VPS dari nol sampai HTTPS

Target: Ubuntu 24.04 LTS, satu VPS, domain sudah diarahkan (DNS A) ke IP VPS.

## 0. Spesifikasi yang disarankan

**MVP (cukup):**
- 4 vCPU, 8 GB RAM, 100 GB NVMe SSD
- Contoh: Hetzner CX31 (~€11/bulan), Contabo Cloud VPS S (~$8/bulan)

**Nyaman (kalau budget ada):**
- 8 vCPU, 16 GB RAM, 200 GB NVMe
- Whisper `small` di CPU akan terasa lebih cepat.

**Tidak wajib di awal:** GPU. Tambah nanti kalau antrean transkrip menumpuk.

## 1. Persiapan awal (SSH)

```bash
ssh root@IP-VPS
apt update && apt upgrade -y

# User baru (jangan pakai root buat jalanin app)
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

Hanya 22, 80, 443 yang dibuka. Port 3000 (web), 5432 (Postgres), 6379 (Redis), 9000/9001 (MinIO) **tidak** dibuka — hanya diakses dari dalam Docker network.

## 3. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# logout lalu login lagi, lalu tes:
docker --version
docker compose version
```

## 4. Clone repo + isi .env

```bash
cd ~
git clone https://github.com/devcoderama/web-clipping.git
cd web-clipping
cp .env.example .env
nano .env
```

Yang wajib diisi di `.env`:
- `POSTGRES_PASSWORD` — password random yang kuat
- `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` — min. 8 karakter
- `AUTH_SECRET` — generate dengan `openssl rand -base64 32`
- `AI_PROVIDER=openai` + `OPENAI_API_KEY=sk-...` (atau `gemini` + `GEMINI_API_KEY`)
- `NEXTAUTH_URL=https://domain-kamu` (ganti domain)
- `TRANSCRIBE_PROVIDER=local` (awal) atau `openai`

Jangan pernah commit `.env` ke GitHub.

## 5. Jalankan semua service

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f web worker
```

Yang harus `healthy` / `running`: `web`, `worker`, `postgres`, `redis`, `minio`, `nginx`.

Cek cepat dari dalam VPS:
```bash
curl -I http://localhost:3000
docker compose exec postgres pg_isready
docker compose exec redis redis-cli ping
```

## 6. Nginx + HTTPS (Let's Encrypt)

Di `docker-compose.yml`, service `nginx` sudah me-reverse-proxy ke `web:3000`.

Untuk HTTPS, di VPS jalankan Certbot sekali (atau pakai image Nginx + Certbot):

```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d domain-kamu -d www.domain-kamu
# ikuti prompt, pilih redirect HTTP -> HTTPS
sudo certbot renew --dry-run
```

Setelah itu buka `https://domain-kamu`. Kalau masih pakai Nginx di Docker, sesuaikan config di `nginx/nginx.conf` dan mount folder `/etc/letsencrypt` ke container — lihat komentar di file tersebut.

## 7. Cek end-to-end

1. Buka `https://domain-kamu`, daftar/login.
2. Upload video pendek (1–2 menit) buat tes.
3. Lihat log worker: `docker compose logs -f worker`
4. Tunggu status jadi `DONE`, cek klip bisa di-preview dan di-download.

Kalau job macet di `PROCESSING` lebih dari 30 menit untuk video pendek, cek:
```bash
docker compose logs worker --tail 200
docker compose exec redis redis-cli LLEN bull:clipping:wait
df -h   # disk penuh?
free -h # RAM habis?
```

## 8. Backup (jangan dilewatkan)

Cron harian di VPS (pukul 03:00):

```bash
# Backup Postgres
0 3 * * * docker exec web-clipping-postgres-1 pg_dump -U webclipping webclipping | gzip > /home/deploy/backup/db-$(date +\%F).sql.gz

# Backup MinIO (volume) — cukup backup folder volume Docker secara berkala
# + hapus backup lebih dari 7 hari:
0 3 * * * find /home/deploy/backup -name "*.sql.gz" -mtime +7 -delete
```

Simpan satu salinan backup di luar VPS (laptop / R2) seminggu sekali.

## 9. Update aplikasi

```bash
cd ~/web-clipping
git pull
docker compose up -d --build
docker compose exec web npx prisma migrate deploy
docker compose logs -f web worker
```

## 10. Perintah yang sering dipakai

```bash
docker compose ps                 # status service
docker compose logs -f web         # log web
docker compose logs -f worker      # log worker
docker compose restart worker      # restart worker saja
docker compose up -d --scale worker=2  # tambah worker
docker compose down                # matikan semua (data di volume tetap aman)
docker system prune -f             # bersih-bersih image lama (hati-hati)
```
