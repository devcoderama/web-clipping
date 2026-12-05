# apps/worker — Python 3.12 + FFmpeg + yt-dlp + faster-whisper
# Image ini TIDAK meng-clone clip-agent-skills sendiri:
# skill di-mount dari ./vendor/clip-agent-skills (submodule) di docker-compose.yml.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    curl \
    git \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY worker.py ./

# faster-whisper model di-download saat pertama dipakai (oleh script skill),
# dan disimpan di cache worker — bukan di image.
ENV PYTHONUNBUFFERED=1

CMD ["python3", "worker.py"]
