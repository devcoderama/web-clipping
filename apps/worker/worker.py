#!/usr/bin/env python3
"""Worker web-clipping (pemakaian pribadi).

Pembungkus tipis di atas clip-agent-skills — BUKAN mesin clipping baru.
Tugasnya cuma:
  1. Ambil Job QUEUED dari SQLite (polling 5 detik, 1 job sekali jalan).
  2. Jalankan script skill yang benar, dengan argumen dari docs/CLIP-AGENT-SKILLS.md.
  3. Update status/progress/log di DB, dan tulis hasil (moments.json, Clip) ke DB.

Script yang dipakai (di vendor/clip-agent-skills, JANGAN di-clone ulang di sini):
  - find_moments:  clipkit.py --find-moments --url <url>
                    (fallback: skills/youtube-clipping/scripts/find_moments.py)
  - clipping:      clipkit.py --moments moments.json --url <url> | --source <file>
                   --out-dir <dir> --style <style> --platform auto
  - QA gate:       qa_check.py <klip.mp4> --ass <caption.ass>
                   --moments moments.json --platform auto

Perintah persisnya mengikuti SKILL.md di vendor/clip-agent-skills.
Kalau flag berubah di versi skill yang baru, sesuaikan DI SINI saja,
bukan di web. Jangan jalankan dua clipkit bersamaan (RAM ketat,
config.yaml pipeline.concurrency harus 1).
"""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
DB_PATH = Path(os.environ.get("DATABASE_URL", "file:/data/web-clipping.db").removeprefix("file:"))
SKILLS_DIR = Path(os.environ.get("CLIP_SKILLS_DIR", "/app/vendor/clip-agent-skills"))
CONFIG_PATH = Path(os.environ.get("CONFIG_PATH", "/app/config.yaml"))
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")
POLL_SECONDS = 5


def log(msg: str) -> None:
    print(f"[worker] {msg}", flush=True)


def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def update_job(conn: sqlite3.Connection, job_id: str, **fields) -> None:
    fields["updatedAt"] = time.strftime("%Y-%m-%d %H:%M:%S")
    sets = ", ".join(f'"{k}" = ?' for k in fields)
    conn.execute(f'UPDATE "Job" SET {sets} WHERE id = ?', (*fields.values(), job_id))
    conn.commit()


def append_log(conn: sqlite3.Connection, job_id: str, line: str) -> None:
    row = conn.execute('SELECT logs FROM "Job" WHERE id = ?', (job_id,)).fetchone()
    old = row["logs"] or "" if row else ""
    update_job(conn, job_id, logs=(old + line + "\n")[-200_000:])


