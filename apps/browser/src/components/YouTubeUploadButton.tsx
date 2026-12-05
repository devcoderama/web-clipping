import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faCloudArrowUp, faRotateRight, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { faYoutube as faYoutubeBrand } from "@fortawesome/free-brands-svg-icons";
import type { ClipResult } from "../lib/types";
import {
  buildVideoMetadata,
  isYouTubeConnected,
  uploadToYouTube,
  type PrivacyStatus,
} from "../lib/youtubeUpload";

interface Props {
  clip: ClipResult;
  // Opsional: status koneksi dari App (via onStatusChange YouTubeSettings).
  // Bila tidak diisi, komponen membaca isYouTubeConnected() tiap render.
  // Prop ini penting supaya tombol langsung aktif begitu user menghubungkan
  // YouTube — tanpa ini, App harus re-render dulu baru tombol berubah.
  connected?: boolean;
  onUploaded?: (videoId: string, url: string) => void;
}

// Tombol upload per klip — self-contained: semua state hidup di sini.
// Judul/deskripsi dibuat otomatis dari klip (lib/youtubeUpload.buildVideoMetadata).
// Default Private supaya Rams bisa review dulu di YouTube Studio sebelum Public.
export default function YouTubeUploadButton({ clip, connected: connectedProp, onUploaded }: Props) {
  const [privacy, setPrivacy] = useState<PrivacyStatus>("private");
  const [categoryId, setCategoryId] = useState("22");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [doneUrl, setDoneUrl] = useState("");
  const [error, setError] = useState("");

  const connected = connectedProp ?? isYouTubeConnected();

  async function upload() {
    if (!isYouTubeConnected()) {
      setError("Hubungkan YouTube dulu di Pengaturan");
      return;
    }
    setUploading(true);
    setProgress(0);
    setError("");
    setDoneUrl("");
    try {
      const metadata = buildVideoMetadata(clip, privacy, categoryId);
      const { videoId, url } = await uploadToYouTube(clip.blob, metadata, setProgress);
      setDoneUrl(url);
      onUploaded?.(videoId, url);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        msg === "TOKEN_EXPIRED"
          ? "Sesi habis — hubungkan ulang YouTube di Pengaturan"
          : msg,
      );
    } finally {
      setUploading(false);
    }
  }

  function uploadLagi() {
    setDoneUrl("");
    setProgress(0);
    setError("");
  }

  if (doneUrl) {
    return (
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: "1 1 100%" }}>
        <a className="btn btn-primary" href={doneUrl}>
          <FontAwesomeIcon icon={faYoutubeBrand} /> Lihat di YouTube
        </a>
        <button className="btn btn-ghost" onClick={uploadLagi}>
          <FontAwesomeIcon icon={faRotateRight} /> Upload lagi
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: "1 1 100%" }}>
      <div className="field" style={{ flex: "1 1 160px", marginBottom: 0 }}>
        <label htmlFor={`yt-privacy-${clip.index}`}>Privasi</label>
        <select
          id={`yt-privacy-${clip.index}`}
          value={privacy}
          onChange={(e) => setPrivacy(e.target.value as PrivacyStatus)}
          disabled={uploading}
        >
          <option value="private">Private (review dulu)</option>
          <option value="unlisted">Unlisted (punya link saja)</option>
          <option value="public">Public (langsung tayang)</option>
        </select>
      </div>
      <div className="field" style={{ flex: "0 1 110px", marginBottom: 0 }}>
        <label htmlFor={`yt-category-${clip.index}`}>Kategori ID</label>
        <input
          id={`yt-category-${clip.index}`}
          type="text"
          inputMode="numeric"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          disabled={uploading}
        />
      </div>
      <button
        className="btn btn-primary"
        onClick={upload}
        disabled={uploading || !connected}
        style={{ alignSelf: "flex-end" }}
      >
        <FontAwesomeIcon icon={faCloudArrowUp} />
        {uploading ? `Mengupload… ${progress}%` : "Upload ke YouTube"}
      </button>

      {!connected && !uploading && (
        <p className="muted" style={{ flex: "1 1 100%", margin: 0 }}>
          Hubungkan YouTube dulu di Pengaturan (kolom kiri) untuk mengaktifkan upload.
        </p>
      )}

      {uploading && (
        <div className="progress-wrap" style={{ flex: "1 1 100%" }}>
          <div
            className="progress-track"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {error && (
        <p className="muted" style={{ flex: "1 1 100%", margin: 0 }}>
          <FontAwesomeIcon icon={faTriangleExclamation} /> {error}
        </p>
      )}

      {!error && !uploading && (
        <p className="muted" style={{ flex: "1 1 100%", margin: 0 }}>
          <FontAwesomeIcon icon={faCheck} /> Judul + deskripsi otomatis dari klip. Kategori
          22 = People &amp; Blogs.
        </p>
      )}
    </div>
  );
}