def run(cmd: list[str], conn: sqlite3.Connection, job_id: str, cwd: Path | None = None) -> None:
    """Jalankan satu perintah skill, streaming log-nya ke DB + stdout."""
    log(f"$ {' '.join(cmd)}")
    append_log(conn, job_id, f"$ {' '.join(cmd)}")
    proc = subprocess.Popen(
        cmd, cwd=str(cwd) if cwd else None,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        line = line.rstrip()
        if line:
            print(line, flush=True)
            append_log(conn, job_id, line)
    code = proc.wait()
    if code != 0:
        raise RuntimeError(f"perintah gagal (exit {code}): {' '.join(cmd[:3])}...")


def video_paths(video: sqlite3.Row) -> dict[str, Path]:
    base = DATA_DIR / "videos" / video["id"]
    return {
        "base": base,
        "moments": base / "moments.json",
        "clips": base / "clips",
        "work": base / "work",
    }


def do_find_moments(conn: sqlite3.Connection, job: sqlite3.Row, video: sqlite3.Row) -> None:
    paths = video_paths(video)
    paths["base"].mkdir(parents=True, exist_ok=True)
    update_job(conn, job["id"], progress=10)

    clipkit = SKILLS_DIR / "skills/clip-production/scripts/clipkit.py"
    # Jalur utama (terdokumentasi di README skill): clipkit --find-moments.
    # Untuk sumber YouTube, ini menghasilkan moments.json.
    if video["sourceUrl"]:
        run([
            sys.executable, str(clipkit),
            "--find-moments", "--url", video["sourceUrl"],
            "--out-dir", str(paths["base"]),
        ], conn, job["id"])
    else:
        # File upload: pakai find_moments.py langsung.
        # Flag persisnya ikuti skills/youtube-clipping/SKILL.md §4.7
        # di vendor/clip-agent-skills — sesuaikan bila berubah.
        finder = SKILLS_DIR / "skills/youtube-clipping/scripts/find_moments.py"
        run([
            sys.executable, str(finder),
            "--source", video["filePath"] or "",
            "--config", str(CONFIG_PATH),
            "--out", str(paths["moments"]),
        ], conn, job["id"])

    if not paths["moments"].exists():
        raise RuntimeError(f"moments.json tidak ditemukan di {paths['moments']}")
    update_job(conn, job["id"], progress=90)
    conn.execute(
        'UPDATE "Video" SET status = ?, momentsPath = ? WHERE id = ?',
        ("UPLOADED", str(paths["moments"]), video["id"]),
    )
    conn.commit()


def do_clipping(conn: sqlite3.Connection, job: sqlite3.Row, video: sqlite3.Row) -> None:
    paths = video_paths(video)
    paths["clips"].mkdir(parents=True, exist_ok=True)
    paths["work"].mkdir(parents=True, exist_ok=True)
    payload = json.loads(job["payload"] or "{}")
    indexes: list[int] = payload.get("momentIndexes", [])
    style: str = payload.get("style", "gaming-hype")
    if not indexes:
        raise RuntimeError("payload job clipping kosong (momentIndexes)")

    moments = json.loads(paths["moments"].read_text())
    chosen = [moments["moments"][i] for i in indexes if 0 <= i < len(moments["moments"])]
    if not chosen:
        raise RuntimeError("momen yang dipilih tidak ada di moments.json")

    clipkit = SKILLS_DIR / "skills/clip-production/scripts/clipkit.py"
    total = len(chosen)
    for n, moment in enumerate(chosen, start=1):
        out_dir = paths["work"] / f"klip-{n:02d}"
        out_dir.mkdir(parents=True, exist_ok=True)
        update_job(conn, job["id"], progress=int(10 + 80 * (n - 1) / total))

        # Satu momen = satu file moments.json kecil, supaya clipkit
        # memproses momen itu saja (tanpa --all).
        single = {"video_id": moments.get("video_id"), "moments": [moment]}
        single_path = out_dir / "moments.json"
        single_path.write_text(json.dumps(single))

        cmd = [
            sys.executable, str(clipkit),
            "--moments", str(single_path),
            "--out-dir", str(out_dir),
            "--style", style, "--platform", "auto",
        ]
        if video["sourceUrl"]:
            cmd += ["--url", video["sourceUrl"]]
        elif video["filePath"]:
            cmd += ["--source", video["filePath"]]
        else:
            raise RuntimeError("video tidak punya sumber (URL/file)")
        run(cmd, conn, job["id"])

        # Hasil clipkit: cari klip mp4 + caption .ass di out_dir.
        mp4s = sorted(out_dir.rglob("*.mp4"))
        if not mp4s:
            raise RuntimeError(f"clipkit tidak menghasilkan mp4 di {out_dir}")
        clip_file = mp4s[0]
        ass = next(out_dir.rglob("*.ass"), None)

        # QA gate — PASS baru dianggap selesai (skill clip-qa-gate).
        qa_status = "NOT_RUN"
        qa = SKILLS_DIR / "skills/clip-qa-gate/scripts/qa_check.py"
        if qa.exists():
            qa_cmd = [sys.executable, str(qa), str(clip_file),
                      "--moments", str(single_path), "--platform", "auto"]
            if ass:
                qa_cmd += ["--ass", str(ass)]
            try:
                run(qa_cmd, conn, job["id"])
                qa_status = "PASS"
            except RuntimeError as e:
                # QA FAIL: catat, jangan tandai DONE untuk klip ini.
                qa_status = "FAIL"
                append_log(conn, job["id"], f"QA FAIL untuk momen {n}: {e}")

        dest = paths["clips"] / f"{n:02d}.mp4"
        dest.write_bytes(clip_file.read_bytes())
        clip_id = f"{video['id']}-clip-{n:02d}"
        conn.execute(
            'INSERT INTO "Clip" (id, videoId, title, startSec, endSec, score, '
            'reason, hook, layout, style, clipPath, captionPath, qaStatus, createdAt) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (clip_id, video["id"],
             str(moment.get("title") or moment.get("hook") or f"Klip {n}"),
             float(moment["start"]), float(moment["end"]),
             int(moment.get("score", 0)),
             str(moment.get("alasan", "")), str(moment.get("hook", "")),
             str(moment.get("layout", "v3-split")), style,
             str(dest), str(ass) if ass else None, qa_status,
             time.strftime("%Y-%m-%d %H:%M:%S")),
        )
        conn.commit()

    update_job(conn, job["id"], progress=100)
    conn.execute('UPDATE "Video" SET status = ? WHERE id = ?', ("DONE", video["id"]))
    conn.commit()


def process_one(conn: sqlite3.Connection, job: sqlite3.Row) -> None:
    video = conn.execute('SELECT * FROM "Video" WHERE id = ?', (job["videoId"],)).fetchone()
    if video is None:
        raise RuntimeError(f"video {job['videoId']} tidak ditemukan")
    update_job(conn, job["id"], status="PROCESSING", progress=0)
    conn.execute(
        'UPDATE "Video" SET status = ? WHERE id = ?',
        ("FINDING_MOMENTS" if job["type"] == "find_moments" else "PROCESSING", video["id"]),
    )
    conn.commit()
    try:
        if job["type"] == "find_moments":
            do_find_moments(conn, job, video)
        elif job["type"] == "clipping":
            do_clipping(conn, job, video)
        else:
            raise RuntimeError(f"tipe job tidak dikenal: {job['type']}")
        update_job(conn, job["id"], status="DONE", progress=100)
    except Exception as e:  # noqa: BLE001 — job gagal harus tercatat, bukan crash worker
        log(f"job {job['id']} gagal: {e}")
        append_log(conn, job["id"], f"GAGAL: {e}")
        update_job(conn, job["id"], status="FAILED")
        conn.execute(
            'UPDATE "Video" SET status = ?, errorMessage = ? WHERE id = ?',
            ("FAILED", str(e)[:500], video["id"]),
        )
        conn.commit()


def main() -> None:
    log(f"worker jalan — DB={DB_PATH} DATA={DATA_DIR} SKILLS={SKILLS_DIR}")
    log(f"whisper_model={WHISPER_MODEL} (dari config.yaml skill, bukan env AI berbayar)")
    if not SKILLS_DIR.exists():
        log("PERINGATAN: vendor/clip-agent-skills belum ada — jalankan "
            "`git submodule update --init --recursive` di VPS sebelum pakai worker.")
    while True:
        conn = db()
        try:
            job = conn.execute(
                'SELECT * FROM "Job" WHERE status = ? ORDER BY createdAt ASC LIMIT 1',
                ("QUEUED",),
            ).fetchone()
            if job is None:
                time.sleep(POLL_SECONDS)
                continue
            process_one(conn, job)
        except Exception as e:  # noqa: BLE001 — worker jangan mati karena 1 job
            log(f"error worker: {e}")
            time.sleep(POLL_SECONDS)
        finally:
            conn.close()


if __name__ == "__main__":
    main()
